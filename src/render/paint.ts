// Cheap paint assembly. Consumes a layout and produces terminal-ready
// strings. No fs, no git, no theme reload — those are upstream of layout.

import { visibleWidth } from "@earendil-works/pi-tui";

import { coalesceSgr } from "./sgr.ts";

export interface PaintedLane {
  id: string;
  text: string;
  bg: string;
  fg: string;
}

export interface PaintedLayout {
  primary: PaintedLane[];
  secondary: PaintedLane[];
  dropped: PaintedLane[];
  widthClass: "small" | "medium" | "wide";
  primaryRowCount?: number;
  secondaryRowCount?: number;
  /** Width the top row is aligned against (right alignment). */
  alignWidth?: number;
  /** How many top-row segments belong to the right lane. */
  rightCount?: number;
}

const RESET = "\x1b[0m";

export function paintLane(lane: PaintedLane): string {
  return `${lane.bg}${lane.fg}${lane.text}${RESET}`;
}

export function paintLayout(layout: PaintedLayout, separator: string): string {
  const rows = layout.primaryRowCount ?? 1;
  const sepPad = " ".repeat(visibleWidth(separator));
  // Right alignment turns the unused tail of the top row into one gap, so the
  // right lane sits on the edge instead of trailing the left lane. The pad is
  // measured from the painted strings, so the separator is never counted twice.
  const laneBreak = layout.primary.length - (layout.rightCount ?? 0);
  const laneWidth = (lanes: PaintedLane[]): number =>
    lanes.reduce((sum, lane, i) => {
      const w = Math.max(
        ...lane.text.split("\n").map((line) => visibleWidth(line)),
      );
      return sum + (i === 0 ? w : visibleWidth(separator) + w);
    }, 0);
  const rightPadWidth =
    (layout.alignWidth ?? 0) > 0 && laneBreak > 0 && laneBreak < layout.primary.length
      ? Math.max(
          0,
          layout.alignWidth! -
            laneWidth(layout.primary.slice(0, laneBreak)) -
            visibleWidth(separator) -
            laneWidth(layout.primary.slice(laneBreak)),
        )
      : 0;
  // A pinned right lane is a separate zone. Use the reserved separator width as
  // whitespace instead of leaving a glyph stranded at the left edge of the gap.
  const zonePad =
    rightPadWidth > 0 || ((layout.alignWidth ?? 0) > 0 && laneBreak > 0 && laneBreak < layout.primary.length)
      ? " ".repeat(visibleWidth(separator) + rightPadWidth)
      : "";
  const out: string[] = [];
  for (let r = 0; r < rows; r++) {
    const rowOut: string[] = [];
    for (let i = 0; i < layout.primary.length; i++) {
      const zoneBreak = i === laneBreak && r === 0 && zonePad.length > 0;
      if (i > 0 && r === 0 && !zoneBreak) rowOut.push(separator);
      if (i > 0 && r > 0) rowOut.push(sepPad);
      if (zoneBreak) rowOut.push(zonePad);
      rowOut.push(paintLaneRow(layout.primary[i]!, r));
    }
    // One coalescing pass per row: a per-cell rail writes the same colour 20
    // times, and this is the last point where the string is still ours.
    out.push(coalesceSgr(rowOut.join("")));
  }
  return out.join("\n");
}

export function paintSecondary(layout: PaintedLayout, separator: string): string {
  const rows = layout.secondaryRowCount ?? 1;
  const sepPad = " ".repeat(visibleWidth(separator));
  const out: string[] = [];
  for (let r = 0; r < rows; r++) {
    const rowOut: string[] = [];
    for (let i = 0; i < layout.secondary.length; i++) {
      if (i > 0 && r === 0) rowOut.push(separator);
      if (i > 0 && r > 0) rowOut.push(sepPad);
      rowOut.push(paintLaneRow(layout.secondary[i]!, r));
    }
    out.push(coalesceSgr(rowOut.join("")));
  }
  return out.join("\n");
}

function paintLaneRow(lane: PaintedLane, row: number): string {
  const lines = lane.text.split("\n");
  const line = lines[row] ?? "";
  return `${lane.bg}${lane.fg}${line}${RESET}`;
}
