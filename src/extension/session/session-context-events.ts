import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { invalidateGitStatus } from "../../git/status.ts";
import { toolActivity } from "../../signal/controller.ts";
import { dispatchSignalEvent } from "../../signal/integration.ts";
import { recordMotionBeat, recordTurnBeat } from "../../signal/cinema.ts";
import { onVibeToolCall } from "../../working-vibes/index.ts";
import { requestImmediateStatusRender, requestStatusRender } from "../core/segment-context.ts";
import { config } from "../core/state.ts";
import { dismissWelcome } from "../welcome/welcome-control.ts";
import { invalidateGitForCommand } from "./git-invalidation.ts";
import { maybeAppendReadHint } from "./read-hints.ts";
import { recordSessionUsageDelta } from "./usage-recorder.ts";
import type { RuntimeState } from "../core/types.ts";

/**
 * Session lifecycle — the context and inspection events (tool_result, user_bash, model_select, thinking_level_select, session_tree, session_info_changed, turn_start, tool_call).
 *
 * Split out of session-lifecycle.ts so one event family owns one module. The
 * composer there registers them in the original order.
 */
export function registerSessionContextEvents(
  pi: ExtensionAPI,
  rt: RuntimeState,
): void {
function getRecentAgentContext(ctx: any): string | undefined {
  const sessionEvents = ctx.sessionManager?.getBranch?.() ?? [];

  // Find the most recent assistant message
  for (let i = sessionEvents.length - 1; i >= 0; i--) {
    const e = sessionEvents[i];
    if (e.type === "message" && e.message?.role === "assistant") {
      const content = e.message.content;
      if (!Array.isArray(content)) continue;

      // Extract text content, skip thinking blocks
      for (const block of content) {
        if (block.type === "text" && block.text) {
          // Return first ~200 chars of non-empty text
          const text = block.text.trim();
          if (text.length > 0) {
            return text.slice(0, 200);
          }
        }
      }
    }
  }
  return undefined;
}


  pi.on("tool_result", async (event, ctx) => {
    // Record the completion half of the call the start beat opened: without it
    // the reel shows a tool being invoked and never resolving.
    rt.cinema = recordMotionBeat(
      rt.cinema,
      "tool.end",
      `${event.toolName} done`,
      Date.now(),
    );
    if (event.toolName === "write" || event.toolName === "edit") {
      invalidateGitStatus();
      requestStatusRender(rt);
    }
    // Check for bash commands that might change git branch
    if (event.toolName === "bash" && event.input?.command) {
      invalidateGitForCommand(rt, String(event.input.command));
    }
    if (event.toolName === "read") {
      return maybeAppendReadHint(event, ctx?.cwd);
    }
  });

  // Also catch user escape commands (! prefix)
  // Note: This fires BEFORE execution, so we use a longer delay and multiple re-renders
  // to ensure we catch the update after the command completes.

  pi.on("user_bash", async (event) => {
    invalidateGitForCommand(rt, event.command, { stagger: true });
  });

  pi.on("model_select", async (_event, ctx) => {
    rt.currentCtx = ctx;
    rt.coreContextUsageCache.reset();
    rt.approximateContextUsage = null;
    requestStatusRender(rt);
  });

  pi.on("thinking_level_select", async (event, ctx) => {
    rt.currentCtx = ctx;
    rt.currentThinkingLevel =
      rt.getThinkingLevelFn?.() ??
      (typeof event.level === "string" ? event.level : null);
    requestImmediateStatusRender(rt, { deferDuringTyping: false });
  });

  pi.on("session_tree", async (_event, ctx) => {
    rt.currentCtx = ctx;
    rt.currentThinkingLevel = null;
    rt.liveAssistantUsage = null;
    rt.approximateContextUsage = null;
    // The ledger snapshot keys on leaf + entry count; SDKs without a count
    // rely on this reset to notice entries appended off the active leaf.
    rt.tokenStatsCache.reset();
    // Branch summaries bill their own LLM call — flush whatever landed.
    recordSessionUsageDelta(rt, ctx);
    requestImmediateStatusRender(rt, { deferDuringTyping: false });
  });

  // Renaming a session changes what the session segment shows.

  pi.on("session_info_changed", async (_event, ctx) => {
    rt.currentCtx = ctx;
    requestImmediateStatusRender(rt, { deferDuringTyping: false });
  });

  // turn_start fires per provider-request turn; agent_start sets the
  // fallback. Without this, TTFT for turns 2+ divides by turn-1's start.

  pi.on("turn_start", async (_event, ctx) => {
    rt.currentCtx = ctx;
    rt.turnStartedAt = Date.now();
    rt.cinema = recordTurnBeat(rt.cinema, Date.now());
  });

  // Generate themed working message before agent starts (has access to user's prompt)

  pi.on("tool_call", async (event, ctx) => {
    dismissWelcome(rt, ctx);
    dispatchSignalEvent(
      rt,
      config.appearance,
      "tool.start",
      toolActivity(event.toolName),
    );
    if (ctx.hasUI) {
      // Extract recent agent context from session for richer vibe generation
      const agentContext = getRecentAgentContext(ctx);
      onVibeToolCall(
        event.toolName,
        event.input,
        ctx.ui.setWorkingMessage,
        agentContext,
      );
    }
  });
}
