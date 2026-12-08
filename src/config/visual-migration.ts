/**
 * Backward-compatible migration substrate for visual configuration.
 *
 * Older settings may name retired art or pre-token visual knobs. Migration is
 * deliberately non-destructive: unknown keys pass through untouched, known
 * legacy keys are copied into the modern shape, and every rewrite is reported
 * as a note instead of throwing.
 */
import { isRecord } from "./primitives.ts";

export const VISUAL_CONFIG_SCHEMA_VERSION = 2;

export interface ConfigMigrationNote {
  path: string;
  from: unknown;
  to: unknown;
  reason: string;
}

export interface VisualMigrationResult<T = unknown> {
  value: T;
  notes: ConfigMigrationNote[];
}

function cloneRecord(value: Record<string, unknown>): Record<string, unknown> {
  return { ...value };
}

/** Migrate the nested wishcraft settings object used by welcome surfaces. */
export function migrateVisualSettings(input: Record<string, unknown>): VisualMigrationResult<Record<string, unknown>>;
export function migrateVisualSettings(input: unknown): VisualMigrationResult;
export function migrateVisualSettings(input: unknown): VisualMigrationResult {
  if (!isRecord(input)) return { value: input, notes: [] };
  const root = cloneRecord(input);
  const notes: ConfigMigrationNote[] = [];
  const wishcraft = isRecord(root.wishcraft) ? cloneRecord(root.wishcraft) : null;
  if (!wishcraft) return { value: root, notes };
  const welcome = isRecord(wishcraft.welcome) ? cloneRecord(wishcraft.welcome) : null;
  if (!welcome) return { value: { ...root, wishcraft }, notes };

  if (welcome.art === "balloon") {
    notes.push({
      path: "wishcraft.welcome.art",
      from: "balloon",
      to: "lantern",
      reason: "retired clip-art motif; structural lantern art is the migration target",
    });
    welcome.art = "lantern";
  }
  if (welcome.art === "balloon-legacy") {
    notes.push({
      path: "wishcraft.welcome.art",
      from: "balloon-legacy",
      to: "lantern",
      reason: "legacy motif removed from the glyph contract",
    });
    welcome.art = "lantern";
  }
  if (typeof welcome.motion === "boolean" && welcome.animateLantern === undefined) {
    notes.push({
      path: "wishcraft.welcome.motion",
      from: welcome.motion,
      to: "wishcraft.welcome.animateLantern",
      reason: "legacy motion boolean now maps to the named lantern animation flag",
    });
    welcome.animateLantern = welcome.motion;
    delete welcome.motion;
  }

  wishcraft.welcome = welcome;
  root.wishcraft = wishcraft;
  return { value: root, notes };
}

/** Migrate the nested powerline object consumed by parsePowerlineConfig. */
export function migratePowerlineVisualConfig(input: Record<string, unknown>): VisualMigrationResult<Record<string, unknown>>;
export function migratePowerlineVisualConfig(input: unknown): VisualMigrationResult;
export function migratePowerlineVisualConfig(input: unknown): VisualMigrationResult {
  if (!isRecord(input)) return { value: input, notes: [] };
  const value = cloneRecord(input);
  const notes: ConfigMigrationNote[] = [];

  if (value.schemaVersion === undefined) {
    notes.push({
      path: "schemaVersion",
      from: undefined,
      to: VISUAL_CONFIG_SCHEMA_VERSION,
      reason: "unversioned powerline config is interpreted as schema v1 and upgraded in memory",
    });
    value.schemaVersion = VISUAL_CONFIG_SCHEMA_VERSION;
  }

  if (isRecord(value.visual) && value.appearance === undefined) {
    notes.push({
      path: "visual",
      from: value.visual,
      to: "appearance",
      reason: "pre-vNext visual layer renamed to appearance",
    });
    value.appearance = value.visual;
    delete value.visual;
  }

  if (typeof value.motionEnabled === "boolean" && value.motionLevel === undefined) {
    const to = value.motionEnabled ? "full" : "off";
    notes.push({
      path: "motionEnabled",
      from: value.motionEnabled,
      to,
      reason: "boolean motion flag migrated to the accessibility motion level",
    });
    value.motionLevel = to;
    delete value.motionEnabled;
  }

  return { value, notes };
}
