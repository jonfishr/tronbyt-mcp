import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TronbytApiError, TronbytClient } from "../src/client.js";
import { startMockTronbyt, type MockTronbyt } from "./helpers/mock-tronbyt.js";

let mock: MockTronbyt;
let client: TronbytClient;

beforeEach(async () => {
  mock = await startMockTronbyt();
  client = new TronbytClient({ baseUrl: mock.baseUrl, apiKey: "k3y" });
});

afterEach(() => mock.close());

describe("TronbytClient", () => {
  it("lists devices with bearer auth", async () => {
    mock.respond("GET", "/v0/devices", { json: { devices: [{ id: "gen1", displayName: "Sign" }] } });
    const devices = await client.listDevices();
    expect(devices).toEqual([{ id: "gen1", displayName: "Sign" }]);
    expect(mock.requests[0]!.headers.authorization).toBe("Bearer k3y");
  });

  it("gets a single device", async () => {
    mock.respond("GET", "/v0/devices/wide1", { json: { id: "wide1", type: "tronbyt_s3_wide" } });
    expect(await client.getDevice("wide1")).toEqual({ id: "wide1", type: "tronbyt_s3_wide" });
  });

  it("PATCHes device settings with API field names", async () => {
    mock.respond("PATCH", "/v0/devices/gen1", { json: { id: "gen1", brightness: 40 } });
    await client.updateDevice("gen1", { brightness: 40, nightModeEnabled: true, pinnedApp: "clock" });
    expect(mock.requests[0]!.body).toEqual({ brightness: 40, nightModeEnabled: true, pinnedApp: "clock" });
  });

  it("omits undefined patch fields", async () => {
    mock.respond("PATCH", "/v0/devices/gen1", { json: {} });
    await client.updateDevice("gen1", { brightness: 40 });
    expect(mock.requests[0]!.body).toEqual({ brightness: 40 });
  });

  it("reboots a device", async () => {
    mock.respond("POST", "/v0/devices/gen1/reboot", { text: "Reboot command sent." });
    expect(await client.rebootDevice("gen1")).toBe("Reboot command sent.");
  });

  it("lists installations", async () => {
    mock.respond("GET", "/v0/devices/gen1/installations", {
      json: { installations: [{ iname: "851", name: "Clock" }] },
    });
    expect(await client.listInstallations("gen1")).toEqual([{ iname: "851", name: "Clock" }]);
  });

  it("updates an installation", async () => {
    mock.respond("PATCH", "/v0/devices/gen1/installations/851", { json: { iname: "851", enabled: false } });
    await client.updateInstallation("gen1", "851", { enabled: false, displayTimeSec: 10 });
    expect(mock.requests[0]!.body).toEqual({ enabled: false, displayTimeSec: 10 });
  });

  it("deletes an installation", async () => {
    mock.respond("DELETE", "/v0/devices/gen1/installations/851", { text: "App deleted." });
    expect(await client.deleteInstallation("gen1", "851")).toBe("App deleted.");
  });

  it("pushes an app with config, mapping installationID", async () => {
    mock.respond("POST", "/v0/devices/gen1/push_app", { text: "App pushed." });
    await client.pushApp("gen1", {
      appId: "clock",
      installationId: "my-clock",
      config: { timezone: "America/Chicago" },
      background: true,
    });
    expect(mock.requests[0]!.body).toEqual({
      app_id: "clock",
      installationID: "my-clock",
      config: { timezone: "America/Chicago" },
      background: true,
    });
  });

  it("pushes a raw image", async () => {
    mock.respond("POST", "/v0/devices/gen1/push", { text: "WebP received." });
    await client.pushImage("gen1", { imageBase64: "AAAA", installationId: "note", background: false });
    expect(mock.requests[0]!.body).toEqual({ image: "AAAA", installationID: "note", background: false });
  });

  it("URL-encodes path segments", async () => {
    mock.respond("GET", "/v0/devices/a%20b/installations", { json: { installations: [] } });
    await client.listInstallations("a b");
    expect(mock.requests[0]!.path).toBe("/v0/devices/a%20b/installations");
  });

  it("throws TronbytApiError with status and body on non-2xx", async () => {
    mock.respond("GET", "/v0/devices", { status: 401, text: "Invalid API key" });
    const err = await client.listDevices().catch((e) => e);
    expect(err).toBeInstanceOf(TronbytApiError);
    expect(err.status).toBe(401);
    expect(err.message).toBe("Tronbyt API error (401): Invalid API key");
  });

  it("fails with a helpful error when the server is unreachable", async () => {
    const dead = new TronbytClient({ baseUrl: "http://127.0.0.1:1", apiKey: "k", timeoutMs: 500 });
    await expect(dead.listDevices()).rejects.toThrow(/http:\/\/127\.0\.0\.1:1/);
  });
});
