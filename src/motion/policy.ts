/**
 * policy.ts
 * ---------------------------------------------------------------------------
 * Accessibility and performance policy for motion. Pure functions: the
 * scheduler asks which channels may run, how fast, and whether a frame is
 * worth painting at all.
 * ---------------------------------------------------------------------------
 */

import { CADENCE_MS, CHANNEL_MATRIX, PREVIEW_INTERVAL_MS } from "./catalog.ts";
import { FRAME_MS } from "./design.ts";
import type { MotionChannel, MotionDef, MotionEvent, MotionLevel, MotionPolicy, MotionSettings, MotionToggles } from "./types.ts";
import { DEFAULT_MOTION_POLICY } from "./types.ts";
import { isRecord } from "../config/primitives.ts";
import { colorEnabled } from "../theme/colors.ts";

const CHANNEL_TOGGLE: Record<MotionChannel, keyof MotionToggles> = {
  workingGlyph: "state",
  signal: "signal",
  deckTransient: "transitions",
  panelIndicator: "state",
  borderEmphasis: "transitions",
  ambient: "ambient",
};

/**
 * Channels an event is allowed to drive under the current policy.
 *
 * - screen-reader mode and level "off" allow nothing
 * - "functional" keeps only the channels that report state
 * - "reduced" drops continuous sweeps and decorative ambient
 * - a reduced-motion host preference behaves like "reduced" unless the user
 *   explicitly asked for full motion
 */
export function allowedChannels(
  event: MotionEvent,
  policy: MotionPolicy,
): MotionChannel[] {
  return CHANNEL_MATRIX[event].filter((channel) => channelAllowed(channel, policy));
}

/**
 * Whether one channel may run at all: the a11y filter plus the user's toggles.
 * Consumers that are not driven by a motion definition — the welcome overlay's
 * boot reveal, for one — check this directly so a screen reader or `level: off`
 * is honoured instead of silently animating.
 */
export function channelAllowed(
  channel: MotionChannel,
  policy: MotionPolicy,
): boolean {
  if (policy.screenReader || policy.level === "off") return false;
  const effective = effectiveLevel(policy);
  if (effective === "functional") {
    return channel === "workingGlyph" || channel === "panelIndicator";
  }
  if (effective === "reduced" && (channel === "ambient" || channel === "signal")) {
    return false;
  }
  return policy.toggles[CHANNEL_TOGGLE[channel]];
}

/** A reduced-motion host preference downgrades full motion, never upgrades it. */
export function effectiveLevel(policy: MotionPolicy): MotionLevel {
  if (policy.level === "off" || policy.screenReader) return "off";
  if (policy.reducedMotion && policy.level === "full") return "reduced";
  return policy.level;
}

/**
 * Channels a motion is allowed to drive under the current policy.
 *
 * Same a11y filter as `allowedChannels`, but the source is the **motion's own
 * declared channels** instead of the event table. This is what makes an
 * explicit motion choice (preset signature or `appearance.motion` override)
 * actually runnable: the event no longer vetoes a motion it wasn't paired
 * with by the default matrix — the motion decides, the policy still filters.
 */
export function channelsForMotion(
  motion: MotionDef,
  policy: MotionPolicy,
): MotionChannel[] {
  if (policy.screenReader || policy.level === "off") return [];

  const effective = effectiveLevel(policy);
  return motion.channels.filter((channel) => {
    if (effective === "functional") {
      return channel === "workingGlyph" || channel === "panelIndicator";
    }
    if (effective === "reduced") {
      if (channel === "ambient" || channel === "signal") return false;
    }
    return policy.toggles[CHANNEL_TOGGLE[channel]];
  });
}

export function cadenceFor(
  channel: MotionChannel,
  policy: MotionPolicy,
  preview = false,
): number {
  if (preview) return PREVIEW_INTERVAL_MS;
  const range = CADENCE_MS[channel];
  if (effectiveLevel(policy) === "reduced") return range.max;
  return Math.round((range.min + range.max) / 2);
}

/**
 * Frames per second the shared scheduler should aim for.
 *
 * `consumers` are the channels something is actually subscribed to. An event
 * that permits a channel nobody renders still costs 0 FPS.
 */
export function targetFps(
  policy: MotionPolicy,
  allowed: readonly MotionChannel[],
  consumers?: readonly MotionChannel[],
): number {
  if (policy.screenReader || policy.level === "off") return 0;
  const live = consumers
    ? allowed.filter((channel) => consumers.includes(channel))
    : allowed;
  if (live.length === 0) return 0;
  // Ambient keeps the documented idle ceiling; active work paints at 30 FPS,
  // the rate where a single-row rail still reads as continuous motion.
  if (live.length === 1 && live[0] === "ambient") return Math.round(1000 / FRAME_MS.idle);
  if (effectiveLevel(policy) === "reduced") return 3;
  return Math.round(1000 / FRAME_MS.active);
}

/** Color transitions are suppressed without color; glyph motion may stay. */
export function allowsColorTransition(policy: MotionPolicy): boolean {
  return !policy.noColor && !policy.screenReader && policy.level !== "off";
}

/** Glyph motion falls back to ASCII when Nerd glyphs are unavailable. */
export function prefersAsciiGlyphs(policy: MotionPolicy, hasNerdFonts: boolean): boolean {
  return !hasNerdFonts || policy.lowColor;
}

/** Stable status text used when motion is off or a screen reader is active. */
export function describeMotionEvent(event: MotionEvent, tool?: string): string {
  switch (event) {
    case "idle":
      return "idle";
    case "thinking":
      return "thinking";
    case "streaming":
      return "streaming";
    case "tool.start":
      return tool ? `running ${tool}` : "running tool";
    case "tool.end":
      return tool ? `${tool} done` : "tool done";
    case "idea.capture":
      return "idea captured";
    case "skill.insert":
      return "skill inserted";
    case "policy.deny":
      return "blocked by policy";
    case "repair":
      return "repairing";
    case "compact":
      return "compacting context";
    case "success":
      return "success";
    case "warning":
      return "warning";
    case "error":
      return "error";
  }
}


/* ---------------------------------------------------------------------------
 * Paint policy: the color-only powerline overlays honor the same motion level
 * plus the wishcraft.motion.* settings and WISHCRAFT_REDUCED_MOTION.
 * ------------------------------------------------------------------------- */

export function reducedMotionEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const raw = env.WISHCRAFT_REDUCED_MOTION;
  if (raw == null || raw === "") return false;
  const normalized = raw.trim().toLowerCase();
  return (
    normalized !== "0" &&
    normalized !== "false" &&
    normalized !== "off" &&
    normalized !== "no"
  );
}

/** Default on. `wishcraft.motion.enabled` / `.keywords` opt out. */
export function parseMotionSettings(
  wishcraftSettings: unknown,
): MotionSettings {
  if (!isRecord(wishcraftSettings)) {
    return { enabled: true, keywords: true };
  }
  const motion = wishcraftSettings.motion;
  if (!isRecord(motion)) {
    return { enabled: true, keywords: true };
  }
  return {
    enabled: motion.enabled !== false,
    keywords: motion.keywords !== false,
  };
}

export function motionPaintAllowed(
  settings: MotionSettings,
  env: NodeJS.ProcessEnv = process.env,
  color: boolean = colorEnabled(),
  policy: MotionPolicy = DEFAULT_MOTION_POLICY,
): boolean {
  return (
    settings.enabled &&
    !reducedMotionEnabled(env) &&
    color &&
    policy.level === "full" &&
    !policy.reducedMotion &&
    !policy.screenReader
  );
}
