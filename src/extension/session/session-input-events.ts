import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { parseSigilIdeaCapture } from "../../../queue/store.ts";
import { config } from "../core/state.ts";
import type { RuntimeState } from "../core/types.ts";
import { captureIdeaFromParsedInput } from "../queue/queue-integration.ts";

/**
 * The `#` idea sigil, host-side.
 *
 * Capturing was a custom-editor feature: the TUI editor parses the sigil on
 * submit, so `# note` never became a prompt. An RPC host has no custom editor, so
 * the same input went to the model — a paid turn for something the README calls a
 * capture. The `input` event runs in every host and can answer `handled`, which
 * is exactly "this text was consumed, do not start a run".
 *
 * The editor path stays: it intercepts before submit, so a TUI user never
 * double-captures, and this handler covers every host that has no editor.
 */
export function registerSessionInputEvents(
  pi: ExtensionAPI,
  rt: RuntimeState,
): void {
  pi.on("input", async (event, ctx) => {
    // `extension` is our own injected text (queue delivery, repairs): never a
    // capture, and never something to swallow.
    if (event.source === "extension") return { action: "continue" as const };
    const capture = parseSigilIdeaCapture(event.text, config.queue.captureSigil);
    if (!capture) return { action: "continue" as const };
    const item = captureIdeaFromParsedInput(rt, ctx, capture);
    // Even a failed capture must not fall through to the model: the operator
    // asked for a capture, not a turn.
    if (item) {
      ctx.ui.notify(`Idea saved (${item.id}) — /ideas to review`, "info");
    }
    return { action: "handled" as const };
  });
}
