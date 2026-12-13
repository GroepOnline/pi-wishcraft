import type {
  MotionChannel,
  MotionColorRole,
  MotionDef,
  MotionEvent,
  MotionGenerator,
  MotionGeometry,
  MotionLoop,
} from "./types.ts";
import { BUILTIN_MOTION_IDS, MOTION_CATALOG } from "./core-catalog.ts";
import { getContributedMotion, getContributedMotions } from "../contrib/registry.ts";
import type { CustomMotionDefinition } from "../config/types-appearance.ts";

export { BUILTIN_MOTION_IDS, MOTION_CATALOG } from "./core-catalog.ts";

export const MOTION_GEOMETRIES = [
  "linear", "orbit", "wave", "bloom", "liquid", "ember",
  "stitch", "refract", "heat", "write", "path",
] as const satisfies readonly MotionGeometry[];
export const MOTION_EASES = ["linear", "pulse", "breathe"] as const satisfies readonly MotionGenerator["ease"][];
export const MOTION_CHANNELS = [
  "workingGlyph", "signal", "deckTransient",
  "panelIndicator", "borderEmphasis", "ambient",
] as const satisfies readonly MotionChannel[];
export const MOTION_COLOR_ROLES = [
  "text", "textMuted", "primary", "secondary", "accent", "success",
  "warning", "error", "motionDim", "motionHot", "motionTrail",
] as const satisfies readonly MotionColorRole[];
export const MOTION_LOOPS = ["while-active", "finite", "ambient"] as const satisfies readonly MotionLoop[];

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

const customMotions = new Map<string, MotionDef>();

function materializeCustomMotion(
  id: string,
  definition: CustomMotionDefinition,
): MotionDef | undefined {
  // Builtins stay immutable: a customization is stored under a derived id,
  // never used to rewrite the catalog entry it started from.
  if (BUILTIN_MOTION_IDS.has(id)) return undefined;
  return {
    id,
    name: definition.name,
    category: "custom",
    kind: "generator",
    channels: [...definition.channels],
    colorRole: definition.colorRole,
    fallbackGlyph: definition.fallbackGlyph,
    loop: definition.loop,
    generator: {
      geometry: definition.geometry,
      intervalMs: definition.intervalMs,
      trail: definition.trail,
      direction: definition.direction,
      ease: definition.ease,
    },
    description: definition.description,
  };
}

/** Insert or replace one validated user motion in the runtime catalog. */
export function upsertCustomMotionDefinition(
  id: string,
  definition: CustomMotionDefinition,
): boolean {
  const motion = materializeCustomMotion(id, definition);
  if (!motion) return false;
  customMotions.set(id, motion);
  return true;
}

/**
 * Replace the user-defined slice of the catalog. Settings parsing owns this
 * synchronization because every downstream consumer resolves motions by id.
 */
export function setCustomMotionDefinitions(
  definitions: Record<string, CustomMotionDefinition>,
): void {
  customMotions.clear();
  for (const [id, definition] of Object.entries(definitions)) {
    upsertCustomMotionDefinition(id, definition);
  }
}

/**
 * Stable id for a customization of `sourceId`. Existing user definitions are
 * deliberately reused; builtins and plugin contributions are never overwritten.
 */
export function customMotionIdFor(sourceId: string): string {
  const base = `${sourceId}-custom`;
  let candidate = base;
  for (let suffix = 2; BUILTIN_MOTION_IDS.has(candidate) || getContributedMotion(candidate); suffix += 1) {
    candidate = `${base}-${suffix}`;
  }
  return candidate;
}

export function getMotion(id: string): MotionDef | undefined {
  return (
    MOTION_CATALOG.find((motion) => motion.id === id) ??
    customMotions.get(id) ??
    getContributedMotion(id)
  );
}

/** Core catalog motions, user customizations, then plugin-contributed motions. */
export function getAllMotions(): readonly MotionDef[] {
  const custom = [...customMotions.values()];
  const contributed = getContributedMotions().filter((motion) => !customMotions.has(motion.id));
  if (custom.length === 0 && contributed.length === 0) return MOTION_CATALOG;
  return [...MOTION_CATALOG, ...custom, ...contributed];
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
