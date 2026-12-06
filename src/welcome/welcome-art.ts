/**
 * Welcome overlay hero art.
 *
 * Structural scenes only: lantern pixel craft, the enterprise pi mark, or the
 * meteor field. The retired balloon clip-art motif is intentionally absent;
 * old settings migrate to lantern before normalization. Gradients are derived
 * from semantic token roles rather than hardcoded xterm/hex literals.
 */

import { meteorRow } from "../motion/meteor.ts";
import { ansi, colorEnabled } from "../theme/colors.ts";
import { tokenGradientRgb } from "../theme/token-palette.ts";
import type { WishcraftTokens } from "../config/types.ts";
import { composeHeroArt } from "../render/hero-art.ts";
import { centerText } from "./layout.ts";
import { renderLantern, LANTERN_WIDTH } from "./lantern.ts";

export type WelcomeArtTheme = "lantern" | "normal" | "meteor";

export const WELCOME_ART_THEMES: readonly WelcomeArtTheme[] = [
  "lantern",
  "normal",
  "meteor",
];

export const DEFAULT_WELCOME_ART: WelcomeArtTheme = "normal";

/** Coerce a settings value to a known theme, falling back to the default. */
export function normalizeWelcomeArt(value: unknown): WelcomeArtTheme {
  return WELCOME_ART_THEMES.includes(value as WelcomeArtTheme)
    ? (value as WelcomeArtTheme)
    : DEFAULT_WELCOME_ART;
}

export interface WelcomeArtOptions {
  /** Time source for animation; Date.now() is fine. */
  now?: number;
  /** Animate the lantern flame or shooting star. */
  animate?: boolean;
  tokens?: Partial<WishcraftTokens>;
  /** Animation cadence in milliseconds; defaults to the authored 160ms step. */
  frameMs?: number;
  /** Force ASCII hero geometry for accessibility. */
  ascii?: boolean;
}

const METEOR_HEIGHT = 8;
/** Colour a line left-to-right across a palette (non-space cells only). */
function horizontalGradient(line: string, palette: readonly string[]): string {
  const first = line.search(/\S/);
  if (first < 0) return line;
  let last = line.length - 1;
  while (last > first && line[last] === " ") last--;
  const span = Math.max(1, last - first);
  let result = "";
  for (let i = 0; i < line.length; i++) {
    const char = line[i]!;
    if (char === " ") {
      result += char;
      continue;
    }
    const colorIdx = Math.min(
      palette.length - 1,
      Math.floor(((i - first) / span) * (palette.length - 1)),
    );
    result += palette[colorIdx] + char + ansi.reset;
  }
  return result;
}

/** Colour a whole row with the palette entry for that row index. */
function rowColor(
  line: string,
  rowIndex: number,
  palette: readonly string[],
): string {
  const color = palette[Math.min(rowIndex, palette.length - 1)]!;
  let result = "";
  for (const char of line) {
    result += char !== " " ? color + char + ansi.reset : char;
  }
  return result;
}

/**
 * Render the chosen art as centred, coloured lines of the given width.
 * Falls back to the pi mark when a themed art cannot fit the column.
 */
export function renderWelcomeArt(
  theme: WelcomeArtTheme,
  width: number,
  opts: WelcomeArtOptions = {},
): string[] {
  const gradient = (steps: number) =>
    tokenGradientRgb("primary", "secondary", steps, opts.tokens).map((rgb) =>
      ansi.getFgAnsi(rgb[0], rgb[1], rgb[2]),
    );
  const frameMs = Math.max(40, opts.frameMs ?? 160);
  const motionNow = (opts.now ?? 0) * (160 / frameMs);
  const meteorGradient = gradient(METEOR_HEIGHT);
  const markGradient = gradient(8);

  if (theme === "meteor") {
    const color = colorEnabled();
    const phase = color && opts.animate ? Math.floor(motionNow / 160) : 3;
    return Array.from({ length: METEOR_HEIGHT }, (_, row) => {
      let line = meteorRow(width, row, phase, METEOR_HEIGHT);
      if (opts.ascii) line = line.replace(/✦/g, "*").replace(/✧/g, ".").replace(/·/g, ".").replace(/╱/g, "/");
      return color ? rowColor(line, row, meteorGradient) : line;
    });
  }

  const mark = composeHeroArt(width, opts.ascii === true).lines;
  if (!colorEnabled()) return mark;

  if (theme === "lantern" && !opts.ascii) {
    const lantern = renderLantern(
      { now: motionNow, still: !opts.animate },
      width,
    );
    if (lantern.length > 0 && LANTERN_WIDTH <= width) {
      return lantern.map((line) => centerText(line, width));
    }
  }

  return mark.map((line) => horizontalGradient(line, markGradient));
}
