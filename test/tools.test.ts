import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TronbytClient } from "../src/client.js";
import { registerTools } from "../src/tools.js";
import { startMockTronbyt, type MockTronbyt } from "./helpers/mock-tronbyt.js";

let mock: MockTronbyt;
let mcp: Client;

const DEVICES_ONE = { devices: [{ id: "gen1", displayName: "Sign" }] };

async function connect(): Promise<Client> {
  const server = new McpServer({ name: "tronbyt", version: "0.0.0-test" });
  registerTools(server, new TronbytClient({ baseUrl: mock.baseUrl, apiKey: "k" }));
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function textOf(result: { content?: unknown }): string {
  const content = result.content as Array<{ type: string; text: string }>;
  return content[0]!.text;
}

beforeEach(async () => {
  mock = await startMockTronbyt();
  mcp = await connect();
});

afterEach(() => mock.close());

describe("tool registry", () => {
  it("exposes exactly the 9 designed tools", async () => {
    const { tools } = await mcp.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "delete_installation",
      "list_devices",
      "list_installations",
      "push_app",
      "push_image",
      "push_text",
      "reboot_device",
      "update_device",
      "update_installation",
    ]);
  });

  it("marks destructive and read-only tools", async () => {
    const { tools } = await mcp.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(byName.reboot_device!.annotations?.destructiveHint).toBe(true);
    expect(byName.delete_installation!.annotations?.destructiveHint).toBe(true);
    expect(byName.list_devices!.annotations?.readOnlyHint).toBe(true);
  });
});

describe("device resolution", () => {
  it("auto-resolves when exactly one device is visible", async () => {
    mock.respond("GET", "/v0/devices", { json: DEVICES_ONE });
    mock.respond("GET", "/v0/devices/gen1/installations", { json: { installations: [] } });
    const result = await mcp.callTool({ name: "list_installations", arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(textOf(result))).toEqual([]);
  });

  it("errors with candidates when several devices are visible", async () => {
    mock.respond("GET", "/v0/devices", {
      json: { devices: [{ id: "gen1" }, { id: "gen2" }] },
    });
    const result = await mcp.callTool({ name: "list_installations", arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/gen1.*gen2|multiple devices/is);
  });
});

describe("tools", () => {
  it("list_devices returns device JSON", async () => {
    mock.respond("GET", "/v0/devices", { json: DEVICES_ONE });
    const result = await mcp.callTool({ name: "list_devices", arguments: {} });
    expect(JSON.parse(textOf(result))).toEqual(DEVICES_ONE.devices);
  });

  it("update_device maps snake_case params to API fields", async () => {
    mock.respond("GET", "/v0/devices", { json: DEVICES_ONE });
    mock.respond("PATCH", "/v0/devices/gen1", { json: { id: "gen1", brightness: 25 } });
    const result = await mcp.callTool({
      name: "update_device",
      arguments: { brightness: 25, night_mode_enabled: true, pinned_app: "clock" },
    });
    expect(result.isError).toBeFalsy();
    const patch = mock.requests.at(-1)!;
    expect(patch.method).toBe("PATCH");
    expect(patch.body).toEqual({ brightness: 25, nightModeEnabled: true, pinnedApp: "clock" });
  });

  it("update_device rejects out-of-range brightness before any HTTP", async () => {
    const result = await mcp.callTool({ name: "update_device", arguments: { brightness: 150 } });
    expect(result.isError).toBe(true);
    expect(mock.requests).toHaveLength(0);
  });

  it("push_app forwards config and background", async () => {
    mock.respond("GET", "/v0/devices", { json: DEVICES_ONE });
    mock.respond("POST", "/v0/devices/gen1/push_app", { text: "App pushed." });
    const result = await mcp.callTool({
      name: "push_app",
      arguments: { app_id: "clock", config: { timezone: "America/Chicago" }, background: true },
    });
    expect(textOf(result)).toBe("App pushed.");
    expect(mock.requests.at(-1)!.body).toEqual({
      app_id: "clock",
      config: { timezone: "America/Chicago" },
      background: true,
    });
  });

  it("push_image rejects non-WebP payloads without calling the API", async () => {
    const notWebp = Buffer.from("hello").toString("base64");
    const result = await mcp.callTool({ name: "push_image", arguments: { image: notWebp } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/WebP/);
    expect(mock.requests).toHaveLength(0);
  });

  it("push_image accepts a real WebP", async () => {
    mock.respond("GET", "/v0/devices", { json: DEVICES_ONE });
    mock.respond("POST", "/v0/devices/gen1/push", { text: "WebP received." });
    const webp = await sharp({
      create: { width: 64, height: 32, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .webp()
      .toBuffer();
    const result = await mcp.callTool({
      name: "push_image",
      arguments: { image: webp.toString("base64") },
    });
    expect(textOf(result)).toBe("WebP received.");
  });

  it("push_text renders and pushes a WebP with default installation id", async () => {
    mock.respond("GET", "/v0/devices", { json: DEVICES_ONE });
    mock.respond("POST", "/v0/devices/gen1/push", { text: "WebP received." });
    const result = await mcp.callTool({
      name: "push_text",
      arguments: { text: "HELLO", color: "#ffcc00" },
    });
    expect(result.isError).toBeFalsy();
    const body = mock.requests.at(-1)!.body as { image: string; installationID: string; background: boolean };
    expect(body.installationID).toBe("text");
    expect(body.background).toBe(false);
    const meta = await sharp(Buffer.from(body.image, "base64")).metadata();
    expect([meta.width, meta.height]).toEqual([64, 32]);
  });

  it("push_text renders 128x64 for a wide device found via auto-resolution", async () => {
    mock.respond("GET", "/v0/devices", { json: { devices: [{ id: "wide1", type: "tronbyt_s3_wide" }] } });
    mock.respond("POST", "/v0/devices/wide1/push", { text: "WebP received." });
    const result = await mcp.callTool({ name: "push_text", arguments: { text: "HI" } });
    expect(result.isError).toBeFalsy();
    const body = mock.requests.at(-1)!.body as { image: string };
    const meta = await sharp(Buffer.from(body.image, "base64")).metadata();
    expect([meta.width, meta.height]).toEqual([128, 64]);
  });

  it("push_text renders 128x64 for an explicit wide device_id via getDevice", async () => {
    mock.respond("GET", "/v0/devices/wide1", { json: { id: "wide1", type: "raspberrypi_wide" } });
    mock.respond("POST", "/v0/devices/wide1/push", { text: "WebP received." });
    const result = await mcp.callTool({
      name: "push_text",
      arguments: { text: "HI", device_id: "wide1" },
    });
    expect(result.isError).toBeFalsy();
    expect(mock.requests[0]!.path).toBe("/v0/devices/wide1");
    const body = mock.requests.at(-1)!.body as { image: string };
    const meta = await sharp(Buffer.from(body.image, "base64")).metadata();
    expect([meta.width, meta.height]).toEqual([128, 64]);
  });

  it("push_text honors an explicit size override on a wide device", async () => {
    mock.respond("GET", "/v0/devices", { json: { devices: [{ id: "wide1", type: "tronbyt_s3_wide" }] } });
    mock.respond("POST", "/v0/devices/wide1/push", { text: "WebP received." });
    const result = await mcp.callTool({
      name: "push_text",
      arguments: { text: "HI", size: "64x32" },
    });
    expect(result.isError).toBeFalsy();
    const body = mock.requests.at(-1)!.body as { image: string };
    const meta = await sharp(Buffer.from(body.image, "base64")).metadata();
    expect([meta.width, meta.height]).toEqual([64, 32]);
  });

  it("push_text text_size small still renders the full 128x64 canvas", async () => {
    mock.respond("GET", "/v0/devices", { json: { devices: [{ id: "wide1", type: "tronbyt_s3_wide" }] } });
    mock.respond("POST", "/v0/devices/wide1/push", { text: "WebP received." });
    const large = await mcp.callTool({ name: "push_text", arguments: { text: "HI" } });
    const small = await mcp.callTool({
      name: "push_text",
      arguments: { text: "HI", text_size: "small" },
    });
    expect(large.isError).toBeFalsy();
    expect(small.isError).toBeFalsy();
    const largeBody = mock.requests.filter((r) => r.method === "POST")[0]!.body as { image: string };
    const smallBody = mock.requests.filter((r) => r.method === "POST")[1]!.body as { image: string };
    const meta = await sharp(Buffer.from(smallBody.image, "base64")).metadata();
    expect([meta.width, meta.height]).toEqual([128, 64]);
    expect(smallBody.image).not.toBe(largeBody.image); // different glyph scale -> different pixels
  });

  it("surfaces API errors as isError results", async () => {
    mock.respond("GET", "/v0/devices", { json: DEVICES_ONE });
    mock.respond("DELETE", "/v0/devices/gen1/installations/nope", { status: 404, text: "App not found" });
    const result = await mcp.callTool({
      name: "delete_installation",
      arguments: { installation_id: "nope" },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe("Tronbyt API error (404): App not found");
  });
});
