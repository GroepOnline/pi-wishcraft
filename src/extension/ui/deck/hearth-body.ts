/**
 * hearth-body.ts
 * ---------------------------------------------------------------------------
 * The Hearth: the Deck's one surface that is an object rather than a readout.
 * A lantern turns on its own wire frame, a flame inside it follows the
 * session's real token throughput, and sparks rise off it as long as tokens
 * are being produced.
 *
 * The particles are one continuous field stepped on the shared motion clock,
 * not a per-frame random scatter: that is the difference between fire and
 * static. The field remembers where it was, so a fresh frame continues the
 * same fire instead of restarting it — and rendering the same instant twice
 * gives the same pixels.
 * ---------------------------------------------------------------------------
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { clamp01 } from "../../../motion/design.ts";
import { motionRampCode, motionRampPalette, type MotionRampPalette } from "../../../theme/colors.ts";
import {
  createEmberField,
  overlayCells,
  renderEmberCells,
  stepEmbers,
  type EmberField,
} from "../../../render/embers.ts";
import {
  lanternYaw,
  renderLanternAscii,
  renderLanternCells,
  type LanternCell,
} from "../../../render/lantern3d.ts";
import { tr } from "../../../i18n/index.ts";
import type { DeckSessionSnapshot } from "./types.ts";

/** Lantern body height in cells, before the caption rows. */
const LANTERN_ROWS = 9;
/** Particle step. Fixed so the same wall-clock range always yields one field. */
const EMBER_STEP_MS = 1000 / 24;
/** How much history a cold field simulates so the first paint already has fire. */
const EMBER_WARMUP_MS = 2400;
/** Fixed seed: one Hearth has one fire, and a replayed instant matches it. */
const EMBER_SEED = 11;
/** Sparks per second at idle and at a full burst. */
const EMBER_RATE_IDLE = 2;
const EMBER_RATE_FULL = 44;

/**
 * Map real throughput onto 0..1. Linear would spend the whole range in the top
 * tenth at streaming rates, so the drive is a saturating curve: 8 tok/s is
 * already a visible flare, 80 is a full fire.
 */
export function hearthDrive(snapshot: DeckSessionSnapshot): number {
  const rate = Math.max(0, snapshot.tps?.outRate ?? 0);
  if (rate <= 0) return 0;
  return clamp01(1 - Math.exp(-rate / 34));
}

interface HearthRuntime {
  field: EmberField;
  lastStep: number;
  dotWidth: number;
  dotHeight: number;
}

const runtimes = new WeakMap<object, HearthRuntime>();
const fallbackOwner = {};
const EMBER_WARMUP_STEPS = Math.ceil(EMBER_WARMUP_MS / EMBER_STEP_MS);

function stepIndexAt(now: number): number {
  return Math.floor(now / EMBER_STEP_MS);
}

function coldRuntime(
  targetStep: number,
  options: Omit<Parameters<typeof stepEmbers>[1], "dtMs">,
  dotWidth: number,
  dotHeight: number,
): HearthRuntime {
  let field = createEmberField(EMBER_SEED);
  for (let step = targetStep - EMBER_WARMUP_STEPS; step < targetStep; step++) {
    field = stepEmbers(field, { ...options, dtMs: EMBER_STEP_MS });
  }
  return { field, lastStep: targetStep, dotWidth, dotHeight };
}

/**
 * Step the field to `now`, from wherever this Deck instance was. Integration
 * happens only on the fixed ember-step grid: an extra repaint cannot split a
 * wall-clock interval into a different physics sequence.
 */
function fieldAt(
  now: number,
  dotWidth: number,
  dotHeight: number,
  drive: number,
  owner: object,
): EmberField {
  const rate = EMBER_RATE_IDLE + (EMBER_RATE_FULL - EMBER_RATE_IDLE) * drive;
  const options = {
    dotWidth,
    dotHeight,
    rate,
    drive,
    // Sparks are born in the flame (about 62% down the pane) and rise through
    // the cap, so they read as fire leaving the lantern instead of drifting
    // across the object.
    origin: { x: dotWidth / 2, y: dotHeight * 0.62 },
  };
  const targetStep = stepIndexAt(now);
  const current = runtimes.get(owner);
  const rewind =
    current === undefined ||
    targetStep < current.lastStep ||
    targetStep - current.lastStep > EMBER_WARMUP_STEPS ||
    current.dotWidth !== dotWidth ||
    current.dotHeight !== dotHeight;
  if (rewind) {
    const next = coldRuntime(targetStep, options, dotWidth, dotHeight);
    runtimes.set(owner, next);
    return next.field;
  }

  let field = current.field;
  for (let step = current.lastStep; step < targetStep; step++) {
    field = stepEmbers(field, { ...options, dtMs: EMBER_STEP_MS });
  }
  runtimes.set(owner, { field, lastStep: targetStep, dotWidth, dotHeight });
  return field;
}

/** Paint a cell grid through the ember ramp: hot cells whiten, cold ones cool. */
function paintCells(rows: LanternCell[][], ramp: MotionRampPalette): string[] {
  return rows.map((row) =>
    row
      .map((cell) => {
        if (cell.glyph === " " || cell.heat <= 0.02) return cell.glyph === " " ? " " : cell.glyph;
        const code = motionRampCode(ramp, 1 - clamp01(cell.heat));
        return code ? `${code}${cell.glyph}\x1b[39m` : cell.glyph;
      })
      .join(""),
  );
}

/** Centre a rendered object inside the pane width, ANSI-aware. */
function centreLine(line: string, width: number): string {
  const visible = visibleWidth(line);
  if (visible >= width) return truncateToWidth(line, width, "", true);
  const left = Math.floor((width - visible) / 2);
  return truncateToWidth(`${" ".repeat(left)}${line}`, width, "", true);
}

export interface HearthRenderOptions {
  /** Wall-clock reading the fire is evaluated at. */
  now?: number;
  /** Force the monochrome lantern (ASCII hosts, or motion level off). */
  ascii?: boolean;
  /** Disable decorative rotation, flicker and particles, but keep the throughput readout. */
  isMotionAllowed?: boolean;
  /** Stable identity of the owning Deck instance; omit only for a singleton preview. */
  owner?: object;
}

/**
 * The Hearth body: lantern, fire, and a caption that says what the fire means.
 * Fits inside `MAX_CENTER_ROWS` including its title and one blank row.
 */
export function hearthLines(
  snapshot: DeckSessionSnapshot,
  theme: Theme,
  width: number,
  options: HearthRenderOptions = {},
): string[] {
  const motion = options.isMotionAllowed !== false;
  const owner = options.owner ?? fallbackOwner;
  const now = motion ? options.now ?? Date.now() : 0;
  if (!motion || options.ascii) runtimes.delete(owner);
  const pane = Math.max(20, width);
  const drive = hearthDrive(snapshot);
  const flare = clamp01((snapshot.tps?.outRate ?? 0) / 120);
  const ramp = motionRampPalette("accent", "sep");
  const lines: string[] = [];
  const rate = snapshot.tps?.outRate ?? 0;
  const level = theme.fg("accent", `${Math.round(drive * 100)}%`);
  // Readout first: the numbers are why the fire is there, so they lead.
  lines.push(theme.fg("muted", tr("deck.hearth.caption", "fire {level} · {rate}/s out", { level, rate: String(rate) })));

  if (options.ascii) {
    const art = renderLanternAscii(Math.min(pane, 24), LANTERN_ROWS, drive);
    for (const line of art) lines.push(centreLine(line, pane));
  } else {
    const cols = Math.min(pane, 32);
    const lantern = renderLanternCells({
      width: cols,
      height: LANTERN_ROWS,
      yaw: lanternYaw(now),
      level: 0.28 + drive * 0.72,
      flare,
      now,
    });
    const cells = motion
      ? overlayCells(lantern, renderEmberCells(
          fieldAt(now, cols * 2, LANTERN_ROWS * 4, drive, owner),
          cols,
          LANTERN_ROWS,
        ))
      : lantern;
    for (const line of paintCells(cells, ramp)) {
      lines.push(centreLine(line, pane));
    }
  }

  lines.push(
    theme.fg("dim", tr("deck.hearth.hint", "sparks = this session's throughput")),
  );
  return lines;
}
