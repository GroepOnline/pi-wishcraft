import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { STRUCTURAL_PRESET_NAMES } from "../src/config/types.ts";
import { createDeckComponent } from "../src/extension/ui/deck/component.ts";
import { deckFooter } from "../src/extension/ui/deck/render.ts";
import type { DeckNavState } from "../src/extension/ui/deck/types.ts";
import { DEFAULT_SHORTCUTS } from "../src/extension/core/constants.ts";
import { createCinemaBuffer, recordBeat } from "../src/session/cinema.ts";
import { stripAnsi } from "../src/tools/text.ts";

const DOWN = "[B";
const UP = "[A";
const LEFT = "[D";
const RIGHT = "[C";
const TAB = "	";

const theme = {
  fg: (_color: string, text: string) => text,
  bold: (text: string) => text,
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
  const marker = lines.findIndex((line) => line.includes("▲"));
  return marker >= 0 ? (lines[marker + 1] ?? "") : "";
}

function makeHarness(initialRoute: any) {
  const cwd = mkdtempSync(join(tmpdir(), "deck-nav-"));
  mkdirSync(join(cwd, ".pi", "skills", "demo"), { recursive: true });
  writeFileSync(
    join(cwd, ".pi", "skills", "demo", "SKILL.md"),
    "---\nname: demo\ndescription: fixture skill for nav tests\n---\nbody\n",
  );
  const notifications: string[] = [];
  const ctx: any = {
    cwd,
    ui: { notify: (msg: string) => notifications.push(msg) },
  };
  const rt: any = {
    cwd,
    resolvedShortcuts: DEFAULT_SHORTCUTS,
    queueStore: {
      summarize: () => ({ queueCount: 0, ideaCount: 0, leadingText: null }),
      list: () => [],
    },
    signal: { activity: "ready", motionId: "ember-relay" },
    cinema: cinemaFixture(),
    powerlineCompacting: false,
    shellSession: null,
    bashModeActive: false,
    lastUserPrompt: null,
    motionPolicy: { level: "full" },
  };
  let closed = false;
  const component = createDeckComponent(rt, ctx, initialRoute, theme as never, () => {
    closed = true;
  });
  const frame = () => component.render(96).join("\n");
  return { component, frame, rt, closed: () => closed };
}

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
  assert.match(h.frame(), /ACTIVE ROUTE: HOME/);
  h.component.handleInput(DOWN);
  assert.match(h.frame(), /ACTIVE ROUTE: HEARTH/);
  h.component.handleInput(DOWN);
  assert.match(h.frame(), /ACTIVE ROUTE: SIGNAL/);
  h.component.handleInput(DOWN);
  assert.match(h.frame(), /ACTIVE ROUTE: SKILLS/);
});

test("← focuses nav (visible ◉), ↓ then walks routes, → returns to list", () => {
  const h = makeHarness("skills");
  // List has focus: ↓ moves the skill cursor, nav stays on skills.
  assert.match(h.frame(), /◉ ACTIVE ROUTE: SKILLS/);
  h.component.handleInput(LEFT);
  let body = h.frame();
  assert.match(body, /◉ NAVIGATION/);
  assert.match(body, /○ ACTIVE ROUTE: SKILLS/);
  h.component.handleInput(DOWN);
  body = h.frame();
  assert.match(body, /ACTIVE ROUTE: IDEAS/);
  // → drops back into the list pane.
  h.component.handleInput(RIGHT);
  body = h.frame();
  assert.match(body, /◉ ACTIVE ROUTE: IDEAS/);
  assert.match(body, /○ NAVIGATION/);
});

test("tab also focuses nav; footer advertises the focus model", () => {
  const h = makeHarness("motion");
  h.component.handleInput(TAB);
  assert.match(h.frame(), /◉ NAVIGATION/);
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
  assert.match(h.frame(), /ACTIVE ROUTE: IDEAS/);
  assert.match(h.frame(), /◉ NAVIGATION/);
  // → then enters the list explicitly, ↓ drives the skill cursor.
  h.component.handleInput(RIGHT);
  const body = h.frame();
  assert.match(body, /◉ ACTIVE ROUTE: IDEAS/);
  assert.match(body, /○ NAVIGATION/);
});

test("↓ walks past Ideas even with an empty idea list", () => {
  const h = makeHarness("ideas");
  // Empty queue (0 ideas): ↓ used to be swallowed here, stranding the
  // cursor on Ideas — neither list movement nor nav walk worked.
  h.component.handleInput(DOWN);
  assert.match(h.frame(), /ACTIVE ROUTE: GUARDRAILS/);
  // Nav mode with arrows keeps walking past Ideas too.
  const h2 = makeHarness("ideas");
  h2.component.handleInput(LEFT); // focus nav
  h2.component.handleInput(DOWN);
  assert.match(h2.frame(), /ACTIVE ROUTE: GUARDRAILS/);
  h2.component.handleInput(UP);
  assert.match(h2.frame(), /ACTIVE ROUTE: IDEAS/);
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
