import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { createSignalRuntime } from "../src/signal/controller.ts";
import { SIGNAL_INDICATORS } from "../src/config/indicator-values.ts";
import { renderActivity } from "../src/render/motion-rail.ts";
import { getStructuralPreset } from "../src/config/structural-presets.ts";
import { resolveAppearanceMix } from "../src/config/appearance.ts";
import { cinemaLines } from "../src/extension/ui/deck/cinema-body.ts";
import { createCinemaBuffer, recordBeat, type CinemaBeat } from "../src/session/cinema.ts";
import type { DeckNavState, DeckSessionSnapshot } from "../src/extension/ui/deck/types.ts";
import { visibleWidth } from "@earendil-works/pi-tui";
import { config, setConfig } from "../src/extension/core/state.ts";
import { renderDeckFrame } from "../src/extension/ui/deck/render.ts";
import { deckColumns, resolveDeckFrameChrome } from "../src/extension/ui/deck/frame.ts";
import { DEFAULT_SHORTCUTS } from "../src/extension/core/constants.ts";
import { stripAnsi } from "./helpers/strip-ansi.ts";

const theme = {
  fg: (_color: string, text: string) => text,
  bold: (text: string) => text,
  inverse: (text: string) => text,
};

function cinemaFixture(): { snapshot: DeckSessionSnapshot; state: DeckNavState } {
  const beats: CinemaBeat[] = [
    { at: 0, kind: "turn", label: "turn 1", intensity: 0.3 },
    { at: 500, kind: "stream", label: "streaming burst", intensity: 0.55 },
    { at: 1_000, kind: "tool", label: "tool read_file", intensity: 0.9 },
    { at: 1_500, kind: "motion", label: "blocked", intensity: 0.9 },
    { at: 2_000, kind: "motion", label: "turn complete", intensity: 0.5 },
  ];
  const cinema = beats.reduce(recordBeat, createCinemaBuffer());
  return {
    snapshot: {
      modelLabel: "swe-2.1",
      branchLabel: "main",
      contextPercent: 47,
      contextTokens: 94_000,
      contextWindow: 200_000,
      signalActivity: "streaming",
      signalMotion: "ember-relay",
      queueCount: 0,
      ideaCount: 0,
      skillsTotal: 0,
      skillsWarnings: 0,
      skillsFlagged: 0,
      policyEnabled: true,
      policyRuleCount: 0,
      shellName: null,
      shellCwd: null,
      shellRunning: false,
      bashModeActive: false,
      appearanceBase: "lanternwake",
      recentActivity: [],
      nextIntent: null,
      motionLevel: "full",
      policySummary: "motion full",
      cinema,
      usage: { input: 0, output: 0, cacheRead: 0, cost: 0 },
      skills: [],
      ideas: [],
      guardrailRules: [],
    },
    state: {
      route: "cinema",
      selectedNav: 0,
      searchOpen: false,
      searchQuery: "",
      pendingJump: null,
      selectedAppearance: 0,
      selectedMotion: 0,
      selectedSkill: 0,
      selectedIdea: 0,
      selectedCinema: 2,
      cinemaAnchorAt: 1_000,
      composerOpen: false,
      composerField: 0,
      assignEvent: "streaming",
      skillCreate: false,
      skillCreateName: "",
      skillWizard: null,
      navMode: false,
    },
  };
}

test("operator idle is quiet, readable, and independent of the ambient tick", () => {
  const signal = createSignalRuntime(0);
  const spec = getStructuralPreset("lanternwake").signal;
  signal.tick = 0;
  const first = stripAnsi(renderActivity(signal, spec, false, 80));
  signal.tick = 48;
  assert.equal(stripAnsi(renderActivity(signal, spec, false, 80)), first);
  assert.equal(first, "ready  ·····");
  assert.equal(stripAnsi(renderActivity(signal, spec, true, 80)), "ready  .....");
});

test("every indicator in the settings list has a real renderer", () => {
  const { signal: spec, tokens } = getStructuralPreset("lanternwake");
  const running = Object.assign(createSignalRuntime(0), { event: "streaming", activity: "streaming", active: true, busySince: 0 });
  const idle = createSignalRuntime(0);
  for (const indicator of SIGNAL_INDICATORS) {
    const first = renderActivity({ ...running, tick: 0 }, { ...spec, indicator }, false, 80, 0, tokens);
    const second = renderActivity({ ...running, tick: 1 }, { ...spec, indicator }, false, 80, 180, tokens);
    assert.match(stripAnsi(first), /streaming\s*[^\n]*$/, indicator);
    if (indicator !== "text") assert.notEqual(first, second, indicator + " moves between paints");
    assert.doesNotMatch(first, /\n/);
    assert.ok(stripAnsi(renderActivity(idle, { ...spec, indicator }, false, 80, 0, tokens)).length > 0, indicator + " renders at rest");
  }
});

test("operator rail interpolates between authored ticks without moving the text or track glyphs", () => {
  const signal = createSignalRuntime(0);
  Object.assign(signal, { active: true, event: "streaming", activity: "streaming", motionId: "ember-relay", tick: 5, lastTickAt: 1000 });
  const preset = getStructuralPreset("lanternwake");
  const frames = [1000, 1016, 1033].map(now => renderActivity(signal, preset.signal, false, 80, now, preset.tokens));
  assert.equal(new Set(frames).size, frames.length, "each paint advances, even within one authored tick");
  assert.deepEqual(frames.map(stripAnsi), ["streaming  ──────────────", "streaming  ──────────────", "streaming  ──────────────"]);
});

test("operator layout honors each explicit activity indicator", () => {
  const signal = createSignalRuntime(0);
  Object.assign(signal, { active: true, event: "streaming", activity: "streaming", tick: 2 });
  const { signal: spec, tokens } = getStructuralPreset("lanternwake");
  assert.equal(stripAnsi(renderActivity(signal, { ...spec, indicator: "orbit" }, false, 80, 0, tokens)), "◑ streaming");
  assert.equal(stripAnsi(renderActivity(signal, { ...spec, indicator: "braille" }, false, 80, 0, tokens)), "⠹ streaming");
  assert.equal(stripAnsi(renderActivity(signal, { ...spec, indicator: "text" }, false, 80, 0, tokens)), "streaming");
});

test("operator blocked state uses one static semantic bang", () => {
  const signal = createSignalRuntime(0);
  Object.assign(signal, {
    active: true,
    event: "policy.deny" as const,
    motionId: "ember-relay",
    activity: "blocked",
    tick: 2,
  });
  const rail = stripAnsi(renderActivity(signal, getStructuralPreset("lanternwake").signal, false, 80));
  assert.equal(rail, "blocked  !");
  signal.tick++;
  assert.equal(stripAnsi(renderActivity(signal, getStructuralPreset("lanternwake").signal, false, 80)), rail);
});

test("operator threads keep the three structural motion colors independently adjustable", () => {
  const signal = createSignalRuntime(0);
  Object.assign(signal, {
    active: true,
    event: "streaming",
    motionId: "ember-relay",
    activity: "streaming",
    tick: 0,
  });
  const rendered = renderActivity(
    signal,
    getStructuralPreset("lanternwake").signal,
    false,
    80,
    0,
    {
      text: "#f8fafc",
      textMuted: "#94a3b8",
      motionHot: "#fbbf24",
      motionTrail: "#92400e",
      motionDim: "#78350f",
    },
  );
  const colors = (value: string) => [...value.matchAll(/\x1b\[38;2;(\d+);(\d+);(\d+)m/g)].map(match => match.slice(1).map(Number) as [number, number, number]);
  const cells = colors(rendered).slice(1);
  const luminance = ([r, g, b]: [number, number, number]) => r + g + b;
  assert.ok(Math.max(...cells.map(luminance)) >= 450, "a lit thread reaches the hot token");
  const levels = new Set(cells.map(luminance));
  assert.ok(levels.size >= 5, "the track carries a continuous gradient, not tiers");
  assert.ok(Math.min(...levels) * 3 < Math.max(...levels), "the unlit track sits far below the lit thread");
  const cooler = renderActivity(
    signal, getStructuralPreset("lanternwake").signal, false, 80, 0,
    { text: "#f8fafc", motionHot: "#fbbf24", motionTrail: "#0000ff", motionDim: "#78350f" },
  );
  assert.notDeepEqual(colors(cooler), colors(rendered), "the trail token recolors the second thread");
  const darker = renderActivity(
    signal, getStructuralPreset("lanternwake").signal, false, 80, 0,
    { text: "#f8fafc", motionHot: "#fbbf24", motionTrail: "#92400e", motionDim: "#00ff00" },
  );
  assert.notDeepEqual(colors(darker), colors(rendered), "the dim token recolors the unlit track");
});

test("cinema timeline is proportional, causal, ASCII-legible, and static", () => {
  const { snapshot, state } = cinemaFixture();
  const render = () => cinemaLines(snapshot, state, 50, theme as never).map(stripAnsi);
  const lines = render();
  const timeline = lines[2] ?? "";
  assert.equal(timeline.length, 50);
  for (const glyph of ["T", "s", "t", "!", "*"]) {
    assert.notEqual(timeline.indexOf(glyph), -1, `${glyph} marker missing from ${timeline}`);
  }
  assert.deepEqual(["T", "s", "t", "!", "*"].map((glyph) => timeline.indexOf(glyph)), [0, 12, 25, 37, 49]);
  assert.equal(timeline.at(-1), "*", "the newest completion sits on the live edge");
  assert.doesNotMatch(timeline, /[\u2800-\u28ff▁▂▃▄▅▆▇█]/, "not a braille amplitude equalizer");
  assert.match(lines[3] ?? "", /\^/);
  assert.match(lines[4] ?? "", /tool read_file · intensity 90%/);
  assert.deepEqual(render(), lines, "reduced-motion/static output is deterministic");
});

test("ASCII chrome preserves the blank rails and corners of minimal and borderless frames", () => {
  for (const chromeFrame of ["minimal", "borderless"] as const) {
    const inherited = resolveAppearanceMix({ chromeFrame }).chrome;
    const ascii = resolveAppearanceMix({ chromeFrame, accessibility: { ascii: true } }).chrome;
    assert.deepEqual(ascii.corners, inherited.corners);
    assert.equal(ascii.dividers.vertical, inherited.dividers.vertical);
    assert.equal(ascii.dividers.horizontal, "-");
  }
});


test("ASCII deck chrome preserves borderless blanks and maps double geometry", (t) => {
  const previous = config;
  t.after(() => setConfig(previous));

  setConfig({ ...previous, appearance: { base: "lanternwake", chromeFrame: "borderless", accessibility: { ascii: true } } });
  const borderless = resolveDeckFrameChrome(false).chrome;
  assert.deepEqual(borderless.corners, { tl: "", tr: "", bl: "", br: "" });
  assert.equal(borderless.dividers.vertical, " ");
  assert.equal(borderless.dividers.horizontal, "-");

  setConfig({ ...previous, appearance: { base: "lanternwake", chromeFrame: "double", accessibility: { ascii: true } } });
  const double = resolveDeckFrameChrome(false).chrome;
  assert.deepEqual(double.corners, { tl: "+", tr: "+", bl: "+", br: "+" });
  assert.equal(double.dividers.horizontal, "-");
  assert.equal(double.dividers.vertical, "|");
  assert.equal(double.dividers.cross, "+");
  assert.equal(double.dividers.joinLeft, "+");
  assert.equal(double.dividers.joinRight, "+");
});

test("Cinema labels elapsed time and keeps a block visible when beats share a column", () => {
  const { snapshot, state } = cinemaFixture();
  snapshot.cinema = recordBeat(snapshot.cinema, { at: 0, kind: "motion", label: "blocked", intensity: 1 });
  const lines = cinemaLines(snapshot, state, 32, theme as never, { ascii: true });
  assert.match(lines[1] ?? "", /^0\s.*\+2s$/);
  assert.equal(lines[2]?.at(0), "!");
  assert.match(lines[2] ?? "", /\./);
  assert.doesNotMatch(lines[2] ?? "", /·/);
});

test("Deck joins match its rendered columns with a gutter on narrow terminals", (t) => {
  const previous = config;
  t.after(() => setConfig(previous));
  setConfig({ ...previous, appearance: { base: "lanternwake", chromeFrame: "rounded" } });
  const { snapshot, state } = cinemaFixture();
  const render = (width: number) =>
    renderDeckFrame(theme as Parameters<typeof renderDeckFrame>[0], width, snapshot, state, DEFAULT_SHORTCUTS, null, 0, null, false).map(stripAnsi);
  const width = 120;
  const { leftW, centerW } = deckColumns(width);
  const full = render(width);
  assert.ok(full.every((row) => visibleWidth(row) === width));
  for (const column of [leftW + 2, leftW + centerW + 4]) {
    assert.equal(full[2]![column], "┬");
    assert.equal(full.at(-3)![column], "┴");
  }
  assert.match(render(56)[3]!, /^│ Active route/);

  setConfig({ ...config, appearance: { ...config.appearance, accessibility: { ascii: true } } });
  const ascii = render(width);
  assert.ok(ascii.every((row) => visibleWidth(row) === width));
  assert.match(ascii[2]!, /^\+[+-]+\+$/);
  assert.doesNotMatch(ascii.join("\n"), /[─-╿]/u);
});

test("visual proof is reproducible and prints complete frames at every width", () => {
  const script = new URL("../scripts/visual-proof.mjs", import.meta.url).pathname;
  const cwd = new URL("..", import.meta.url).pathname;
  const run = () =>
    execFileSync(process.execPath, [script], {
      cwd,
      encoding: "utf8",
      // The proof is the full surface catalog at five widths: truecolor hearth
      // frames alone are hundreds of kilobytes of ANSI, well past the 1 MiB
      // default. The buffer must fit the evidence, not the other way around.
      maxBuffer: 8 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  const first = run();
  const second = run();
  assert.equal(first, second, "proof output must be byte-identical across runs: no wall-clock or random seeding");
  for (const width of [56, 72, 80, 100, 120]) {
    const deckSection = first.split(`## ${width} cols deck renderer`)[1] ?? "";
    assert.ok(deckSection.length > 0, `deck section at ${width} cols missing`);
    const deckLines = deckSection.split("\n").filter((line) => line.length > 0);
    const plain = deckLines.map((line) => line.replace(/\x1b\[[0-9;]*m/g, ""));
    assert.ok(
      plain.some((line) => line.startsWith("╰") && line.endsWith("╯")),
      `deck frame at ${width} cols is not closed: rows were dropped`,
    );
    assert.ok(
      plain.some((line) => line.includes("Esc Close") || line.includes("esc close")),
      `deck footer legend at ${width} cols missing`,
    );
    const cinemaSection = first.split(`## ${width} cols cinema renderer`)[1] ?? "";
    // The causal chain must end on the newest completion at every width; the
    // legend is the component's own width-aware degradation (dropped when it
    // cannot fit), so it is only claimed where it fits.
    assert.match(cinemaSection, /turn complete · intensity 50%/, `cinema caption at ${width} cols missing`);
    assert.equal(cinemaSection.split("turn complete").length - 1 >= 2, true, `cinema beats list at ${width} cols misses the final beat`);
    if (width >= 100) {
      assert.match(cinemaSection, /T turn · s stream · t tool/, `cinema legend at ${width} cols missing`);
    }
  }

  // Hearth and Motion Gallery: the Deck's object routes must be proven at every
  // canonical width in all three variants (full, reduced motion, ascii). Each
  // section has to close its frame and keep its surface evidence, and the
  // variants must not collapse into one output — a static lantern is not the
  // fire, and ASCII chrome is not a rendering flag.
  const proofSection = (marker: string) => {
    const start = first.indexOf(marker);
    if (start === -1) return "";
    const rest = first.slice(start + marker.length);
    const end = rest.indexOf("\n## ");
    return end === -1 ? rest : rest.slice(0, end);
  };
  const objectSurfaces = [
    { id: "hearth", heading: "Active route: Hearth", evidence: /fire \d+% [·.] \d+\/s out/ },
    { id: "motion gallery", heading: "Active route: Motion", evidence: /assign streaming [·.] live ember-relay/ },
  ];
  for (const width of [56, 72, 80, 100, 120]) {
    for (const surface of objectSurfaces) {
      const rendered = new Map(
        ["full motion", "reduced motion", "ascii"].map((variant) => [
          variant,
          proofSection(`## ${width} cols ${surface.id} renderer — ${variant}`),
        ]),
      );
      for (const [variant, sectionText] of rendered) {
        assert.ok(sectionText.length > 0, `${surface.id} ${variant} section at ${width} cols missing`);
        const plain = sectionText
          .split("\n")
          .map((line) => line.replace(/\x1b\[[0-9;]*m/g, ""))
          .filter((line) => line.length > 0);
        assert.ok(
          plain.some((line) => line.includes(surface.heading)),
          `${surface.id} ${variant} at ${width} cols lost its route heading`,
        );
        assert.ok(
          plain.some((line) => surface.evidence.test(line)),
          `${surface.id} ${variant} at ${width} cols lost its surface evidence`,
        );
        const [left, right] = variant === "ascii" ? ["+", "+"] : ["╰", "╯"];
        const last = plain.at(-1) ?? "";
        assert.ok(
          last.startsWith(left) && last.endsWith(right),
          `${surface.id} ${variant} frame at ${width} cols is not closed: rows were dropped`,
        );
      }
      assert.notEqual(
        rendered.get("full motion"),
        rendered.get("reduced motion"),
        `${surface.id} at ${width} cols: reduced motion must not repaint the full-motion frame`,
      );
      assert.notEqual(
        rendered.get("full motion"),
        rendered.get("ascii"),
        `${surface.id} at ${width} cols: ascii must not repaint the full-motion frame`,
      );
    }
  }
});
