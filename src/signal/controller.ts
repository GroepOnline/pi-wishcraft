/**
 * Signal motion controller.
 *
 * It owns no timer. A controller leases one `signal` consumer from the shared
 * MotionScheduler while Pi is active and releases it immediately at rest.
 */

import {
  channelsForMotion,
  defaultMotionFor,
  getMotion,
  type MotionEvent,
  type MotionPolicy,
  type MotionScheduler,
} from "../motion/index.ts";
import type { TpsDrive } from "../motion/drive.ts";
import { DURATION_MS, FRAME_MS, fpsOverride, frameMsForFps } from "../motion/design.ts";
import { stripControlChars } from "../tools/text.ts";

export interface SignalRuntime {
  event: MotionEvent;
  motionId: string;
  tick: number;
  startedAt: number;
  /** The operator glow carries its phase across consecutive busy events. */
  busySince?: number;
  /** Clock reading of the last scheduler heartbeat; lets renderers
   * interpolate between ticks. Unset while ticks are driven by hand. */
  lastTickAt?: number;
  /** Clock reading of the most recent painted frame (may be newer than the
   * last tick). Renderers use it for time-based gestures. */
  lastFrameAt?: number;
  activity: string;
  active: boolean;
  /** Idle leases an ambient consumer so the breathing rail has a real clock. */
  idleAnimated: boolean;
  /**
   * TPS-derived phase drive (speed + burst impulse). Absent means the authored
   * cadence — an idle or unmeasured session must not move differently.
   */
  drive?: TpsDrive;
  /** When the current impulse was recorded, for its decay. */
  driveImpulseAt?: number;
  release: (() => void) | null;
}

/** Paint cadence for the live rail, honouring the environment override. */
function signalFrameMs(): number {
  const fps = fpsOverride();
  return fps === null ? FRAME_MS.active : frameMsForFps(fps);
}

/** Create an idle Signal runtime with no active scheduler lease. */
export function createSignalRuntime(now = Date.now()): SignalRuntime {
  return {
    event: "idle",
    motionId: defaultMotionFor("idle"),
    tick: 0,
    startedAt: now,
    activity: "ready",
    active: false,
    idleAnimated: false,
    release: null,
  };
}

export interface SetSignalEventOptions {
  activity?: string;
  motionId?: string;
  /** Motion to restore when a terminal one-shot settles back to semantic idle. */
  settleMotionId?: string;
  /** Finite events stop after this many frames. */
  maxTicks?: number;
  /** Terminal one-shots return to semantic idle when their final frame completes. */
  settleOnDone?: boolean;
  isIdleAnimated?: boolean;
}

/**
 * Update the Signal state for an event and replace its current scheduler lease.
 * Active events lease the signal channel when policy permits; idle leases the
 * ambient channel for its breathing rail. Otherwise, the runtime stays static.
 */
export function setSignalEvent(
  runtime: SignalRuntime,
  scheduler: MotionScheduler,
  policy: MotionPolicy,
  event: MotionEvent,
  options: SetSignalEventOptions = {},
): void {
  runtime.release?.();
  runtime.release = null;
  runtime.event = event;
  runtime.motionId = options.motionId ?? defaultMotionFor(event);
  runtime.tick = 0;
  runtime.startedAt = Date.now();
  if (event === "idle" || event === "success" || event === "error" || event === "warning" || event === "policy.deny") {
    runtime.busySince = undefined;
  } else {
    runtime.busySince ??= runtime.startedAt;
  }
  runtime.lastTickAt = undefined;
  runtime.lastFrameAt = undefined;
  runtime.activity = options.activity ?? activityForEvent(event);

  const def = getMotion(runtime.motionId);
  // The chosen motion's own channel declaration decides whether the rail
  // runs — not the event table. `CHANNEL_MATRIX` still picks the default
  // motion per event, but an explicit choice (preset signature or an
  // `appearance.motion` override) is never vetoed by the matrix afterwards.
  // The a11y policy (screen-reader, full→reduced, functional, toggles)
  // filters both paths identically via `channelsForMotion`.
  runtime.active =
    def !== undefined && channelsForMotion(def, policy).includes("signal");
  runtime.idleAnimated = false;
  if (!runtime.active) {
    // Rest is not static: while nothing runs, lease the ambient channel so
    // the rail breathes on the shared clock instead of sampling Date.now()
    // with no repaint of its own. The idle motion is always the catalog's
    // ambient candidate (wisp) regardless of the active lane's signature.
    const ambientDef = getMotion(defaultMotionFor("idle"));
    if (
      event === "idle" &&
      options.isIdleAnimated !== false &&
      ambientDef !== undefined &&
      channelsForMotion(ambientDef, policy).includes("ambient")
    ) {
      runtime.idleAnimated = true;
      let ambientRelease: (() => void) | null = null;
      try {
        ambientRelease = scheduler.subscribe({
          id: "signal-ambient",
          channel: "ambient",
          intervalMs: ambientDef.generator?.intervalMs,
          // Idle breathes at the documented 8 FPS ceiling for a bounded
          // window, then releases the clock entirely: a session nobody is
          // looking at must not burn frames forever.
          frameMs: FRAME_MS.idle,
          maxMs: DURATION_MS.idleSettle,
          onTick(tick, now, frame) {
            runtime.tick = tick;
            runtime.lastTickAt = frame.lastTickAt;
            runtime.lastFrameAt = now;
          },
          onDone() {
            runtime.release = null;
            runtime.idleAnimated = false;
          },
        });
      } catch {
        runtime.idleAnimated = false;
        return;
      }
      runtime.release = ambientRelease;
    }
    return;
  }
  // Wrap subscribe so a throw doesn't leave runtime.active=true with
  // release=null (a leaked state that would survive stopSignal).
  let release: (() => void) | null = null;
  try {
    release = scheduler.subscribe({
      id: "signal-live",
      channel: "signal",
      intervalMs: def?.generator?.intervalMs,
      // Paint at 30 FPS while the authored tick keeps its own tempo; the rail
      // interpolates the phase between ticks. `WISHCRAFT_MOTION_FPS` lets an
      // operator trade smoothness for CPU without touching the design.
      frameMs: signalFrameMs(),
      maxTicks: options.maxTicks,
      onTick(tick, now, frame) {
        runtime.tick = tick;
        runtime.lastTickAt = frame.lastTickAt;
        runtime.lastFrameAt = now;
      },
      onDone() {
        runtime.release = null;
        if (options.maxTicks !== undefined) runtime.active = false;
        if (options.settleOnDone) {
          runtime.event = "idle";
          runtime.motionId = options.settleMotionId ?? defaultMotionFor("idle");
          runtime.tick = 0;
          runtime.startedAt = Date.now();
          runtime.lastTickAt = undefined;
          runtime.activity = "ready";
          runtime.active = false;
        }
      },
    });
  } catch {
    // subscribe failed: reset to idle so stopSignal / the next call can
    // recover cleanly instead of leaving a half-active runtime.
    runtime.active = false;
    runtime.release = null;
    return;
  }
  runtime.release = release;
}

export function stopSignal(
  runtime: SignalRuntime,
  scheduler: MotionScheduler,
  policy: MotionPolicy,
): void {
  setSignalEvent(runtime, scheduler, policy, "idle");
}

export function activityForEvent(event: MotionEvent): string {
  switch (event) {
    case "idle":
      return "ready";
    case "thinking":
      return "thinking";
    case "streaming":
      return "streaming";
    case "tool.start":
      return "tool";
    case "tool.end":
      return "tool done";
    case "idea.capture":
      return "idea captured";
    case "skill.insert":
      return "skill inserted";
    case "policy.deny":
      return "blocked";
    case "repair":
      return "repairing";
    case "compact":
      return "compacting";
    case "success":
      return "done";
    case "warning":
      return "warning";
    case "error":
      return "error";
    default:
      // Future events fall back to ready instead of leaking `undefined`
      // into the powerline.
      return "ready";
  }
}

/**
 * Activity label for a running tool. Core tools get a verb phrase so the rail
 * reads "reading file" instead of the raw `tool read`; extension and MCP
 * tools keep `tool <name>` so custom tools stay identifiable. Names are
 * operator-controlled config, not model output, but still get the standard
 * control-char strip before reaching the status line.
 */
const TOOL_ACTIVITY = new Map<string, string>([
  ["bash", "running command"],
  ["read", "reading file"],
  ["write", "writing file"],
  ["edit", "editing file"],
  ["grep", "searching"],
  ["find", "searching files"],
  ["ls", "listing files"],
  ["subagent", "delegating"],
]);

export function toolActivity(toolName: string): string {
  return TOOL_ACTIVITY.get(toolName) ?? `tool ${stripControlChars(toolName)}`;
}
