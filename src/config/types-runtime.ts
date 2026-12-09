/**
 * Runtime observation types: git status, queue summary, usage and the
 * `SegmentContext` every segment renderer receives.
 *
 * Split out of `types.ts` when that file crossed the 450-line convention.
 */

import type {
  ColorScheme,
  ColorValue,
  ThemeLike,
  WishcraftTokens,
  AppearanceAccessibility,
} from "./types-appearance.ts";
import type {
  CustomStatusItem,
  StatusLineSegmentId,
  StatusLineSegmentOptions,
  StatusLineSeparatorStyle,
} from "./types-segments.ts";

export interface GitStatus {
  branch: string | null;
  staged: number;
  unstaged: number;
  untracked: number;
  /** Commits ahead of the configured upstream branch. */
  ahead: number;
  /** Commits behind the configured upstream branch. */
  behind: number;
  /** Latest commit on HEAD: short hash plus subject line. */
  commit: { short: string; subject: string } | null;
}

// Usage statistics
export interface QueueSummary {
  queueCount: number;
  ideaCount: number;
  blockedCount: number;
  compacting: boolean;
  leadingText: string | null;
  leadingIntent: "steer" | "follow-up" | "post-compact" | "idea" | null;
  leadingStatus: "queued" | "blocked" | "delivering" | "sent" | "failed" | null;
}

export interface RequestCacheUsage {
  input: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface UsageStats {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
  // Cumulative cost of subagent child runs (e.g. /parallel, /worker) launched from this session.
  subagentCost: number;
}

// Context passed to segment render functions
export interface SegmentContext {
  // From pi-mono
  model:
    | {
        id: string;
        name?: string;
        provider?: string;
        providerId?: string;
        providerName?: string;
        reasoning?: boolean;
        contextWindow?: number;
      }
    | undefined;
  thinkingLevel: string;
  sessionId: string | undefined;
  sessionName?: string | undefined;
  cwd?: string;

  // Computed
  usageStats: UsageStats;
  /** Latest usable assistant request's cache split; undefined after compaction/model_change. */
  lastRequestCache?: RequestCacheUsage;
  contextTokens: number | null;
  contextPercent: number | null;
  /** True when the context numbers come from the post-compaction estimate. */
  contextApproximate: boolean;
  contextWindow: number;
  autoCompactEnabled: boolean;
  customCompactionEnabled: boolean;
  usingSubscription: boolean;
  queueSummary: QueueSummary;
  sessionStartTime: number;
  shellModeActive: boolean;
  shellRunning: boolean;
  shellName: string | null;
  shellCwd: string | null;

  // Git
  git: GitStatus;

  // Extension statuses
  extensionStatuses: ReadonlyMap<string, string>;
  hiddenExtensionStatusKeys: ReadonlySet<string>;
  customItemsById: ReadonlyMap<string, CustomStatusItem>;
  /** Explicit custom items + auto-promoted status items (customItems.auto). */
  effectiveCustomItems: readonly CustomStatusItem[];

  // Options
  options: StatusLineSegmentOptions;
  /** Operator accessibility preferences that affect segment fallbacks. */
  accessibility?: AppearanceAccessibility;
  /** Per-segment custom text labels (from powerline.segmentLabels). */
  segmentLabels: ReadonlyMap<string, string>;

  /** Daily token budget progress (wishcraft.tokenBudget.daily). */
  tokenBudget?: { dailyLimit: number | null; dailyUsed: number };

  // Theming
  theme: ThemeLike;
  colors: ColorScheme;
}

// Rendered segment output
export interface RenderedSegment {
  content: string;
  visible: boolean;
}

// Segment definition
export interface StatusLineSegment {
  id: StatusLineSegmentId;
  render(ctx: SegmentContext): RenderedSegment;
}

// User-defined computed segment (configured via settings, no TS needed)
export type CustomSegmentConfig =
  | {
      type: "command";
      command: string;
      prefix?: string;
      color?: ColorValue;
      /** Cache command output for this many ms to avoid re-running every paint */
      cacheMs?: number;
    }
  | {
      type: "env";
      env: string;
      prefix?: string;
      color?: ColorValue;
      fallback?: string;
    }
  | {
      type: "static";
      text: string;
      prefix?: string;
      color?: ColorValue;
    };

// User-defined preset (configured via settings, merges with built-ins)
export interface CustomPresetConfig {
  left?: StatusLineSegmentId[];
  right?: StatusLineSegmentId[];
  secondary?: StatusLineSegmentId[];
  separator?: StatusLineSeparatorStyle;
  colors?: ColorScheme;
  segmentOptions?: StatusLineSegmentOptions;
  /** Semantic design tokens; `colors` entries still win over derived values. */
  tokens?: Partial<WishcraftTokens>;
}

/** Opt-in Pi 1.0+ runtime toggles parsed from wishcraft settings. */
export interface IdeasToolRuntimeConfig {
  ideasToolEnabled: boolean;
}

/** Structured payload for `wishcraft:idea` custom session entries. */
export interface WishcraftIdeaEntryData {
  id?: string;
  text?: string;
  reviewStatus?: "idea" | "in-progress" | "done" | string;
  tags?: string[];
  target?: string;
}

/** Structured payload for `wishcraft:repair` custom session entries. */
export interface WishcraftRepairEntryData {
  tool?: string;
  repairs?: string[];
  summary?: string;
  detail?: string;
}

/** Structured payload for `wishcraft:bash` custom session entries. */
export interface WishcraftBashEntryData {
  command?: string;
  exitCode?: number;
  durationMs?: number;
  cwd?: string;
  outputPreview?: string;
}
