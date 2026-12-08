import type { ExtensionContext, ReadonlyFooterDataProvider } from "@earendil-works/pi-coding-agent";

import type { SessionScope } from "../../core/disposable.ts";
import type { BashModeSettings } from "../../../bash-mode/types.ts";
import type { BashTranscriptStore } from "../../../bash-mode/transcript.ts";
import type { BashCompletionEngine } from "../../../bash-mode/completion.ts";
import type { ManagedShellSessionLike } from "../../../bash-mode/types.ts";
import type { PowerlineQueueStore } from "../../../queue/store.ts";
import type {
  SessionAssistantUsage,
  SessionUsageCache,
} from "../../usage/ledger.ts";
import type { CoreContextUsageCache } from "../../usage/context.ts";
import type { TokenBudgetSnapshot } from "../../usage/token-budget.ts";
import type { UsageTotals } from "../../usage/usage-store.ts";
import type { WelcomeDismissScheduler } from "../../welcome/auto-dismiss.ts";
import type { RenderScheduler } from "../../render/timer.ts";
import type { MotionPolicy, MotionScheduler } from "../../motion/index.ts";
import type { CinemaBuffer } from "../../session/cinema.ts";
import type { SignalRuntime } from "../../signal/controller.ts";

export type ShortcutBinding = string | null;

export interface PowerlineShortcuts {
  stashHistory: ShortcutBinding;
  copyEditor: ShortcutBinding;
  cutEditor: ShortcutBinding;
  ideaCapture: ShortcutBinding;
  queueOpen: ShortcutBinding;
  editorStart: ShortcutBinding;
  editorEnd: ShortcutBinding;
  /** Open the powerline main menu (navigate segments / configure / info). */
  menu: ShortcutBinding;
  /** Open the powerline info view (full open-ports list, TPS detail). */
  info: ShortcutBinding;
}

export type PowerlineShortcutKey = keyof PowerlineShortcuts;
export type PowerlineShortcutAction =
  | { kind: "stashHistory" }
  | { kind: "copyEditor" }
  | { kind: "cutEditor" }
  | { kind: "ideaCapture" }
  | { kind: "queueOpen" }
  | { kind: "bashMode" }
  | { kind: "powerlineMenu" }
  | { kind: "powerlineInfo" };

export interface RuntimeState {
  enabled: boolean;
  sessionStartTime: number;
  sessionGeneration: number;
  /**
   * Resources owned by the current session (timers, subscriptions, hooks). The
   * start handler opens a fresh scope and registers what it creates; shutdown
   * disposes it LIFO so nothing outlives the session it belongs to.
   */
  sessionScope: SessionScope;
  currentCtx: any;
  openSettings?: (ctx: ExtensionContext) => Promise<void>;
  footerDataRef: ReadonlyFooterDataProvider | null;
  getThinkingLevelFn: (() => string) | null;
  currentThinkingLevel: string | null;
  approximateContextUsage: import("../../usage/context.ts").CoreContextUsage | null;
  liveAssistantUsage: SessionAssistantUsage | null;
  /** Wall time of the last assistant usage write — orders it against compaction. */
  lastAssistantAt: number | null;
  /** Wall time of the last session_compact — null before any compaction. */
  lastCompactionAt: number | null;
  isStreaming: boolean;
  tuiRef: any;
  /** Pushes fresh widget string[] over the rpc UI subprotocol; null under tui. */
  rpcWidgetRefresh: (() => void) | null;
  restoreFooterStatusRepaintHook: (() => void) | null;
  stashShortcutInputUnsubscribe: (() => void) | null;
  dismissWelcomeOverlay: (() => void) | null;
  welcomeHeaderActive: boolean;
  welcomeOverlayShouldDismiss: boolean;
  lastUserPrompt: string;
  /**
   * Timestamp (ms) of the current turn's `agent_start`; null between turns.
   * Only the first TPS sample of a turn carries it as a ring marker.
   */
  turnStartedAt: number | null;
  showLastPrompt: boolean;
  stashedEditorText: string | null;
  stashedPromptHistory: string[];
  currentEditor: any;
  /** True once the configured `costAlert` threshold has been notified this session. */
  costAlertNotified: boolean;
  /** Highest daily-budget warning already shown this session (0 / 80 / 100). */
  tokenBudgetNotifiedLevel: 0 | 80 | 100;
  /** Event-driven token-budget snapshot consumed by render paths without disk I/O. */
  tokenBudgetSnapshot: TokenBudgetSnapshot;
  bashModeActive: boolean;
  bashTranscript: BashTranscriptStore;
  bashCompletionEngine: BashCompletionEngine;
  shellSession: ManagedShellSessionLike | null;
  studioAbort: AbortController | null;
  queueStore: PowerlineQueueStore;
  powerlineCompacting: boolean;
  deliverAfterRetrySettles: boolean;
  queueDeliveryTimer: ReturnType<typeof setTimeout> | null;

  // Cache for the top and secondary powerline widgets.
  lastLayoutWidth: number;
  lastLayoutResult: {
    topContent: string;
    secondaryContent: string;
  } | null;
  /** Cached segment parts for rail-only recomposes; null = full rebuild. */
  layoutParts: {
    parts: import("../../render/v2-entry.ts").StatusLineParts;
    options: import("../../render/v2-entry.ts").StatusLineV2Options;
  } | null;
  /** A motion tick changed only the rail — recompose, don't re-render segments. */
  railDirty: boolean;
  lastLayoutTimestamp: number;
  layoutDirty: boolean;
  forceNextLayoutRecompute: boolean;
  lastEditorInputAt: number;

  // Cache for token counting: avoid re-scanning the full session event list
  // on every render (250ms-1s cadence). Revalidates the trailing event's
  // stats signature so in-place streaming updates are not served stale.
  // Billing spans the whole session file; branch-shaped context fields stay
  // on the active branch (see SessionUsageCache in usage/ledger.ts).
  tokenStatsCache: SessionUsageCache;
  coreContextUsageCache: CoreContextUsageCache;
  /**
   * Session-ledger totals last flushed into wishcraft-usage.json. The file
   * records per-event deltas of the same billed usage the bar shows, so the
   * daily budget and the status line can never disagree on what counted.
   */
  sessionUsageBaseline: UsageTotals | null;

  resolvedShortcuts: PowerlineShortcuts;
  bashModeSettings: BashModeSettings;

  welcomeDismissScheduler: WelcomeDismissScheduler<any>;
  statusRenderScheduler: RenderScheduler;
  paint: import("../../motion/types.ts").PowerlinePaint;
  /** The single shared clock for every Wishcraft animation surface. */
  motionScheduler: MotionScheduler;
  motionPolicy: MotionPolicy;
  /** Live Signal event, motion frame, and activity label. */
  signal: SignalRuntime;
  /** Bounded reel of what this session did, replayed by the Deck's Cinema route. */
  cinema: CinemaBuffer;
}