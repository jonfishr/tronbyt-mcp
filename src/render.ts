import sharp from "sharp";
import { GLYPHS, GLYPH_ADVANCE, LINE_HEIGHT } from "./font.js";

export const WIDTH = 64;
export const HEIGHT = 32;

export interface RenderTextOptions {
  text: string;
  color?: string;
  backgroundColor?: string;
  /** Canvas width in pixels. Default 64 (128 for 2x displays). */
  width?: number;
  /** Canvas height in pixels. Default 32 (64 for 2x displays). */
  height?: number;
  /** Glyph pixel multiplier: 2 doubles the 4x6 font. Default 1. */
  scale?: 1 | 2;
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
  const width = opts.width ?? WIDTH;
  const height = opts.height ?? HEIGHT;
  const scale = opts.scale ?? 1;
  if (!Number.isInteger(width) || width <= 0) throw new Error(`width must be a positive integer, got ${width}`);
  if (!Number.isInteger(height) || height <= 0) throw new Error(`height must be a positive integer, got ${height}`);
  if (scale !== 1 && scale !== 2) throw new Error(`scale must be 1 or 2, got ${scale}`);
  const fg = parseHexColor(opts.color ?? "#ffffff", "color");
  const bg = parseHexColor(opts.backgroundColor ?? "#000000", "background_color");

  const buf = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) buf.set(bg, i * 3);

  const advance = GLYPH_ADVANCE * scale;
  const lineHeight = LINE_HEIGHT * scale;
  const maxChars = Math.floor(width / advance);
  const maxLines = Math.floor(height / lineHeight);
  const lines = wrapText(text, maxChars, maxLines);
  const y0 = Math.floor((height - lines.length * lineHeight) / 2);

  lines.forEach((line, row) => {
    const lineWidth = line.length * advance - scale;
    const x0 = Math.max(0, Math.floor((width - lineWidth) / 2));
    for (let col = 0; col < line.length; col++) {
      const ch = line[col]!;
      const glyph = GLYPHS[ch] ?? GLYPHS["?"]!;
      for (let gy = 0; gy < LINE_HEIGHT; gy++) {
        const bits = glyph[gy]!;
        for (let gx = 0; gx < 3; gx++) {
          if (!(bits & (0b100 >> gx))) continue;
          for (let sy = 0; sy < scale; sy++) {
            for (let sx = 0; sx < scale; sx++) {
              const x = x0 + col * advance + gx * scale + sx;
              const y = y0 + row * lineHeight + gy * scale + sy;
              if (x < width && y < height) buf.set(fg, (y * width + x) * 3);
            }
          }
        }
      }
    }
  });

  return sharp(buf, { raw: { width, height, channels: 3 } })
    .webp({ lossless: true })
    .toBuffer();
}
