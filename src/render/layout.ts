// Pure layout for the v2 powerline. No fs, no git, no theme reload.
// ponytail: this is a refactor target. The legacy getResponsiveLayout stays
// in place until U12 cutover; the v2 entry point is the only public surface
// for the new pipeline. Width classes follow the existing renderer
// (status-line-renderers.ts): small <=72, medium <120, wide otherwise.

import { visibleWidth } from "@earendil-works/pi-tui";

export type WidthClass = "small" | "medium" | "wide";

/** Ceiling on the share of the top row the right lane may reserve. */
const RIGHT_LANE_MAX_SHARE = 0.45;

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
  rightPad: number;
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

function segmentLineWidth(seg: LayoutSegment): number {
  let max = 0;
  for (const line of seg.text.split("\n")) {
    const w = visibleWidth(line);
    if (w > max) max = w;
  }
  return max;
}

function segmentHeight(seg: LayoutSegment): number {
  if (seg.height && seg.height > 1) return seg.height;
  // ponytail: derive from text so a 3-line rail without an explicit
  // height still renders as 3 rows. Trailing empty lines are noise from
  // upstream trims — don't promote them to extra rows.
  const nonEmpty = seg.text.split("\n").filter((line) => line.length > 0);
  return Math.max(1, nonEmpty.length);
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
  const laneWidth = (seg: LayoutSegment): number => segmentLineWidth(seg);
  const addedWidth = (used: number, seg: LayoutSegment): number =>
    used === 0 ? laneWidth(seg) : separatorWidth + laneWidth(seg);

  const laneOf = (seg: LayoutSegment): "primary" | "right" | "secondary" | null =>
    laneFor(seg, config);
  const candidates = segments.filter((seg) => laneOf(seg) !== null && laneWidth(seg) > 0);
  dropped.push(...segments.filter((seg) => !candidates.includes(seg)));

  // The rail is a stable center-zone element. It is reserved before either side
  // competes, but yields when reserving it would leave no useful left zone.
  const rail = candidates.find((seg) => seg.id === RAIL_ID && laneOf(seg) === "primary");
  const railWidth = rail ? laneWidth(rail) : 0;
  const reserveRail =
    railWidth > 0 && cap - (railWidth + separatorWidth) >= RAIL_MIN_REMAINDER
      ? railWidth + separatorWidth
      : 0;

  // The right lane has a stable maximum share, but it does not get priority
  // over the left lane by construction. All top-row segments compete in one
  // priority order inside that zone contract: model/path/git can displace
  // counters, and high-priority operational state can survive chrome.
  const rightMax = Math.floor(cap * RIGHT_LANE_MAX_SHARE);
  const right: LayoutSegment[] = [];
  const primary: LayoutSegment[] = [];
  let rightUsed = 0;
  let primaryUsed = 0;
  if (rail && reserveRail > 0) primary.push(rail);
  else if (rail) dropped.push(rail);

  const topCandidates = candidates
    .filter((seg) => seg !== rail && (laneOf(seg) === "primary" || laneOf(seg) === "right"))
    .sort((a, b) => b.priority - a.priority);
  for (const seg of topCandidates) {
    const lane = laneOf(seg);
    const widthInLane = addedWidth(lane === "primary" ? primaryUsed : rightUsed, seg);
    if (lane === "right" && rightUsed + widthInLane > rightMax) {
      dropped.push(seg);
      continue;
    }
    const boundaryWidth = rightUsed > 0 ? separatorWidth : 0;
    const firstRightBoundary = lane === "right" && rightUsed === 0 ? separatorWidth : 0;
    const totalUsed = reserveRail + primaryUsed + rightUsed + boundaryWidth;
    if (totalUsed + widthInLane + firstRightBoundary > cap) {
      dropped.push(seg);
      continue;
    }
    if (lane === "primary") {
      primary.push(seg);
      primaryUsed += widthInLane;
    } else if (lane === "right") {
      right.push(seg);
      rightUsed += widthInLane;
    } else {
      dropped.push(seg);
    }
  }

  const secondary: LayoutSegment[] = [];
  let secondaryUsed = 0;
  const secondaryCandidates = candidates
    .filter((seg) => laneOf(seg) === "secondary")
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
      ? Math.max(0, cap - primaryUsed - reserveRail - rightUsed)
      : 0;

  const topRow = [...primary, ...right];
  const primaryRowCount = topRow.reduce((m, s) => Math.max(m, segmentHeight(s)), 1);
  const secondaryRowCount = secondary.reduce((m, s) => Math.max(m, segmentHeight(s)), 1);

  return {
    primary: topRow,
    secondary,
    dropped,
    widthClass: widthClassFor(width),
    primaryRowCount,
    secondaryRowCount,
    rightPad,
    rightCount: right.length,
  };
}
