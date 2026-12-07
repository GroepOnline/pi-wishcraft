import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_WELCOME_ART,
  WELCOME_ART_THEMES,
  normalizeWelcomeArt,
  renderWelcomeArt,
} from "../src/welcome/welcome-art.ts";

const stripAnsi = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, "");

test("WELCOME_ART_THEMES lists the available scenes and defaults to lantern", () => {
  assert.deepEqual([...WELCOME_ART_THEMES], ["lantern", "balloon", "normal", "meteor"]);
  assert.equal(DEFAULT_WELCOME_ART, "lantern");
});

test("normalizeWelcomeArt keeps known themes and falls back for anything else", () => {
  assert.equal(normalizeWelcomeArt("balloon"), "balloon");
  assert.equal(normalizeWelcomeArt("normal"), "normal");
  assert.equal(normalizeWelcomeArt("lantern"), "lantern");
  assert.equal(normalizeWelcomeArt("nope"), DEFAULT_WELCOME_ART);
  assert.equal(normalizeWelcomeArt(undefined), DEFAULT_WELCOME_ART);
  assert.equal(normalizeWelcomeArt(42), DEFAULT_WELCOME_ART);
});

test("every theme renders non-empty lines at the welcome column width", () => {
  for (const theme of WELCOME_ART_THEMES) {
    const lines = renderWelcomeArt(theme, 26);
    assert.ok(lines.length > 0, `${theme} should render lines`);
    assert.ok(
      lines.every((l) => typeof l === "string"),
      `${theme} lines are strings`,
    );
  }
});

test("the lantern theme renders the detailed pixel art (multiple rows)", () => {
  const lines = renderWelcomeArt("lantern", 26, { now: 0, animate: false });
  assert.ok(lines.length >= 10, "lantern art should be tall");
});

test("the lantern falls back to the pi mark when the column is too narrow", () => {
  const lines = renderWelcomeArt("lantern", 10);
  assert.ok(lines.some((l) => stripAnsi(l).includes("π")), "narrow lantern falls back to pi mark");
});

test("the balloon theme draws a wish balloon (heart motif)", () => {
  const text = renderWelcomeArt("balloon", 26).map(stripAnsi).join("\n");
  assert.ok(text.includes("♥"), "balloon should include the wish heart");
  assert.ok(text.includes("⌂"), "balloon should include the basket");
});

test("the animated meteor traverses every visible row in each pass", () => {
  const previous = process.env.NO_COLOR;
  delete process.env.NO_COLOR;
  try {
    const width = 26;
    const height = renderWelcomeArt("meteor", width).length;
    for (let phase = 0; phase < height * 2; phase++) {
      const frame = renderWelcomeArt("meteor", width, { now: phase * 160, animate: true }).map(stripAnsi);
      assert.equal(frame.findIndex((line) => line.includes("✦")), phase % height, `phase ${phase}`);
      assert.ok(frame.every((line) => line.length === width));
    }
  } finally {
    if (previous === undefined) delete process.env.NO_COLOR;
    else process.env.NO_COLOR = previous;
  }
});

test("the meteor sky caps oversized terminal widths", () => {
  const frame = renderWelcomeArt("meteor", 5000, { now: 0, animate: true }).map(stripAnsi);
  assert.ok(frame.every((line) => line.length === 1024));
});

test("NO_COLOR preserves a static, readable silhouette for every art choice", () => {
  const previous = process.env.NO_COLOR;
  process.env.NO_COLOR = "1";
  try {
    for (const theme of WELCOME_ART_THEMES) {
      const frame = renderWelcomeArt(theme, 26, { now: 0, animate: true });
      assert.doesNotMatch(frame.join(""), /\x1b/);
      assert.match(frame.join(""), /[π♥✦]/);
      assert.deepEqual(frame, renderWelcomeArt(theme, 26, { now: 2100, animate: true }));
    }
  } finally { if (previous === undefined) delete process.env.NO_COLOR; else process.env.NO_COLOR = previous; }
});

test("the normal theme draws the pi mark", () => {
  const text = renderWelcomeArt("normal", 26).map(stripAnsi).join("\n");
  assert.ok(text.includes("π"), "normal should include the pi glyph");
});
