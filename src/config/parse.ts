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
import {
  CHROME_DENSITIES,
  FOOTER_FOCUSES,
  CHROME_FRAMES,
  type AppearanceAccessibility,
  type AppearanceMixConfig,
  type TokenRole,
  type WishcraftTokens,
  type ColorValue,
  type CustomMotionDefinition,
  type CustomSegmentConfig,
  type CustomStatusItem,
  type PowerlinePlacement,
  type StatusLineLayout,
  type StatusLinePreset,
  type StatusLineSegmentId,
  type StatusLineSegmentOptions,
  type StatusLineSeparatorStyle,
} from "./types.ts";
import { isStructuralPresetName } from "./structural-presets.ts";
import { isMotionLevel, type MotionLevel } from "../motion/accessibility.ts";
import { SETTING_DEFAULTS } from "./settings-registry.ts";
import { SIGNAL_INDICATORS, type SignalIndicator } from "./indicator-values.ts";
import { migratePowerlineVisualConfig, type ConfigMigrationNote } from "./visual-migration.ts";
import {
  BUILTIN_MOTION_IDS,
  MOTION_CHANNELS,
  MOTION_COLOR_ROLES,
  MOTION_EASES,
  MOTION_GEOMETRIES,
  MOTION_LOOPS,
  getMotion,
  setCustomMotionDefinitions,
} from "../motion/catalog.ts";
import { DEFAULT_TOKENS } from "./tokens.ts";

function isTokenRole(value: string): value is TokenRole {
  return Object.prototype.hasOwnProperty.call(DEFAULT_TOKENS, value);
}

function isChromeFrame(value: string): value is (typeof CHROME_FRAMES)[number] {
  return (CHROME_FRAMES as readonly string[]).includes(value);
}

function isChromeDensity(value: string): value is (typeof CHROME_DENSITIES)[number] {
  return (CHROME_DENSITIES as readonly string[]).includes(value);
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function motionEnum<T extends string>(values: readonly T[], candidate: unknown): T | null {
  return typeof candidate === "string" && (values as readonly string[]).includes(candidate)
    ? (candidate as T)
    : null;
}

/**
 * Validate the machine-written `appearance.customMotions` map. Behavioural
 * fields are required; display metadata gets harmless defaults so hand-edited
 * settings do not lose an otherwise valid motion.
 */
function normalizeCustomMotions(value: unknown): Record<string, CustomMotionDefinition> {
  const result: Record<string, CustomMotionDefinition> = {};
  if (!isRecord(value)) return result;
  for (const [rawId, rawDefinition] of Object.entries(value)) {
    const id = rawId.trim();
    if (!/^[a-z0-9][a-z0-9-_]*$/.test(id) || BUILTIN_MOTION_IDS.has(id) || !isRecord(rawDefinition)) continue;
    const geometry = motionEnum(MOTION_GEOMETRIES, rawDefinition.geometry);
    const direction = rawDefinition.direction === "forward" || rawDefinition.direction === "reverse"
      ? rawDefinition.direction
      : null;
    const ease = motionEnum(MOTION_EASES, rawDefinition.ease);
    const colorRole = motionEnum(MOTION_COLOR_ROLES, rawDefinition.colorRole);
    const channels = [...new Set(
      Array.isArray(rawDefinition.channels)
        ? rawDefinition.channels.flatMap((channel) => {
          const valid = motionEnum(MOTION_CHANNELS, channel);
          return valid ? [valid] : [];
        })
        : [],
    )];
    if (
      !geometry ||
      !direction ||
      !ease ||
      !colorRole ||
      channels.length === 0 ||
      typeof rawDefinition.intervalMs !== "number" ||
      !Number.isFinite(rawDefinition.intervalMs) ||
      typeof rawDefinition.trail !== "number" ||
      !Number.isFinite(rawDefinition.trail) ||
      typeof rawDefinition.fallbackGlyph !== "string" ||
      rawDefinition.fallbackGlyph.trim() === ""
    ) {
      continue;
    }
    result[id] = {
      name: typeof rawDefinition.name === "string" && rawDefinition.name.trim() ? rawDefinition.name.trim() : id,
      geometry,
      intervalMs: clampNumber(rawDefinition.intervalMs, 40, 400),
      trail: clampNumber(rawDefinition.trail, 0, 8),
      direction,
      ease,
      fallbackGlyph: rawDefinition.fallbackGlyph,
      colorRole,
      channels,
      loop: motionEnum(MOTION_LOOPS, rawDefinition.loop) ?? "while-active",
      description: typeof rawDefinition.description === "string" && rawDefinition.description.trim()
        ? rawDefinition.description.trim()
        : `Composer-customized motion ${id}.`,
    };
  }
  return result;
}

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
  /** Persisted accessibility preferences that affect every visual surface. */
  accessibility: AppearanceAccessibility;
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
    accessibility: {},
    motionLevel: SETTING_DEFAULTS["powerline.motionLevel"],
  };

  const directPreset = normalizePreset(value, presets);
  if (directPreset) {
    setCustomMotionDefinitions({});
    return { ...defaultConfig, preset: directPreset };
  }

  if (!isRecord(value)) {
    setCustomMotionDefinitions({});
    return defaultConfig;
  }

  const migration = migratePowerlineVisualConfig(value);
  if (!isRecord(migration.value)) {
    setCustomMotionDefinitions({});
    return defaultConfig;
  }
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
  // Synchronize before normalizing references: welcomeMotionId and event
  // assignments resolve through the same catalog as the live runtime.
  const customMotions = normalizeCustomMotions(
    isRecord(migratedValue.appearance) ? migratedValue.appearance.customMotions : undefined,
  );
  setCustomMotionDefinitions(customMotions);
  const appearance = normalizeAppearance(migratedValue.appearance);
  if (Object.keys(customMotions).length > 0) appearance.customMotions = customMotions;
  const accessibility = { ...appearance.accessibility, ...normalizeAccessibility(migratedValue.accessibility) };
  // Keep the runtime and appearance renderer on the same effective preferences.
  if (Object.keys(accessibility).length > 0) appearance.accessibility = accessibility;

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
    appearance,
    accessibility,
    deckSky: migratedValue.deckSky === true,
    indicator: SIGNAL_INDICATORS.includes(migratedValue.indicator as SignalIndicator) ? (migratedValue.indicator as SignalIndicator) : "rail",
    motionLevel: isMotionLevel(migratedValue.motionLevel)
      ? migratedValue.motionLevel
      : SETTING_DEFAULTS["powerline.motionLevel"],
    migrations: migration.notes,
  };
}

function normalizeAccessibility(value: unknown): AppearanceAccessibility {
  if (!isRecord(value)) return {};
  const result: AppearanceAccessibility = {};
  if (value.contrast === "standard" || value.contrast === "high") result.contrast = value.contrast;
  if (typeof value.ascii === "boolean") result.ascii = value.ascii;
  if (typeof value.reducedMotion === "boolean") result.reducedMotion = value.reducedMotion;
  return result;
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
  if (isRecord(value.tokens)) {
    const tokens: Partial<WishcraftTokens> = {};
    for (const [role, color] of Object.entries(value.tokens)) {
      const normalized = normalizeCustomColor(color);
      if (!isTokenRole(role) || normalized === undefined) continue;
      tokens[role] = normalized;
    }
    result.tokens = tokens;
  }
  if (typeof value.chromeFrame === "string" && isChromeFrame(value.chromeFrame)) {
    result.chromeFrame = value.chromeFrame;
  }
  if (typeof value.chromeDensity === "string" && isChromeDensity(value.chromeDensity)) {
    result.chromeDensity = value.chromeDensity;
  }
  if (typeof value.footerDensity === "string" && isChromeDensity(value.footerDensity)) {
    result.footerDensity = value.footerDensity;
  }
  const footerFocus = FOOTER_FOCUSES.find((focus) => focus === value.footerFocus);
  if (footerFocus) result.footerFocus = footerFocus;
  if (typeof value.welcomeLantern === "boolean") result.welcomeLantern = value.welcomeLantern;
  if (typeof value.welcomeAmbient === "boolean") result.welcomeAmbient = value.welcomeAmbient;
  if (typeof value.welcomeMotionId === "string" && getMotion(value.welcomeMotionId.trim())) result.welcomeMotionId = value.welcomeMotionId.trim();
  const nestedAccessibility = normalizeAccessibility(value.accessibility);
  if (Object.keys(nestedAccessibility).length > 0) result.accessibility = nestedAccessibility;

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
