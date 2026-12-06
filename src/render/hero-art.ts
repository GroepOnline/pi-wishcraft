/**
 * Width-aware hero-art primitives. These are compositions of box-drawing and
 * braille structure, not clip art. Color is deliberately out of scope here:
 * callers paint rows through semantic palette roles.
 */
import { resolveGlyphSet, type GlyphSet } from "./glyph-contract.ts";
import { widthTier } from "./width-tiers.ts";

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
      "  +-----+  ",
      "  | pi  |  ",
      "  |  *  |  ",
      "  +--+--+  ",
      "     |     ",
      "     +     ",
    ];
  }
  return [
    "   ╭─────╮   ",
    "   │  π  │   ",
    "   │ ╱╲╱╲│   ",
    "   ╰──┬──╯   ",
    "      ┴      ",
  ];
}

function beacon(glyphs: GlyphSet): string[] {
  if (glyphs.alphabet === "ascii") {
    return [
      "      .      ",
      "     .:.     ",
      "    .:*:.    ",
      "   +-----+   ",
      "   | pi  |   ",
      "   |  :  |   ",
      "   +-----+   ",
    ];
  }
  return [
    "      ⠂      ",
    "     ⠂⠆⠂     ",
    "    ⠂⠆⠿⠆⠂    ",
    "   ╭─────╮   ",
    "   │  π  │   ",
    "   │  ┆  │   ",
    "   ╰─────╯   ",
  ];
}

/** Compose the enterprise mark for a terminal width. */
export function composeHeroArt(width: number, ascii = false): HeroArtFrame {
  const glyphs = resolveGlyphSet(ascii);
  const tier = widthTier(width);
  const motif = tier === "minimal" || tier === "compact" ? "mark" : "beacon";
  const source = motif === "beacon" ? beacon(glyphs) : piMark(glyphs);
  const artWidth = Number.isFinite(width) ? Math.max(1, Math.floor(width)) : 80;
  return {
    motif,
    lines: source.map((line) => center(line, artWidth)),
    width: artWidth,
    ascii,
  };
}
