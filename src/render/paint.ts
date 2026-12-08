// Cheap paint assembly. Consumes a layout and produces terminal-ready
// strings. No fs, no git, no theme reload — those are upstream of layout.

import { visibleWidth } from "@earendil-works/pi-tui";

import { coalesceSgr } from "./sgr.ts";

export interface PaintedLane {
  id: string;
  text: string;
  bg: string;
  fg: string;
  lineWidths?: number[];
}

export interface PaintedLayout {
  primary: PaintedLane[];
  secondary: PaintedLane[];
  dropped: PaintedLane[];
  widthClass: "small" | "medium" | "wide";
  primaryRowCount?: number;
  secondaryRowCount?: number;
  /** Gap before the pinned right lane, including any boundary separator. */
  rightPad?: number | undefined;
  separatorWidth?: number;
  /** How many top-row segments belong to the right lane. */
  rightCount?: number;
}

const RESET = "\x1b[0m";

export function paintLane(lane: PaintedLane): string {
  return `${lane.bg}${lane.fg}${lane.text}${RESET}`;
}

export function paintLayout(layout: PaintedLayout, separator: string): string {
  const rows = layout.primaryRowCount ?? 1;
  const sepPad = " ".repeat(layout.separatorWidth ?? visibleWidth(separator));
  const laneBreak = layout.primary.length - (layout.rightCount ?? 0);
  const zonePad = layout.rightPad === undefined ? undefined : " ".repeat(layout.rightPad);
  const slots = layout.primary.map((lane) => {
    const lines = lane.text.split("\n");
    if (rows === 1) return { lane, lines, lineWidths: [], width: 0 };
    const lineWidths = lane.lineWidths ?? lines.map((line) => visibleWidth(line));
    const width = lineWidths.reduce((max, cells) => Math.max(max, cells), 0);
    return { lane, lines, lineWidths, width };
  });
  const out: string[] = [];
  for (let r = 0; r < rows; r++) {
    const rowOut: string[] = [];
    for (const [i, { lane, lines, lineWidths, width }] of slots.entries()) {
      if (i === laneBreak && zonePad !== undefined) rowOut.push(zonePad);
      else if (i > 0) rowOut.push(r === 0 ? separator : sepPad);
      rowOut.push(paintLane({ ...lane, text: lines[r] ?? "" }));
      if (i < slots.length - 1 || zonePad !== undefined) {
        rowOut.push(" ".repeat(width - (lineWidths[r] ?? 0)));
      }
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
