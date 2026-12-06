/**
 * Motion drive from the TPS ring.
 *
 * The status bar shows a TPS number and an animated rail. Both read the same
 * stream, but they want different things from it: the **number** must be calm
 * (a burst should not make the reading jitter, so it uses the 4s slow EMA), while
 * the **motion** should react immediately (a burst should feel like a burst, so
 * it uses the 800ms fast EMA).
 *
 * This module turns that pair into two pure numbers the renderer can use:
 *
 *   - `speed`   how much faster the frame phase advances. `1` is the authored
 *               cadence; a burst pushes it up, a stall pulls it down. Scaled by
 *               the fast/slow ratio, so a number that is merely high (a long
 *               steady stream) stays near 1 and does not race.
 *   - `impulse` a 0..1 kick that decays, for a one-off visual "hit" at the moment
 *               output accelerates. Purely additive phase, so it never changes
 *               the steady-state cadence.
 *
 * Both are clamped. This affects only how far the phase moves per frame — never
 * how many frames are drawn, which stays under `targetFps` (30 / 8 / 3 / 0).
 */

export const DRIVE_MIN_SPEED = 0.6;
export const DRIVE_MAX_SPEED = 2;
/** Ratio of fast/slow EMA that counts as "at the authored cadence". */
export const DRIVE_NEUTRAL_RATIO = 1;
/** Where a burst starts to register. */
export const DRIVE_BURST_RATIO = 1.6;
/** How long an impulse takes to fall to zero. */
export const DRIVE_IMPULSE_MS = 320;

export interface TpsDriveInput {
  /** 800ms EMA — reactive. */
  fast?: number;
  /** 4000ms EMA — what the number shows. */
  slow?: number;
  /** Extra phase, 0..1, from the caller's burst detector. */
  burst?: number;
}

export interface TpsDrive {
  /** Phase multiplier, clamped to [DRIVE_MIN_SPEED, DRIVE_MAX_SPEED]. */
  speed: number;
  /** Additive phase kick, 0..1. */
  impulse: number;
  /** Convenience: is this a burst right now? */
  bursting: boolean;
}

export const NEUTRAL_DRIVE: TpsDrive = { speed: 1, impulse: 0, bursting: false };

function finite(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/**
 * Speed and impulse for one frame.
 *
 * With no measurements, or with both EMAs at zero, the drive is neutral: an idle
 * bar must not drift faster or slower than the author tuned it. The ratio only
 * matters when both sides are alive, because `fast / 0` is not a burst.
 */
export function tpsDrive(input: TpsDriveInput): TpsDrive {
  const fast = finite(input.fast);
  const slow = finite(input.slow);
  const burst = finite(input.burst) ?? 0;
  if (fast === undefined || slow === undefined || slow <= 0) {
    return burst > 0
      ? { speed: NEUTRAL_DRIVE.speed, impulse: Math.min(1, burst), bursting: true }
      : NEUTRAL_DRIVE;
  }

  const ratio = fast / slow;
  // Above neutral the ratio lifts the speed; below neutral it damps it. The
  // curve is linear in log-ratio so a 4x stall and a 4x burst are symmetric.
  // Log-ratio so a 4x burst and a 4x stall are symmetric. The dampening branch
  // divides by the *positive* magnitude of log(min speed): both log terms are
  // negative below 1, and dividing one by the other would flip the sign.
  const lift =
    ratio >= DRIVE_NEUTRAL_RATIO
      ? Math.log(ratio) / Math.log(DRIVE_BURST_RATIO)
      : Math.log(ratio) / -Math.log(DRIVE_MIN_SPEED);
  const speed = Math.max(
    DRIVE_MIN_SPEED,
    Math.min(DRIVE_MAX_SPEED, 1 + lift * 0.5),
  );

  const bursting = ratio >= DRIVE_BURST_RATIO || burst > 0;
  const impulse = Math.max(
    bursting ? Math.min(1, (ratio - DRIVE_BURST_RATIO) / (DRIVE_BURST_RATIO * 2) + 0.5) : 0,
    Math.min(1, burst),
  );

  return { speed, impulse, bursting };
}

/**
 * Decay an impulse that was recorded at `atMs`.
 *
 * The renderer calls this per frame so the kick fades over `DRIVE_IMPULSE_MS`
 * without keeping any state of its own.
 */
export function decayImpulse(impulse: number, atMs: number, nowMs: number): number {
  if (!Number.isFinite(impulse) || impulse <= 0) return 0;
  const age = nowMs - atMs;
  if (!Number.isFinite(age) || age <= 0) return Math.min(1, impulse);
  if (age >= DRIVE_IMPULSE_MS) return 0;
  return Math.min(1, impulse) * (1 - age / DRIVE_IMPULSE_MS);
}

/**
 * Phase offset for one frame: the authored tick advanced by `speed`, plus the
 * decaying impulse converted to whole cells.
 */
export function drivePhase(
  tick: number,
  drive: TpsDrive,
  impulseAtMs: number | undefined,
  nowMs: number,
): number {
  const scaled = tick * drive.speed;
  const impulse =
    impulseAtMs === undefined ? 0 : decayImpulse(drive.impulse, impulseAtMs, nowMs);
  return scaled + impulse;
}
