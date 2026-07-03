import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

const env = {
  TRONBYT_BASE_URL: "http://tronbyt.local:8000",
  TRONBYT_API_KEY: "abc123",
};

describe("loadConfig", () => {
  it("parses required env vars", () => {
    expect(loadConfig(env)).toEqual({
      baseUrl: "http://tronbyt.local:8000",
      apiKey: "abc123",
      timeoutMs: 10000,
    });
  });

  it("strips a trailing slash from the base URL", () => {
    expect(loadConfig({ ...env, TRONBYT_BASE_URL: "http://x:8000/" }).baseUrl).toBe("http://x:8000");
  });

  it("honors TRONBYT_TIMEOUT_MS", () => {
    expect(loadConfig({ ...env, TRONBYT_TIMEOUT_MS: "2500" }).timeoutMs).toBe(2500);
  });

  it.each([
    ["TRONBYT_BASE_URL", /TRONBYT_BASE_URL is required/],
    ["TRONBYT_API_KEY", /TRONBYT_API_KEY is required/],
  ])("fails fast when %s is missing", (key, msg) => {
    const broken = { ...env, [key]: undefined };
    expect(() => loadConfig(broken)).toThrow(msg);
  });

  it("rejects a non-URL base URL", () => {
    expect(() => loadConfig({ ...env, TRONBYT_BASE_URL: "tronbyt.local" })).toThrow(/must be a URL/);
  });

  it("rejects a non-numeric timeout", () => {
    expect(() => loadConfig({ ...env, TRONBYT_TIMEOUT_MS: "soon" })).toThrow(/TRONBYT_TIMEOUT_MS/);
  });
});
