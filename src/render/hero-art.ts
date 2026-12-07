/**
 * Width-aware hero-art primitives. These are compositions of box-drawing and
 * braille structure, not clip art. Color is deliberately out of scope here:
 * callers paint rows through semantic palette roles.
 */
import { resolveGlyphSet, type GlyphSet } from "./glyph-contract.ts";
import { createBrailleCanvas } from "./braille-canvas.ts";

export type HeroArtMotif = "mark" | "beacon";

export interface HeroArtFrame {
  motif: string;
  lines: string[];
  width: number;
  ascii: boolean;
}

function center(line: string, width: number): string {
  if (line.length >= width) return line.slice(0, width);
  const remaining = width - line.length;
  const left = Math.floor(remaining / 2);
  return " ".repeat(left) + line + " ".repeat(remaining - left);
}

function asciiMark(width: number): string[] {
  if (width < 14) {
    return [
      "+----+",
      "| || |",
      "| || |",
      "+-+ +-",
    ];
  }
  return [
    "  +------------+  ",
    "  |  |      |  |  ",
    "     |      |     ",
    "     |      |     ",
    "  +--+      +--+  ",
  ];
}

function drawPiMark(cols: number): string[] {
  // 2x4 sub-cell canvas. The proportions are a lowercase pi, not a drawing of
  // the letterbox around it: a weighted beam, paired upright stems, and two
  // small terminal feet. The negative channel between the stems is what makes
  // the mark read at terminal scale, so it is deliberately left empty.
  const canvas = createBrailleCanvas(cols, cols >= 18 ? 6 : 5);
  const sx = (x: number) => Math.round((x / 39) * (cols * 2 - 1));
  const sy = (y: number) => Math.round((y / 23) * ((cols >= 18 ? 6 : 5) * 4 - 1));
  const seg = (x0: number, y0: number, x1: number, y1: number) =>
    canvas.segment({ x0: sx(x0), y0: sy(y0), x1: sx(x1), y1: sy(y1) });

  // Beam: two rows, with small serif turns at both ends.
  seg(5, 3, 33, 3);
  seg(5, 4, 33, 4);
  seg(5, 4, 3, 5);
  seg(33, 3, 35, 1);
  seg(34, 4, 36, 2);

  // Paired stems. Their slight optical lean keeps the silhouette confident in
  // a braille matrix instead of reading as two construction wires.
  seg(13, 5, 13, 18);
  seg(14, 5, 13, 18);
  seg(25, 5, 26, 18);
  seg(26, 5, 27, 18);

  // Feet: left curls back into the mark, right exits as a small serif.
  seg(13, 18, 11, 20);
  seg(11, 20, 10, 21);
  seg(10, 21, 15, 21);
  seg(26, 18, 28, 20);
  seg(28, 20, 29, 21);
  seg(29, 21, 32, 21);
  return canvas.lines();
}

function piMark(glyphs: GlyphSet, width = 20): string[] {
  if (glyphs.alphabet === "ascii") return asciiMark(width);
  const cols = width < 12 ? 10 : width < 18 ? 12 : Math.max(18, Math.min(24, Math.floor(width * 0.72)));
  return drawPiMark(cols);
}

function beacon(glyphs: GlyphSet, width: number): string[] {
  const mark = piMark(glyphs, width);
  if (glyphs.alphabet === "ascii") {
    return ["", ...mark, "", "  ----------  "];
  }
  const ruleWidth = Math.max(10, Math.min(18, Math.floor(width * 0.42)));
  const rule = "┄".repeat(ruleWidth);
  return ["", ...mark, "", rule];
}

/** Compose the enterprise mark for a terminal width. */
export function composeHeroArt(width: number, ascii = false): HeroArtFrame {
  const glyphs = resolveGlyphSet(ascii);
  const artWidth = Number.isFinite(width) ? Math.max(1, Math.floor(width)) : 80;
  const motif = artWidth < 20 ? "mark" : "beacon";
  const source = motif === "beacon" ? beacon(glyphs, artWidth) : piMark(glyphs, artWidth);
  return {
    motif,
    lines: source.map((line) => center(line, artWidth)),
    width: artWidth,
    ascii,
  };
}
