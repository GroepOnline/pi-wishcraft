import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { CacheMissGuard } from "../../usage/cache-miss-guard.ts";
import { isSessionAssistantMessage } from "../../usage/ledger.ts";

/** One circuit breaker per extension lifecycle; no provider retry or model switch. */
export function registerCacheMissGuard(pi: ExtensionAPI): void {
  if (process.env.CHEFGROEP_CACHE_GUARD === "off") return;
  const guard = new CacheMissGuard();
  pi.on("session_start", () => { guard.reset(); });
  pi.on("agent_start", () => { guard.reset(); });
  pi.on("model_select", () => { guard.reset(); });
  pi.on("session_compact", () => { guard.reset(); });
  pi.on("turn_end", (event, ctx) => {
    const message = event.message;
    if (
      !isSessionAssistantMessage(message) ||
      message.stopReason === "error" ||
      message.stopReason === "aborted"
    ) {
      guard.reset();
      return;
    }
    const { provider, model, timestamp, usage } = message;
    const trip = guard.observe({
      provider, model, timestamp,
      input: usage.input, cacheRead: usage.cacheRead, cacheWrite: usage.cacheWrite,
    });
    // The tools in this turn have completed; do not interrupt a tool mid-write.
    if (!trip || event.toolResults.length === 0 || message.stopReason !== "toolUse") return;
    const notice = "OpenScale cache circuit breaker: " + trip.missedTokens.toLocaleString("en-US")
      + " estimated reprocessed prompt tokens across " + trip.consecutive
      + " consecutive requests. Stopping before another request; session preserved. "
      + "Resume with a healthy provider or a fresh context.";
    try {
      if (ctx.hasUI) ctx.ui.notify(notice, "warning");
      else console.error(notice);
    } finally {
      guard.reset();
      ctx.abort();
    }
  });
}
