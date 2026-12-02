import test from "node:test";
import assert from "node:assert/strict";
import { _resetScriptAvailableForTests, defaultScriptAvailable } from "../bash-mode/pty-session.ts";
import { PtyManagedShellSession } from "../bash-mode/ptyshell-managed.ts";
import { BashTranscriptStore } from "../bash-mode/transcript.ts";
import { DEFAULT_BASH_MODE_SETTINGS } from "../src/extension/core/constants.ts";

/**
 * `pipe-degraded` is a capability state, not an implementation detail: without
 * `script(1)` there is no interactive stdin, so forward mode is off and SGR
 * colour is stripped. `/signal doctor` has to say so, and a CI lane that promised
 * to exercise the PTY path must fail rather than silently test the fallback.
 */

function session(scriptAvailable: boolean): PtyManagedShellSession {
  return new PtyManagedShellSession(
    "/bin/sh",
    process.cwd(),
    new BashTranscriptStore(DEFAULT_BASH_MODE_SETTINGS),
    () => {},
    () => {},
    null,
    () => scriptAvailable,
  );
}

test("a session with script(1) reports the pty transport", () => {
  const managed = session(true);
  assert.equal(managed.transport(), "pty");
  assert.equal(managed.supportsForwardMode(), true);
  managed.dispose();
});

test("a session without script(1) reports pipe-degraded and refuses forward mode", () => {
  const managed = session(false);
  assert.equal(managed.transport(), "pipe-degraded");
  assert.equal(managed.supportsForwardMode(), false);
  managed.dispose();
});

test("CI_REQUIRE_PTY makes a missing script(1) fatal instead of a silent degrade", () => {
  const previous = process.env.CI_REQUIRE_PTY;
  const path = process.env.PATH;
  try {
    // A PATH with no `script` anywhere: the probe must fail, not find the host's.
    process.env.PATH = "/nonexistent-wishcraft";
    process.env.CI_REQUIRE_PTY = "1";
    _resetScriptAvailableForTests();
    assert.throws(
      () => defaultScriptAvailable(),
      /CI_REQUIRE_PTY=1 but script\(1\) is not available/,
    );

    // Without the flag the same host degrades quietly, which is the default.
    delete process.env.CI_REQUIRE_PTY;
    _resetScriptAvailableForTests();
    assert.equal(defaultScriptAvailable(), false);
  } finally {
    if (previous === undefined) delete process.env.CI_REQUIRE_PTY;
    else process.env.CI_REQUIRE_PTY = previous;
    if (path === undefined) delete process.env.PATH;
    else process.env.PATH = path;
    _resetScriptAvailableForTests();
  }
});
