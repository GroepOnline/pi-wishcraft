import assert from "node:assert/strict";
import test from "node:test";
import {
  computeLaneLayout,
  type LayoutSegment,
  type LayoutConfig,
} from "../src/render/layout.ts";
import { paintLane, paintLayout, type PaintedLane } from "../src/render/paint.ts";
import { stripAnsi } from "../src/tools/text.ts";

const cfg: LayoutConfig = {
  primary: ["model", "context", "git", "queue"],
  secondary: ["vibe", "shortcut"],
  separator: " | ",
  maxWidth: 120,
};

function segments(items: Array<[string, string, number]>): LayoutSegment[] {
  return items.map(([id, text, priority]) => ({ id, text, priority }));
}

test("layout: visible segments are placed in priority order on the primary lane", () => {
  const out = computeLaneLayout(segments([
    ["model", "grok-4.6", 10],
    ["context", "42%", 8],
    ["git", "feat/v2", 5],
    ["queue", "2 items", 3],
  ]), 80, cfg);
  assert.equal(out.primary.map((s) => s.id).join(","), "model,context,git,queue");
  assert.equal(out.secondary.length, 0);
  assert.equal(out.dropped.length, 0);
});

test("layout: low-priority segments are dropped when width is tight", () => {
  const out = computeLaneLayout(segments([
    ["model", "grok-4.6", 10],
    ["context", "42%", 8],
    ["git", "feat/v2", 5],
    ["queue", "2 items", 3],
  ]), 20, cfg);
  assert.ok(out.dropped.length > 0, "tight width must drop something");
  // Highest priority segments are kept first
  const kept = new Set([...out.primary, ...out.secondary].map((s) => s.id));
  assert.ok(kept.has("model"), "model must be kept");
  assert.ok(!kept.has("queue"), "queue must be dropped first");
});


test("layout: left-lane operational state outranks lower-priority right counters", () => {
  const withRight: LayoutConfig = {
    primary: ["model", "git"],
    right: ["cost"],
    secondary: [],
    separator: " | ",
    maxWidth: 25,
  };
  const out = computeLaneLayout(segments([
    ["model", "gpt-5.6", 10_000],
    ["git", "main", 9_000],
    ["cost", "$0.46", 1_000],
  ]), 20, withRight);
  assert.deepEqual(out.primary.map((s) => s.id), ["model", "git"]);
  assert.ok(out.dropped.some((s) => s.id === "cost"));
});

test("layout: width 40 produces the small-width class", () => {
  const out = computeLaneLayout(segments([
    ["model", "grok-4.6", 10],
    ["context", "42%", 8],
  ]), 40, cfg);
  assert.equal(out.widthClass, "small");
});

test("layout: width 120 produces the wide-width class", () => {
  const out = computeLaneLayout(segments([
    ["model", "grok-4.6", 10],
  ]), 120, cfg);
  assert.equal(out.widthClass, "wide");
});

test("paint: paintLane wraps a segment in a theme-style bg and the segment text", () => {
  const lane: PaintedLane = {
    id: "model",
    text: "grok",
    bg: "\x1b[44m",
    fg: "\x1b[37m",
  };
  const out = paintLane(lane);
  assert.match(out, /grok/);
  assert.match(out, /\x1b\[44m/);
});

test("paint: paintLayout joins lanes with the configured separator", () => {
  const layout: PaintedLayout = {
    primary: [
      { id: "model", text: "grok", bg: "", fg: "" },
      { id: "ctx", text: "42%", bg: "", fg: "" },
    ],
    secondary: [],
    dropped: [],
    widthClass: "wide",
  };
  const out = paintLayout(layout, " | ");
  // Lanes with no colour carry a redundant reset each; the coalescer drops the
  // interior one and keeps the terminator. What the test cares about is the
  // separator and the guarantee that the row ends reset.
  assert.equal(stripAnsi(out), "grok | 42%");
  assert.ok(out.endsWith("\x1B[0m"), JSON.stringify(out));
});

test("layout: empty input returns an empty layout with no thrown", () => {
  const out = computeLaneLayout([], 80, cfg);
  assert.equal(out.primary.length, 0);
  assert.equal(out.secondary.length, 0);
  assert.equal(out.dropped.length, 0);
});

test("layout: the Signal rail keeps its reserved slot under width pressure", () => {
  const withRail: LayoutConfig = {
    primary: ["model", "session", "queue", "signal", "token_in"],
    secondary: [],
    separator: " > ",
    maxWidth: 120,
  };
  const out = computeLaneLayout(segments([
    ["model", "GPT-5.6", 10_000],
    ["session", "a very long session title that eats the lane", 9_999],
    ["queue", "q 2 · ideas 3 · blocked 1", 9_998],
    ["signal", "◇━╾◌◎◈⬡────────╼━◇ streaming", 5_000],
    ["token_in", "in: 182k", 1_000],
  ]), 76, withRail);
  const kept = out.primary.map((s) => s.id);
  assert.ok(kept.includes("signal"), "the rail must survive ordinary widths");
  assert.ok(!kept.includes("token_in"), "low-priority counters yield first");
  const width = out.primary.reduce((sum, seg, i) =>
    sum + (i > 0 ? withRail.separator.length : 0) + seg.text.length, 0);
  assert.ok(width <= 76, `primary lane overflowed: ${width}`);
});

test("layout: a very narrow terminal still drops the rail rather than the model", () => {
  const withRail: LayoutConfig = {
    primary: ["model", "signal"],
    secondary: [],
    separator: " > ",
    maxWidth: 40,
  };
  const out = computeLaneLayout(segments([
    ["model", "GPT-5.6", 10_000],
    ["signal", "◇━╾◌◎◈⬡────────╼━◇ streaming", 5_000],
  ]), 20, withRail);
  assert.equal(out.primary.map((s) => s.id).join(","), "model");
  assert.ok(out.dropped.some((s) => s.id === "signal"));
});

test("layout: canonical narrow tiers keep critical state whole and bounded", () => {
  const withRight: LayoutConfig = {
    primary: ["model", "path", "signal"],
    right: ["context", "cost", "time"],
    secondary: ["queue"],
    separator: " | ",
    maxWidth: 120,
  };
  const input = segments([
    ["model", "GPT-5.6", 10_000],
    ["path", "~/groeponline/pi-wishcraft", 9_000],
    ["signal", "stream", 5_000],
    ["context", "47% 94k/200k", 1_000],
    ["cost", "$0.46", 900],
    ["time", "15:23", 800],
    ["queue", "3 ideas", 500],
  ]);
  for (const width of [56, 72, 80, 100, 120]) {
    const out = computeLaneLayout(input, width, { ...withRight, maxWidth: width });
    assert.ok(out.primary.some((s) => s.id === "model"), `model missing at ${width}`);
    assert.ok(!out.primary.concat(out.secondary).some((s) => s.text.includes("…")), `mid-segment truncation at ${width}`);
  }
});
