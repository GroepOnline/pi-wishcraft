import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePowerlineConfig } from "../src/config/powerline-config.ts";
import { PRESET_NAMES } from "../src/extension/core/state.ts";
import { DEFAULT_MOTION_POLICY, MotionScheduler } from "../src/motion/index.ts";
import type { RenderScheduler } from "../src/render/timer.ts";
import {
  createSignalRuntime,
  setSignalEvent,
  stopSignal,
  toolActivity,
} from "../src/signal/controller.ts";
import { renderActivity } from "../src/render/motion-rail.ts";
import { renderStatusLineV2 } from "../src/render/v2-entry.ts";
import { getStructuralPreset } from "../src/config/structural-presets.ts";
import { PRESETS } from "../src/config/presets.ts";
import type { SegmentContext, SignalSpec } from "../src/config/types.ts";
import { registerCommands } from "../src/extension/commands/commands.ts";
import {
  clearContributions,
  registerSignalSource,
} from "../src/extension/contrib/registry.ts";

function schedulerHarness() {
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
    advance(ms = 120) {
      now += ms;
      pending = false;
      callback?.();
    },
  };
}

const TEST_SIGNAL_SPEC: SignalSpec = {
  layout: "standard",
  separators: { left: "[", right: "]" },
  caps: {},
  animation: "ember-relay",
};

test("spinner styles follow event ticks; text and ASCII keep the activity readable", () => {
  const signal = createSignalRuntime(0);
  Object.assign(signal, { active: true, event: "streaming", activity: "editing" });
  for (const indicator of ["braille", "orbit"] as const) {
    signal.tick = 0;
    const frame = () => stripAnsi(renderActivity(signal, { ...TEST_SIGNAL_SPEC, indicator }));
    const first = frame();
    signal.tick++;
    assert.notEqual(frame(), first);
    assert.match(frame(), / editing$/);
    assert.equal(stripAnsi(renderActivity(signal, { ...TEST_SIGNAL_SPEC, indicator }, true)), "/ editing");
  }
  assert.equal(renderActivity(signal, { ...TEST_SIGNAL_SPEC, indicator: "text" }), "editing");
});

test("text mode shows only the ready label while idle", () => {
  const signal = createSignalRuntime(0);
  signal.idleAnimated = true;
  const spec = { ...TEST_SIGNAL_SPEC, indicator: "text" } satisfies SignalSpec;
  assert.equal(renderActivity(signal, spec), "ready");
  assert.equal(renderActivity(signal, spec, true), "ready");
});

function activityRail(
  signal: ReturnType<typeof createSignalRuntime>,
  ascii: boolean,
  width: number,
): string {
  const rendered = stripAnsi(renderActivity(signal, TEST_SIGNAL_SPEC, ascii, width));
  const match = /^\[(.*)\] /.exec(rendered);
  assert.ok(match, `expected a bracketed activity rail, got ${rendered}`);
  return match[1]!;
}

test("Signal leases the ambient channel while resting and signal while active", () => {
  const harness = schedulerHarness();
  const signal = createSignalRuntime(0);
  const policy = {
    ...DEFAULT_MOTION_POLICY,
    toggles: { ...DEFAULT_MOTION_POLICY.toggles },
  };

  assert.equal(harness.scheduler.activeCount, 0);
  setSignalEvent(signal, harness.scheduler, policy, "idle");
  assert.equal(signal.active, false);
  assert.equal(signal.idleAnimated, true);
  assert.equal(harness.scheduler.activeCount, 1);
  assert.deepEqual(harness.scheduler.activeChannels(), ["ambient"]);

  harness.advance(300);
  assert.equal(signal.tick, 1, "the ambient clock must tick while resting");

  setSignalEvent(signal, harness.scheduler, policy, "streaming");
  assert.equal(signal.active, true);
  assert.equal(signal.idleAnimated, false);
  assert.equal(harness.scheduler.activeCount, 1);
  assert.equal(harness.scheduler.activeChannels()[0], "signal");

  harness.advance(300);
  assert.equal(signal.tick, 1);

  stopSignal(signal, harness.scheduler, policy);
  assert.equal(signal.active, false);
  assert.equal(signal.idleAnimated, true, "resting resumes ambient breathing");
  assert.equal(harness.scheduler.activeCount, 1);
  assert.deepEqual(harness.scheduler.activeChannels(), ["ambient"]);

  // Reduced motion drops ambient entirely: zero consumers, static rail.
  const reduced = {
    ...DEFAULT_MOTION_POLICY,
    level: "reduced" as const,
    toggles: { ...DEFAULT_MOTION_POLICY.toggles },
  };
  stopSignal(signal, harness.scheduler, reduced);
  assert.equal(signal.idleAnimated, false);
  assert.equal(harness.scheduler.activeCount, 0);
  assert.equal(harness.scheduler.running, false);
  assert.equal(harness.pending, false);
});

test("reduced motion keeps stable Signal text without scheduling frames", () => {
  const harness = schedulerHarness();
  const signal = createSignalRuntime(0);
  const policy = {
    ...DEFAULT_MOTION_POLICY,
    level: "reduced" as const,
    toggles: { ...DEFAULT_MOTION_POLICY.toggles },
  };
  setSignalEvent(signal, harness.scheduler, policy, "tool.start", {
    activity: "tool read",
  });
  assert.equal(signal.active, false);
  assert.equal(signal.activity, "tool read");
  assert.equal(harness.scheduler.activeCount, 0);
});

test("idle animation honors the ambient toggle and survives subscription failure", () => {
  const harness = schedulerHarness();
  const signal = createSignalRuntime(0);
  const ambientDisabled = {
    ...DEFAULT_MOTION_POLICY,
    toggles: { ...DEFAULT_MOTION_POLICY.toggles, ambient: false },
  };

  setSignalEvent(signal, harness.scheduler, ambientDisabled, "idle");
  assert.equal(signal.event, "idle");
  assert.equal(signal.active, false);
  assert.equal(signal.idleAnimated, false);
  assert.equal(signal.release, null);
  assert.equal(harness.scheduler.activeCount, 0);

  const failingScheduler = {
    subscribe() {
      throw new Error("timer unavailable");
    },
  } as unknown as MotionScheduler;
  const fullPolicy = {
    ...DEFAULT_MOTION_POLICY,
    toggles: { ...DEFAULT_MOTION_POLICY.toggles },
  };

  assert.doesNotThrow(() => setSignalEvent(signal, failingScheduler, fullPolicy, "idle"));
  assert.equal(signal.active, false);
  assert.equal(signal.idleAnimated, false);
  assert.equal(signal.release, null);
});

test("operator glow keeps its color phase across busy events and does not tick at rest", () => {
  const { scheduler } = schedulerHarness();
  const signal = createSignalRuntime(0);
  const { signal: spec, tokens } = getStructuralPreset("lanternwake");
  setSignalEvent(signal, scheduler, DEFAULT_MOTION_POLICY, "thinking", { activity: "busy" });
  const now = signal.startedAt + 650;
  const before = renderActivity(signal, spec, false, 80, now, tokens);
  setSignalEvent(signal, scheduler, DEFAULT_MOTION_POLICY, "streaming", { activity: "busy" });
  assert.equal(renderActivity(signal, spec, false, 80, now, tokens), before);
  assert.notEqual(renderActivity(signal, spec, false, 80, now + 33, tokens), before);
  setSignalEvent(signal, scheduler, DEFAULT_MOTION_POLICY, "idle", { isIdleAnimated: false });
  assert.equal(scheduler.activeCount, 0);
  assert.equal(signal.busySince, undefined);
});

test("Signal activity uses structural motion and ASCII fallback", () => {
  const signal = createSignalRuntime(0);
  signal.event = "streaming";
  signal.motionId = "ember-relay";
  signal.activity = "streaming";
  signal.active = true;
  signal.tick = 2;
  const spec = getStructuralPreset("lanternwake").signal;

  // The rail is always one row. A streaming response must never turn the
  // footer into a three-line block or push the operational segments down.
  const rail = stripAnsi(renderActivity(signal, spec, false));
  assert.doesNotMatch(rail, /\n/);
  assert.match(rail, /streaming/);
  assert.doesNotMatch(rail, /[◇◈◆]/);
  assert.match(rail, /^streaming\s+─+$/, "the glow should not push the label or replace track glyphs");
  assert.match(stripAnsi(renderActivity(signal, spec, true)), /^streaming\s+-+$/);
});

test("Signal rail clips multi-column frames and enforces its width bounds", () => {
  const signal = createSignalRuntime(0);
  signal.event = "streaming";
  signal.motionId = "writing-reveal";
  signal.activity = "streaming";
  signal.active = true;

  for (const [width, expectedRailWidth] of [
    [40, 12],
    [160, 16],
    [400, 22],
  ] as const) {
    for (const tick of [0, 1, 2, 3]) {
      signal.tick = tick;
      assert.equal(
        Array.from(activityRail(signal, false, width)).length,
        expectedRailWidth,
        `terminal width ${width}, tick ${tick}`,
      );
    }
  }
});

test("eased sweep keeps a deterministic trail that advances with the tick", () => {
  const signal = createSignalRuntime(0);
  signal.event = "streaming";
  signal.motionId = "ember-relay";
  signal.activity = "streaming";
  signal.active = true;

  signal.tick = 2;
  const early = activityRail(signal, false, 120);
  // The colour rail's wake is a braille sub-cell curve (the head keeps the
  // motion's own frame glyph); regenerated deliberately with the motion-core
  // upgrade, replacing the four-glyph tier trail.
  assert.equal(early, "⣴◆──────────");
  assert.equal(activityRail(signal, false, 120), early, "the same tick must never jitter");

  signal.tick = 3;
  const next = activityRail(signal, false, 120);
  assert.equal(next, "⣤⣶◈─────────");
  assert.notEqual(next, early, "the head and wake advance on the next tick");
});

test("reverse motion keeps its trail behind a right-to-left head", () => {
  const signal = createSignalRuntime(0);
  signal.event = "streaming";
  signal.motionId = "knot-bind";
  signal.activity = "streaming";
  signal.active = true;
  signal.tick = 2;

  const rail = activityRail(signal, true, 120);
  const head = rail.indexOf("o");
  const trail = rail.indexOf(">");
  assert.notEqual(head, -1);
  assert.notEqual(trail, -1);
  assert.ok(head < trail, `reverse trail must follow the head: ${rail}`);
});

test("compact motion moves two heads inward without changing rail width", () => {
  const signal = createSignalRuntime(0);
  signal.event = "compact";
  signal.motionId = "bar";
  signal.activity = "compacting";
  signal.active = true;

  signal.tick = 0;
  assert.equal(activityRail(signal, false, 120), "▏━━━━━━━━━━▏");

  signal.tick = 1;
  assert.equal(activityRail(signal, false, 120), "─▎━━━━━━━━▎─");
});

test("idle breathes from the ambient tick in expressive layouts, not the wall clock", () => {
  const signal = createSignalRuntime(0);
  signal.idleAnimated = true;
  const spec = getStructuralPreset("threadbound").signal;
  const originalNow = Date.now;
  try {
    Date.now = () => 1;
    const first = stripAnsi(renderActivity(signal, spec, false, 160));
    Date.now = () => 9_999_999;
    const second = stripAnsi(renderActivity(signal, spec, false, 160));
    assert.equal(first, second, "the same ambient tick must render identically regardless of clock");
    signal.tick = 24;
    const later = stripAnsi(renderActivity(signal, spec, false, 160));
    assert.notEqual(first, later, "a different ambient tick must change the breathing rail");
  } finally {
    Date.now = originalNow;
  }
});

test("ASCII idle remains a static marker even when ambient animation is active", () => {
  const signal = createSignalRuntime(0);
  signal.idleAnimated = true;

  signal.tick = 0;
  const first = stripAnsi(renderActivity(signal, TEST_SIGNAL_SPEC, true, 120));
  signal.tick = 48;
  const later = stripAnsi(renderActivity(signal, TEST_SIGNAL_SPEC, true, 120));

  assert.equal(first, ". ready");
  assert.equal(later, first);
});

test("Signal renders left, center, and right lanes on one line", () => {
  const signal = createSignalRuntime(0);
  signal.activity = "ready";
  const result = renderStatusLineV2(
    segmentContext(),
    PRESETS.minimal,
    signal,
    100,
    {
      separatorStyle: "slash",
      signal: getStructuralPreset("lanternwake").signal,
      ascii: true,
    },
  );
  const line = stripAnsi(result.topContent);
  assert.match(line, /project/); // left lane
  assert.match(line, /ready/); // center lane
  assert.match(line, /47%/); // right lane
  assert.ok(line.indexOf("project") < line.indexOf("ready"));
  assert.ok(line.indexOf("ready") < line.indexOf("47%"));
});

test("Signal renders configured secondary segments on the secondary line", () => {
  const ctx = segmentContext();
  ctx.extensionStatuses.set("test", "syncing");
  const signal = createSignalRuntime(0);
  signal.activity = "ready";

  const result = renderStatusLineV2(ctx, PRESETS.default, signal, 200, {
    separatorStyle: "slash",
    signal: getStructuralPreset("lanternwake").signal,
    ascii: true,
  });

  assert.match(result.secondaryContent, /syncing/);
  assert.doesNotMatch(result.topContent, /syncing/);
});

test("Signal renders valid contributed sources and isolates empty or failing output", () => {
  clearContributions();
  try {
    assert.equal(registerSignalSource({ id: "ok", label: "OK", render: () => "contrib-ok" }), true);
    assert.equal(registerSignalSource({ id: "null", label: "Null", render: () => null }), true);
    assert.equal(registerSignalSource({ id: "empty", label: "Empty", render: () => "" }), true);
    assert.equal(registerSignalSource({ id: "space", label: "Space", render: () => "   " }), true);
    assert.equal(
      registerSignalSource({ id: "sgr-space", label: "SGR Space", render: () => "\x1b[31m   \x1b[0m" }),
      true,
    );
    assert.equal(registerSignalSource({ id: "csi-only", label: "CSI", render: () => "\x1b[2K" }), true);
    assert.equal(
      registerSignalSource({ id: "osc-only", label: "OSC", render: () => "\x1b]0;hidden\x07" }),
      true,
    );
    assert.equal(
      registerSignalSource({
        id: "throws",
        label: "Throws",
        render: () => {
          throw new Error("boom");
        },
      }),
      true,
    );

    const signal = createSignalRuntime(0);
    signal.activity = "ready";
    const result = renderStatusLineV2(
      segmentContext(),
      PRESETS.minimal,
      signal,
      120,
      {
        separatorStyle: "slash",
        signal: getStructuralPreset("lanternwake").signal,
        ascii: true,
      },
    );

    assert.match(result.topContent, /contrib-ok/);
    assert.doesNotMatch(result.topContent, /\x1b\[31m\s+\x1b\[0m/);
    assert.doesNotMatch(result.topContent, /\x1b\[2K/);
    assert.doesNotMatch(result.topContent, /\x1b\]0;hidden\x07/);
  } finally {
    clearContributions();
  }
});

test("appearance config accepts independent structural layers", () => {
  const parsed = parsePowerlineConfig(
    {
      appearance: {
        base: "lanternwake",
        palette: "scryglass",
        signalLayout: "threadbound",
        motion: { streaming: "lunar-breathe" },
      },
    },
    PRESET_NAMES,
  );
  assert.deepEqual(parsed.appearance, {
    base: "lanternwake",
    palette: "scryglass",
    signalLayout: "threadbound",
    motion: { streaming: "lunar-breathe" },
  });
});

test("/signal is primary and /powerline remains a compatibility alias", () => {
  const commands = new Map<string, { description?: string }>();
  const pi = {
    registerCommand(name: string, command: { description?: string }) {
      commands.set(name, command);
    },
    registerShortcut() {},
  } as never;
  registerCommands(pi, {
    resolvedShortcuts: { menu: null, info: null },
  } as never);
  assert.match(commands.get("signal")?.description ?? "", /Signal/);
  assert.match(commands.get("powerline")?.description ?? "", /alias/);
});

function segmentContext(): SegmentContext {
  return {
    model: { id: "gpt-5.6", name: "GPT-5.6" },
    thinkingLevel: "off",
    sessionId: "session",
    cwd: "/workspace/project",
    usageStats: {
      input: 1,
      output: 1,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
      subagentCost: 0,
    },
    contextTokens: 47,
    contextPercent: 47,
    contextWindow: 100,
    autoCompactEnabled: true,
    customCompactionEnabled: false,
    usingSubscription: false,
    queueSummary: {
      queueCount: 0,
      ideaCount: 0,
      blockedCount: 0,
      compacting: false,
      leadingText: null,
      leadingIntent: null,
      leadingStatus: null,
    },
    sessionStartTime: 0,
    shellModeActive: false,
    shellRunning: false,
    shellName: null,
    shellCwd: null,
    git: {
      branch: null,
      staged: 0,
      unstaged: 0,
      untracked: 0,
      ahead: 0,
      behind: 0,
      commit: null,
    },
    extensionStatuses: new Map(),
    hiddenExtensionStatusKeys: new Set(),
    customItemsById: new Map(),
    effectiveCustomItems: [],
    options: { path: { mode: "basename" }, context: { format: "percent" } },
    segmentLabels: new Map(),
    theme: { fg: (_color, text) => text },
    colors: {},
  };
}

function stripAnsi(text: string): string {
  return text.replace(/\x1b\[[0-9;]*m/g, "");
}

test("legacy expressive rail wake trails the head on both ping-pong legs", () => {
  const spec: SignalSpec = { layout: "fluid", separators: { left: "╾", right: "╼" }, caps: {}, animation: "braille-wave" };
  const signal = createSignalRuntime(0);
  signal.event = "streaming";
  signal.motionId = "braille-wave"; // frames-kind signal motion
  signal.activity = "streaming";
  signal.active = true;
  // width 80 -> rail of 12 cells, span 11, period 22.
  const cells = (tick: number) => {
    signal.tick = tick;
    const rail = stripAnsi(renderActivity(signal, spec, false, 80));
    return rail.slice(rail.indexOf("╾") + 1, rail.lastIndexOf("╼"));
  };
  // The full braille block: wake cells set the bottom-row dots 7/8 (U+2840+),
  // which the old left-column range `[⠁-⠿]` stopped short of.
  const braille = /[\u2801-\u28ff]/;
  // Outbound (tick 4): head travels right, wake to its left.
  const out = cells(4);
  const outHead = out.indexOf("⠷"); // frameAt(braille-wave, 4)
  assert.notEqual(outHead, -1, `head frame missing: ${out}`);
  assert.ok(braille.test(out.slice(0, outHead)), `outbound wake must sit left of the head: ${out}`);
  assert.match(out.slice(outHead + 1), /^─+$/, `nothing ahead on the outbound leg: ${out}`);
  // Return leg (tick 15 > span 11): head travels left, wake to its right.
  const back = cells(15);
  const backHead = back.indexOf("⠧"); // frameAt(braille-wave, 15)
  assert.notEqual(backHead, -1, `head frame missing: ${back}`);
  assert.match(back.slice(0, backHead), /^─+$/, `nothing ahead on the return leg: ${back}`);
  assert.ok(braille.test(back.slice(backHead + 1)), `return wake must sit right of the head: ${back}`);
});

test("toolActivity verbs core tools and keeps unknown tool names", () => {
  assert.equal(toolActivity("bash"), "running command");
  assert.equal(toolActivity("read"), "reading file");
  assert.equal(toolActivity("edit"), "editing file");
  assert.equal(toolActivity("subagent"), "delegating");
  // Extension/MCP tool names stay identifiable; control chars never reach
  // the status line.
  assert.equal(toolActivity("webfetch"), "tool webfetch");
  assert.equal(toolActivity("mcp\u001b[31mtool"), "tool mcp[31mtool");
  // Object.prototype keys must not resolve through the lookup and hand a
  // function to the rail.
  assert.equal(toolActivity("toString"), "tool toString");
  assert.equal(toolActivity("constructor"), "tool constructor");
  assert.equal(toolActivity("__proto__"), "tool __proto__");
});
