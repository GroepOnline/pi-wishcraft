import type { MotionDef } from "../motion/types.ts";

export type DeckRouteId = string;

/** Metadata-only Deck page. Built-in IDs and aliases take precedence;
 * conflicting jump keys are ignored, but unique routes stay navigable. */
export interface ContributedDeckRoute {
  id: DeckRouteId;
  label: string;
  description?: string;
  jumpKey?: string;
}

export interface ContributedSignalSource {
  id: string;
  label: string;
  /** Called on each Signal repaint; must return synchronously and never throw. */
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

export interface ContributedSettingBase {
  /** Namespaced dotted key, e.g. "contrib.acme.enabled". */
  key: string;
  label: string;
  description?: string;
  group?: string;
}

export interface ContributedToggleSetting extends ContributedSettingBase {
  kind: "toggle";
  defaultValue: boolean;
}

export interface ContributedTextSetting extends ContributedSettingBase {
  kind: "text";
  defaultValue: string;
}

export interface ContributedSelectSetting extends ContributedSettingBase {
  kind: "select";
  choices: readonly string[];
  defaultValue: string;
}

export interface ContributedNumberSetting extends ContributedSettingBase {
  kind: "number";
  defaultValue: number;
  min?: number;
  max?: number;
}

export type ContributedSetting =
  | ContributedToggleSetting
  | ContributedTextSetting
  | ContributedSelectSetting
  | ContributedNumberSetting;

export type ContributionResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };
