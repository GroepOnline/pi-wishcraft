// Pure layout for the v2 powerline. No fs, no git, no theme reload.
// ponytail: this is a refactor target. The legacy getResponsiveLayout stays
// in place until U12 cutover; the v2 entry point is the only public surface
// for the new pipeline. Width classes follow the existing renderer
// (status-line-renderers.ts): small <=72, medium <120, wide otherwise.

import { visibleWidth } from "@earendil-works/pi-tui";
import type { FooterFocus } from "../config/types.ts";

export type WidthClass = "small" | "medium" | "wide";

/** Ceiling on the share of the top row the right lane may reserve. */
const RIGHT_LANE_MAX_SHARE: Record<FooterFocus, number> = {
  balanced: 0.45,
  workspace: 0.33,
  telemetry: 0.65,
};

export interface LayoutSegment {
  id: string;
  text: string;
  priority: number;
  /**
   * Optional visual height (rows). When > 1 the segment's `text` is split
   * on `\n` and rendered across that many rows; other segments on the same
   * lane pad empty rows below their content. The lane's rowCount is the
   * max height across its rendered segments, so a tall rail creates a
   * 3-row block beneath the rest of the line without disturbing their
   * own row(s).
   */
  height?: number;
}

export interface LayoutConfig {
  primary: string[];
  /**
   * Right side of the top row (tokens, cost, context, time). Kept apart from
   * `primary` so it can be pinned to the right edge instead of growing out of
   * the left lane, and apart from `secondary`, which is the row below the
   * editor.
   */
  right?: string[];
  secondary: string[];
  separator: string;
  maxWidth: number;
  /**
   * Pin the last secondary segment to the right edge (cap - 1). The status bar is
   * read at both ends: model/path/git on the left, tokens/cost/context/time on
   * the right. Without this the right lane is left-packed and has to grow toward
   * the right edge one segment at a time.
   */
  rightAlign?: boolean;
  focus?: FooterFocus;
}

export interface LayoutResult {
  primary: LayoutSegment[];
  secondary: LayoutSegment[];
  dropped: LayoutSegment[];
  widthClass: WidthClass;
  /** Max visual row count across rendered primary segments (>=1). */
  primaryRowCount: number;
  /** Max visual row count across rendered secondary segments (>=1). */
  secondaryRowCount: number;
  /** Spaces inserted before the first right-lane segment to reach the right edge. */
  rightPad: number | undefined;
  separatorWidth: number;
  primaryLineWidths: number[][];
  /** How many of the painted top-row segments belong to the right lane. */
  rightCount: number;
}

function widthClassFor(width: number): WidthClass {
  // Canonical proof widths are 56/72/80/100/120. The renderer treats anything
  // below or at 72 as narrow, 73-119 as standard terminal width, and 120+ as wide.
  if (width <= 72) return "small";
  if (width < 120) return "medium";
  return "wide";
}

/** Segment id of the animated Signal rail inside the primary lane. */
const RAIL_ID = "signal";

/** Below this many cells left for everything else, the rail stops reserving. */
const RAIL_MIN_REMAINDER = 28;

function measureSegment(segment: LayoutSegment) {
  const lines = segment.text.split("\n");
  const lineWidths = lines.map((line) => visibleWidth(line));
  const width = lineWidths.reduce((max, cells) => Math.max(max, cells), 0);
  const height = segment.height && segment.height > 1
    ? segment.height
    : Math.max(1, lines.filter((line) => line.length > 0).length);
  return { width, height, lineWidths };
}

function laneFor(
  seg: LayoutSegment,
  config: LayoutConfig,
): "primary" | "right" | "secondary" | null {
  if (config.primary.includes(seg.id)) return "primary";
  if (config.right?.includes(seg.id)) return "right";
  if (config.secondary.includes(seg.id)) return "secondary";
  return null;
}

export function computeLaneLayout(
  segments: LayoutSegment[],
  width: number,
  config: LayoutConfig,
): LayoutResult {
  const cap = Math.max(0, Math.min(width, config.maxWidth));
  const separatorWidth = visibleWidth(config.separator);
  const dropped: LayoutSegment[] = [];
  const measurements = new Map(segments.map((seg) => [seg, measureSegment(seg)]));
  const lanes = new Map(segments.map((seg) => [seg, laneFor(seg, config)]));
  const laneWidth = (seg: LayoutSegment): number => measurements.get(seg)!.width;
  const addedWidth = (used: number, seg: LayoutSegment): number =>
    used === 0 ? laneWidth(seg) : separatorWidth + laneWidth(seg);
  const candidates = segments.filter((seg) => {
    if (lanes.get(seg) && laneWidth(seg) > 0) return true;
    dropped.push(seg);
    return false;
  });

  // The rail is a stable center-zone element. It is reserved before either side
  // competes, but yields when reserving it would leave no useful left zone.
  const rail = candidates.find((seg) => seg.id === RAIL_ID && lanes.get(seg) === "primary");
  const railWidth = rail ? laneWidth(rail) : 0;
  const reserveRail = railWidth > 0 && cap - (railWidth + separatorWidth) >= RAIL_MIN_REMAINDER;

  // The right lane has a stable maximum share, but it does not get priority
  // over the left lane by construction. All top-row segments compete in one
  // priority order inside that zone contract: model/path/git can displace
  // counters, and high-priority operational state can survive chrome.
  const hasPrimary = reserveRail || candidates.some(
    (seg) => seg !== rail && lanes.get(seg) === "primary" && laneWidth(seg) <= cap,
  );
  const rightMax = hasPrimary ? Math.floor(cap * RIGHT_LANE_MAX_SHARE[config.focus ?? "balanced"]) : cap;
  const right: LayoutSegment[] = [];
  const primary: LayoutSegment[] = [];
  let rightUsed = 0;
  let primaryUsed = 0;
  if (rail && reserveRail) {
    primary.push(rail);
    primaryUsed = railWidth;
  } else if (rail) dropped.push(rail);

  const topCandidates = candidates
    .filter((seg) => seg !== rail && (lanes.get(seg) === "primary" || lanes.get(seg) === "right"))
    .sort((a, b) => b.priority - a.priority);
  for (const seg of topCandidates) {
    const lane = lanes.get(seg);
    const nextPrimary = lane === "primary" ? primaryUsed + addedWidth(primaryUsed, seg) : primaryUsed;
    const nextRight = lane === "right" ? rightUsed + addedWidth(rightUsed, seg) : rightUsed;
    const boundaryWidth = nextPrimary > 0 && nextRight > 0 ? separatorWidth : 0;
    if (nextRight > rightMax || nextPrimary + nextRight + boundaryWidth > cap) {
      dropped.push(seg);
    } else if (lane === "primary") {
      primary.push(seg);
      primaryUsed = nextPrimary;
    } else {
      right.push(seg);
      rightUsed = nextRight;
    }
  }

  const secondary: LayoutSegment[] = [];
  let secondaryUsed = 0;
  const secondaryCandidates = candidates
    .filter((seg) => lanes.get(seg) === "secondary")
    .sort((a, b) => b.priority - a.priority);
  for (const seg of secondaryCandidates) {
    const added = addedWidth(secondaryUsed, seg);
    if (secondaryUsed + added <= cap) {
      secondary.push(seg);
      secondaryUsed += added;
    } else {
      dropped.push(seg);
    }
  }

  // Painted order remains the operator-configured reading order. Priority only
  // decides what survives width pressure; it must not scramble stable zones.
  const primaryOrder = new Map(config.primary.map((id, i) => [id, i]));
  primary.sort((a, b) => (primaryOrder.get(a.id) ?? 0) - (primaryOrder.get(b.id) ?? 0));
  const secondaryOrder = new Map(config.secondary.map((id, i) => [id, i]));
  secondary.sort((a, b) => (secondaryOrder.get(a.id) ?? 0) - (secondaryOrder.get(b.id) ?? 0));
  const rightOrder = new Map((config.right ?? []).map((id, i) => [id, i]));
  right.sort((a, b) => (rightOrder.get(a.id) ?? 0) - (rightOrder.get(b.id) ?? 0));

  const rightPad =
    config.rightAlign === true && right.length > 0
      ? cap - primaryUsed - rightUsed
      : undefined;

  const topRow = [...primary, ...right];
  const primaryRowCount = topRow.reduce((m, s) => Math.max(m, measurements.get(s)!.height), 1);
  const secondaryRowCount = secondary.reduce((m, s) => Math.max(m, measurements.get(s)!.height), 1);

  return {
    primary: topRow,
    secondary,
    dropped,
    widthClass: widthClassFor(width),
    primaryRowCount,
    secondaryRowCount,
    rightPad,
    separatorWidth,
    primaryLineWidths: topRow.map((seg) => measurements.get(seg)!.lineWidths),
    rightCount: right.length,
  };
}
