/**
 * Session-scoped disposables.
 *
 * Every session wires timers, subscriptions, hooks and child processes onto the
 * runtime, and `session_shutdown` has to undo all of them. Doing that as a list
 * of statements in one teardown handler has two failure modes, both observed
 * here: a throw in the middle leaves the rest of the list un-disposed, and a new
 * resource added to `session_start` silently never gets a teardown line.
 *
 * A `DisposableRegistry` makes the resource the registration: whatever is added
 * during the session is disposed at the end of it, in reverse order (LIFO, so a
 * subscription that closes over a timer goes before the timer), and one failing
 * disposer cannot stop the others. `SessionScope` is the per-session owner, so a
 * `session_switch` disposes the old scope before the new one starts registering.
 *
 * Deliberately dependency-free and synchronous: this runs inside teardown paths
 * that must not await anything (an aborted session may already be gone).
 */

export type DisposeFn = () => void;

export interface Disposable {
  /** Idempotent: a second call is a no-op, not a second dispose. */
  dispose(): void;
  readonly label: string;
  readonly disposed: boolean;
}

export interface DisposeFailure {
  label: string;
  error: unknown;
}

export interface DisposeReport {
  /** Every disposer that ran, in the order it ran (LIFO). */
  ran: string[];
  /** Disposers that threw, with their error, in run order. */
  failures: DisposeFailure[];
  /** Still-registered entries after the sweep; always empty unless re-entrant adds happened. */
  remaining: string[];
}

interface Entry {
  label: string;
  fn: DisposeFn;
  disposed: boolean;
}

export class DisposableRegistry {
  private entries: Entry[] = [];

  get size(): number {
    return this.entries.filter((entry) => !entry.disposed).length;
  }

  /** Labels in registration order — used by leak assertions and `/signal doctor`. */
  labels(): string[] {
    return this.entries.filter((entry) => !entry.disposed).map((entry) => entry.label);
  }

  /**
   * Register a disposer and return its handle. Registering after `disposeAll`
   * still works: the entry is tracked, and the next sweep disposes it. That is
   * intentional — a late `session_start` tick must not throw.
   */
  add(label: string, fn: DisposeFn): Disposable {
    const entry: Entry = { label, fn, disposed: false };
    this.entries.push(entry);
    return {
      label,
      get disposed() {
        return entry.disposed;
      },
      dispose: () => {
        if (entry.disposed) return;
        entry.disposed = true;
        fn();
      },
    };
  }

  /**
   * Run every live disposer, newest first. A throw is recorded and the sweep
   * continues: one broken teardown must not strand the other resources.
   */
  disposeAll(): DisposeReport {
    const ran: string[] = [];
    const failures: DisposeFailure[] = [];
    for (let i = this.entries.length - 1; i >= 0; i -= 1) {
      const entry = this.entries[i]!;
      if (entry.disposed) continue;
      entry.disposed = true;
      ran.push(entry.label);
      try {
        entry.fn();
      } catch (error) {
        failures.push({ label: entry.label, error });
      }
    }
    this.entries = this.entries.filter((entry) => !entry.disposed);
    return { ran, failures, remaining: this.labels() };
  }
}

/**
 * One session's resources. `generation` increments on every start so a handler
 * captured from an older session can tell it is stale before it touches shared
 * state — the cheap version of the `sessionGeneration` guard the runtime already
 * keeps, scoped to the resources this session owns.
 */
export class SessionScope {
  readonly generation: number;
  private readonly registry = new DisposableRegistry();
  private closed = false;

  constructor(generation: number) {
    this.generation = generation;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  get size(): number {
    return this.registry.size;
  }

  labels(): string[] {
    return this.registry.labels();
  }

  /** True while this scope is the live one for `generation`. */
  isCurrent(generation: number): boolean {
    return !this.closed && this.generation === generation;
  }

  add(label: string, fn: DisposeFn): Disposable {
    return this.registry.add(label, fn);
  }

  /** Convenience for `add` + returning the plain function, for call sites that don't need the handle. */
  track(label: string, fn: DisposeFn): void {
    this.registry.add(label, fn);
  }

  /** Idempotent: closing twice disposes once. */
  disposeAll(): DisposeReport {
    if (this.closed) return { ran: [], failures: [], remaining: [] };
    this.closed = true;
    return this.registry.disposeAll();
  }
}
