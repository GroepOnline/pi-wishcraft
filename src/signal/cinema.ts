/**
 * cinema.ts
 * ---------------------------------------------------------------------------
 * The semantic-event half of the Session Cinema: it turns the motion events
 * the runtime already dispatches into beats the ring can hold. `src/session/
 * cinema.ts` stays a generic transcript; this module is the one place that
 * knows what a `policy.deny` or a `turn_start` is worth on the timeline.
 *
 * Pure in (buffer, event, activity, at): the caller supplies the wall clock, so
 * the same event sequence always produces the same reel.
 * ---------------------------------------------------------------------------
 */

import type { MotionEvent } from "../motion/types.ts";
import {
  recordBeat,
  type CinemaBeat,
  type CinemaBeatKind,
  type CinemaBuffer,
} from "../session/cinema.ts";

interface BeatSpec {
  kind: CinemaBeatKind;
  label: string;
  intensity: number;
}

/**
 * Event → beat. A tool call is the brightest thing a session does; a turn
 * boundary is structural; a streaming burst is steady work; idle is the
 * baseline. The numbers are authored, not derived, so two sessions that did
 * the same thing have the same band.
 */
const MOTION_BEATS: Record<MotionEvent, BeatSpec> = {
  idle: { kind: "idle", label: "idle", intensity: 0.05 },
  thinking: { kind: "motion", label: "thinking", intensity: 0.35 },
  streaming: { kind: "stream", label: "streaming burst", intensity: 0.55 },
  "tool.start": { kind: "tool", label: "tool", intensity: 0.9 },
  "tool.end": { kind: "tool", label: "tool done", intensity: 0.45 },
  "idea.capture": { kind: "motion", label: "idea captured", intensity: 0.4 },
  "skill.insert": { kind: "motion", label: "skill inserted", intensity: 0.4 },
  "policy.deny": { kind: "motion", label: "blocked", intensity: 0.9 },
  repair: { kind: "motion", label: "repairing", intensity: 0.6 },
  compact: { kind: "motion", label: "compacting", intensity: 0.75 },
  success: { kind: "motion", label: "turn complete", intensity: 0.5 },
  warning: { kind: "motion", label: "warning", intensity: 0.75 },
  error: { kind: "motion", label: "error", intensity: 1 },
};

/**
 * Record a motion event. A caller-supplied activity label wins (a tool's own
 * verb phrase reads better than "tool"), so the reel says what actually ran.
 */
export function recordMotionBeat(
  buffer: CinemaBuffer,
  event: MotionEvent,
  activity: string | undefined,
  at: number = Date.now(),
): CinemaBuffer {
  const spec = MOTION_BEATS[event];
  const activityLabel = activity?.trim();
  return recordBeat(buffer, {
    at,
    kind: spec.kind,
    label: activityLabel ? activityLabel : spec.label,
    intensity: spec.intensity,
  });
}

/**
 * Record a message turn boundary. The number is counted from the beats that
 * survived the ring, so a long session's reel numbers turns from where the
 * buffer starts rather than inventing a total it never stored.
 */
export function recordTurnBeat(
  buffer: CinemaBuffer,
  at: number = Date.now(),
): CinemaBuffer {
  const turns = buffer.beats.reduce(
    (count, beat) => count + (beat.kind === "turn" ? 1 : 0),
    0,
  );
  const beat: CinemaBeat = {
    at,
    kind: "turn",
    label: `turn ${turns + 1}`,
    intensity: 0.3,
  };
  return recordBeat(buffer, beat);
}
