import { execSync, spawnSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startMockTronbyt, type MockTronbyt } from "./helpers/mock-tronbyt.js";

let mock: MockTronbyt;

beforeAll(async () => {
  execSync("npm run build", { stdio: "pipe" });
  mock = await startMockTronbyt();
}, 60_000);

afterAll(() => mock.close());

describe("dist/index.js over stdio", () => {
  it("exits 1 with a fix-it message when env is missing", () => {
    const res = spawnSync("node", ["dist/index.js"], { env: { PATH: process.env.PATH! }, encoding: "utf8" });
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/TRONBYT_BASE_URL is required/);
  });

  it("serves tools and calls one end-to-end", async () => {
    mock.respond("GET", "/v0/devices", { json: { devices: [{ id: "gen1" }] } });
    const transport = new StdioClientTransport({
      command: "node",
      args: ["dist/index.js"],
      env: {
        PATH: process.env.PATH!,
        TRONBYT_BASE_URL: mock.baseUrl,
        TRONBYT_API_KEY: "k3y",
      },
    });
    const client = new Client({ name: "e2e", version: "0.0.0" });
    await client.connect(transport);
    try {
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(9);
      const result = await client.callTool({ name: "list_devices", arguments: {} });
      const [content] = result.content as Array<{ type: string; text: string }>;
      expect(JSON.parse(content!.text)).toEqual([{ id: "gen1" }]);
      expect(mock.requests[0]!.headers.authorization).toBe("Bearer k3y");
    } finally {
      await client.close();
    }
  }, 30_000);
});
