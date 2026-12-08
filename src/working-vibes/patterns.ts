/**
 * patterns.ts
 * ---------------------------------------------------------------------------
 * Generative working indicators: frame tables whose colour is part of the
 * motion. Each one is a different grammar — a spark that turns while it
 * breathes, a single point of light orbiting inside one cell, and a quiet
 * aurora that swells in place — so an operator can pick the one that matches
 * how they read a session. All are one to two terminal columns, and all are
 * painted from the same motion tokens as the Signal rail.
 * ---------------------------------------------------------------------------
 */

import type { SignalIndicator } from "../config/indicator-values.ts";
import type { WishcraftTokens } from "../config/types.ts";
import { fgRgbCode, mixOklab } from "../theme/colors.ts";
import { tokenRgb } from "../theme/token-palette.ts";

type Rgb = [number, number, number];
type PatternStyle = "scanner" | "comet" | "aurora";

/** Indicators whose frames are generated here rather than read from a table. */
export const PATTERN_STYLES: readonly SignalIndicator[] = ["scanner", "comet", "aurora"];

/** Portable stand-ins, used on ASCII terminals and in plain capture. */
const PATTERN_ASCII: Record<PatternStyle, readonly string[]> = {
  scanner: ["[ ]", "[=]", "[=]", "[ ]"],
  comet: ["-", "\\", "|", "/"],
  aurora: [".", "o", "O", "o"],
};

/** A corner block, ordered clockwise from the top-left. */
const COMET_GLYPHS = ["▘", "▝", "▗", "▖"] as const;

const INTERVAL_MS: Record<PatternStyle, number> = {
  scanner: 55,
  comet: 70,
  aurora: 90,
};

/** Cadence the pattern was authored at, for a surface that paints on its own clock. */
export function patternInterval(style: PatternStyle): number {
  return INTERVAL_MS[style];
}

export function isPatternStyle(style: string): style is PatternStyle {
  return (PATTERN_STYLES as readonly string[]).includes(style);
}

function ink(color: Rgb, glyph: string): string {
  return `${fgRgbCode(color)}${glyph}\x1b[39m`;
}

/**
 * Painted frames for one pattern. `full` is false below full motion: then the
 * pattern holds its calmest frame instead of animating.
 */
export function patternFrames(
  style: PatternStyle,
  tokens: Partial<WishcraftTokens> = {},
  ascii = false,
  full = true,
): { frames: string[]; intervalMs: number } {
  const plain = [...PATTERN_ASCII[style]];
  if (ascii) return { frames: full ? plain : [plain[0]!], intervalMs: INTERVAL_MS[style] };
  const hot = tokenRgb("motionHot", tokens);
  const trail = tokenRgb("motionTrail", tokens);
  if (style === "scanner") {
    // One cell fills from the left and drains again: a fill level, not a spinner.
    const glyphs = ["▏", "▎", "▍", "▌", "▋", "▊", "▉", "█", "▉", "▊", "▋", "▌", "▍", "▎"];
    const frames = glyphs.map((glyph, index) => {
      const level = index <= 7 ? index / 7 : (14 - index) / 7;
      return ink(mixOklab(trail, hot, 0.35 + 0.65 * level), glyph);
    });
    return { frames: full ? frames : [frames[7]!], intervalMs: INTERVAL_MS.scanner };
  }
  if (style === "comet") {
    // The point keeps its heat; the cell brightens as it swings past the top,
    // so one revolution reads as a single breath instead of a strobe.
    const frames = COMET_GLYPHS.map((glyph, index) => {
      const heat = 0.35 + 0.65 * ((1 + Math.cos((2 * Math.PI * index) / COMET_GLYPHS.length)) / 2);
      return ink(mixOklab(trail, hot, heat), glyph);
    });
    return { frames: full ? frames : [frames[0]!], intervalMs: INTERVAL_MS.comet };
  }
  // A level that swells in place: the cell itself grows instead of moving.
  const glyphs = ["▁", "▃", "▅", "▇", "▅", "▃"];
  const heat = [0, 0.35, 0.7, 1, 0.7, 0.35];
  const frames = glyphs.map((glyph, index) => ink(mixOklab(trail, hot, heat[index]!), glyph));
  return { frames: full ? frames : [frames[0]!], intervalMs: INTERVAL_MS.aurora };
}

const cache = new Map<string, { frames: string[]; intervalMs: number }>();

/**
 * Frame for one painted indicator at `tick`. Cached per style and colour set:
 * a 30 FPS rail must not rebuild its frames on every paint.
 */
export function indicatorFrame(
  style: SignalIndicator,
  tick: number,
  ascii: boolean,
  tokens: Partial<WishcraftTokens> = {},
): { frame: string; isPlain: boolean } {
  if (style === "orbit") {
    return { frame: (ascii ? "|/-\\" : "◐◓◑◒")[tick % 4]!, isPlain: true };
  }
  if (style === "braille") {
    return { frame: (ascii ? "|/-\\" : "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏")[tick % (ascii ? 4 : 10)]!, isPlain: true };
  }
  if (!isPatternStyle(style)) return { frame: "", isPlain: true };
  const key = `${style}|${ascii}|${tokens.motionHot ?? ""}|${tokens.motionTrail ?? ""}|${tokens.motionDim ?? ""}`;
  let spec = cache.get(key);
  if (!spec) {
    spec = patternFrames(style, tokens, ascii);
    cache.set(key, spec);
  }
  return { frame: spec.frames[tick % spec.frames.length]!, isPlain: false };
}
