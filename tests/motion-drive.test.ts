import test from "node:test";
import assert from "node:assert/strict";
import {
  DRIVE_IMPULSE_MS,
  DRIVE_MAX_SPEED,
  DRIVE_MIN_SPEED,
  NEUTRAL_DRIVE,
  decayImpulse,
  drivePhase,
  tpsDrive,
} from "../src/motion/drive.ts";

/**
 * The TPS number and the motion read the same stream and want opposite things:
 * the number must stay calm (4s slow EMA), the motion must react (800ms fast
 * EMA). `tpsDrive` is the bridge, and its contract is narrow on purpose — it
 * changes how far the phase moves per frame, never how many frames are drawn.
 */

test("no measurements is a neutral drive", () => {
  assert.deepEqual(tpsDrive({}), NEUTRAL_DRIVE);
  assert.deepEqual(tpsDrive({ fast: 0, slow: 0 }), NEUTRAL_DRIVE);
});

test("a steady stream stays at the authored cadence", () => {
  const steady = tpsDrive({ fast: 40, slow: 40 });
  assert.equal(steady.speed, 1);
  assert.equal(steady.impulse, 0);
  assert.equal(steady.bursting, false);
});

test("a burst speeds the phase up and registers an impulse", () => {
  const burst = tpsDrive({ fast: 120, slow: 40 });
  assert.ok(burst.speed > 1, `expected >1, got ${burst.speed}`);
  assert.ok(burst.speed <= DRIVE_MAX_SPEED);
  assert.equal(burst.bursting, true);
  assert.ok(burst.impulse > 0);
});

test("a stall damps the phase without going below the floor", () => {
  const stall = tpsDrive({ fast: 5, slow: 80 });
  assert.ok(stall.speed < 1, `expected <1, got ${stall.speed}`);
  assert.ok(stall.speed >= DRIVE_MIN_SPEED);
  assert.equal(stall.bursting, false);
  assert.equal(stall.impulse, 0);
});

test("speed is clamped at both ends for absurd ratios", () => {
  assert.equal(tpsDrive({ fast: 10_000, slow: 1 }).speed, DRIVE_MAX_SPEED);
  assert.equal(tpsDrive({ fast: 0, slow: 10_000 }).speed, DRIVE_MIN_SPEED);
});

test("a fast EMA with no live slow EMA is not a burst (fast/0 is not infinity)", () => {
  assert.deepEqual(tpsDrive({ fast: 40, slow: 0 }), NEUTRAL_DRIVE);
  assert.deepEqual(tpsDrive({ fast: 40 }), NEUTRAL_DRIVE);
});

test("a caller's burst detector can drive the impulse on its own", () => {
  const driven = tpsDrive({ fast: 40, slow: 40, burst: 0.8 });
  assert.equal(driven.impulse, 0.8);
  assert.equal(driven.bursting, true);
  assert.equal(driven.speed, 1, "the detector must not fake a speed change");
});

test("an impulse decays to zero over its window", () => {
  assert.equal(decayImpulse(1, 1000, 1000), 1);
  assert.equal(decayImpulse(1, 1000, 1000 + DRIVE_IMPULSE_MS / 2), 0.5);
  assert.equal(decayImpulse(1, 1000, 1000 + DRIVE_IMPULSE_MS), 0);
  assert.equal(decayImpulse(1, 1000, 1000 + DRIVE_IMPULSE_MS * 10), 0);
  assert.equal(decayImpulse(0, 1000, 1000), 0);
});

test("phase = scaled tick plus the decaying impulse", () => {
  const drive = { speed: 2, impulse: 1, bursting: true };
  assert.equal(drivePhase(10, drive, 1000, 1000), 21);
  assert.equal(drivePhase(10, drive, 1000, 1000 + DRIVE_IMPULSE_MS), 20);
  assert.equal(drivePhase(10, drive, undefined, 1000), 20);
});

test("the neutral drive reproduces the authored tick exactly", () => {
  assert.equal(drivePhase(7, NEUTRAL_DRIVE, undefined, 1234), 7);
});
