import type { MotionEvent } from "../motion/index.ts";
import { effectiveAppearanceMix, resolveAppearanceMix } from "../config/appearance.ts";
import type { AppearanceMixConfig } from "../config/types.ts";
import { config } from "../extension/core/state.ts";
import type { RuntimeState } from "../extension/core/types.ts";
import { recordMotionBeat } from "./cinema.ts";
import { setSignalEvent, stopSignal } from "./controller.ts";

export function dispatchSignalEvent(
  rt: RuntimeState,
  appearance: AppearanceMixConfig,
  event: MotionEvent,
  activity?: string,
): void {
  rt.cinema = recordMotionBeat(rt.cinema, event, activity, Date.now());
  const resolved = resolveAppearanceMix(
    effectiveAppearanceMix(appearance, config.preset),
  );
  setSignalEvent(rt.signal, rt.motionScheduler, rt.motionPolicy, event, {
    activity,
    motionId: resolved.motion[event] ?? resolved.signal.animation,
    settleMotionId: resolved.motion.idle,
    maxTicks: isFiniteEvent(event) ? 6 : undefined,
    settleOnDone: isTerminalEvent(event),
  });
  rt.railDirty = true;
  rt.tuiRef?.requestRender();
}

export function settleSignal(rt: RuntimeState): void {
  stopSignal(rt.signal, rt.motionScheduler, rt.motionPolicy);
  // The reel records rest as well as work: the gap after a turn is part of the
  // film, and off-screen settling is exactly the boundary an operator scrubs to.
  if (rt.cinema.beats.length > 0) {
    rt.cinema = recordMotionBeat(rt.cinema, "idle", undefined, Date.now());
  }
  rt.railDirty = true;
  rt.tuiRef?.requestRender();
}

function isFiniteEvent(event: MotionEvent): boolean {
  return (
    event === "tool.end" ||
    event === "idea.capture" ||
    event === "skill.insert" ||
    event === "policy.deny" ||
    isTerminalEvent(event)
  );
}

function isTerminalEvent(event: MotionEvent): boolean {
  return event === "success" || event === "warning" || event === "error";
}
