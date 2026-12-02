/**
 * One operator surface, two hosts.
 *
 * Pi runs this extension in two very different places: a TUI where a component
 * factory can draw anything, and an RPC host where `ctx.ui.custom()` is ignored
 * and stdout is a JSONL protocol channel. Every overlay used to answer that
 * itself, with a `ctx.mode === "rpc"` branch at the call site — seven of them,
 * each free to forget the fallback and each free to print to stdout.
 *
 * `OperatorSurface` is the contract those call sites should depend on instead:
 *
 *   - `notify`   always available (stderr-safe in RPC).
 *   - `select`   rich filtered overlay in the TUI, the host's native dialog in
 *                RPC, so a command never becomes a no-op there.
 *   - `confirm`  / `input` delegate to the host dialog primitives, which exist in
 *                both modes.
 *   - `custom`   TUI-only by nature. In RPC it takes the caller's fallback, and
 *                when there is none it degrades to `select` over the same items
 *                instead of silently returning nothing.
 *
 * The adapters are thin on purpose: this module must stay dependency-free enough
 * to be imported from any leaf (it is not the hub, it is a port).
 */

export type SurfaceMode = "tui" | "rpc";

export type NotifyLevel = "info" | "warning" | "error";

export interface SelectOption<T> {
  value: T;
  label: string;
  description?: string;
}

export interface SelectSpec<T> {
  title: string;
  /** One line under the title: key hints, scope, filter state. */
  hint?: string;
  options: readonly SelectOption<T>[];
  /** Rows to show at once. Defaults to a size that fits both hosts. */
  maxVisible?: number;
}

export interface ConfirmSpec {
  title: string;
  message: string;
}

export interface InputSpec {
  title: string;
  placeholder?: string;
}

/** TUI component factory, exactly the shape `ctx.ui.custom` takes. */
export type CustomFactory<T> = (
  tui: unknown,
  theme: unknown,
  keybindings: unknown,
  done: (result: T) => void,
) => unknown;

export interface OperatorSurface {
  readonly mode: SurfaceMode;
  notify(message: string, level?: NotifyLevel): void;
  select<T>(spec: SelectSpec<T>): Promise<T | null>;
  confirm(spec: ConfirmSpec): Promise<boolean>;
  input(spec: InputSpec): Promise<string | null>;
  /**
   * Draw a TUI component. `fallback` runs instead when the host cannot draw one;
   * without it the call degrades to `select` over `spec.options`.
   */
  custom<T>(
    factory: CustomFactory<T>,
    options?: {
      fallback?: () => Promise<T | null>;
      /** Used by the degraded path when no fallback is supplied. */
      select?: SelectSpec<T>;
    },
  ): Promise<T | null>;
  /** Rows the host can comfortably show; `powerline.rpcWidth` in RPC mode. */
  width(): number;
}

export const DEFAULT_RPC_WIDTH = 80;

/**
 * The slice of `ctx` the surface needs. Kept structural so tests and previews can
 * pass a plain object instead of a live extension context.
 */
export interface SurfaceContext {
  mode?: string;
  hasUI?: boolean;
  ui?: {
    notify?: (message: string, type?: NotifyLevel) => void;
    select?: (title: string, options: string[], opts?: unknown) => Promise<string | undefined>;
    confirm?: (title: string, message: string, opts?: unknown) => Promise<boolean>;
    input?: (title: string, placeholder?: string, opts?: unknown) => Promise<string | undefined>;
    custom?: <T>(factory: CustomFactory<T>) => Promise<T>;
  };
}

export interface SurfaceOptions {
  /** RPC dialog width; comes from `powerline.rpcWidth`. */
  rpcWidth?: number;
  /** Rich select for the TUI (the filterable overlay). */
  tuiSelect?: <T>(spec: SelectSpec<T>) => Promise<T | null>;
  /** Where a TUI `custom` call should go when the adapter is used directly. */
  tuiCustom?: <T>(factory: CustomFactory<T>) => Promise<T | null>;
}

function normalizeWidth(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return DEFAULT_RPC_WIDTH;
  return Math.max(20, Math.min(400, Math.trunc(n)));
}

function clampVisible(requested: number | undefined, optionCount: number): number {
  const fallback = Math.min(20, Math.max(1, optionCount));
  if (requested === undefined) return fallback;
  return Math.max(1, Math.min(requested, Math.max(1, optionCount)));
}

/** Shared selection logic: label list in, chosen value out. */
async function selectViaHost<T>(
  ctx: SurfaceContext,
  spec: SelectSpec<T>,
): Promise<T | null> {
  const select = ctx.ui?.select;
  if (!select) return null;
  const labels = spec.options.map((option) => option.label);
  const picked = await select(spec.title, labels, spec.hint !== undefined ? { hint: spec.hint } : undefined);
  if (picked === undefined) return null;
  const index = labels.indexOf(picked);
  return index === -1 ? null : (spec.options[index]?.value ?? null);
}

export function createRpcSurface(
  ctx: SurfaceContext,
  options: SurfaceOptions = {},
): OperatorSurface {
  const width = normalizeWidth(options.rpcWidth);
  return {
    mode: "rpc",
    width: () => width,
    notify(message, level = "info") {
      ctx.ui?.notify?.(message, level);
    },
    async select<T>(spec: SelectSpec<T>): Promise<T | null> {
      // The host dialog has no filter row; say so instead of implying one.
      return selectViaHost(ctx, {
        ...spec,
        maxVisible: clampVisible(spec.maxVisible, spec.options.length),
      });
    },
    async confirm(spec) {
      const confirm = ctx.ui?.confirm;
      if (!confirm) return false;
      return (await confirm(spec.title, spec.message)) === true;
    },
    async input(spec) {
      const input = ctx.ui?.input;
      if (!input) return null;
      const value = await input(spec.title, spec.placeholder);
      return typeof value === "string" ? value : null;
    },
    async custom<T>(
      _factory: CustomFactory<T>,
      customOptions?: {
        fallback?: () => Promise<T | null>;
        select?: SelectSpec<T>;
      },
    ): Promise<T | null> {
      if (customOptions?.fallback) return customOptions.fallback();
      if (customOptions?.select) return selectViaHost(ctx, customOptions.select);
      return null;
    },
  };
}

export function createTuiSurface(
  ctx: SurfaceContext,
  options: SurfaceOptions = {},
): OperatorSurface {
  const width = normalizeWidth(options.rpcWidth);
  return {
    mode: "tui",
    width: () => width,
    notify(message, level = "info") {
      ctx.ui?.notify?.(message, level);
    },
    async select<T>(spec: SelectSpec<T>): Promise<T | null> {
      const clamped = {
        ...spec,
        maxVisible: clampVisible(spec.maxVisible, spec.options.length),
      };
      if (options.tuiSelect) return options.tuiSelect(clamped);
      // No overlay available (previews, tests): fall back to the host dialog so
      // a caller never has to branch on which surface it got.
      return selectViaHost(ctx, clamped);
    },
    async confirm(spec) {
      const confirm = ctx.ui?.confirm;
      if (!confirm) return false;
      return (await confirm(spec.title, spec.message)) === true;
    },
    async input(spec) {
      const input = ctx.ui?.input;
      if (!input) return null;
      const value = await input(spec.title, spec.placeholder);
      return typeof value === "string" ? value : null;
    },
    async custom<T>(
      factory: CustomFactory<T>,
      customOptions?: {
        fallback?: () => Promise<T | null>;
        select?: SelectSpec<T>;
      },
    ): Promise<T | null> {
      const custom = options.tuiCustom ?? (ctx.ui?.custom as
        | (<R>(f: CustomFactory<R>) => Promise<R>)
        | undefined);
      if (custom) return custom(factory);
      if (customOptions?.fallback) return customOptions.fallback();
      if (customOptions?.select) return selectViaHost(ctx, customOptions.select);
      return null;
    },
  };
}

/**
 * Pick the adapter for a live context.
 *
 * `mode === "rpc"` is the only thing that matters: a TUI host without `custom`
 * still gets the TUI adapter, whose `select` degrades to the host dialog rather
 * than pretending the overlay worked.
 */
export function createOperatorSurface(
  ctx: SurfaceContext,
  options: SurfaceOptions = {},
): OperatorSurface {
  return ctx.mode === "rpc"
    ? createRpcSurface(ctx, options)
    : createTuiSurface(ctx, options);
}
