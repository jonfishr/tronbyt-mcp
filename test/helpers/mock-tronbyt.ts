import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export interface RecordedRequest {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
}

interface Route {
  status?: number;
  json?: unknown;
  text?: string;
}

export interface MockTronbyt {
  baseUrl: string;
  requests: RecordedRequest[];
  respond(method: string, path: string, route: Route): void;
  close(): Promise<void>;
}

export async function startMockTronbyt(): Promise<MockTronbyt> {
  const routes = new Map<string, Route>();
  const requests: RecordedRequest[] = [];

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      requests.push({
        method: req.method!,
        path: req.url!,
        headers: req.headers,
        body: raw ? JSON.parse(raw) : undefined,
      });
      const route = routes.get(`${req.method} ${req.url}`);
      if (!route) {
        res.writeHead(404, { "content-type": "text/plain" }).end("not found");
        return;
      }
      if (route.json !== undefined) {
        res
          .writeHead(route.status ?? 200, { "content-type": "application/json" })
          .end(JSON.stringify(route.json));
      } else {
        res
          .writeHead(route.status ?? 200, { "content-type": "text/plain" })
          .end(route.text ?? "");
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    respond: (method, path, route) => routes.set(`${method} ${path}`, route),
    close: () => new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}
