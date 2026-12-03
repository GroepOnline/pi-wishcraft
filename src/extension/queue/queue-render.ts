import { requestImmediateStatusRender } from "../core/segment-context.ts";
import type { RuntimeState } from "../core/types.ts";

/**
 * Ask the status line to repaint after a queue change.
 *
 * Its own module because both the capture and the delivery side need it after the
 * split of `queue-integration.ts`, and a shared one-liner is a better seam than a
 * cycle between them.
 */
export function requestQueueRender(rt: RuntimeState): void {
  requestImmediateStatusRender(rt, { deferDuringTyping: false });
}
