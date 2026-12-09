import assert from "node:assert/strict";
import test from "node:test";
import {
  CINEMA_CAPACITY,
  beatUnder,
  cinemaSummary,
  cinemaWindow,
  createCinemaBuffer,
  locateBeat,
  recordBeat,
  type CinemaBeat,
} from "../src/session/cinema.ts";
import { dispatchSignalEvent, settleSignal } from "../src/signal/integration.ts";
import { recordMotionBeat, recordTurnBeat } from "../src/signal/cinema.ts";
import { createRuntimeState } from "../src/extension/core/state.ts";
import { registerSessionContextEvents } from "../src/extension/session/session-context-events.ts";
import { registerSessionStreamEvents } from "../src/extension/session/session-stream-events.ts";
import { DEFAULT_MOTION_POLICY, MotionScheduler } from "../src/motion/index.ts";
import type { RenderScheduler } from "../src/render/timer.ts";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

function beat(at: number, intensity = 0.5, label = "tool read_file"): CinemaBeat {
  return { at, kind: "tool", label, intensity };
}

function ats(buffer: { beats: readonly CinemaBeat[] }): number[] {
  return buffer.beats.map((entry) => entry.at);
}

test("recordBeat clamps intensity and bounds the label", () => {
  const buffer = recordBeat(createCinemaBuffer(), {
    at: 1_000.6,
    kind: "tool",
    label: `  ${"x".repeat(200)}  `,
    intensity: 4,
  });
  assert.equal(buffer.beats.length, 1);
  const [entry] = buffer.beats;
  assert.equal(entry?.at, 1_001);
  assert.equal(entry?.intensity, 1);
  assert.equal(entry?.label.length, 72, "a pathological tool name cannot grow the reel row");

  const negative = recordBeat(createCinemaBuffer(), {
    at: 2,
    kind: "idle",
    label: "idle",
    intensity: -3,
  });
  assert.equal(negative.beats[0]?.intensity, 0);
});

test("recordBeat ignores a non-finite timestamp instead of poisoning the ring", () => {
  const buffer = createCinemaBuffer();
  assert.equal(recordBeat(buffer, beat(Number.NaN)), buffer, "same buffer, no new beat");
  assert.equal(recordBeat(buffer, beat(Number.POSITIVE_INFINITY)).beats.length, 0);
});

test("the ring keeps the newest CINEMA_CAPACITY beats and drops the oldest", () => {
  let buffer = createCinemaBuffer();
  for (let i = 0; i < CINEMA_CAPACITY + 25; i++) buffer = recordBeat(buffer, beat(i));
  assert.equal(buffer.beats.length, CINEMA_CAPACITY);
  assert.equal(buffer.beats[0]?.at, 25, "the oldest 25 fell off the back");
  assert.equal(buffer.beats.at(-1)?.at, CINEMA_CAPACITY + 24);
});

test("a late beat is inserted at its wall-clock position, not at the end", () => {
  let buffer = createCinemaBuffer();
  buffer = recordBeat(buffer, beat(30));
  buffer = recordBeat(buffer, beat(10));
  buffer = recordBeat(buffer, beat(20));
  assert.deepEqual(ats(buffer), [10, 20, 30], "the reel reads in time order");
  // Equal timestamps keep arrival order, so two events in one millisecond
  // cannot swap places between renders.
  buffer = recordBeat(buffer, beat(20, 0.9, "after"));
  assert.deepEqual(
    buffer.beats.filter((entry) => entry.at === 20).map((entry) => entry.label),
    ["tool read_file", "after"],
  );
});

test("cinemaWindow is inclusive at both ends", () => {
  let buffer = createCinemaBuffer();
  for (const at of [5, 10, 15, 20]) buffer = recordBeat(buffer, beat(at));
  assert.deepEqual(
    cinemaWindow(buffer, 10, 20).map((entry) => entry.at),
    [10, 15, 20],
  );
  assert.deepEqual(
    cinemaWindow(buffer, 20, 10).map((entry) => entry.at),
    [10, 15, 20],
    "a reversed window is normalised rather than emptied",
  );
  assert.equal(cinemaWindow(buffer, 11, 14).length, 0);
});

test("cinemaSummary reports the ring's shape", () => {
  assert.deepEqual(cinemaSummary(createCinemaBuffer()), {
    beats: 0,
    spanMs: 0,
    busiestAt: null,
  });

  let buffer = createCinemaBuffer();
  buffer = recordBeat(buffer, beat(1_000, 0.2));
  buffer = recordBeat(buffer, beat(1_500, 0.9, "tool bash"));
  buffer = recordBeat(buffer, beat(4_000, 0.9, "tool edit"));
  const summary = cinemaSummary(buffer);
  assert.equal(summary.beats, 3);
  assert.equal(summary.spanMs, 3_000);
  assert.equal(summary.busiestAt, 1_500, "the earlier of two equally hot beats wins");
});

test("beatUnder finds the last beat at or before the playhead", () => {
  let buffer = createCinemaBuffer();
  for (const at of [100, 200, 300]) buffer = recordBeat(buffer, beat(at, 0.5, `at ${at}`));
  assert.equal(beatUnder(buffer, 50), null, "before the first beat there is nothing to show");
  assert.equal(beatUnder(buffer, 100)?.at, 100);
  assert.equal(beatUnder(buffer, 250)?.at, 200);
  assert.equal(beatUnder(buffer, 900)?.at, 300, "past the live edge holds the newest beat");
});

test("motion events map onto beats, and an activity label wins", () => {
  const tool = recordMotionBeat(createCinemaBuffer(), "tool.start", "running command", 1_000);
  assert.deepEqual(tool.beats[0], {
    at: 1_000,
    kind: "tool",
    label: "running command",
    intensity: 0.9,
    sequence: 0,
  });

  const deny = recordMotionBeat(createCinemaBuffer(), "policy.deny", undefined, 2_000);
  assert.equal(deny.beats[0]?.kind, "motion");
  assert.equal(deny.beats[0]?.label, "blocked");
  assert.equal(deny.beats[0]?.intensity, 0.9);

  const stream = recordMotionBeat(createCinemaBuffer(), "streaming", "  ", 3_000);
  assert.equal(stream.beats[0]?.kind, "stream");
  assert.equal(stream.beats[0]?.label, "streaming burst", "blank activity falls back to the event label");
});

test("turn beats are numbered independently of other beats", () => {
  let buffer = createCinemaBuffer();
  buffer = recordTurnBeat(buffer, 1_000);
  buffer = recordMotionBeat(buffer, "streaming", undefined, 2_000);
  assert.equal(recordTurnBeat(buffer, Number.NaN), buffer);
  buffer = recordTurnBeat(buffer, 3_000);
  assert.deepEqual(
    buffer.beats.map((entry) => entry.label),
    ["turn 1", "streaming burst", "turn 2"],
  );
  assert.equal(buffer.beats[0]?.kind, "turn");
  assert.equal(buffer.beats[0]?.intensity, 0.3);
});

test("a late turn is numbered by chronology, not arrival order", () => {
  let buffer = createCinemaBuffer();
  buffer = recordTurnBeat(buffer, 3_000);
  buffer = recordTurnBeat(buffer, 1_000);
  buffer = recordTurnBeat(buffer, 2_000);
  assert.deepEqual(
    buffer.beats.map((entry) => `${entry.at}:${entry.label}`),
    ["1000:turn 1", "2000:turn 2", "3000:turn 3"],
    "the reel reads turn 1, turn 2, turn 3 in time order",
  );
});

test("turn labels stay sequential after the ring evicts earlier turns", () => {
  const session = createCinemaBuffer();
  let buffer = session;
  for (let turn = 1; turn <= CINEMA_CAPACITY + 3; turn++) {
    buffer = recordTurnBeat(buffer, turn);
  }

  assert.equal(buffer.beats.length, CINEMA_CAPACITY);
  for (const [index, entry] of buffer.beats.entries()) {
    assert.equal(entry.label, `turn ${index + 4}`);
  }
  assert.equal(recordTurnBeat(session, 1).beats[0]?.label, "turn 1", "a fresh reel starts at turn one");
});

test("locateBeat keeps the anchored beat selected when the ring grows", () => {
  let buffer = createCinemaBuffer();
  buffer = recordBeat(buffer, beat(1_000, 0.5, "first"));
  buffer = recordBeat(buffer, beat(3_000, 0.5, "selected"));
  // The operator scrubbed onto the beat at 3_000.
  assert.equal(locateBeat(buffer, 1, 3_000), 1);
  // A late beat arrives chronologically before it: the index shifts, the
  // selection follows the timestamp.
  buffer = recordBeat(buffer, beat(2_000, 0.5, "late"));
  assert.equal(locateBeat(buffer, 2, 3_000), 2);
  assert.equal(buffer.beats[locateBeat(buffer, 2, 3_000)]?.label, "selected");
});

test("locateBeat recovers when the ring evicts the anchored beat", () => {
  let buffer = createCinemaBuffer();
  buffer = recordBeat(buffer, beat(1_000, 0.5, "anchor"));
  for (let at = 2_000; at < 2_000 + (CINEMA_CAPACITY + 5) * 10; at += 10) {
    buffer = recordBeat(buffer, beat(at));
  }

  assert.equal(buffer.beats.length, CINEMA_CAPACITY);
  assert.ok(
    !buffer.beats.some((entry) => entry.at === 1_000),
    "the anchor really fell off the ring",
  );
  const recovered = locateBeat(buffer, 0, 1_000);
  assert.equal(
    buffer.beats[recovered]?.at,
    buffer.beats[0]?.at,
    "the cursor falls forward to the oldest beat still in the window",
  );
});

test("the same event sequence always records the same reel", () => {
  const build = () => {
    let buffer = createCinemaBuffer();
    buffer = recordTurnBeat(buffer, 1_000);
    buffer = recordMotionBeat(buffer, "tool.start", "running command", 1_200);
    buffer = recordMotionBeat(buffer, "tool.end", undefined, 1_480);
    return buffer;
  };
  assert.deepEqual(build(), build());
});

/** A scheduler with no clock: the reel must not depend on painted frames. */
function schedulerHarness(): MotionScheduler {
  const timer: RenderScheduler = {
    schedule() {
      /* the test never asks the timer to flush */
    },
    cancel() {
      /* nothing is queued to cancel */
    },
  };
  return new MotionScheduler({
    requestRender() {
      /* the reel is written on the event, never on a repaint */
    },
    createTimer() {
      return timer;
    },
    now: () => 0,
  });
}

test("a dispatched motion event lands on the live reel, and settling lands idle", () => {
  const rt = createRuntimeState({});
  rt.motionScheduler = schedulerHarness();
  rt.motionPolicy = { ...DEFAULT_MOTION_POLICY, toggles: { ...DEFAULT_MOTION_POLICY.toggles } };

  dispatchSignalEvent(rt, {}, "tool.start", "tool read_file");
  assert.equal(rt.cinema.beats.length, 1);
  assert.deepEqual(rt.cinema.beats[0], {
    at: rt.cinema.beats[0]!.at,
    kind: "tool",
    label: "tool read_file",
    intensity: 0.9,
    sequence: 0,
  });

  settleSignal(rt);
  assert.equal(rt.cinema.beats.length, 2, "idle is a beat too: the gap is part of the film");
  assert.equal(rt.cinema.beats[1]?.kind, "idle");
  assert.equal(rt.cinema.beats[1]?.label, "idle");
});

/** The handler shape the fixture replays; the real overloads narrow it. */
type FakeHandler = (
  event: Record<string, unknown>,
  ctx: Record<string, unknown>,
) => Promise<void>;

/**
 * A minimal extension host: `on` records handlers so a test can replay one
 * event through the real registration path. Authored object literals are
 * narrower than the overload set, so the host is cast once here.
 */
function fakePi(): { pi: ExtensionAPI; handler: (name: string) => FakeHandler } {
  const handlers = new Map<string, FakeHandler>();
  const pi = {
    on(name: string, fn: FakeHandler) {
      handlers.set(name, fn);
      return () => {
        handlers.delete(name);
      };
    },
  } as unknown as ExtensionAPI;
  return { pi, handler: (name: string) => handlers.get(name)! };
}

test("tool_call and tool_result record the start and completion pair", async () => {
  const rt = createRuntimeState({});
  rt.motionScheduler = schedulerHarness();
  rt.motionPolicy = { ...DEFAULT_MOTION_POLICY, toggles: { ...DEFAULT_MOTION_POLICY.toggles } };
  const { pi, handler } = fakePi();
  registerSessionContextEvents(pi, rt);

  await handler("tool_call")({ toolName: "read_file", input: {} }, { cwd: "/tmp", hasUI: false });
  assert.deepEqual(
    rt.cinema.beats.map((entry) => [entry.kind, entry.label]),
    [["tool", "tool read_file"]],
    "the start beat opens the pair",
  );

  await handler("tool_result")({ toolName: "read_file", input: {} }, { cwd: "/tmp", hasUI: false });
  const last = rt.cinema.beats.at(-1);
  assert.equal(last?.kind, "tool");
  assert.equal(last?.label, "read_file done");
  assert.equal(last?.intensity, 0.45);
  assert.equal(rt.cinema.beats.length, 2, "one start beat, one completion beat");
});

test("agent_end records the idle boundary after success", async () => {
  const rt = createRuntimeState({});
  rt.motionScheduler = schedulerHarness();
  rt.motionPolicy = { ...DEFAULT_MOTION_POLICY, toggles: { ...DEFAULT_MOTION_POLICY.toggles } };
  // Stay in the compaction branch: it skips queue delivery, which would need a
  // real Pi host, while every path under test is unaffected.
  rt.powerlineCompacting = true;
  const { pi, handler } = fakePi();
  registerSessionStreamEvents(pi, rt);

  await handler("agent_end")({}, { hasUI: false, cwd: "/tmp" });
  const labels = rt.cinema.beats.map((entry) => entry.label);
  assert.deepEqual(labels.slice(-2), ["turn complete", "idle"], "success then the settle boundary");
});

test("an unanchored cinema cursor follows the live edge as beats arrive", () => {
  let buffer = createCinemaBuffer();
  buffer = recordBeat(buffer, beat(1_000, 0.5, "first"));
  assert.equal(locateBeat(buffer, 0, null), 0);
  buffer = recordBeat(buffer, beat(2_000, 0.5, "newest"));
  assert.equal(locateBeat(buffer, 0, null), 1);
  assert.equal(buffer.beats[locateBeat(buffer, 0, null)]?.label, "newest");
});

test("locateBeat uses object identity when equal timestamps overlap", () => {
  const selected: CinemaBeat = { at: 1_000, kind: "tool", label: "selected", intensity: 0.5 };
  const overlapping: CinemaBeat = { at: 1_000, kind: "tool", label: "overlapping", intensity: 0.5 };
  const buffer: ReturnType<typeof createCinemaBuffer> = {
    beats: [selected, overlapping],
    turnBase: 0,
  };
  assert.equal(locateBeat(buffer, 1, 1_000), 1, "timestamp alone still prefers the stale position");
  assert.equal(locateBeat(buffer, 1, 1_000, selected), 0, "identity keeps the selected beat");
});

test("locateBeat recovers to the first later beat after eviction", () => {
  const buffer: ReturnType<typeof createCinemaBuffer> = {
    beats: [beat(3), beat(4), beat(5)],
    turnBase: 0,
  };
  assert.equal(locateBeat(buffer, 1, 2), 0);
  assert.equal(buffer.beats[locateBeat(buffer, 1, 2)]?.at, 3);
});

test("the cursor keeps the same recorded turn when late turns renumber equal timestamps", () => {
  let buffer = recordTurnBeat(createCinemaBuffer(), 1_000);
  buffer = recordTurnBeat(buffer, 1_000);
  const selected = buffer.beats[1]!;
  buffer = recordTurnBeat(buffer, 500);
  const index = locateBeat(buffer, 1, selected.at, selected);
  assert.equal(index, 2);
  assert.equal(buffer.beats[index]?.sequence, selected.sequence);
  assert.equal(buffer.beats[index]?.label, "turn 3");
});
