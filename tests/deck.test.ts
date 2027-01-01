import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DECK_ROUTE_DEFS,
  deckRouteByJump,
  isDeckRoute,
  parseDeckRouteArg,
} from "../src/extension/ui/deck/routes.ts";
import { DECK_ROUTES } from "../src/extension/ui/deck/types.ts";
import {
  deckFooter,
  fitFooter,
  filterDeckRoutes,
  renderDeckFrame,
} from "../src/extension/ui/deck/render.ts";
import { filterSkillRows } from "../src/extension/ui/deck/skills-body.ts";
import { motionGalleryLines } from "../src/extension/ui/deck/route-bodies.ts";
import { draftFromMotion } from "../src/motion/composer.ts";
import { getMotion } from "../src/motion/catalog.ts";
import type { DeckNavState, DeckSessionSnapshot } from "../src/extension/ui/deck/types.ts";
import { rightRail } from "../src/extension/ui/deck/rail.ts";
import { stripAnsi } from "../src/tools/text.ts";
import { visibleWidth } from "@earendil-works/pi-tui";
import { DEFAULT_SHORTCUTS } from "../src/extension/core/constants.ts";
import { config, setConfig } from "../src/extension/core/state.ts";
import { setLocale } from "../src/i18n/index.ts";
import { createCinemaBuffer, recordBeat, type CinemaBeat } from "../src/session/cinema.ts";
import { createSkillWizard } from "../src/extension/skills/workbench.ts";

const snapshot: DeckSessionSnapshot = {
  modelLabel: "GPT-5.6",
  branchLabel: "main",
  contextPercent: 47,
  contextTokens: 94000,
  contextWindow: 200000,
  signalActivity: "streaming",
  signalMotion: "ember-relay",
  queueCount: 1,
  ideaCount: 4,
  skillsTotal: 27,
  skillsWarnings: 2,
  skillsFlagged: 2,
  policyEnabled: true,
  policyRuleCount: 3,
  shellName: "bash",
  shellCwd: "/home/joep/Code/GroepOnline/pi-wishcraft/repo",
  shellRunning: false,
  bashModeActive: false,
  appearanceBase: "lanternwake",
  recentActivity: ["read_file", "grep_pattern"],
  nextIntent: "Improve Signal motion engine",
  motionLevel: "full",
  policySummary: "motion full",
  cinema: createCinemaBuffer(),
  usage: { input: 182_000, output: 41_000, cacheRead: 90_000, cost: 1.42 },
  skills: [
    { name: "wishcraft-tui", category: "project", status: "ok", description: "TUI design skill", usage: 4 },
    { name: "review", category: "global", status: "warn", description: "Review checklist", usage: 0 },
  ],
  ideas: [{ text: "Ship the Motion Gallery", reviewStatus: "in-progress" }],
  guardrailRules: [{ action: "deny", tool: "bash", reason: "destructive rm" }],
};

const navState: DeckNavState = {
  route: "home",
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

// Identity theme: the Deck measures visible width, so a theme that injects
// visible markers would truncate every column it colours.
const theme = {
  fg: (_color: string, text: string) => text,
  bold: (text: string) => text,
};

test("deck exposes fourteen routes", () => {
  assert.equal(DECK_ROUTES.length, 14);
  assert.equal(DECK_ROUTE_DEFS.length, 14);
  assert.ok(DECK_ROUTE_DEFS.some((route) => route.id === "hearth"), "Hearth is registered");
  // Every route needs a unique jump key so `g <key>` never collides.
  const jumpKeys = DECK_ROUTE_DEFS.map((route) => route.jumpKey);
  assert.equal(new Set(jumpKeys).size, jumpKeys.length);
  assert.equal(deckRouteByJump("p"), "ports");
  assert.equal(deckRouteByJump("v"), "cinema");
});

test("parseDeckRouteArg resolves named routes", () => {
  assert.equal(parseDeckRouteArg(""), "home");
  assert.equal(parseDeckRouteArg("skills"), "skills");
  assert.equal(parseDeckRouteArg("motion gallery"), "motion");
  assert.equal(parseDeckRouteArg("unknown"), "home");
  assert.equal(parseDeckRouteArg("settings"), "appearance");
  assert.equal(parseDeckRouteArg("config"), "appearance");
});

test("jump keys follow posting-style g-prefix ergonomics", () => {
  assert.equal(deckRouteByJump("h"), "home");
  assert.equal(deckRouteByJump("s"), "signal");
  assert.equal(deckRouteByJump("i"), "ideas");
  assert.equal(deckRouteByJump("a"), "appearance");
  assert.equal(deckRouteByJump("m"), "motion");
  assert.equal(deckRouteByJump("v"), "cinema");
});

test("filterDeckRoutes matches labels and ids", () => {
  const matches = filterDeckRoutes("guard");
  assert.ok(matches.includes("guardrails"));
  assert.ok(isDeckRoute("diagnostics"));
});

test("renderDeckFrame draws a single continuous outer frame", () => {
  const lines = renderDeckFrame(theme as never, 96, snapshot, navState, DEFAULT_SHORTCUTS);
  assert.ok(lines[0]?.includes("╭"));
  assert.ok(lines.at(-1)?.includes("╯"));
  assert.ok(lines.some((line) => line.includes("GPT-5.6")));
  assert.ok(lines.some((line) => line.includes("Next intent")));
  assert.ok(lines.some((line) => line.includes("Activity")));
});

test("home route shows context bar without raw cost counters", () => {
  const lines = renderDeckFrame(theme as never, 96, snapshot, navState, DEFAULT_SHORTCUTS);
  const body = stripAnsi(lines.join("\n"));
  assert.match(body, /47%/);
  assert.doesNotMatch(body, /\$[0-9]/);
  assert.match(body, /Lanternwake · ember-relay · full/);
});

test("signal route names the three lanes", () => {
  const lines = renderDeckFrame(
    theme as never,
    96,
    snapshot,
    { ...navState, route: "signal", selectedNav: 1 },
    DEFAULT_SHORTCUTS,
  );
  const body = lines.join("\n");
  assert.match(body, /Signal lanes/);
  assert.match(body, /Identity · Activity · Context/);
  assert.match(body, /Lanternwake/);
});

test("deckFooter is route-specific", () => {
  assert.match(deckFooter({ ...navState, route: "appearance" }), /select base/);
  assert.match(deckFooter({ ...navState, route: "motion" }), /composer/);
  assert.match(deckFooter({ ...navState, route: "skills" }), /n new/);
  assert.match(deckFooter({ ...navState, route: "ideas" }), /idea/);
  assert.match(deckFooter({ ...navState, composerOpen: true }), /nudge/);
  assert.match(deckFooter({ ...navState, skillCreate: true }), /create/);
  assert.match(deckFooter({ ...navState, searchOpen: true, searchQuery: "hex" }), /\/ hex_/);
  // one-press return to the NAVIGATION column is advertised on list routes
  assert.match(deckFooter({ ...navState, route: "skills" }), /←\/tab nav/);
  assert.match(deckFooter({ ...navState, route: "motion" }), /←\/tab nav/);
});

test("the default footer advertises the Hearth jump in both locales", () => {
  const footer = deckFooter({ ...navState, route: "home" });
  assert.match(footer, /g f Hearth/, "the new route is discoverable from the footer");
  assert.match(footer, /\? Help/, "the help key keeps its hint");
  assert.doesNotMatch(footer, /g i Ideas/, "the stale Ideas jump is gone");

  setLocale("nl");
  try {
    const dutch = deckFooter({ ...navState, route: "home" });
    assert.match(dutch, /g f Haard/, "the Dutch override carries the new jump");
    assert.match(dutch, /\? Help/, "and keeps the help hint");
    assert.doesNotMatch(dutch, /g i Ideeën/, "the Dutch override is not stale");
  } finally {
    setLocale("en");
  }
});

test("filterSkillRows matches name, category, and description", () => {
  assert.equal(filterSkillRows(snapshot.skills, "").length, 2);
  assert.equal(filterSkillRows(snapshot.skills, "tui").length, 1);
  assert.equal(filterSkillRows(snapshot.skills, "global").length, 1);
  assert.equal(filterSkillRows(snapshot.skills, "no-such-skill").length, 0);
});

test("motion route lists the gallery with a live preview strip", () => {
  const lines = renderDeckFrame(
    theme as never,
    96,
    snapshot,
    { ...navState, route: "motion", selectedNav: 8, selectedMotion: 0 },
    DEFAULT_SHORTCUTS,
  );
  const body = lines.join("\n");
  assert.match(body, /Ember Relay|ember-relay|Wishcraft/i);
  assert.match(body, /composer/i);
  assert.match(body, /assign streaming/);
  assert.match(body, /wishcraft \d+/);
});

test("motion gallery tick is injectable", () => {
  const a = renderDeckFrame(
    theme as never,
    96,
    snapshot,
    { ...navState, route: "motion", selectedNav: 8 },
    DEFAULT_SHORTCUTS,
    null,
    0,
  ).join("\n");
  const b = renderDeckFrame(
    theme as never,
    96,
    snapshot,
    { ...navState, route: "motion", selectedNav: 8 },
    DEFAULT_SHORTCUTS,
    null,
    0,
  ).join("\n");
  assert.equal(a, b);
});

test("skills create mode shows the inline name wizard", () => {
  const lines = renderDeckFrame(
    theme as never,
    96,
    snapshot,
    { ...navState, route: "skills", skillCreate: true, skillCreateName: "lantern" },
    DEFAULT_SHORTCUTS,
  );
  const body = lines.join("\n");
  assert.match(body, /New skill/);
  assert.match(body, /lantern/);
});

test("skills route renders the workbench list", () => {
  const lines = renderDeckFrame(
    theme as never,
    96,
    snapshot,
    { ...navState, route: "skills", selectedNav: 2 },
    DEFAULT_SHORTCUTS,
  );
  const body = lines.join("\n");
  assert.match(body, /Workbench/);
  assert.match(body, /wishcraft-tui/);
});

test("appearance search filters the center list", () => {
  const lines = renderDeckFrame(
    theme as never,
    96,
    snapshot,
    { ...navState, route: "appearance", searchQuery: "ember relay", selectedAppearance: 0 },
    DEFAULT_SHORTCUTS,
  );
  const body = lines.join("\n");
  assert.match(body, /Ember Relay/);
  assert.match(body, /Search \d+/);
});

test("skills wizard renders inside the deck", () => {
  const wizard = { ...createSkillWizard(), name: "lantern" };
  const lines = renderDeckFrame(
    theme as never,
    96,
    snapshot,
    { ...navState, route: "skills", skillWizard: wizard },
    DEFAULT_SHORTCUTS,
  );
  const body = lines.join("\n");
  assert.match(body, /New skill wizard/);
  assert.match(body, /lantern/);
});

test("appearance route lists structural bases with a cursor", () => {
  const lines = renderDeckFrame(
    theme as never,
    96,
    snapshot,
    { ...navState, route: "appearance", selectedNav: 7, selectedAppearance: 5 },
    DEFAULT_SHORTCUTS,
  );
  const body = lines.join("\n");
  assert.match(body, /Hexforge/);
  assert.match(body, /Lanternwake/);
  assert.match(body, /enter apply/i);
  assert.match(body, /→/);
});

test("skills rows show a run count, not a hash-bar spark", () => {
  const lines = renderDeckFrame(
    theme as never,
    96,
    snapshot,
    { ...navState, route: "skills", selectedNav: 2 },
    DEFAULT_SHORTCUTS,
  ).join("\n");
  assert.match(lines, /wishcraft-tui/);
  assert.match(lines, /4×/, "usage renders as a count");
  assert.doesNotMatch(lines, /####/, "no fake progress bar");
});

test("rail health counts skills, not doctor rows", () => {
  // One skill can raise three doctor rows (duplicate, description budget,
  // unused). Health must never read as a negative count on the rail.
  const rail = rightRail(
    { ...snapshot, skillsTotal: 2, skillsWarnings: 4, skillsFlagged: 1 },
    theme as never,
    34,
    "home",
  ).join("\n");
  assert.match(stripAnsi(rail), /✓ 1 healthy/);
  assert.doesNotMatch(stripAnsi(rail), /-\d healthy/);

  const allFlagged = rightRail(
    { ...snapshot, skillsTotal: 1, skillsWarnings: 3, skillsFlagged: 1 },
    theme as never,
    34,
    "home",
  ).join("\n");
  assert.match(stripAnsi(allFlagged), /✓ 0 healthy/);
});

test("fitFooter keeps the invariant hints when a route overruns", () => {
  const motion = deckFooter({ ...navState, route: "motion" });
  assert.ok(visibleWidth(motion) > 60);
  const fitted = fitFooter(motion, 60);
  assert.ok(visibleWidth(fitted) <= 60, `width ${visibleWidth(fitted)}`);
  assert.match(fitted, /Esc Close$/, "the close hint survives truncation");
  assert.ok(fitted.startsWith("…"), "dropped segments are marked");

  // A footer that already fits is untouched.
  assert.equal(fitFooter("esc back", 20), "esc back");
});

const cinemaBeats: CinemaBeat[] = [
  { at: 1_000, kind: "turn", label: "turn 1", intensity: 0.3 },
  { at: 1_400, kind: "stream", label: "streaming burst", intensity: 0.55 },
  { at: 1_900, kind: "tool", label: "tool read_file", intensity: 0.9 },
  { at: 2_600, kind: "tool", label: "tool edit", intensity: 0.45 },
  { at: 3_400, kind: "motion", label: "turn complete", intensity: 0.5 },
];

const cinemaSnapshot: DeckSessionSnapshot = {
  ...snapshot,
  cinema: cinemaBeats.reduce(recordBeat, createCinemaBuffer()),
};

function cinemaState(selectedCinema: number): DeckNavState {
  const beat = cinemaSnapshot.cinema.beats[selectedCinema] ?? null;
  return {
    ...navState,
    route: "cinema",
    selectedNav: DECK_ROUTES.indexOf("cinema"),
    selectedCinema,
    cinemaAnchorAt: beat?.at ?? null,
    cinemaAnchorBeat: beat,
  };
}

test("the cinema route replays the reel as a scrubbable band", () => {
  const lines = renderDeckFrame(
    theme as never,
    100,
    cinemaSnapshot,
    cinemaState(2),
    DEFAULT_SHORTCUTS,
    null,
    5_000,
  );
  const body = stripAnsi(lines.join("\n"));
  assert.match(body, /5 beats/);
  assert.match(body, /Last beats/);
  assert.match(body, /›/);
  assert.match(body, /tool read_file/);
  assert.match(body, /\^/);
  for (const line of lines) {
    assert.equal(visibleWidth(line), 100, `a 100-column cinema frame line is ${visibleWidth(line)} wide`);
  }
});

test("motion gallery passes ascii through to the preview strip", () => {
  const lines = motionGalleryLines(
    snapshot,
    { ...navState, route: "motion" },
    40,
    null,
    1_200,
    true,
  );
  assert.match(lines[2] ?? "", /^[\x20-\x7E]+$/);

  const draft = draftFromMotion(getMotion("ember-relay")!, "streaming");
  const composer = motionGalleryLines(
    snapshot,
    { ...navState, route: "motion", composerOpen: true },
    40,
    draft,
    1_200,
    true,
  );
  assert.match(composer[1] ?? "", /^[\x20-\x7E]+$/, "composer preview stays ASCII");
});

test("compact cinema keeps the complete reel evidence budget", () => {
  const original = config;
  try {
    setConfig({
      ...config,
      appearance: { ...config.appearance, chromeDensity: "compact" },
    });
    const lines = renderDeckFrame(
      theme as never,
      100,
      cinemaSnapshot,
      cinemaState(cinemaBeats.length - 1),
      DEFAULT_SHORTCUTS,
      null,
      5_000,
    );
    const body = stripAnsi(lines.join("\n"));
    for (const beat of cinemaBeats) {
      assert.ok(body.includes(beat.label), `${beat.label} missing from compact cinema`);
    }
    assert.doesNotMatch(body, /more — ↑↓ to scroll/);
  } finally {
    setConfig(original);
  }
});

test("the cinema band is exact width at every deck size", () => {
  for (const width of [56, 80, 100, 140]) {
    const lines = renderDeckFrame(
      theme as never,
      width,
      cinemaSnapshot,
      cinemaState(0),
      DEFAULT_SHORTCUTS,
      null,
      5_000,
    );
    for (const line of lines) {
      assert.equal(visibleWidth(line), width, `a ${width}-column cinema line is ${visibleWidth(line)} wide`);
    }
  }
});

test("renderDeckFrame wires the cinema braille band with an ascii semantic fallback", () => {
  const render = (hostAscii = false) =>
    stripAnsi(
      renderDeckFrame(
        theme as never,
        100,
        cinemaSnapshot,
        cinemaState(2),
        DEFAULT_SHORTCUTS,
        null,
        5_000,
        null,
        false,
        undefined,
        hostAscii,
      ).join("\n"),
    );

  const unicode = render(false);
  assert.match(unicode, /[\u2801-\u28ff]/, "the real Cinema route contains lit braille matrix cells");
  const legendIndex = unicode.indexOf("T turn · s stream");
  const firstBrailleIndex = unicode.search(/[\u2801-\u28ff]/);
  assert.ok(legendIndex >= 0, "the Cinema legend is present at this width");
  assert.ok(
    firstBrailleIndex > legendIndex,
    "the semantic legend explains the tape before the braille intensity band",
  );
  assert.match(unicode, /\^/, "the semantic scrub marker stays beside the matrix");
  assert.equal(render(false), unicode, "the static/reduced Cinema output is deterministic");

  const ascii = render(true);
  assert.doesNotMatch(ascii, /[\u2800-\u28ff]/, "ASCII hosts never receive braille cells");
  assert.match(ascii, /\^/);
  assert.match(ascii, /tool read_file · intensity 90%|tool read_file \. intensity 90%/);
});

test("scrubbing moves the playhead without touching the reel", () => {
  const render = (selectedCinema: number) =>
    renderDeckFrame(
      theme as never,
      100,
      cinemaSnapshot,
      cinemaState(selectedCinema),
      DEFAULT_SHORTCUTS,
      null,
      5_000,
    ).map((line) => stripAnsi(line));
  const first = render(0);
  const last = render(cinemaBeats.length - 1);
  assert.notEqual(first.join("\n"), last.join("\n"), "the playhead is not frozen");
  const markerRow = (lines: string[]) => lines.findIndex((line) => line.includes("^"));
  const captionFor = (lines: string[]) => lines[markerRow(lines) + 1] ?? "";
  assert.match(captionFor(first), /turn 1/);
  assert.match(captionFor(last), /turn complete/);
});

test("the cinema header shows sub-second spans in milliseconds", () => {
  const beats: CinemaBeat[] = [
    { at: 1_000, kind: "turn", label: "turn 1", intensity: 0.3 },
    { at: 1_400, kind: "tool", label: "tool read_file", intensity: 0.9 },
  ];
  const body = stripAnsi(
    renderDeckFrame(
      theme as never,
      100,
      { ...snapshot, cinema: { beats, turnBase: 0 } },
      { ...navState, route: "cinema", selectedCinema: 0 },
      DEFAULT_SHORTCUTS,
      null,
      5_000,
    ).join("\n"),
  );
  assert.match(body, /2 beats · 400ms/);
});

test("the cinema caption describes the selected beat when timestamps tie", () => {
  const beats: CinemaBeat[] = [
    { at: 2_000, kind: "tool", label: "tool read_file", intensity: 0.9 },
    { at: 2_000, kind: "tool", label: "tool grep_pattern", intensity: 0.7 },
  ];
  const lines = renderDeckFrame(
    theme as never,
    100,
    { ...snapshot, cinema: { beats, turnBase: 0 } },
    {
      ...navState,
      route: "cinema",
      selectedCinema: 0,
      cinemaAnchorAt: beats[0]!.at,
      cinemaAnchorBeat: beats[0]!,
    },
    DEFAULT_SHORTCUTS,
    null,
    5_000,
  ).map((line) => stripAnsi(line));
  const marker = lines.findIndex((line) => line.includes("^"));
  assert.match(lines[marker + 1] ?? "", /tool read_file/, "the caption follows the highlighted row");
});

test("an empty cinema says so instead of drawing a lie", () => {
  const body = stripAnsi(
    renderDeckFrame(
      theme as never,
      100,
      snapshot,
      { ...navState, route: "cinema", selectedNav: DECK_ROUTES.indexOf("cinema") },
      DEFAULT_SHORTCUTS,
      null,
      5_000,
    ).join("\n"),
  );
  assert.match(body, /No beats yet/);
  assert.doesNotMatch(body, /Last beats/);
});


test("home keeps every quick key inside the center row budget with live throughput", () => {
  const lines = renderDeckFrame(
    theme as never,
    96,
    {
      ...snapshot,
      tps: { outRate: 42, inRate: 12, spark: [1, 2, 3], ttftMs: 400 },
    },
    navState,
    DEFAULT_SHORTCUTS,
    null,
    5000,
  );
  const body = stripAnsi(lines.join("\n"));
  assert.match(body, /idea in editor/);
  assert.doesNotMatch(body, /more — ↑↓ to scroll/);
});

test("hearth physics are independent of repaint history for the same deck clock", () => {
  const live = {
    ...snapshot,
    tps: { outRate: 80, inRate: 20, spark: [1, 2, 3], ttftMs: 400 },
  };
  const state = { ...navState, route: "hearth" as const };
  const renderAt = (owner: object, now: number) => renderDeckFrame(
    theme as never,
    96,
    live,
    state,
    DEFAULT_SHORTCUTS,
    null,
    now,
    null,
    true,
    owner,
  ).join("\n");
  const ownerA = {};
  const ownerB = {};
  renderAt(ownerA, 1000);
  renderAt(ownerB, 1000);
  renderAt(ownerA, 1731);
  renderAt(ownerA, 2893);
  assert.equal(renderAt(ownerA, 3000), renderAt(ownerB, 3000));
});

test("the hearth route burns inside the frame at every width", () => {
  for (const width of [80, 100, 140]) {
    const lines = renderDeckFrame(
      theme as never,
      width,
      snapshot,
      { ...navState, route: "hearth" },
      DEFAULT_SHORTCUTS,
      null,
      5000,
    );
    for (const line of lines) {
      assert.equal(visibleWidth(line), width, `a ${width}-column frame line is ${visibleWidth(line)} wide`);
    }
    const text = stripAnsi(lines.join("\n"));
    assert.match(text, /Active route: Hearth/);
    assert.match(text, /fire \d+%/);
  }
});

test("a runtime ambient-policy denial gates hearth motion even when the render argument is omitted", () => {
  const live = {
    ...snapshot,
    isAmbientMotionAllowed: false,
    tps: { outRate: 80, inRate: 20, spark: [1, 2, 3], ttftMs: 400 },
  };
  const state = { ...navState, route: "hearth" as const };
  const implicit = renderDeckFrame(
    theme as never,
    100,
    live,
    state,
    DEFAULT_SHORTCUTS,
    null,
    5000,
    null,
    true,
    undefined,
    false,
  );
  const explicit = renderDeckFrame(
    theme as never,
    100,
    live,
    state,
    DEFAULT_SHORTCUTS,
    null,
    5000,
    null,
    true,
    undefined,
    false,
    false,
  );
  assert.deepEqual(implicit, explicit);
});

test("the hearth keeps its lantern when nothing is burning", () => {
  const cold = stripAnsi(
    renderDeckFrame(
      theme as never,
      100,
      { ...snapshot, tps: undefined },
      { ...navState, route: "hearth" },
      DEFAULT_SHORTCUTS,
      null,
      5000,
    ).join("\n"),
  );
  assert.match(cold, /fire 0%/);
  assert.match(cold, /[\u2801-\u28ff]/, "the lantern is drawn even at zero throughput");
  assert.doesNotMatch(cold, /ttft/);
});

test("the hearth is a live route: it leases frames while it is open", async () => {
  const { routeIsLive } = await import("../src/extension/ui/deck/anim.ts");
  assert.equal(routeIsLive("hearth"), true, "the fire has to be able to move");
  assert.equal(routeIsLive("home"), false);
});

test("metadata-only contribution uses one catalog for route, jump, index, navigation and body", async () => {
  const { registerDeckRoute, clearContributions } = await import("../src/contrib/registry.ts");
  const { getAllDeckRouteDefs, deckRouteIndex } = await import("../src/extension/ui/deck/routes.ts");
  const { createDeckNavState, handleDeckNavigation } = await import("../src/extension/ui/deck/navigation.ts");
  clearContributions();
  try {
    assert.equal(registerDeckRoute({ id: "addon", label: "Addon", description: "Metadata details", jumpKey: "g" }), true);
    assert.equal(registerDeckRoute({ id: "other", label: "Other", jumpKey: "g" }), true);
    registerDeckRoute({ id: "home", label: "Shadow", jumpKey: "z" });
    registerDeckRoute({ id: "settings", label: "Alias shadow", jumpKey: "x" });
    assert.equal(getAllDeckRouteDefs().filter((r) => r.id === "home").length, 1);
    assert.equal(isDeckRoute("settings"), false);
    assert.equal(deckRouteByJump("g"), "addon");
    assert.equal(deckRouteByJump(""), null);
    assert.equal(deckRouteIndex(parseDeckRouteArg("addon")), DECK_ROUTE_DEFS.length);
    assert.ok(filterDeckRoutes("Metadata details").includes(parseDeckRouteArg("addon")));
    let state = createDeckNavState("diagnostics");
    const store = { get: () => state, set: (next: DeckNavState) => { state = next; } };
    const setRoute = (route: DeckNavState["route"]) => {
      state = { ...state, route, selectedNav: deckRouteIndex(route) };
    };
    handleDeckNavigation(store, "\x1b[B", setRoute);
    assert.equal(state.route, "addon");
    handleDeckNavigation(store, "\x1b[B", setRoute);
    assert.equal(state.route, "other");
    handleDeckNavigation(store, "\x1b[A", setRoute);
    assert.equal(state.route, "addon");
    const output = stripAnsi(renderDeckFrame(theme as never, 120, snapshot, state, DEFAULT_SHORTCUTS).join("\n"));
    assert.match(output, /metadata only/i);
    assert.match(output, /Metadata details/);
    assert.doesNotMatch(output, /Alias shadow|Shadow/);
    clearContributions();
    handleDeckNavigation(store, "\x1b[B", setRoute);
    assert.equal(state.route, "home", "unregistered route returns to Home");
  } finally {
    clearContributions();
  }
});
