import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { createSignalRuntime } from "../src/signal/controller.ts";
import { renderActivity } from "../src/render/motion-rail.ts";
import { getStructuralPreset } from "../src/config/structural-presets.ts";
import { cinemaLines } from "../src/extension/ui/deck/cinema-body.ts";
import { createCinemaBuffer, recordBeat, type CinemaBeat } from "../src/session/cinema.ts";
import type { DeckNavState, DeckSessionSnapshot } from "../src/extension/ui/deck/types.ts";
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

test("operator blocked state uses one semantic bang head", () => {
  const signal = createSignalRuntime(0);
  Object.assign(signal, {
    active: true,
    event: "policy.deny" as const,
    motionId: "ember-relay",
    activity: "blocked",
    tick: 2,
  });
  const rail = stripAnsi(renderActivity(signal, getStructuralPreset("lanternwake").signal, false, 80));
  assert.match(rail, /^blocked\s+[-━=]+![·─]+$/);
  assert.equal((rail.match(/!/g) ?? []).length, 1);
});

test("operator beam consumes exact structural hot, trail, and dim colors", () => {
  const signal = createSignalRuntime(0);
  Object.assign(signal, {
    active: true,
    event: "streaming",
    motionId: "ember-relay",
    activity: "streaming",
    tick: 2,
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
  assert.match(rendered, /\x1b\[38;2;251;191;36m╸/);
  assert.match(rendered, /\x1b\[38;2;146;64;14m[━─]/);
  assert.match(rendered, /\x1b\[38;2;120;53;15m·/);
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

test("Cinema retains the semantic marker when a tool lands in a blocked column", () => {
  const { snapshot, state } = cinemaFixture();
  snapshot.cinema = recordBeat(snapshot.cinema, { at: 1500, kind: "tool", label: "read_file", intensity: 1 });
  const lines = cinemaLines(snapshot, state, 50, theme as never, true).map(stripAnsi);
  assert.equal(lines[2]?.at(37), "!");
  assert.match(lines[2]!, /\./);
  assert.doesNotMatch(lines[2]!, /·/);
});

test("visual proof is reproducible and prints complete frames at every width", () => {
  const script = new URL("../scripts/visual-proof.mjs", import.meta.url).pathname;
  const cwd = new URL("..", import.meta.url).pathname;
  const run = () =>
    execFileSync(process.execPath, [script], {
      cwd,
      encoding: "utf8",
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
});
