/**
 * braille-canvas.ts
 * ---------------------------------------------------------------------------
 * A dot-addressable drawing surface for the terminal. One character cell is a
 * 2x4 braille matrix, so a 40x10 cell region is an 80x40 pixel bitmap: enough
 * to project a wireframe, throw embers, or plot a curve at a resolution a
 * character grid can otherwise only dream about.
 *
 * The canvas records, per dot, whether it is lit and how bright it is. Brightness
 * is a float on purpose — dots do not carry colour, cells do, so a renderer can
 * cool a whole cell by its hottest dot and get a gradient out of a monochrome
 * matrix.
 *
 * Pure and allocation-light: no clock, no colour, no terminal.
 * ---------------------------------------------------------------------------
 */

/** Dot-to-bit mapping: left column rows 1..4 are dots 1-2-3-7, right are 4-5-6-8. */
const LEFT_BITS = [0x01, 0x02, 0x04, 0x40];
const RIGHT_BITS = [0x08, 0x10, 0x20, 0x80];
const BLANK = 0x2800;

export interface BrailleCanvas {
  /** Cell columns. */
  readonly cols: number;
  /** Cell rows; each cell row holds four dot rows. */
  readonly rows: number;
  /** Dot columns (cols * 2). */
  readonly dotWidth: number;
  /** Dot rows (rows * 4). */
  readonly dotHeight: number;
  /** Light one dot at a sub-cell coordinate. Out-of-range writes are ignored. */
  dot(x: number, y: number, level?: number): void;
  /** Light a straight run of dots (Bresenham) at a constant level. */
  segment(segment: BrailleSegment): void;
  /** Hottest dot level in a cell, 0 when the cell is empty. */
  heatAt(col: number, row: number): number;
  /** The braille glyph for a cell. */
  glyphAt(col: number, row: number): string;
  /** One string per cell row, each exactly `cols` wide. */
  lines(): string[];
  /** True when nothing has been drawn. */
  isEmpty(): boolean;
}

export interface BrailleSegment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  level?: number;
}

/** Deepest level a dot needs before it is considered lit. */
const LIT_THRESHOLD = 0.12;

function rasterSegment(options: {
  dot: BrailleCanvas["dot"];
  level: number;
  xa: number;
  ya: number;
  xb: number;
  yb: number;
  maxX: number;
  maxY: number;
}): void {
  const { dot, level, xa, ya, xb, yb, maxX, maxY } = options;
  // Bresenham in dot space: the matrix is dense enough that a simple line
  // rasteriser reads as a smooth edge, and it keeps the projection pure.
  if (![xa, ya, xb, yb].every(Number.isFinite)) return;
  let cx = Math.min(maxX, Math.max(0, Math.round(xa)));
  let cy = Math.min(maxY, Math.max(0, Math.round(ya)));
  const tx = Math.min(maxX, Math.max(0, Math.round(xb)));
  const ty = Math.min(maxY, Math.max(0, Math.round(yb)));
  const dx = Math.abs(tx - cx);
  const dy = Math.abs(ty - cy);
  const sx = cx < tx ? 1 : -1;
  const sy = cy < ty ? 1 : -1;
  let error = dx - dy;
  for (let steps = Math.max(dx, dy); steps >= 0; steps--) {
    dot(cx, cy, level);
    if (cx === tx && cy === ty) return;
    const doubled = error * 2;
    if (doubled > -dy) {
      error -= dy;
      cx += sx;
    }
    if (doubled < dx) {
      error += dx;
      cy += sy;
    }
  }
}

export function createBrailleCanvas(cols: number, rows: number): BrailleCanvas {
  const width = Math.max(0, Math.floor(cols));
  const height = Math.max(0, Math.floor(rows));
  const patterns = new Uint8Array(width * height);
  const heat = new Float32Array(width * height);
  let lit = 0;

  const dot = (x: number, y: number, level = 1): void => {
    // Validate the sub-cell coordinates before rounding: -0.1 is offscreen,
    // not the top-left dot, and NaN must never address index zero.
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < 0 || y < 0 || x >= width * 2 || y >= height * 4) return;
    const px = Math.round(x);
    const py = Math.round(y);
    if (px < 0 || py < 0 || px >= width * 2 || py >= height * 4) return;
    if (!(level > LIT_THRESHOLD)) return;
    const col = px >> 1;
    const row = py >> 2;
    const index = row * width + col;
    const bit = (px & 1) === 0 ? LEFT_BITS[py & 3]! : RIGHT_BITS[py & 3]!;
    if ((patterns[index]! & bit) === 0) lit += 1;
    patterns[index] = patterns[index]! | bit;
    if (level > heat[index]!) heat[index] = level;
  };

  return {
    cols: width,
    rows: height,
    dotWidth: width * 2,
    dotHeight: height * 4,
    dot,
    segment(segment) {
      const { x0, y0, x1, y1, level = 1 } = segment;
      // Validate before rounding: NaN neither addresses the origin nor spins
      // the rasteriser forever, and clipping keeps even a very long line to
      // the part this canvas can actually show.
      if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) return;
      const maxX = width * 2 - 1;
      const maxY = height * 4 - 1;
      if (maxX < 0 || maxY < 0) return;

      // Finite endpoints near ±Number.MAX_VALUE can still overflow their
      // difference. Scaling the whole clipping space preserves the slope and
      // the clipping ratios; the clipped endpoints are inside the canvas, so
      // unscaling them cannot overflow.
      let scale = 1;
      let xa = x0;
      let ya = y0;
      let xb = x1;
      let yb = y1;
      let dxLine = xb - xa;
      let dyLine = yb - ya;
      if (!Number.isFinite(dxLine) || !Number.isFinite(dyLine)) {
        scale = 0.5;
        xa *= scale;
        ya *= scale;
        xb *= scale;
        yb *= scale;
        dxLine = xb - xa;
        dyLine = yb - ya;
      }
      const clipMaxX = maxX * scale;
      const clipMaxY = maxY * scale;
      const toward = (a: number, b: number, t: number) => a * (1 - t) + b * t;
      const unit = (value: number) => Math.min(1, Math.max(0, value));
      const intersectX = (boundary: number): [number, number] => {
        const t = xb === xa ? 0 : unit((boundary - xa) / (xb - xa));
        return [boundary, toward(ya, yb, t)];
      };
      const intersectY = (boundary: number): [number, number] => {
        const t = yb === ya ? 0 : unit((boundary - ya) / (yb - ya));
        return [toward(xa, xb, t), boundary];
      };

      // Clip half-plane by half-plane and write the boundary coordinate
      // directly. Ratio-only reconstruction loses the whole visible segment
      // when opposite endpoints are so large that enter/exit both round to 0.5.
      const outside = () =>
        (xa < 0 && xb < 0) ||
        (xa > clipMaxX && xb > clipMaxX) ||
        (ya < 0 && yb < 0) ||
        (ya > clipMaxY && yb > clipMaxY);
      if (outside()) return;
      if (xa < 0) [xa, ya] = intersectX(0);
      if (xb < 0) [xb, yb] = intersectX(0);
      if (xa > clipMaxX) [xa, ya] = intersectX(clipMaxX);
      if (xb > clipMaxX) [xb, yb] = intersectX(clipMaxX);
      if (outside()) return;
      if (ya < 0) [xa, ya] = intersectY(0);
      if (outside()) return;
      if (yb < 0) [xb, yb] = intersectY(0);
      if (outside()) return;
      if (ya > clipMaxY) [xa, ya] = intersectY(clipMaxY);
      if (outside()) return;
      if (yb > clipMaxY) [xb, yb] = intersectY(clipMaxY);
      if (outside()) return;

      xa /= scale;
      ya /= scale;
      xb /= scale;
      yb /= scale;

      rasterSegment({ dot, level, xa, ya, xb, yb, maxX, maxY });
    },
    heatAt(col: number, row: number) {
      if (col < 0 || row < 0 || col >= width || row >= height) return 0;
      return heat[row * width + col] ?? 0;
    },
    glyphAt(col: number, row: number) {
      if (col < 0 || row < 0 || col >= width || row >= height) return " ";
      return String.fromCharCode(BLANK + (patterns[row * width + col] ?? 0));
    },
    lines() {
      const out: string[] = [];
      for (let row = 0; row < height; row++) {
        let line = "";
        for (let col = 0; col < width; col++) {
          line += String.fromCharCode(BLANK + (patterns[row * width + col] ?? 0));
        }
        out.push(line);
      }
      return out;
    },
    isEmpty() {
      return lit === 0;
    },
  };
}
