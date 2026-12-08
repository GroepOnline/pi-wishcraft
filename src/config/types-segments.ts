/**
 * Status-line segment types: ids, per-segment options, layout, custom items and
 * the preset shape that binds them.
 *
 * Split out of `types.ts` when that file crossed the 450-line convention.
 */
import type { MotionEvent } from "../motion/types.ts";
import type { CostCurrencyCode } from "../usage/rates.ts";

import type {
  ChromeSpec,
  ColorScheme,
  ColorValue,
  DeckSpec,
  GlyphSet,
  MotionRef,
  SignalSpec,
  WelcomeSpec,
  WishcraftTokens,
} from "./types-appearance.ts";

export const BUILTIN_STATUS_LINE_SEGMENT_IDS = [
  "model",
  "shell_mode",
  "path",
  "git",
  "subagents",
  "queue",
  "token_in",
  "token_out",
  "token_total",
  "cost",
  "context_pct",
  "context_total",
  "budget",
  "time_spent",
  "time",
  "session",
  "hostname",
  "cache_read",
  "cache_write",
  "thinking",
  "tps",
  "open_ports",
  "extension_statuses",
] as const;

export type BuiltinStatusLineSegmentId =
  (typeof BUILTIN_STATUS_LINE_SEGMENT_IDS)[number];

// Segment identifiers (built-in + dynamically registered custom items)
export type StatusLineSegmentId =
  BuiltinStatusLineSegmentId | `custom:${string}`;

// Separator styles
export type StatusLineSeparatorStyle =
  | "powerline"
  | "powerline-thin"
  | "slash"
  | "pipe"
  | "block"
  | "none"
  | "ascii"
  | "dot"
  | "chevron"
  | "star"
  | "blunt"
  | "rounded"
  | "diamond"
  | "double";

// Preset names
export type PowerlinePlacement = "above" | "below";

export type StatusLinePreset =
  | "default"
  | "minimal"
  | "compact"
  | "full"
  | "nerd"
  | "ascii"
  | "chef"
  | "chef-calm"
  // vNext Structural Signature Presets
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

// Optional `{value}` template override shared by all segment option groups.
// Replaces `{value}` in the rendered value text (e.g. "{value} tok/s").
export interface SegmentFormatOption {
  template?: string;
}

// Per-segment options
export interface StatusLineSegmentOptions {
  model?: SegmentFormatOption & {
    showThinkingLevel?: boolean;
    display?: "name" | "qualified";
  };
  path?: SegmentFormatOption & {
    mode?: "basename" | "abbreviated" | "full";
    maxLength?: number;
  };
  git?: SegmentFormatOption & {
    showBranch?: boolean;
    showStaged?: boolean;
    showUnstaged?: boolean;
    showUntracked?: boolean;
    polling?: "full" | "branch" | "off";
    /** Replace the branch icon with the origin remote's host logo
     * (GitHub/GitLab/Bitbucket, or a generic git logo). Default false. */
    hostIcon?: boolean;
    /** Show the upstream ahead/behind commit counts (↑/↓). Default true. */
    showAheadBehind?: boolean;
    /** Show the latest commit on HEAD (short hash + subject). Default true. */
    showCommit?: boolean;
    /** Max length of the commit subject before truncation. Default 24. */
    maxCommitSubjectLength?: number;
  };
  time?: SegmentFormatOption & { format?: "12h" | "24h"; showSeconds?: boolean };
  cost?: SegmentFormatOption & {
    subscriptionDisplay?: "subscription" | "reported-cost" | "both";
    currency?: CostCurrencyCode;
  };
  context?: SegmentFormatOption & { format?: "full" | "percent" | "adaptive"; meter?: "bar" | "text" | "ascii" };
  cache_read?: SegmentFormatOption & {
    format?: "tokens" | "percent" | "both" | "request" | "session-request";
  };
  openPorts?: SegmentFormatOption & {
    /** Include UDP listeners (mDNS/DHCP/ephemeral) in the count. Default false. */
    includeUdp?: boolean;
    /**
     * SSH host to probe instead of the local machine (fleet open-ports).
     * Best-effort, opt-in: requires passwordless/agent SSH to that host and
     * falls back to `?` when the probe cannot run.
     */
    host?: string;
  };
  tps?: SegmentFormatOption & {
    /** Sliding rate window length in ms (default 1000; wider = smoother, e.g. 2000 for fast models). */
    windowMs?: number;
    /** Show both rates, generated tokens only, or prompt/input throughput only. */
    mode?: "both" | "out" | "in";
  };
}

export type CustomItemPosition = "left" | "right" | "secondary";

export interface StatusLineLayout {
  left?: StatusLineSegmentId[];
  right?: StatusLineSegmentId[];
  secondary?: StatusLineSegmentId[];
}

export interface CustomStatusItem {
  id: string;
  statusKey: string;
  position: CustomItemPosition;
  color?: ColorValue;
  /** Trust ANSI colors embedded in the status value; skips the `color` wrap. */
  selfColorize: boolean;
  prefix?: string;
  hideWhenMissing: boolean;
  excludeFromExtensionStatuses: boolean;
}


export interface PresetDef {
  leftSegments: StatusLineSegmentId[];
  rightSegments: StatusLineSegmentId[];
  /** Secondary row segments (shown in footer, above sub bar) */
  secondarySegments?: StatusLineSegmentId[];
  separator: StatusLineSeparatorStyle;
  segmentOptions?: StatusLineSegmentOptions;
  /** Color scheme for this preset */
  colors?: ColorScheme;
  /**
   * Semantic design tokens (vNext). When present, `colors` is derived from these
   * and any explicit `colors` entry still wins. Optional, so the presets that
   * predate tokens keep rendering exactly as before.
   */
  tokens?: Partial<WishcraftTokens>;
  /** Deck and overlay frame geometry (vNext). */
  chrome?: ChromeSpec;
  /** Signal lane grammar and separators (vNext). */
  signal?: SignalSpec;
  /** Per-event motion overrides (vNext). */
  motion?: Partial<Record<MotionEvent, MotionRef>>;
  /** Deck navigation and panel chrome (vNext). */
  deck?: DeckSpec;
  /** Welcome screen lantern and ambient motion (vNext). */
  welcome?: WelcomeSpec;
  /** Nerd / ASCII glyph grammar (vNext). */
  glyphs?: GlyphSet;
}

// Separator definition
export interface SeparatorDef {
  left: string;
  right: string;
  endCaps?: {
    left: string;
    right: string;
    useBgAsFg: boolean;
  };
}

// Git status data
