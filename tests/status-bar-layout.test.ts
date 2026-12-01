/**
 * Two things that made the status bar read as a list instead of a status bar:
 *
 *  1. The right lane was left-packed. On a wide terminal every right-side
 *     segment (tokens, cost, context, time) ended up glued behind the left
 *     ones, so the bar grew to the right and never used the right edge.
 *  2. `↑2 ↓0` printed the zero. A counter that is zero every day is noise
 *     where the bar has no room to spare.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { renderPowerlineV2, type V2Segment } from "../src/render/v2-adapter.ts";
import { gitSegment } from "../src/segments/core.ts";

const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

test("right-aligned lanes pin the right side to the top row's edge", () => {
  const segments: V2Segment[] = [
    { id: "model", text: "gpt-5.6-sol", priority: 10 },
    { id: "cost", text: "$0.46", priority: 5 },
  ];
  const out = renderPowerlineV2(segments, 40, {
    primary: ["model"],
    right: ["cost"],
    secondary: [],
    rightAlign: true,
  });
  // One row: the left lane starts at column 0, the right lane ends at the edge.
  assert.equal(strip(out.secondaryContent), "");
  const top = strip(out.topContent);
  assert.equal(top.length, 40, `expected ${top.length} to be 40`);
  assert.ok(top.startsWith("gpt-5.6-sol"), top);
  assert.ok(top.endsWith("$0.46"), top);
});

test("without rightAlign the right lane trails the left lane", () => {
  const segments: V2Segment[] = [
    { id: "model", text: "gpt-5.6-sol", priority: 10 },
    { id: "cost", text: "$0.46", priority: 5 },
  ];
  const out = renderPowerlineV2(segments, 40, {
    primary: ["model"],
    right: ["cost"],
    secondary: [],
  });
  assert.equal(strip(out.topContent), "gpt-5.6-sol | $0.46");
  assert.equal(strip(out.secondaryContent), "");
});

test("right-align never falls back to negative padding on a tight width", () => {
  const segments: V2Segment[] = [
    { id: "model", text: "gpt-5.6-sol-with-a-very-long-name", priority: 10 },
    { id: "cost", text: "$0.46", priority: 5 },
  ];
  const out = renderPowerlineV2(segments, 12, {
    primary: ["model"],
    right: ["cost"],
    secondary: [],
    rightAlign: true,
  });
  // Only `$0.46` fits; with no left lane to align against it starts at column 0
  // and never gets a negative or doubled gap.
  assert.equal(strip(out.topContent), "$0.46");
});

const ctxFor = (ahead: number, behind: number): Parameters<typeof gitSegment.render>[0] =>
  ({
    git: { branch: "main", staged: 0, unstaged: 0, untracked: 0, ahead, behind },
    options: {},
    theme: { fg: (_c: string, text: string) => text },
  }) as unknown as Parameters<typeof gitSegment.render>[0];

test("ahead/behind prints only the side that has commits", () => {
  const aheadOnly = gitSegment.render(ctxFor(2, 0));
  assert.match(strip(aheadOnly.content), /↑2/);
  assert.doesNotMatch(strip(aheadOnly.content), /↓/);

  const behindOnly = gitSegment.render(ctxFor(0, 3));
  assert.match(strip(behindOnly.content), /↓3/);
  assert.doesNotMatch(strip(behindOnly.content), /↑/);
});

test("ahead/behind prints both sides when both have commits", () => {
  const both = strip(gitSegment.render(ctxFor(2, 3)).content);
  assert.match(both, /↑2/);
  assert.match(both, /↓3/);
});
