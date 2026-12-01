import test from "node:test";
import assert from "node:assert/strict";
import { matchesConfiguredShortcut as srcMatcher } from "../src/shortcuts/matching.ts";
import { matchesConfiguredShortcut as bashModeMatcher } from "../bash-mode/matching.ts";

/**
 * The standalone packages may not import `src/` (AGENTS.md, enforced by
 * `bun run boundaries`), so the two helpers bash-mode needs — key matching and
 * agent paths — exist twice on purpose.
 *
 * A copy is only safe while the copies agree. This test pins that agreement on a
 * matrix of real escape payloads: changing one implementation without the other
 * fails here instead of breaking a keybinding in someone's terminal.
 */

const KEY_PAYLOADS = [
  "",
  "\x1b[A",
  "\x1b[B",
  "\x1b[H",
  "\x1b[F",
  "\x1b[1;9A",
  "\x1b[1;9B",
  "\x1b[1;9H",
  "\x1b[1;9F",
  "\x1b[1;10A",
  "\x1b[1;10B",
  "\x1b[5;9~",
  "\x1b[6;9~",
  "\x1b[57419;9u",
  "\x1b[57420;9u",
  "\x1b[27;9;65~",
  "\x1b[27;10;65~",
  "\x1b[1;9:2A",
  "\x1b[1;9:3A",
  "\x1b[57419;9:1u",
  "\x1b",
  "\x1bs",
  "\x13",
  "a",
  "ß",
];

const SHORTCUTS: Array<string | null | undefined> = [
  null,
  undefined,
  "",
  "super+up",
  "super+down",
  "super+home",
  "super+end",
  "super+pageup",
  "super+pagedown",
  "super+shift+up",
  "super+shift+down",
  "SUPER+UP",
  "alt+s",
  "ctrl+s",
  "enter",
  "escape",
];

test("bash-mode's copy of matchesConfiguredShortcut agrees with the src implementation", () => {
  const mismatches: string[] = [];
  for (const data of KEY_PAYLOADS) {
    for (const shortcut of SHORTCUTS) {
      const a = srcMatcher(data, shortcut);
      const b = bashModeMatcher(data, shortcut);
      if (a !== b) {
        mismatches.push(
          `data=${JSON.stringify(data)} shortcut=${JSON.stringify(shortcut)}: src=${a} bash-mode=${b}`,
        );
      }
    }
  }
  assert.deepEqual(mismatches, [], mismatches.join("\n"));
});

test("the super+ patterns still match the payloads they exist for", () => {
  // A green parity test is worthless if both copies are wrong together, so pin
  // the behaviour the escape patterns encode for a couple of real terminals.
  assert.equal(bashModeMatcher("\x1b[1;9A", "super+up"), true);
  assert.equal(bashModeMatcher("\x1b[57419;9u", "super+up"), true);
  assert.equal(bashModeMatcher("\x1b[1;9B", "super+down"), true);
  assert.equal(bashModeMatcher("\x1b[1;9A", "super+down"), false);
  assert.equal(bashModeMatcher("\x1b[1;9:3A", "super+up"), false, "a release event must not fire");
});
