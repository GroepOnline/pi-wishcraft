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

function piMark(glyphs: GlyphSet): string[] {
  if (glyphs.alphabet === "ascii") {
    return [
      "  +------+  ",
      "  | |  | |  ",
      "  | |  | |  ",
      "  | |  | |  ",
      "  +-+  +--  ",
    ];
  }

  // Sub-cell pi monogram: the braille matrix gives the beam, stems and foot
  // serif continuous edges instead of the jagged one-cell box glyph.
  const canvas = createBrailleCanvas(12, 5);
  canvas.segment(2, 2, 19, 2);
  canvas.segment(3, 3, 18, 3);
  canvas.dot(1, 3);
  canvas.dot(20, 2);
  canvas.dot(20, 1);
  canvas.segment(6, 4, 5, 16);
  canvas.segment(7, 4, 6, 16);
  canvas.segment(3, 17, 8, 17);
  canvas.dot(3, 16);
  canvas.dot(8, 16);
  canvas.segment(15, 4, 16, 15);
  canvas.segment(16, 4, 17, 15);
  canvas.segment(16, 16, 19, 18);
  canvas.segment(15, 16, 18, 18);
  return canvas.lines();
}

function beacon(glyphs: GlyphSet): string[] {
  const mark = piMark(glyphs);
  if (glyphs.alphabet === "ascii") {
    return ["", ...mark, "", "  --------  "];
  }
  return ["", ...mark, "", "   ┄┄┄┄┄┄   "];
}

/** Compose the enterprise mark for a terminal width. */
export function composeHeroArt(width: number, ascii = false): HeroArtFrame {
  const glyphs = resolveGlyphSet(ascii);
  const artWidth = Number.isFinite(width) ? Math.max(1, Math.floor(width)) : 80;
  const motif = artWidth < 20 ? "mark" : "beacon";
  const source = motif === "beacon" ? beacon(glyphs) : piMark(glyphs);
  return {
    motif,
    lines: source.map((line) => center(line, artWidth)),
    width: artWidth,
    ascii,
  };
}
