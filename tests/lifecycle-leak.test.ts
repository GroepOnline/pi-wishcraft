import test from "node:test";
import assert from "node:assert/strict";
import { registerSessionLifecycle } from "../src/extension/session/session-lifecycle.ts";
import { createRuntimeState } from "../src/extension/core/state.ts";

/**
 * A session that ends must leave nothing running behind it.
 *
 * The teardown used to be a hand-maintained list of statements, so a timer added
 * to `session_start` could simply never get a teardown line and nothing failed —
 * the resource outlived the session quietly. The runtime now owns a
 * `SessionScope`: start registers what it creates, shutdown disposes the scope.
 *
 * These tests drive the real handlers through the real registration, so the
 * assertion is about behaviour (nothing live after shutdown) rather than about a
 * list of calls being present in the source.
 */

function fakePi() {
  const handlers = new Map<string, Array<(event: any, ctx: any) => unknown>>();
  return {
    handlers,
    on(event: string, handler: (event: any, ctx: any) => unknown) {
      handlers.set(event, [...(handlers.get(event) ?? []), handler]);
    },
  };
}

function uiCtx() {
  return {
    cwd: process.cwd(),
    hasUI: true,
    mode: "tui",
    thinkingLevel: "off",
    sessionManager: { getBranch: () => [] },
    ui: {
      setStatus: () => {},
      notify: () => {},
      setEditorText: () => {},
      getEditorText: () => "",
      setWorkingMessage: () => {},
    },
  };
}

test("session_start registers the session-owned resources on a fresh scope", async () => {
  const pi = fakePi();
  const rt = createRuntimeState({});
  rt.enabled = false; // no UI wiring; the scope is the subject here
  registerSessionLifecycle(pi as never, rt);

  const start = pi.handlers.get("session_start")?.[0];
  assert.ok(start, "session_start must be registered");
  await start({ reason: "new" }, uiCtx());

  const labels = rt.sessionScope.labels();
  for (const label of [
    "status-render-scheduler",
    "motion-scheduler",
    "welcome-dismiss-scheduler",
    "shell-session",
    "footer-status-repaint-hook",
    "stash-shortcut-subscription",
    "queue-delivery-timer",
  ]) {
    assert.ok(labels.includes(label), `session_start must own ${label}; got ${labels.join(", ")}`);
  }
  assert.equal(rt.sessionScope.isClosed, false);
});

test("session_shutdown leaves zero live resources", async () => {
  const pi = fakePi();
  const rt = createRuntimeState({});
  rt.enabled = false;
  registerSessionLifecycle(pi as never, rt);

  const start = pi.handlers.get("session_start")?.[0];
  const shutdown = pi.handlers.get("session_shutdown")?.[0];
  assert.ok(start);
  assert.ok(shutdown);

  await start({ reason: "new" }, uiCtx());
  assert.ok(rt.sessionScope.size > 0, "precondition: the session registered resources");

  await shutdown({}, uiCtx());

  assert.deepEqual(rt.sessionScope.labels(), [], "nothing may stay registered after shutdown");
  assert.equal(rt.sessionScope.size, 0);
  assert.equal(rt.sessionScope.isClosed, true);
});

test("session_switch disposes the old session's resources before the new one registers", async () => {
  const pi = fakePi();
  const rt = createRuntimeState({});
  rt.enabled = false;
  registerSessionLifecycle(pi as never, rt);

  const start = pi.handlers.get("session_start")?.[0];
  assert.ok(start);

  await start({ reason: "new" }, uiCtx());
  const first = rt.sessionScope;
  const firstGeneration = first.generation;

  // A switch is another session_start without a shutdown in between.
  await start({ reason: "resume" }, uiCtx());
  const second = rt.sessionScope;

  assert.notEqual(second, first, "a new session must get its own scope");
  assert.equal(first.isClosed, true, "the previous scope must be closed");
  assert.equal(first.size, 0, "the previous scope must be empty");
  assert.ok(second.generation >= firstGeneration);
  assert.ok(second.size > 0, "the new session registers its own resources");
  assert.equal(first.isCurrent(second.generation), false);
});

test("a throwing disposer does not stop the rest of the teardown", async () => {
  const pi = fakePi();
  const rt = createRuntimeState({});
  rt.enabled = false;
  registerSessionLifecycle(pi as never, rt);

  const start = pi.handlers.get("session_start")?.[0];
  const shutdown = pi.handlers.get("session_shutdown")?.[0];
  assert.ok(start);
  assert.ok(shutdown);

  await start({ reason: "new" }, uiCtx());
  let reached = false;
  rt.sessionScope.track("explodes", () => {
    throw new Error("teardown exploded");
  });
  rt.sessionScope.track("still-runs", () => {
    reached = true;
  });

  await shutdown({}, uiCtx());

  assert.equal(reached, true, "a later-registered disposer must still run");
  assert.equal(rt.sessionScope.size, 0, "the throwing entry must not survive the sweep");
});
