import assert from "node:assert/strict";
import test from "node:test";
import {
  DURATION_MS,
  FRAME_MS,
  bellAt,
  clamp01,
  decayEnvelope,
  ease,
  fpsOverride,
  frameMsForFps,
  headHalo,
  phaseAt,
  pingPongAt,
  progress,
  springAt,
  trailForSpeed,
  triangleAt,
  wakeAmplitude,
  wave01,
} from "../src/motion/design.ts";

test("frame budget keeps the documented ordering", () => {
  assert.ok(FRAME_MS.active < FRAME_MS.calm);
  assert.ok(FRAME_MS.calm < FRAME_MS.idle);
  assert.ok(FRAME_MS.idle < FRAME_MS.reduced);
  // 30 FPS while work is happening is the motion design contract.
  assert.equal(Math.round(1000 / FRAME_MS.active), 30);
  // The idle ceiling stays at the 8 FPS the roadmap documents.
  assert.equal(Math.round(1000 / FRAME_MS.idle), 8);
});

test("durations are ordered from instant to settle", () => {
  const order = [
    DURATION_MS.instant,
    DURATION_MS.quick,
    DURATION_MS.base,
    DURATION_MS.slow,
    DURATION_MS.settle,
    DURATION_MS.idleSettle,
  ];
  for (let i = 1; i < order.length; i++) {
    assert.ok(order[i]! > order[i - 1]!, `duration ${i} must be longer than ${i - 1}`);
  }
});

test("every easing curve is pinned at both ends and monotone for the cubic family", () => {
  for (const kind of ["linear", "sine", "cubicOut", "cubicInOut", "quartOut", "expoOut"] as const) {
    assert.equal(ease(kind, 0), 0, `${kind} at 0`);
    assert.ok(Math.abs(ease(kind, 1) - 1) < 1e-6, `${kind} at 1`);
  }
  // The spring settles just above its target — that is the overshoot, not an
  // error; callers that need a reveal fraction clamp it.
  assert.equal(ease("spring", 0), 0);
  assert.ok(Math.abs(ease("spring", 1) - 1) < 0.01);
  for (const kind of ["linear", "sine", "cubicOut", "cubicInOut", "quartOut"] as const) {
    let previous = -1;
    for (let i = 0; i <= 40; i++) {
      const value = ease(kind, i / 40);
      assert.ok(value >= previous, `${kind} dipped at t=${i / 40}`);
      previous = value;
    }
  }
  // Out-of-range input clamps rather than extrapolating.
  assert.equal(ease("cubicOut", -2), 0);
  assert.equal(ease("cubicOut", 2), 1);
});

test("the shared spring overshoots once and settles", () => {
  let peak = 0;
  for (let i = 0; i <= 100; i++) peak = Math.max(peak, springAt(i / 100));
  assert.ok(peak > 1.02, `expected a visible overshoot, peak ${peak}`);
  assert.ok(peak < 1.2, `overshoot must stay subtle, peak ${peak}`);
  assert.ok(springAt(1) > 0.99);
  assert.equal(springAt(0), 0);
});

test("phaseAt wraps continuously for positive and negative time", () => {
  assert.equal(phaseAt(0, 1000), 0);
  assert.equal(phaseAt(250, 1000), 0.25);
  assert.equal(phaseAt(1000, 1000), 0);
  assert.ok(Math.abs(phaseAt(-250, 1000) - 0.75) < 1e-9);
  assert.equal(phaseAt(500, 0), 0);
});

test("ping-pong traverses out and back without a wrap", () => {
  assert.equal(triangleAt(0), 0);
  assert.equal(triangleAt(0.5), 1);
  assert.equal(triangleAt(0.25), 0.5);
  assert.equal(triangleAt(0.75), 0.5);
  assert.equal(pingPongAt(0), 0);
  assert.equal(pingPongAt(0.5), 1);
  // Eased turns dwell at the edges: half way out is past the linear midpoint.
  assert.ok(pingPongAt(0.2) < 0.4, "the turn eases in");
});

test("wake amplitude decays monotonically and vanishes past the trail", () => {
  let previous = 1;
  for (let distance = 0.5; distance <= 8; distance += 0.25) {
    const amp = wakeAmplitude(distance, 6);
    assert.ok(amp <= previous + 1e-9, `wake brightened at ${distance}`);
    assert.ok(amp >= 0 && amp <= 1);
    previous = amp;
  }
  assert.ok(wakeAmplitude(6.4, 6) < 0.12, "the tail fades out at the trail end");
  assert.equal(wakeAmplitude(0, 6), 0);
});

test("a faster head drags a shorter trail", () => {
  const slow = trailForSpeed(6, 0.6);
  const neutral = trailForSpeed(6, 1);
  const fast = trailForSpeed(6, 2);
  assert.ok(slow > neutral && neutral > fast, `${slow} > ${neutral} > ${fast}`);
  // Clamped so no speed can erase or explode the wake.
  assert.ok(trailForSpeed(1, 0.1) >= 2);
  assert.ok(trailForSpeed(20, 9) <= 9);
});

test("halo, bell and wave stay bounded", () => {
  assert.equal(headHalo(0), 1);
  assert.ok(headHalo(2) < 0.1);
  assert.ok(bellAt(0) === 1);
  assert.ok(bellAt(0, 0) === 0);
  for (let i = 0; i < 20; i++) {
    const w = wave01(i / 20, 0.3);
    assert.ok(w >= 0 && w <= 1);
  }
});

test("progress, clamp and decay envelopes are honest about their bounds", () => {
  assert.equal(progress(50, 100), 0.5);
  assert.equal(progress(-10, 100), 0);
  assert.equal(progress(200, 100), 1);
  assert.equal(progress(1, 0), 1);
  assert.equal(clamp01(Number.NaN), 0);
  assert.equal(clamp01(5), 1);
  const half = decayEnvelope(100, 100);
  assert.ok(Math.abs(half - 0.5) < 1e-9);
  assert.equal(decayEnvelope(0, 100), 1, "a kick starts at full strength");
  assert.equal(decayEnvelope(-5, 100), 1);
  assert.equal(decayEnvelope(10, 0), 0);
});

test("fps override reads a bounded value from the environment", () => {
  assert.equal(fpsOverride({}), null);
  assert.equal(fpsOverride({ WISHCRAFT_MOTION_FPS: "x" }), null);
  assert.equal(fpsOverride({ WISHCRAFT_MOTION_FPS: "0" }), null);
  assert.equal(fpsOverride({ WISHCRAFT_MOTION_FPS: "20" }), 20);
  assert.equal(fpsOverride({ WISHCRAFT_MOTION_FPS: "10000" }), 120, "clamped");
  assert.equal(frameMsForFps(30), 33);
  assert.equal(frameMsForFps(0), FRAME_MS.reduced);
});
