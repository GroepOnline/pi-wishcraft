import assert from "node:assert/strict";
import test from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { resolveAppearanceMix } from "../src/config/appearance.ts";
import { DEFAULT_MOTION_POLICY } from "../src/motion/types.ts";
import { resolveNativeWorkingIndicator } from "../src/working-vibes/native-indicator.ts";
import { stripAnsi } from "./helpers/strip-ansi.ts";
import {
  nativeWorkingIndicator,
  workingIndicatorFrame,
  workingIndicatorStyles,
} from "../src/working-vibes/frames.ts";

test("working indicator exposes the supported styles", () => {
  assert.deepEqual(workingIndicatorStyles(), ["dots", "pulse", "bar", "ascii", "lantern", "braille", "orbit", "scanner", "comet", "aurora", "still", "weave", "motion"]);
});

test("working indicator cycles deterministically", () => {
  assert.equal(workingIndicatorFrame("ascii", 0), "-");
  assert.equal(workingIndicatorFrame("ascii", 1), "\\");
  assert.equal(workingIndicatorFrame("ascii", 4), "-");
});

test("reduced and off motion stay static", () => {
  assert.equal(workingIndicatorFrame("pulse", 0, "reduced"), "○");
  assert.equal(workingIndicatorFrame("pulse", 3, "off"), "○");
});

test("native indicator animates under full motion and holds under reduced/off", () => {
  const full = nativeWorkingIndicator("braille", "full");
  assert.equal(full.frames.length, 10);
  assert.ok(full.intervalMs > 0 && full.intervalMs <= 200);
  assert.deepEqual(nativeWorkingIndicator("braille", "reduced").frames, ["⠋"]);
  assert.deepEqual(nativeWorkingIndicator("lantern", "off").frames, ["▁"]);
  assert.equal(nativeWorkingIndicator("pulse", "functional").frames.length, 2);
});

test("native indicator falls back to ASCII glyphs and tolerates unknown styles", () => {
  assert.deepEqual(nativeWorkingIndicator("braille", "full", true).frames, ["-", "\\", "|", "/"]);
  assert.equal(nativeWorkingIndicator("nope" as never, "full").frames[0], "·  ");
});

test("native orbit travels in one terminal cell and still never animates", () => {
  const orbit = nativeWorkingIndicator("orbit", "full");
  assert.equal(orbit.intervalMs, 65);
  assert.equal(new Set(orbit.frames).size, 12);
  assert.ok(orbit.frames.every(frame => /^\p{Script=Braille}$/u.test(frame)));
  assert.deepEqual(nativeWorkingIndicator("orbit", "reduced").frames, [orbit.frames[0]]);
  assert.deepEqual(nativeWorkingIndicator("still", "full").frames, ["·"]);
  assert.deepEqual(nativeWorkingIndicator("still", "full", true).frames, ["."]);
});

test("Weave runs on Pi's timer with two anchored cells and no abrupt color steps at the loop seam", t => {
  const previous = process.env.COLORTERM;
  t.after(() => {
    if (previous === undefined) delete process.env.COLORTERM;
    else process.env.COLORTERM = previous;
  });
  process.env.COLORTERM = "truecolor";

  const appearance = resolveAppearanceMix({ base: "lanternwake" });
  const policy = { ...DEFAULT_MOTION_POLICY, lowColor: false, noColor: false, level: "full" } as const;
  const { frames, intervalMs } = resolveNativeWorkingIndicator("weave", policy, appearance);
  assert.equal(intervalMs, 34);
  assert.equal(frames.length, 72);
  assert.ok(new Set(frames).size > 30);
  assert.ok(frames.every(frame => /^[\u2801-\u28ff]{2}$/.test(stripAnsi(frame)) && visibleWidth(frame) === 2));
  const channels = frames.map(frame => Array.from(frame.matchAll(/\x1b\[38;2;(\d+);(\d+);(\d+)m/g)).flatMap(match => match.slice(1).map(Number)));
  assert.ok(channels.every(values => values.length === 6));
  for (const [index, color] of channels.entries()) {
    const next = channels[(index + 1) % channels.length]!;
    assert.ok(color.every((channel, i) => Math.abs(channel - next[i]!) <= 32), `color jumped at frame ${index}`);
  }
  assert.deepEqual(resolveNativeWorkingIndicator("weave", { ...policy, reducedMotion: true }, appearance).frames, ["⠁⠠"]);
  assert.deepEqual(resolveNativeWorkingIndicator("weave", { ...policy, noColor: true }, appearance).frames, ["⠁⠠"]);
  const ascii = resolveAppearanceMix({ base: "lanternwake", accessibility: { ascii: true } });
  assert.deepEqual(resolveNativeWorkingIndicator("weave", policy, ascii).frames, [".."]);
});

test("generative patterns paint their own colour, hold a calm frame below full motion, and fall back to ASCII", () => {
  const appearance = resolveAppearanceMix({ base: "lanternwake" });
  const policy = { ...DEFAULT_MOTION_POLICY, lowColor: false, noColor: false, level: "full" } as const;
  const expectations = { scanner: 14, comet: 4, aurora: 6 } as const;
  for (const [style, count] of Object.entries(expectations)) {
    const full = resolveNativeWorkingIndicator(style as "scanner", policy, appearance);
    assert.equal(full.frames.length, count, style);
    assert.ok(full.frames.every(frame => frame.startsWith("\x1b[38;2;")), `${style} paints its own colour`);
    const still = resolveNativeWorkingIndicator(style as "scanner", { ...policy, reducedMotion: true }, appearance);
    assert.equal(still.frames.length, 1, `${style} holds one calm frame`);
    const ascii = resolveNativeWorkingIndicator(style as "scanner", policy, resolveAppearanceMix({ base: "lanternwake", accessibility: { ascii: true } }));
    assert.ok(ascii.frames.every(frame => !frame.startsWith("\x1b[")), `${style} stays plain in ASCII`);
  }
  const comet = resolveNativeWorkingIndicator("comet", policy, appearance).frames.map(stripAnsi);
  assert.equal(new Set(comet).size, 4, "the light visits every corner of the cell");
  assert.ok(comet.every(glyph => visibleWidth(glyph) === 1));
  const scanner = resolveNativeWorkingIndicator("scanner", policy, appearance).frames.map(stripAnsi);
  assert.equal(scanner[0], "▏", "the fill starts empty");
  assert.equal(scanner[7], "█", "and reaches a full cell at the halfway point");
  assert.equal(scanner.at(-1), "▎", "before draining to the seam");
  assert.ok(scanner.every(glyph => visibleWidth(glyph) === 1));
});

test("motion style borrows the catalog frames and cadence", () => {
  const spec = nativeWorkingIndicator("motion", "full", false, {
    frames: ["◜", "◝", "◞", "◟"],
    intervalMs: 75,
  });
  assert.deepEqual(spec.frames, ["◜", "◝", "◞", "◟"]);
  assert.equal(spec.intervalMs, 75);
});

test("motion style falls back to the lantern ramp without a catalog def", () => {
  const spec = nativeWorkingIndicator("motion", "full");
  assert.deepEqual(spec.frames, [...nativeWorkingIndicator("lantern", "full").frames]);
});

test("motion style still respects parity and accessibility", () => {
  const catalog = { frames: ["◜", "◝", "◞", "◟"], intervalMs: 75 };
  assert.deepEqual(nativeWorkingIndicator("motion", "off", false, catalog).frames, ["◜"]);
  assert.equal(nativeWorkingIndicator("motion", "functional", false, catalog).frames.length, 2);
  // ASCII glyph policy wins over the catalog: no wide glyphs leak through.
  assert.deepEqual(
    nativeWorkingIndicator("motion", "full", true, catalog).frames,
    ["-", "\\", "|", "/"],
  );
});
