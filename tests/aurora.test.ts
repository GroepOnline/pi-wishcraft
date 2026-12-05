import assert from "node:assert/strict";
import test from "node:test";
import { auroraActive, auroraRampPosition } from "../src/render/aurora.ts";

const sample = (overrides: Partial<Parameters<typeof auroraRampPosition>[0]> = {}) =>
  auroraRampPosition({ position: 0.5, now: 1000, drive: 0.2, edge: "top", ...overrides });

test("the field stays inside the ramp", () => {
  for (let i = 0; i < 60; i++) {
    const value = auroraRampPosition({
      position: i / 60,
      now: i * 137,
      drive: i / 60,
      flare: (i % 7) / 7,
      edge: i % 2 === 0 ? "top" : "bottom",
    });
    assert.ok(value >= 0 && value <= 1, `ramp position ${value}`);
  }
});

test("it drifts with time and varies along the edge", () => {
  assert.notEqual(sample({ now: 1000 }), sample({ now: 2600 }), "time moves the crest");
  assert.notEqual(sample({ position: 0.1 }), sample({ position: 0.8 }), "the edge is not uniform");
});

test("opposite edges are not mirror images", () => {
  assert.notEqual(sample({ edge: "top" }), sample({ edge: "bottom" }));
});

test("activity pulls the border toward the hot end", () => {
  const idle = sample({ drive: 0, now: 5000 });
  const firing = sample({ drive: 1, now: 5000 });
  assert.ok(firing < idle, `firing ${firing} should be hotter than idle ${idle}`);
  const flared = sample({ drive: 0, flare: 1, now: 5000 });
  assert.ok(flared < idle, "a flare is hotter still");
});

test("the field is deterministic for one instant", () => {
  assert.equal(sample({ now: 4321 }), sample({ now: 4321 }));
});

test("the field is only worth painting when something is happening", () => {
  assert.equal(auroraActive(0, 0), false);
  assert.equal(auroraActive(0.3, 0), true);
  assert.equal(auroraActive(0, 0.2), true);
});
