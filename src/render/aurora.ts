/**
 * aurora.ts
 * ---------------------------------------------------------------------------
 * The frame's own light. Every border cell of the dashboard gets its own colour
 * sampled from a slowly drifting field, so the edge of the window breathes
 * instead of sitting there as a grey rectangle. Two octaves of value noise
 * drift the hue; the session's activity lifts the amplitude.
 *
 * The point is not decoration for its own sake: the border is the one surface
 * the eye always has in peripheral vision, so making it move with the session
 * is what turns a modal box into an instrument that is visibly alive.
 *
 * Pure in (index, length, now, drive) and colour-policy aware: with colour off
 * it returns nothing and callers fall back to their flat tone.
 * ---------------------------------------------------------------------------
 */

import { clamp01 } from "../motion/design.ts";
import { valueNoise, type MotionRampPalette, motionRampCode } from "../theme/colors.ts";

export interface AuroraFieldOptions {
  /** Position along this edge, 0..1. */
  position: number;
  /** Wall-clock reading in ms. */
  now: number;
  /** Session activity 0..1: idle smoulders, streaming flares. */
  drive?: number;
  /** Which edge, so opposite edges do not mirror each other exactly. */
  edge?: "top" | "bottom" | "left" | "right";
  /** Slows or speeds the drift; 1 is a 9-second cross-fade. */
  speed?: number;
  /** Raise for a gesture that should read across the whole frame. */
  flare?: number;
}

const EDGE_SEED: Record<NonNullable<AuroraFieldOptions["edge"]>, number> = {
  top: 3.1,
  bottom: 11.7,
  left: 23.9,
  right: 37.3,
};

/**
 * Ramp position (0 = hot, 1 = track) for one border cell: the aurora's hue
 * travels with position and time, so a border sweeps rather than flashes.
 */
export function auroraRampPosition(options: AuroraFieldOptions): number {
  const edge = options.edge ?? "top";
  const speed = options.speed ?? 1;
  const drive = clamp01(options.drive ?? 0.2);
  const flare = clamp01(options.flare ?? 0);
  const t = (options.now / 1000) * speed;
  const seed = EDGE_SEED[edge];
  // Two drifting octaves plus a slow positional wave: the crest travels along
  // the edge instead of every cell pulsing on the same beat.
  const drift = valueNoise(seed, t * 0.35);
  const shimmer = valueNoise(seed + 51, t * 1.1 + options.position * 2.3);
  const wave = 0.5 + 0.5 * Math.sin((options.position * 1.6 - t * 0.45) * Math.PI * 2);
  const mixed = 0.45 * wave + 0.35 * drift + 0.2 * shimmer;
  // Idle sits deep in the ramp (cool); activity pulls the crest toward the hot
  // end. A flare drags the whole edge hot at once.
  const pull = 0.55 * drive + 0.45 * flare;
  return clamp01(1 - mixed * (0.55 + 0.45 * pull) - 0.12 * pull);
}

/** ANSI for one border cell, or "" when colour is off. */
export function auroraCode(ramp: MotionRampPalette, options: AuroraFieldOptions): string {
  return motionRampCode(ramp, auroraRampPosition(options));
}

/** True when the field would paint anything at all. */
export function auroraActive(drive: number, flare = 0): boolean {
  return clamp01(drive) > 0.02 || clamp01(flare) > 0.02;
}
