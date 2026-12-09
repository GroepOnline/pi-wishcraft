import assert from "node:assert/strict";
import test from "node:test";
import {
  LANTERN_SPIN,
  lanternYaw,
  renderLanternAscii,
  renderLanternCells,
  renderLanternLines,
} from "../src/render/lantern3d.ts";

const ink = (lines: string[]) => lines.join("").replace(/[\s\u2800]/g, "").length;

test("the lantern fills exactly the frame it is given", () => {
  for (const [width, height] of [[20, 9], [32, 9], [12, 6]]) {
    const lines = renderLanternLines({ width: width!, height: height!, yaw: 0.4, level: 0.6, now: 1000 });
    assert.equal(lines.length, height, "one line per cell row");
    for (const line of lines) {
      assert.equal([...line].length, width, `row width ${width}`);
      // Every glyph is either blank braille or a braille pattern: nothing
      // outside the matrix can shift the frame's columns.
      for (const glyph of line) {
        const code = glyph.codePointAt(0)!;
        assert.ok(code >= 0x2800 && code <= 0x28ff, `unexpected glyph ${glyph}`);
      }
    }
  }
});

test("the object is drawn, and it turns", () => {
  const base = { width: 28, height: 9, level: 0.7, now: 1200 };
  const front = renderLanternLines({ ...base, yaw: 0 });
  const quarter = renderLanternLines({ ...base, yaw: Math.PI / 4 });
  const half = renderLanternLines({ ...base, yaw: Math.PI / 2 });
  assert.ok(ink(front) > 40, "the wireframe has ink");
  assert.notDeepEqual(front, quarter, "a quarter turn is a different projection");
  assert.notDeepEqual(quarter, half);
  // A full turn comes home.
  const full = renderLanternLines({ ...base, yaw: Math.PI * 2 });
  assert.deepEqual(full, front);
});

test("rendering the same instant twice gives the same pixels", () => {
  const options = { width: 24, height: 8, yaw: 1.23, level: 0.5, flare: 0.2, now: 4242 };
  assert.deepEqual(renderLanternLines(options), renderLanternLines(options));
});

test("a bigger fire is a taller flame", () => {
  const dim = renderLanternLines({ width: 24, height: 10, yaw: 0.2, level: 0.05, now: 900 });
  const roaring = renderLanternLines({ width: 24, height: 10, yaw: 0.2, level: 1, now: 900 });
  assert.ok(ink(roaring) > ink(dim), "the roaring frame carries more fire");
});

test("heat is a 0..1 field per cell and the flame carries the fire level", () => {
  const base = { width: 24, height: 9, yaw: 0, now: 800 };
  const dimCells = renderLanternCells({ ...base, level: 0.05 }).flat();
  const roaringCells = renderLanternCells({ ...base, level: 1 }).flat();
  const heat = (cells: typeof dimCells) => cells.reduce((sum, cell) => sum + cell.heat, 0);
  assert.ok(heat(roaringCells) > heat(dimCells), "the flame, not only the wireframe, heats up");
  assert.ok(roaringCells.some((cell, index) => cell.heat > 0.7 && dimCells[index]!.heat < 0.1), "a previously cold cell in the flame becomes hot, not just the wireframe");
  for (const cell of roaringCells) assert.ok(cell.heat >= 0 && cell.heat <= 1);
});

test("the ASCII fallback keeps the footprint and marks the wick", () => {
  const lines = renderLanternAscii(18, 8, 0.9);
  assert.equal(lines.length, 8);
  for (const line of lines) assert.equal(line.length, 18, "every row keeps the requested width");
  assert.ok(lines.some((line) => line.includes("@")), "a bright fire shows on the wick");
  const plain = renderLanternAscii(18, 8, 0.1);
  assert.ok(plain.some((line) => line.includes("*")));
  assert.ok(!plain.some((line) => line.includes("@")));
});

test("yaw advances with the clock at the documented spin", () => {
  assert.equal(lanternYaw(0), 0);
  assert.ok(Math.abs(lanternYaw(1000) - LANTERN_SPIN) < 1e-9);
  // A full revolution takes 26 seconds: slow enough to read as an object.
  assert.ok(Math.abs(lanternYaw(26_000) - Math.PI * 2) < 1e-6);
});
