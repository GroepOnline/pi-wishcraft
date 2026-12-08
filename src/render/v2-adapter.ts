// v2 render adapter: wires the pure layout + paint into a top/secondary
// string pair matching the shape that status-line-renderers.ts consumers
// (renderPowerlinePrimaryLines / renderPowerlineSecondaryLines) already
// expect. This is the U12 cutover entry point. v1 paths remain in place
// until a follow-up PR deletes them after live-golden verification.
//
// ponytail: this is a delegating adapter, not a replacement. The
// status-line-renderers.ts consumers stay on v1 until v2 is exercised
// against real presets; the adapter exists so consumers can opt in via a
// single import swap once that is done.

import type { FooterFocus } from "../config/types.ts";
import { computeLaneLayout, type LayoutSegment, type WidthClass } from "./layout.ts";
import { paintLayout, paintSecondary, type PaintedLane } from "./paint.ts";

export interface V2Segment extends LayoutSegment {}

export interface V2LaneConfig {
  primary: string[];
  /** Right side of the top row; pinned to the edge when `rightAlign` is set. */
  right?: string[];
  secondary: string[];
  /** Separator between painted lanes; styled separators carry ANSI. */
  separator?: string;
  /** Pin the top row’s right lane to the edge of the terminal. */
  rightAlign?: boolean;
  focus?: FooterFocus;
}

export interface V2RenderResult {
  topContent: string;
  secondaryContent: string;
  dropped: LayoutSegment[];
  widthClass: WidthClass;
}

const SEPARATOR = " | ";

function toPainted(seg: LayoutSegment): PaintedLane {
  return {
    id: seg.id,
    text: seg.text,
    bg: "",
    fg: "",
  };
}

export function renderPowerlineV2(
  segments: V2Segment[],
  width: number,
  config: V2LaneConfig,
): V2RenderResult {
  const separator = config.separator ?? SEPARATOR;
  const layout = computeLaneLayout(segments, width, {
    primary: config.primary,
    right: config.right ?? [],
    secondary: config.secondary,
    separator,
    maxWidth: width,
    ...(config.focus && { focus: config.focus }),
    ...(config.rightAlign === true ? { rightAlign: true } : {}),
  });

  const painted = {
    primary: layout.primary.map((segment, index) => ({
      ...toPainted(segment),
      lineWidths: layout.primaryLineWidths[index]!,
    })),
    secondary: layout.secondary.map(toPainted),
    dropped: [] as PaintedLane[],
    widthClass: layout.widthClass,
    primaryRowCount: layout.primaryRowCount,
    secondaryRowCount: layout.secondaryRowCount,
    rightCount: layout.rightCount,
    rightPad: layout.rightPad,
    separatorWidth: layout.separatorWidth,
  };

  return {
    topContent: paintLayout(painted, separator),
    secondaryContent: paintSecondary(painted, separator),
    dropped: layout.dropped,
    widthClass: layout.widthClass,
  };
}
