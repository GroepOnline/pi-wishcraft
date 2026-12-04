/**
 * rail-wake.ts
 * ---------------------------------------------------------------------------
 * Sub-cell geometry for the Signal rail's wake.
 *
 * A terminal row gives one glyph per cell, so a head traveling 20 cells at
 * 30 FPS would visibly jump one cell at a time. Braille packs a 2×4 dot matrix
 * into that same cell, which buys two independent things:
 *
 *   - **two sub-columns per cell**, so the head's fractional position is
 *     sampled at half-cell resolution instead of rounding to a cell;
 *   - **four density levels per sub-column**, so the wake reads as an
 *     amplitude curve (an ember tail) instead of four flat glyph tiers.
 *
 * Everything here is pure in (column, position, phase): the rail, the gallery
 * strip and the composer preview all render the same curve.
 * ---------------------------------------------------------------------------
 */

import { clamp01, wave01, wakeAmplitude } from "../motion/design.ts";
import { brailleGlyph } from "../motion/frames.ts";

export interface WakeGeometry {
  /** Fractional head position in cells, 0..width-1. */
  pos: number;
  /** True while the head travels rightward; the wake trails to its left. */
  movingRight: boolean;
  /** Wake length in cells. */
  trailDepth: number;
  /** [0, 1) undulation phase for the travelling ripple. */
  timePhase: number;
}

/** Signed distance from a sub-column to the head: positive means behind it. */
export function subCellDistance(
  x: number,
  pos: number,
  movingRight: boolean,
): number {
  return movingRight ? pos - x : x - pos;
}

/** Signed distance from a cell's centre to the head. */
export function cellDistance(column: number, pos: number, movingRight: boolean): number {
  return subCellDistance(column, pos, movingRight);
}

/**
 * Undulation of the wake: a slow wave travelling away from the head, softened
 * so the tail breathes instead of pulsing in lockstep. Bounded to 0.72..1 so
 * the ripple never erases a dot.
 */
function ripple(distance: number, timePhase: number): number {
  return 0.72 + 0.28 * wave01(timePhase, -distance * 0.22);
}

/**
 * Fill level (0..1) of one sub-column, where 0 is empty and 1 is all four
 * braille dots. Only the trailing side of the head carries the wake: the
 * sub-columns at or ahead of it stay empty, which is what makes the tail read
 * as something the light left behind.
 */
export function subCellLevel(
  distance: number,
  trailDepth: number,
  timePhase: number,
): number {
  if (distance < 0.5) return 0;
  return clamp01(wakeAmplitude(distance, trailDepth) * ripple(distance, timePhase));
}

/**
 * Braille glyph for a wake cell. The two sub-columns sample the curve a
 * quarter-cell apart, which turns a flat bar into a visible slope — the
 * single biggest reason the wake reads as motion instead of as blocks.
 */
export function wakeGlyphAt(column: number, geometry: WakeGeometry): string {
  const left = subCellLevel(
    subCellDistance(column - 0.25, geometry.pos, geometry.movingRight),
    geometry.trailDepth,
    geometry.timePhase,
  );
  const right = subCellLevel(
    subCellDistance(column + 0.25, geometry.pos, geometry.movingRight),
    geometry.trailDepth,
    geometry.timePhase,
  );
  return brailleGlyph(left, right);
}

/** True when a cell carries any visible wake at all. */
export function hasWakeAt(column: number, geometry: WakeGeometry): boolean {
  const level = subCellLevel(
    subCellDistance(column, geometry.pos, geometry.movingRight),
    geometry.trailDepth,
    geometry.timePhase,
  );
  return level > 0.06;
}

/**
 * A one-row braille activity trace. The series is normalized against its own
 * peak, so the row shows the shape of the last N samples rather than an
 * absolute rate; used by the Deck's live rail, where the same sub-cell grammar
 * keeps the dashboard visually related to Signal.
 */
export function brailleTrace(
  values: readonly number[],
  width: number,
): string {
  if (width <= 0) return "";
  if (values.length === 0) return " ".repeat(width);
  // Without this the trace saturates: token rates arrive in the tens, and
  // clamping them to 0..1 would paint every active sample at full height.
  const scale = Math.max(...values);
  const out: string[] = [];
  for (let cell = 0; cell < width; cell++) {
    const from = Math.floor((cell / width) * values.length);
    const to = Math.max(from + 1, Math.floor(((cell + 1) / width) * values.length));
    const slice = values.slice(from, to);
    const peak = slice.length > 0 ? Math.max(...slice) : 0;
    const level = scale > 0 ? clamp01(peak / scale) : 0;
    out.push(brailleGlyph(level, level));
  }
  return out.join("");
}
