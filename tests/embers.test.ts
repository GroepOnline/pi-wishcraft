import assert from "node:assert/strict";
import test from "node:test";
import {
  createEmberField,
  emberLevel,
  overlayCells,
  renderEmberCells,
  stepEmbers,
} from "../src/render/embers.ts";

const region = { dotWidth: 48, dotHeight: 32 };

test("the field is deterministic: same seed, same sparks", () => {
  const run = () => {
    let field = createEmberField(5);
    for (let i = 0; i < 20; i++) {
      field = stepEmbers(field, { ...region, dtMs: 40, rate: 12, drive: 0.5 });
    }
    return field;
  };
  assert.deepEqual(run(), run(), "every ember value, carry and seed matches");
});

test("embers rise, and they die", () => {
  let field = createEmberField(3);
  for (let i = 0; i < 10; i++) {
    field = stepEmbers(field, { ...region, dtMs: 40, rate: 10, drive: 0.4 });
  }
  assert.ok(field.embers.length > 0, "spawn produced particles");
  const first = field.embers[0]!;
  field = stepEmbers(field, { ...region, dtMs: 40, rate: 0, drive: 0.4 });
  const same = field.embers.find((ember) => ember.seed === first.seed);
  assert.ok(same, "the tracked spark is still alive");
  assert.ok(same.y < first.y, "the spark climbs");
  // With no spawning, a long step leaves the field empty.
  let quiet = field;
  for (let i = 0; i < 8; i++) {
    quiet = stepEmbers(quiet, { ...region, dtMs: 1000, rate: 0, drive: 0 });
  }
  assert.equal(quiet.embers.length, 0, "a still fire goes out");
});

test("spawn rate accumulates fractionally instead of being lost", () => {
  let field = createEmberField(1);
  // 0.4 sparks per second over many small steps still emits.
  for (let i = 0; i < 40; i++) {
    field = stepEmbers(field, { ...region, dtMs: 100, rate: 0.4, drive: 0 });
  }
  assert.ok(field.embers.length >= 1, "a slow rate still throws sparks");
  assert.ok(field.carry < 1);
});

test("the field is bounded, whatever the rate", () => {
  let field = createEmberField(9);
  for (let i = 0; i < 30; i++) {
    field = stepEmbers(field, { ...region, dtMs: 200, rate: 500, drive: 1 });
  }
  assert.ok(field.embers.length <= 160, `bounded (${field.embers.length})`);
});

test("brightness is a rise and a fall, never negative", () => {
  const ember = { x: 0, y: 0, vx: 0, vy: -1, age: 0.05, life: 1, seed: 1 };
  const young = emberLevel(ember);
  const mid = emberLevel({ ...ember, age: 0.5 });
  const old = emberLevel({ ...ember, age: 0.95 });
  assert.ok(young > 0);
  assert.ok(mid > young, "an ember brightens as it catches");
  assert.ok(mid > old, "an ember cools as it ages");
  assert.equal(emberLevel({ ...ember, age: 2 }), 0);
  assert.equal(emberLevel({ ...ember, age: 0 }), 0, "a spark is invisible at birth");
});

test("rendered cells keep the grid and carry heat", () => {
  let field = createEmberField(2);
  for (let i = 0; i < 12; i++) {
    field = stepEmbers(field, { ...region, dtMs: 60, rate: 20, drive: 0.8 });
  }
  const cells = renderEmberCells(field, 16, 8);
  assert.equal(cells.length, 8);
  for (const row of cells) {
    assert.equal(row.length, 16);
    for (const cell of row) assert.ok(cell.heat >= 0 && cell.heat <= 1);
  }
  assert.ok(cells.flat().some((cell) => cell.heat > 0), "sparks are visible");
});

test("overlay merges dot patterns instead of dropping the frame", () => {
  const frame = [[{ glyph: "\u2801", heat: 0.3 }]];
  const spark = [[{ glyph: "\u2840", heat: 0.9 }]];
  const merged = overlayCells(frame, spark);
  assert.equal(merged[0]![0]!.glyph, "\u2841", "both dots survive");
  assert.equal(merged[0]![0]!.heat, 0.9, "the hotter cell wins the colour");
  const onEmpty = overlayCells([[{ glyph: "\u2800", heat: 0 }]], spark);
  assert.deepEqual(onEmpty[0]![0], { glyph: "\u2840", heat: 0.9 });
});

test("a non-finite timestep leaves the field unchanged instead of hanging", () => {
  const field = createEmberField(3);
  assert.equal(stepEmbers(field, { dtMs: Number.POSITIVE_INFINITY, dotWidth: 8, dotHeight: 12, drive: 1 }), field);
  assert.equal(stepEmbers(field, { dtMs: Number.NaN, dotWidth: 8, dotHeight: 12, drive: 1 }), field);
});

test("very long finite gaps only simulate the live ember window", () => {
  const field = createEmberField(3);
  const options = { ...region, rate: 10, drive: 0.4 };
  const after = stepEmbers(field, { ...options, dtMs: Number.MAX_VALUE });
  assert.deepEqual(after, stepEmbers(field, { ...options, dtMs: 2700 }));
});
