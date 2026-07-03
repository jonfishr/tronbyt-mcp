import type { McpServer, ToolCallback } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { Device, TronbytClient } from "./client.js";
import { renderText } from "./render.js";

// Device type slugs with 128x64 panels — mirrors DeviceType.Supports2x() in
// tronbyt/server internal/data/models.go.
const WIDE_TYPES = new Set(["tronbyt_s3_wide", "raspberrypi_wide"]);

const deviceId = z
  .string()
  .optional()
  .describe("Device ID. Omit when the API key can see exactly one device.");

const background = z
  .boolean()
  .default(false)
  .describe(
    "false (default): interrupt the display and show this immediately. " +
      "true: save into the rotation without interrupting.",
  );

function ok(result: unknown): CallToolResult {
  const text = typeof result === "string" ? result : JSON.stringify(result, null, 2);
  return { content: [{ type: "text", text }] };
}

function fail(error: unknown): CallToolResult {
  const message = error instanceof Error ? error.message : String(error);
  return { content: [{ type: "text", text: message }], isError: true };
}

function isWebp(buf: Buffer): boolean {
  return buf.length > 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP";
}

export function registerTools(server: McpServer, client: TronbytClient): void {
  async function resolveDevice(explicit?: string): Promise<Device> {
    if (explicit) return client.getDevice(explicit);
    const devices = await client.listDevices();
    if (devices.length === 1) return devices[0]!;
    if (devices.length === 0) throw new Error("No devices visible to this API key.");
    const ids = devices.map((d) => d.id).join(", ");
    throw new Error(`This API key sees multiple devices — pass device_id. Devices: ${ids}`);
  }

  async function resolveDeviceId(explicit?: string): Promise<string> {
    if (explicit) return explicit;
    return (await resolveDevice()).id;
  }

  function tool<Shape extends z.ZodRawShape>(
    name: string,
    description: string,
    inputSchema: Shape,
    annotations: { readOnlyHint?: boolean; destructiveHint?: boolean },
    handler: (args: z.objectOutputType<Shape, z.ZodTypeAny>) => Promise<unknown>,
  ): void {
    const callback = async (args: z.objectOutputType<Shape, z.ZodTypeAny>) => {
      try {
        return ok(await handler(args));
      } catch (error) {
        return fail(error);
      }
    };
    // ToolCallback<Shape> is a conditional type that TS cannot match against a
    // lambda while Shape is still generic; the runtime shape is identical.
    server.registerTool(name, { description, inputSchema, annotations }, callback as unknown as ToolCallback<Shape>);
  }

  tool(
    "list_devices",
    "List all Tronbyt devices visible to the configured API key, including brightness, night mode, pinned app, and last-seen time.",
    {},
    { readOnlyHint: true },
    () => client.listDevices(),
  );

  tool(
    "update_device",
    "Update device settings: brightness, app rotation interval, night mode, dim mode, or the pinned app. Only provided fields change.",
    {
      device_id: deviceId,
      brightness: z.number().int().min(0).max(100).optional().describe("Display brightness, 0-100."),
      interval_sec: z.number().int().min(1).optional().describe("Seconds each app shows in rotation."),
      night_mode_enabled: z.boolean().optional(),
      night_mode_app: z.string().optional().describe("App to show during night mode."),
      night_mode_brightness: z.number().int().min(0).max(100).optional(),
      night_mode_start_time: z.string().optional().describe('"HH:MM", e.g. "22:00".'),
      night_mode_end_time: z.string().optional().describe('"HH:MM", e.g. "07:00".'),
      dim_mode_start_time: z.string().optional().describe('"HH:MM".'),
      dim_mode_brightness: z.number().int().min(0).max(100).optional(),
      pinned_app: z.string().optional().describe("Installation to pin (always show). Empty string unpins."),
    },
    {},
    async (args) => {
      const id = await resolveDeviceId(args.device_id);
      return client.updateDevice(id, {
        brightness: args.brightness,
        intervalSec: args.interval_sec,
        nightModeEnabled: args.night_mode_enabled,
        nightModeApp: args.night_mode_app,
        nightModeBrightness: args.night_mode_brightness,
        nightModeStartTime: args.night_mode_start_time,
        nightModeEndTime: args.night_mode_end_time,
        dimModeStartTime: args.dim_mode_start_time,
        dimModeBrightness: args.dim_mode_brightness,
        pinnedApp: args.pinned_app,
      });
    },
  );

  tool(
    "reboot_device",
    "Reboot a Tronbyt device. The command is sent immediately; the device reboots asynchronously.",
    { device_id: deviceId },
    { destructiveHint: true },
    async (args) => client.rebootDevice(await resolveDeviceId(args.device_id)),
  );

  tool(
    "list_installations",
    "List app installations on a device: installation id (iname), app, enabled/pinned state, timing, and config.",
    { device_id: deviceId },
    { readOnlyHint: true },
    async (args) => client.listInstallations(await resolveDeviceId(args.device_id)),
  );

  tool(
    "update_installation",
    "Update an installation: enable/disable it in the rotation, pin/unpin it, or change its render interval and display time.",
    {
      device_id: deviceId,
      installation_id: z.string().describe("Installation name (iname) from list_installations."),
      enabled: z.boolean().optional(),
      pinned: z.boolean().optional(),
      render_interval_min: z.number().int().min(0).optional().describe("Minutes between re-renders."),
      display_time_sec: z.number().int().min(0).optional().describe("Seconds shown per rotation."),
    },
    {},
    async (args) => {
      const id = await resolveDeviceId(args.device_id);
      return client.updateInstallation(id, args.installation_id, {
        enabled: args.enabled,
        pinned: args.pinned,
        renderIntervalMin: args.render_interval_min,
        displayTimeSec: args.display_time_sec,
      });
    },
  );

  tool(
    "delete_installation",
    "Delete an app installation from a device, including its rendered images. This cannot be undone.",
    {
      device_id: deviceId,
      installation_id: z.string().describe("Installation name (iname) from list_installations."),
    },
    { destructiveHint: true },
    async (args) => client.deleteInstallation(await resolveDeviceId(args.device_id), args.installation_id),
  );

  tool(
    "push_app",
    "Render a server-side app (optionally with config) and push it to the display. " +
      "Use installation_id alone to re-activate an existing installation with its saved config.",
    {
      device_id: deviceId,
      app_id: z
        .string()
        .optional()
        .describe('App identifier, e.g. "clock". Required unless installation_id names an existing installation.'),
      installation_id: z.string().optional(),
      config: z.record(z.unknown()).optional().describe("App config; omitted = the installation's saved config."),
      background,
    },
    {},
    async (args) => {
      const id = await resolveDeviceId(args.device_id);
      return client.pushApp(id, {
        appId: args.app_id,
        installationId: args.installation_id,
        config: args.config,
        background: args.background,
      });
    },
  );

  tool(
    "push_image",
    "Push a base64-encoded WebP image directly to the display (64x32; 128x64 for wide/2x devices).",
    {
      device_id: deviceId,
      image: z.string().describe("Base64-encoded WebP image bytes."),
      installation_id: z.string().optional().describe("Name for this pushed image."),
      background,
    },
    {},
    async (args) => {
      const buf = Buffer.from(args.image, "base64");
      if (!isWebp(buf)) throw new Error("image must be base64-encoded WebP (RIFF....WEBP header not found)");
      const id = await resolveDeviceId(args.device_id);
      return client.pushImage(id, {
        imageBase64: args.image,
        installationId: args.installation_id,
        background: args.background,
      });
    },
  );

  tool(
    "push_text",
    "Render text into an image sized for the display (64x32, or 128x64 for wide/2x devices) and push it. " +
      "Word-wrapped and centered, printable ASCII only. At default sizing: 16 chars/line, 5 lines.",
    {
      device_id: deviceId,
      text: z.string().min(1).describe("Text to display. \\n forces a line break."),
      color: z.string().optional().describe('Text color as hex, e.g. "#ffcc00". Default white.'),
      background_color: z.string().optional().describe("Background hex color. Default black."),
      size: z
        .enum(["auto", "64x32", "128x64"])
        .default("auto")
        .describe('Canvas size. "auto" (default) detects it from the device type (wide/2x devices get 128x64).'),
      text_size: z
        .enum(["auto", "small", "large"])
        .default("auto")
        .describe(
          '"large" doubles the 4x6 font, "small" is native size. "auto" (default): large on 128x64 ' +
            "(16 chars x 5 lines), small on 64x32. Use small on 128x64 for 32 chars x 10 lines.",
        ),
      installation_id: z.string().default("text").describe('Name for this pushed image (default "text").'),
      background,
    },
    {},
    async (args) => {
      let device: Device | undefined;
      let wide = args.size === "128x64";
      if (args.size === "auto") {
        device = await resolveDevice(args.device_id);
        wide = WIDE_TYPES.has(String(device.type));
      }
      const scale =
        args.text_size === "small" ? 1 : args.text_size === "large" ? 2 : wide ? 2 : 1;
      const webp = await renderText({
        text: args.text,
        color: args.color,
        backgroundColor: args.background_color,
        width: wide ? 128 : 64,
        height: wide ? 64 : 32,
        scale: scale as 1 | 2,
      });
      const id = device?.id ?? (await resolveDeviceId(args.device_id));
      return client.pushImage(id, {
        imageBase64: webp.toString("base64"),
        installationId: args.installation_id,
        background: args.background,
      });
    },
  );
}
