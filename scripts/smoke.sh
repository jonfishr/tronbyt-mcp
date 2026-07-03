#!/usr/bin/env bash
# Smoke test against a real Tronbyt server. Non-destructive: pushes to the
# rotation in background mode, then deletes the pushed installation.
# Run from the repo root after `npm run build`:
#   TRONBYT_BASE_URL=http://tronbyt.local:8000 TRONBYT_API_KEY=xxx scripts/smoke.sh
set -euo pipefail

: "${TRONBYT_BASE_URL:?set TRONBYT_BASE_URL}"
: "${TRONBYT_API_KEY:?set TRONBYT_API_KEY}"
[ -f dist/render.js ] || { echo "dist/render.js missing — run: npm run build" >&2; exit 1; }

auth=(-H "Authorization: Bearer ${TRONBYT_API_KEY}")
base="${TRONBYT_BASE_URL%/}"

echo "== devices"
curl -fsS "${auth[@]}" "${base}/v0/devices"
echo

device=$(curl -fsS "${auth[@]}" "${base}/v0/devices" |
  node --input-type=module -e '
    let d = "";
    process.stdin.on("data", (c) => (d += c)).on("end", () => console.log(JSON.parse(d).devices[0].id));
  ')
echo "== using device: ${device}"

echo "== push_text HELLO (background)"
img_b64=$(node --input-type=module -e "
  const { renderText } = await import(new URL('dist/render.js', \`file://\${process.cwd()}/\`));
  const webp = await renderText({ text: 'HELLO from tronbyt-mcp', color: '#ffcc00' });
  process.stdout.write(webp.toString('base64'));
")
curl -fsS "${auth[@]}" -H 'Content-Type: application/json' \
  -d "{\"installationID\": \"tronbyt-mcp-smoke\", \"image\": \"${img_b64}\", \"background\": true}" \
  "${base}/v0/devices/${device}/push"
echo

echo "== cleanup"
curl -fsS -X DELETE "${auth[@]}" "${base}/v0/devices/${device}/installations/tronbyt-mcp-smoke"
echo
echo "smoke OK"
