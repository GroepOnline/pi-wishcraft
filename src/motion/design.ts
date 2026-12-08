/**
 * design.ts
 * ---------------------------------------------------------------------------
 * The motion design language: one place for the tempo, the easing curves and
 * the physics every surface shares.
 *
 * Before this module every animation carried its own magic number — a 220ms
 * punch here, a 96-tick breathing scene there, a 320ms impulse decay — so two
 * surfaces animated at neighbouring-but-different rhythms and nothing felt
 * composed. These tokens are the vocabulary; renderers pick a name, never a
 * number.
 *
 * Everything here is pure and deterministic in its arguments: the same
 * (kind, t) always returns the same value, so goldens and tests can pin the
 * curves without a clock.
 * ---------------------------------------------------------------------------
 */

/** Paint cadences in milliseconds. 0 FPS is the resting state. */
export const FRAME_MS = {
  /** Live work: the rail and glyphs. 30 FPS — the threshold where a terminal
   * still reads as motion rather than as stepping. */
  active: 33,
  /** Thinking and other calm states: half the frames, same smooth phase. */
  calm: 50,
  /** Idle breathing: the documented 8 FPS ceiling for ambient motion. */
  idle: 125,
  /** Reduced motion: state changes only, capped at the documented 3 FPS. */
  reduced: 333,
  /** Gallery previews: run hotter than production so a 90ms motion reads. */
  gallery: 16,
  /** Boot reveal ramp: 25 FPS, then every timer stops. */
  reveal: 40,
} as const;

/**
 * Durations in milliseconds. Names describe intent, not length, so a renderer
 * can say "this is a settle" and the design owns what a settle costs.
 */
export const DURATION_MS = {
  /** A state flip that must not read as an animation at all. */
  instant: 90,
  /** Cursor/key feedback. */
  quick: 160,
  /** Route changes, focus moves, border emphasis. */
  base: 240,
  /** Entrances and deliberate reveals. */
  slow: 400,
  /** Terminal gestures (success/error ripple). */
  settle: 900,
  /** How long idle keeps breathing after the last activity before the clock
   * is released entirely. */
  idleSettle: 45_000,
} as const;

/** Easing curves available to every renderer. */
export type EaseKind =
  | "linear"
  | "sine"
  | "cubicOut"
  | "cubicInOut"
  | "quartOut"
  | "expoOut"
  | "spring";

export function clamp01(value: number): number {
  // NaN has no position, so it reads as the start; ±Infinity is past the end,
  // not at it. Mapping Infinity to 0 made an overflowed elapsed time rewind.
  if (Number.isNaN(value)) return 0;
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

export function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

/** Hermite smoothstep between two edges. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Normalized easing. Every curve maps 0 → 0 and 1 → 1, except `spring`,
 * which overshoots slightly before settling — that overshoot is the point:
 * it makes an entrance land with weight instead of gliding to a stop.
 */
export function ease(kind: EaseKind, t: number): number {
  const x = clamp01(t);
  switch (kind) {
    case "sine":
      return (1 - Math.cos(Math.PI * x)) / 2;
    case "cubicOut":
      return 1 - (1 - x) ** 3;
    case "cubicInOut":
      return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
    case "quartOut":
      return 1 - (1 - x) ** 4;
    case "expoOut":
      return x >= 1 ? 1 : 1 - 2 ** (-10 * x);
    case "spring":
      return springAt(x);
    default:
      return x;
  }
}

/** Damping ratio and angular frequency of the shared spring. */
const SPRING_DAMPING = 6;
const SPRING_FREQUENCY = 9;

/**
 * Analytic spring step response, normalized to the unit interval:
 * 1 − e^(−ζωt)(cos ωt + (ζω/ω) sin ωt). At t=1 it has settled to ~1.002 and
 * peaks around 12% overshoot at ~0.3 — enough to feel alive, never bouncy.
 */
export function springAt(t: number): number {
  const x = clamp01(t);
  if (x <= 0) return 0;
  const decay = Math.exp(-SPRING_DAMPING * x);
  const angle = SPRING_FREQUENCY * x;
  return 1 - decay * (Math.cos(angle) + (SPRING_DAMPING / SPRING_FREQUENCY) * Math.sin(angle));
}

/** Same spring in real time, for callers holding a duration instead of a
 * normalized progress. */
export function springAtMs(elapsedMs: number, durationMs: number): number {
  if (durationMs <= 0) return 1;
  return springAt(elapsedMs / durationMs);
}

/** Progress through a fixed duration, clamped to [0, 1]. */
export function progress(elapsedMs: number, durationMs: number): number {
  if (durationMs <= 0) return 1;
  return clamp01(elapsedMs / durationMs);
}

/** Continuous phase in [0, 1) for a period, safe for negative time. */
export function phaseAt(elapsedMs: number, periodMs: number): number {
  if (!(periodMs > 0)) return 0;
  const phase = (elapsedMs % periodMs) / periodMs;
  return phase < 0 ? phase + 1 : phase;
}

/** Triangle wave 0 → 1 → 0 over one phase. */
export function triangleAt(phase: number): number {
  const p = phase - Math.floor(phase);
  return p <= 0.5 ? p * 2 : 2 - p * 2;
}

/**
 * Ping-pong traversal with eased turns: 0 → 1 → 0 over one phase, dwelling
 * longest at the edges when `eased`. This is the single geometry behind the
 * rail, the gallery strip and the composer preview.
 */
export function pingPongAt(phase: number, eased = true): number {
  const s = triangleAt(phase);
  if (!eased) return s;
  return s < 0.5 ? 2 * s * s : 1 - (-2 * s + 2) ** 2 / 2;
}

/** Gaussian bump around x=0, used for halos and pulses. */
export function bellAt(x: number, width = 1): number {
  if (width <= 0) return 0;
  const n = x / width;
  return Math.exp(-n * n);
}

/** 0..1 sine wave at a phase, offset by a per-index spatial shift. */
export function wave01(phase: number, offset = 0): number {
  return 0.5 + 0.5 * Math.sin((phase + offset) * Math.PI * 2);
}

/**
 * Amplitude of a wake cell `distance` cells behind the head. Falls off
 * exponentially — physical, unlike a linear ramp — and reaches a low floor
 * (~0.1 for the default trail depth) at the end of the trail, so the last cell
 * stays visible and the track picks up from there without a hard seam.
 */
export function wakeAmplitude(distance: number, trailDepth: number): number {
  if (!(distance > 0) || !(trailDepth > 0)) return 0;
  const tau = Math.max(0.8, trailDepth / 2.4);
  return Math.exp(-(distance - 0.5) / tau);
}

/** Default wake length in cells for a generator with no explicit trail. */
export const RAIL_TRAIL_DEFAULT = 4;

/**
 * Trail length scaled by motion speed: a slow head drags a long ember tail,
 * a fast one a short, sharp one. Clamped so the rail never loses its wake.
 */
export function trailForSpeed(baseTrail: number, speed: number, min = 2, max = 9): number {
  const norm = Number.isFinite(speed) ? Math.max(0.4, Math.min(2.5, speed)) : 1;
  return Math.max(min, Math.min(max, baseTrail * (1.35 - 0.35 * norm)));
}

/**
 * Head halo: how much the head cell bleeds into its neighbours. A hot core
 * with a soft edge is what makes a one-row rail read as a light source
 * travelling, not a glyph being replaced.
 */
export function headHalo(distance: number): number {
  return bellAt(distance, 0.85);
}

/** Decay used for one-shot kicks (ignition punches, key feedback). */
export function decayEnvelope(elapsedMs: number, halfLifeMs: number): number {
  if (!(halfLifeMs > 0)) return 0;
  if (!(elapsedMs > 0)) return 1;
  return 0.5 ** (elapsedMs / halfLifeMs);
}

/**
 * A configured FPS override from the environment, used by the scheduler and
 * the preview lab. Invalid or absent values fall back to the token default.
 */
export function fpsOverride(
  env: NodeJS.ProcessEnv = process.env,
  key = "WISHCRAFT_MOTION_FPS",
): number | null {
  const raw = env[key];
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.max(1, Math.min(120, value));
}

/** Frame period for a target FPS, clamped to a sane terminal budget. */
export function frameMsForFps(fps: number): number {
  if (!(fps > 0)) return FRAME_MS.reduced;
  return Math.max(8, Math.min(1000, Math.round(1000 / fps)));
}

/** Shared cadence for live powerline and Signal paint. */
export function activeFrameMs(env: NodeJS.ProcessEnv = process.env): number {
  const fps = fpsOverride(env);
  return fps === null ? FRAME_MS.active : frameMsForFps(fps);
}
