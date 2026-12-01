// Pure layout for the v2 powerline. No fs, no git, no theme reload.
// ponytail: this is a refactor target. The legacy getResponsiveLayout stays
// in place until U12 cutover; the v2 entry point is the only public surface
// for the new pipeline. Width classes follow the existing renderer
// (status-line-renderers.ts): small <60, medium <120, wide otherwise.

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
  if (width < 60) return "small";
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
  const primary: LayoutSegment[] = [];
  const right: LayoutSegment[] = [];
  const secondary: LayoutSegment[] = [];
  const dropped: LayoutSegment[] = [];
  // Sort by priority desc once; then assign by lane membership and width.
  const sorted = [...segments].sort((a, b) => b.priority - a.priority);

  // The Signal rail is the product's signature element, so it gets a reserved
  // slot instead of competing with the left lane: without this, a long model
  // name or session title drops the rail at ordinary widths while low-priority
  // right-lane counters still render (their lane has its own budget).
  const rail = sorted.find(
    (seg) => seg.id === RAIL_ID && laneFor(seg, config) === "primary",
  );
  const railWidth = rail ? segmentLineWidth(rail) : 0;
  const reservedRail =
    railWidth > 0 && cap - (railWidth + separatorWidth) >= RAIL_MIN_REMAINDER
      ? railWidth + separatorWidth
      : 0;
  // The right lane is the status side of the bar, so it gets a reserved share of
  // the top row instead of the leftovers of a long branch name. Capped so it can
  // never crowd the left lane out on a narrow terminal.
  const rightIds = config.right ?? [];
  const rightNatural = rightIds.reduce((sum, id) => {
    const seg = segments.find((candidate) => candidate.id === id);
    const w = seg ? segmentLineWidth(seg) : 0;
    return w > 0 ? sum + (sum === 0 ? w : separatorWidth + w) : sum;
  }, 0);
  const rightReserve = config.rightAlign === true && rightNatural > 0
    ? Math.min(rightNatural, Math.floor(cap * RIGHT_LANE_MAX_SHARE))
    : 0;
  const primaryCap = Math.max(0, cap - reservedRail - rightReserve);

  let primaryUsed = 0;
  let rightUsed = 0;
  let secondaryUsed = 0;
  for (const seg of sorted) {
    const lane = laneFor(seg, config);
    if (lane === null) {
      dropped.push(seg);
      continue;
    }
    if (segmentLineWidth(seg) === 0) {
      dropped.push(seg);
      continue;
    }
    if (seg === rail && reservedRail > 0) {
      primary.push(seg);
      continue;
    }
    const w = segmentLineWidth(seg);
    // Each lane owns its own budget: a primary segment must not push a
    // secondary segment off the line. The right lane shares the top row with the
    // primary lane, so it spends what is left of that row after the rails and the
    // separators already used there. Separator width is charged only when a
    // segment follows another in the same lane. The primary budget excludes the
    // reserved rail slot so the line never overflows the terminal.
    const used =
      lane === "primary"
        ? primaryUsed
        : lane === "right"
          ? primaryUsed + rightUsed
          : secondaryUsed;
    // The right lane shares the top row but not the primary budget: it may use
    // everything the rail does not reserve.
    const laneCap =
      lane === "secondary" ? cap : lane === "right" ? cap - reservedRail : primaryCap;
    const addedWidth =
      lane === "right" && rightUsed > 0
        ? separatorWidth + w
        : used === 0
          ? w
          : separatorWidth + w;
    if (used + addedWidth > laneCap) {
      dropped.push(seg);
      continue;
    }
    if (lane === "primary") {
      primary.push(seg);
      primaryUsed += addedWidth;
    } else if (lane === "right") {
      right.push(seg);
      rightUsed += addedWidth;
    } else {
      secondary.push(seg);
      secondaryUsed += addedWidth;
    }
  }

  // Honor the original primary/secondary order in the config so callers
  // expect model->context->git->queue rather than priority-sorted.
  const primaryOrder = new Map(config.primary.map((id, i) => [id, i]));
  primary.sort((a, b) => (primaryOrder.get(a.id) ?? 0) - (primaryOrder.get(b.id) ?? 0));
  const secondaryOrder = new Map(config.secondary.map((id, i) => [id, i]));
  secondary.sort((a, b) => (secondaryOrder.get(a.id) ?? 0) - (secondaryOrder.get(b.id) ?? 0));
  const rightOrder = new Map((config.right ?? []).map((id, i) => [id, i]));
  right.sort((a, b) => (rightOrder.get(a.id) ?? 0) - (rightOrder.get(b.id) ?? 0));

  // Right alignment pins the right lane to the edge of the top row: the space the
  // left lane did not use becomes one gap. Negative padding is never an option.
  const rightPad =
    config.rightAlign === true && right.length > 0
      // rightUsed already carries the separator it needed.
      ? Math.max(0, cap - primaryUsed - rightUsed)
      : 0;

  const topRow = [...primary, ...right];
  const primaryRowCount = topRow.reduce(
    (m, s) => Math.max(m, segmentHeight(s)),
    1,
  );
  const secondaryRowCount = secondary.reduce(
    (m, s) => Math.max(m, segmentHeight(s)),
    1,
  );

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
