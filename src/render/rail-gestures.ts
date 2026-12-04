/**
 * rail-gestures.ts
 * ---------------------------------------------------------------------------
 * Rail shapes that are not a travelling flow: the resting marker, the idle
 * breath, the compact squeeze, the fat-band stream and the terminal ripple.
 *
 * Split from `motion-rail.ts` so the sweep compositor stays readable and each
 * gesture can be pinned by a golden without pulling the whole rail in.
 * ---------------------------------------------------------------------------
 */

import { clamp01 } from "../tools/num.ts";
import { framesOf, rippleRings } from "../motion/frames.ts";
import { defaultMotionFor, getMotion } from "../motion/catalog.ts";
import { cellGlyph, paint } from "./rail-palette.ts";
import { fatBand } from "./motion-candidates.ts";
import { colorEnabled, getFgAnsiCode } from "../theme/colors.ts";

/** Map a scheduler tick to a repeating phase in the half-open range [0, 1). */
export function scene(duration: number, tick: number): number {
  return (((tick % duration) + duration) % duration) / duration;
}

/**
 * Resting rail on the ambient tick. A warm radial glow breathes and
 * shimmers per cell. The same tick always paints the same rail, so tests
 * can advance `runtime.tick` without sampling the wall clock.
 */
export function renderBreathingRail(
  tick: number,
  width: number,
  dim: string,
  model: string,
  hot: string,
): string {
  const idleDef = getMotion(defaultMotionFor("idle"));
  const idleFrames = idleDef ? framesOf(idleDef) : ["◌", "◎", "◈", "⬡", "◈", "◎"];
  const phase = scene(96, tick);
  const center = (width - 1) / 2;
  const built: string[] = [];
  for (let i = 0; i < width; i++) {
    const radial = Math.cos(((i - center) / Math.max(1, center)) * Math.PI * 0.5);
    const shimmer = 0.22 * Math.sin(phase * Math.PI * 2 + i * 0.9);
    const level = clamp01(radial * 0.9 + 0.1 + shimmer);
    if (level <= 0.45) {
      built.push(paint("─", dim));
      continue;
    }
    const frameIdx = Math.floor(level * (idleFrames.length - 1)) % idleFrames.length;
    const glyph = cellGlyph(idleFrames[frameIdx] ?? "", "·");
    const color = level > 0.72 ? hot : model;
    built.push(paint(glyph, color));
  }
  return built.join("");
}

/** Static idle rail. Reduced and off motion never lease a consumer, so the
 * marker must not change between unrelated repaints. */
export function renderIdleRail(
  width: number,
  ascii: boolean,
  track: string,
  dim: string,
): string {
  const center = Math.floor(width / 2);
  return Array.from({ length: width }, (_, index) =>
    paint(index === center ? (ascii ? "." : "⋄") : track, dim),
  ).join("");
}

/** Topographic streaming rail. One row, so the footer layout does not grow. */
export function renderFatBandRail(
  tick: number,
  width: number,
  ascii: boolean,
  hot: string,
): string {
  // Lab renderers index by whole ticks; floor fractional ticks for them.
  const [top] = fatBand(Math.floor(tick), ascii, width);
  if (!top) return "";
  if (ascii || !colorEnabled()) return top;
  const peak = /[▆▇█]/;
  const body = getFgAnsiCode("model");
  return Array.from(top)
    .map((glyph) => paint(glyph, peak.test(glyph) ? hot : body))
    .join("");
}

/**
 * Compaction squeeze: two fronts close in on the centre while the core fills,
 * then release. Pure in tick so the finite gesture can be pinned.
 */
export function renderCompactRail(
  tick: number,
  width: number,
  ascii: boolean,
  headGlyph: (tick: number, distance: number) => string,
  cellColor: (distance: number) => string,
): string {
  const half = Math.floor(width / 2);
  const phase = tick % (half * 2);
  const inward = phase < half ? phase : half * 2 - phase;
  // Round the closing fronts to whole cells: fractional ticks must not make
  // the head cells vanish on exact column comparisons.
  const left = Math.round(inward);
  const right = width - 1 - left;
  const core = ascii ? "=" : "━";
  const track = ascii ? "-" : "─";
  const dim = getFgAnsiCode("sep");

  return Array.from({ length: width }, (_, index) => {
    if (index === left || index === right) {
      return paint(headGlyph(tick, 0), cellColor(0));
    }
    if (index > left && index < right) {
      const distance = Math.min(index - left, right - index);
      return paint(core, cellColor(distance));
    }
    return paint(track, dim);
  }).join("");
}

/**
 * One-shot ripple for terminal events (success/warning/error): rings expand
 * from the rail center — a hot core ring with a dimmer trailing echo — so
 * the rail reads as a pulse echoing outward. Pure in tick; once the gesture
 * ends the scheduler settles back to idle and the rail costs zero frames.
 */
export function renderRippleRail(
  tick: number,
  width: number,
  hot: string,
  dim: string,
): string {
  const rings = rippleRings(tick, width, 6).filter((ring) => ring.life > 0);
  return Array.from({ length: width }, (_, index) => {
    let life = 0;
    for (const ring of rings) {
      const d = Math.min(Math.abs(index - ring.left), Math.abs(index - ring.right));
      if (d <= 0.75) life = Math.max(life, ring.life);
    }
    if (life > 0) {
      const glyph = life > 0.55 ? "●" : life > 0.25 ? "◆" : "◇";
      return paint(glyph, life > 0.5 ? hot : dim);
    }
    return paint("─", dim);
  }).join("");
}

/**
 * ASCII sweep: the directional comet used on terminals without truecolor or
 * when motion is forced to ASCII. Glyph tiers are intentional here — a
 * monochrome rail has no gradient to carry the falloff, so the glyphs do.
 */
export function renderAsciiSweepRail(
  tick: number,
  width: number,
  pos: number,
  movingRight: boolean,
  trailDepth: number,
  track: string,
  headGlyph: (tick: number, distance: number) => string,
  cellColor: (distance: number) => string,
  dim: string,
): string {
  const cells: Array<{ index: number; kind: "head" | "trail" | "track"; distance: number }> = [];
  for (let index = 0; index < width; index++) {
    const distance = movingRight ? pos - index : index - pos;
    if (distance > -0.5 && distance <= 0.5) {
      cells.push({ index, kind: "head", distance: 0 });
    } else if (distance > 0.5 && distance <= trailDepth + 0.5) {
      cells.push({ index, kind: "trail", distance });
    } else {
      cells.push({ index, kind: "track", distance });
    }
  }
  return cells
    .map((cell) => {
      if (cell.kind === "head") return paint(headGlyph(tick, 0), cellColor(0));
      if (cell.kind === "trail") {
        return paint(headGlyph(tick, Math.round(cell.distance)), cellColor(cell.distance));
      }
      return paint(track, dim);
    })
    .join("");
}
