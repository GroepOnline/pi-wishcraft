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
  segment(x0: number, y0: number, x1: number, y1: number, level?: number): void;
  /** Hottest dot level in a cell, 0 when the cell is empty. */
  heatAt(col: number, row: number): number;
  /** The braille glyph for a cell. */
  glyphAt(col: number, row: number): string;
  /** One string per cell row, each exactly `cols` wide. */
  lines(): string[];
  /** True when nothing has been drawn. */
  isEmpty(): boolean;
}

/** Deepest level a dot needs before it is considered lit. */
const LIT_THRESHOLD = 0.12;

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
    segment(x0, y0, x1, y1, level = 1) {
      // Bresenham in dot space: the matrix is dense enough that a simple line
      // rasteriser reads as a smooth edge, and it keeps the projection pure.
      let cx = Math.round(x0);
      let cy = Math.round(y0);
      const tx = Math.round(x1);
      const ty = Math.round(y1);
      const dx = Math.abs(tx - cx);
      const dy = Math.abs(ty - cy);
      const sx = cx < tx ? 1 : -1;
      const sy = cy < ty ? 1 : -1;
      let error = dx - dy;
      for (let guard = 0; guard < 4096; guard++) {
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
