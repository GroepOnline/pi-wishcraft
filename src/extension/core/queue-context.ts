import { currentQueueContext } from "../../../queue/store.ts";

/**
 * Queue context for the active session.
 *
 * Lives in the hub because `core/segment-context.ts` needs it and the hub may not
 * import an extension leaf. The store itself is the standalone `queue/` package,
 * which the hub may reach.
 */
export function getQueueSessionId(ctx: any): string | undefined {
  const sessionId = ctx.sessionManager?.getSessionId?.();
  return typeof sessionId === "string" && sessionId.trim()
    ? sessionId
    : undefined;
}

export function getQueueContext(ctx: any) {
  return currentQueueContext(ctx.cwd ?? process.cwd(), getQueueSessionId(ctx));
}
