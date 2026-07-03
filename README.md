# tronbyt-mcp

An [MCP](https://modelcontextprotocol.io) server for **Tidbyt / Tronbyt LED displays**.
Point it at a self-hosted [tronbyt/server](https://github.com/tronbyt/server) and any MCP
client — Claude Code, Claude Desktop, or anything else that speaks MCP over stdio — can
put things on your sign: push text or images, activate apps, manage the rotation, set
brightness and night mode.

"Claude, put *BREAD'S DONE* on the sign in amber" becomes a tool call.

## Quick start

Claude Code:

```sh
claude mcp add tronbyt \
  -e TRONBYT_BASE_URL=http://tronbyt.local:8000 \
  -e TRONBYT_API_KEY=<key> \
  -- npx -y tronbyt-mcp
```

Any MCP client (JSON config):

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

## Configuration

| Env var | Required | Default | Notes |
|---------|----------|---------|-------|
| `TRONBYT_BASE_URL` | yes | — | Your tronbyt/server, e.g. `http://tronbyt.local:8000` |
| `TRONBYT_API_KEY` | yes | — | Per-device API key from the Tronbyt web UI |
| `TRONBYT_TIMEOUT_MS` | no | `10000` | Per-request timeout |

Tronbyt API keys are scoped to a single device, so one server entry maps to one display.
Multiple displays: add one `mcpServers` entry per device key. When a key sees exactly one
device, every tool's `device_id` parameter can be omitted.

## Tools

| Tool | What it does |
|------|--------------|
| `list_devices` | Devices visible to the key: brightness, night mode, pinned app, last seen |
| `update_device` | Set brightness, rotation interval, night/dim mode, pinned app |
| `reboot_device` | Reboot the display |
| `list_installations` | Apps installed on the device, with state and config |
| `update_installation` | Enable/disable, pin/unpin, or retime an installation |
| `delete_installation` | Remove an installation and its rendered images |
| `push_app` | Render a server-side app (with optional config) and show it |
| `push_image` | Push a base64 WebP (64×32, or 128×64 for wide displays) straight to the display |
| `push_text` | Render text to a display-sized WebP locally and push it |

Push tools take `background`: `false` (default) interrupts the display and shows the
push immediately; `true` saves it into the rotation without interrupting.

### `push_text`

Text is rendered with the [Tom Thumb](https://robey.lag.net/2010/01/23/tiny-monospace-font.html)
3×5 pixel font, word-wrapped and centered. Printable ASCII only; `\n` forces a line
break. Colors are hex (`#ffcc00`), default white on black.

Canvas size is detected from the device type (`size: "auto"`): standard displays get
64×32, wide/2x displays (`tronbyt_s3_wide`, `raspberrypi_wide`) get 128×64. On wide
displays the font is doubled by default — same 16 chars × 5 lines, twice the pixels.
Pass `text_size: "small"` for native-size glyphs (32 chars × 10 lines), or override
the detection entirely with `size: "64x32"` / `"128x64"`.

## Development

```sh
npm install
npm test            # vitest: unit + in-process MCP + stdio e2e (builds first)
npm run build       # tsc -> dist/
npm run gen:font    # regenerate src/font.ts from scripts/tom-thumb.bdf
```

Smoke test against a real server (non-destructive — pushes to the rotation in
background mode, then deletes the installation). Run from the repo root after a build:

```sh
TRONBYT_BASE_URL=http://tronbyt.local:8000 TRONBYT_API_KEY=<key> scripts/smoke.sh
```

## Out of scope (v1)

- `update_firmware_settings` — deliberately excluded; a bad value can leave a display
  unreachable
- Animation (multi-frame WebP), image-by-URL
- HTTP transport (stdio only)

## License

MIT. The bundled pixel font is Tom Thumb / "Fixed4x6" by Brian J. Swetland and Robey
Pointer (MIT), vendored as `scripts/tom-thumb.bdf`. This project is not affiliated with
Tidbyt (the company) or the Tronbyt project.
