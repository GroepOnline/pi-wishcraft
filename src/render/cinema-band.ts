/**
 * cinema-band.ts
 * ---------------------------------------------------------------------------
 * The Cinema route's timeline: one braille cell column per time bucket, dot
 * density following the activity intensity of the beats that landed there,
 * and a playhead column the Deck can park anywhere between the first and the
 * newest beat.
 *
 * Why braille again: a single character row can only show eight steps, which
 * is why the rail's wake uses the same 2x4 dot matrix. Here the matrix is used
 * vertically instead — each cell row of a column is an eight-dot step, so the
 * default three-row band resolves 24 steps and a bucket with one spark and a
 * bucket with a burst differ by many dots rather than by one glyph tier. The
 * playhead fills every dot in its column, so it reads as one solid bar even in
 * a monochrome host.
 *
 * Pure in (beats, window, width, height, playhead): no clock, no colour. The
 * Deck owns the theme and paints the returned cells.
 * ---------------------------------------------------------------------------
 */

import { clamp01 } from "../motion/design.ts";
import type { CinemaBeat } from "../session/cinema.ts";
import { createBrailleCanvas } from "./braille-canvas.ts";

export interface CinemaBandCell {
  /** The cell's braille glyph. */
  glyph: string;
  /** Bucket activity 0..1; drives the colour ramp. */
  heat: number;
  /** True for the one column under the playhead. */
  playhead?: boolean;
}

export interface CinemaBandOptions {
  /** Cell columns. */
  width: number;
  /** Cell rows; defaults to `CINEMA_BAND_ROWS`. */
  height?: number;
  beats: readonly CinemaBeat[];
  /** Window start, ms. */
  from: number;
  /** Window end, ms; a non-positive span collapses to the newest bucket. */
  to: number;
  /** Timeline position, ms. */
  playhead: number;
}

/** Three cell rows: 24 dots of vertical resolution, still one glance. */
export const CINEMA_BAND_ROWS = 3;

/** One cell row of a column holds a 2x4 braille matrix. */
const DOTS_PER_ROW = 8;

/**
 * Column index for a timestamp inside a `width`-cell band. The semantic marker
 * row and the density matrix share this projection so a beat, its bucket, and
 * the playhead cannot drift a cell apart when they are painted together.
 */
export function cinemaTimeColumn(at: number, from: number, to: number, width: number): number {
  const columns = Math.max(1, Math.floor(width));
  const span = to - from;
  if (!(span > 0)) return columns - 1;
  const position = clamp01((at - from) / span);
  return Math.min(columns - 1, Math.floor(position * columns));
}

/** Column index of the playhead inside a `width`-cell band. */
export function cinemaPlayheadColumn(
  options: Pick<CinemaBandOptions, "width" | "from" | "to" | "playhead">,
): number {
  return cinemaTimeColumn(options.playhead, options.from, options.to, options.width);
}

/**
 * Bucket beats into the band. A bucket's level is the sum of the intensities
 * that landed in it, clamped to 1: three quick tool calls are busier than one,
 * and the column should say so rather than take the maximum and flatten them.
 */
function bucketLevels(beats: readonly CinemaBeat[], width: number, from: number, to: number): Float32Array {
  const levels = new Float32Array(width);
  for (const beat of beats) {
    const bucket = cinemaTimeColumn(beat.at, from, to, width);
    levels[bucket] = clamp01(levels[bucket]! + clamp01(beat.intensity));
  }
  return levels;
}

export function renderCinemaBandCells(options: CinemaBandOptions): CinemaBandCell[][] {
  const width = Math.max(1, Math.floor(options.width));
  const height = Math.max(1, Math.floor(options.height ?? CINEMA_BAND_ROWS));
  const canvas = createBrailleCanvas(width, height);
  const levels = bucketLevels(options.beats, width, options.from, options.to);

  for (let col = 0; col < width; col++) {
    const level = levels[col]!;
    if (level <= 0) continue;
    // Spread the activity across the band's full dot height — every cell row,
    // not just the bottom one — so a three-row band has 24 vertical steps.
    // Dots are lit at full coverage while the bucket level stays the cell's
    // heat, so an idle beat still shows one cold dot instead of vanishing.
    const dots = Math.max(1, Math.round(level * height * DOTS_PER_ROW));
    for (let i = 0; i < dots; i++) {
      // Fill bottom-up, left sub-column first: the column reads as a bar rising
      // out of the timeline instead of an abstract scatter.
      const sub = i % 2;
      const row = height * 4 - 1 - Math.floor(i / 2);
      canvas.dot(col * 2 + sub, row);
    }
  }

  const playhead = cinemaPlayheadColumn(options);
  for (let row = 0; row < height; row++) {
    for (let sub = 0; sub < 2; sub++) {
      for (let dotRow = 0; dotRow < 4; dotRow++) {
        canvas.dot(playhead * 2 + sub, row * 4 + dotRow, 1);
      }
    }
  }

  const cells: CinemaBandCell[][] = [];
  for (let row = 0; row < height; row++) {
    const line: CinemaBandCell[] = [];
    for (let col = 0; col < width; col++) {
      line.push({
        glyph: canvas.glyphAt(col, row),
        // The playhead is always white-hot: it is the cursor, not activity,
        // so it must read the same over a quiet stretch as over a burst.
        heat: col === playhead ? 1 : levels[col]!,
        playhead: col === playhead,
      });
    }
    cells.push(line);
  }
  return cells;
}

/** Convenience for callers that want no colour: one string per row. */
export function renderCinemaBandLines(options: CinemaBandOptions): string[] {
  return renderCinemaBandCells(options).map((row) =>
    row.map((cell) => cell.glyph).join(""),
  );
}
