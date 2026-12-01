/**
 * Startup-welcome predicate, kept apart from the start handler so the composer
 * and the handler can share it without a cycle. A reload must not replay the
 * welcome; only a real startup does, and only when the operator left it on.
 */
export function shouldShowStartupWelcome(
  reason: unknown,
  welcomeEnabled: boolean,
): boolean {
  return reason === "startup" && welcomeEnabled;
}
