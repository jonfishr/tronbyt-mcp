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

describe("renderText on 128x64 (2x displays)", () => {
  it("produces a 128x64 webp", async () => {
    const img = await pixels(await renderText({ text: "HI", width: 128, height: 64 }));
    expect(img.info.width).toBe(128);
    expect(img.info.height).toBe(64);
  });

  it("draws scale-2 glyph blocks", async () => {
    const img = await pixels(
      await renderText({ text: "A", color: "#ff0000", width: 128, height: 64, scale: 2 }),
    );
    // single 'A' at scale 2: line width 1*4*2-2 = 6 -> x0 = 61; block height 12 -> y0 = 26.
    // A row 0 is 0b010 -> on-pixel gx=1 covers x 63-64, y 26-27.
    expect(img.at(63, 26)).toEqual([255, 0, 0]);
    expect(img.at(64, 27)).toEqual([255, 0, 0]);
    expect(img.at(61, 26)).toEqual([0, 0, 0]); // gx=0 is off
  });

  it("fits 32 chars per line at native scale", async () => {
    const img = await pixels(
      await renderText({ text: "A".repeat(32), width: 128, height: 64, scale: 1 }),
    );
    // 32 chars: line width 32*4-1 = 127 -> x0 = 0; single line -> y0 = 29.
    // First A's row-0 pixel at x=1, last A's (col 31) at x = 31*4+1 = 125.
    expect(img.at(1, 29)).toEqual([255, 255, 255]);
    expect(img.at(125, 29)).toEqual([255, 255, 255]);
  });

  it("rejects an invalid scale", async () => {
    await expect(renderText({ text: "A", scale: 3 as never })).rejects.toThrow(/scale/);
  });

  it("rejects a non-positive width", async () => {
    await expect(renderText({ text: "A", width: 0 })).rejects.toThrow(/width/);
  });
});
