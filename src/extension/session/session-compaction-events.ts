import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { dispatchSignalEvent } from "../../signal/integration.ts";
import { estimateUnknownContextUsage } from "../../usage/context.ts";
import { requestImmediateStatusRender } from "../core/segment-context.ts";
import { config } from "../core/state.ts";
import { finishFailedCompaction, requestQueueRender, schedulePostCompactionDelivery } from "../queue/queue-integration.ts";
import { recordSessionUsageDelta } from "./usage-recorder.ts";
import type { RuntimeState } from "../core/types.ts";

/**
 * Session lifecycle — the compaction events (session_before_compact, session_compact, session_compact_failed, agent_settled).
 *
 * Split out of session-lifecycle.ts so one event family owns one module. The
 * composer there registers them in the original order.
 */
export function registerSessionCompactionEvents(
  pi: ExtensionAPI,
  rt: RuntimeState,
): void {
  pi.on("session_before_compact", async (_event, ctx) => {
    rt.powerlineCompacting = true;
    rt.approximateContextUsage = null;
    rt.isStreaming = false;
    rt.liveAssistantUsage = null;
    rt.coreContextUsageCache.reset();
    rt.currentCtx = ctx;
    requestQueueRender(rt);
    dispatchSignalEvent(rt, config.appearance, "compact");
  });

  pi.on("session_compact", async (event, ctx) => {
    rt.powerlineCompacting = false;
    rt.lastCompactionAt = Date.now();
    rt.currentCtx = ctx;
    // Compaction rewrites the conversation, so the cached context-usage (tokens/window/percent)
    // is stale. Reset it and force a redraw — otherwise the bar keeps showing the pre-compact fill.
    rt.coreContextUsageCache.reset();
    // The compaction entry carries the summary call's usage on the ledger.
    recordSessionUsageDelta(rt, ctx);
    // Pi reports tokens===null until the next request lands; estimate the
    // post-compact context so the bar shows ~x% instead of jumping to 0.
    rt.approximateContextUsage = estimateUnknownContextUsage(ctx);
    requestImmediateStatusRender(rt, { deferDuringTyping: false });
    if (event.willRetry) {
      rt.deliverAfterRetrySettles = true;
    } else {
      rt.deliverAfterRetrySettles = false;
      schedulePostCompactionDelivery(pi, rt, ctx);
    }
    requestQueueRender(rt);
  });

  // pi 0.84.0+ emits `session_compact_failed` (not `session_compact`) when
  // auto-compaction or /compact fails or is aborted. Without this handler
  // `powerlineCompacting` stays true and the bar keeps showing the compact
  // rail forever, even though the agent is idle. Root cause of the stuck
  // "COMPACTING" seen on 2026-08-27.

  pi.on("session_compact_failed", async (event, ctx) => {
    rt.powerlineCompacting = false;
    rt.deliverAfterRetrySettles = false;
    rt.approximateContextUsage = null;
    rt.currentCtx = ctx;
    rt.coreContextUsageCache.reset();
    requestImmediateStatusRender(rt, { deferDuringTyping: false });
    dispatchSignalEvent(
      rt,
      config.appearance,
      event.errorMessage ? "error" : "idle",
      event.errorMessage ? "compact failed" : undefined,
    );
    finishFailedCompaction(rt, ctx, event.errorMessage ?? "Compaction cancelled");
    requestQueueRender(rt);
  });

  pi.on("agent_settled", async (_event, ctx) => {
    if (rt.powerlineCompacting) {
      finishFailedCompaction(rt, ctx, "Compaction did not complete");
      return;
    }
    if (rt.deliverAfterRetrySettles) {
      rt.deliverAfterRetrySettles = false;
      schedulePostCompactionDelivery(pi, rt, ctx);
    }
  });

  // Also dismiss on tool calls (agent is working) + refresh vibe if rate limit allows
}
