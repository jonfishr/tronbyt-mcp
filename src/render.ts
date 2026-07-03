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
