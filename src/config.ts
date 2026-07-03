export interface Config {
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const rawUrl = env.TRONBYT_BASE_URL;
  if (!rawUrl) {
    throw new Error("TRONBYT_BASE_URL is required (e.g. http://tronbyt.local:8000)");
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`TRONBYT_BASE_URL must be a URL, got "${rawUrl}"`);
  }

  const apiKey = env.TRONBYT_API_KEY;
  if (!apiKey) {
    throw new Error("TRONBYT_API_KEY is required (create one per device in the Tronbyt web UI)");
  }

  const rawTimeout = env.TRONBYT_TIMEOUT_MS ?? "10000";
  const timeoutMs = Number(rawTimeout);
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`TRONBYT_TIMEOUT_MS must be a positive integer, got "${rawTimeout}"`);
  }

  return { baseUrl: url.toString().replace(/\/$/, ""), apiKey, timeoutMs };
}
