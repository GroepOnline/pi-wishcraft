import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { BashCompletionEngine } from "../../../bash-mode/completion.ts";
import { BashTranscriptStore } from "../../../bash-mode/transcript.ts";
import { parsePowerlineConfig } from "../../config/powerline-config.ts";
import { registerCustomPresets } from "../../config/presets.ts";
import { policyFromEnvironment } from "../../motion/accessibility.ts";
import { parseMotionSettings } from "../../motion/policy.ts";
import { registerCustomSegments } from "../../segments/index.ts";
import { settleSignal } from "../../signal/integration.ts";
import { createCinemaBuffer } from "../../session/cinema.ts";
import { estimateUnknownContextUsage } from "../../usage/context.ts";
import { tpsSamples } from "../../usage/tps-ring.ts";
import { initVibeManager, setVibeWorkingMessageColor } from "../../working-vibes/index.ts";
import { maybeNotifyPeerGuard } from "../core/peer-guard.ts";
import { PRESET_NAMES, config, setConfig, setCustomCompactionEnabled } from "../core/state.ts";
import { readPersistedStashHistory } from "../history/stash-history.ts";
import { getQueueContext } from "../queue/queue-context.ts";
import { detectCustomCompactionEnabled, readSettings } from "../settings/settings-io.ts";
import { parseBashModeSettings, resolveShortcutConfig } from "../shortcuts/shortcuts-config.ts";
import { bindSkillsCountPublisher, clearSkillsCountPublisher } from "../skills/skill-status.ts";
import { setupCustomEditor } from "../ui/custom-editor.ts";
import { warnInvalidSegmentSettings } from "../ui/layout.ts";
import { installRpcWidgets } from "../ui/rpc-widgets.ts";
import { dismissWelcome } from "../welcome/welcome-control.ts";
import { setupWelcomeHeader, setupWelcomeOverlay } from "../welcome/welcome-integration.ts";
import { maybeNotifyTokenBudget } from "./session-notifications.ts";
import { SessionScope } from "../../core/disposable.ts";
import type { RuntimeState } from "../core/types.ts";
import { shouldShowStartupWelcome } from "./startup-welcome.ts";

/**
 * Session lifecycle — session_start — reset runtime state and wire the UI for a new session.
 *
 * Split out of session-lifecycle.ts so one event family owns one module. The
 * composer there registers them in the original order.
 */
export function registerSessionStart(
  pi: ExtensionAPI,
  rt: RuntimeState,
): void {
  pi.on("session_start", async (event, ctx) => {
    // A previous session's resources must be gone before this one registers its
    // own; the scope is the owner, so a switch cannot leave a timer behind.
    rt.sessionScope.disposeAll();
    settleSignal(rt);
    clearSkillsCountPublisher();
    rt.shellSession?.dispose();
    rt.shellSession = null;
    rt.sessionGeneration++;
    rt.sessionStartTime = Date.now();
    // TPS samples are a process-global ring for the render hot path; they must
    // not outlive the session whose usage counters they describe.
    tpsSamples.length = 0;
    rt.currentCtx = ctx;
    // Reloaded sessions start without measured context tokens — estimate
    // from the restored branch so the bar shows ~x% instead of stale data.
    rt.approximateContextUsage =
      event.reason === "reload" ? estimateUnknownContextUsage(ctx) : null;
    setCustomCompactionEnabled(detectCustomCompactionEnabled(ctx.cwd));
    rt.lastUserPrompt = "";
    rt.isStreaming = false;
    rt.liveAssistantUsage = null;
    rt.costAlertNotified = false;
    rt.tokenBudgetNotifiedLevel = 0;
    rt.tokenBudgetSnapshot = { day: "", dailyLimit: null, dailyUsed: 0 };
    rt.sessionUsageBaseline = null;
    rt.powerlineCompacting = false;
    rt.deliverAfterRetrySettles = false;
    rt.stashedEditorText = null;
    // The reel belongs to the session it recorded: a fresh session starts
    // with an empty Cinema rather than the previous one's film.
    rt.cinema = createCinemaBuffer();

    const settings = readSettings(ctx.cwd);
    rt.resolvedShortcuts = resolveShortcutConfig(settings);
    rt.bashModeSettings = parseBashModeSettings(settings, rt.resolvedShortcuts);
    rt.showLastPrompt = settings.showLastPrompt !== false;
    setConfig(parsePowerlineConfig(settings.powerline, PRESET_NAMES));
    rt.motionPolicy = policyFromEnvironment(process.env, config.motionLevel, config.accessibility.reducedMotion);
    rt.paint.setSettings(parseMotionSettings(settings.wishcraft));
    rt.queueStore.setSentRetentionMs(
      config.queue.retentionHours * 60 * 60 * 1000,
    );
    registerCustomSegments(config.segments);
    registerCustomPresets(config.presets);
    warnInvalidSegmentSettings(ctx);
    maybeNotifyPeerGuard(ctx);
    rt.stashedPromptHistory = readPersistedStashHistory();
    rt.bashModeActive = false;
    rt.bashTranscript = new BashTranscriptStore(rt.bashModeSettings);
    rt.bashCompletionEngine = new BashCompletionEngine();

    rt.getThinkingLevelFn = () => ctx.thinkingLevel ?? "off";
    rt.currentThinkingLevel = rt.getThinkingLevelFn();

    // The resources this session creates. Each disposer reads the field at
    // dispose time, so a hook installed later in the session is still covered —
    // that is the difference between registering a resource and remembering to
    // add a teardown line for it.
    rt.sessionScope = new SessionScope(rt.sessionGeneration);
    const scope = rt.sessionScope;
    scope.track("status-render-scheduler", () => rt.statusRenderScheduler.cancel());
    scope.track("motion-scheduler", () => rt.motionScheduler.dispose());
    scope.track("welcome-dismiss-scheduler", () => rt.welcomeDismissScheduler.cancel());
    scope.track("shell-session", () => {
      rt.shellSession?.dispose();
      rt.shellSession = null;
    });
    scope.track("footer-status-repaint-hook", () => {
      rt.restoreFooterStatusRepaintHook?.();
      rt.restoreFooterStatusRepaintHook = null;
    });
    scope.track("stash-shortcut-subscription", () => {
      rt.stashShortcutInputUnsubscribe?.();
      rt.stashShortcutInputUnsubscribe = null;
    });
    scope.track("queue-delivery-timer", () => {
      if (rt.queueDeliveryTimer) {
        clearTimeout(rt.queueDeliveryTimer);
        rt.queueDeliveryTimer = null;
      }
    });

    if (ctx.hasUI) {
      ctx.ui.setStatus("stash", undefined);
      if (!rt.enabled || ctx.mode !== "rpc") bindSkillsCountPublisher(ctx);
      const pendingIdeas = rt.queueStore
        .activeItems(getQueueContext(ctx))
        .filter((item) => item.intent === "idea").length;
      if (pendingIdeas > 0) {
        ctx.ui.notify(
          `${pendingIdeas} idea${pendingIdeas === 1 ? "" : "s"} waiting — /ideas`,
          "info",
        );
      }
    }

    // Initialize vibe manager (needs modelRegistry from ctx)
    initVibeManager(ctx);
    setVibeWorkingMessageColor(config.workingVibes.color);

    if (rt.enabled && ctx.hasUI) {
      if (ctx.mode === "rpc") {
        // RPC hosts ignore component factories, so use string[] widgets.
        installRpcWidgets(rt, ctx);
        bindSkillsCountPublisher(ctx);
        if (shouldShowStartupWelcome(event.reason, config.welcome)) {
          ctx.ui.notify(
            `Wishcraft cockpit active (preset: ${config.preset})`,
            "info",
          );
        }
      } else {
        setupCustomEditor(pi, rt, ctx);
        if (shouldShowStartupWelcome(event.reason, config.welcome)) {
          if (settings.quietStartup === true) {
            setupWelcomeHeader(rt, ctx);
          } else {
            setupWelcomeOverlay(rt, ctx);
          }
        } else {
          dismissWelcome(rt, ctx);
        }
      }
      maybeNotifyTokenBudget(rt, ctx, settings);
    }
  });
}
