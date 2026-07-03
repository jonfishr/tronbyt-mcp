# tronbyt-mcp Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An npm-publishable MCP stdio server (`tronbyt-mcp`) exposing 9 tools over the Tronbyt server `/v0` REST API, including client-side 64×32 text rendering.

**Architecture:** Four units — `config.ts` (env parsing), `client.ts` (typed fetch wrapper, no MCP knowledge), `render.ts`+`font.ts` (text → WebP via embedded Tom Thumb glyphs + sharp), `tools.ts` (MCP tool registration) — wired by a thin `index.ts` bin entry. Tests run against an ephemeral `node:http` mock of the API and an in-process MCP client.

**Tech Stack:** TypeScript (^5.9), ESM, `@modelcontextprotocol/sdk` ^1.29.0 (stable v1.x — NOT the 2.0 beta), `zod` ^3.25.1, `sharp` ^0.35.3, `vitest` ^4, `tsx` for dev scripts. Node ≥20.9.

## Global Constraints

- Package name `tronbyt-mcp`, version `0.1.0`, MIT, `"type": "module"`, `engines.node >=20.9.0`.
- SDK imports use the v1.x paths: `@modelcontextprotocol/sdk/server/mcp.js`, `.../server/stdio.js`, `.../client/index.js`, `.../inMemory.js`. Tool `inputSchema` is a **zod raw shape** (plain object of zod validators), not `z.object(...)`.
- Tool and parameter names snake_case; the client maps to API casing (`installationID`, `intervalSec`, `nightModeEnabled`, ...).
- All tool handlers return errors as `{ content: [{type:"text", text}], isError: true }` — never throw across the MCP boundary.
- Canvas is fixed 64×32; font cell 4×6 (3px glyphs, 4px advance, ascent 5, descent 1); max 16 chars/line, 5 lines.
- Env: `TRONBYT_BASE_URL` (required), `TRONBYT_API_KEY` (required), `TRONBYT_TIMEOUT_MS` (default 10000).
- Commit style: short imperative subject ("Add text renderer"), ending with `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.
- `scripts/tom-thumb.bdf` is already vendored in the repo (MIT per its COPYRIGHT field). Do not re-download.

---

### Task 1: Project scaffold + config

**Files:**
- Create: `package.json`, `tsconfig.json`, `.gitignore`, `LICENSE`, `src/config.ts`, `test/config.test.ts`

**Interfaces:**
- Produces: `loadConfig(env: Record<string, string | undefined>): Config` where `Config = { baseUrl: string; apiKey: string; timeoutMs: number }`. Throws `Error` with a one-line fix-it message. `baseUrl` has no trailing slash.

- [ ] **Step 1: Write scaffold files**

`package.json`:
```json
{
  "name": "tronbyt-mcp",
  "version": "0.1.0",
  "description": "MCP server for Tidbyt/Tronbyt LED displays — push text, images, and apps; manage brightness, night mode, and installations via tronbyt/server.",
  "license": "MIT",
  "author": "Jon Fisher",
  "type": "module",
  "bin": { "tronbyt-mcp": "dist/index.js" },
  "files": ["dist"],
  "engines": { "node": ">=20.9.0" },
  "scripts": {
    "build": "tsc",
    "test": "vitest run",
    "gen:font": "tsx scripts/gen-font.ts"
  },
  "repository": { "type": "git", "url": "git+https://github.com/jonfishr/tronbyt-mcp.git" },
  "keywords": ["mcp", "model-context-protocol", "tidbyt", "tronbyt", "led-matrix", "pixlet"],
  "mcpName": "io.github.jonfishr/tronbyt-mcp",
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.29.0",
    "sharp": "^0.35.3",
    "zod": "^3.25.1"
  },
  "devDependencies": {
    "@types/node": "^24.0.0",
    "tsx": "^4.22.0",
    "typescript": "^5.9.0",
    "vitest": "^4.1.0"
  }
}
```

`tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "outDir": "dist",
    "rootDir": "src",
    "skipLibCheck": true
  },
  "include": ["src"]
}
```

`.gitignore`:
```
node_modules/
dist/
```

`LICENSE`: standard MIT text, `Copyright (c) 2026 Jon Fisher`.

- [ ] **Step 2: Install dependencies**

Run: `npm install`
Expected: lockfile created, no errors. Then `npx tsc --version` → 5.9.x.

- [ ] **Step 3: Write the failing config test**

`test/config.test.ts`:
```ts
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
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npx vitest run test/config.test.ts`
Expected: FAIL — cannot find module `../src/config.js`.

- [ ] **Step 5: Implement `src/config.ts`**

```ts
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
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npx vitest run test/config.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json tsconfig.json .gitignore LICENSE src/config.ts test/config.test.ts
git commit -m "Scaffold project and add config loader"
```

---

### Task 2: Font data generated from the vendored BDF

**Files:**
- Create: `scripts/gen-font.ts`, `src/font.ts` (generated), `test/font.test.ts`
- Already present: `scripts/tom-thumb.bdf`

**Interfaces:**
- Produces (in `src/font.ts`): `GLYPH_WIDTH = 3`, `GLYPH_ADVANCE = 4`, `LINE_HEIGHT = 6`, `GLYPHS: Record<string, number[]>` — for every printable ASCII char (0x20–0x7E), 6 numbers, one per cell row top-to-bottom; bits 2..0 are pixels left-to-right (bit 2 = x0).

BDF facts (verified against the vendored file): every glyph has `DWIDTH 4 0`; `FONT_ASCENT 5`; bitmap rows are hex bytes with the MSB as the leftmost pixel; a glyph with `BBX w h xoff yoff` occupies cell rows `(5 - h - yoff)` through `(5 - h - yoff) + h - 1`.

- [ ] **Step 1: Write the failing font test**

`test/font.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { GLYPHS, GLYPH_ADVANCE, GLYPH_WIDTH, LINE_HEIGHT } from "../src/font.js";

describe("font", () => {
  it("has metrics matching the 4x6 cell", () => {
    expect(GLYPH_WIDTH).toBe(3);
    expect(GLYPH_ADVANCE).toBe(4);
    expect(LINE_HEIGHT).toBe(6);
  });

  it("covers all printable ASCII", () => {
    for (let c = 0x20; c <= 0x7e; c++) {
      const ch = String.fromCharCode(c);
      expect(GLYPHS[ch], `missing glyph for ${JSON.stringify(ch)}`).toBeDefined();
      expect(GLYPHS[ch]).toHaveLength(6);
    }
  });

  it("renders A as the known Tom Thumb bitmap", () => {
    // BDF: BBX 3 5 0 0, rows 40 A0 E0 A0 A0 -> cell rows 0-4
    expect(GLYPHS["A"]).toEqual([0b010, 0b101, 0b111, 0b101, 0b101, 0b000]);
  });

  it("places descenders in the bottom row", () => {
    // BDF: g has BBX 3 5 0 -1 -> occupies cell rows 1-5
    expect(GLYPHS["g"]![0]).toBe(0);
    expect(GLYPHS["g"]![5]).not.toBe(0);
  });

  it("space is blank", () => {
    expect(GLYPHS[" "]).toEqual([0, 0, 0, 0, 0, 0]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/font.test.ts`
Expected: FAIL — cannot find module `../src/font.js`.

- [ ] **Step 3: Write the generator**

`scripts/gen-font.ts`:
```ts
// Generates src/font.ts from the vendored Tom Thumb ("Fixed4x6") BDF.
// Run: npm run gen:font
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const bdf = readFileSync(join(here, "tom-thumb.bdf"), "utf8");

const ASCENT = 5;
const glyphs = new Map<number, number[]>();

for (const block of bdf.split("STARTCHAR").slice(1)) {
  const encoding = Number(/^ENCODING (\d+)$/m.exec(block)?.[1]);
  const bbx = /^BBX (-?\d+) (-?\d+) (-?\d+) (-?\d+)$/m.exec(block);
  const bitmap = /^BITMAP\n([\s\S]*?)^ENDCHAR/m.exec(block);
  if (!Number.isFinite(encoding) || encoding < 0x20 || encoding > 0x7e) continue;
  if (!bbx || !bitmap) throw new Error(`malformed glyph at encoding ${encoding}`);

  const [, , h, , yoff] = bbx.map(Number);
  const rows = bitmap[1]!.trim().split("\n").filter(Boolean);
  const cell = [0, 0, 0, 0, 0, 0];
  const top = ASCENT - h - yoff;
  rows.forEach((hex, i) => {
    cell[top + i] = (parseInt(hex, 16) >> 5) & 0b111; // top 3 bits, MSB = leftmost
  });
  glyphs.set(encoding, cell);
}

for (let c = 0x20; c <= 0x7e; c++) {
  if (!glyphs.has(c)) throw new Error(`BDF is missing printable ASCII ${c}`);
}

const entries = [...glyphs.entries()]
  .sort(([a], [b]) => a - b)
  .map(([code, cell]) => {
    const key = JSON.stringify(String.fromCharCode(code));
    const bits = cell.map((r) => `0b${r.toString(2).padStart(3, "0")}`).join(", ");
    return `  ${key}: [${bits}],`;
  })
  .join("\n");

writeFileSync(
  join(here, "..", "src", "font.ts"),
  `// GENERATED by scripts/gen-font.ts from scripts/tom-thumb.bdf — do not edit.
// Font: Tom Thumb / "Fixed4x6" by Brian J. Swetland & Robey Pointer (MIT).
export const GLYPH_WIDTH = 3;
export const GLYPH_ADVANCE = 4;
export const LINE_HEIGHT = 6;

export const GLYPHS: Record<string, number[]> = {
${entries}
};
`,
);
console.log(`wrote ${glyphs.size} glyphs to src/font.ts`);
```

- [ ] **Step 4: Generate and verify**

Run: `npm run gen:font && npx vitest run test/font.test.ts`
Expected: "wrote 95 glyphs", then PASS (5 tests). If the `A` bitmap assertion fails, inspect `scripts/tom-thumb.bdf` around `ENCODING 65` — the expected rows are `40 A0 E0 A0 A0`.

- [ ] **Step 5: Commit**

```bash
git add scripts/gen-font.ts scripts/tom-thumb.bdf src/font.ts test/font.test.ts
git commit -m "Add Tom Thumb font data generated from vendored BDF"
```

---

### Task 3: Text renderer

**Files:**
- Create: `src/render.ts`, `test/render.test.ts`

**Interfaces:**
- Consumes: `GLYPHS`, `GLYPH_ADVANCE`, `LINE_HEIGHT` from `src/font.ts`.
- Produces:
  - `renderText(opts: { text: string; color?: string; backgroundColor?: string }): Promise<Buffer>` — 64×32 lossless WebP. Throws on empty/whitespace text or bad hex color.
  - `wrapText(text: string, maxChars: number, maxLines: number): string[]` (exported for tests).
  - Constants `WIDTH = 64`, `HEIGHT = 32`.

Layout rules: split input on `\n`, then word-wrap each paragraph at 16 chars (hard-break words longer than 16); >5 lines → keep 5, truncate line 5 to 13 chars + `"..."`; non-ASCII chars render as `?`; each line centered horizontally (`x0 = floor((64 - (chars*4 - 1)) / 2)`, min 0), block centered vertically (`y0 = floor((32 - lines*6) / 2)`).

- [ ] **Step 1: Write the failing renderer test**

`test/render.test.ts`:
```ts
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { GLYPHS } from "../src/font.js";
import { HEIGHT, WIDTH, renderText, wrapText } from "../src/render.js";

async function pixels(webp: Buffer) {
  const { data, info } = await sharp(webp).raw().toBuffer({ resolveWithObject: true });
  return {
    info,
    at(x: number, y: number): [number, number, number] {
      const i = (y * info.width + x) * info.channels;
      return [data[i]!, data[i + 1]!, data[i + 2]!];
    },
  };
}

describe("wrapText", () => {
  it("wraps on word boundaries at 16 chars", () => {
    expect(wrapText("hello world this wraps", 16, 5)).toEqual(["hello world this", "wraps"]);
  });

  it("respects explicit newlines", () => {
    expect(wrapText("a\nb", 16, 5)).toEqual(["a", "b"]);
  });

  it("hard-breaks oversized words", () => {
    expect(wrapText("abcdefghijklmnopqrstu", 16, 5)).toEqual(["abcdefghijklmnop", "qrstu"]);
  });

  it("truncates past maxLines with ellipsis", () => {
    const lines = wrapText("one two three four five six seven eight nine ten", 4, 5);
    expect(lines).toHaveLength(5);
    expect(lines[4]!.endsWith("...")).toBe(true);
    expect(lines[4]!.length).toBeLessThanOrEqual(4);
  });
});

describe("renderText", () => {
  it("produces a 64x32 webp", async () => {
    const img = await pixels(await renderText({ text: "HI" }));
    expect(img.info.width).toBe(WIDTH);
    expect(img.info.height).toBe(HEIGHT);
  });

  it("fills the background and draws glyph pixels in the foreground color", async () => {
    const img = await pixels(await renderText({ text: "A", color: "#ff0000", backgroundColor: "#000080" }));
    expect(img.at(0, 0)).toEqual([0, 0, 128]); // corner = background
    // single 'A': line width 3 -> x0 = 30, block height 6 -> y0 = 13.
    // A's bitmap row 0 is 0b010 -> pixel at x0+1, y0.
    expect(img.at(31, 13)).toEqual([255, 0, 0]);
    expect(img.at(30, 13)).toEqual([0, 0, 128]); // A row 0 left pixel is off
  });

  it("defaults to white on black", async () => {
    const img = await pixels(await renderText({ text: "A" }));
    expect(img.at(0, 0)).toEqual([0, 0, 0]);
    expect(img.at(31, 13)).toEqual([255, 255, 255]);
  });

  it("accepts #rgb shorthand", async () => {
    const img = await pixels(await renderText({ text: "A", color: "#f00" }));
    expect(img.at(31, 13)).toEqual([255, 0, 0]);
  });

  it("renders non-ASCII as ?", async () => {
    const q = await renderText({ text: "?" });
    const snowman = await renderText({ text: "☃" });
    expect(snowman.equals(q)).toBe(true);
  });

  it("rejects empty text", async () => {
    await expect(renderText({ text: "   " })).rejects.toThrow(/text is empty/);
  });

  it("rejects a malformed color", async () => {
    await expect(renderText({ text: "A", color: "red" })).rejects.toThrow(/hex color/);
  });

  it("has a glyph for every printable ASCII char it may draw", () => {
    expect(Object.keys(GLYPHS)).toHaveLength(95);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/render.test.ts`
Expected: FAIL — cannot find module `../src/render.js`.

- [ ] **Step 3: Implement `src/render.ts`**

```ts
import sharp from "sharp";
import { GLYPHS, GLYPH_ADVANCE, LINE_HEIGHT } from "./font.js";

export const WIDTH = 64;
export const HEIGHT = 32;
const MAX_CHARS = Math.floor(WIDTH / GLYPH_ADVANCE); // 16
const MAX_LINES = Math.floor(HEIGHT / LINE_HEIGHT); // 5

export interface RenderTextOptions {
  text: string;
  color?: string;
  backgroundColor?: string;
}

export function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    const flush = () => {
      if (line) lines.push(line);
      line = "";
    };
    for (let word of paragraph.split(/\s+/).filter(Boolean)) {
      while (word.length > maxChars) {
        flush();
        lines.push(word.slice(0, maxChars));
        word = word.slice(maxChars);
      }
      if (!word) continue;
      const candidate = line ? `${line} ${word}` : word;
      if (candidate.length <= maxChars) {
        line = candidate;
      } else {
        flush();
        line = word;
      }
    }
    flush();
  }
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    const last = kept[maxLines - 1]!;
    kept[maxLines - 1] = last.slice(0, Math.max(0, maxChars - 3)) + "...";
    return kept;
  }
  return lines;
}

function parseHexColor(input: string, what: string): [number, number, number] {
  const m = /^#(?:([0-9a-f]{3})|([0-9a-f]{6}))$/i.exec(input);
  if (!m) throw new Error(`${what} must be a hex color like #fff or #ffcc00, got "${input}"`);
  const hex = m[2] ?? m[1]!.split("").map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

export async function renderText(opts: RenderTextOptions): Promise<Buffer> {
  const text = opts.text.trim();
  if (!text) throw new Error("text is empty");
  const fg = parseHexColor(opts.color ?? "#ffffff", "color");
  const bg = parseHexColor(opts.backgroundColor ?? "#000000", "background_color");

  const buf = Buffer.alloc(WIDTH * HEIGHT * 3);
  for (let i = 0; i < WIDTH * HEIGHT; i++) buf.set(bg, i * 3);

  const lines = wrapText(text, MAX_CHARS, MAX_LINES);
  const y0 = Math.floor((HEIGHT - lines.length * LINE_HEIGHT) / 2);

  lines.forEach((line, row) => {
    const lineWidth = line.length * GLYPH_ADVANCE - 1;
    const x0 = Math.max(0, Math.floor((WIDTH - lineWidth) / 2));
    for (let col = 0; col < line.length; col++) {
      const ch = line[col]!;
      const glyph = GLYPHS[ch] ?? GLYPHS["?"]!;
      for (let gy = 0; gy < LINE_HEIGHT; gy++) {
        const bits = glyph[gy]!;
        for (let gx = 0; gx < 3; gx++) {
          if (!(bits & (0b100 >> gx))) continue;
          const x = x0 + col * GLYPH_ADVANCE + gx;
          const y = y0 + row * LINE_HEIGHT + gy;
          if (x < WIDTH && y < HEIGHT) buf.set(fg, (y * WIDTH + x) * 3);
        }
      }
    }
  });

  return sharp(buf, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } })
    .webp({ lossless: true })
    .toBuffer();
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/render.test.ts`
Expected: PASS (12 tests).

- [ ] **Step 5: Commit**

```bash
git add src/render.ts test/render.test.ts
git commit -m "Add 64x32 text renderer"
```

---

### Task 4: Tronbyt API client + mock server helper

**Files:**
- Create: `src/client.ts`, `test/helpers/mock-tronbyt.ts`, `test/client.test.ts`

**Interfaces:**
- Produces (`src/client.ts`):
  ```ts
  class TronbytApiError extends Error { status: number; body: string }
  interface Device { id: string; displayName?: string; [k: string]: unknown }
  interface Installation { iname: string; name?: string; [k: string]: unknown }
  interface DevicePatch { brightness?: number; intervalSec?: number; nightModeEnabled?: boolean;
    nightModeApp?: string; nightModeBrightness?: number; nightModeStartTime?: string;
    nightModeEndTime?: string; dimModeStartTime?: string; dimModeBrightness?: number; pinnedApp?: string }
  interface InstallationPatch { enabled?: boolean; pinned?: boolean; renderIntervalMin?: number; displayTimeSec?: number }
  class TronbytClient {
    constructor(opts: { baseUrl: string; apiKey: string; timeoutMs?: number })
    listDevices(): Promise<Device[]>
    updateDevice(deviceId: string, patch: DevicePatch): Promise<unknown>
    rebootDevice(deviceId: string): Promise<string>
    listInstallations(deviceId: string): Promise<Installation[]>
    updateInstallation(deviceId: string, installationId: string, patch: InstallationPatch): Promise<unknown>
    deleteInstallation(deviceId: string, installationId: string): Promise<string>
    pushApp(deviceId: string, opts: { appId?: string; installationId?: string; config?: Record<string, unknown>; background?: boolean }): Promise<string>
    pushImage(deviceId: string, opts: { imageBase64: string; installationId?: string; background?: boolean }): Promise<string>
  }
  ```
- Produces (`test/helpers/mock-tronbyt.ts`):
  ```ts
  interface RecordedRequest { method: string; path: string; headers: Record<string, string | string[] | undefined>; body: unknown }
  interface MockTronbyt {
    baseUrl: string;
    requests: RecordedRequest[];
    respond(method: string, path: string, handler: { status?: number; json?: unknown; text?: string }): void;
    close(): Promise<void>;
  }
  function startMockTronbyt(): Promise<MockTronbyt>
  ```
  Unrouted requests get 404 text `"not found"`. `respond` keys are exact-match on `` `${method} ${path}` ``.

- [ ] **Step 1: Write the mock server helper**

`test/helpers/mock-tronbyt.ts`:
```ts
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
```

- [ ] **Step 2: Write the failing client test**

`test/client.test.ts`:
```ts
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
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run test/client.test.ts`
Expected: FAIL — cannot find module `../src/client.js`.

- [ ] **Step 4: Implement `src/client.ts`**

```ts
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

function compact<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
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
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run test/client.test.ts`
Expected: PASS (12 tests).

- [ ] **Step 6: Commit**

```bash
git add src/client.ts test/client.test.ts test/helpers/mock-tronbyt.ts
git commit -m "Add Tronbyt API client with mock-server tests"
```

---

### Task 5: MCP tools

**Files:**
- Create: `src/tools.ts`, `test/tools.test.ts`

**Interfaces:**
- Consumes: `TronbytClient`, `TronbytApiError` (Task 4); `renderText` (Task 3).
- Produces: `registerTools(server: McpServer, client: TronbytClient): void` registering exactly these tools: `list_devices`, `update_device`, `reboot_device`, `list_installations`, `update_installation`, `delete_installation`, `push_app`, `push_image`, `push_text`.

Behavior contract:
- Every device-scoped tool takes optional `device_id`. When omitted: 1 visible device → use it; 0 or >1 → error listing choices.
- Handler errors (including `TronbytApiError` and render errors) become `{ isError: true }` results with the error message as text — never a thrown MCP protocol error.
- `push_image` validates base64 + WebP magic (`RIFF....WEBP`) before POSTing.
- `push_text` renders via `renderText` and pushes with `installation_id` defaulting to `"text"`.
- `reboot_device` and `delete_installation` set `annotations: { destructiveHint: true }`; read-only tools set `annotations: { readOnlyHint: true }`.
- Object/array results are pretty-printed JSON; API confirmation strings pass through as-is.

- [ ] **Step 1: Write the failing tools test**

`test/tools.test.ts`:
```ts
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/tools.test.ts`
Expected: FAIL — cannot find module `../src/tools.js`.

- [ ] **Step 3: Implement `src/tools.ts`**

```ts
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { TronbytClient } from "./client.js";
import { renderText } from "./render.js";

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
  async function resolveDeviceId(explicit?: string): Promise<string> {
    if (explicit) return explicit;
    const devices = await client.listDevices();
    if (devices.length === 1) return devices[0]!.id;
    if (devices.length === 0) throw new Error("No devices visible to this API key.");
    const ids = devices.map((d) => d.id).join(", ");
    throw new Error(`This API key sees multiple devices — pass device_id. Devices: ${ids}`);
  }

  function tool<Shape extends z.ZodRawShape>(
    name: string,
    description: string,
    inputSchema: Shape,
    annotations: { readOnlyHint?: boolean; destructiveHint?: boolean },
    handler: (args: z.objectOutputType<Shape, z.ZodTypeAny>) => Promise<unknown>,
  ): void {
    server.registerTool(name, { description, inputSchema, annotations }, async (args) => {
      try {
        return ok(await handler(args as z.objectOutputType<Shape, z.ZodTypeAny>));
      } catch (error) {
        return fail(error);
      }
    });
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
      app_id: z.string().optional().describe('App identifier, e.g. "clock". Required unless installation_id names an existing installation.'),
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
    "Push a base64-encoded WebP image (ideally 64x32) directly to the display.",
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
    "Render text into a 64x32 image and push it to the display. Wraps at 16 chars/line, max 5 lines, printable ASCII only.",
    {
      device_id: deviceId,
      text: z.string().min(1).describe("Text to display. \\n forces a line break."),
      color: z.string().optional().describe('Text color as hex, e.g. "#ffcc00". Default white.'),
      background_color: z.string().optional().describe("Background hex color. Default black."),
      installation_id: z.string().default("text").describe('Name for this pushed image (default "text").'),
      background,
    },
    {},
    async (args) => {
      const webp = await renderText({
        text: args.text,
        color: args.color,
        backgroundColor: args.background_color,
      });
      const id = await resolveDeviceId(args.device_id);
      return client.pushImage(id, {
        imageBase64: webp.toString("base64"),
        installationId: args.installation_id,
        background: args.background,
      });
    },
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/tools.test.ts`
Expected: PASS (12 tests). Note: `update_device` with `brightness: 150` is rejected by the SDK's zod validation as a protocol-level error — the SDK converts it to an `isError` CallToolResult, so the test still sees `isError: true` and zero HTTP requests.

- [ ] **Step 5: Commit**

```bash
git add src/tools.ts test/tools.test.ts
git commit -m "Add MCP tool surface"
```

---

### Task 6: Bin entry + stdio E2E

**Files:**
- Create: `src/index.ts`, `test/e2e.test.ts`

**Interfaces:**
- Consumes: `loadConfig` (Task 1), `TronbytClient` (Task 4), `registerTools` (Task 5).
- Produces: `dist/index.js` executable — the npm `bin`.

- [ ] **Step 1: Implement `src/index.ts`**

```ts
#!/usr/bin/env node
import { createRequire } from "node:module";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { TronbytClient } from "./client.js";
import { loadConfig } from "./config.js";
import { registerTools } from "./tools.js";

const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    console.error(`tronbyt-mcp: ${(error as Error).message}`);
    process.exit(1);
  }

  const server = new McpServer({ name: "tronbyt", version });
  registerTools(server, new TronbytClient(config));
  await server.connect(new StdioServerTransport());
}

main().catch((error) => {
  console.error(`tronbyt-mcp: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
```

- [ ] **Step 2: Write the E2E test**

`test/e2e.test.ts`:
```ts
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
```

- [ ] **Step 3: Run the E2E test**

Run: `npx vitest run test/e2e.test.ts`
Expected: PASS (2 tests). If the build step fails on the `createRequire` package.json import, confirm `dist/index.js` sits one level below the repo root so `../package.json` resolves.

- [ ] **Step 4: Run the whole suite**

Run: `npm test`
Expected: all test files pass.

- [ ] **Step 5: Commit**

```bash
git add src/index.ts test/e2e.test.ts
git commit -m "Add stdio bin entry with end-to-end test"
```

---

### Task 7: README, smoke script, npm pack

**Files:**
- Create: `README.md`, `scripts/smoke.sh`

**Interfaces:**
- Consumes: the built package (Task 6).

- [ ] **Step 1: Write `README.md`**

Follow Jon's README style (airplanes-live-tronbyt): lead with what it is and why, config table, copy-pasteable examples, explicit out-of-scope list, MIT + attribution. Required sections:

1. **Title + one-paragraph pitch**: first MCP server for Tidbyt/Tronbyt displays; talks to a self-hosted [tronbyt/server](https://github.com/tronbyt/server) `/v0` API; "put it on my sign" from any MCP client.
2. **Quick start** — Claude Code and generic JSON config:
   ````markdown
   ```sh
   claude mcp add tronbyt -e TRONBYT_BASE_URL=http://tronbyt.local:8000 -e TRONBYT_API_KEY=<key> -- npx -y tronbyt-mcp
   ```
   ```json
   {
     "mcpServers": {
       "tronbyt": {
         "command": "npx",
         "args": ["-y", "tronbyt-mcp"],
         "env": {
           "TRONBYT_BASE_URL": "http://tronbyt.local:8000",
           "TRONBYT_API_KEY": "<per-device key from the Tronbyt web UI>"
         }
       }
     }
   }
   ```
   ````
3. **Configuration table** — the three env vars from the spec, one server instance per device key.
4. **Tools table** — all 9 tools, one line each, noting `background: false` = interrupt now vs `true` = queue in rotation.
5. **`push_text` details** — 16 chars × 5 lines, Tom Thumb 4×6, hex colors, ASCII-only, `\n` line breaks.
6. **Development** — `npm install`, `npm test`, `npm run build`, `scripts/smoke.sh` usage, `npm run gen:font` regenerates `src/font.ts`.
7. **Out of scope (v1)** — `update_firmware_settings` (deliberately excluded — brickable), 128×64 rendering, animation, image-by-URL, HTTP transport.
8. **License** — MIT; font attribution: Tom Thumb / "Fixed4x6" by Brian J. Swetland & Robey Pointer (MIT), vendored as `scripts/tom-thumb.bdf`.

- [ ] **Step 2: Write `scripts/smoke.sh`**

```bash
#!/usr/bin/env bash
# Smoke test against a real Tronbyt server. Non-destructive: pushes to the
# rotation in background mode, then deletes the pushed installation.
# Usage: TRONBYT_BASE_URL=http://tronbyt.local:8000 TRONBYT_API_KEY=xxx scripts/smoke.sh
set -euo pipefail

: "${TRONBYT_BASE_URL:?set TRONBYT_BASE_URL}"
: "${TRONBYT_API_KEY:?set TRONBYT_API_KEY}"

auth=(-H "Authorization: Bearer ${TRONBYT_API_KEY}")
base="${TRONBYT_BASE_URL%/}"

echo "== devices"
curl -fsS "${auth[@]}" "${base}/v0/devices"
echo

device=$(curl -fsS "${auth[@]}" "${base}/v0/devices" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).devices[0].id))')
echo "== using device: ${device}"

echo "== push_text HELLO (background)"
node -e '
import("./dist/render.js").catch(() => import("../dist/render.js")).then(async (m) => {
  const webp = await m.renderText({ text: "HELLO from tronbyt-mcp", color: "#ffcc00" });
  process.stdout.write(webp.toString("base64"));
});
' > /tmp/tronbyt-smoke.b64
curl -fsS "${auth[@]}" -H 'Content-Type: application/json' \
  -d "{\"installationID\": \"tronbyt-mcp-smoke\", \"image\": \"$(cat /tmp/tronbyt-smoke.b64)\", \"background\": true}" \
  "${base}/v0/devices/${device}/push"
echo

echo "== cleanup"
curl -fsS -X DELETE "${auth[@]}" "${base}/v0/devices/${device}/installations/tronbyt-mcp-smoke"
echo
echo "smoke OK"
```

Then: `chmod +x scripts/smoke.sh`. (Requires `npm run build` first; it reuses the real renderer.)

- [ ] **Step 3: Validate the package**

Run: `npm run build && npm pack --dry-run`
Expected: tarball contains `dist/*.js`, `package.json`, `README.md`, `LICENSE` — and no `src/`, `test/`, or `scripts/`. Verify `dist/index.js` starts with the shebang.

Run: `TRONBYT_BASE_URL=http://127.0.0.1:9 TRONBYT_API_KEY=x node dist/index.js < /dev/null`
Expected: starts (no output) and exits cleanly on EOF — proves the bin runs outside vitest.

- [ ] **Step 4: Commit**

```bash
git add README.md scripts/smoke.sh
git commit -m "Add README and smoke script"
```

---

### Task 8: MCP registry metadata

**Files:**
- Create: `server.json`

**Interfaces:**
- Consumes: package metadata (Task 1), README (Task 7).

- [ ] **Step 1: Write `server.json`** (MCP registry manifest; schema per registry docs)

```json
{
  "$schema": "https://static.modelcontextprotocol.io/schemas/2025-09-29/server.schema.json",
  "name": "io.github.jonfishr/tronbyt-mcp",
  "description": "Control Tidbyt/Tronbyt LED displays: push text, images, and apps; manage brightness, night mode, and installations.",
  "repository": {
    "url": "https://github.com/jonfishr/tronbyt-mcp",
    "source": "github"
  },
  "version": "0.1.0",
  "packages": [
    {
      "registryType": "npm",
      "registryBaseUrl": "https://registry.npmjs.org",
      "identifier": "tronbyt-mcp",
      "version": "0.1.0",
      "transport": { "type": "stdio" },
      "environmentVariables": [
        {
          "name": "TRONBYT_BASE_URL",
          "description": "Base URL of your tronbyt/server, e.g. http://tronbyt.local:8000",
          "isRequired": true,
          "format": "string"
        },
        {
          "name": "TRONBYT_API_KEY",
          "description": "Per-device API key from the Tronbyt web UI",
          "isRequired": true,
          "isSecret": true,
          "format": "string"
        }
      ]
    }
  ]
}
```

Before committing, verify the current schema URL and required fields against https://github.com/modelcontextprotocol/registry docs (`registry.modelcontextprotocol.io`); adjust field names if the schema has moved since 2026-07.

- [ ] **Step 2: Run the full suite one last time**

Run: `npm test`
Expected: all green.

- [ ] **Step 3: Commit**

```bash
git add server.json
git commit -m "Add MCP registry manifest"
```

Publishing itself (`npm publish`, `mcp-publisher publish`) requires Jon's npm auth + GitHub OAuth and happens outside this plan.

---

### Task 9: 2x (128×64) display support — added 2026-07-02

**Files:**
- Modify: `src/render.ts`, `src/client.ts`, `src/tools.ts`, `README.md`
- Modify: `test/render.test.ts`, `test/client.test.ts`, `test/tools.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 3–5.
- Produces:
  - `renderText` options gain `width?` (default 64), `height?` (default 32), `scale?`
    (1 | 2, default 1). Layout: chars/line = `floor(width / (4·scale))`, lines =
    `floor(height / (6·scale))`; glyph pixels drawn as scale×scale blocks.
  - `TronbytClient.getDevice(deviceId: string): Promise<Device>` — `GET /v0/devices/{id}`.
  - `push_text` gains `size` (`"auto" | "64x32" | "128x64"`, default auto) and
    `text_size` (`"auto" | "small" | "large"`, default auto). Auto size: device `type`
    slug in `{tronbyt_s3_wide, raspberrypi_wide}` (mirrors `DeviceType.Supports2x()` in
    tronbyt/server `internal/data/models.go`) → 128×64. Auto text_size: `large` (scale
    2) on 128×64, `small` (scale 1) on 64×32.

- [ ] **Step 1: Write failing tests** — render: 128×64 canvas at both scales with
  pixel-exact assertions (scale-2 'A' on 128×64: line width 6 → x0 61, y0 26 → block
  at (63,26)/(64,27) fg, (61,26) bg; 32×'A' at scale 1 fills row y0 29 from x 1 to
  x 125), plus width/scale validation errors. client: `getDevice` happy path. tools:
  auto-detect via omitted device_id (wide device in list), auto-detect via explicit
  device_id (GET route), `size: "64x32"` override on a wide device, `text_size:
  "small"` on wide.
- [ ] **Step 2: Verify new tests fail** (`npx vitest run`).
- [ ] **Step 3: Implement** render parameterization, `getDevice`, `resolveDevice`
  (full-object variant used by push_text; `resolveDeviceId` keeps its no-extra-GET
  behavior for other tools), push_text size/text_size params + descriptions,
  push_image description mentions 128×64.
- [ ] **Step 4: Full suite green** (`npm test`), README updated (push_text section,
  out-of-scope list loses the 2x line).
- [ ] **Step 5: Commit.**

## Self-Review Notes

- Spec coverage: 9 tools (Task 5), rendering rules (Tasks 2-3), config (Task 1), error handling (Tasks 4-5), packaging (Tasks 1, 7), registry (Task 8), smoke script (Task 7). Firmware endpoint intentionally absent, matching spec.
- Type consistency: `TronbytClient` signatures in Task 4's interface block match usage in Tasks 5-6; `renderText` options match between Tasks 3 and 5.
- The `update_device` out-of-range test relies on SDK-side zod validation returning `isError` — verified behavior of SDK v1.x `tools/call` handler (it catches validation failures and returns a tool error).
