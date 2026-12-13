/**
 * Appearance types: colour semantics, tokens, chrome, signal/deck/welcome specs
 * and the resolved appearance a preset produces.
 *
 * Split out of `types.ts` when that file crossed the 450-line convention. It is
 * a type-only module, so the split costs nothing at runtime and gives the
 * appearance domain one place to look.
 */
import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import type {
  MotionChannel,
  MotionColorRole,
  MotionEvent,
  MotionGenerator,
  MotionGeometry,
  MotionLoop,
} from "../motion/types.ts";
import type { SignalIndicator } from "./indicator-values.ts";

// Theme color - either a pi theme color name or a custom hex color
export type ColorValue = ThemeColor | `#${string}` | "rainbow";
export type ThemeLike = Pick<Theme, "fg">;

// Semantic color names for segments
export type SemanticColor =
  | "model"
  | "shellMode"
  | "path"
  | "gitDirty"
  | "gitClean"
  | "thinking"
  | "thinkingMinimal"
  | "thinkingLow"
  | "thinkingMedium"
  | "thinkingHigh"
  | "thinkingXhigh"
  | "thinkingMax"
  | "context"
  | "contextWarn"
  | "contextError"
  | "cost"
  | "tokens"
  | "cacheHit"
  | "cacheHitWarn"
  | "cacheHitError"
  | "queue"
  | "separator"
  | "border";

// Color scheme mapping semantic names to actual colors
export type ColorScheme = Partial<Record<SemanticColor, ColorValue>>;

/**
 * Semantic design tokens (vNext). Presets fill abstract roles; the segment
 * colors above are derived from them. See src/config/tokens.ts for the mapping
 * and the default palette.
 */
export interface WishcraftTokens {
  /** Deck background. */
  surface: ColorValue;
  /** Raised areas: headers, footers, selected rows. */
  surfaceRaised: ColorValue;
  text: ColorValue;
  textMuted: ColorValue;
  primary: ColorValue;
  secondary: ColorValue;
  accent: ColorValue;
  success: ColorValue;
  warning: ColorValue;
  error: ColorValue;
  /** Focused control or active route. */
  focus: ColorValue;
  /** Selected row background. */
  selection: ColorValue;
  /** Resting motion, e.g. a still rail. */
  motionDim: ColorValue;
  /** The travelling head of a sweep. */
  motionHot: ColorValue;
  /** Cells just behind the head. */
  motionTrail: ColorValue;
}

export type TokenRole = keyof WishcraftTokens;

/** Motion catalog id, e.g. `ember-relay`. */
export type MotionRef = string;

/**
 * Machine-written generator definition for a composer-customized motion.
 * The map key is the motion id; keeping the id out of the value avoids two
 * copies that can disagree in settings.json.
 */
export interface CustomMotionDefinition {
  name: string;
  geometry: MotionGeometry;
  intervalMs: number;
  trail: number;
  direction: "forward" | "reverse";
  ease: MotionGenerator["ease"];
  fallbackGlyph: string;
  colorRole: MotionColorRole;
  channels: MotionChannel[];
  loop: MotionLoop;
  description: string;
}

export type StructuralPresetName =
  | "lanternwake"
  | "threadbound"
  | "scryglass"
  | "runebloom"
  | "moonwell"
  | "hexforge"
  | "vellum"
  | "wisp"
  | "starweave"
  | "crucible";

export const STRUCTURAL_PRESET_NAMES = [
  "lanternwake",
  "threadbound",
  "scryglass",
  "runebloom",
  "moonwell",
  "hexforge",
  "vellum",
  "wisp",
  "starweave",
  "crucible",
] as const satisfies readonly StructuralPresetName[];

export const CHROME_FRAMES = ["rounded", "square", "double", "minimal", "borderless"] as const;
export type ChromeFrame = (typeof CHROME_FRAMES)[number];
export const CHROME_DENSITIES = ["compact", "medium", "spacious"] as const;
export type ChromeDensity = (typeof CHROME_DENSITIES)[number];

export const FOOTER_FOCUSES = ["balanced", "workspace", "telemetry"] as const;
export type FooterFocus = (typeof FOOTER_FOCUSES)[number];

export interface ChromeSpec {
  frame: ChromeFrame;
  corners: { tl: string; tr: string; bl: string; br: string };
  dividers: { horizontal: string; vertical: string; cross: string; joinLeft?: string; joinRight?: string };
  density: ChromeDensity;
}

export const SIGNAL_LAYOUTS = [
  "operator", "standard", "capsule", "woven", "sparse", "block",
  "arc", "editorial", "fluid", "constellation", "cell",
] as const;
export type SignalLayout = (typeof SIGNAL_LAYOUTS)[number];

export interface SignalSpec {
  indicator?: SignalIndicator;
  layout: SignalLayout;
  separators: {
    left: string;
    right: string;
    subLeft?: string;
    subRight?: string;
  };
  caps: {
    leftOpen?: string;
    leftClose?: string;
    rightOpen?: string;
    rightClose?: string;
  };
  /** Signature lane animation from the motion catalog. */
  animation: MotionRef;
}

export type DeckNavigation = "tabs" | "rail" | "minimal";
export type DeckPanelStyle = "framed" | "borderless" | "inset";
export type DeckActivityStyle = "pulse" | "bar" | "none";

export interface DeckSpec {
  navigation: DeckNavigation;
  panelStyle: DeckPanelStyle;
  activityStyle: DeckActivityStyle;
}

export interface WelcomeSpec {
  lantern: boolean;
  ambient: boolean;
  motionId?: MotionRef;
}

export type GlyphMode = "nerd" | "ascii" | "auto";
export type ContrastMode = "standard" | "high";

export interface GlyphSet {
  mode: GlyphMode;
  /** Leading ornament for the model segment (Nerd). */
  model?: string;
  /** ASCII fallback for the model ornament. */
  modelAscii?: string;
  /** Default segment marker (Nerd). */
  segment?: string;
  /** ASCII fallback for segment markers. */
  segmentAscii?: string;
}

/** vNext structural personality: tokens, chrome, signal grammar, motion, deck, welcome, glyphs. */

export interface StructuralPresetDef {
  name: StructuralPresetName;
  displayName: string;
  description: string;
  tokens: Partial<WishcraftTokens>;
  chrome: ChromeSpec;
  signal: SignalSpec;
  motion: Partial<Record<MotionEvent, MotionRef>>;
  deck: DeckSpec;
  welcome: WelcomeSpec;
  glyphs: GlyphSet;
}

/**
 * Decoupled appearance layers. Each field can point at a different structural
 * preset so palette, signal layout, chrome, and motion stay independent.
 */
export interface AppearanceAccessibility {
  /** high = stronger foreground/background separation; standard = preset contrast. */
  contrast?: ContrastMode;
  /** on = force ASCII glyphs; off/unset = auto. */
  ascii?: boolean;
  /** on = cap full motion at reduced; off/unset = host/user level decides. */
  reducedMotion?: boolean;
}

export interface AppearanceMixConfig {
  base?: StructuralPresetName;
  palette?: StructuralPresetName;
  signalLayout?: StructuralPresetName;
  chrome?: StructuralPresetName;
  glyphs?: StructuralPresetName;
  deck?: StructuralPresetName;
  welcome?: StructuralPresetName;
  motion?: StructuralPresetName | Partial<Record<MotionEvent, MotionRef>>;
  /** Composer-customized generator definitions, keyed by their custom motion id. */
  customMotions?: Record<string, CustomMotionDefinition>;
  /** User token overrides, applied after the selected palette preset. */
  tokens?: Partial<WishcraftTokens>;
  /** Direct chrome overrides, independent of the chrome preset layer. */
  chromeFrame?: ChromeFrame;
  chromeDensity?: ChromeDensity;
  /** Status-line spacing density; independent of panel chrome density. */
  footerDensity?: ChromeDensity;
  footerFocus?: FooterFocus;
  /** Direct welcome-surface overrides. */
  welcomeLantern?: boolean;
  welcomeAmbient?: boolean;
  welcomeMotionId?: MotionRef;
  /** Persisted accessibility preferences. */
  accessibility?: AppearanceAccessibility;
}

export interface ResolvedAppearance {
  base: StructuralPresetName;
  tokens: WishcraftTokens;
  chrome: ChromeSpec;
  signal: SignalSpec;
  motion: Partial<Record<MotionEvent, MotionRef>>;
  deck: DeckSpec;
  welcome: WelcomeSpec;
  glyphs: GlyphSet;
}

// Built-in segment identifiers
