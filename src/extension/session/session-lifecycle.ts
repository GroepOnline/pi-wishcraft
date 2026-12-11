import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import type { RuntimeState } from "../core/types.ts";
import { registerSessionStart } from "./session-start.ts";
import { registerSessionShutdown } from "./session-shutdown.ts";
import { registerSessionContextEvents } from "./session-context-events.ts";
import { registerSessionInputEvents } from "./session-input-events.ts";
import { registerSessionStreamEvents } from "./session-stream-events.ts";
import { registerSessionCompactionEvents } from "./session-compaction-events.ts";
import { registerCacheMissGuard } from "./cache-miss-guard.ts";

export { shouldShowStartupWelcome } from "./startup-welcome.ts";

/**
 * Wire the session lifecycle onto the Pi API.
 *
 * Each event family owns one module (start, shutdown, context, streaming,
 * compaction) so a change to streaming cannot grow a 500-line file and each
 * family's imports stay visible. Registration order is unchanged: start and
 * shutdown first, then the per-turn families.
 */
export function registerSessionLifecycle(
  pi: ExtensionAPI,
  rt: RuntimeState,
): void {
  registerSessionStart(pi, rt);
  registerSessionShutdown(pi, rt);
  registerSessionContextEvents(pi, rt);
  registerSessionInputEvents(pi, rt);
  registerSessionStreamEvents(pi, rt);
  registerSessionCompactionEvents(pi, rt);
  registerCacheMissGuard(pi);
}
