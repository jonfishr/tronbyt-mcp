export class TronbytApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`Tronbyt API error (${status}): ${body}`);
    this.name = "TronbytApiError";
  }
}

export interface Device {
  id: string;
  displayName?: string;
  [k: string]: unknown;
}

export interface Installation {
  iname: string;
  name?: string;
  [k: string]: unknown;
}

export interface DevicePatch {
  brightness?: number;
  intervalSec?: number;
  nightModeEnabled?: boolean;
  nightModeApp?: string;
  nightModeBrightness?: number;
  nightModeStartTime?: string;
  nightModeEndTime?: string;
  dimModeStartTime?: string;
  dimModeBrightness?: number;
  pinnedApp?: string;
}

export interface InstallationPatch {
  enabled?: boolean;
  pinned?: boolean;
  renderIntervalMin?: number;
  displayTimeSec?: number;
}

export interface TronbytClientOptions {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
}

function compact<T extends object>(obj: T): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

export class TronbytClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(opts: TronbytClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, "");
    this.apiKey = opts.apiKey;
    this.timeoutMs = opts.timeoutMs ?? 10000;
  }

  private async request(method: string, path: string, body?: unknown): Promise<unknown> {
    const url = `${this.baseUrl}${path}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          ...(body !== undefined && { "content-type": "application/json" }),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      throw new Error(
        `Could not reach Tronbyt server at ${this.baseUrl} (${(cause as Error).message}). ` +
          `Check TRONBYT_BASE_URL and that the server is running.`,
      );
    }
    const text = await res.text();
    if (!res.ok) throw new TronbytApiError(res.status, text.trim());
    if (res.headers.get("content-type")?.includes("application/json")) return JSON.parse(text);
    return text.trim();
  }

  async listDevices(): Promise<Device[]> {
    const res = (await this.request("GET", "/v0/devices")) as { devices: Device[] };
    return res.devices;
  }

  getDevice(deviceId: string): Promise<Device> {
    return this.request("GET", `/v0/devices/${encodeURIComponent(deviceId)}`) as Promise<Device>;
  }

  updateDevice(deviceId: string, patch: DevicePatch): Promise<unknown> {
    return this.request("PATCH", `/v0/devices/${encodeURIComponent(deviceId)}`, compact(patch));
  }

  rebootDevice(deviceId: string): Promise<string> {
    return this.request("POST", `/v0/devices/${encodeURIComponent(deviceId)}/reboot`) as Promise<string>;
  }

  async listInstallations(deviceId: string): Promise<Installation[]> {
    const res = (await this.request(
      "GET",
      `/v0/devices/${encodeURIComponent(deviceId)}/installations`,
    )) as { installations: Installation[] };
    return res.installations;
  }

  updateInstallation(deviceId: string, installationId: string, patch: InstallationPatch): Promise<unknown> {
    return this.request(
      "PATCH",
      `/v0/devices/${encodeURIComponent(deviceId)}/installations/${encodeURIComponent(installationId)}`,
      compact(patch),
    );
  }

  deleteInstallation(deviceId: string, installationId: string): Promise<string> {
    return this.request(
      "DELETE",
      `/v0/devices/${encodeURIComponent(deviceId)}/installations/${encodeURIComponent(installationId)}`,
    ) as Promise<string>;
  }

  pushApp(
    deviceId: string,
    opts: { appId?: string; installationId?: string; config?: Record<string, unknown>; background?: boolean },
  ): Promise<string> {
    return this.request(
      "POST",
      `/v0/devices/${encodeURIComponent(deviceId)}/push_app`,
      compact({
        app_id: opts.appId,
        installationID: opts.installationId,
        config: opts.config,
        background: opts.background,
      }),
    ) as Promise<string>;
  }

  pushImage(
    deviceId: string,
    opts: { imageBase64: string; installationId?: string; background?: boolean },
  ): Promise<string> {
    return this.request(
      "POST",
      `/v0/devices/${encodeURIComponent(deviceId)}/push`,
      compact({
        image: opts.imageBase64,
        installationID: opts.installationId,
        background: opts.background,
      }),
    ) as Promise<string>;
  }
}
