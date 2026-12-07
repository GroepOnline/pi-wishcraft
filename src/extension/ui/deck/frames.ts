/**
 * frames.ts
 * ---------------------------------------------------------------------------
 * The Deck's clock lease. The Deck owns no timer: it borrows the shared motion
 * scheduler for exactly as long as a gesture needs frames, and it keeps one
 * slow consumer alive on routes whose content is itself a live preview.
 *
 * Factored out of the component so the wiring (what opens a gesture) and the
 * lifecycle (when frames are released) can be read — and tested — apart from
 * the input handler.
 * ---------------------------------------------------------------------------
 */

import { channelAllowed, effectiveLevel } from "../../../motion/policy.ts";
import { FRAME_MS } from "../../../motion/design.ts";
import { DECK_LIVE_FRAME_MS, deckFrameMs, routeIsLive } from "./anim.ts";
import type { DeckRoute } from "./types.ts";
import type { RuntimeState } from "../../core/types.ts";

export interface DeckFrames {
  /** Whether the scheduler and current motion policy allow Deck animation. */
  readonly canAnimate: boolean;
  /** Lease frames for a timed gesture (entrance, sweep, pulse). */
  request(durationMs: number): void;
  /** Keep or drop the slow preview consumer for the current route. */
  syncLive(route: DeckRoute): void;
  /** Drop every lease; called when the Deck unmounts. */
  release(): void;
}

export function createDeckFrames(rt: RuntimeState): DeckFrames {
  const scheduler = rt.motionScheduler;
  const canAnimate = () =>
    typeof scheduler?.subscribe === "function" &&
    channelAllowed("panelIndicator", rt.motionPolicy);
  let gestureRelease: (() => void) | null = null;
  let liveRelease: (() => void) | null = null;

  return {
    get canAnimate() {
      return canAnimate();
    },
    request(durationMs: number): void {
      gestureRelease?.();
      gestureRelease = null;
      if (!canAnimate() || durationMs <= 0) return;
      gestureRelease = scheduler.subscribe({
        id: "deck-gesture",
        channel: "panelIndicator",
        frameMs: deckFrameMs(),
        maxMs: durationMs,
        onTick() {
          // The scheduler's requestRender is the repaint.
        },
        onDone() {
          gestureRelease = null;
        },
      });
    },
    syncLive(route: DeckRoute): void {
      if (canAnimate() && routeIsLive(route)) {
        if (liveRelease === null) {
          liveRelease = scheduler.subscribe({
            id: "deck-live",
            channel: "panelIndicator",
            frameMs: deckFrameMs(
              effectiveLevel(rt.motionPolicy) === "reduced"
                ? FRAME_MS.reduced
                : DECK_LIVE_FRAME_MS,
            ),
            onTick() {
              // Live previews advance from the wall clock in render().
            },
            onDone() {
              liveRelease = null;
            },
          });
        }
        return;
      }
      liveRelease?.();
      liveRelease = null;
    },
    release(): void {
      gestureRelease?.();
      gestureRelease = null;
      liveRelease?.();
      liveRelease = null;
    },
  };
}
