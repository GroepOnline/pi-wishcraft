import assert from "node:assert/strict";
import test from "node:test";
import {
  MotionScheduler,
  effectiveFrameMs,
  type MotionFrame,
} from "../src/motion/scheduler.ts";
import { frameMsForFps } from "../src/motion/design.ts";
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
    requestRender() {
      /* the harness records renders through `pending` instead */
    },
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
      callback?.();
    },
  };
}

function collect() {
  const frames: { tick: number; at: number; frame: MotionFrame }[] = [];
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
    intervalMs: 60,
    frameMs: 30,
    onTick: sink.onTick,
  });
  // Four intervals pass in one frame callback: the head advances one cell, not
  // four, so a hitch never teleports it across the rail.
  h.advance(250);
  assert.equal(sink.frames.length, 1);
  assert.equal(sink.frames[0]!.tick, 1);
  // The boundary stays on the wall clock: the next paint crosses the next
  // boundary, so the animation recovers instead of running permanently behind.
  assert.equal(sink.frames[0]!.frame.lastTickAt, 60);
  h.advance(30);
  assert.equal(sink.frames[1]!.tick, 2);
});

test("a paint cadence slower than the tick keeps the authored duration", () => {
  const h = harness();
  const sink = collect();
  // A 200ms paint (the 5 FPS override) over a 60ms motion. Counting one tick
  // per paint would run the animation at a third of its speed, so a slow paint
  // counts every boundary it crossed.
  h.scheduler.subscribe({
    id: "rail",
    channel: "signal",
    intervalMs: 60,
    frameMs: 200,
    onTick: sink.onTick,
  });
  h.advance(200);
  assert.equal(sink.frames.length, 1);
  assert.equal(sink.frames[0]!.tick, 3, "three boundaries crossed in one paint");
  assert.equal(sink.frames[0]!.frame.lastTickAt, 180);
});

test("a finite motion at 1 FPS paints its final frame before settling", () => {
  // WISHCRAFT_MOTION_FPS=1 is a 1000ms paint over a 60ms tick: a six-tick
  // signal reaches its bound on the very first painted frame. Releasing in
  // that same batch would let `onDone` erase the event before the host ever
  // rendered it — the whole signal would vanish without a single frame.
  const renders: (boolean | undefined)[] = [];
  let callback: (() => void) | null = null;
  const timer: RenderScheduler = {
    schedule() {
      /* the test flushes the callback directly */
    },
    cancel() {
      /* the test flushes the callback directly */
    },
  };
  let now = 0;
  const scheduler = new MotionScheduler({
    requestRender(overlayOnly) {
      renders.push(overlayOnly);
    },
    createTimer(fn) {
      callback = fn;
      return timer;
    },
    now: () => now,
  });
  const ticks: number[] = [];
  let done = false;
  scheduler.subscribe({
    id: "signal-live",
    channel: "signal",
    intervalMs: 60,
    frameMs: 1000,
    maxTicks: 6,
    onTick(tick) {
      ticks.push(tick);
    },
    onDone() {
      done = true;
    },
  });

  now += 1000;
  callback?.();
  assert.deepEqual(ticks, [16], "every crossed boundary counts once");
  assert.equal(done, false, "the final frame survives its own paint");
  assert.equal(renders.length, 1, "the host is asked to show that frame");
  assert.equal(scheduler.activeCount, 1, "the lease is still held");

  now += 1000;
  callback?.();
  assert.equal(done, true, "the lease releases one paint later");
  assert.equal(renders.length, 2, "and the settled state gets its own render");
  assert.equal(scheduler.activeCount, 0);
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
  assert.equal(done, false, "the final frame holds one paint before settling");
  h.advance(20);
  assert.equal(done, true, "the lease releases on the paint after its last tick");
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
    onTick() {
      /* the lease lifecycle is what this test pins */
    },
    onDone() {
      done = true;
    },
  });
  h.advance(100);
  h.advance(100);
  assert.equal(done, false);
  h.advance(100);
  assert.equal(done, false, "the bound is reached but the last frame still holds a paint");
  h.advance(100);
  assert.equal(done, true, "ambient settles a paint after its bounded window");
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
    onTick() {
      /* the lease lifecycle is what this test pins */
    },
    onDone() {
      dones += 1;
    },
  };
  h.scheduler.subscribe(consumer);
  h.scheduler.subscribe(consumer);
  assert.equal(dones, 1, "the replaced lease is closed exactly once");
  assert.equal(h.scheduler.activeCount, 1);
});

test("an explicit paint cadence keeps the full fps range the override allows", () => {
  // `WISHCRAFT_MOTION_FPS=1` is a deliberate choice, not a typo: the paint
  // clamp has to agree with `frameMsForFps` or the slowest setting silently
  // becomes 2.5 FPS.
  for (const fps of [1, 2, 8, 30, 60, 120]) {
    const frameMs = frameMsForFps(fps);
    assert.equal(
      effectiveFrameMs({ channel: "signal", frameMs }),
      frameMs,
      `${fps} FPS has to survive the paint clamp`,
    );
  }
  assert.equal(effectiveFrameMs({ channel: "signal", frameMs: 5 }), 8);
});

test("an overlay-only batch tells the host to skip rail and RPC work", () => {
  const calls: boolean[] = [];
  let callback: (() => void) | null = null;
  const timer: RenderScheduler = {
    schedule() {
      /* the test flushes the callback directly */
    },
    cancel() {
      /* the test flushes the callback directly */
    },
  };
  let now = 0;
  const scheduler = new MotionScheduler({
    requestRender(overlayOnly = false) {
      calls.push(overlayOnly);
    },
    createTimer(fn) {
      callback = fn;
      return timer;
    },
    now: () => now,
  });
  const flush = (at: number) => {
    now = at;
    callback?.();
  };

  scheduler.subscribe({
    id: "welcome-reveal",
    channel: "panelIndicator",
    frameMs: 40,
    overlay: true,
    onTick() {
      /* the render batch is what this test pins */
    },
  });
  flush(40);
  assert.deepEqual(calls, [true], "an overlay frame never dirties the rail");

  scheduler.subscribe({
    id: "signal-live",
    channel: "signal",
    frameMs: 40,
    onTick() {
      /* the render batch is what this test pins */
    },
  });
  flush(80);
  assert.deepEqual(calls, [true, false], "a mixed batch repaints the rail");
});
