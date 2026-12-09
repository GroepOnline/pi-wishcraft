/**
 * index.ts
 * ---------------------------------------------------------------------------
 * Public surface of the motion engine. One scheduler, semantic events, data
 * driven motion definitions, and an accessibility policy.
 * ---------------------------------------------------------------------------
 */

export type {
  MotionChannel,
  MotionColorRole,
  MotionDef,
  MotionEvent,
  MotionGenerator,
  MotionGeometry,
  MotionLevel,
  MotionLoop,
  MotionPolicy,
  MotionToggles,
} from "./types.ts";
export { DEFAULT_MOTION_POLICY } from "./types.ts";

export {
  CADENCE_MS,
  CHANNEL_MATRIX,
  MOTION_CATALOG,
  PREVIEW_INTERVAL_MS,
  channelsForEvent,
  defaultMotionFor,
  eventUsesChannel,
  getAllMotions,
  getMotion,
  isContinuous,
} from "./catalog.ts";

export {
  allowedChannels,
  allowsColorTransition,
  cadenceFor,
  channelAllowed,
  channelsForMotion,
  describeMotionEvent,
  effectiveLevel,
  prefersAsciiGlyphs,
  targetFps,
} from "./policy.ts";

export {
  brailleGlyph,
  brailleWakeGlyph,
  frameAt,
  frameAtElapsed,
  fractionalTick,
  framesOf,
  interpTick,
  isBrailleGeometry,
  lanternGlow,
  punchEnvelope,
  rippleRings,
  sweepMovingRight,
  sweepPhase,
  sweepPosition,
  sweepReturning,
  trailGlyph,
  type RippleRing,
} from "./frames.ts";

export { buildSweepCells } from "./sweep-cells.ts";
export type { SweepCell, SweepCellKind, SweepCellsOptions } from "./sweep-cells.ts";

export {
  MotionScheduler,
  channelFrameMs,
  effectiveFrameMs,
  effectiveIntervalMs,
} from "./scheduler.ts";
export type { MotionConsumer, MotionFrame, MotionSchedulerOptions } from "./scheduler.ts";

export {
  DURATION_MS,
  FRAME_MS,
  bellAt,
  clamp01,
  decayEnvelope,
  ease,
  fpsOverride,
  frameMsForFps,
  headHalo,
  lerp,
  phaseAt,
  pingPongAt,
  progress,
  smoothstep,
  springAt,
  springAtMs,
  trailForSpeed,
  triangleAt,
  wakeAmplitude,
  wave01,
} from "./design.ts";
export type { EaseKind } from "./design.ts";

export {
  filterMotions,
  groupMotions,
  previewStrip,
  GALLERY_CATEGORIES,
} from "./gallery.ts";
export {
  draftFromMotion,
  motionFromDraft,
  nudgeComposer,
  composerPreview,
  COMPOSER_FIELDS,
  COMPOSER_EVENTS,
} from "./composer.ts";
export type { ComposerDraft, ComposerField } from "./composer.ts";
export {
  policyFromEnvironment,
  isMotionLevel,
  MOTION_LEVELS,
  describePolicy,
  idleFps,
} from "./accessibility.ts";
