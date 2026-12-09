import assert from "node:assert/strict";
import test from "node:test";
import { createBrailleCanvas } from "../src/render/braille-canvas.ts";

/** Count the dots a braille glyph carries. */
function dots(glyph: string): number {
  const pattern = (glyph.codePointAt(0) ?? 0x2800) - 0x2800;
  let count = 0;
  for (let bit = 0; bit < 8; bit++) if (pattern & (1 << bit)) count += 1;
  return count;
}

test("a canvas is a 2x4 dot matrix per cell", () => {
  const canvas = createBrailleCanvas(3, 2);
  assert.equal(canvas.dotWidth, 6);
  assert.equal(canvas.dotHeight, 8);
  assert.equal(canvas.isEmpty(), true);

  // Top-left dot is dot 1 (bit 0); top-right is dot 4 (bit 3).
  canvas.dot(0, 0);
  canvas.dot(1, 0);
  assert.equal(canvas.glyphAt(0, 0).codePointAt(0)! - 0x2800, 0b1001);
  assert.equal(dots(canvas.glyphAt(0, 0)), 2);

  // Bottom row of the first cell is dots 7 and 8 (bits 6 and 7).
  const lower = createBrailleCanvas(1, 1);
  lower.dot(0, 3);
  lower.dot(1, 3);
  assert.equal(lower.glyphAt(0, 0).codePointAt(0)! - 0x2800, 0b11000000);

  assert.equal(canvas.isEmpty(), false);
});

test("writes outside the matrix are ignored, not wrapped", () => {
  const canvas = createBrailleCanvas(2, 1);
  canvas.dot(-1, 0);
  canvas.dot(0, -1);
  canvas.dot(4, 0);
  canvas.dot(0, 4);
  assert.equal(canvas.isEmpty(), true);
  assert.equal(canvas.glyphAt(0, 0), "\u2800");
  assert.equal(canvas.glyphAt(99, 99), " ");
});

test("a segment lights a connected run of dots", () => {
  const canvas = createBrailleCanvas(4, 1);
  canvas.segment({ x0: 0, y0: 0, x1: 7, y1: 0 });
  const row = canvas.lines()[0]!;
  assert.equal(row.length, 4, "one glyph per column");
  // A horizontal run across the top touches both sub-columns of every cell.
  for (const glyph of row) assert.equal(dots(glyph), 2);
});

test("heat records the hottest dot in a cell, and levels below the floor stay dark", () => {
  const canvas = createBrailleCanvas(1, 1);
  canvas.dot(0, 0, 0.05);
  assert.equal(canvas.isEmpty(), true, "a dot under the floor is not lit");
  canvas.dot(0, 1, 0.4);
  canvas.dot(1, 1, 0.9);
  // Float32 storage: compare with a tolerance, not bit-exactly.
  assert.ok(Math.abs(canvas.heatAt(0, 0) - 0.9) < 0.01);
  assert.ok(canvas.heatAt(0, 0) > 0.4);
});

test("lines are exactly the requested width", () => {
  const canvas = createBrailleCanvas(7, 3);
  for (const line of canvas.lines()) assert.equal(line.length, 7);
  assert.equal(canvas.lines().length, 3);
});

test("extreme finite endpoints are clipped without overflowing the rasteriser", () => {
  for (const direction of [-1, 1]) {
    const horizontal = createBrailleCanvas(4, 2);
    horizontal.segment({ x0: direction * Number.MAX_VALUE, y0: 0, x1: -direction * Number.MAX_VALUE, y1: 0 });
    assert.deepEqual(horizontal.lines(), ["⠉⠉⠉⠉", "⠀⠀⠀⠀"], "the full horizontal slice is drawn in either direction");
  }

  const symmetric = createBrailleCanvas(4, 2);
  symmetric.segment({ x0: 2 ** 60, y0: 0, x1: -(2 ** 60), y1: 0 });
  assert.deepEqual(symmetric.lines(), ["⠉⠉⠉⠉", "⠀⠀⠀⠀"], "the full horizontal slice survives clipping");

  const outside = createBrailleCanvas(4, 2);
  outside.segment({ x0: -100, y0: 10, x1: 100, y1: -100 });
  assert.equal(outside.isEmpty(), true, "a segment passing outside the corner stays empty");

  for (const direction of [-1, 1]) {
    const vertical = createBrailleCanvas(4, 2);
    vertical.segment({ x0: 0, y0: direction * Number.MAX_VALUE, x1: 0, y1: -direction * Number.MAX_VALUE });
    assert.deepEqual(vertical.lines(), ["⡇⠀⠀⠀", "⡇⠀⠀⠀"], "the full vertical slice is drawn in either direction");
  }

  const diagonal = createBrailleCanvas(4, 2);
  diagonal.segment({ x0: 0, y0: 0, x1: Number.MAX_VALUE, y1: Number.MAX_VALUE });
  assert.deepEqual(diagonal.lines(), ["⠑⢄⠀⠀", "⠀⠀⠑⢄"]);
});
