/**
 * cinema.ts
 * ---------------------------------------------------------------------------
 * The reel: a bounded transcript of what the session actually did — tool
 * calls, turn boundaries, streaming bursts, idle gaps and the semantic motion
 * events the runtime already dispatches.
 *
 * Why a ring and not a log file: the Deck's Cinema route wants the *shape* of
 * the last few minutes on one screen, not an audit trail. Six hundred beats is
 * roughly ten minutes of a busy session and a few hundred dots once bucketed,
 * so the newest beat displaces the oldest instead of growing the process.
 *
 * No IO and no clock of its own: `recordBeat` takes the wall-clock reading, so
 * a recorded reel and a live session produce the same frames, and the same
 * window rendered twice gives the same band.
 * ---------------------------------------------------------------------------
 */

import { clamp01 } from "../motion/design.ts";

export type CinemaBeatKind = "tool" | "turn" | "stream" | "idle" | "motion";

export interface CinemaBeat {
  /** Wall-clock reading in ms, supplied by the caller. */
  at: number;
  kind: CinemaBeatKind;
  /** Human-facing text: a tool name, "turn 4", "compacting". */
  label: string;
  /** Activity strength 0..1; the band's dot density. */
  intensity: number;
}

export interface CinemaBuffer {
  /** Oldest first, at most `CINEMA_CAPACITY` entries. */
  readonly beats: readonly CinemaBeat[];
  /** Turns recorded this session, including those evicted from the ring. */
  readonly turnCount: number;
}

export interface CinemaSummary {
  /** How many beats survived the ring. */
  beats: number;
  /** Oldest → newest distance in ms; 0 for fewer than two beats. */
  spanMs: number;
  /** Timestamp of the hottest beat; null when the ring is empty. */
  busiestAt: number | null;
}

/** ~10 minutes of a busy session; the whole surface renders one screen. */
export const CINEMA_CAPACITY = 600;

/** Longest label the reel can show without eating its own columns. */
const LABEL_LIMIT = 72;

export function createCinemaBuffer(): CinemaBuffer {
  return { beats: [], turnCount: 0 };
}

/**
 * Append one beat and keep the newest `CINEMA_CAPACITY`. Returns a new buffer:
 * callers keep old windows for a golden or a replay, and a beat that arrives
 * late (a tool result resolving after the next turn started) is inserted at
 * its wall-clock position instead of printing the reel out of order.
 */
export function recordBeat(buffer: CinemaBuffer, beat: CinemaBeat): CinemaBuffer {
  if (!Number.isFinite(beat.at)) return buffer;
  const next: CinemaBeat = {
    at: Math.round(beat.at),
    kind: beat.kind,
    label: beat.label.trim().slice(0, LABEL_LIMIT),
    intensity: clamp01(beat.intensity),
  };
  const beats = buffer.beats;
  let index = beats.length;
  while (index > 0 && beats[index - 1]!.at > next.at) index -= 1;
  const merged = [...beats.slice(0, index), next, ...beats.slice(index)];
  return {
    beats: merged.slice(-CINEMA_CAPACITY),
    turnCount: buffer.turnCount + (next.kind === "turn" ? 1 : 0),
  };
}

/**
 * Beats inside `[from, to]`, both ends inclusive: a window that covered the
 * edges exclusively would drop the first beat of a session and the beat under
 * a playhead parked at the live edge.
 */
export function cinemaWindow(
  buffer: CinemaBuffer,
  from: number,
  to: number,
): readonly CinemaBeat[] {
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  return buffer.beats.filter((beat) => beat.at >= low && beat.at <= high);
}

/** Totals for the caption: how much reels, how long, and where it burned. */
export function cinemaSummary(buffer: CinemaBuffer): CinemaSummary {
  const beats = buffer.beats;
  if (beats.length === 0) return { beats: 0, spanMs: 0, busiestAt: null };
  const first = beats[0]!;
  const last = beats[beats.length - 1]!;
  let busiest = first;
  for (const beat of beats) {
    // Ties resolve to the earlier beat, so the summary is stable across
    // recordings of the same session rather than whichever won the scan.
    if (beat.intensity > busiest.intensity) busiest = beat;
  }
  return {
    beats: beats.length,
    spanMs: Math.max(0, last.at - first.at),
    busiestAt: busiest.at,
  };
}

/** The beat under a playhead: the last beat at or before `at`, or null. */
export function beatUnder(buffer: CinemaBuffer, at: number): CinemaBeat | null {
  const beats = buffer.beats;
  let low = 0;
  let high = beats.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (beats[mid]!.at <= at) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return found >= 0 ? beats[found]! : null;
}
