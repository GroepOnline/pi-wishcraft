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

import { DECK_LIVE_FRAME_MS, deckFrameMs, routeIsLive } from "./anim.ts";
import type { DeckRoute } from "./types.ts";
import type { RuntimeState } from "../../core/types.ts";

export interface DeckFrames {
  /** False when the host has no scheduler: the Deck then renders settled. */
  canAnimate: boolean;
  /** Lease frames for a timed gesture (entrance, sweep, pulse). */
  request(durationMs: number): void;
  /** Keep or drop the slow preview consumer for the current route. */
  syncLive(route: DeckRoute): void;
  /** Drop every lease; called when the Deck unmounts. */
  release(): void;
}

export function createDeckFrames(rt: RuntimeState): DeckFrames {
  const scheduler = rt.motionScheduler;
  const canAnimate = typeof scheduler?.subscribe === "function";
  let gestureRelease: (() => void) | null = null;
  let liveRelease: (() => void) | null = null;

  return {
    canAnimate,
    request(durationMs: number): void {
      if (!canAnimate) return;
      gestureRelease?.();
      gestureRelease = null;
      if (durationMs <= 0) return;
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
      if (!canAnimate) return;
      if (routeIsLive(route)) {
        if (liveRelease === null) {
          liveRelease = scheduler.subscribe({
            id: "deck-live",
            channel: "panelIndicator",
            frameMs: deckFrameMs(DECK_LIVE_FRAME_MS),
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
