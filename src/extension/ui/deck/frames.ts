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
import { channelFrameMs } from "../../../motion/scheduler.ts";
import { deckFrameMs, routeIsLive } from "./anim.ts";
import type { DeckRoute } from "./types.ts";
import type { RuntimeState } from "../../core/types.ts";

export interface DeckFrames {
  /** Whether the scheduler and current motion policy allow Deck animation. */
  readonly canAnimate: boolean;
  /** Decorative ambient motion is distinct from functional gestures. */
  readonly canAnimateAmbient: boolean;
  /** Reconcile leases after a policy change, resuming any interrupted gesture. */
  reconcile(route: DeckRoute, remainingMs: number): void;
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
  const canAnimateAmbient = () => canAnimate() && channelAllowed("ambient", rt.motionPolicy);
  let gestureRelease: (() => void) | null = null;
  let liveRelease: (() => void) | null = null;
  let liveFrameMs: number | null = null;

  let wasAnimating = canAnimate();
  const frames: DeckFrames = {
    get canAnimate() {
      return canAnimate();
    },
    get canAnimateAmbient() {
      return canAnimateAmbient();
    },
    reconcile(route, remainingMs) {
      const allowed = canAnimate();
      if (!allowed) frames.release();
      else {
        if (!wasAnimating) frames.request(remainingMs);
        frames.syncLive(route);
      }
      wasAnimating = allowed;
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
      if (canAnimate() && routeIsLive(route) && (route !== "hearth" || canAnimateAmbient())) {
        const frameMs = deckFrameMs(
          channelFrameMs("panelIndicator", effectiveLevel(rt.motionPolicy)),
        );
        if (liveRelease !== null && liveFrameMs === frameMs) return;
        liveRelease?.();
        liveRelease = scheduler.subscribe({
          id: "deck-live",
          channel: "panelIndicator",
          frameMs,
          onTick() {
            // Live previews advance from the wall clock in render().
          },
          onDone() {
            liveRelease = null;
            liveFrameMs = null;
          },
        });
        liveFrameMs = frameMs;
        return;
      }
      liveRelease?.();
      liveRelease = null;
      liveFrameMs = null;
    },
    release(): void {
      gestureRelease?.();
      gestureRelease = null;
      liveRelease?.();
      liveRelease = null;
      liveFrameMs = null;
    },
  };
  return frames;
}
