/**
 * preset-table.ts
 * ---------------------------------------------------------------------------
 * The built-in powerline preset table — moved out of presets.ts verbatim so
 * data and resolver logic can change independently. presets.ts re-exports
 * PRESETS, so importers are unaffected.
 * ---------------------------------------------------------------------------
 */

import type { ColorScheme } from "./types.ts";
import { getDefaultColors } from "../theme/theme.ts";
import { createTokens } from "../theme/tokens/mapping.ts";

// Get base colors from theme.ts (single source of truth)
const DEFAULT_COLORS: ColorScheme = getDefaultColors();

// Minimal - more muted, less colorful
const MINIMAL_COLORS: ColorScheme = {
  ...DEFAULT_COLORS,
  model: "text",
  path: "text",
  gitClean: "dim",
};

// Nerd - vibrant colors
const NERD_COLORS: ColorScheme = {
  ...DEFAULT_COLORS,
  model: "accent",
  path: "success",
  tokens: "muted",
  cost: "warning",
};

const CHEF_COLORS: ColorScheme = {
  ...DEFAULT_COLORS,
  model: "text",
  path: "text",
  gitClean: "dim",
  queue: "dim",
};

// chef-calm: same operational essentials, visually quieter. Accent stays
// reserved for state (context/token states), everything else blends into
// text/dim so the line reads as one row instead of a rainbow.
const CHEF_CALM_COLORS: ColorScheme = {
  ...DEFAULT_COLORS,
  model: "text",
  path: "text",
  gitClean: "dim",
  queue: "dim",
  context: "accent",
};

// ---------------------------------------------------------------------------
// 10 vNext Structural Signature Presets
// ---------------------------------------------------------------------------

const LANTERNWAKE_TOKENS = createTokens({
  primary: "#f59e0b",
  accent: "#ea580c",
  surface: "#0f172a",
  surfaceRaised: "#1e293b",
  motionHot: "#fbbf24",
  motionTrail: "#78350f",
});

const THREADBOUND_TOKENS = createTokens({
  primary: "#a5a7ff",
  secondary: "#b1a3cf",
  accent: "#ed91bc",
  surface: "#18181b",
  surfaceRaised: "#27272a",
  motionHot: "#a855f7",
});

const SCRYGLASS_TOKENS = createTokens({
  primary: "#06b6d4",
  secondary: "#38bdf8",
  accent: "#8b5cf6",
  surface: "#090d16",
  surfaceRaised: "#161e2e",
  motionHot: "#22d3ee",
});

const RUNEBLOOM_TOKENS = createTokens({
  primary: "#10b981",
  secondary: "#34d399",
  accent: "#eab308",
  surface: "#0c140f",
  surfaceRaised: "#19261e",
  motionHot: "#facc15",
});

const MOONWELL_TOKENS = createTokens({
  primary: "#94a3b8",
  secondary: "#cbd5e1",
  accent: "#38bdf8",
  surface: "#020617",
  surfaceRaised: "#0f172a",
  motionHot: "#e2e8f0",
});

const HEXFORGE_TOKENS = createTokens({
  primary: "#f97316",
  secondary: "#fb923c",
  accent: "#ef4444",
  surface: "#1c1917",
  surfaceRaised: "#292524",
  motionHot: "#ffedd5",
});

const VELLUM_TOKENS = createTokens({
  primary: "#efbc78",
  secondary: "#ca9979",
  accent: "#e5c785",
  surface: "#1a1815",
  surfaceRaised: "#292520",
  motionHot: "#f59e0b",
});

export const WISP_TOKENS = createTokens({
  primary: "#cbd5e1",
  secondary: "#94a3b8",
  accent: "#38bdf8",
  surface: "#0b0f19",
  surfaceRaised: "#111827",
  motionHot: "#67e8f9",
});

export const STARWEAVE_TOKENS = createTokens({
  primary: "#a855f7",
  secondary: "#c084fc",
  accent: "#38bdf8",
  surface: "#050515",
  surfaceRaised: "#13112c",
  motionHot: "#f472b6",
});

export const CRUCIBLE_TOKENS = createTokens({
  primary: "#ec4899",
  secondary: "#f43f5e",
  accent: "#fb7185",
  surface: "#110b11",
  surfaceRaised: "#241424",
  motionHot: "#fda4af",
});

export { DEFAULT_COLORS, MINIMAL_COLORS, NERD_COLORS, CHEF_COLORS, CHEF_CALM_COLORS, LANTERNWAKE_TOKENS, THREADBOUND_TOKENS, SCRYGLASS_TOKENS, RUNEBLOOM_TOKENS, MOONWELL_TOKENS, HEXFORGE_TOKENS, VELLUM_TOKENS };
