import type { MotionDef } from "../motion/types.ts";

export type DeckRouteId = string;

export interface ContributedDeckRoute {
  id: DeckRouteId;
  label: string;
  description?: string;
  jumpKey?: string;
}

export interface ContributedSignalSource {
  id: string;
  label: string;
  /** Called on each Signal repaint; must not throw. */
  render?: (ctx: unknown) => string | null;
}

export type ContributedMotion = MotionDef;

export type ContributedActionKind = "recipe" | "action";

export interface ContributedRecipeOrAction {
  id: string;
  kind: ContributedActionKind;
  label: string;
  description?: string;
  category?: string;
  shortcut?: string;
  /** Fault-isolated execution callback; callers run through invokeContributedAction. */
  run: (ctx: unknown) => void | string | Promise<void | string>;
}

export type ContributedSettingKind = "toggle" | "select" | "number" | "text";

export interface ContributedSetting {
  /** Namespaced dotted key, e.g. "contrib.acme.enabled". */
  key: string;
  label: string;
  description?: string;
  group?: string;
  kind: ContributedSettingKind;
  defaultValue: boolean | number | string;
  choices?: readonly string[];
  min?: number;
  max?: number;
}

export type ContributionResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };
