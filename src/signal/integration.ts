import type { MotionEvent } from "../motion/index.ts";
import { effectiveAppearanceMix, resolveAppearanceMix } from "../config/appearance.ts";
import type { AppearanceMixConfig } from "../config/types.ts";
import { config } from "../extension/core/state.ts";
import type { RuntimeState } from "../extension/core/types.ts";
import { recordMotionBeat } from "./cinema.ts";
import { setSignalEvent } from "./controller.ts";

export function dispatchSignalEvent(
  rt: RuntimeState,
  appearance: AppearanceMixConfig,
  event: MotionEvent,
  activity?: string,
): void {
  if (event !== "idle" || rt.cinema.beats.length > 0) {
    rt.cinema = recordMotionBeat(rt.cinema, event, activity, Date.now());
  }
  const resolved = resolveAppearanceMix(
    effectiveAppearanceMix(appearance, config.preset),
  );
  setSignalEvent(rt.signal, rt.motionScheduler, rt.motionPolicy, event, {
    activity,
    motionId: resolved.motion[event] ?? resolved.signal.animation,
    settleMotionId: resolved.motion.idle,
    maxTicks: isFiniteEvent(event) ? 6 : undefined,
    settleOnDone: isTerminalEvent(event),
    isIdleAnimated: resolved.signal.layout !== "operator" && (!config.indicator || config.indicator === "rail"),
  });
  rt.railDirty = true;
  rt.tuiRef?.requestRender();
}

export function settleSignal(rt: RuntimeState): void {
  dispatchSignalEvent(rt, config.appearance, "idle");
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
