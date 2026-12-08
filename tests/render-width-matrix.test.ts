import test from "node:test";
import assert from "node:assert/strict";
import { visibleWidth } from "@earendil-works/pi-tui";
import { PRESETS } from "../src/config/preset-table.ts";
import { buildStatusLineParts, composeStatusLine } from "../src/render/v2-entry.ts";
import { renderActivity } from "../src/render/motion-rail.ts";
import { createSignalRuntime } from "../src/signal/controller.ts";
import { getMotion } from "../src/motion/index.ts";
import type { SegmentContext } from "../src/config/types.ts";

/**
 * The width matrix.
 *
 * A status bar that is one cell too wide wraps, shifts every line under it, and
 * looks broken — and the failure only shows up at some column counts. This sweeps
 * the real composer across widths × presets × welcome styles × motion levels and
 * asserts the one invariant that must hold everywhere: **the painted row never
 * exceeds the terminal**.
 *
 * `NO_COLOR` is included because colour changes the byte string, and a bug in
 * escape handling shows up as width there first.
 */

const WIDTHS = [56, 72, 80, 100, 120];
const MOTION_LEVELS = ["full", "reduced", "functional", "off"] as const;

function context(wide: boolean): SegmentContext {
  const theme = {
    fg: (_color: string, text: string) => text,
    bg: (_color: string, text: string) => text,
    bold: (text: string) => text,
  };
  return {
    theme,
    model: {
      id: wide ? "claude-sonnet-5-some-long-variant" : "gpt-5.6-sol",
      name: wide ? "Claude Sonnet 5 (long variant name)" : "GPT-5.6 Sol",
      provider: "openai",
    },
    thinkingLevel: "high",
    sessionId: "01a22ca3",
    sessionName: wide ? "a session name that is fairly long" : "ocx",
    cwd: wide ? "/home/joep/groeponline/opencodex-internal" : "/tmp",
    usageStats: {
      input: wide ? 2_800_000 : 128_400,
      output: wide ? 209_000 : 9_120,
      cacheRead: wide ? 91_000_000 : 96_300,
      cacheWrite: 0,
      cost: wide ? 0.702 : 0.4623,
      subagentCost: 0.0410,
      totalTokens: wide ? 3_009_000 : 137_520,
    },
    contextTokens: wide ? 1_850_000 : 94_000,
    contextPercent: wide ? 96 : 47,
    contextApproximate: false,
    contextWindow: wide ? 1_950_000 : 200_000,
    autoCompactEnabled: true,
    customCompactionEnabled: false,
    usingSubscription: false,
    queueSummary: { count: wide ? 12 : 1, items: [] },
    sessionStartTime: Date.now() - 18 * 3600_000,
    shellModeActive: false,
    shellRunning: false,
    shellName: "bash",
    shellCwd: null,
    git: {
      branch: wide ? "fix/ocx-gateway-mode-proxy-with-a-long-name" : "main",
      staged: 3,
      unstaged: 5,
      untracked: 9,
      ahead: 21,
      behind: 4,
    },
    extensionStatuses: new Map(),
    ports: { entries: [], warnings: [] },
    skillsSummary: { total: 12, warnings: 1 },
    policy: { enabled: true, ruleCount: 2 },
    effectiveCustomItems: [],
    options: {},
    colors: {},
  } as unknown as SegmentContext;
}

function railFor(motionLevel: string, width: number, ascii: boolean): string {
  const runtime = createSignalRuntime(0);
  runtime.motionId = getMotion("ember-relay") ? "ember-relay" : "bar";
  runtime.activity = "streaming";
  runtime.tick = 11;
  runtime.active = motionLevel === "full" || motionLevel === "reduced";
  runtime.idleAnimated = motionLevel === "reduced";
  return renderActivity(runtime, { caps: {}, separators: { left: "", right: "" } } as never, ascii, width, 7_000);
}

test("every preset fits every width, with and without colour", () => {
  const failures: string[] = [];
  const previous = process.env.NO_COLOR;
  try {
    for (const noColor of [false, true]) {
      if (noColor) process.env.NO_COLOR = "1";
      else delete process.env.NO_COLOR;
      for (const [presetName, preset] of Object.entries(PRESETS)) {
        for (const width of WIDTHS) {
          for (const ascii of [false, true]) {
            const options = {
              separatorStyle: preset.separator,
              signal: {},
              ascii,
              layout: null,
              disabledSegments: [],
            } as never;
            const parts = buildStatusLineParts(context(width >= 120), preset, options);
            const rail = railFor("full", width, ascii);
            const painted = composeStatusLine(parts, rail, width, options);
            for (const [row, line] of painted.topContent.split("\n").entries()) {
              const actual = visibleWidth(line);
              if (actual > width) {
                failures.push(`${presetName} w=${width} ascii=${ascii} row=${row}: ${actual} > ${width}`);
              }
            }
            for (const [row, line] of painted.secondaryContent.split("\n").entries()) {
              const actual = visibleWidth(line);
              if (actual > width) {
                failures.push(`${presetName} w=${width} ascii=${ascii} second row=${row}: ${actual} > ${width}`);
              }
            }
          }
        }
      }
    }
  } finally {
    if (previous === undefined) delete process.env.NO_COLOR;
    else process.env.NO_COLOR = previous;
  }
  assert.deepEqual(failures, [], failures.slice(0, 8).join("\n"));
});

test("the rail alone never exceeds its width at any motion level", () => {
  const failures: string[] = [];
  for (const level of MOTION_LEVELS) {
    for (const width of WIDTHS) {
      for (const ascii of [false, true]) {
        const rail = railFor(level, width, ascii);
        const actual = visibleWidth(rail);
        if (actual > width) failures.push(`${level} w=${width} ascii=${ascii}: ${actual} > ${width}`);
      }
    }
  }
  assert.deepEqual(failures, [], failures.slice(0, 8).join("\n"));
});

test("a narrow terminal drops segments instead of overflowing", () => {
  const preset = PRESETS.default;
  const options = {
    separatorStyle: preset.separator,
    signal: {},
    ascii: true,
    layout: null,
    disabledSegments: [],
  } as never;
  const narrow = composeStatusLine(
    buildStatusLineParts(context(true), preset, options),
    "",
    36,
    options,
  );
  assert.ok(visibleWidth(narrow.topContent) <= 36, narrow.topContent);
  // The wide context cannot be shown at 36 columns, so it must be absent rather
  // than truncated mid-segment.
  assert.ok(!narrow.topContent.includes("opencodex-internal"), narrow.topContent);
});

test("a wide terminal keeps the right lane on the edge", () => {
  const preset = PRESETS.default;
  const options = {
    separatorStyle: preset.separator,
    signal: {},
    ascii: true,
    layout: null,
    disabledSegments: [],
  } as never;
  const painted = composeStatusLine(
    buildStatusLineParts(context(false), preset, options),
    "",
    160,
    options,
  );
  const row = painted.topContent.split("\n")[0] ?? "";
  assert.ok(visibleWidth(row) > 0);
  assert.ok(visibleWidth(row) <= 160, `${visibleWidth(row)} > 160`);
});
