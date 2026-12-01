import test from "node:test";
import assert from "node:assert/strict";
import { DisposableRegistry, SessionScope } from "../src/core/disposable.ts";

test("disposeAll runs disposers newest-first (LIFO)", () => {
  const order: string[] = [];
  const registry = new DisposableRegistry();
  registry.add("timer", () => order.push("timer"));
  registry.add("subscription", () => order.push("subscription"));
  registry.add("hook", () => order.push("hook"));

  const report = registry.disposeAll();

  assert.deepEqual(order, ["hook", "subscription", "timer"]);
  assert.deepEqual(report.ran, ["hook", "subscription", "timer"]);
  assert.deepEqual(report.failures, []);
  assert.deepEqual(report.remaining, []);
  assert.equal(registry.size, 0);
});

test("a throwing disposer does not strand the rest", () => {
  const disposed: string[] = [];
  const registry = new DisposableRegistry();
  registry.add("timer", () => disposed.push("timer"));
  registry.add("broken", () => {
    throw new Error("teardown exploded");
  });
  registry.add("subscription", () => disposed.push("subscription"));

  const report = registry.disposeAll();

  assert.deepEqual(disposed, ["subscription", "timer"]);
  assert.equal(report.failures.length, 1);
  const failure = report.failures[0];
  assert.ok(failure, "the throwing disposer must be reported");
  assert.equal(failure.label, "broken");
  assert.ok(failure.error instanceof Error);
  assert.match(failure.error.message, /teardown exploded/);
  assert.equal(registry.size, 0, "the failed entry must still leave the registry");
});

test("a handle disposes once and removes itself from the sweep", () => {
  let calls = 0;
  const registry = new DisposableRegistry();
  const handle = registry.add("once", () => {
    calls += 1;
  });

  handle.dispose();
  handle.dispose();
  assert.equal(calls, 1);
  assert.equal(handle.disposed, true);
  assert.equal(registry.size, 0);

  const report = registry.disposeAll();
  assert.deepEqual(report.ran, []);
  assert.equal(calls, 1);
});

test("labels expose what is still live, in registration order", () => {
  const registry = new DisposableRegistry();
  registry.add("status-render-scheduler", () => {});
  const motion = registry.add("motion-scheduler", () => {});
  registry.add("queue-delivery-timer", () => {});

  assert.deepEqual(registry.labels(), [
    "status-render-scheduler",
    "motion-scheduler",
    "queue-delivery-timer",
  ]);

  motion.dispose();
  assert.deepEqual(registry.labels(), ["status-render-scheduler", "queue-delivery-timer"]);
});

test("registering after a sweep is tracked, not thrown away", () => {
  const registry = new DisposableRegistry();
  registry.add("first", () => {});
  registry.disposeAll();

  let lateDisposed = false;
  registry.add("late", () => {
    lateDisposed = true;
  });
  assert.equal(registry.size, 1);

  registry.disposeAll();
  assert.equal(lateDisposed, true);
});

test("SessionScope closes once, disposes once, and reports stale generations", () => {
  const scope = new SessionScope(7);
  const disposed: string[] = [];
  scope.track("timer", () => disposed.push("timer"));
  scope.track("subscription", () => disposed.push("subscription"));

  assert.equal(scope.isCurrent(7), true);
  assert.equal(scope.isCurrent(8), false);
  assert.equal(scope.size, 2);

  const first = scope.disposeAll();
  assert.deepEqual(first.ran, ["subscription", "timer"]);
  assert.equal(scope.isClosed, true);
  assert.equal(scope.isCurrent(7), false, "a closed scope is never current");

  const second = scope.disposeAll();
  assert.deepEqual(second.ran, [], "closing twice must not dispose twice");
  assert.deepEqual(disposed, ["subscription", "timer"]);
});

test("SessionScope keeps two sessions' resources apart", () => {
  const first = new SessionScope(1);
  const second = new SessionScope(2);
  const disposed: string[] = [];

  first.track("first-timer", () => disposed.push("first-timer"));
  second.track("second-timer", () => disposed.push("second-timer"));

  first.disposeAll();
  assert.deepEqual(disposed, ["first-timer"], "the old session must not touch the new one's resources");
  assert.equal(second.size, 1);

  second.disposeAll();
  assert.deepEqual(disposed, ["first-timer", "second-timer"]);
});
