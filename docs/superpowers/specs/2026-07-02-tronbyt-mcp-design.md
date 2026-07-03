# tronbyt-mcp — Design Spec

**Date:** 2026-07-02
**Status:** Approved for implementation (autonomous session; see Decisions Made Autonomously)

## What

`tronbyt-mcp` is an MCP (Model Context Protocol) server that lets any MCP client — Claude
Code, Claude Desktop, or anything else speaking MCP over stdio — control a
[Tronbyt](https://github.com/tronbyt/server)-managed Tidbyt LED display. It wraps the
documented [Tronbyt server `/v0` REST API](https://github.com/tronbyt/server/blob/main/API.md)
and adds one convenience the raw API lacks: `push_text`, which renders a string into a
64×32 WebP client-side and pushes it to the display.

First of its kind: as of 2026-07-02 there is no Tidbyt/Tronbyt MCP server on GitHub or
registry.modelcontextprotocol.io.

## Why

Jon self-hosts tronbyt/server (v2.3.x) for a Tronbyt-flashed 64×32 Tidbyt. "Claude, put
X on my sign" currently requires hand-rolled curl. An MCP server makes the display a
first-class tool for any agent session — and is generally useful to the Tronbyt community.

## Decisions Made Autonomously

This spec was brainstormed in an autonomous session; Jon was not available for interactive
questions. Decisions below follow the task brief where it was explicit and documented
rationale where it was not. Flagged for Jon's review:

1. **TypeScript over Python** — the brief allowed either; the end goal "publish to npm"
   settles it. Stack: `@modelcontextprotocol/sdk` **v1.x stable (1.29.0)**, not the 2.0
   beta (`@modelcontextprotocol/server`), because a published package should not track a
   beta API surface. Migration to 2.0 when it goes stable is a v2 concern.
2. **`sharp` for WebP encoding** — prebuilt binaries, no system deps, Node ≥20.9 (Jon runs
   24). Pure-JS WebP encoders were rejected (lossless VP8L encoding is complex and the
   ecosystem options are unmaintained or wasm-heavy).
3. **Text rendering via embedded pixel font** (Tom Thumb / "Fixed4x6" 4×6 BDF, whose
   COPYRIGHT field is MIT — vendored with attribution), drawn
   onto a raw RGBA buffer and encoded by sharp — not SVG text, which depends on system
   fonts and renders blurry at 64×32. Deterministic output = pixel-exact tests.
4. **Single-device-by-default UX** — Tronbyt API keys are scoped to one device; every tool
   takes optional `device_id` and auto-resolves when the key sees exactly one device.
5. **`update_firmware_settings` excluded** — low-level and easy to brick a display with;
   out of scope for v1 (noted in README).
6. **No live-device smoke test in CI or this session** — no credentials on this machine.
   Ships with `scripts/smoke.sh` Jon can run against his server.

## Approaches Considered

- **A (chosen): TypeScript + official SDK v1.x + sharp.** Meets the npm goal, first-class
  SDK, testable in-process via `InMemoryTransport`.
- **B: Python FastMCP + Pillow.** Nicer imaging API, but cannot publish to npm; would
  ship PyPI + registry only. Rejected on the brief's end goal.
- **C: TypeScript without sharp** (delegate `push_text` to a server-side pixlet app via
  `push_app`). Zero native deps, but depends on which apps the user's server has
  installed — unreliable. Rejected.

## Architecture

Four small units, each independently testable:

```
src/
  config.ts   env → {baseUrl, apiKey, timeoutMs}; fails fast with a clear message
  client.ts   TronbytClient — thin typed fetch wrapper over /v0 (no MCP knowledge)
  render.ts   renderText(opts) → 64×32 WebP Buffer (uses font.ts glyph data)
  font.ts     Tom Thumb 4×6 glyph bitmaps (generated from upstream BDF, attributed)
  tools.ts    registerTools(server, client) — MCP tool definitions, zod schemas
  index.ts    bin entry: config + McpServer + StdioServerTransport
```

Data flow: MCP client → stdio → `tools.ts` (validate via zod) → `client.ts` (HTTP w/
Bearer key + timeout) → tronbyt/server → device. `push_text` inserts `render.ts` before
the raw-push call.

## Tool Surface (9 tools)

| Tool | Method + Path | Inputs |
|------|---------------|--------|
| `list_devices` | `GET /v0/devices` | — |
| `update_device` | `PATCH /v0/devices/{id}` | `device_id?`, `brightness?` (0–100), `interval_sec?`, `night_mode_enabled?`, `night_mode_app?`, `night_mode_brightness?`, `night_mode_start_time?`, `night_mode_end_time?`, `dim_mode_start_time?`, `dim_mode_brightness?`, `pinned_app?` |
| `reboot_device` | `POST /v0/devices/{id}/reboot` | `device_id?` |
| `list_installations` | `GET /v0/devices/{id}/installations` | `device_id?` |
| `update_installation` | `PATCH .../installations/{iname}` | `device_id?`, `installation_id`, `enabled?`, `pinned?`, `render_interval_min?`, `display_time_sec?` |
| `delete_installation` | `DELETE .../installations/{iname}` | `device_id?`, `installation_id` |
| `push_app` | `POST .../push_app` | `device_id?`, `app_id?`, `installation_id?`, `config?` (object), `background?` (default `false`) |
| `push_image` | `POST .../push` | `device_id?`, `image` (base64 WebP), `installation_id?`, `background?` |
| `push_text` | render + `POST .../push` | `device_id?`, `text`, `color?` (hex, default `#FFFFFF`), `background_color?` (hex, default `#000000`), `size?` (`auto`/`64x32`/`128x64`), `text_size?` (`auto`/`small`/`large`), `installation_id?` (default `text`), `background?` |

Conventions:
- Tool + param names are snake_case; the client maps to the API's mixed casing
  (`installationID`, `intervalSec`, `nightModeEnabled`, …).
- `background: false` (default) interrupts the display immediately; `true` queues into
  rotation without interrupting — mirrors the API and is documented per-tool so the model
  picks correctly.
- Results are pretty-printed JSON (or the API's plain-text confirmation) in a text
  content block. No `outputSchema` in v1 (YAGNI).
- Destructive/irreversible tools (`delete_installation`, `reboot_device`) carry MCP
  `annotations: { destructiveHint: true }` (and `push_*` with `background:false` carry
  none — they're interruptions, not damage).

## `push_text` Rendering

- Canvas 64×32 by default (128×64 for 2x displays — see the 2x amendment below),
  RGBA background fill, glyphs from Tom Thumb (3×5 glyphs in a 4×6 cell: 4px advance,
  6px line height — at scale 1 on 64×32: 16 chars/line, 5 lines max).
- Word-wrap on spaces (hard-break oversized words), lines centered horizontally, block
  centered vertically, truncated with `...` if it exceeds 5 lines.
- Encoded as **lossless** WebP via sharp (tiny at this size; no artifacts).
- Characters outside printable ASCII (0x20–0x7E) render as `?`.
- Font data generated at dev time by `scripts/gen-font.ts` from the upstream
  `tom-thumb.bdf`; the generated `font.ts` is committed (no runtime/network dependency).

## Configuration

| Env var | Required | Default | Notes |
|---------|----------|---------|-------|
| `TRONBYT_BASE_URL` | yes | — | e.g. `http://tronbyt.local:8000`; trailing slash tolerated |
| `TRONBYT_API_KEY` | yes | — | per-device key from the Tronbyt web UI |
| `TRONBYT_TIMEOUT_MS` | no | `10000` | per-request timeout |

One server instance ↔ one API key (↔ typically one device). Multiple devices = multiple
entries in the MCP client config. Missing required env → process exits 1 with a one-line
fix-it message (before the MCP handshake).

## Error Handling

- tronbyt/server returns plain-text errors with 400/401/404/500 — surfaced as MCP tool
  errors (`isError: true`) formatted `Tronbyt API error (404): <body>`, so the model can
  self-correct (e.g. bad `installation_id`).
- Network failure / timeout → tool error naming the base URL (typical cause: wrong
  `TRONBYT_BASE_URL` or server down). No retries in v1 (LAN service; the agent retries).
- Invalid inputs (bad hex color, empty text, brightness out of range) rejected by zod
  before any HTTP.

## Testing (TDD, vitest)

1. **`render.ts`** — decode output with sharp and assert: dimensions, background pixels,
   glyph pixels at computed positions, wrapping/truncation/centering, color parsing.
2. **`client.ts`** — ephemeral `node:http` mock of the /v0 API: auth header, paths,
   field-name mapping, error passthrough, timeout.
3. **`tools.ts`** — in-process MCP `Client` ↔ `InMemoryTransport` ↔ `McpServer` against
   the same HTTP mock: tool listing, schemas, happy paths, `isError` paths, device_id
   auto-resolution (one device vs. many).
4. **Smoke (manual)** — `scripts/smoke.sh`: list devices, push "HELLO" in background
   mode, delete the installation. Run by Jon with real env vars.

## Packaging & Publish

- npm: `tronbyt-mcp` (verified available), `"bin": {"tronbyt-mcp": "dist/index.js"}`,
  ESM, Node ≥20.9, `files: ["dist"]`, MIT, README-first. Usable as
  `npx -y tronbyt-mcp` in any MCP client config.
- MCP registry: `mcpName: io.github.jonfishr/tronbyt-mcp` in package.json +
  `server.json`; published with `mcp-publisher` (GitHub auth — requires Jon, interactive).
- v0.1.0 initial release.

## 2x (128×64) Display Support — amended 2026-07-02

Jon requested support for Tronbyt's larger "2x" displays (128×64: Tronbyt S3 Wide,
Raspberry Pi Wide). Ground truth from tronbyt/server `internal/data/models.go`:
`DeviceType.Supports2x()` is true for exactly the type slugs `tronbyt_s3_wide` and
`raspberrypi_wide`, and the `/v0` device payload's `type` field carries those slugs.
`push_app` needs no change — the server renders 2x for wide devices itself. This
amendment affects only client-side rendering.

**Approaches considered:**
- **A (chosen): size-aware client rendering.** Parameterize the renderer
  (width/height/scale), auto-detect canvas size from the device's `type`, offer
  explicit overrides.
- **B: keep rendering 64×32, rely on firmware upscaling.** Unverified firmware
  behavior, wastes the panel. Rejected.
- **C: always render 128×64, let the server downscale for 1x.** The server does not
  downscale raw pushes. Rejected.

**Design:**
- `renderText` gains `width`, `height` (default 64×32) and `scale` (glyph pixel
  multiplier, 1 or 2). Layout math derives from scaled metrics: chars/line =
  `floor(width / (4·scale))`, lines = `floor(height / (6·scale))`.
- `push_text` gains:
  - `size`: `"auto" | "64x32" | "128x64"` (default `"auto"`). Auto-detection fetches
    the device (`GET /v0/devices/{id}` when `device_id` is explicit; the device list
    already fetched for resolution otherwise) and maps `tronbyt_s3_wide` /
    `raspberrypi_wide` → 128×64, everything else (incl. missing/`other`) → 64×32.
    One HTTP round-trip either way.
  - `text_size`: `"auto" | "small" | "large"` (default `"auto"`). `large` draws each
    font pixel as a scale-2 block; `small` is the native 4×6 font. Auto = `large` on
    128×64 (16 chars × 5 lines — physically same-size text as 1x, matching how pixlet
    apps scale on 2x), `small` on 64×32. Explicit `small` on 128×64 gives
    32 chars × 10 lines; explicit `large` on 64×32 gives 8 chars × 2 lines (big text).
- `client.ts` gains `getDevice(deviceId)` (`GET /v0/devices/{id}`, documented in
  API.md).
- `push_image` behavior unchanged (any WebP passes through); its description now says
  64×32, or 128×64 for wide displays.

## Out of Scope (v1)

- `update_firmware_settings` (brickable), image fetch-by-URL, multiple fonts/sizes,
  animation (multi-frame WebP), HTTP transport, retries, structured `outputSchema`,
  tronbyt user-scoped (multi-device) keys if the server ever adds them.
