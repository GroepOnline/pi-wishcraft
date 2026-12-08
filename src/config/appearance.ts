/**
 * appearance.ts
 * ---------------------------------------------------------------------------
 * Mixable appearance resolution for Wishcraft vNext. Users can pair any
 * structural preset base with independent palette, signal layout, chrome,
 * glyph, deck, welcome, and motion layers.
 * ---------------------------------------------------------------------------
 */

import type {
  AppearanceMixConfig,
  ChromeFrame,
  ChromeSpec,
  ColorScheme,
  DeckSpec,
  GlyphSet,
  MotionRef,
  PresetDef,
  ResolvedAppearance,
  SignalSpec,
  StructuralPresetName,
  WelcomeSpec,
  WishcraftTokens,
} from "./types.ts";
import type { MotionEvent } from "../motion/types.ts";
import { getMotion } from "../motion/catalog.ts";
import { prefersAsciiGlyphs } from "../motion/policy.ts";
import type { MotionPolicy } from "../motion/types.ts";
import { colorOverridesFromTokens, colorSchemeFromTokens, presetColorScheme, resolveTokens } from "./tokens.ts";
import {
  STRUCTURAL_PRESETS,
  getStructuralPreset,
  isStructuralPresetName,
} from "./structural-presets.ts";

const HIGH_CONTRAST_TOKENS: Partial<WishcraftTokens> = {
  surface: "#020617",
  surfaceRaised: "#1e293b",
  text: "#f8fafc",
  textMuted: "#cbd5e1",
  focus: "#facc15",
  selection: "#334155",
  motionDim: "#94a3b8",
  motionHot: "#f8fafc",
  motionTrail: "#cbd5e1",
};

function appearanceTokenOverrides(config: AppearanceMixConfig): Partial<WishcraftTokens> {
  return {
    ...(config.accessibility?.contrast === "high" ? HIGH_CONTRAST_TOKENS : {}),
    ...config.tokens,
  };
}

function layerPreset(
  config: AppearanceMixConfig,
  key: keyof Pick<
    AppearanceMixConfig,
    "palette" | "signalLayout" | "chrome" | "glyphs" | "deck" | "welcome"
  >,
  base: StructuralPresetName,
): StructuralPresetName {
  return config[key] ?? base;
}


function applyChromeFrame(chrome: ChromeSpec, frame: ChromeFrame): void {
  const geometry: Record<ChromeFrame, Pick<ChromeSpec, "corners" | "dividers">> = {
    rounded: {
      corners: { tl: "╭", tr: "╮", bl: "╰", br: "╯" },
      dividers: { horizontal: "─", vertical: "│", cross: "┼", joinLeft: "├", joinRight: "┤" },
    },
    square: {
      corners: { tl: "┌", tr: "┐", bl: "└", br: "┘" },
      dividers: { horizontal: "─", vertical: "│", cross: "┼", joinLeft: "├", joinRight: "┤" },
    },
    double: {
      corners: { tl: "╔", tr: "╗", bl: "╚", br: "╝" },
      dividers: { horizontal: "═", vertical: "║", cross: "╬", joinLeft: "╠", joinRight: "╣" },
    },
    minimal: {
      corners: { tl: " ", tr: " ", bl: " ", br: " " },
      dividers: { horizontal: "─", vertical: " ", cross: " " },
    },
    borderless: {
      corners: { tl: "", tr: "", bl: "", br: "" },
      dividers: { horizontal: "─", vertical: " ", cross: " " },
    },
  };
  chrome.frame = frame;
  chrome.corners = { ...geometry[frame].corners };
  chrome.dividers = { ...geometry[frame].dividers };
}

function resolveMotionLayer(
  config: AppearanceMixConfig,
  base: StructuralPresetName,
): Partial<Record<MotionEvent, MotionRef>> {
  if (!config.motion) {
    return { ...STRUCTURAL_PRESETS[base].motion };
  }
  if (typeof config.motion === "string") {
    return { ...STRUCTURAL_PRESETS[config.motion].motion };
  }
  return { ...STRUCTURAL_PRESETS[base].motion, ...config.motion };
}

/**
 * Resolve a decoupled appearance mix into concrete tokens, chrome, signal,
 * motion, deck, welcome, and glyph layers.
 */
export function resolveAppearanceMix(
  config: AppearanceMixConfig = {},
): ResolvedAppearance {
  const baseName = config.base ?? "lanternwake";

  const paletteName = layerPreset(config, "palette", baseName);
  const signalName = layerPreset(config, "signalLayout", baseName);
  const chromeName = layerPreset(config, "chrome", baseName);
  const glyphName = layerPreset(config, "glyphs", baseName);
  const deckName = layerPreset(config, "deck", baseName);
  const welcomeName = layerPreset(config, "welcome", baseName);

  const palette = getStructuralPreset(paletteName);
  const signalPreset = getStructuralPreset(signalName);

  const tokens = resolveTokens({ ...palette.tokens, ...appearanceTokenOverrides(config) });
  const chrome = cloneChrome(getStructuralPreset(chromeName).chrome);
  if (config.chromeFrame) applyChromeFrame(chrome, config.chromeFrame);
  if (config.chromeDensity) chrome.density = config.chromeDensity;
  const signal = cloneSignal(signalPreset.signal);
  const welcome = cloneWelcome(getStructuralPreset(welcomeName).welcome);
  if (config.welcomeLantern !== undefined) welcome.lantern = config.welcomeLantern;
  if (config.welcomeAmbient !== undefined) welcome.ambient = config.welcomeAmbient;
  if (config.welcomeMotionId) welcome.motionId = config.welcomeMotionId;
  const glyphs = cloneGlyphs(getStructuralPreset(glyphName).glyphs);
  if (config.accessibility?.ascii === true || glyphs.mode === "ascii") {
    glyphs.mode = "ascii";
    const ascii = (glyph: string, replacement: string) => glyph.trim() ? replacement : glyph;
    const { tl, tr, bl, br } = chrome.corners;
    chrome.corners = { tl: ascii(tl, "+"), tr: ascii(tr, "+"), bl: ascii(bl, "+"), br: ascii(br, "+") };
    const { horizontal, vertical, cross, joinLeft = cross, joinRight = cross } = chrome.dividers;
    chrome.dividers = {
      horizontal: ascii(horizontal, "-"),
      vertical: ascii(vertical, "|"),
      cross: ascii(cross, "+"),
      joinLeft: ascii(joinLeft, "+"),
      joinRight: ascii(joinRight, "+"),
    };
  }

  return {
    base: baseName,
    tokens,
    chrome,
    signal,
    motion: resolveMotionLayer(config, baseName),
    deck: cloneDeck(getStructuralPreset(deckName).deck),
    welcome,
    glyphs,
  };
}

/**
 * The one effective ASCII decision for every surface: an explicit glyph-mode
 * or accessibility preference wins, otherwise the host capability decides.
 * Status line, welcome, auditions and proofs must all use this same policy.
 */
export function effectiveAsciiGlyphs(
  appearance: AppearanceMixConfig = {},
  layoutPreset: string | undefined,
  policy: MotionPolicy,
  nerdFontsAvailable: boolean,
): boolean {
  const resolved = resolveAppearanceMix(effectiveAppearanceMix(appearance, layoutPreset));
  return resolved.glyphs.mode === "ascii" || prefersAsciiGlyphs(policy, nerdFontsAvailable);
}

/**
 * A structural layout supplies the base unless one was explicitly selected.
 * Overriding one layer must not reset its siblings to Lanternwake.
 */
export function effectiveAppearanceMix(
  appearance: AppearanceMixConfig = {},
  layoutPreset?: string,
): AppearanceMixConfig {
  if (!appearance.base && layoutPreset && isStructuralPresetName(layoutPreset)) {
    return { ...appearance, base: layoutPreset };
  }
  return appearance;
}

/**
 * Colors the live Signal should paint with. Layout preset colors win until an
 * appearance mix is in effect; then structural tokens override segment colors.
 */
export function liveColorScheme(
  layoutPreset: Pick<PresetDef, "colors" | "tokens">,
  appearance: AppearanceMixConfig,
  layoutPresetName: string | undefined,
  defaults: () => Required<ColorScheme>,
): ColorScheme {
  const mix = effectiveAppearanceMix(appearance, layoutPresetName);
  const layoutColors = presetColorScheme(layoutPreset, defaults);
  if (!mix.base && !mix.palette) {
    if (!mix.tokens && mix.accessibility?.contrast !== "high") return layoutColors;
    return { ...layoutColors, ...colorOverridesFromTokens(appearanceTokenOverrides(mix)) };
  }
  return {
    ...layoutColors,
    ...colorSchemeFromTokens(resolveAppearanceMix(mix).tokens),
  };
}

/** Pick the model ornament for the active glyph mode. */
export function resolveGlyphOrnament(
  glyphs: GlyphSet,
  useNerd: boolean,
  role: "model" | "segment" = "model",
): string {
  if (role === "model") {
    if (useNerd) return glyphs.model ?? "";
    return glyphs.modelAscii ?? glyphs.model ?? "";
  }
  if (useNerd) return glyphs.segment ?? "";
  return glyphs.segmentAscii ?? glyphs.segment ?? "";
}

/** Whether glyphs should use Nerd ornaments for this set. */
export function glyphsPreferNerd(glyphs: GlyphSet, nerdAvailable: boolean): boolean {
  switch (glyphs.mode) {
    case "nerd":
      return true;
    case "ascii":
      return false;
    case "auto":
      return nerdAvailable;
  }
}

/** Validate that every motion ref in a resolved appearance exists in the catalog. */
export function validateAppearanceMotions(
  appearance: ResolvedAppearance,
): { ok: true } | { ok: false; missing: string[] } {
  const missing: string[] = [];
  for (const [event, ref] of Object.entries(appearance.motion) as Array<
    [MotionEvent, MotionRef | undefined]
  >) {
    if (ref && !getMotion(ref)) {
      missing.push(`${event}:${ref}`);
    }
  }
  if (appearance.welcome.motionId && !getMotion(appearance.welcome.motionId)) {
    missing.push(`welcome:${appearance.welcome.motionId}`);
  }
  if (!getMotion(appearance.signal.animation)) {
    missing.push(`signal:${appearance.signal.animation}`);
  }
  return missing.length === 0 ? { ok: true } : { ok: false, missing };
}

function cloneChrome(chrome: ChromeSpec): ChromeSpec {
  return {
    ...chrome,
    corners: { ...chrome.corners },
    dividers: { ...chrome.dividers },
  };
}

function cloneSignal(signal: SignalSpec): SignalSpec {
  return {
    ...signal,
    separators: { ...signal.separators },
    caps: { ...signal.caps },
  };
}

function cloneDeck(deck: DeckSpec): DeckSpec {
  return { ...deck };
}

function cloneWelcome(welcome: WelcomeSpec): WelcomeSpec {
  return { ...welcome };
}

function cloneGlyphs(glyphs: GlyphSet): GlyphSet {
  return { ...glyphs };
}

/** Merge structural personality fields onto a layout preset without mutating it. */
export function withStructuralPersonality(
  preset: import("./types.ts").PresetDef,
  structural: StructuralPresetName,
): import("./types.ts").PresetDef {
  const personality = getStructuralPreset(structural);
  return {
    ...preset,
    tokens: personality.tokens,
    chrome: personality.chrome,
    signal: personality.signal,
    motion: personality.motion,
    deck: personality.deck,
    welcome: personality.welcome,
    glyphs: personality.glyphs,
  };
}

export type { WishcraftTokens };
