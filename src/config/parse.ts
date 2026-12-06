import {
  normalizeCustomItems,
  normalizeCustomItemsAuto,
  normalizeCustomPresets,
  normalizeCustomSegments,
} from "./custom-items.ts";
import {
  isRecord,
  normalizeCaptureSigil,
  normalizeCostAlert,
  normalizeCustomColor,
  normalizePlacement,
  normalizePreset,
  normalizeRetentionHours,
  normalizeSegmentLabels,
  normalizeSeparator,
} from "./primitives.ts";
import { normalizeDisabledSegments, normalizeLayout } from "./segment-ids.ts";
import { normalizeSegmentOptions, mergeSegmentOptionSources } from "./segment-options.ts";
import type {
  AppearanceMixConfig,
  ColorValue,
  CustomSegmentConfig,
  CustomStatusItem,
  PowerlinePlacement,
  StatusLineLayout,
  StatusLinePreset,
  StatusLineSegmentId,
  StatusLineSegmentOptions,
  StatusLineSeparatorStyle,
} from "./types.ts";
import { isStructuralPresetName } from "./structural-presets.ts";
import { isMotionLevel, type MotionLevel } from "../motion/accessibility.ts";
import { SETTING_DEFAULTS } from "./settings-registry.ts";
import { SIGNAL_INDICATORS, type SignalIndicator } from "./indicator-values.ts";
import { migratePowerlineVisualConfig, type ConfigMigrationNote } from "./visual-migration.ts";

export interface PowerlineConfig {
  preset: StatusLinePreset;
  customItems: CustomStatusItem[];
  disabledSegments: StatusLineSegmentId[];
  invalidDisabledSegments: string[];
  layout: StatusLineLayout | null;
  invalidLayoutSegments: string[];
  separator: StatusLineSeparatorStyle | null;
  segmentOptions: StatusLineSegmentOptions;
  placement: PowerlinePlacement;
  invalidPlacement: string | null;
  welcome: boolean;
  stashSharpSShortcut: boolean;
  /** Session cost threshold (USD) for a once-per-session warning. */
  costAlert: number | null;
  /** Auto-promote live extension status keys into `custom:<key>` segments. */
  customItemsAuto: boolean;
  queue: { captureSigil: string | false; retentionHours: number };
  /** Color for generated working-vibe messages (theme color, hex, or "rainbow"). */
  workingVibes: { color?: ColorValue };
  /** User-defined computed segments (command/env/static), keyed by id */
  segments: Record<string, CustomSegmentConfig>;
  /** User-defined presets, keyed by name */
  presets: Record<string, import("./types.ts").CustomPresetConfig>;
  /** Per-segment custom text label shown before the value (e.g. tps -> "speed"). */
  segmentLabels: Record<string, string>;
  /** Independently mixable vNext structural appearance layers. */
  appearance: AppearanceMixConfig;
  /** Paint the Deck meteor sky in unused panel space. */
  deckSky?: boolean;
  /** Working-indicator renderer for the Signal rail. */
  indicator?: SignalIndicator;
  /** Persisted motion sensitivity. Environment can still force off. */
  motionLevel: MotionLevel;
  /** Non-destructive visual-config migrations applied while parsing. */
  migrations?: ConfigMigrationNote[];
}

export function parsePowerlineConfig(
  value: unknown,
  presets: readonly StatusLinePreset[],
): PowerlineConfig {
  const defaultConfig: PowerlineConfig = {
    preset: SETTING_DEFAULTS["powerline.preset"],
    customItems: [],
    disabledSegments: [],
    invalidDisabledSegments: [],
    layout: null,
    invalidLayoutSegments: [],
    separator: null,
    segmentOptions: {},
    placement: SETTING_DEFAULTS["powerline.placement"],
    invalidPlacement: null,
    welcome: SETTING_DEFAULTS["powerline.welcome"],
    stashSharpSShortcut: false,
    costAlert: null,
    customItemsAuto: false,
    queue: { captureSigil: "#", retentionHours: 24 },
    workingVibes: {},
    segments: {},
    presets: {},
    segmentLabels: {},
    appearance: {},
    motionLevel: SETTING_DEFAULTS["powerline.motionLevel"],
  };

  const directPreset = normalizePreset(value, presets);
  if (directPreset) return { ...defaultConfig, preset: directPreset };

  if (!isRecord(value)) return defaultConfig;

  const migration = migratePowerlineVisualConfig(value);
  if (!isRecord(migration.value)) return defaultConfig;
  const migratedValue = migration.value as Record<string, unknown>;

  const customItems = normalizeCustomItems(migratedValue.customItems);
  const customSegments = normalizeCustomSegments(migratedValue.segments);
  const customSegmentIds = new Set(Object.keys(customSegments));
  const { disabledSegments, invalidDisabledSegments } =
    normalizeDisabledSegments(
      migratedValue.disabledSegments,
      customItems,
      customSegmentIds,
    );
  const { layout, invalidLayoutSegments } = normalizeLayout(
    migratedValue.layout,
    customItems,
    customSegmentIds,
  );
  const { placement, invalidPlacement } = normalizePlacement(migratedValue.placement);
  const queue = isRecord(migratedValue.queue)
    ? {
        captureSigil: normalizeCaptureSigil(migratedValue.queue.captureSigil),
        retentionHours: normalizeRetentionHours(migratedValue.queue.retentionHours),
      }
    : defaultConfig.queue;
  const workingVibeColor = isRecord(migratedValue.workingVibes)
    ? normalizeCustomColor(migratedValue.workingVibes.color)
    : undefined;
  const customItemIds = new Set(customItems.map((item) => item.id));
  const customPresetDefs = normalizeCustomPresets(
    migratedValue.presets,
    customItemIds,
    customSegmentIds,
  );
  const requestedPreset =
    typeof migratedValue.preset === "string" ? migratedValue.preset.trim().toLowerCase() : "";
  const preset =
    normalizePreset(migratedValue.preset, presets) ??
    (Object.prototype.hasOwnProperty.call(customPresetDefs, requestedPreset)
      ? (requestedPreset as StatusLinePreset)
      : defaultConfig.preset);

  return {
    preset,
    customItems,
    disabledSegments,
    invalidDisabledSegments,
    layout,
    invalidLayoutSegments,
    separator: normalizeSeparator(migratedValue.separator),
    segmentOptions: normalizeSegmentOptions(mergeSegmentOptionSources(migratedValue)),
    placement,
    invalidPlacement,
    welcome:
      typeof migratedValue.welcome === "boolean"
        ? migratedValue.welcome
        : SETTING_DEFAULTS["powerline.welcome"],
    stashSharpSShortcut: migratedValue.stashSharpSShortcut === true,
    costAlert: normalizeCostAlert(migratedValue.costAlert),
    customItemsAuto:
      normalizeCustomItemsAuto(migratedValue.customItems) ||
      migratedValue.customItemsAuto === true,
    queue,
    workingVibes: workingVibeColor ? { color: workingVibeColor } : {},
    segments: customSegments,
    presets: customPresetDefs,
    segmentLabels: normalizeSegmentLabels(migratedValue.segmentLabels),
    appearance: normalizeAppearance(migratedValue.appearance),
    deckSky: migratedValue.deckSky === true,
    indicator: SIGNAL_INDICATORS.includes(migratedValue.indicator as SignalIndicator) ? (migratedValue.indicator as SignalIndicator) : "rail",
    motionLevel: isMotionLevel(migratedValue.motionLevel)
      ? migratedValue.motionLevel
      : SETTING_DEFAULTS["powerline.motionLevel"],
    migrations: migration.notes,
  };
}

function normalizeAppearance(value: unknown): AppearanceMixConfig {
  if (!isRecord(value)) return {};
  const result: AppearanceMixConfig = {};
  const presetKeys = [
    "base",
    "palette",
    "signalLayout",
    "chrome",
    "glyphs",
    "deck",
    "welcome",
  ] as const;
  for (const key of presetKeys) {
    const candidate = value[key];
    if (typeof candidate === "string" && isStructuralPresetName(candidate)) {
      result[key] = candidate;
    }
  }
  if (typeof value.motion === "string" && isStructuralPresetName(value.motion)) {
    result.motion = value.motion;
  } else if (isRecord(value.motion)) {
    const refs: Record<string, string> = {};
    for (const [event, ref] of Object.entries(value.motion)) {
      if (typeof ref === "string" && ref.trim()) refs[event] = ref.trim();
    }
    result.motion = refs as AppearanceMixConfig["motion"];
  }
  return result;
}
