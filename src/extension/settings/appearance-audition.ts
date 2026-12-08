import { effectiveAppearanceMix, resolveAppearanceMix } from "../../config/appearance.ts";
import type { PowerlineConfig } from "../../config/parse.ts";
import { isStructuralPresetName } from "../../config/structural-presets.ts";
import {
  CHROME_DENSITIES,
  CHROME_FRAMES,
  type AppearanceMixConfig,
  type ColorValue,
  type ChromeDensity,
  type ChromeFrame,
  type ThemeLike,
  type TokenRole,
} from "../../config/types.ts";
import { DEFAULT_TOKENS } from "../../config/tokens.ts";
import { tr } from "../../i18n/index.ts";
import type { MotionLevel, MotionPolicy } from "../../motion/types.ts";
import { channelAllowed, prefersAsciiGlyphs } from "../../motion/policy.ts";
import { ansiForColorValue } from "../../theme/colors.ts";
import { rainbow } from "../../theme/theme.ts";
import { isValidColorValue, THEME_COLOR_NAMES } from "../../config/primitives.ts";
import { hasNerdFonts } from "../../theme/icons.ts";
import { renderActivity } from "../../render/motion-rail.ts";
import { edgeJoin, edgeLine } from "../../render/edge-line.ts";
import { SIGNAL_INDICATORS, type SignalIndicator } from "../../config/indicator-values.ts";
import { createSignalRuntime } from "../../signal/controller.ts";
import { renderWelcomeArt, normalizeWelcomeArt, DEFAULT_WELCOME_ART } from "../../welcome/welcome-art.ts";
import { getMotion } from "../../motion/catalog.ts";
import { workingIndicatorStyles, type WorkingIndicatorStyle } from "../../working-vibes/frames.ts";
import { resolveNativeWorkingIndicator } from "../../working-vibes/native-indicator.ts";

const SCENES = [
  { path: "src/", label: "edit", event: "streaming" },
  { path: "tests/", label: "test", event: "tool.start" },
  { path: "docs/", label: "compact", event: "compact" },
] as const;

type AuditionConfig = Pick<PowerlineConfig, "preset" | "appearance" | "indicator" | "motionLevel" | "accessibility">;


function isSignalIndicator(value: string): value is SignalIndicator {
  return (SIGNAL_INDICATORS as readonly string[]).includes(value);
}

function isMotionLevelCandidate(value: string): value is MotionLevel {
  return ["full", "reduced", "functional", "off"].includes(value);
}

function isChromeFrame(value: string): value is ChromeFrame {
  return (CHROME_FRAMES as readonly string[]).includes(value);
}

function isChromeDensity(value: string): value is ChromeDensity {
  return (CHROME_DENSITIES as readonly string[]).includes(value);
}

function isTokenRole(value: string): value is TokenRole {
  return Object.prototype.hasOwnProperty.call(DEFAULT_TOKENS, value);
}

function booleanCandidate(candidate: string): boolean | null {
  const normalized = candidate.trim().toLowerCase();
  if (normalized === "on" || normalized === "true") return true;
  if (normalized === "off" || normalized === "false") return false;
  return null;
}

function withAccessibility(
  config: AuditionConfig,
  patch: Partial<PowerlineConfig["accessibility"]>,
): AppearanceMixConfig {
  return { ...config.appearance, accessibility: { ...config.accessibility, ...patch } };
}

function withCandidate(config: AuditionConfig, setting: string, candidate: string): AppearanceMixConfig | null {
  const base = { ...config.appearance };
  if (setting === "appearance.base" || setting === "appearance.palette" || setting === "appearance.signalLayout") {
    if (!isStructuralPresetName(candidate)) return null;
    const key = setting === "appearance.base" ? "base" : setting === "appearance.palette" ? "palette" : "signalLayout";
    return { ...base, [key]: candidate };
  }
  if (setting === "appearance.chromeFrame") return isChromeFrame(candidate) ? { ...base, chromeFrame: candidate } : null;
  if (setting === "appearance.chromeDensity") return isChromeDensity(candidate) ? { ...base, chromeDensity: candidate } : null;
  if (setting.startsWith("appearance.token.")) {
    const role = setting.slice("appearance.token.".length);
    if (!isTokenRole(role) || (candidate !== "" && !isValidColorValue(candidate))) return null;
    const tokens = { ...base.tokens };
    if (candidate) tokens[role] = candidate;
    else delete tokens[role];
    return { ...base, tokens };
  }
  if (setting === "accessibility.contrast" && (candidate === "standard" || candidate === "high")) {
    return withAccessibility(config, { contrast: candidate });
  }
  if (setting === "accessibility.ascii" || setting === "accessibility.reducedMotion") {
    const value = booleanCandidate(candidate);
    if (value === null) return null;
    return withAccessibility(config, setting.endsWith("ascii") ? { ascii: value } : { reducedMotion: value });
  }
  if (setting === "appearance.welcomeLantern" || setting === "appearance.welcomeAmbient") {
    const value = booleanCandidate(candidate);
    if (value === null) return null;
    return setting.endsWith("Lantern") ? { ...base, welcomeLantern: value } : { ...base, welcomeAmbient: value };
  }
  if (setting === "appearance.welcomeMotionId" && (!candidate || getMotion(candidate))) {
    const next = { ...base };
    if (candidate) next.welcomeMotionId = candidate;
    else delete next.welcomeMotionId;
    return next;
  }
  return null;
}

function resolvedFor(mix: AppearanceMixConfig, config: AuditionConfig) {
  return resolveAppearanceMix(effectiveAppearanceMix(mix, config.preset));
}

function railProof(
  mix: AppearanceMixConfig,
  config: AuditionConfig,
  sceneIndex: number,
  policy: MotionPolicy,
  width: number,
  options: { static?: boolean; forceAscii?: boolean } = {},
): string {
  const scene = SCENES[sceneIndex % SCENES.length]!;
  const resolved = resolvedFor(mix, config);
  const runtime = createSignalRuntime(0);
  runtime.active = options.static !== true && channelAllowed("signal", policy) && !mix.accessibility?.reducedMotion;
  runtime.event = scene.event;
  runtime.activity = scene.label;
  runtime.motionId = resolved.motion[scene.event] ?? resolved.signal.animation;
  runtime.tick = runtime.active ? 6 : 0;
  const ascii = options.forceAscii ?? (resolved.glyphs.mode === "ascii" || prefersAsciiGlyphs(policy, hasNerdFonts()));
  const rail = renderActivity(
    runtime,
    { ...resolved.signal, indicator: config.indicator ?? "rail" },
    ascii,
    width,
    0,
    resolved.tokens,
  );
  return `swe-2.1  ${scene.path}  ${rail}  context 47%`;
}

function chromeProof(mix: AppearanceMixConfig, config: AuditionConfig, theme: ThemeLike, width: number): string[] {
  const { chrome } = resolvedFor(mix, config);
  const inner = Math.max(12, Math.min(width - 2, 34));
  const sideGlyph = chrome.dividers.vertical || " ";
  const side = theme.fg("borderMuted", sideGlyph);
  const joinLeft = chrome.dividers.joinLeft ?? edgeJoin(chrome.dividers.cross, chrome.dividers.horizontal, "left");
  const joinRight = chrome.dividers.joinRight ?? edgeJoin(chrome.dividers.cross, chrome.dividers.horizontal, "right");
  return [
    edgeLine(theme, inner, 1, 1, chrome.corners.tl, chrome.corners.tr, undefined, chrome.dividers.horizontal),
    `${side}${" ".repeat(inner)}${side}`,
    ...(chrome.density === "spacious" ? [`${side}${" ".repeat(inner)}${side}`] : []),
    edgeLine(theme, inner, 1, 1, joinLeft, joinRight, undefined, chrome.dividers.horizontal),
    ...(chrome.density === "compact" ? [] : [`${side}${" ".repeat(inner)}${side}`]),
    edgeLine(theme, inner, 1, 1, chrome.corners.bl, chrome.corners.br, undefined, chrome.dividers.horizontal),
  ];
}

function welcomeProof(mix: AppearanceMixConfig, config: AuditionConfig, width: number, policy: MotionPolicy, artOverride?: string): string[] {
  const resolved = resolvedFor(mix, config);
  const art = artOverride ? normalizeWelcomeArt(artOverride) : resolved.welcome.lantern ? "lantern" : "normal";
  return renderWelcomeArt(art, Math.min(width, 34), {
    ascii: resolved.glyphs.mode === "ascii" || prefersAsciiGlyphs(policy, hasNerdFonts()),
    animate: !artOverride && resolved.welcome.ambient && channelAllowed("ambient", policy) && !mix.accessibility?.reducedMotion,
    tokens: resolved.tokens,
    frameMs: resolved.welcome.motionId ? getMotion(resolved.welcome.motionId)?.generator?.intervalMs : undefined,
    now: 960,
  }).slice(0, 6);
}

function motionProof(
  mix: AppearanceMixConfig,
  config: AuditionConfig,
  sceneIndex: number,
  policy: MotionPolicy,
  width: number,
  level: MotionLevel,
): string {
  const continuous = level === "full" && channelAllowed("signal", policy);
  return railProof(mix, config, sceneIndex, policy, width, { static: !continuous });
}


function paletteAuditionName(mix: AppearanceMixConfig, config: AuditionConfig): string {
  const effective = effectiveAppearanceMix(mix, config.preset);
  return effective.palette ?? effective.base ?? config.preset;
}

function signalAuditionName(mix: AppearanceMixConfig, config: AuditionConfig): string {
  return resolvedFor(mix, config).signal.layout;
}

function labelNowTry(now: string[], next: string[]): string[] {
  return [
    `${tr("config.audition.now", "Now")}`,
    ...now,
    `${tr("config.audition.try", "Try")}`,
    ...next,
  ];
}

/** Compare real renderer output for the surface a setting changes. */
export function appearanceAudition(
  config: AuditionConfig,
  setting: string,
  candidate: string,
  { sceneIndex, policy, theme, width, currentValue }: {
    sceneIndex: number;
    policy: MotionPolicy;
    theme: ThemeLike;
    width: number;
    currentValue?: string;
  },
): string[] {
  const proofWidth = Math.max(20, Math.min(width, 48));

  if (setting === "vibes.indicatorStyle") {
    const styles = workingIndicatorStyles();
    const next = styles.find(style => style === candidate);
    if (!next) return [];
    const current = styles.find(style => style === currentValue) ?? "dots";
    const appearance = resolvedFor(config.appearance, config);
    const sample = (style: WorkingIndicatorStyle): string => {
      const { frames } = resolveNativeWorkingIndicator(style, policy, appearance);
      const samples = style === "weave" && frames.length > 1
        ? [0, 1, 2, 3].map(quarter => frames[Math.floor(quarter * frames.length / 4)])
        : frames.slice(0, 6);
      return `${style}  ${samples.join("  ")}`;
    };
    return labelNowTry([sample(current)], [sample(next)]);
  }

  if (setting === "signal.indicator") {
    if (!isSignalIndicator(candidate)) return [];
    const sample = (indicator: SignalIndicator) => railProof(config.appearance, { ...config, indicator }, sceneIndex, policy, proofWidth);
    return [
      `${tr("config.audition.now", "Now")}  ${config.indicator ?? "rail"}   ${sample(config.indicator ?? "rail")}`,
      `${tr("config.audition.try", "Try")}  ${candidate}   ${sample(candidate)}`,
    ];
  }

  if (setting === "welcome.art") {
    return labelNowTry(
      welcomeProof(config.appearance, config, proofWidth, policy, currentValue || DEFAULT_WELCOME_ART),
      welcomeProof(config.appearance, config, proofWidth, policy, candidate),
    );
  }

  if (setting === "motion.level" && isMotionLevelCandidate(candidate)) {
    const level = candidate;
    return [
      `${tr("config.audition.now", "Now")}  ${config.motionLevel}  ${motionProof(config.appearance, config, sceneIndex, policy, proofWidth, config.motionLevel)}`,
      `${tr("config.audition.try", "Try")}  ${candidate}  ${motionProof(config.appearance, config, sceneIndex, policy, proofWidth, level)}`,
    ];
  }

  const candidateMix = withCandidate(config, setting, candidate.trim());
  if (!candidateMix) return [];

  if (setting === "accessibility.reducedMotion") {
    const reduce = booleanCandidate(candidate) === true;
    const hostAllowsFull = policy.level === "full" && !policy.reducedMotion && !policy.screenReader;
    return [
      `${tr("config.audition.now", "Now")}  ${railProof(config.appearance, config, sceneIndex, policy, proofWidth, { static: config.accessibility.reducedMotion === true || !hostAllowsFull })}`,
      `${tr("config.audition.try", "Try")}  ${railProof(candidateMix, config, sceneIndex, policy, proofWidth, { static: reduce || !hostAllowsFull })}`,
    ];
  }

  if (setting === "appearance.welcomeLantern" || setting === "appearance.welcomeAmbient" || setting === "appearance.welcomeMotionId") {
    return labelNowTry(
      welcomeProof(config.appearance, config, proofWidth, policy),
      welcomeProof(candidateMix, config, proofWidth, policy),
    );
  }

  if (["appearance.chromeFrame", "appearance.chromeDensity", "appearance.chrome", "appearance.base"].includes(setting)) {
    return labelNowTry(
      chromeProof(config.appearance, config, theme, proofWidth),
      chromeProof(candidateMix, config, theme, proofWidth),
    );
  }

  if (setting.startsWith("appearance.token.")) {
    const role = setting.slice("appearance.token.".length);
    if (!isTokenRole(role)) return [];
    const sample = (mix: AppearanceMixConfig) => {
      const value: ColorValue = resolvedFor(mix, config).tokens[role];
      const text = `${role} · ${value}`;
      if (policy.noColor) return text;
      if (value === "rainbow") return rainbow(text);
      const name = THEME_COLOR_NAMES.find((color) => color === value);
      if (name) return theme.fg(name, text);
      const code = ansiForColorValue(value);
      return code ? `${code}${text}\x1b[39m` : text;
    };
    return [
      `${tr("config.audition.now", "Now")}  ${sample(config.appearance)}`,
      `${tr("config.audition.try", "Try")}  ${sample(candidateMix)}`,
    ];
  }

  const asciiCandidate = setting === "accessibility.ascii" ? booleanCandidate(candidate) === true : undefined;
  const now = railProof(config.appearance, config, sceneIndex, policy, proofWidth, {
    forceAscii: config.accessibility.ascii === true ? true : undefined,
  });
  const next = railProof(candidateMix, config, sceneIndex, policy, proofWidth, {
    forceAscii: asciiCandidate === true ? true : undefined,
  });
  if (setting === "appearance.signalLayout" && (policy.noColor || policy.lowColor || policy.screenReader)) {
    const scene = SCENES[sceneIndex % SCENES.length]!;
    const sample = (mix: AppearanceMixConfig) => {
      const resolved = resolvedFor(mix, config);
      return `${resolved.signal.layout} · ${resolved.motion[scene.event] ?? resolved.signal.animation} · ${scene.label}`;
    };
    return [
      `${tr("config.audition.now", "Now")}  ${sample(config.appearance)}`,
      `${tr("config.audition.try", "Try")}  ${sample(candidateMix)}`,
    ];
  }
  const named = setting === "appearance.palette" || setting === "appearance.signalLayout";
  const name = setting === "appearance.palette" ? paletteAuditionName : signalAuditionName;
  const nowName = named ? `${name(config.appearance, config)}  ` : "";
  const tryName = named ? `${name(candidateMix, config)}  ` : "";
  return [
    `${tr("config.audition.now", "Now")}  ${nowName}${now}`,
    `${tr("config.audition.try", "Try")}  ${tryName}${next}`,
  ];
}
