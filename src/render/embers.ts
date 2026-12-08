/**
 * embers.ts
 * ---------------------------------------------------------------------------
 * Sparks rising off the lantern. Every ember is a dot with a position, a
 * velocity and a life; the field steps on the same virtual clock the rest of
 * the motion system uses, so a recorded reel and a live session show the same
 * fire.
 *
 * The spawn rate is driven by real throughput: a session pushing tokens throws
 * sparks, an idle one smoulders. Nothing here reads the terminal, the clock or
 * the config — it is a pure function of (field, dt, rate).
 * ---------------------------------------------------------------------------
 */

import { clamp01 } from "../motion/design.ts";
import { valueNoise } from "../theme/colors.ts";
import type { LanternCell } from "./lantern3d.ts";
import { createBrailleCanvas } from "./braille-canvas.ts";

export interface Ember {
  /** Position in dot coordinates. */
  x: number;
  y: number;
  /** Velocity in dots per second. */
  vx: number;
  vy: number;
  /** Age and lifespan in seconds. */
  age: number;
  life: number;
  seed: number;
}

export interface EmberField {
  embers: Ember[];
  /** Fractional spawn accumulator, so a low rate still emits over time. */
  carry: number;
  nextSeed: number;
}

export interface EmberStepOptions {
  /** Dot-space bounds of the region the embers live in. */
  dotWidth: number;
  dotHeight: number;
  dtMs: number;
  /** Spawns per second. */
  rate: number;
  /** Where embers are born, in dots; defaults to the bottom centre. */
  origin?: { x: number; y: number };
  /** Extra buoyancy and turbulence, 0..1 — the session's own speed. */
  drive?: number;
}

/** Deterministic PRNG: the same seed always throws the same sparks. */
function random(seed: number): number {
  let x = (seed | 0) * 1597334677 + 1013904223;
  x = (x ^ (x >>> 15)) * 2246822519;
  x = (x ^ (x >>> 13)) * 3266489917;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export function createEmberField(seed = 1): EmberField {
  return { embers: [], carry: 0, nextSeed: seed };
}

/** Birth→death brightness: bright while young, cooling to nothing. */
export function emberLevel(ember: Ember): number {
  const t = clamp01(ember.age / Math.max(0.001, ember.life));
  const rise = Math.min(1, ember.age * 6);
  return clamp01((1 - t) * rise);
}

/**
 * Advance the field. Returns a new field so the caller can keep a history (the
 * lab does) without the particle system ever mutating an old frame.
 */
export function stepEmbers(field: EmberField, options: EmberStepOptions): EmberField {
  if (!Number.isFinite(options.dtMs)) return field;
  const dt = Math.max(0, options.dtMs) / 1000;
  if (dt === 0) return field;
  return options.dtMs > 100
    ? stepLongGap(field, options)
    : stepFrame(field, options, dt);
}

function stepLongGap(field: EmberField, options: EmberStepOptions): EmberField {
  // Every spark expires within 2.7 seconds. Replay only the recent part of
  // a long gap and bound the integration work even for very large inputs.
  const horizonMs = 2700;
  let next = options.dtMs > horizonMs ? { ...field, embers: [] } : field;
  let remaining = Math.min(horizonMs, options.dtMs);
  while (remaining > 0) {
    const sliceMs = Math.min(100, remaining);
    next = stepFrame(next, options, sliceMs / 1000);
    remaining -= sliceMs;
  }
  return next;
}

function stepFrame(field: EmberField, options: EmberStepOptions, dt: number): EmberField {
  const dotWidth = Math.max(1, options.dotWidth);
  const dotHeight = Math.max(1, options.dotHeight);
  const drive = clamp01(options.drive ?? 0.25);
  const origin = options.origin ?? { x: dotWidth / 2, y: dotHeight - 1 };

  let nextSeed = field.nextSeed;
  let carry = field.carry + options.rate * dt;
  const born: Ember[] = [];
  let guard = 0;
  while (carry >= 1 && guard < 32) {
    carry -= 1;
    guard += 1;
    const spread = dotWidth * 0.12;
    const seed = nextSeed;
    nextSeed += 1;
    const jitter = (random(seed) - 0.5) * 2;
    born.push({
      x: origin.x + jitter * spread,
      y: origin.y - random(seed + 7) * dotHeight * 0.08,
      vx: jitter * (1.2 + drive * 2.4),
      // A spark leaves the fire hot and fast: at full drive it crosses the
      // whole pane before it cools, so the column above the flame stays lit.
      vy: -(3 + random(seed + 13) * 3) * (0.9 + drive * 1.4),
      age: 0,
      life: 1.1 + random(seed + 29) * 1.6,
      seed,
    });
  }

  // The guard bounds work per step, not the debt: keep at most one pending
  // spark so a burst frame does not replay a stale backlog one ember at a time.
  if (guard >= 32 && carry > 1) carry = 1;

  const alive: Ember[] = [];
  for (const ember of field.embers) {
    const age = ember.age + dt;
    if (age >= ember.life) continue;
    // Buoyancy up, a slow curl sideways, and a deceleration as it cools.
    const curl = (valueNoise(ember.seed, age * 0.9) - 0.5) * 6;
    const vx = ember.vx * 0.985 + curl * dt;
    const vy = ember.vy * (1 - 0.22 * dt) - drive * 1.8 * dt;
    const x = ember.x + vx * dt;
    const y = ember.y + vy * dt;
    if (y < -2 || x < -2 || x > dotWidth + 2) continue;
    alive.push({ ...ember, x, y, vx, vy, age });
  }
  for (const ember of born) alive.push(ember);
  return { embers: alive.slice(-160), carry, nextSeed };
}

/**
 * Paint the field into cells. `heat` is the ember's brightness, so the caller
 * colours a spark with the same ramp it uses for the flame.
 */
export function renderEmberCells(
  field: EmberField,
  cols: number,
  rows: number,
): LanternCell[][] {
  const width = Math.max(1, Math.floor(cols));
  const height = Math.max(1, Math.floor(rows));
  const canvas = createBrailleCanvas(width, height);
  for (const ember of field.embers) {
    const level = emberLevel(ember);
    if (level <= 0) continue;
    canvas.dot(ember.x, ember.y, level);
    // A spark is a streak, not a point: the dot one step behind it is cooler.
    if (level > 0.55) {
      canvas.dot(ember.x - ember.vx * 0.12, ember.y - ember.vy * 0.12, level * 0.55);
    }
  }
  const cells: LanternCell[][] = [];
  for (let row = 0; row < height; row++) {
    const line: LanternCell[] = [];
    for (let col = 0; col < width; col++) {
      line.push({ glyph: canvas.glyphAt(col, row), heat: canvas.heatAt(col, row) });
    }
    cells.push(line);
  }
  return cells;
}

/** Merge two cell grids: the hotter dot wins. Used to draw fire over the frame. */
export function overlayCells(
  base: LanternCell[][],
  over: LanternCell[][],
): LanternCell[][] {
  const rows = Math.max(base.length, over.length);
  const out: LanternCell[][] = [];
  for (let row = 0; row < rows; row++) {
    const a = base[row] ?? [];
    const b = over[row] ?? [];
    const cols = Math.max(a.length, b.length);
    const line: LanternCell[] = [];
    for (let col = 0; col < cols; col++) {
      const top = b[col];
      const bottom = a[col] ?? { glyph: " ", heat: 0 };
      if (!top || ((top.glyph === " " || top.glyph === "\u2800") && top.heat === 0)) {
        line.push(bottom);
        continue;
      }
      if (bottom.glyph === " " && bottom.heat === 0) {
        line.push(top);
        continue;
      }
      // Both have ink: combine the dot patterns so nothing is lost.
      line.push({
        glyph: mergeGlyphs(bottom, top),
        heat: Math.max(bottom.heat, top.heat),
      });
    }
    out.push(line);
  }
  return out;
}

/** OR two braille patterns together; non-braille glyphs keep the hotter one. */
function mergeGlyphs(a: LanternCell, b: LanternCell): string {
  const codeA = a.glyph.codePointAt(0) ?? 0;
  const codeB = b.glyph.codePointAt(0) ?? 0;
  const braille = (code: number) => code >= 0x2800 && code <= 0x28ff;
  if (braille(codeA) && braille(codeB)) {
    return String.fromCharCode(0x2800 + ((codeA - 0x2800) | (codeB - 0x2800)));
  }
  if (a.glyph.trim() === "") return b.glyph;
  if (b.glyph.trim() === "") return a.glyph;
  return b.heat >= a.heat ? b.glyph : a.glyph;
}
