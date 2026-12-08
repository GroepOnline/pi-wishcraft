import type { PowerlineConfig } from "../../config/powerline-config.ts";
import type { StatusLinePreset } from "../../config/types.ts";
import { SETTING_DEFAULTS } from "../../config/settings-registry.ts";
import { PRESETS } from "../../config/presets.ts";
import { BashTranscriptStore } from "../../../bash-mode/transcript.ts";
import { BashCompletionEngine } from "../../../bash-mode/completion.ts";
import { PowerlineQueueStore } from "../../../queue/store.ts";
import { SessionUsageCache } from "../../usage/ledger.ts";
import { CoreContextUsageCache } from "../../usage/context.ts";
import { createWelcomeDismissScheduler } from "../../welcome/auto-dismiss.ts";
import { createRenderScheduler } from "../../render/timer.ts";
import { MotionScheduler, policyFromEnvironment } from "../../motion/index.ts";
import { createPowerlinePaint } from "../../motion/paint.ts";
import { createSignalRuntime } from "../../signal/controller.ts";
import { createCinemaBuffer } from "../../session/cinema.ts";
import { resolveShortcutConfig, parseBashModeSettings } from "./shortcuts-config.ts";
import {
  EDITOR_STATUS_DEFER_MS,
  MOTION_WIDGET_PUSH_MS,
  STATUS_RENDER_DEBOUNCE_MS,
} from "./constants.ts";
import { SessionScope } from "../../core/disposable.ts";
import type { RuntimeState } from "./types.ts";

// ═══════════════════════════════════════════════════════════════════════════
// Configuration
// ═══════════════════════════════════════════════════════════════════════════

export let config: PowerlineConfig = {
  preset: SETTING_DEFAULTS["powerline.preset"],
  customItems: [],
  disabledSegments: [],
  invalidDisabledSegments: [],
  layout: null,
  invalidLayoutSegments: [],
  separator: null,
  segmentOptions: {},
  placement: SETTING_DEFAULTS["powerline.placement"],
  invalidPlacement: null,
  welcome: SETTING_DEFAULTS["powerline.welcome"],
  stashSharpSShortcut: false,
  costAlert: null,
  customItemsAuto: false,
  queue: { captureSigil: "#", retentionHours: 24 },
  workingVibes: {},
  segments: {},
  presets: {},
  segmentLabels: {},
  appearance: {},
  accessibility: {},
  motionLevel: SETTING_DEFAULTS["powerline.motionLevel"],
};

export function setConfig(next: PowerlineConfig): void {
  config = next;
}

export let customCompactionEnabled = false;

export function setCustomCompactionEnabled(next: boolean): void {
  customCompactionEnabled = next;
}

export const PRESET_NAMES = Object.keys(PRESETS) as StatusLinePreset[];

export function isValidPreset(value: unknown): value is StatusLinePreset {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(PRESETS, value)
  );
}

export function normalizePreset(value: unknown): StatusLinePreset | null {
  if (typeof value !== "string") {
    return null;
  }

  const preset = value.trim().toLowerCase();
  return isValidPreset(preset) ? preset : null;
}

// ═══════════════════════════════════════════════════════════════════════════
// Runtime state
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Leaf behaviours the hub needs at construction time, injected instead of
 * imported.
 *
 * `core/` is the hub: it may not import an extension leaf (AGENTS.md, enforced by
 * `bun run boundaries`). Reading the persisted stash history and dismissing the
 * welcome overlay are leaf jobs, so the wiring point — `activate.ts`, which is
 * allowed to reach both — hands them in. The defaults keep a bare
 * `createRuntimeState(settings)` working (tests, previews) with the same
 * observable behaviour a fresh session has: no restored stash, no overlay to
 * dismiss.
 */
export interface RuntimeStateDeps {
  readStashedPromptHistory?: () => string[];
  dismissWelcome?: (rt: RuntimeState, ctx: unknown) => void;
}

export function createRuntimeState(
  startupSettings: Record<string, unknown>,
  deps: RuntimeStateDeps = {},
): RuntimeState {
  const readStashedPromptHistory = deps.readStashedPromptHistory ?? (() => []);
  const dismissWelcome = deps.dismissWelcome ?? (() => {});
  const resolvedShortcuts = resolveShortcutConfig(startupSettings);
  const bashModeSettings = parseBashModeSettings(
    startupSettings,
    resolvedShortcuts,
  );

  const rt = {
    enabled: true,
    sessionStartTime: Date.now(),
    sessionGeneration: 0,
    sessionScope: new SessionScope(0),
    currentCtx: null,
    footerDataRef: null,
    getThinkingLevelFn: null,
    currentThinkingLevel: null,
    approximateContextUsage: null,
    liveAssistantUsage: null,
    lastAssistantAt: null,
    lastCompactionAt: null,
    isStreaming: false,
    tuiRef: null,
    rpcWidgetRefresh: null,
    restoreFooterStatusRepaintHook: null,
    stashShortcutInputUnsubscribe: null,
    dismissWelcomeOverlay: null,
    welcomeHeaderActive: false,
    welcomeOverlayShouldDismiss: false,
    lastUserPrompt: "",
    turnStartedAt: null,
    showLastPrompt: true,
    stashedEditorText: null,
    stashedPromptHistory: readStashedPromptHistory(),
    currentEditor: null,
    costAlertNotified: false,
    tokenBudgetNotifiedLevel: 0,
    tokenBudgetSnapshot: { day: "", dailyLimit: null, dailyUsed: 0 },
    bashModeActive: false,
    bashTranscript: new BashTranscriptStore(bashModeSettings),
    bashCompletionEngine: new BashCompletionEngine(),
    shellSession: null,
    studioAbort: null,
    queueStore: new PowerlineQueueStore(),
    powerlineCompacting: false,
    deliverAfterRetrySettles: false,
    queueDeliveryTimer: null,

    lastLayoutWidth: 0,
    lastLayoutResult: null,
    layoutParts: null,
    railDirty: false,
    lastLayoutTimestamp: 0,
    layoutDirty: true,
    forceNextLayoutRecompute: false,
    lastEditorInputAt: 0,

    tokenStatsCache: new SessionUsageCache(),
    coreContextUsageCache: new CoreContextUsageCache(),
    sessionUsageBaseline: null,

    resolvedShortcuts,
    bashModeSettings,
    motionPolicy: policyFromEnvironment(process.env, config.motionLevel, config.accessibility.reducedMotion),
    signal: createSignalRuntime(),
    cinema: createCinemaBuffer(),
  } as RuntimeState;

  rt.welcomeDismissScheduler = createWelcomeDismissScheduler({
    dismiss: (ctx: unknown) => dismissWelcome(rt, ctx),
    getGeneration: () => rt.sessionGeneration,
    isEnabled: () => rt.enabled,
  });

  rt.statusRenderScheduler = createRenderScheduler(() => {
    const msSinceInput = Date.now() - rt.lastEditorInputAt;
    if (
      rt.layoutDirty &&
      !rt.forceNextLayoutRecompute &&
      msSinceInput < EDITOR_STATUS_DEFER_MS
    ) {
      rt.statusRenderScheduler.schedule(
        Math.max(0, EDITOR_STATUS_DEFER_MS - msSinceInput),
      );
      return;
    }

    rt.tuiRef?.requestRender();
    rt.rpcWidgetRefresh?.();
  }, STATUS_RENDER_DEBOUNCE_MS);

  // Remote widgets are a JSON channel, not a terminal: pushing every animated
  // frame would multiply RPC traffic for motion the host cannot draw. The TUI
  // repaints at the authored cadence; the RPC mirror follows at ~10 Hz, with a
  // trailing push so a finite gesture still ends on its final frame instead of
  // freezing the mirror wherever the throttle happened to cut it off.
  let motionWidgetScope: SessionScope | undefined;
  let lastMotionWidgetPush = 0;
  let motionWidgetTimer: ReturnType<typeof setTimeout> | null = null;
  const pushMotionWidget = (): void => {
    lastMotionWidgetPush = Date.now();
    rt.rpcWidgetRefresh?.();
  };
  const queueMotionWidgetPush = (now: number): void => {
    const scope = rt.sessionScope;
    if (scope.isClosed) return;
    if (motionWidgetScope !== scope) {
      motionWidgetScope = scope;
      scope.track("motion-widget-refresh", () => {
        if (motionWidgetTimer !== null) clearTimeout(motionWidgetTimer);
        motionWidgetTimer = null;
        lastMotionWidgetPush = 0;
        motionWidgetScope = undefined;
      });
    }
    const wait = MOTION_WIDGET_PUSH_MS - (now - lastMotionWidgetPush);
    if (wait <= 0) {
      if (motionWidgetTimer !== null) {
        clearTimeout(motionWidgetTimer);
        motionWidgetTimer = null;
      }
      pushMotionWidget();
      return;
    }
    if (motionWidgetTimer !== null) return;
    motionWidgetTimer = setTimeout(() => {
      motionWidgetTimer = null;
      pushMotionWidget();
    }, wait);
    motionWidgetTimer.unref?.();
  };
  rt.motionScheduler = new MotionScheduler({
    requestRender: (overlayOnly = false) => {
      rt.tuiRef?.requestRender();
      // A full-screen overlay (the welcome boot reveal) covers both the rail
      // and the RPC mirror, so its frames repaint the screen and nothing else.
      if (overlayOnly) return;
      // Motion only changes the Signal rail; segment data remains cached.
      rt.railDirty = true;
      queueMotionWidgetPush(Date.now());
    },
  });

  rt.paint = createPowerlinePaint({
    scheduler: rt.motionScheduler,
    getStreaming: () => rt.isStreaming,
    getThinkingLevel: () =>
      rt.currentThinkingLevel ?? rt.getThinkingLevelFn?.() ?? null,
    getPolicy: () => rt.motionPolicy,
  });

  return rt;
}
