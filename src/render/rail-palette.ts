/**
 * rail-palette.ts
 * ---------------------------------------------------------------------------
 * Colour and glyph painting for the Signal rail. Kept apart from the geometry
 * so the wake can be unit-tested as numbers and the palette as strings.
 *
 * The wake is a light source, not a list of tiers: near the head the colour is
 * the palette's hot stop whitened toward white, and it cools along a
 * perceptual Oklab ramp (hot → warm → cool → track) with an ease-out falloff.
 * Because every cell receives a continuous distance, neighbouring cells differ
 * by a couple of bytes instead of jumping a named colour — which is what makes
 * 30 FPS look like motion and not like banding.
 * ---------------------------------------------------------------------------
 */

import { visibleWidth } from "@earendil-works/pi-tui";
import { clamp01, headHalo } from "../motion/design.ts";
import {
  ansi,
  colorEnabled,
  emberFlicker,
  getFgAnsiCode,
  motionRampRgb,
  motionRampPalette,
  paletteRgb,
  whiten,
  type MotionRampPalette,
} from "../theme/colors.ts";

export interface RailPalette {
  /** Truecolor ramp available (colour on and glyphs are not ASCII-only). */
  trueColor: boolean;
  /** ANSI foregrounds for the non-truecolor fallback. */
  hot: string;
  model: string;
  path: string;
  dim: string;
  /** Hot→warm→cool→track ramp for the wake. */
  ramp: MotionRampPalette;
  hotRgb: [number, number, number];
  /** Overall brightness, including the event pulse and ember flicker. */
  glow: number;
  /** Extra whitening at the head (lantern geometries burn whiter). */
  headWhite: number;
  /** Wake length in cells. */
  trailDepth: number;
}

export interface RailPaletteOptions {
  trailDepth: number;
  ascii: boolean;
  /** Ignition punch 0..1 from the event switch. */
  punch: number;
  /** Lantern tie-in: ember/heat heads flicker with layered noise. */
  lantern: boolean;
  now: number;
}

/** ANSI foreground for a resolved truecolor string, respecting colour policy. */
export function paint(text: string, color: string): string {
  if (!color || !colorEnabled()) return text;
  return `${color}${text}${ansi.reset}`;
}

/**
 * Generators such as writing-reveal may contain several columns. A rail cell
 * must always occupy exactly one column or its layout drifts under animation,
 * so a first cluster that is wide (or empty) falls back instead.
 */
export function cellGlyph(value: string, fallback: string): string {
  const first = Array.from(value)[0];
  // A space is a valid one-column frame (mist-veil and ember-drift author
  // blank frames on purpose); swapping it for the fallback would flash a
  // bright head every cycle. Only wide or empty clusters fall back.
  return first !== undefined && visibleWidth(first) === 1 ? first : fallback;
}

export function createRailPalette(options: RailPaletteOptions): RailPalette {
  const flicker = options.lantern ? emberFlicker(7, options.now) : 0.5;
  const glow = Math.min(1.35, (options.lantern ? 0.84 + 0.16 * flicker : 1) * (1 + 0.3 * options.punch));
  return {
    trueColor: colorEnabled() && !options.ascii,
    hot: getFgAnsiCode("accent"),
    model: getFgAnsiCode("model"),
    path: getFgAnsiCode("path"),
    dim: getFgAnsiCode("sep"),
    ramp: motionRampPalette("accent", "sep"),
    hotRgb: paletteRgb("accent"),
    glow,
    headWhite: options.lantern ? 0.1 + 0.14 * flicker : 0.16,
    trailDepth: options.trailDepth,
  };
}

/**
 * Colour for a rail cell at fractional `distance` behind the head.
 * Continuous in distance: the same wake never steps through named tiers.
 */
export function railCellColor(distance: number, palette: RailPalette): string {
  if (!palette.trueColor) {
    if (distance <= 0.5) return palette.hot;
    if (distance <= 1.5) return palette.model;
    if (distance <= 2.5) return palette.path;
    return palette.dim;
  }
  if (distance <= 0.5) return headColor(palette);
  // Ease-out cooling: the glow lingers near the head and lets go smoothly.
  const t = clamp01((distance - 0.5) / Math.max(1, palette.trailDepth));
  const rampT = 1 - (1 - t) ** 1.6;
  const cooled = motionRampRgb(palette.ramp, rampT);
  const core = headHalo(distance) * 0.42 * palette.glow;
  const [r, g, b] = core > 0.01 ? whiten(cooled, Math.min(0.7, core)) : cooled;
  return ansi.getFgAnsi(r, g, b);
}

/** Hot core of the head: the palette's accent pushed toward white. */
export function headColor(palette: RailPalette): string {
  if (!palette.trueColor) return palette.hot;
  const [r, g, b] = whiten(palette.hotRgb, clamp01(palette.headWhite + (palette.glow - 1) * 0.2));
  return ansi.getFgAnsi(r, g, b);
}
