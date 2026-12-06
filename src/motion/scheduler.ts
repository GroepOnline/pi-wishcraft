/**
 * scheduler.ts
 * ---------------------------------------------------------------------------
 * One clock for every animation in Wishcraft. Components subscribe a consumer
 * per channel and receive paint callbacks; they never own a timer themselves.
 *
 * Two cadences, deliberately separate:
 *
 *   - `intervalMs` is the motion's **authored tick**: how long one frame of
 *     the animation lasts. It is the unit the motion designer tuned and the
 *     unit `maxTicks` counts, so a gesture keeps its authored duration no
 *     matter how often it is painted.
 *   - `frameMs` is the **paint cadence**: how often the surface is redrawn.
 *     It may be shorter than the authored interval; renderers interpolate the
 *     phase between ticks from `lastTickAt`, which is why a 30 FPS paint of a
 *     62ms motion still moves smoothly instead of repeating a tick twice.
 *
 * Tick boundaries are scheduled on the wall clock (`nextTickAt`) and reported
 * as the anchor, not the frame time. A frame that arrives late advances the
 * phase by exactly the time that passed — never by a whole extra tick — and a
 * burst of catch-up frames can never make the animation jump.
 *
 * When the last consumer leaves, the timer is cancelled: an idle session costs
 * zero frames.
 * ---------------------------------------------------------------------------
 */

import { createCoalescingTimer, type RenderScheduler } from "../render/timer.ts";
import { CADENCE_MS, PREVIEW_INTERVAL_MS } from "./catalog.ts";
import { FRAME_MS } from "./design.ts";
import type { MotionChannel } from "./types.ts";

/** What a consumer sees for one painted frame. */
export interface MotionFrame {
  /** Milliseconds since this consumer subscribed. */
  elapsedMs: number;
  /** Frames painted so far (may exceed the authored tick count). */
  frames: number;
  /** Authored tick period the renderer interpolates over. */
  intervalMs: number;
  /** Paint period that produced this frame. */
  frameMs: number;
  /**
   * Clock reading of the last authored tick boundary. Renderers use
   * `now - lastTickAt` to interpolate the phase inside the current tick; it is
   * always the ideal boundary, never the (possibly late) frame time.
   */
  lastTickAt: number;
}

export interface MotionConsumer {
  /** Stable id; re-subscribing with the same id replaces the consumer. */
  id: string;
  channel: MotionChannel;
  /** Gallery previews may run hotter than production channels. */
  preview?: boolean;
  /** Authored tick period in ms; clamped to the channel's documented band. */
  intervalMs?: number;
  /** Paint period in ms; defaults to the authored interval. */
  frameMs?: number;
  /**
   * Set when the frames paint a full-screen overlay: they never reach the
   * rail or the RPC widget mirror, so the host may skip that work.
   */
  overlay?: boolean;
  /** Finite motions stop themselves after this many authored ticks. */
  maxTicks?: number;
  /** Finite motions stop themselves after this much wall time. */
  maxMs?: number;
  onTick(tick: number, now: number, frame: MotionFrame): void;
  onDone?(): void;
}

export interface MotionSchedulerOptions {
  /**
   * Ask the host to repaint after a batch of ticks. `overlayOnly` is true when
   * every consumer painted in that batch was an overlay frame.
   */
  requestRender(overlayOnly?: boolean): void;
  /** Injectable for tests. Defaults to the shared coalescing timer. */
  createTimer?(render: () => void, defaultDelayMs: number): RenderScheduler;
  /** Injectable clock for tests. */
  now?(): number;
}

const DEFAULT_DELAY_MS = 33;

interface ConsumerRecord {
  consumer: MotionConsumer;
  startedAt: number;
  frames: number;
  tick: number;
  lastTickAt: number;
  nextTickAt: number;
  nextPaintAt: number;
  intervalMs: number;
  frameMs: number;
  /**
   * The consumer reached its bound (`maxTicks`/`maxMs`) on the last painted
   * frame. The lease releases on the paint after that one, so the final state
   * stays up for a render before `onDone` rewrites it.
   */
  isDone: boolean;
}

export class MotionScheduler {
  private readonly records = new Map<string, ConsumerRecord>();
  private readonly timer: RenderScheduler;
  private readonly now: () => number;
  private readonly requestRender: (overlayOnly?: boolean) => void;
  private armed = false;

  constructor(options: MotionSchedulerOptions) {
    this.now = options.now ?? (() => Date.now());
    this.requestRender = options.requestRender;
    const create = options.createTimer ?? createCoalescingTimer;
    this.timer = create(() => this.tick(), DEFAULT_DELAY_MS);
  }

  /** Subscribe a consumer and return its unsubscribe function. */
  subscribe(consumer: MotionConsumer): () => void {
    const existing = this.records.get(consumer.id);
    if (existing) {
      // Defensive: re-subscribing with the same id without an explicit
      // release leaks the old consumer's onDone. Call it here so the
      // contract is safe even if the caller forgets to release first.
      existing.consumer.onDone?.();
    }
    const now = this.now();
    const intervalMs = authoredIntervalMs(consumer);
    const frameMs = effectiveFrameMs(consumer);
    this.records.set(consumer.id, {
      consumer,
      startedAt: now,
      frames: 0,
      tick: 0,
      lastTickAt: now,
      nextTickAt: now + intervalMs,
      nextPaintAt: now + frameMs,
      intervalMs,
      frameMs,
      isDone: false,
    });
    this.arm();
    return () => this.release(consumer.id);
  }

  /** Number of subscribed consumers. Zero means the clock is stopped. */
  get activeCount(): number {
    return this.records.size;
  }

  /** True while a frame is scheduled. */
  get running(): boolean {
    return this.armed;
  }

  /** Channels something is currently rendering. */
  activeChannels(): MotionChannel[] {
    return [...new Set([...this.records.values()].map((record) => record.consumer.channel))];
  }

  /** Delay until the next frame, or null when nothing is subscribed. */
  nextDelay(): number | null {
    if (this.records.size === 0) return null;
    const now = this.now();
    let soonest = Number.POSITIVE_INFINITY;
    for (const record of this.records.values()) {
      soonest = Math.min(soonest, Math.max(0, record.nextPaintAt - now));
    }
    return soonest === Number.POSITIVE_INFINITY ? null : soonest;
  }

  /** Drop every consumer and cancel the clock. */
  dispose(): void {
    this.records.clear();
    this.stop();
  }

  private release(id: string): void {
    const record = this.records.get(id);
    this.records.delete(id);
    record?.consumer.onDone?.();
    if (this.records.size === 0) this.stop();
  }

  private arm(): void {
    const delay = this.nextDelay();
    if (delay === null) return;
    this.armed = true;
    this.timer.schedule(delay);
  }

  private stop(): void {
    this.armed = false;
    this.timer.cancel();
  }

  private tick(): void {
    this.armed = false;
    if (this.records.size === 0) return;

    const now = this.now();
    let painted = 0;
    let overlayOnly = true;
    const finished: string[] = [];

    for (const record of this.records.values()) {
      // A finished consumer keeps its record for one more paint: releasing in
      // the same batch that delivered the final tick would let `onDone`
      // rewrite the state before the host ever rendered it — at a 1 FPS
      // override the whole event would vanish without a single frame.
      if (record.isDone) {
        if (now < record.nextPaintAt) continue;
        finished.push(record.consumer.id);
        painted += 1;
        if (record.consumer.overlay !== true) overlayOnly = false;
        continue;
      }
      if (now < record.nextPaintAt) continue;

      // Advance at most one authored tick per frame. A dropped frame slows the
      // motion down for a moment; it never makes the head jump two cells.
      if (now >= record.nextTickAt) {
        // The authored tick follows the wall clock. When the paint cadence is
        // what holds frames back (an explicit slow FPS), every crossed boundary
        // counts, so an authored duration still takes its authored time. A
        // one-off hitch under a faster paint cadence advances a single tick per
        // painted frame instead of teleporting the head several cells.
        const late = Math.floor((now - record.nextTickAt) / record.intervalMs);
        const crossed = record.frameMs > record.intervalMs ? 1 + late : 1;
        record.tick += crossed;
        record.lastTickAt = record.nextTickAt + (crossed - 1) * record.intervalMs;
        record.nextTickAt += crossed * record.intervalMs;
      }

      record.frames += 1;
      record.nextPaintAt = now + record.frameMs;
      painted += 1;
      if (record.consumer.overlay !== true) overlayOnly = false;

      record.consumer.onTick(record.tick, now, {
        elapsedMs: now - record.startedAt,
        frames: record.frames,
        intervalMs: record.intervalMs,
        frameMs: record.frameMs,
        lastTickAt: record.lastTickAt,
      });

      const timedOut = record.consumer.maxMs !== undefined && now - record.startedAt >= record.consumer.maxMs;
      const tickedOut = record.consumer.maxTicks !== undefined && record.tick >= record.consumer.maxTicks;
      if (timedOut || tickedOut) record.isDone = true;
    }

    for (const id of finished) this.release(id);
    if (painted > 0) this.requestRender(overlayOnly);
    if (this.records.size > 0) this.arm();
  }
}

/** Authored tick period for a consumer: previews run hotter, everything else
 * clamps to its channel's documented cadence band. */
export function effectiveIntervalMs(
  consumer: Pick<MotionConsumer, "channel" | "preview" | "intervalMs">,
): number {
  if (consumer.preview) return PREVIEW_INTERVAL_MS;
  return authoredIntervalMs(consumer);
}

function authoredIntervalMs(
  consumer: Pick<MotionConsumer, "channel" | "preview" | "intervalMs">,
): number {
  if (consumer.preview) return PREVIEW_INTERVAL_MS;
  const band = CADENCE_MS[consumer.channel];
  if (consumer.intervalMs === undefined || !Number.isFinite(consumer.intervalMs)) {
    return Math.round((band.min + band.max) / 2);
  }
  return Math.min(band.max, Math.max(band.min, consumer.intervalMs));
}

/**
 * Paint period for a consumer. An explicit `frameMs` wins (within the same
 * 8–1000ms budget `frameMsForFps` applies); otherwise the consumer is painted
 * on its authored tick, which is the behaviour every pre-existing caller was
 * written against.
 */
export function effectiveFrameMs(
  consumer: Pick<MotionConsumer, "channel" | "preview" | "intervalMs" | "frameMs">,
): number {
  if (consumer.frameMs !== undefined && Number.isFinite(consumer.frameMs)) {
    // The same bounds `frameMsForFps` uses: a 1 FPS override is a 1000ms
    // paint, and a 400ms ceiling here would quietly quadruple the cadence the
    // operator asked for.
    return Math.max(8, Math.min(1000, Math.round(consumer.frameMs)));
  }
  return effectiveIntervalMs(consumer);
}

/** Paint cadence for a channel under the current motion level. */
export function channelFrameMs(
  channel: MotionChannel,
  level: "full" | "reduced" | "functional" | "off",
): number {
  if (level === "off") return 0;
  if (level === "reduced" || level === "functional") return FRAME_MS.reduced;
  if (channel === "ambient") return FRAME_MS.idle;
  if (channel === "signal" || channel === "workingGlyph") return FRAME_MS.active;
  return FRAME_MS.calm;
}
