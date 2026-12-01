/**
 * Diagnostics for the standalone bash-mode package.
 *
 * Same contract as `src/extension/core/debug-log.ts`, which this package may not
 * import: stderr only, because `pi --mode rpc` uses stdout as its JSONL protocol
 * channel and one stray line there corrupts framing for the host.
 */
export function debugLog(message: string, ...args: unknown[]): void {
  console.error(message, ...args);
}
