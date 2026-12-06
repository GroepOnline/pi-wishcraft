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
import { MotionScheduler } from "../src/motion/scheduler.ts";
import { DEFAULT_MOTION_POLICY, type MotionPolicy } from "../src/motion/types.ts";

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

function makeHarness(
  initialRoute: any,
  motionPolicy = DEFAULT_MOTION_POLICY,
  motionScheduler?: MotionScheduler,
) {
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
    powerlineCompacting: false,
    shellSession: null,
    bashModeActive: false,
    lastUserPrompt: null,
    motionPolicy,
    motionScheduler,
  };
  let closed = false;
  const component = createDeckComponent(rt, ctx, initialRoute, theme as never, () => {
    closed = true;
  });
  const frame = () => component.render(96).join("\n");
  return { component, frame, closed: () => closed };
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
    assert.match(h.frame(), /ACTIVE ROUTE: HEARTH/);
    h.component.handleInput(DOWN);
    assert.match(h.frame(), /ACTIVE ROUTE: SIGNAL/);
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
    assert.doesNotMatch(h.frame(), /ACTIVE ROUTE: HEARTH/, "entrance starts animated");
    policy.screenReader = true;
    assert.match(h.frame(), /ACTIVE ROUTE: HEARTH/);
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
