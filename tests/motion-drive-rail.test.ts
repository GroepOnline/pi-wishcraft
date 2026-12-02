import test from "node:test";
import assert from "node:assert/strict";
import { createSignalRuntime } from "../src/signal/controller.ts";
import { renderActivity } from "../src/render/motion-rail.ts";
import { targetFps } from "../src/motion/policy.ts";
import { NEUTRAL_DRIVE, type TpsDrive } from "../src/motion/drive.ts";
import type { SignalSpec } from "../src/config/types.ts";
import { getMotion } from "../src/motion/index.ts";

/**
 * The rail is driven by the TPS ring, but the two must not be confused: the
 * displayed number stays on the slow EMA while the *phase* uses the fast one.
 * These tests pin the two guarantees that make that safe — a neutral drive
 * reproduces the authored frame exactly, and the frame budget is untouched.
 */

const spec: SignalSpec = {
  caps: { leftOpen: "◀", leftClose: "▶" },
  separators: { left: "", right: "" },
} as unknown as SignalSpec;

const strip = (value: string) => value.replace(/\x1b\[[0-9;]*m/g, "");

function runtimeWith(drive: TpsDrive | undefined, tick: number, motionId: string) {
  const runtime = createSignalRuntime(0);
  runtime.event = "streaming";
  runtime.active = true;
  runtime.motionId = motionId;
  runtime.tick = tick;
  runtime.activity = "streaming";
  if (drive) runtime.drive = drive;
  return runtime;
}

test("a neutral drive paints the same rail as no drive at all", () => {
  for (const motionId of ["ember-relay", "wisp", "bar"]) {
    const plain = strip(renderActivity(runtimeWith(undefined, 17, motionId), spec, true, 100, 5_000));
    const neutral = strip(
      renderActivity(runtimeWith(NEUTRAL_DRIVE, 17, motionId), spec, true, 100, 5_000),
    );
    assert.equal(neutral, plain, motionId);
  }
});

test("a burst drive advances the phase further for the same tick", () => {
  const motionId = "ember-relay";
  const slow = strip(
    renderActivity(runtimeWith({ speed: 1, impulse: 0, bursting: false }, 12, motionId), spec, true, 100, 5_000),
  );
  const fast = strip(
    renderActivity(runtimeWith({ speed: 2, impulse: 0, bursting: false }, 12, motionId), spec, true, 100, 5_000),
  );
  assert.notEqual(fast, slow, "the same tick at double speed must land on a different frame");
});

test("the drive never changes how many frames the scheduler draws", () => {
  // targetFps owns the cadence; the drive only moves the phase inside a frame.
  const policy = { level: "full", screenReader: false, noColor: false, lowColor: false } as never;
  assert.equal(targetFps(policy, ["signal", "ambient"], ["signal", "ambient"]), 12);
  assert.equal(targetFps(policy, ["ambient"], ["ambient"]), 6);
  assert.equal(targetFps({ ...policy, level: "reduced" } as never, ["signal"], ["signal"]), 3);
  assert.equal(targetFps({ ...policy, level: "off" } as never, ["signal"], ["signal"]), 0);
});

test("every motion in the catalog still renders with a drive attached", () => {
  // A drive must not be a per-motion special case.
  const ids = ["ember-relay", "wisp", "bar"];
  for (const id of ids) {
    assert.ok(getMotion(id), `${id} must exist`);
    const rail = strip(
      renderActivity(runtimeWith({ speed: 2, impulse: 0.5, bursting: true }, 9, id), spec, true, 80, 1_000),
    );
    assert.ok(rail.length > 0, id);
    assert.ok(!rail.includes("undefined"), rail);
  }
});

test("an impulse decays: the rail returns to the authored phase", () => {
  const motionId = "ember-relay";
  const driven = runtimeWith({ speed: 1, impulse: 1, bursting: true }, 20, motionId);
  driven.driveImpulseAt = 1_000;
  const during = strip(renderActivity(driven, spec, true, 100, 1_050));
  const after = strip(renderActivity(driven, spec, true, 100, 1_000 + 10_000));
  const neutral = strip(renderActivity(runtimeWith(undefined, 20, motionId), spec, true, 100, 1_000 + 10_000));
  assert.notEqual(during, neutral, "the impulse must be visible while it lasts");
  assert.equal(after, neutral, "and gone once its window passed");
});
