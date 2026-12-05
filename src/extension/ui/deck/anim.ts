/**
 * anim.ts
 * ---------------------------------------------------------------------------
 * The Deck's animation state machine. It owns *when* the Deck may animate and
 * how far each timed gesture has progressed — never how the frame is painted.
 *
 * A modal dashboard must not hold the clock open: rendering is 0 FPS unless a
 * timed gesture is running (open, route change, key feedback). The exceptions
 * are the routes whose previews are live animations by definition — Motion's
 * preview strip and Appearance's live rail preview — where the component keeps
 * a slow consumer alive for as long as the route is open.
 *
 * `deckAnimFrame` is pure in (state, now), so frames are reproducible and the
 * renderer can be tested without a clock. The one deliberate exception is
 * `deckFrameMs`: the paint cadence answers to `WISHCRAFT_MOTION_FPS`, on the
 * same budget as the rail.
 * ---------------------------------------------------------------------------
 */

import {
  DURATION_MS,
  clamp01,
  decayEnvelope,
  ease,
  fpsOverride,
  frameMsForFps,
  phaseAt,
  progress,
  springAt,
} from "../../../motion/design.ts";
import type { DeckRoute } from "./types.ts";

export interface DeckAnim {
  openedAt: number;
  routeChangedAt: number;
  route: DeckRoute;
  lastInputAt: number;
  /** When the last confirm/key feedback fired. */
  pulseAt: number;
}

export interface DeckAnimFrame {
  /** Entrance progress, spring-eased so the frame lands with weight. */
  entrance: number;
  /** Route transition progress, cubic-eased left → right. */
  sweep: number;
  /** Key/selection feedback, decaying 1 → 0. */
  pulse: number;
  /** Slow breathing phase [0, 1) for live accents. */
  breathe: number;
  /** True while a timed gesture still needs frames. */
  active: boolean;
}

/** Entrance: the frame and its panes reveal in.
 * A dashboard open is a deliberate act, so it gets the slow duration. */
export const DECK_ENTRANCE_MS = DURATION_MS.slow;
/** Route changes are the most frequent transition: base duration. */
export const DECK_SWEEP_MS = DURATION_MS.base;
/** Key feedback must feel instant: quick duration. */
export const DECK_PULSE_MS = DURATION_MS.quick;
/** Paint cadence while a gesture runs, before any FPS override. */
export const DECK_FRAME_MS = 40;
/** Slow cadence that keeps a live-preview route alive. */
export const DECK_LIVE_FRAME_MS = 50;

/**
 * The Deck's paint cadence, on the same budget as the rail: an explicit
 * `frameMs` wins over the authored interval in the scheduler, so a hard-coded
 * value here would ignore `WISHCRAFT_MOTION_FPS` and repaint at a different
 * rhythm than everything else on screen.
 */
export function deckFrameMs(base = DECK_FRAME_MS): number {
  const fps = fpsOverride();
  return fps === null ? base : frameMsForFps(fps);
}

export function createDeckAnim(now: number, route: DeckRoute): DeckAnim {
  return { openedAt: now, routeChangedAt: now, route, lastInputAt: now, pulseAt: now };
}

/** Record a route change; returns the same object when nothing changed. */
export function noteDeckRoute(anim: DeckAnim, route: DeckRoute, now: number): DeckAnim {
  if (route === anim.route) return anim;
  return { ...anim, route, routeChangedAt: now };
}

/** Record operator input, so focus feedback can pulse. */
export function noteDeckInput(anim: DeckAnim, now: number): DeckAnim {
  return { ...anim, lastInputAt: now, pulseAt: now };
}

export function deckAnimFrame(anim: DeckAnim | null, now: number): DeckAnimFrame {
  if (!anim) {
    return { entrance: 1, sweep: 1, pulse: 0, breathe: phaseAt(now, 2600), active: false };
  }
  const entranceRaw = progress(now - anim.openedAt, DECK_ENTRANCE_MS);
  const sweepRaw = progress(now - anim.routeChangedAt, DECK_SWEEP_MS);
  const pulseRaw = decayEnvelope(now - anim.pulseAt, DECK_PULSE_MS / 2);
  return {
    // The spring overshoots on purpose; progress is clamped so callers can
    // treat it as "how much is revealed" without special-casing 1.0016.
    entrance: clamp01(springAt(entranceRaw)),
    sweep: ease("cubicOut", sweepRaw),
    pulse: pulseRaw,
    breathe: phaseAt(now, 2600),
    active: entranceRaw < 1 || sweepRaw < 1 || pulseRaw > 0.02,
  };
}

/** How long the current gesture still needs frames, in ms (0 = settled). */
export function deckAnimRemainingMs(anim: DeckAnim, now: number): number {
  const entrance = Math.max(0, DECK_ENTRANCE_MS - (now - anim.openedAt));
  const sweep = Math.max(0, DECK_SWEEP_MS - (now - anim.routeChangedAt));
  const pulse = Math.max(0, DECK_PULSE_MS - (now - anim.pulseAt));
  return Math.max(entrance, sweep, pulse);
}

/** Routes whose content is itself a live animation. */
export function routeIsLive(route: DeckRoute): boolean {
  return route === "motion" || route === "appearance" || route === "hearth";
}
