import { test } from "node:test";
import assert from "node:assert/strict";
import { CacheMissGuard } from "../src/usage/cache-miss-guard.ts";

const u = (input: number, cacheRead: number, timestamp: number, provider = "openscale", model = "deepseek/deepseek-v4.1-flash") =>
  ({ input, cacheRead, cacheWrite: 0, timestamp, provider, model });

test("observed OpenScale sequence trips after two partial misses", () => {
  const guard = new CacheMissGuard();
  assert.equal(guard.observe(u(620, 147456, 1000)), undefined);
  assert.equal(guard.observe(u(45119, 103744, 7000)), undefined);
  const trip = guard.observe(u(44956, 104128, 12000));
  assert.equal(trip?.consecutive, 2);
  assert.ok((trip?.missedTokens ?? 0) > 80000);
});

test("normal cache hits break the streak", () => {
  const guard = new CacheMissGuard();
  guard.observe(u(500, 140000, 1000));
  guard.observe(u(45000, 96000, 2000));
  assert.equal(guard.observe(u(500, 141000, 3000)), undefined);
  assert.equal(guard.observe(u(45000, 97000, 4000)), undefined);
});

test("ignore initial request, other providers, model switches and idle expiry", () => {
  const guard = new CacheMissGuard();
  assert.equal(guard.observe(u(45000, 95000, 1000)), undefined);
  assert.equal(guard.observe(u(45000, 95000, 2000, "another-provider")), undefined);
  assert.equal(guard.observe(u(45000, 95000, 3000)), undefined);
  assert.equal(guard.observe(u(45000, 95000, 4000, "openscale", "other-model")), undefined);
  assert.equal(guard.observe(u(45000, 95000, 400000, "openscale", "other-model")), undefined);
  guard.reset();
  assert.equal(guard.observe(u(45000, 95000, 401000)), undefined);
});

test("never trip on providers reporting no cache reads from the beginning", () => {
  const guard = new CacheMissGuard();
  for (let i=0; i<10; i++) assert.equal(guard.observe(u(150000,0,i*1000)), undefined);
});

test("two full misses after real cache activity also trip", () => {
  const guard = new CacheMissGuard();
  guard.observe(u(500, 140000, 1000));
  assert.equal(guard.observe(u(141000, 0, 2000)), undefined);
  assert.equal(guard.observe(u(142000, 0, 3000))?.consecutive, 2);
});

test("turn boundary aborts exactly once after completed tools", async () => {
  const { registerCacheMissGuard } = await import("../src/extension/session/cache-miss-guard.ts");
  const handlers = new Map<string, (...args: any[]) => unknown>();
  const pi = { on: (name: string, handler: (...args: any[]) => unknown) => handlers.set(name, handler) };
  let aborts = 0;
  let notices = 0;
  const ctx = { hasUI: true, ui: { notify: () => { notices++; } }, abort: () => { aborts++; } };
  registerCacheMissGuard(pi as any);
  if (!handlers.has("turn_end")) throw new Error("guard did not register");
  const turn = (input: number, cacheRead: number, timestamp: number) => handlers.get("turn_end")!({
    message: { role: "assistant", provider: "openscale", model: "deepseek", timestamp, stopReason: "toolUse",
      usage: { input, output: 100, cacheRead, cacheWrite: 0, cost: { total: 0 } } },
    toolResults: [{}],
  }, ctx);
  turn(620, 147456, 1000);
  turn(45119, 103744, 7000);
  assert.equal(aborts, 0);
  turn(44956, 104128, 12000);
  assert.equal(aborts, 1);
  assert.equal(notices, 1);
});
