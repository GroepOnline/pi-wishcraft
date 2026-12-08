/**
 * lantern3d.ts
 * ---------------------------------------------------------------------------
 * A lantern, projected. This is the one surface in Wishcraft that is not a
 * diagram of the session but an *object* in it: eight ribs on a turned wire
 * frame, a cap with a handle, and a flame inside whose height follows the
 * throughput of the session.
 *
 * Why braille: a cell is a 2x4 dot matrix, which is the only pixel grid a
 * terminal gives you. Projecting a rotating wireframe into it costs nothing at
 * run time and reads as three-dimensional because the ribs at the back are
 * painted dimmer than the ribs at the front.
 *
 * Pure in (geometry, yaw, level, now): the deck, the gallery and the lab all
 * draw the same lantern from the same numbers.
 * ---------------------------------------------------------------------------
 */

import { clamp01, phaseAt } from "../motion/design.ts";
import { emberFlicker } from "../theme/colors.ts";
import { createBrailleCanvas, type BrailleCanvas } from "./braille-canvas.ts";

/** One cell of a rendered frame: the glyph plus how hot the cell is (0..1). */
export interface LanternCell {
  glyph: string;
  /** 0 = cold frame metal, 1 = white-hot flame. Drives the colour ramp. */
  heat: number;
}

export interface LanternOptions {
  /** Frame width in terminal cells. */
  width: number;
  /** Frame height in terminal cells. */
  height: number;
  /** Rotation around the vertical axis, radians. */
  yaw: number;
  /** Fire intensity 0..1: drive from the TPS speed, or an idle breathing base. */
  level?: number;
  /** Extra brightness for a gesture (success, a keypress, a keystroke burst). */
  flare?: number;
  /** Wall-clock reading for the flame's crackle; omit for a still frame. */
  now?: number;
  /** Seed so two lanterns in one frame flicker independently. */
  seed?: number;
  /** Force the monochrome rendering. */
  ascii?: boolean;
}

/** Ribs on the frame. Eight reads as round without turning into noise. */
const RIBS = 8;
/** Dot brightness floor for the far side of the rotation. */
const FAR = 0.22;

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Rotate a point around the vertical axis. */
function yawRotate(point: Vec3, yaw: number): Vec3 {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return {
    x: point.x * cos - point.z * sin,
    y: point.y,
    z: point.x * sin + point.z * cos,
  };
}

/** Perspective projection: nearer points spread further from the centre. */
function project(
  point: Vec3,
  focal: number,
): { x: number; y: number; depth: number } {
  const depth = focal / (focal + point.z);
  return { x: point.x * depth, y: point.y * depth, depth };
}

/** Map depth in [-radius, radius] to a dot level, nearer = brighter. */
function shade(z: number, radius: number): number {
  const t = clamp01((radius - z) / (2 * radius));
  return FAR + (1 - FAR) * t;
}

function ring(radius: number, y: number, ribs = RIBS): Vec3[] {
  const points: Vec3[] = [];
  for (let i = 0; i < ribs; i++) {
    const angle = (i / ribs) * Math.PI * 2;
    points.push({ x: Math.cos(angle) * radius, y, z: Math.sin(angle) * radius });
  }
  return points;
}

/** Draw the turned wire frame: two rings, ribs between them, a cap and a handle. */
function drawFrame(canvas: BrailleCanvas, options: LanternOptions): void {
  const { width, height, yaw } = options;
  const dotWidth = canvas.dotWidth;
  const dotHeight = canvas.dotHeight;
  const radius = Math.max(1, Math.min(dotWidth * 0.26, dotHeight * 0.3));
  const halfHeight = Math.max(1, dotHeight * 0.28);
  const focal = radius * 5;
  const cx = dotWidth / 2;
  const cy = dotHeight * 0.55;

  const toScreen = (point: Vec3): { x: number; y: number; level: number } => {
    const rotated = yawRotate(point, yaw);
    const projected = project(rotated, focal);
    return {
      x: cx + projected.x,
      y: cy - projected.y,
      level: shade(rotated.z, radius),
    };
  };

  const bottom = ring(radius, -halfHeight).map(toScreen);
  const top = ring(radius, halfHeight).map(toScreen);
  const capRadius = radius * 0.55;
  const cap = ring(capRadius, halfHeight + radius * 0.55, 6).map(toScreen);
  const finial = toScreen({ x: 0, y: halfHeight + radius * 1.05, z: 0 });

  const connect = (a: { x: number; y: number; level: number }, b: { x: number; y: number; level: number }) => {
    canvas.segment({ x0: a.x, y0: a.y, x1: b.x, y1: b.y, level: (a.level + b.level) / 2 });
  };

  for (let i = 0; i < RIBS; i++) {
    connect(bottom[i]!, bottom[(i + 1) % RIBS]!);
    connect(top[i]!, top[(i + 1) % RIBS]!);
    // Skip the rib that projects onto the centre line: it would cut straight
    // through the flame, and a lantern seen slightly off-axis still reads as a
    // cylinder with six side ribs. The frame is rotated, so the projected
    // width is cos(angle + yaw) — testing the unrotated angle drops the wrong
    // rib as soon as the lantern turns.
    const angle = (i / RIBS) * Math.PI * 2;
    if (Math.abs(Math.cos(angle + yaw)) < 0.3) continue;
    connect(bottom[i]!, top[i]!);
  }
  for (let i = 0; i < cap.length; i++) {
    connect(cap[i]!, cap[(i + 1) % cap.length]!);
    connect(cap[i]!, top[i % RIBS]!);
  }
  // Handle: two short posts from the cap ring up to the finial.
  const handleA = toScreen({ x: -capRadius * 0.5, y: halfHeight + radius * 1.05, z: 0 });
  const handleB = toScreen({ x: capRadius * 0.5, y: halfHeight + radius * 1.05, z: 0 });
  connect(handleA, finial);
  connect(handleB, finial);
  // Base plate: a wider, flatter ring so the object sits rather than floats.
  const base = ring(radius * 1.12, -halfHeight - radius * 0.12, 8).map(toScreen);
  for (let i = 0; i < base.length; i++) {
    connect(base[i]!, base[(i + 1) % base.length]!);
    connect(base[i]!, bottom[i % RIBS]!);
  }
  void width;
  void height;
}

/** The flame: a wavering teardrop whose height is the fire level. */
function drawFlame(canvas: BrailleCanvas, options: LanternOptions): void {
  const { level = 0.5, flare = 0, now = 0, seed = 7 } = options;
  const dotHeight = canvas.dotHeight;
  const dotWidth = canvas.dotWidth;
  const flicker = now > 0 ? emberFlicker(seed, now) : 0.5;
  const intensity = clamp01(level * (0.7 + 0.3 * flicker) + flare * 0.6);
  const height = dotHeight * (0.1 + 0.22 * intensity);
  const baseY = dotHeight * 0.62;
  const cx = dotWidth / 2;
  const sway = now > 0 ? Math.sin(phaseAt(now, 1700) * Math.PI * 2) * 0.6 : 0;
  const steps = Math.max(2, Math.round(height));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // Teardrop: wide at the wick, a point at the tip.
    const spread = Math.max(0, (1 - t) * (1 - t)) * 1.4 + t * 0.25;
    const drift = sway * t * t;
    const y = baseY - height * t;
    const level = clamp01(1 - t * 0.55) * (0.75 + 0.25 * flicker);
    canvas.segment({ x0: cx + drift - spread, y0: y, x1: cx + drift + spread, y1: y, level });
  }
  // Wick glow: a short bar under the flame, so the fire has a source.
  for (let i = -2; i <= 2; i++) {
    canvas.dot(cx + i, baseY + 0.8, 0.9);
  }
  // Halo: a single dim dot ring around the wick reads as light on the glass.
  for (const [dx, dy] of [[-3, 1.6], [3, 1.6], [-2, 2.6], [2, 2.6]] as [number, number][]) {
    canvas.dot(cx + dx, baseY + dy, 0.3);
  }
}

/** The monochrome fallback: a still lantern in ASCII, same footprint. */
export function renderLanternAscii(
  width: number,
  height: number,
  level = 0.5,
): string[] {
  const body = [
    "    . ",
    "   /|\\",
    "  /_|_\\",
    "  |   |",
    "  | * |",
    "  |   |",
    "  \\___/",
    "   ---",
  ];
  const lines: string[] = [];
  const top = Math.max(0, Math.floor((height - body.length) / 2));
  for (let row = 0; row < height; row++) {
    const source = body[row - top] ?? "";
    const trimmed = source.trimEnd();
    const left = Math.max(0, Math.floor((width - trimmed.length) / 2));
    const padded = `${" ".repeat(left)}${trimmed}`.padEnd(width, " ").slice(0, width);
    lines.push(padded);
  }
  // Fire level, monochrome: the wick brightens instead of growing.
  if (level > 0.66 && lines.length > 4) {
    const wickRow = top + 4;
    if (wickRow >= 0 && wickRow < lines.length) {
      lines[wickRow] = lines[wickRow]!.replaceAll("*", "@");
    }
  }
  return lines;
}

/**
 * Render the lantern as cells with a heat value, so the caller can colour it
 * on the session's own ramp instead of receiving baked ANSI.
 */
export function renderLanternCells(options: LanternOptions): LanternCell[][] {
  const width = Math.max(1, Math.floor(options.width));
  const height = Math.max(1, Math.floor(options.height));
  if (options.ascii) {
    const lines = renderLanternAscii(width, height, options.level ?? 0.5);
    return lines.map((line) =>
      Array.from(line, (glyph) => ({
        glyph,
        heat: glyph === "*" || glyph === "@" ? 1 : glyph === " " ? 0 : 0.45,
      })),
    );
  }
  const canvas = createBrailleCanvas(width, height);
  drawFrame(canvas, options);
  drawFlame(canvas, options);
  const rows: LanternCell[][] = [];
  for (let row = 0; row < height; row++) {
    const cells: LanternCell[] = [];
    for (let col = 0; col < width; col++) {
      cells.push({ glyph: canvas.glyphAt(col, row), heat: canvas.heatAt(col, row) });
    }
    rows.push(cells);
  }
  return rows;
}

/** Convenience for a caller that wants no colour: one string per row. */
export function renderLanternLines(options: LanternOptions): string[] {
  return renderLanternCells(options).map((row) =>
    row.map((cell) => cell.glyph).join(""),
  );
}

/** Rotation speed for a live hearth, in radians per second. */
export const LANTERN_SPIN = Math.PI * 2 / 26;

/** Yaw for a wall-clock reading, so a still frame is just `now` you pass in. */
export function lanternYaw(nowMs: number): number {
  return (nowMs / 1000) * LANTERN_SPIN;
}
