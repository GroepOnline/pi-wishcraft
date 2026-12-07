import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { effectiveAppearanceMix, resolveAppearanceMix } from "../../config/appearance.ts";
import { dispatchSignalEvent } from "../../signal/integration.ts";
import { recordMotionBeat } from "../../signal/cinema.ts";
import { getUsageTokenTotal, isSessionAssistantMessage } from "../../usage/ledger.ts";
import { onVibeAgentEnd, onVibeAgentStart, onVibeBeforeAgentStart } from "../../working-vibes/index.ts";
import { applyNativeWorkingIndicator, resetNativeWorkingIndicator } from "../../working-vibes/native-indicator.ts";
import { CONTEXT_STATUS_RENDER_MS } from "../core/constants.ts";
import { requestImmediateStatusRender, requestStatusRender, sampleTpsFromSession } from "../core/segment-context.ts";
import { config } from "../core/state.ts";
import { schedulePostCompactionDelivery } from "../queue/queue-integration.ts";
import { dismissWelcome } from "../welcome/welcome-control.ts";
import { maybeNotifyCostAlert, maybeNotifyTokenBudget } from "./session-notifications.ts";
import { isStaleExtensionContextError } from "./stale-context.ts";
import { recordSessionUsageDelta } from "./usage-recorder.ts";
import type { RuntimeState } from "../core/types.ts";

/**
 * Session lifecycle — the streaming events (before_agent_start, agent_start, message_update, message_end, turn_end, agent_end).
 *
 * Split out of session-lifecycle.ts so one event family owns one module. The
 * composer there registers them in the original order.
 */
export function registerSessionStreamEvents(
  pi: ExtensionAPI,
  rt: RuntimeState,
): void {
  pi.on("before_agent_start", async (event, ctx) => {
    const prompt =
      event.messageType === "user"
        ? event.prompt
        : event.message.display && typeof event.message.content === "string"
          ? event.message.content
          : "";
    rt.lastUserPrompt = prompt;
    if (ctx.hasUI) {
      onVibeBeforeAgentStart(prompt, ctx.ui.setWorkingMessage);
      const appearance = resolveAppearanceMix(effectiveAppearanceMix(config.appearance, config.preset));
      applyNativeWorkingIndicator(ctx.ui, rt.motionPolicy, appearance.motion.thinking ?? appearance.signal.animation, appearance.glyphs.mode === "ascii");
    }
  });

  // Track streaming state (footer only shows status during streaming)
  // Also dismiss welcome when agent starts responding (handles `p "command"` case)

  pi.on("agent_start", async (_event, ctx) => {
    rt.isStreaming = true;
    rt.paint.sync();
    rt.turnStartedAt = Date.now();
    rt.liveAssistantUsage = null;
    onVibeAgentStart();
    dismissWelcome(rt, ctx);
    rt.currentCtx = ctx;
    dispatchSignalEvent(rt, config.appearance, "thinking");
  });

  pi.on("message_update", async (event, ctx) => {
    if (
      isSessionAssistantMessage(event.message) &&
      event.message.stopReason !== "error" &&
      event.message.stopReason !== "aborted" &&
      getUsageTokenTotal(event.message.usage) > 0
    ) {
      rt.liveAssistantUsage = event.message.usage;
      // Real provider usage arrived — drop the post-compaction estimate so it
      // cannot keep outranking measured context for the rest of the stream.
      rt.approximateContextUsage = null;
      rt.currentCtx = ctx;
      rt.layoutDirty = true;
      try {
        sampleTpsFromSession(rt, ctx);
      } catch (error) {
        if (!isStaleExtensionContextError(error)) throw error;
      }
      rt.statusRenderScheduler.schedule(CONTEXT_STATUS_RENDER_MS);
      if (rt.signal.event !== "streaming") {
        dispatchSignalEvent(rt, config.appearance, "streaming");
      }
    }
  });

  pi.on("message_end", async (event, ctx) => {
    rt.currentCtx = ctx;
    rt.coreContextUsageCache.reset();
    if (isSessionAssistantMessage(event.message)) {
      if (
        event.message.stopReason === "error" ||
        event.message.stopReason === "aborted"
      ) {
        rt.liveAssistantUsage = null;
      } else if (getUsageTokenTotal(event.message.usage) > 0) {
        rt.liveAssistantUsage = event.message.usage;
        rt.lastAssistantAt = Date.now();
        rt.approximateContextUsage = null;
      }
    }
    recordSessionUsageDelta(rt, ctx);
    requestImmediateStatusRender(rt, { deferDuringTyping: false });
    maybeNotifyCostAlert(rt, ctx);
    maybeNotifyTokenBudget(rt, ctx);
  });

  pi.on("turn_end", async (_event, ctx) => {
    rt.currentCtx = ctx;
    rt.coreContextUsageCache.reset();
    // Usage can land without a message_end tail (toolResult charges, usage
    // entries); the delta flush picks up whatever the ledger billed.
    recordSessionUsageDelta(rt, ctx);
    requestImmediateStatusRender(rt, { deferDuringTyping: false });
  });

  pi.on("agent_end", async (_event, ctx) => {
    rt.isStreaming = false;
    rt.paint.sync();
    rt.turnStartedAt = null;
    rt.liveAssistantUsage = null;
    rt.coreContextUsageCache.reset();
    recordSessionUsageDelta(rt, ctx);
    dispatchSignalEvent(rt, config.appearance, "success");
    // Success ends the work but not the session: record the settle boundary so
    // the Cinema can scrub to the idle gap between turns.
    rt.cinema = recordMotionBeat(rt.cinema, "idle", undefined, Date.now());

    let hasUI = false;
    try {
      hasUI = Boolean(ctx.hasUI);
    } catch (error) {
      if (!isStaleExtensionContextError(error)) throw error;
      rt.currentCtx = null;
      return;
    }

    rt.currentCtx = ctx;
    try {
      if (hasUI) {
        onVibeAgentEnd(ctx.ui.setWorkingMessage); // working-vibes internal state + reset message
        resetNativeWorkingIndicator(ctx.ui);
        if (rt.stashedEditorText !== null) {
          if (ctx.ui.getEditorText().trim() === "") {
            ctx.ui.setEditorText(rt.stashedEditorText);
            rt.stashedEditorText = null;
            ctx.ui.setStatus("stash", undefined);
            ctx.ui.notify("Stash restored", "info");
          } else {
            ctx.ui.notify(
              "Stash preserved — clear editor then Alt+S to restore",
              "info",
            );
          }
        }
        maybeNotifyCostAlert(rt, ctx);
      }
    } catch (error) {
      if (!isStaleExtensionContextError(error)) throw error;
      rt.currentCtx = null;
      return;
    }

    requestStatusRender(rt);
    if (!rt.powerlineCompacting && !rt.deliverAfterRetrySettles) {
      schedulePostCompactionDelivery(pi, rt, ctx);
    }
  });
}
