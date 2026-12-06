import assert from "node:assert/strict";
import test from "node:test";
import {
  DECK_ENTRANCE_MS,
  DECK_FRAME_MS,
  DECK_PULSE_MS,
  DECK_SWEEP_MS,
  createDeckAnim,
  deckAnimFrame,
  deckAnimRemainingMs,
  deckFrameMs,
  noteDeckInput,
  noteDeckRoute,
  routeIsLive,
} from "../src/extension/ui/deck/anim.ts";
import { frameMsForFps } from "../src/motion/design.ts";
import { DECK_ROUTES } from "../src/extension/ui/deck/types.ts";
import { renderDeckFrame } from "../src/extension/ui/deck/render.ts";
import { stripAnsi } from "../src/tools/text.ts";
import { localizedRouteDefs } from "../src/extension/ui/deck/routes.ts";
import { DEFAULT_SHORTCUTS } from "../src/extension/core/constants.ts";
import { config, setConfig } from "../src/extension/core/state.ts";
import { createCinemaBuffer } from "../src/session/cinema.ts";
import type { DeckAnimFrame } from "../src/extension/ui/deck/anim.ts";
import type { DeckNavState, DeckSessionSnapshot } from "../src/extension/ui/deck/types.ts";

const theme = {
  fg: (_color: string, text: string) => text,
  bold: (text: string) => text,
  inverse: (text: string) => `\x1b[7m${text}\x1b[27m`,
};

const snapshot: DeckSessionSnapshot = {
  modelLabel: "GPT-5.6",
  branchLabel: "main",
  contextPercent: 47,
  contextTokens: 94000,
  contextWindow: 200000,
  signalActivity: "streaming",
  signalMotion: "ember-relay",
  queueCount: 1,
  ideaCount: 3,
  skillsTotal: 12,
  skillsFlagged: 0,
  skillsWarnings: 1,
  policyEnabled: true,
  policyRuleCount: 2,
  shellName: null,
  shellCwd: null,
  shellRunning: false,
  bashModeActive: false,
  appearanceBase: "lanternwake",
  recentActivity: [],
  nextIntent: null,
  motionLevel: "full",
  policySummary: "motion full",
  cinema: createCinemaBuffer(),
  usage: { input: 0, output: 0, cacheRead: 0, cost: 0 },
  tps: { outRate: 12, inRate: 900, spark: [0, 0.4, 0.8, 1, 0.6], ttftMs: 380 },
  skills: [],
  ideas: [],
  guardrailRules: [],
};

function navState(route: DeckNavState["route"]): DeckNavState {
  return {
    route,
    selectedNav: 0,
    searchOpen: false,
    searchQuery: "",
    pendingJump: null,
    selectedAppearance: 0,
    selectedMotion: 0,
    selectedSkill: 0,
    selectedIdea: 0,
    selectedCinema: 0,
    cinemaAnchorAt: null,
    composerOpen: false,
    composerField: 0,
    assignEvent: "streaming",
    skillCreate: false,
    skillCreateName: "",
    skillWizard: null,
    navMode: false,
  };
}

const settled: DeckAnimFrame = { entrance: 1, sweep: 1, pulse: 0, breathe: 0, active: false };

test("deck animation state starts settled-forward and only re-arms on change", () => {
  const anim = createDeckAnim(1_000, "home");
  assert.equal(anim.route, "home");
  assert.equal(deckAnimFrame(anim, 1_000).entrance, 0, "the entrance starts at zero");
  assert.equal(deckAnimFrame(anim, 1_000).active, true);
  assert.equal(deckAnimFrame(anim, 1_000 + DECK_ENTRANCE_MS).entrance, 1);
  // The opening pulse rides a little past the entrance before the clock is
  // released; after that the Deck is static.
  assert.equal(deckAnimFrame(anim, 1_000 + 600).active, false, "settles at rest");

  const same = noteDeckRoute(anim, "home", 5_000);
  assert.equal(same, anim, "no change returns the same object");
  const moved = noteDeckRoute(anim, "motion", 5_000);
  assert.equal(moved.route, "motion");
  assert.equal(moved.routeChangedAt, 5_000);
  assert.equal(deckAnimFrame(moved, 5_000).sweep, 0, "a route change restarts the sweep");
  assert.equal(deckAnimFrame(moved, 5_000 + DECK_SWEEP_MS).sweep, 1);
});

test("key feedback pulses and decays without moving the route", () => {
  const anim = noteDeckInput(createDeckAnim(0, "home"), 500);
  const early = deckAnimFrame(anim, 500);
  assert.ok(early.pulse > 0.9, "the pulse starts bright");
  assert.ok(deckAnimFrame(anim, 500 + DECK_PULSE_MS).pulse < 0.3, "two half-lives in it is fading");
  assert.ok(deckAnimFrame(anim, 500 + DECK_PULSE_MS * 4).pulse < 0.02, "and gone shortly after");
  assert.equal(anim.route, "home");
});

test("remaining gesture time covers entrance, sweep and pulse", () => {
  const anim = noteDeckRoute(createDeckAnim(0, "home"), "skills", 1_000);
  // The entrance already played 1s before this route change, so only the
  // sweep is still owed.
  assert.equal(deckAnimRemainingMs(anim, 1_000), DECK_SWEEP_MS);
  assert.equal(deckAnimRemainingMs(anim, 10_000), 0);
  assert.ok(routeIsLive("motion"));
  assert.ok(routeIsLive("appearance"));
  assert.equal(routeIsLive("home"), false);
});

test("the deck keeps one body height on every route", () => {
  // A modal that resizes on navigation is the opposite of fluid. Every route
  // pads into the same frame.
  const heights = new Set<number>();
  for (const route of DECK_ROUTES) {
    heights.add(
      renderDeckFrame(
        theme as never,
        100,
        snapshot,
        navState(route),
        DEFAULT_SHORTCUTS,
        null,
        620,
        settled,
      ).length,
    );
  }
  assert.equal(heights.size, 1, `routes disagree about height: ${[...heights].join(", ")}`);
});

test("chrome density changes the deck frame height honestly", () => {
  const original = config;
  const heightFor = (density: "compact" | "medium" | "spacious") => {
    setConfig({
      ...config,
      appearance: { ...config.appearance, chromeDensity: density },
    });
    return renderDeckFrame(
      theme as never,
      100,
      snapshot,
      navState("home"),
      DEFAULT_SHORTCUTS,
      null,
      620,
      settled,
    ).length;
  };
  try {
    const compact = heightFor("compact");
    const medium = heightFor("medium");
    const spacious = heightFor("spacious");
    assert.ok(compact < medium, `compact ${compact} should be shorter than medium ${medium}`);
    assert.ok(medium < spacious, `medium ${medium} should be shorter than spacious ${spacious}`);
  } finally {
    setConfig(original);
  }
});

test("the entrance draws the edge from the centre and reveals the header", () => {
  const full = renderDeckFrame(
    theme as never,
    100,
    snapshot,
    navState("home"),
    DEFAULT_SHORTCUTS,
    null,
    620,
    settled,
  );
  const half = renderDeckFrame(
    theme as never,
    100,
    snapshot,
    navState("home"),
    DEFAULT_SHORTCUTS,
    null,
    620,
    { ...settled, entrance: 0.5, active: true },
  );
  const dashes = (line: string) => (line.match(/─/g) ?? []).length;
  assert.ok(dashes(half[0]!) < dashes(full[0]!), "half the edge is drawn");
  const halfTop = stripAnsi(half[0]!);
  assert.ok(halfTop.startsWith("╭") && halfTop.endsWith("╮"), "the corners stay anchored");
  assert.ok(!stripAnsi(half[1]!).includes("GPT-5.6"), "the header has not been revealed yet");
  assert.ok(stripAnsi(full[1]!).includes("GPT-5.6"));
  // The last row is still the settled bottom edge: the frame never collapses
  // before its content arrives.
  assert.ok(stripAnsi(half.at(-1)!).startsWith("╰"));
});

test("a route change paints one travelling accent segment on the top edge", () => {
  const sweep = renderDeckFrame(
    theme as never,
    100,
    snapshot,
    navState("home"),
    DEFAULT_SHORTCUTS,
    null,
    620,
    { ...settled, sweep: 0.5, active: true },
  );
  assert.match(sweep[0]!, /━+/, "the transition segment is visible");
  // And it is absent once the sweep settles.
  const after = renderDeckFrame(
    theme as never,
    100,
    snapshot,
    navState("home"),
    DEFAULT_SHORTCUTS,
    null,
    620,
    settled,
  );
  assert.doesNotMatch(after[0]!, /━/);
});

test("key feedback flashes the active route marker", () => {
  const pulsed = renderDeckFrame(
    theme as never,
    100,
    snapshot,
    navState("home"),
    DEFAULT_SHORTCUTS,
    null,
    620,
    { ...settled, pulse: 0.9, active: true },
  );
  assert.ok(pulsed.some((line) => line.includes("\x1b[7m›\x1b[27m")), "the marker inverts on a keypress");
  const quiet = renderDeckFrame(
    theme as never,
    100,
    snapshot,
    navState("home"),
    DEFAULT_SHORTCUTS,
    null,
    620,
    settled,
  );
  assert.ok(!quiet.some((line) => line.includes("\x1b[7m")));
  // The flash must not move the label: an inverse chip with padding made the
  // route name jump two columns to the right for one beat. Measure the nav row
  // that carries the active route's label, not the active route row itself — comparing
  // the centre heading to itself would hide a shifted marker.
  const homeLabel = localizedRouteDefs().find((def) => def.id === "home")!.label;
  const activeRouteRow = (lines: string[], frame: string): string => {
    const row = lines
      .map((text) => text.replace(/\x1b\[[0-9;]*m/g, ""))
      .find((text) => text.includes(`› ${homeLabel}`));
    assert.ok(row, `the ${frame} frame renders the active route row`);
    return row!;
  };
  const markerColumn = (lines: string[], frame: string): number => {
    const column = activeRouteRow(lines, frame).indexOf("›");
    assert.ok(column >= 0, `the ${frame} frame marks the active route`);
    return column;
  };
  assert.equal(
    markerColumn(pulsed, "pulse"),
    markerColumn(quiet, "rest"),
    "the marker keeps its column",
  );
});

test("deckFrameMs honours the WISHCRAFT_MOTION_FPS override", () => {
  const previous = process.env.WISHCRAFT_MOTION_FPS;
  try {
    delete process.env.WISHCRAFT_MOTION_FPS;
    assert.equal(deckFrameMs(), DECK_FRAME_MS, "no override keeps the authored cadence");
    process.env.WISHCRAFT_MOTION_FPS = "1";
    assert.equal(deckFrameMs(), 1000, "a 1 FPS override is a 1000ms paint");
    process.env.WISHCRAFT_MOTION_FPS = "30";
    assert.equal(deckFrameMs(), frameMsForFps(30));
  } finally {
    if (previous === undefined) delete process.env.WISHCRAFT_MOTION_FPS;
    else process.env.WISHCRAFT_MOTION_FPS = previous;
  }
});

test("the live throughput trace renders from real samples", () => {
  const lines = renderDeckFrame(
    theme as never,
    100,
    snapshot,
    navState("home"),
    DEFAULT_SHORTCUTS,
    null,
    620,
    settled,
  );
  const body = lines.join("\n");
  assert.match(body, /12\/s/, "the rate is shown");
  assert.match(body, /[\u2801-\u28ff]/, "and drawn with the braille trace");
});
