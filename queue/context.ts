import { normalizeCwd } from "./normalize.ts";
import type { PowerlineQueueItem, QueueContext, QueueTarget } from "./types.ts";
import { ACTIVE_QUEUE_STATUSES } from "./types.ts";

/**
 * Context and prompt helpers around the queue: which items belong to a context,
 * how a target prefix is parsed, and how an item is formatted for delivery or an
 * issue draft.
 *
 * Split out of `store.ts` when that file crossed the 450-line convention. These
 * are pure functions of their arguments; the store keeps persistence.
 */
export function currentQueueContext(
  cwd: string,
  sessionId?: string,
): QueueContext {
  return sessionId?.trim()
    ? { cwd: normalizeCwd(cwd), sessionId: sessionId.trim() }
    : { cwd: normalizeCwd(cwd) };
}

export function isActiveForContext(
  item: PowerlineQueueItem,
  context: QueueContext,
): boolean {
  if (!ACTIVE_QUEUE_STATUSES.has(item.status)) return false;
  const currentCwd = normalizeCwd(context.cwd);
  if (item.target.kind === "global") return true;
  if (item.target.kind === "project")
    return normalizeCwd(item.target.cwd) === currentCwd;
  if (item.source.sessionId) return context.sessionId === item.source.sessionId;
  return item.source.cwd === currentCwd;
}

/** The one store capability alias resolution needs. */
export interface AliasResolver {
  resolveAlias(name: string): string | null;
}

export function targetForIdea(
  rawTarget: string | null,
  store: AliasResolver,
  cwd: string,
): QueueTarget {
  if (!rawTarget) return { kind: "project", cwd: normalizeCwd(cwd) };
  if (rawTarget === "current") return { kind: "current-session" };
  if (rawTarget === "global") return { kind: "global" };

  const aliasCwd = store.resolveAlias(rawTarget);
  if (!aliasCwd) {
    throw new Error(
      `Unknown project alias @${rawTarget}. Use /queue alias ${rawTarget} <path> first.`,
    );
  }
  return { kind: "project", cwd: aliasCwd, alias: rawTarget };
}

export function parseTargetPrefix(text: string): {
  target: string | null;
  text: string;
} {
  const trimmed = text.trim();
  const match = /^@([a-zA-Z0-9_-]+)(?:\s+|$)/.exec(trimmed);
  if (!match) return { target: null, text: trimmed };
  return { target: match[1], text: trimmed.slice(match[0].length).trim() };
}

export function parseSigilIdeaCapture(
  text: string,
  sigil: string | false,
): { target: string | null; text: string } | null {
  if (sigil === false) return null;
  const normalizedSigil = sigil.trim();
  if (!normalizedSigil) return null;

  const trimmed = text.trim();
  if (!trimmed.startsWith(normalizedSigil)) return null;

  const afterSigil = trimmed.slice(normalizedSigil.length);
  if (!/^\s/.test(afterSigil)) return null;

  const parsed = parseTargetPrefix(afterSigil.trim());
  return parsed.text ? parsed : null;
}

export function formatQueueDeliveryText(item: PowerlineQueueItem): string {
  if (item.intent !== "idea") return item.text;
  return `[powerline idea ${item.id}, captured ${new Date(item.createdAt).toISOString()} from ${item.source.cwd}]\n${item.text}`;
}

export function formatIdeaIssuePrompt(item: PowerlineQueueItem): string {
  const target =
    item.target.kind === "project"
      ? `project ${item.target.alias ? `@${item.target.alias} ` : ""}${item.target.cwd}`
      : item.target.kind;

  return `Please process this saved Powerline idea as a GitHub issue candidate.\n\n${formatQueueDeliveryText(item)}\n\nIssue filing rules:\n- If subagents are available, spawn one low-budget issue-filing lane for this idea; otherwise do the same checks directly.\n- First identify the target repository from the idea target (${target}), source cwd (${item.source.cwd}), and current session context.\n- If the target repository is unclear or is not owned/controlled by the user, ask before filing anything.\n- If the target repository is clear and owned/controlled by the user, dedupe against existing open issues first.\n- If a matching open issue already exists, report it and do not create another issue.\n- If no matching issue exists, create one self-contained GitHub issue in that repository with a clear title, context, acceptance criteria, and the Powerline idea provenance above.\n- Use explicit repository targeting for GitHub commands and do not change source files for this handoff.`;
}

export function parseCompactQueuedPrompt(text: string): string | null {
  const trimmed = text.trim();
  const match = /^\/compact\s+(.+)$/.exec(trimmed);
  if (!match) return null;

  const prompt = match[1].trim();
  return prompt ? prompt : null;
}
