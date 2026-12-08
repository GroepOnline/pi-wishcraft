/**
 * v2 status-line entry (U12 cutover). Composes the single render path:
 * segments render through the per-segment fault-isolated `renderSegment`
 * boundary, the motion rail renders as a first-class layout segment, and
 * lanes flow through `computeLaneLayout` + `paintLayout`. The legacy v1
 * three-lane renderer (src/signal/render.ts) is deleted; rail semantics
 * live on in ./motion-rail.ts.
 *
 * Priority scheme preserves the v1 reading order left -> rail -> right:
 * left segments 10_000-i, rail 5_000, right segments 1_000-i. Under width
 * pressure computeLaneLayout drops the lowest priorities first, so the
 * right lane yields before the rail, and the rail before the left —
 * matching v1's "preserve model/git first, then context/queue" squeeze.
 */

import type {
  ChromeDensity,
  FooterFocus,
  PresetDef,
  SegmentContext,
  SignalSpec,
  StatusLineLayout,
  StatusLineSegmentId,
  StatusLineSeparatorStyle,
  WishcraftTokens,
} from "../config/types.ts";
import { mergeSegmentsWithCustomItems } from "../config/powerline-config.ts";
import { renderSegment } from "../segments/index.ts";
import { getContributedSignalSources } from "../contrib/registry.ts";
import { getSeparator } from "../theme/separators.ts";
import { ansi, ansiForColorValue, colorEnabled, getFgAnsiCode } from "../theme/colors.ts";
import { renderActivity } from "./motion-rail.ts";
import { renderPowerlineV2, type V2Segment } from "./v2-adapter.ts";
import type { SignalRuntime } from "../signal/controller.ts";

export interface StatusLineV2Options {
  separatorStyle: StatusLineSeparatorStyle;
  signal: SignalSpec;
  ascii?: boolean;
  layout?: StatusLineLayout | null;
  disabledSegments?: StatusLineSegmentId[];
  /**
   * Pin the secondary lane to the right edge. It renders on its own row below the
   * editor, so left-packed segments float mid-terminal instead of reading as the
   * status side of the bar.
   */
  rightAlign?: boolean;
  /** Clock reading for the rail. Defaults to the wall clock; tests and the
   * preview lab drive it explicitly so frames are reproducible. */
  now?: number;
  /** Structural motion colors for the operator beam. */
  motionTokens?: Partial<Pick<WishcraftTokens, "text" | "textMuted" | "motionHot" | "motionTrail" | "motionDim">>;
  /** Status-line spacing density. Compact keeps glyph separators tight;
   * spacious creates a measured lane rhythm. */
  density?: ChromeDensity;
  focus?: FooterFocus;
  /** Terminal width used for adaptive segment degradation. */
  width?: number;
}

const ANSI_CONTROL_RE =
  /\x1B(?:\][^\x07]*(?:\u0007|\x1B\\)|\[[0-?]*[ -/]*[@-~]|[@-_])|\x9B[0-?]*[ -/]*[@-~]|\x9D[^\x07]*(?:\u0007|\x1B\\)/g;

function contributedTexts(ctx: SegmentContext): string[] {
  const out: string[] = [];
  for (const src of getContributedSignalSources()) {
    try {
      const raw = src.render?.(ctx);
      if (!raw || typeof raw !== "string") continue;
      const content = raw.trim();
      if (!content.replace(ANSI_CONTROL_RE, "").trim()) continue;
      // ponytail: fault-isolated — a throwing or empty source never takes the line down
      out.push(content);
    } catch {
      // skip failing contribution
    }
  }
  return out;
}

function styledSeparator(
  separator: string,
  density: ChromeDensity = "medium",
  tokenColor?: string,
): string {
  const color = tokenColor ? ansiForColorValue(tokenColor) : getFgAnsiCode("sep");
  const reset = colorEnabled() ? ansi.reset : "";
  // Some separator definitions carry their own whitespace. Normalize first so
  // pipe/dot/ascii do not become double-spaced fragments while powerline glyphs
  // keep their designed tight join.
  const glyph = separator.trim();
  if (glyph.length === 0) {
    return " ".repeat(density === "spacious" ? 3 : density === "compact" ? 1 : 2);
  }
  const padding = density === "spacious" ? "  " : density === "compact" ? "" : " ";
  return `${padding}${color}${glyph}${reset}${padding}`;
}

/**
 * Drop priority reflects operational value, not lane position. Context, git
 * and cost are critical operator state; decorative or purely informational
 * counters yield first. Ordering inside a zone still comes from the preset.
 */
const SEGMENT_DROP_PRIORITY: Partial<Record<StatusLineSegmentId, number>> = {
  model: 10_000,
  context_pct: 9_700,
  git: 9_400,
  cost: 9_100,
  path: 8_800,
  shell_mode: 8_600,
  thinking: 8_400,
  tps: 8_200,
  queue: 7_900,
  subagents: 7_600,
  token_total: 7_300,
  token_in: 7_000,
  token_out: 6_900,
  cache_read: 6_800,
  cache_write: 6_700,
  budget: 6_600,
  session: 6_200,
  context_total: 6_000,
  hostname: 5_600,
  time_spent: 5_400,
  open_ports: 5_300,
  time: 5_200,
  extension_statuses: 4_800,
};

function dropPriority(id: StatusLineSegmentId, fallback: number): number {
  return SEGMENT_DROP_PRIORITY[id] ?? fallback;
}

export interface StatusLineParts {
  segments: V2Segment[];
  primary: string[];
  /** Right side of the top row, pinned to the edge instead of trailing `primary`. */
  right: string[];
  secondary: string[];
}

/**
 * Segment side of the status line — everything except the motion rail.
 * Cached by the renderer between painted frames so a rail-only tick can
 * recompose without re-running every segment renderer.
 */
export function buildStatusLineParts(
  ctx: SegmentContext,
  preset: PresetDef,
  options: StatusLineV2Options,
): StatusLineParts {
  const merged = mergeSegmentsWithCustomItems(
    preset,
    ctx.effectiveCustomItems,
    {
      layout: options.layout ?? null,
      disabledSegments: options.disabledSegments ?? [],
    },
  );

  const segments: V2Segment[] = [];
  const primary: string[] = [];
  const right: string[] = [];

  const contextFor = (id: StatusLineSegmentId): SegmentContext => {
    if (id !== "context_pct" || ctx.options?.context?.format !== "adaptive") return ctx;
    const format = (options.width ?? 120) >= 80 ? "full" : "percent";
    return {
      ...ctx,
      options: {
        ...ctx.options,
        context: { ...ctx.options.context, format },
      },
    };
  };

  const pushSegment = (id: StatusLineSegmentId, priority: number): void => {
    try {
      const rendered = renderSegment(id, contextFor(id));
      if (!rendered.visible || !rendered.content) return;
      segments.push({ id, text: rendered.content, priority });
      primary.push(id);
    } catch {
      // renderSegment is the established per-segment error boundary; a
      // throwing segment never blanks the line.
    }
  };

  merged.leftSegments.forEach((id, i) => pushSegment(id, dropPriority(id, 6_000 - i)));

  // Slot for the motion rail — composeStatusLine fills it with the live text.
  segments.push({ id: "signal", text: "", priority: 5_000 });
  primary.push("signal");

  // Right-lane ids travel separately from `primary` so the layout can pin them to
  // the right edge; pushing them into `primary` is what made the bar a single
  // growing line.
  merged.rightSegments.forEach((id, i) => {
    try {
      const rendered = renderSegment(id, contextFor(id));
      if (!rendered.visible || !rendered.content) return;
      segments.push({ id, text: rendered.content, priority: dropPriority(id, 3_000 - i) });
      right.push(id);
    } catch {
      // Same per-segment fault boundary as the other lanes.
    }
  });
  contributedTexts(ctx).forEach((text, i) => {
    const id = `contrib:${i}`;
    segments.push({ id, text, priority: 900 - i });
    primary.push(id);
  });

  const secondary: string[] = [];
  merged.secondarySegments.forEach((id, i) => {
    try {
      const rendered = renderSegment(id, contextFor(id));
      if (!rendered.visible || !rendered.content) return;
      segments.push({ id, text: rendered.content, priority: 500 - i });
      secondary.push(id);
    } catch {
      // Keep secondary segments behind the same fault boundary as primary.
    }
  });

  return { segments, primary, right, secondary };
}

/** Pure assembly: cached parts + fresh rail text → painted strings. */
export function composeStatusLine(
  parts: StatusLineParts,
  rail: string,
  width: number,
  options: StatusLineV2Options,
): { topContent: string; secondaryContent: string } {
  const segments = parts.segments.map((seg) =>
    seg.id === "signal" ? { ...seg, text: rail } : seg,
  );
  const separatorGlyph = getSeparator(options.separatorStyle, options.ascii === true).left;
  return renderPowerlineV2(segments, width, {
    primary: parts.primary,
    right: parts.right,
    secondary: parts.secondary,
    separator: styledSeparator(separatorGlyph, options.density, options.motionTokens?.textMuted),
    // Default on: the right lane is the status side of the bar.
    rightAlign: options.rightAlign !== false,
    ...(options.focus && { focus: options.focus }),
  });
}

export function renderStatusLineV2(
  ctx: SegmentContext,
  preset: PresetDef,
  runtime: SignalRuntime,
  width: number,
  options: StatusLineV2Options,
): { topContent: string; secondaryContent: string } {
  const parts = buildStatusLineParts(ctx, preset, options.width === undefined ? { ...options, width } : options);
  const rail = renderActivity(runtime, options.signal, options.ascii, width, options.now, options.motionTokens);
  return composeStatusLine(parts, rail, width, options);
}
