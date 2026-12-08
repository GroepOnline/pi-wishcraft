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

const deckRoutes = new Map<string, ContributedDeckRoute>();
const signalSources = new Map<string, ContributedSignalSource>();
const motions = new Map<string, ContributedMotion>();
const recipesOrActions = new Map<string, ContributedRecipeOrAction>();
const contributedSettings = new Map<string, ContributedSetting>();

function isValidId(id: string): boolean {
  return /^[a-z0-9][a-z0-9-_]*$/.test(id);
}

function isValidSettingKey(key: string): boolean {
  return /^[a-z][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/.test(key);
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  return String(err);
}

export function registerDeckRoute(route: ContributedDeckRoute): boolean {
  if (!route || typeof route.id !== "string" || !isValidId(route.id)) return false;
  if (typeof route.label !== "string" || !route.label.trim()) return false;
  if (deckRoutes.has(route.id)) return false;
  if (route.jumpKey != null && !/^[a-z0-9]$/.test(route.jumpKey)) return false;
  deckRoutes.set(route.id, { ...route, label: route.label.trim() });
  return true;
}

export function registerSignalSource(source: ContributedSignalSource): boolean {
  if (!source || typeof source.id !== "string" || !isValidId(source.id)) return false;
  if (typeof source.label !== "string" || !source.label.trim()) return false;
  if (signalSources.has(source.id)) return false;
  signalSources.set(source.id, { ...source, label: source.label.trim() });
  return true;
}

export function registerMotion(motion: ContributedMotion): boolean {
  if (!motion || typeof motion.id !== "string" || !isValidId(motion.id)) return false;
  if (typeof motion.name !== "string" || !motion.name.trim()) return false;
  if (typeof motion.fallbackGlyph !== "string" || !motion.fallbackGlyph.trim()) return false;
  if (!Array.isArray(motion.channels) || motion.channels.length === 0) return false;
  if (!motion.channels.every((ch) => VALID_CHANNELS.has(ch))) return false;
  if (!VALID_LOOPS.has(motion.loop)) return false;
  if (motions.has(motion.id)) return false;

  if (motion.kind === "frames") {
    if (!Array.isArray(motion.frames) || motion.frames.length === 0) return false;
  } else if (motion.kind === "generator") {
    if (
      !motion.generator ||
      typeof motion.generator.intervalMs !== "number" ||
      !Number.isFinite(motion.generator.intervalMs) ||
      motion.generator.intervalMs <= 0
    ) {
      return false;
    }
  } else {
    return false;
  }

  motions.set(motion.id, {
    ...motion,
    name: motion.name.trim(),
    channels: [...motion.channels],
    frames: motion.frames ? [...motion.frames] : undefined,
    generator: motion.generator ? { ...motion.generator } : undefined,
  });
  return true;
}

export function registerRecipeOrAction(entry: ContributedRecipeOrAction): boolean {
  if (!entry || typeof entry.id !== "string" || !isValidId(entry.id)) return false;
  if (entry.kind !== "recipe" && entry.kind !== "action") return false;
  if (typeof entry.label !== "string" || !entry.label.trim()) return false;
  if (typeof entry.run !== "function") return false;
  if (recipesOrActions.has(entry.id)) return false;
  recipesOrActions.set(entry.id, {
    ...entry,
    label: entry.label.trim(),
    description: entry.description?.trim(),
    category: entry.category?.trim(),
  });
  return true;
}

function isValidContributedSetting(def: ContributedSetting): boolean {
  if (!def || typeof def.key !== "string" || !isValidSettingKey(def.key)) return false;
  if (typeof def.label !== "string" || !def.label.trim()) return false;
  if (contributedSettings.has(def.key)) return false;
  if (def.kind === "toggle") return typeof def.defaultValue === "boolean";
  if (def.kind === "text") return typeof def.defaultValue === "string";
  if (def.kind === "select") {
    if (!Array.isArray(def.choices) || def.choices.length === 0) return false;
    return typeof def.defaultValue === "string" && def.choices.includes(def.defaultValue);
  }
  if (def.kind === "number") {
    if (typeof def.defaultValue !== "number" || !Number.isFinite(def.defaultValue)) return false;
    if (def.min !== undefined && def.defaultValue < def.min) return false;
    if (def.max !== undefined && def.defaultValue > def.max) return false;
    if (def.min !== undefined && def.max !== undefined && def.min > def.max) return false;
    return true;
  }
  return false;
}

/** Register one or more plugin-contributed settings. Returns count accepted. */
export function contributeSettings(definitions: readonly ContributedSetting[]): number {
  if (!Array.isArray(definitions)) return 0;
  let accepted = 0;
  for (const def of definitions) {
    if (!isValidContributedSetting(def)) continue;
    contributedSettings.set(def.key, {
      ...def,
      label: def.label.trim(),
      description: def.description?.trim(),
      choices: def.choices ? [...def.choices] : undefined,
    });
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
    const out = source.render(ctx);
    return { ok: true, value: typeof out === "string" ? out : null };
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
