/**
 * Queue capture: turning text into items, and the labels the pickers show.
 *
 * Split out of `queue-integration.ts` when that file crossed the 450-line
 * convention. Capture is the write side — parse a target prefix, decide the
 * intent, notify — and delivery stays in `queue-integration.ts`; they change for
 * different reasons.
 */
import type {
  PowerlineQueueItem,
  QueueIntent,
  QueueTarget,
} from "../../../queue/types.ts";
import { parseTargetPrefix, targetForIdea } from "../../../queue/store.ts";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { buildTextPreview } from "../core/text-preview.ts";
import { allWorkingIndicatorFrames } from "../../working-vibes/frames.ts";
import { MOTION_CATALOG } from "../../motion/catalog.ts";
import { framesOf } from "../../motion/frames.ts";
import { requestQueueRender } from "./queue-render.ts";
import { getQueueContext } from "./queue-context.ts";
import { config } from "../core/state.ts";
import type { RuntimeState } from "../core/types.ts";

export function queueItemLabel(item: PowerlineQueueItem): string {
  const status =
    item.status === "queued" ? item.intent : `${item.intent}/${item.status}`;
  return `${item.id} ${status} ${buildTextPreview(item.text, 56)}`;
}

export function queueItemDescription(item: PowerlineQueueItem): string {
  if (item.target.kind === "global") return "global";
  if (item.target.kind === "current-session") return "current session";
  return item.target.alias ? `@${item.target.alias}` : item.target.cwd;
}

/**
 * Pi's working indicator (spinner frame + "Working...") can end up at the start
 * of captured text when the editor buffer is captured while the agent runs.
 * Strip that prefix so ideas never render as a permanently "working" card.
 *
 * The frame alternation is built from the same tables the indicator draws from
 * (`working-vibes/frames.ts` plus the Motion Catalog the `motion` style
 * borrows), so a new style or motion can never leak its glyphs into an idea.
 */
const SPINNER_FRAMES = [
  ...new Set([
    ...allWorkingIndicatorFrames(),
    ...MOTION_CATALOG.flatMap((def) => framesOf(def)),
  ]),
]
  .filter((frame) => frame.trim().length > 0)
  .sort((a, b) => b.length - a.length)
  .map((frame) => frame.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

const CAPTURE_NOISE_PREFIX = new RegExp(
  `^\\s*(?:(?:${SPINNER_FRAMES.join("|")})\\s*)*Working[.…]+\\s*`,
);

export function stripCaptureNoisePrefix(text: string): string {
  let out = text;
  while (CAPTURE_NOISE_PREFIX.test(out)) {
    out = out.replace(CAPTURE_NOISE_PREFIX, "");
  }
  return out.trimStart();
}

export interface CaptureQueueItemInput {
  rawText: string;
  intent: QueueIntent;
  target: QueueTarget;
}

export function captureQueueItem(
  rt: RuntimeState,
  ctx: ExtensionContext,
  input: CaptureQueueItemInput,
): PowerlineQueueItem {
  const { rawText, intent, target } = input;
  const text = stripCaptureNoisePrefix(rawText);
  if (!text.trim()) {
    throw new Error("Nothing to capture");
  }
  const item = rt.queueStore.add({
    text,
    intent,
    target,
    source: getQueueContext(ctx),
  });
  requestQueueRender(rt);
  return item;
}

export function captureIdeaFromParsedInput(
  rt: RuntimeState,
  ctx: ExtensionContext,
  parsed: { target: string | null; text: string },
): PowerlineQueueItem | null {
  const trimmed = parsed.text.trim();
  if (!trimmed) {
    ctx.ui.notify("Nothing to capture", "info");
    return null;
  }

  const target = targetForIdea(
    parsed.target,
    rt.queueStore,
    ctx.cwd ?? process.cwd(),
  );
  const item = captureQueueItem(rt, ctx, { rawText: trimmed, intent: "idea", target });
  ctx.ui.notify(`Idea saved (${item.id}) — /ideas to review`, "info");
  return item;
}

export function captureIdeaFromText(
  rt: RuntimeState,
  ctx: ExtensionContext,
  text: string,
): PowerlineQueueItem | null {
  return captureIdeaFromParsedInput(rt, ctx, parseTargetPrefix(text));
}

export function captureCurrentProjectIdea(
  rt: RuntimeState,
  ctx: ExtensionContext,
  text: string,
): PowerlineQueueItem | null {
  const trimmed = text.trim();
  if (!trimmed) {
    ctx.ui.notify("Nothing to capture", "info");
    return null;
  }

  const item = captureQueueItem(rt, ctx, {
    rawText: trimmed,
    intent: "idea",
    target: { kind: "project", cwd: ctx.cwd ?? process.cwd() },
  });
  ctx.ui.notify(`Idea saved (${item.id}) — /ideas to review`, "info");
  return item;
}

export function isSigilIdeaDraft(text: string): boolean {
  const sigil = config.queue.captureSigil;
  if (sigil === false) return false;
  const normalizedSigil = sigil.trim();
  if (!normalizedSigil) return false;
  const trimmed = text.trimStart();
  return (
    trimmed.startsWith(normalizedSigil) &&
    /^\s/.test(trimmed.slice(normalizedSigil.length))
  );
}

export function captureSigilGlyph(): string {
  const sigil =
    config.queue.captureSigil === false ? "#" : config.queue.captureSigil;
  return Array.from(sigil)[0] ?? "#";
}
