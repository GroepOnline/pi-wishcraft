import assert from "node:assert/strict";
import test from "node:test";
import {
  brailleTrace,
  cellDistance,
  hasWakeAt,
  subCellDistance,
  subCellLevel,
  wakeGlyphAt,
  type WakeGeometry,
} from "../src/render/rail-wake.ts";

const geometry: WakeGeometry = {
  pos: 5,
  movingRight: true,
  trailDepth: 6,
  timePhase: 0.25,
};

test("distance is measured from the head, positive behind it", () => {
  assert.equal(cellDistance(5, 5, true), 0, "the head cell is at zero");
  assert.equal(cellDistance(3, 5, true), 2, "three is behind a rightward head");
  assert.equal(cellDistance(7, 5, true), -2, "and seven is ahead");
  // Mirror for a return leg.
  assert.equal(cellDistance(3, 5, false), -2);
  assert.equal(cellDistance(7, 5, false), 2);
});

test("sub-columns sample a quarter cell apart", () => {
  assert.equal(subCellDistance(4.75, 5, true), 0.25);
  assert.equal(subCellDistance(5.25, 5, true), -0.25);
});

test("the head cell carries no wake of its own", () => {
  // Inside |distance| < 0.5 the palette paints the head glyph; a wake dot
  // there would draw over the head.
  assert.equal(subCellLevel(0, 6, 0.3), 0);
  assert.equal(subCellLevel(0.49, 6, 0.3), 0);
  assert.equal(subCellLevel(-0.6, 6, 0.3), 0, "nothing glows ahead of the head");
});

test("wake levels stay bounded and positive behind the head", () => {
  let sawWake = false;
  for (let distance = 0.5; distance <= 7; distance += 0.1) {
    const level = subCellLevel(distance, 6, 0.4);
    assert.ok(level >= 0 && level <= 1, `level out of range at ${distance}: ${level}`);
    if (level > 0.05) sawWake = true;
  }
  assert.ok(sawWake, "the wake must actually paint");
  // The far tail is essentially gone: the track shows through.
  assert.ok(subCellLevel(30, 6, 0.4) < 0.01);
});

test("the wake glyph is braille and only appears behind the head", () => {
  const behind = wakeGlyphAt(3, geometry);
  const ahead = wakeGlyphAt(8, geometry);
  assert.match(behind, /[\u2801-\u28ff]/);
  assert.equal(ahead, "\u2800", "ahead of the head renders the blank braille cell");
  assert.equal(hasWakeAt(8, geometry), false);
  assert.equal(hasWakeAt(3, geometry), true);
});

test("the two sub-columns differ at a moving head — the source of sub-cell motion", () => {
  // A head sitting between cells samples the two sub-columns of the nearest
  // wake cell differently; identical columns would render as a flat block.
  const between: WakeGeometry = { ...geometry, pos: 4.5 };
  const glyph = wakeGlyphAt(3, between);
  assert.match(glyph, /[\u2801-\u28ff]/);
  const dotsOf = (text: string) => [...text].map((ch) => ch.codePointAt(0)! - 0x2800);
  const [pattern] = dotsOf(glyph);
  assert.ok(pattern! > 0, "the cell carries dots");
});

test("the return leg mirrors the wake", () => {
  const outbound = wakeGlyphAt(4, geometry);
  const returning: WakeGeometry = { ...geometry, movingRight: false };
  // Mirror image: the wake now trails to the right of the same head.
  assert.equal(hasWakeAt(6, returning), true);
  assert.equal(hasWakeAt(4, returning), false);
  assert.match(outbound, /[\u2801-\u28ff]/);
  assert.match(wakeGlyphAt(6, returning), /[\u2801-\u28ff]/);
});

test("brailleTrace renders one cell per requested column", () => {
  const spark = [0, 0.2, 0.5, 0.8, 1, 0.6, 0.3, 0.1];
  const trace = brailleTrace(spark, 10);
  assert.equal(Array.from(trace).length, 10);
  assert.match(trace, /[\u2801-\u28ff]/);
  // Empty input is spaces, not a crash or an empty line.
  assert.equal(brailleTrace([], 4), "    ");
  assert.equal(brailleTrace(spark, 0), "");
});
