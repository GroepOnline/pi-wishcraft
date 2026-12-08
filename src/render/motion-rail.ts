/**
 * motion-rail.ts
 * ---------------------------------------------------------------------------
 * The Signal rail: one terminal row that reports what the agent is doing.
 *
 * It is deliberately a single row — the rail reports state, it never displaces
 * the footer while a response streams. Full-motion idle leases the scheduler's
 * ambient channel and breathes from that tick; reduced and off motion stay a
 * static marker with no consumer. Active work leases the signal channel.
 *
 * Motion model
 * ------------
 * The phase is continuous, not a frame counter: the scheduler hands the
 * renderer an authored tick plus the wall-clock anchor of that tick, and the
 * renderer interpolates in between. So the rail moves at 30 FPS while each
 * motion keeps its authored tempo, and a late frame advances the phase by the
 * time that actually passed instead of jumping a whole cell.
 *
 * Glyphs carry identity (the motion's own frames on the head); the wake is a
 * braille sub-cell curve with a continuous truecolor cooling ramp, so the
 * travel reads as a moving light source rather than a stepped bar.
 * ---------------------------------------------------------------------------
 */

import { DEFAULT_TOKENS } from "../config/tokens.ts";
import { cellDistance, hasWakeAt, wakeGlyphAt } from "./rail-wake.ts";
import {
  cellGlyph,
  createRailPalette,
  headColor,
  paint,
  railCellColor,
  type RailPalette,
} from "./rail-palette.ts";
import {
  renderAsciiSweepRail,
  renderBreathingRail,
  renderCompactRail,
  renderFatBandRail,
  renderIdleRail,
  renderRippleRail,
} from "./rail-gestures.ts";
import { getMotion } from "../motion/catalog.ts";
import {
  frameAt,
  interpTick,
  punchEnvelope,
  sweepMovingRight,
  sweepPhase,
  trailGlyph,
} from "../motion/frames.ts";
import { effectiveIntervalMs } from "../motion/scheduler.ts";
import { RAIL_TRAIL_DEFAULT, phaseAt, trailForSpeed } from "../motion/design.ts";
import { drivePhase } from "../motion/drive.ts";
import type { MotionDef } from "../motion/types.ts";
import type { SignalRuntime } from "../signal/controller.ts";
import type { SignalSpec, WishcraftTokens } from "../config/types.ts";
import { ansiForColorValue, getFgAnsiCode } from "../theme/colors.ts";

/** Undulation period of the wake ripple, in milliseconds. */
const WAKE_RIPPLE_MS = 1250;

function isTerminalEvent(event: SignalRuntime["event"]): boolean {
  return event === "success" || event === "warning" || event === "error";
}

/**
 * Continuous phase for the rail: the authored tick plus sub-tick progress.
 * `lastTickAt` is the wall-clock anchor of the tick (not the frame time), so
 * this is monotone even when frames arrive unevenly. Hand-driven runtimes in
 * tests leave it unset and render exact integer ticks.
 */
export function railPhase(
  runtime: Pick<SignalRuntime, "tick" | "lastTickAt" | "drive" | "driveImpulseAt">,
  intervalMs: number,
  now: number,
): number {
  const subTick = interpTick(runtime.tick, runtime.lastTickAt, now, intervalMs);
  const authored = Math.floor(subTick);
  // The TPS drive moves the phase, never the frame rate: a burst plays the
  // same authored animation faster (plus one decaying kick).
  return runtime.drive
    ? drivePhase(authored, runtime.drive, runtime.driveImpulseAt, now) +
        (subTick - authored) * runtime.drive.speed
    : subTick;
}

/**
 * Render the one-line Signal rail and its activity label.
 *
 * `width` is the available status-line width used to size the rail. ASCII mode
 * uses single-column fallback glyphs and a static marker while idle.
 */
export function renderActivity(
  runtime: SignalRuntime,
  spec: SignalSpec,
  ascii = false,
  width = 80,
  now = Date.now(),
  motionTokens?: Partial<Pick<WishcraftTokens, "text" | "textMuted" | "motionHot" | "motionTrail" | "motionDim">>,
): string {
  const label = runtime.activity || "ready";
  if (spec.indicator === "text") return label;
  if (spec.layout === "operator") {
    return renderOperatorSignal(runtime, ascii, width, now, motionTokens);
  }
  if (!runtime.active || runtime.event === "idle") {
    const compactIdle = ascii || spec.indicator === "orbit" || spec.indicator === "braille";
    if (compactIdle) {
      const dim = getFgAnsiCode("sep");
      const mark = ascii
        ? "."
        : runtime.idleAnimated
          ? ["◌", "○", "◦", "○"][Math.floor(runtime.tick / 12) % 4]
          : "◦";
      return paint(`${mark} ${label}`, dim);
    }
  }
  const track = ascii ? "-" : "─";
  // A footer rail is state indication, not a hero animation. Keep it readable
  // on wide terminals and leave enough room for actual operational segments.
  const activeRailWidth = Math.max(12, Math.min(22, Math.round(width * 0.1)));
  // At rest there is nothing to indicate, and a 22-cell dashed track reads as
  // a progress bar that got stuck.
  const railWidth = runtime.active ? activeRailWidth : Math.min(6, activeRailWidth);
  const def = getMotion(runtime.motionId);
  const direction = def?.generator?.direction === "reverse" ? "reverse" : "forward";
  const ease = def?.generator?.ease ?? "linear";
  if (spec.indicator === "orbit" || spec.indicator === "braille") {
    const frames = ascii
      ? "|/-\\"
      : spec.indicator === "orbit"
        ? "◐◓◑◒"
        : "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
    const hot = getFgAnsiCode("accent");
    return paint(frames[runtime.tick % frames.length]! + " " + label, hot);
  }
  const intervalMs = effectiveIntervalMs({
    channel: runtime.active ? "signal" : "ambient",
    preview: false,
    intervalMs: def?.generator?.intervalMs,
  });
  const phase = railPhase(runtime, intervalMs, now);
  const baseTrail = def?.generator?.trail ?? RAIL_TRAIL_DEFAULT;
  const trailDepth = Math.round(trailForSpeed(baseTrail, runtime.drive?.speed ?? 1));
  // Lantern tie-in: ember/heat heads flicker with layered value noise — a
  // slow breathe plus a fast crackle — so the flame never repeats exactly.
  const lantern = def?.generator?.geometry === "ember" || def?.generator?.geometry === "heat";
  // Ignition punch: every event switch burns brighter for its first half
  // second and settles — state changes land instead of fading in unnoticed.
  const punch = punchEnvelope(now - runtime.startedAt, 220);
  const palette = createRailPalette({ trailDepth, ascii, punch, lantern, now });

  const headFallback = ascii ? "o" : "●";
  const rail = renderRailBody(runtime, ascii, {
    phase, width: railWidth, direction, ease, trailDepth,
    intervalMs, def, palette, headFallback, track,
  });

  const edge = runtime.active ? palette.hot : palette.dim;
  const left = `${spec.caps.leftOpen ?? ""}${spec.separators.left}`;
  const right = `${spec.separators.right}${spec.caps.leftClose ?? ""}`;
  return `${paint(left, edge)}${rail}${paint(right, edge)} ${paint(label, runtime.active ? palette.hot : palette.dim)}`;
}

function renderRailBody(
  runtime: SignalRuntime, ascii: boolean, options: FlowRailOptions,
): string {
  const { phase, width: railWidth, direction, ease, trailDepth,
    intervalMs, def, palette, headFallback, track } = options;
  // ASCII has no gradient to carry the falloff, so glyph tiers do. The
  // truecolor path keeps the motion's own frame glyph on the head and paints
  // the wake as a braille curve.
  const headGlyph = (tick: number, distance: number): string => {
    if (ascii) return distance === 0 ? headFallback : trailGlyph(distance, true);
    return def ? cellGlyph(frameAt(def, tick - Math.round(distance)), headFallback) : headFallback;
  };
  const cellColor = (distance: number): string => railCellColor(distance, palette);

  let rail: string;
  if (!runtime.active) {
    rail = runtime.idleAnimated && !ascii
      ? renderBreathingRail(phase, railWidth, palette.dim, palette.model, palette.hot)
      : renderIdleRail(railWidth, ascii, track, palette.dim);
  } else if (runtime.event === "compact") {
    rail = renderCompactRail(phase, railWidth, ascii, headGlyph, cellColor);
  } else if (runtime.motionId === "fat-band") {
    rail = renderFatBandRail(phase, railWidth, ascii, palette.hot);
  } else if (isTerminalEvent(runtime.event) && !ascii) {
    // ASCII terminals keep the sweep: the ripple glyphs are not ASCII-safe.
    rail = renderRippleRail(phase, railWidth, palette.hot, palette.dim);
  } else if (ascii) {
    rail = renderAsciiSweepRail({
      tick: phase,
      width: railWidth,
      pos: sweepPhase(phase, railWidth, true, direction, ease),
      movingRight: sweepMovingRight(phase, railWidth, direction),
      trailDepth,
      track,
      headGlyph,
      cellColor,
      dim: palette.dim,
    });
  } else {
    rail = renderFlowRail({
      phase,
      width: railWidth,
      direction,
      ease,
      trailDepth,
      intervalMs,
      def,
      palette,
      headFallback,
      track,
    });
  }

  return rail;
}

/**
 * Enterprise default: typography first, causality second, ornament nowhere.
 * The state word is the primary read; the beam only says direction, position
 * and completion. Legacy expressive layouts below remain available opt-in.
 */
function renderOperatorSignal(
  runtime: SignalRuntime,
  ascii: boolean,
  width: number,
  now: number,
  motionTokens: Partial<Pick<WishcraftTokens, "text" | "textMuted" | "motionHot" | "motionTrail" | "motionDim">> = {},
): string {
  const label = runtime.activity || "ready";
  const dim = motionTokens.motionDim ? ansiForColorValue(motionTokens.motionDim) : getFgAnsiCode("sep");
  const trailColor = motionTokens.motionTrail ? ansiForColorValue(motionTokens.motionTrail) : getFgAnsiCode("path");
  const hotColor = runtime.event === "error" || runtime.event === "policy.deny"
    ? ansiForColorValue(DEFAULT_TOKENS.error)
    : runtime.event === "warning"
      ? ansiForColorValue(DEFAULT_TOKENS.warning)
      : runtime.event === "success"
        ? ansiForColorValue(DEFAULT_TOKENS.success)
        : motionTokens.motionHot
          ? ansiForColorValue(motionTokens.motionHot)
          : getFgAnsiCode("accent");
  if (!runtime.active || runtime.event === "idle") {
    const muted = motionTokens.textMuted ? ansiForColorValue(motionTokens.textMuted) : dim;
    return `${paint(label, muted)}  ${paint(ascii ? "....." : "·····", dim)}`;
  }

  const beamWidth = Math.max(10, Math.min(18, Math.round(width * 0.12)));
  const intervalMs = effectiveIntervalMs({
    channel: "signal",
    preview: false,
    intervalMs: getMotion(runtime.motionId)?.generator?.intervalMs,
  });
  const phase = railPhase(runtime, intervalMs, now);
  const span = Math.max(1, beamWidth - 1);
  const pos = Math.floor(phase) % (span * 2);
  const head = pos <= span ? pos : span * 2 - pos;
  const forward = pos <= span;
  const rest = ascii ? "." : "·";
  const track = ascii ? "-" : "─";
  const headGlyph = runtime.event === "policy.deny" || runtime.event === "error"
    ? "!"
    : ascii
      ? forward ? ">" : "<"
      : "╸";
  const cells: string[] = [];
  for (let column = 0; column < beamWidth; column++) {
    const distance = forward ? head - column : column - head;
    if (column === head) cells.push(paint(headGlyph, hotColor));
    else if (distance > 0 && distance <= 4) {
      cells.push(paint(ascii ? "=" : "━", trailColor));
    } else if (distance > 0) cells.push(paint(track, trailColor));
    else cells.push(paint(rest, dim));
  }
  return `${paint(label, runtime.event === "policy.deny" || runtime.event === "error" ? hotColor : motionTokens.text ? ansiForColorValue(motionTokens.text) : "")}  ${cells.join("")}`;
}

interface FlowRailOptions {
  phase: number;
  width: number;
  direction: "forward" | "reverse";
  ease: "linear" | "pulse" | "breathe";
  trailDepth: number;
  intervalMs: number;
  def: MotionDef | undefined;
  palette: RailPalette;
  headFallback: string;
  track: string;
}

/**
 * Truecolor sweep: a travelling head glyph over a braille wake.
 *
 * The head keeps the motion's authored frame glyph (identity); every cell
 * behind it samples the wake curve at half-cell resolution and paints with a
 * continuous cooling colour. One row, two sub-columns, four density levels —
 * enough resolution that the eye reads motion, not cells.
 */
function renderFlowRail(options: FlowRailOptions): string {
  const { phase, width, direction, ease, trailDepth, intervalMs, def, palette } = options;
  const pos = sweepPhase(phase, width, true, direction, ease);
  const movingRight = sweepMovingRight(phase, width, direction);
  const geometry = {
    pos,
    movingRight,
    trailDepth,
    timePhase: phaseAt(phase * intervalMs, WAKE_RIPPLE_MS),
  };
  const head = cellGlyph(
    def ? frameAt(def, phase) : options.headFallback,
    options.headFallback,
  );
  const hot = headColor(palette);
  const out: string[] = [];
  for (let column = 0; column < width; column++) {
    const distance = cellDistance(column, pos, movingRight);
    if (distance > -0.5 && distance <= 0.5) {
      out.push(paint(head, hot));
      continue;
    }
    if (hasWakeAt(column, geometry)) {
      out.push(paint(wakeGlyphAt(column, geometry), railCellColor(Math.max(0.5, distance), palette)));
      continue;
    }
    out.push(paint(options.track, palette.dim));
  }
  return out.join("");
}
