/**
 * Motion Gallery — pure catalog queries and preview strips.
 * The Deck and the preview server both read this; nothing here touches ctx.ui.
 */

import { MOTION_CATALOG } from "./catalog.ts";
import {
  brailleWakeGlyph,
  frameAt,
  framesOf,
  isBrailleGeometry,
  sweepMovingRight,
  sweepPhase,
  trailGlyph,
} from "./frames.ts";
import { buildSweepCells } from "./sweep-cells.ts";
import { phaseAt } from "./design.ts";
import { RAIL_TRAIL_DEFAULT } from "./design.ts";
import { cellGlyph } from "../render/rail-palette.ts";
import { wakeGlyphAt } from "../render/rail-wake.ts";
import type { MotionDef } from "./types.ts";

export const GALLERY_CATEGORIES = [
  "wishcraft",
  "matrix",
  "procedural",
  "classic",
  "custom",
] as const;

export type GalleryCategory = (typeof GALLERY_CATEGORIES)[number];

export function motionMatchesQuery(def: MotionDef, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = `${def.id} ${def.name} ${def.category} ${def.description} ${def.kind}`.toLowerCase();
  return hay.includes(q);
}

export function filterMotions(
  query: string,
  catalog: readonly MotionDef[] = MOTION_CATALOG,
): MotionDef[] {
  return catalog.filter((def) => motionMatchesQuery(def, query));
}

export function groupMotions(
  motions: readonly MotionDef[],
): Record<GalleryCategory, MotionDef[]> {
  const groups: Record<GalleryCategory, MotionDef[]> = {
    wishcraft: [],
    matrix: [],
    procedural: [],
    classic: [],
    custom: [],
  };
  for (const def of motions) {
    groups[def.category].push(def);
  }
  return groups;
}

/** Travelling-head preview used by the gallery and composer. */
export function previewStrip(
  def: MotionDef,
  tick: number,
  width: number,
  ascii = false,
): string {
  const inner = Math.max(8, width);
  // One column per cell, exactly like the status rail: a multi-column frame
  // would push the strip past the width it was asked for and make the rows
  // jitter by motion.
  const head = cellGlyph(frameAt(def, tick, ascii), ascii ? "-" : "─");
  const direction = def.generator?.direction ?? "forward";
  const ease = def.generator?.ease ?? "linear";
  // Same default wake length the rail paints (rail-wake.ts), so a generator
  // without an explicit trail previews the geometry it actually ships.
  const trail = def.generator?.trail ?? RAIL_TRAIL_DEFAULT;
  // Same eased ping-pong phase as the status rail, so the gallery previews
  // the real traversal: decelerate, turn, glide back — no teleport wrap.
  // The shared cell builder keeps preview and rail geometry identical.
  const pos = sweepPhase(tick, inner, true, direction, ease);
  const movingRight = sweepMovingRight(tick, inner, direction);
  // Generators preview the same braille sub-cell wake the status rail paints,
  // so the gallery shows the real motion instead of an approximation. Frame
  // motions keep their authored glyph tiers; the head keeps its own glyph in
  // both cases.
  const flow = !ascii && def.kind === "generator";
  const wake = {
    pos,
    movingRight,
    trailDepth: trail,
    timePhase: phaseAt(tick * (def.generator?.intervalMs ?? 100), 1250),
  };
  const cells = buildSweepCells({ width: inner, pos, movingRight, trailDepth: trail });
  let out = "";
  for (const cell of cells) {
    if (cell.kind === "head") out += head;
    else if (cell.kind === "trail") {
      if (flow) {
        out += wakeGlyphAt(cell.index, wake);
      } else if (!ascii && isBrailleGeometry(def)) {
        out += brailleWakeGlyph(cell.index, pos, (1 - cell.distance / (trail + 1)) ** 2.2, 0);
      } else {
        out += trailGlyph(cell.step, ascii);
      }
    } else out += ascii ? "-" : "─";
  }
  return out;
}

export function motionFrameCount(def: MotionDef): number {
  return framesOf(def).length;
}

/** Toggle a motion id in a favorites list. Order of first add is kept. */
export function toggleFavorite(favorites: readonly string[], id: string): string[] {
  return favorites.includes(id)
    ? favorites.filter((item) => item !== id)
    : [...favorites, id];
}
