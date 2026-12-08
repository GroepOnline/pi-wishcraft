/**
 * Canonical glyph contract for terminal-native surfaces.
 *
 * Box drawing and braille are the structural alphabets. ASCII is a complete
 * first-class fallback, never a degraded afterthought. Emoji and pictographs
 * are intentionally absent: they are copy, not structure.
 */

export type GlyphAlphabet = "box" | "braille" | "ascii";
export type GlyphCapability = "unicode" | "ascii";

export interface GlyphSet {
  alphabet: GlyphAlphabet;
  frame: {
    topLeft: string;
    topRight: string;
    bottomLeft: string;
    bottomRight: string;
    horizontal: string;
    vertical: string;
    teeDown: string;
    teeUp: string;
    cross: string;
  };
  marks: {
    active: string;
    idle: string;
    success: string;
    warning: string;
    error: string;
    focus: string;
    trail: string;
  };
  braille: {
    blank: string;
    low: string;
    mid: string;
    high: string;
    full: string;
  };
}

export const BOX_GLYPHS: GlyphSet = {
  alphabet: "box",
  frame: {
    topLeft: "╭",
    topRight: "╮",
    bottomLeft: "╰",
    bottomRight: "╯",
    horizontal: "─",
    vertical: "│",
    teeDown: "┬",
    teeUp: "┴",
    cross: "┼",
  },
  marks: {
    active: "◆",
    idle: "·",
    success: "✓",
    warning: "△",
    error: "×",
    focus: "•",
    trail: "┄",
  },
  braille: { blank: "⠀", low: "⠄", mid: "⠆", high: "⠇", full: "⠿" },
};

export const ASCII_GLYPHS: GlyphSet = {
  alphabet: "ascii",
  frame: {
    topLeft: "+",
    topRight: "+",
    bottomLeft: "+",
    bottomRight: "+",
    horizontal: "-",
    vertical: "|",
    teeDown: "+",
    teeUp: "+",
    cross: "+",
  },
  marks: {
    active: "*",
    idle: ".",
    success: "ok",
    warning: "!",
    error: "x",
    focus: ">",
    trail: "-",
  },
  braille: { blank: " ", low: ".", mid: ":", high: "*", full: "#" },
};

export function resolveGlyphSet(ascii = false): GlyphSet {
  return ascii ? ASCII_GLYPHS : BOX_GLYPHS;
}

const STRUCTURAL_MARKS = new Set(Object.values(BOX_GLYPHS.marks));

/** A glyph is structural only when it belongs to the approved alphabets. */
export function isStructuralGlyph(char: string): boolean {
  if (char.length === 0) return false;
  for (const glyph of char) {
    const cp = glyph.codePointAt(0) ?? 0;
    const ascii = cp >= 0x20 && cp <= 0x7e;
    const box = cp >= 0x2500 && cp <= 0x257f;
    const braille = cp >= 0x2800 && cp <= 0x28ff;
    const geometric = cp >= 0x25a0 && cp <= 0x25ff;
    if (!ascii && !box && !braille && !geometric && !STRUCTURAL_MARKS.has(glyph)) return false;
  }
  return true;
}
