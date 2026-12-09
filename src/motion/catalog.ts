import type { MotionChannel, MotionDef, MotionEvent } from "./types.ts";
import { MOTION_CATALOG } from "./core-catalog.ts";
import { getContributedMotion, getContributedMotions } from "../contrib/registry.ts";

export { BUILTIN_MOTION_IDS, MOTION_CATALOG } from "./core-catalog.ts";

/**
 * Which channels an event may light up. Deliberately sparse: idle must not
 * touch the working glyph, and a policy denial must never start a spinner.
 */
export const CHANNEL_MATRIX: Record<MotionEvent, readonly MotionChannel[]> = {
  idle: ["ambient"],
  thinking: ["workingGlyph", "signal"],
  streaming: ["workingGlyph", "signal", "panelIndicator"],
  "tool.start": ["workingGlyph", "signal", "panelIndicator"],
  "tool.end": ["signal", "panelIndicator"],
  "idea.capture": ["deckTransient"],
  "skill.insert": ["signal", "deckTransient"],
  "policy.deny": ["deckTransient", "borderEmphasis"],
  repair: ["workingGlyph", "deckTransient", "panelIndicator"],
  compact: ["workingGlyph", "signal", "deckTransient", "panelIndicator"],
  success: ["signal", "deckTransient", "borderEmphasis"],
  warning: ["deckTransient", "borderEmphasis"],
  error: ["deckTransient", "borderEmphasis"],
};

/** Documented cadence bands per channel. */
// ponytail: tightened for vivid motion — signal/glyph sweep at ~60-80ms, ambient breathes at ~180ms
export const CADENCE_MS: Record<MotionChannel, { min: number; max: number }> = {
  workingGlyph: { min: 55, max: 85 },
  signal: { min: 55, max: 85 },
  deckTransient: { min: 50, max: 100 },
  panelIndicator: { min: 100, max: 200 },
  borderEmphasis: { min: 180, max: 350 },
  ambient: { min: 180, max: 400 },
};

/** Gallery previews are allowed to run hotter than production channels. */
export const PREVIEW_INTERVAL_MS = 50;

export function getMotion(id: string): MotionDef | undefined {
  return MOTION_CATALOG.find((motion) => motion.id === id) ?? getContributedMotion(id);
}

/** Core catalog motions followed by any plugin-contributed motions. */
export function getAllMotions(): readonly MotionDef[] {
  const contributed = getContributedMotions();
  if (contributed.length === 0) return MOTION_CATALOG;
  return [...MOTION_CATALOG, ...contributed];
}

export function channelsForEvent(event: MotionEvent): readonly MotionChannel[] {
  return CHANNEL_MATRIX[event];
}

export function eventUsesChannel(event: MotionEvent, channel: MotionChannel): boolean {
  return CHANNEL_MATRIX[event].includes(channel);
}

/** Events that keep animating rather than firing once. */
export function isContinuous(event: MotionEvent): boolean {
  return (
    event === "idle" ||
    event === "thinking" ||
    event === "streaming" ||
    event === "tool.start"
  );
}

export function defaultMotionFor(event: MotionEvent): string {
  switch (event) {
    case "idle":
      return "wisp";
    case "thinking":
    case "streaming":
      return "ember-relay";
    case "tool.start":
      return "hex-relay";
    case "tool.end":
    case "success":
    case "idea.capture":
    case "skill.insert":
      return "rune-bloom";
    case "compact":
      return "bar";
    case "repair":
      return "stitch-travel";
    case "policy.deny":
    case "warning":
    case "error":
      return "rune-bloom";
    default:
      // Future events fall back to idle motion instead of returning
      // undefined, which would break scheduler subscription.
      return "wisp";
  }
}
