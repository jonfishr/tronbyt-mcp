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
