import { BUILTIN_MOTION_IDS } from "../motion/core-catalog.ts";
import type {
  ContributedActionKind,
  ContributedDeckRoute,
  ContributedMotion,
  ContributedRecipeOrAction,
  ContributedSetting,
  ContributedSignalSource,
  ContributionResult,
} from "./types.ts";

// ponytail: single in-memory registry, no new runtime — data/callback contracts only.
// A failing contribution never takes down Signal, Deck, or Motion — callers must isolate.

const VALID_CHANNELS = new Set([
  "workingGlyph",
  "signal",
  "deckTransient",
  "panelIndicator",
  "borderEmphasis",
  "ambient",
]);

const VALID_LOOPS = new Set(["while-active", "finite", "ambient"]);
const VALID_CATEGORIES = new Set(["wishcraft", "matrix", "procedural", "classic", "custom"]);
const VALID_COLOR_ROLES = new Set([
  "text",
  "textMuted",
  "primary",
  "secondary",
  "accent",
  "success",
  "warning",
  "error",
  "motionDim",
  "motionHot",
  "motionTrail",
]);
const VALID_GEOMETRIES = new Set([
  "linear",
  "orbit",
  "wave",
  "bloom",
  "liquid",
  "ember",
  "stitch",
  "refract",
  "heat",
  "write",
  "path",
]);
const VALID_EASES = new Set(["linear", "pulse", "breathe"]);
const RESERVED_SETTING_ROOTS = new Set(["powerline", "wishcraft", "powerlineShortcuts", "bashMode"]);

const deckRoutes = new Map<string, ContributedDeckRoute>();
const signalSources = new Map<string, ContributedSignalSource>();
const motions = new Map<string, ContributedMotion>();
const recipesOrActions = new Map<string, ContributedRecipeOrAction>();
const contributedSettings = new Map<string, ContributedSetting>();

function isValidId(id: string): boolean {
  return /^[a-z0-9][a-z0-9-_]*$/.test(id);
}

function isValidSettingKey(key: string): boolean {
  if (!/^[a-z][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/.test(key)) return false;
  const root = key.split(".")[0];
  return !RESERVED_SETTING_ROOTS.has(root);
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === "string";
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  try {
    return String(err);
  } catch {
    return "Unknown error";
  }
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

export function registerDeckRoute(route: ContributedDeckRoute): boolean {
  if (!route || typeof route.id !== "string" || !isValidId(route.id)) return false;
  if (typeof route.label !== "string" || !route.label.trim()) return false;
  if (!isOptionalString(route.description)) return false;
  if (deckRoutes.has(route.id)) return false;
  if (route.jumpKey != null && (typeof route.jumpKey !== "string" || !/^[a-z0-9]$/.test(route.jumpKey))) {
    return false;
  }
  // The page contract is metadata only. Do not retain extra callbacks or
  // terminal control characters supplied by plugins.
  const clean = (text: string) => Array.from(text, (char) => {
    const code = char.codePointAt(0)!;
    return code < 32 || (code >= 127 && code <= 159) ? " " : char;
  }).join("").trim();
  const label = clean(route.label);
  if (!label) return false;
  deckRoutes.set(route.id, {
    id: route.id,
    label,
    description: route.description === undefined ? undefined : clean(route.description),
    jumpKey: route.jumpKey ?? undefined,
  });
  return true;
}

export function registerSignalSource(source: ContributedSignalSource): boolean {
  if (!source || typeof source.id !== "string" || !isValidId(source.id)) return false;
  if (typeof source.label !== "string" || !source.label.trim()) return false;
  if (source.render !== undefined && typeof source.render !== "function") return false;
  if (signalSources.has(source.id)) return false;
  signalSources.set(source.id, { ...source, label: source.label.trim() });
  return true;
}

export function registerMotion(motion: ContributedMotion): boolean {
  if (!motion || typeof motion.id !== "string" || !isValidId(motion.id)) return false;
  if (BUILTIN_MOTION_IDS.has(motion.id) || motions.has(motion.id)) return false;
  if (typeof motion.name !== "string" || !motion.name.trim()) return false;
  if (typeof motion.description !== "string" || !motion.description.trim()) return false;
  if (!VALID_CATEGORIES.has(motion.category)) return false;
  if (!VALID_COLOR_ROLES.has(motion.colorRole)) return false;
  if (typeof motion.fallbackGlyph !== "string" || !motion.fallbackGlyph.trim()) return false;
  if (!Array.isArray(motion.channels) || motion.channels.length === 0) return false;
  if (!motion.channels.every((ch) => VALID_CHANNELS.has(ch))) return false;
  if (!VALID_LOOPS.has(motion.loop)) return false;

  if (motion.kind === "frames") {
    if (
      !Array.isArray(motion.frames) ||
      motion.frames.length === 0 ||
      !motion.frames.every((frame) => typeof frame === "string" && frame.length > 0)
    ) {
      return false;
    }
  } else if (motion.kind === "generator") {
    const gen = motion.generator;
    if (
      !gen ||
      !VALID_GEOMETRIES.has(gen.geometry) ||
      !VALID_EASES.has(gen.ease) ||
      typeof gen.intervalMs !== "number" ||
      !Number.isFinite(gen.intervalMs) ||
      gen.intervalMs <= 0
    ) {
      return false;
    }
    if (gen.radius !== undefined && (typeof gen.radius !== "number" || !Number.isFinite(gen.radius) || gen.radius <= 0)) {
      return false;
    }
    if (gen.trail !== undefined && (typeof gen.trail !== "number" || !Number.isFinite(gen.trail) || gen.trail <= 0)) {
      return false;
    }
    if (gen.direction !== undefined && gen.direction !== "forward" && gen.direction !== "reverse") {
      return false;
    }
    if (gen.clockwise !== undefined && typeof gen.clockwise !== "boolean") {
      return false;
    }
  } else {
    return false;
  }

  motions.set(motion.id, {
    ...motion,
    name: motion.name.trim(),
    description: motion.description.trim(),
    channels: [...motion.channels],
    frames: motion.kind === "frames" && motion.frames ? [...motion.frames] : undefined,
    generator: motion.kind === "generator" && motion.generator ? { ...motion.generator } : undefined,
  });
  return true;
}

export function registerRecipeOrAction(entry: ContributedRecipeOrAction): boolean {
  if (!entry || typeof entry.id !== "string" || !isValidId(entry.id)) return false;
  if (entry.kind !== "recipe" && entry.kind !== "action") return false;
  if (typeof entry.label !== "string" || !entry.label.trim()) return false;
  if (!isOptionalString(entry.description)) return false;
  if (!isOptionalString(entry.category)) return false;
  if (!isOptionalString(entry.shortcut)) return false;
  if (typeof entry.run !== "function") return false;
  if (recipesOrActions.has(entry.id)) return false;
  recipesOrActions.set(entry.id, {
    ...entry,
    label: entry.label.trim(),
    description: entry.description?.trim(),
    category: entry.category?.trim(),
    shortcut: entry.shortcut?.trim(),
  });
  return true;
}

function normalizeContributedSetting(def: ContributedSetting): ContributedSetting | null {
  if (!def || typeof def.key !== "string" || !isValidSettingKey(def.key)) return null;
  if (typeof def.label !== "string" || !def.label.trim()) return null;
  if (!isOptionalString(def.description) || !isOptionalString(def.group)) return null;
  if (contributedSettings.has(def.key)) return null;

  const base = {
    key: def.key,
    label: def.label.trim(),
    description: def.description?.trim(),
    group: def.group?.trim(),
  };

  if (def.kind === "toggle") {
    if (typeof def.defaultValue !== "boolean") return null;
    if ((def as { choices?: unknown }).choices !== undefined) return null;
    return { ...base, kind: "toggle", defaultValue: def.defaultValue };
  }
  if (def.kind === "text") {
    if (typeof def.defaultValue !== "string") return null;
    if ((def as { choices?: unknown }).choices !== undefined) return null;
    return { ...base, kind: "text", defaultValue: def.defaultValue };
  }
  if (def.kind === "select") {
    if (
      !Array.isArray(def.choices) ||
      def.choices.length === 0 ||
      !def.choices.every((choice) => typeof choice === "string")
    ) {
      return null;
    }
    if (typeof def.defaultValue !== "string" || !def.choices.includes(def.defaultValue)) return null;
    return { ...base, kind: "select", choices: [...def.choices], defaultValue: def.defaultValue };
  }
  if (def.kind === "number") {
    if ((def as { choices?: unknown }).choices !== undefined) return null;
    if (typeof def.defaultValue !== "number" || !Number.isFinite(def.defaultValue)) return null;
    if (def.min !== undefined && (typeof def.min !== "number" || !Number.isFinite(def.min))) return null;
    if (def.max !== undefined && (typeof def.max !== "number" || !Number.isFinite(def.max))) return null;
    if (def.min !== undefined && def.defaultValue < def.min) return null;
    if (def.max !== undefined && def.defaultValue > def.max) return null;
    if (def.min !== undefined && def.max !== undefined && def.min > def.max) return null;
    return { ...base, kind: "number", defaultValue: def.defaultValue, min: def.min, max: def.max };
  }
  return null;
}

/** Register one or more plugin-contributed settings. Returns count accepted. */
export function contributeSettings(definitions: readonly ContributedSetting[]): number {
  if (!Array.isArray(definitions)) return 0;
  let accepted = 0;
  for (const def of definitions) {
    const normalized = normalizeContributedSetting(def);
    if (!normalized) continue;
    contributedSettings.set(normalized.key, normalized);
    accepted += 1;
  }
  return accepted;
}

export function getContributedDeckRoutes(): readonly ContributedDeckRoute[] {
  return [...deckRoutes.values()];
}

export function getContributedSignalSources(): readonly ContributedSignalSource[] {
  return [...signalSources.values()];
}

export function getContributedMotions(): readonly ContributedMotion[] {
  return [...motions.values()];
}

export function getContributedMotion(id: string): ContributedMotion | undefined {
  return motions.get(id);
}

export function getContributedRecipesOrActions(
  kind?: ContributedActionKind,
): readonly ContributedRecipeOrAction[] {
  const all = [...recipesOrActions.values()];
  return kind ? all.filter((item) => item.kind === kind) : all;
}

export function getContributedSettings(): readonly ContributedSetting[] {
  return [...contributedSettings.values()];
}

export function getContributedSetting(key: string): ContributedSetting | undefined {
  return contributedSettings.get(key);
}

/** Fault-isolated sync invocation for a contributed Signal source. */
export function renderContributedSignal(
  id: string,
  ctx?: unknown,
): ContributionResult<string | null> {
  const source = signalSources.get(id);
  if (!source) return { ok: false, error: `Unknown signal source: ${id}` };
  if (!source.render) return { ok: true, value: null };
  try {
    const out: unknown = source.render(ctx);
    if (isThenable(out)) {
      Promise.resolve(out).catch(() => {});
      return { ok: false, error: "Signal source render must be synchronous" };
    }
    if (out === null || out === undefined) return { ok: true, value: null };
    if (typeof out === "string") return { ok: true, value: out };
    return { ok: false, error: "Signal source render must return string or null" };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

/** Fault-isolated async invocation for a contributed recipe or action. */
export async function invokeContributedAction(
  id: string,
  ctx?: unknown,
): Promise<ContributionResult<string | undefined>> {
  const entry = recipesOrActions.get(id);
  if (!entry) return { ok: false, error: `Unknown contributed action: ${id}` };
  try {
    const out = await entry.run(ctx);
    return { ok: true, value: typeof out === "string" ? out : undefined };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

/** Test helper — clears all contribution registries. */
export function clearContributions(): void {
  deckRoutes.clear();
  signalSources.clear();
  motions.clear();
  recipesOrActions.clear();
  contributedSettings.clear();
}
