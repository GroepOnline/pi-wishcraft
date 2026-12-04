import assert from "node:assert/strict";
import test from "node:test";
import { MotionScheduler, type MotionFrame } from "../src/motion/scheduler.ts";
import type { RenderScheduler } from "../src/render/timer.ts";

/**
 * The scheduler has two cadences and they must not be confused:
 *
 *   - `intervalMs` is the authored tick — the unit a motion designer tuned
 *     and the unit `maxTicks` counts;
 *   - `frameMs` is the paint cadence — how often the surface is redrawn.
 *
 * These tests pin that separation, the ideal tick anchor handed to renderers,
 * and the bounded one-shot lifecycle that keeps idle at zero frames.
 */
function harness() {
  let callback: (() => void) | null = null;
  let pending = false;
  let now = 0;
  const timer: RenderScheduler = {
    schedule() {
      pending = true;
    },
    cancel() {
      pending = false;
    },
  };
  const scheduler = new MotionScheduler({
    requestRender() {},
    createTimer(fn) {
      callback = fn;
      return timer;
    },
    now: () => now,
  });
  return {
    scheduler,
    get pending() {
      return pending;
    },
    advance(ms: number) {
      now += ms;
      pending = false;
      callback?.();
    },
  };
}

function collect() {
  const frames: Array<{ tick: number; at: number; frame: MotionFrame }> = [];
  return {
    frames,
    onTick(tick: number, at: number, frame: MotionFrame) {
      frames.push({ tick, at, frame });
    },
  };
}

test("paint cadence runs between authored ticks without extra ticks", () => {
  const h = harness();
  const sink = collect();
  h.scheduler.subscribe({
    id: "rail",
    channel: "signal",
    intervalMs: 60,
    frameMs: 30,
    onTick: sink.onTick,
  });

  h.advance(30);
  assert.equal(sink.frames.length, 1, "first paint after one frame budget");
  assert.equal(sink.frames[0]!.tick, 0, "no authored tick yet");

  h.advance(30);
  assert.equal(sink.frames[1]!.tick, 1, "the authored tick lands on its boundary");
  assert.equal(sink.frames[1]!.frame.lastTickAt, 60, "anchor is the ideal boundary");

  h.advance(30);
  assert.equal(sink.frames[2]!.tick, 1, "a second paint inside the same tick repeats it");
  assert.equal(sink.frames[2]!.frame.lastTickAt, 60, "and keeps the same anchor");

  h.advance(30);
  assert.equal(sink.frames[3]!.tick, 2);
  assert.equal(sink.frames[3]!.frame.lastTickAt, 120);
  assert.equal(h.scheduler.activeCount, 1);
});

test("a late frame advances one authored tick, never a burst", () => {
  const h = harness();
  const sink = collect();
  h.scheduler.subscribe({
    id: "rail",
    channel: "signal",
    intervalMs: 50,
    frameMs: 30,
    onTick: sink.onTick,
  });
  // Four intervals pass in one frame callback: the motion slows down for a
  // moment instead of teleporting four cells.
  h.advance(210);
  assert.equal(sink.frames.length, 1);
  assert.equal(sink.frames[0]!.tick, 1);
  // The tick schedule resets from now, so the next frame is a paint of the
  // same tick — the animation slows down instead of jumping to catch up.
  h.advance(30);
  assert.equal(sink.frames[1]!.tick, 1);
  h.advance(60);
  assert.equal(sink.frames[2]!.tick, 2);
});

test("maxTicks counts authored ticks, so a gesture keeps its design duration", () => {
  const h = harness();
  const sink = collect();
  let done = false;
  h.scheduler.subscribe({
    id: "one-shot",
    channel: "signal",
    intervalMs: 60,
    frameMs: 20,
    maxTicks: 2,
    onTick: sink.onTick,
    onDone() {
      done = true;
    },
  });
  // Three paint frames fit inside one authored tick; the gesture must not end.
  h.advance(20);
  h.advance(20);
  h.advance(20);
  assert.equal(sink.frames.length, 3);
  assert.equal(done, false, "paint frames must not consume the tick budget");
  h.advance(50);
  assert.equal(sink.frames.at(-1)!.tick, 1);
  h.advance(60);
  assert.equal(sink.frames.at(-1)!.tick, 2);
  assert.equal(done, true, "the gesture ends on its second authored tick");
  assert.equal(h.scheduler.activeCount, 0);
  assert.equal(h.pending, false);
});

test("maxMs bounds an ambient lease in wall time", () => {
  const h = harness();
  let done = false;
  h.scheduler.subscribe({
    id: "ambient",
    channel: "ambient",
    intervalMs: 290,
    frameMs: 100,
    maxMs: 250,
    onTick() {},
    onDone() {
      done = true;
    },
  });
  h.advance(100);
  h.advance(100);
  assert.equal(done, false);
  h.advance(100);
  assert.equal(done, true, "ambient settles after its bounded window");
  assert.equal(h.scheduler.running, false);
});

test("frame elapsed time is reported from the subscription", () => {
  const h = harness();
  const sink = collect();
  h.scheduler.subscribe({ id: "rail", channel: "signal", frameMs: 30, intervalMs: 60, onTick: sink.onTick });
  h.advance(30);
  assert.equal(sink.frames[0]!.frame.elapsedMs, 30);
  assert.equal(sink.frames[0]!.frame.frames, 1);
  h.advance(30);
  assert.equal(sink.frames[1]!.frame.elapsedMs, 60);
});

test("re-subscribing with the same id replaces the lease and calls onDone once", () => {
  const h = harness();
  let dones = 0;
  const consumer = {
    id: "signal-live",
    channel: "signal" as const,
    intervalMs: 60,
    onTick() {},
    onDone() {
      dones += 1;
    },
  };
  h.scheduler.subscribe(consumer);
  h.scheduler.subscribe(consumer);
  assert.equal(dones, 1, "the replaced lease is closed exactly once");
  assert.equal(h.scheduler.activeCount, 1);
});
