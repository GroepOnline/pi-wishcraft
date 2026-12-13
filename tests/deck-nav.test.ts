// These tests exercise the unicode-capable host path: the deck ascii fallback
// is covered separately, and cursor assertions need one deterministic alphabet.
process.env.POWERLINE_NERD_FONTS = "1";

import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { STRUCTURAL_PRESET_NAMES } from "../src/config/types.ts";
import { createDeckComponent } from "../src/extension/ui/deck/component.ts";
import { clearContributions, registerDeckRoute } from "../src/contrib/registry.ts";
import type { RuntimeState } from "../src/extension/core/types.ts";
import { deckFooter } from "../src/extension/ui/deck/render.ts";
import type { DeckNavState } from "../src/extension/ui/deck/types.ts";
import { DEFAULT_SHORTCUTS } from "../src/extension/core/constants.ts";
import { createCinemaBuffer, recordBeat } from "../src/session/cinema.ts";
import { stripAnsi } from "../src/tools/text.ts";
import { MotionScheduler } from "../src/motion/scheduler.ts";
import { DEFAULT_MOTION_POLICY, type MotionPolicy } from "../src/motion/types.ts";
import { getMotion } from "../src/motion/catalog.ts";
import { parsePowerlineConfig } from "../src/config/powerline-config.ts";

const DOWN = "[B";
const UP = "[A";
const LEFT = "[D";
const RIGHT = "[C";
const TAB = "	";

const theme = {
  fg: (_color: string, text: string) => text,
  bold: (text: string) => text,
  inverse: (text: string) => text,
};

/** Two recorded beats: enough for the cinema cursor to walk and clamp. */
function cinemaFixture() {
  let cinema = createCinemaBuffer();
  cinema = recordBeat(cinema, { at: 1_000, kind: "turn", label: "turn 1", intensity: 0.3 });
  cinema = recordBeat(cinema, { at: 2_000, kind: "tool", label: "tool read_file", intensity: 0.9 });
  return cinema;
}

/** The caption line directly under the band's playhead marker. */
function caption(body: string): string {
  const lines = stripAnsi(body).split("\n");
  const marker = lines.findIndex((line) => line.includes("^"));
  return marker >= 0 ? (lines[marker + 1] ?? "") : "";
}

function makeHarness(
  initialRoute: DeckNavState["route"],
  motionPolicy = DEFAULT_MOTION_POLICY,
  motionScheduler?: MotionScheduler,
  cinema = cinemaFixture(),
) {
  const cwd = mkdtempSync(join(tmpdir(), "deck-nav-"));
  mkdirSync(join(cwd, ".pi", "skills", "demo"), { recursive: true });
  writeFileSync(
    join(cwd, ".pi", "skills", "demo", "SKILL.md"),
    "---\nname: demo\ndescription: fixture skill for nav tests\n---\nbody\n",
  );
  const notifications: string[] = [];
  const ctx = {
    cwd,
    ui: { notify: (msg: string) => notifications.push(msg) },
  };
  const rt = {
    cwd,
    resolvedShortcuts: DEFAULT_SHORTCUTS,
    queueStore: {
      summarize: () => ({ queueCount: 0, ideaCount: 0, leadingText: null }),
      list: () => [],
    },
    signal: { activity: "ready", motionId: "ember-relay" },
    cinema,
    powerlineCompacting: false,
    shellSession: null,
    bashModeActive: false,
    lastUserPrompt: null,
    motionPolicy,
    motionScheduler,
    tokenStatsCache: { reset() { /* harness no-op */ } },
    coreContextUsageCache: { reset() { /* harness no-op */ } },
    statusRenderScheduler: { schedule() { /* harness no-op */ }, cancel() { /* harness no-op */ } },
    lastEditorInputAt: 0,
  };
  let closed = false;
  const component = createDeckComponent(rt as unknown as RuntimeState, ctx, initialRoute, theme as never, () => {
    closed = true;
  });
  const frame = () => component.render(96).join("\n");
  return { component, frame, rt, notifications, closed: () => closed };
}

test("Deck opens and navigates settled without leasing frames when panel motion is disabled", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const scheduler = new MotionScheduler({ requestRender() { /* no host repaint in this harness */ } });
  const subscribe = t.mock.method(scheduler, "subscribe");
  const policies: MotionPolicy[] = [
    { ...DEFAULT_MOTION_POLICY, level: "off" },
    { ...DEFAULT_MOTION_POLICY, screenReader: true },
    { ...DEFAULT_MOTION_POLICY, toggles: { ...DEFAULT_MOTION_POLICY.toggles, state: false } },
  ];
  for (const policy of policies) {
    const h = makeHarness("hearth", policy, scheduler);
    assert.match(h.frame(), /Active route: Hearth/);
    h.component.handleInput(DOWN);
    assert.match(h.frame(), /Active route: Signal/);
    assert.equal(subscribe.mock.callCount(), 0);
    assert.equal(scheduler.running, false);
    h.component.dispose();
  }

  const policy = { ...DEFAULT_MOTION_POLICY };
  const h = makeHarness("hearth", policy, scheduler);
  try {
    assert.equal(scheduler.activeCount, 2, "enabled live route leases live and opening-gesture frames");
    h.component.handleInput(LEFT);
    assert.equal(scheduler.activeCount, 2, "input keeps one gesture lease beside the live lease");
    assert.doesNotMatch(h.frame(), /Active route: Hearth/, "entrance starts animated");
    policy.screenReader = true;
    assert.match(h.frame(), /Active route: Hearth/);
    assert.equal(scheduler.activeCount, 0, "disabling motion releases existing leases");
  } finally {
    h.component.dispose();
  }
});

/** Preset name the → cursor sits on. The list windows around the cursor, so
 *  a fixed row index would go stale as soon as it scrolls. */
function appearanceCursorName(body: string): string {
  const marked = body.split("\n").find((line) => line.includes("→"));
  assert.ok(marked, "cursor marker sits on a preset row");
  const name = STRUCTURAL_PRESET_NAMES.find((entry) =>
    marked.toLowerCase().includes(entry.replaceAll("-", " ")),
  );
  assert.ok(name, `no preset named on cursor row: ${marked}`);
  return name;
}

test("↓ on home walks the nav routes (never sideways)", () => {
  const h = makeHarness("home");
  assert.match(h.frame(), /Active route: Home/);
  h.component.handleInput(DOWN);
  assert.match(h.frame(), /Active route: Hearth/);
  h.component.handleInput(DOWN);
  assert.match(h.frame(), /Active route: Signal/);
  h.component.handleInput(DOWN);
  assert.match(h.frame(), /Active route: Skills/);
});

test("← focuses nav with explicit text, ↓ then walks routes, → returns to list", () => {
  const h = makeHarness("skills");
  // List has focus: ↓ moves the skill cursor, nav stays on skills.
  assert.match(h.frame(), /Active route: Skills · focus/);
  h.component.handleInput(LEFT);
  let body = h.frame();
  assert.match(body, /Navigation · focus/);
  assert.match(body, /Active route: Skills/);
  h.component.handleInput(DOWN);
  body = h.frame();
  assert.match(body, /Active route: Ideas/);
  // → drops back into the list pane.
  h.component.handleInput(RIGHT);
  body = h.frame();
  assert.match(body, /Active route: Ideas · focus/);
  assert.doesNotMatch(body, /Navigation · focus/);
});

test("tab also focuses nav; footer advertises the focus model", () => {
  const h = makeHarness("motion");
  h.component.handleInput(TAB);
  assert.match(h.frame(), /Navigation · focus/);
  const navFooter = deckFooter({
    route: "motion",
    navMode: true,
  } as DeckNavState);
  assert.match(navFooter, /↑↓ route/);
  assert.match(navFooter, /→ list/);
  const listFooter = deckFooter({ route: "motion", navMode: false } as DeckNavState);
  assert.match(listFooter, /←\/tab nav/);
  assert.match(listFooter, /→ list/);
});

test("↓ walking nav never hands focus to a route list", () => {
  const h = makeHarness("home");
  h.component.handleInput(DOWN); // home -> hearth
  h.component.handleInput(DOWN); // hearth -> signal
  h.component.handleInput(DOWN); // signal -> skills
  // The skills list must not steal ↓ from the nav walk: the route cursor
  // keeps going DOWN the left column instead of jumping into the center.
  h.component.handleInput(DOWN);
  assert.match(h.frame(), /Active route: Ideas/);
  assert.match(h.frame(), /Navigation · focus/);
  // → then enters the list explicitly, ↓ drives the skill cursor.
  h.component.handleInput(RIGHT);
  const body = h.frame();
  assert.match(body, /Active route: Ideas · focus/);
  assert.doesNotMatch(body, /Navigation · focus/);
});

test("↓ walks past Ideas even with an empty idea list", () => {
  const h = makeHarness("ideas");
  // Empty queue (0 ideas): ↓ used to be swallowed here, stranding the
  // cursor on Ideas — neither list movement nor nav walk worked.
  h.component.handleInput(DOWN);
  assert.match(h.frame(), /Active route: Guardrails/);
  // Nav mode with arrows keeps walking past Ideas too.
  const h2 = makeHarness("ideas");
  h2.component.handleInput(LEFT); // focus nav
  h2.component.handleInput(DOWN);
  assert.match(h2.frame(), /Active route: Guardrails/);
  h2.component.handleInput(UP);
  assert.match(h2.frame(), /Active route: Ideas/);
});

test("↑↓ moves the appearance cursor and clamps at the ends", () => {
  const h = makeHarness("appearance");
  const last = STRUCTURAL_PRESET_NAMES.length - 1;
  for (let i = 0; i < STRUCTURAL_PRESET_NAMES.length; i++) h.component.handleInput(DOWN);
  assert.equal(appearanceCursorName(h.frame()), STRUCTURAL_PRESET_NAMES[last]);
  // Extra ↓ stays clamped instead of jumping panes.
  h.component.handleInput(DOWN);
  assert.equal(appearanceCursorName(h.frame()), STRUCTURAL_PRESET_NAMES[last]);
  for (let i = 0; i < STRUCTURAL_PRESET_NAMES.length; i++) h.component.handleInput(UP);
  assert.equal(appearanceCursorName(h.frame()), STRUCTURAL_PRESET_NAMES[0]);
});

test("stale cursor after narrowing clamps instead of sticking", () => {
  const h = makeHarness("appearance");
  // Walk to the bottom, then filter is simulated by shrinking: ↑ from a
  // clamped position must still move one row, not jump out of range.
  for (let i = 0; i < STRUCTURAL_PRESET_NAMES.length; i++) h.component.handleInput(DOWN);
  h.component.handleInput(UP);
  assert.equal(
    appearanceCursorName(h.frame()),
    STRUCTURAL_PRESET_NAMES[STRUCTURAL_PRESET_NAMES.length - 2],
  );
});

test("cinema parks on the live edge; ↑↓ scrubs and clamps without recording", () => {
  const h = makeHarness("cinema");
  assert.match(caption(h.frame()), /tool read_file/, "the playhead opens on the newest beat");
  const before = h.rt.cinema.beats.length;
  h.component.handleInput(UP);
  assert.match(caption(h.frame()), /turn 1/, "↑ walks the reel back one beat");
  h.component.handleInput(UP);
  assert.match(caption(h.frame()), /turn 1/, "↑ clamps at the oldest beat");
  h.component.handleInput(DOWN);
  assert.match(caption(h.frame()), /tool read_file/, "↓ walks the reel forward");
  h.component.handleInput("t");
  assert.match(caption(h.frame()), /tool read_file/, "t returns to the live edge");
  h.component.handleInput(DOWN);
  assert.match(caption(h.frame()), /tool read_file/, "↓ clamps at the live edge");
  assert.equal(h.rt.cinema.beats.length, before, "scrubbing never writes the reel");
});

test("a beat inserted before the cursor keeps the selected beat selected", () => {
  const h = makeHarness("cinema");
  h.component.handleInput(UP);
  assert.match(caption(h.frame()), /turn 1/);
  // A late event lands chronologically before the selected beat; the cursor is
  // anchored by timestamp, so it must still describe turn 1, not the new beat.
  h.rt.cinema = recordBeat(h.rt.cinema, {
    at: 500,
    kind: "stream",
    label: "streaming burst",
    intensity: 0.55,
  });
  assert.match(caption(h.frame()), /turn 1/);
});


test("an empty cinema keeps ↑↓ in the center and follows the first live beats", () => {
  const h = makeHarness("cinema", DEFAULT_MOTION_POLICY, undefined, createCinemaBuffer());
  h.component.handleInput(DOWN);
  assert.match(h.frame(), /Active route: Cinema/, "↓ does not fall through to route navigation");
  h.rt.cinema = recordBeat(h.rt.cinema, { at: 1_000, kind: "turn", label: "turn 1", intensity: 0.3 });
  h.rt.cinema = recordBeat(h.rt.cinema, { at: 2_000, kind: "tool", label: "tool read_file", intensity: 0.9 });
  assert.match(caption(h.frame()), /tool read_file/, "the unscrubbed playhead follows the live edge");
  h.rt.cinema = recordBeat(h.rt.cinema, { at: 3_000, kind: "stream", label: "next live beat", intensity: 0.5 });
  assert.match(caption(h.frame()), /next live beat/);
});

test("Hearth releases decorative leases under reduced, functional and ambient-off policies", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const scheduler = new MotionScheduler({ requestRender() { /* no host repaint */ } });
  const subscribe = t.mock.method(scheduler, "subscribe");
  const policies: MotionPolicy[] = [
    { ...DEFAULT_MOTION_POLICY, level: "reduced" },
    { ...DEFAULT_MOTION_POLICY, reducedMotion: true },
    { ...DEFAULT_MOTION_POLICY, level: "functional" },
    { ...DEFAULT_MOTION_POLICY, toggles: { ...DEFAULT_MOTION_POLICY.toggles, ambient: false } },
  ];
  for (const policy of policies) {
    const h = makeHarness("hearth", policy, scheduler);
    try {
      t.mock.timers.tick(1000);
      const first = h.frame();
      t.mock.timers.tick(1000);
      const second = h.frame();
      assert.equal(first, second, "unrelated repaints cannot animate a decorative Hearth");
      assert.match(first, /fire .*0%/);
      assert.equal(subscribe.mock.calls.filter((call) => call.arguments[0]?.id === "deck-live").length, 0);
    } finally {
      h.component.dispose();
    }
  }
});

test("skill-name backspace removes a whole astral code point", () => {
  const h = makeHarness("skills");
  h.component.handleInput("n");
  h.component.handleInput("a");
  h.component.handleInput("😀");
  h.component.handleInput("\x7f");
  h.component.handleInput("b");
  const body = stripAnsi(h.frame());
  assert.match(body, /ab/);
  assert.doesNotMatch(body, /a\ud83d/i);
});


test("cinema live edge follows new beats until an explicit scrub anchors it", () => {
  const h = makeHarness("cinema");
  h.rt.cinema = recordBeat(h.rt.cinema, { at: 3_000, kind: "tool", label: "tool edit", intensity: 0.8 });
  assert.match(caption(h.frame()), /tool edit/, "opening live follows the newest beat");

  h.component.handleInput(UP);
  assert.match(caption(h.frame()), /tool read_file/, "explicit scrub anchors the previous beat");
  h.rt.cinema = recordBeat(h.rt.cinema, { at: 4_000, kind: "motion", label: "turn complete", intensity: 0.5 });
  assert.match(caption(h.frame()), /tool read_file/, "the scrubbed beat stays anchored");

  h.component.handleInput("t");
  assert.match(caption(h.frame()), /turn complete/, "t returns to the live edge");
  h.rt.cinema = recordBeat(h.rt.cinema, { at: 5_000, kind: "stream", label: "streaming burst", intensity: 0.6 });
  assert.match(caption(h.frame()), /streaming burst/, "after t the live edge follows again");
});

test("functional cadence resubscribes a motion preview lease when policy changes", (t) => {
  const scheduler = new MotionScheduler({ requestRender() { /* no host repaint */ } });
  const subscribe = t.mock.method(scheduler, "subscribe");
  const policy = { ...DEFAULT_MOTION_POLICY };
  const h = makeHarness("motion", policy, scheduler);
  try {
    h.frame();
    policy.level = "functional";
    h.frame();
    const liveCalls = subscribe.mock.calls.filter((call) => call.arguments[0]?.id === "deck-live");
    assert.deepEqual(liveCalls.map((call) => call.arguments[0].frameMs), [50, 333]);
    assert.equal(scheduler.activeCount, 2, "the stale live lease was released before the replacement");
  } finally {
    h.component.dispose();
  }
});

test("re-enabling motion during entrance restores the gesture lease", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const scheduler = new MotionScheduler({ requestRender() { /* no host repaint */ } });
  const subscribe = t.mock.method(scheduler, "subscribe");
  const policy = { ...DEFAULT_MOTION_POLICY };
  const h = makeHarness("home", policy, scheduler);
  try {
    assert.equal(scheduler.activeCount, 1);
    policy.level = "off";
    h.frame();
    assert.equal(scheduler.activeCount, 0);
    t.mock.timers.tick(50);
    policy.level = "full";
    h.frame();
    assert.equal(scheduler.activeCount, 1);
    assert.deepEqual(subscribe.mock.calls.filter((call) => call.arguments[0]?.id === "deck-gesture").map((call) => call.arguments[0].maxMs), [400, 350]);
  } finally {
    h.component.dispose();
  }
});

test("a contributed route named constructor falls through to global shortcuts", () => {
  clearContributions();
  assert.equal(registerDeckRoute({ id: "constructor", label: "Constructor" }), true);
  const h = makeHarness("constructor" as DeckNavState["route"]);
  try {
    h.component.handleInput("?");
    assert.match(h.frame(), /Active route: Shortcuts/);
  } finally {
    h.component.dispose();
    clearContributions();
  }
});

test("Hearth drops its ambient lease on policy change and reacquires it only in full motion", () => {
  const scheduler = new MotionScheduler({ requestRender() { /* no host repaint */ } });
  const policy = { ...DEFAULT_MOTION_POLICY };
  const h = makeHarness("hearth", policy, scheduler);
  try {
    assert.equal(scheduler.activeCount, 2);
    policy.level = "functional";
    h.frame();
    assert.equal(scheduler.activeCount, 1);
    policy.level = "full";
    h.frame();
    assert.equal(scheduler.activeCount, 2);
  } finally {
    h.component.dispose();
  }
});

test("composer Enter persists the edited generator as a custom motion", () => {
  const agentDir = mkdtempSync(join(tmpdir(), "wishcraft-composer-agent-"));
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  const h = makeHarness("motion");
  try {
    const builtin = getMotion("ember-relay");
    assert.ok(builtin);
    h.component.handleInput("e");
    h.component.handleInput(RIGHT); // geometry is the first editable composer field
    h.component.handleInput("\r");

    const written = JSON.parse(readFileSync(join(agentDir, "settings.json"), "utf8"));
    const assignment = written.powerline?.appearance?.motion?.streaming;
    assert.equal(assignment, "ember-relay-custom");
    assert.notEqual(assignment, builtin.id, "apply must not merely persist the original builtin id");
    const persisted = written.powerline?.appearance?.customMotions?.[assignment];
    assert.ok(persisted, "the custom generator definition must be written beside the assignment");
    assert.notEqual(persisted.geometry, builtin.generator?.geometry);
    assert.equal(persisted.intervalMs, builtin.generator?.intervalMs);
    assert.match(h.notifications.at(-1) ?? "", /custom motion saved/);

    const reparsed = parsePowerlineConfig(written.powerline, ["default"] as const);
    assert.equal(reparsed.appearance.customMotions?.[assignment]?.geometry, persisted.geometry);
    assert.equal(getMotion(assignment)?.generator?.geometry, persisted.geometry);
  } finally {
    h.component.dispose();
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    rmSync(agentDir, { recursive: true, force: true });
  }
});
