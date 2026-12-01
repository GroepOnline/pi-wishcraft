import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { shutdownVibeManager } from "../../working-vibes/index.ts";
import { resetLayoutCache } from "../core/segment-context.ts";
import { clearSkillsCountPublisher } from "../skills/skill-status.ts";
import { disposeRpcWidgets } from "../ui/rpc-widgets.ts";
import { recordSessionUsageDelta } from "./usage-recorder.ts";
import type { RuntimeState } from "../core/types.ts";

/**
 * Session lifecycle — session_shutdown — flush the ledger and dispose every session-owned resource.
 *
 * Split out of session-lifecycle.ts so one event family owns one module. The
 * composer there registers them in the original order.
 */
export function registerSessionShutdown(
  pi: ExtensionAPI,
  rt: RuntimeState,
): void {
  pi.on("session_shutdown", async (_event, ctx) => {
    // Last flush: anything billed since the previous boundary still lands in
    // the day file before the session state is torn down.
    recordSessionUsageDelta(rt, ctx);
    rt.sessionUsageBaseline = null;
    rt.approximateContextUsage = null;
    clearSkillsCountPublisher();
    rt.sessionGeneration++;
    rt.dismissWelcomeOverlay?.();
    rt.dismissWelcomeOverlay = null;
    rt.welcomeHeaderActive = false;
    rt.welcomeOverlayShouldDismiss = false;
    // Everything the session registered (schedulers, hooks, subscriptions, the
    // shell session, the queue timer) goes here, LIFO and fault-isolated, so one
    // broken teardown cannot strand the rest.
    rt.sessionScope.disposeAll();
    rt.paint.reset();
    rt.studioAbort?.abort();
    rt.studioAbort = null;
    shutdownVibeManager();
    rt.powerlineCompacting = false;
    rt.deliverAfterRetrySettles = false;
    rt.bashModeActive = false;
    rt.currentCtx = null;
    rt.footerDataRef = null;
    rt.getThinkingLevelFn = null;
    rt.currentThinkingLevel = null;
    rt.liveAssistantUsage = null;
    rt.tokenBudgetSnapshot = { day: "", dailyLimit: null, dailyUsed: 0 };
    rt.tuiRef = null;
    rt.rpcWidgetRefresh = null;
    disposeRpcWidgets();
    rt.currentEditor = null;
    resetLayoutCache(rt);
  });

  // Invalidate git status on file changes, trigger re-render on potential branch changes
}
