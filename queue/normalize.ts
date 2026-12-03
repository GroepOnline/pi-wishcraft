import { resolve } from "node:path";

import type {
  IdeaReviewStatus,
  PowerlineQueueItem,
  QueueIntent,
  QueueStatus,
  QueueTarget,
} from "./types.ts";
import { IDEA_REVIEW_STATUSES } from "./types.ts";

/**
 * Item normalizers and the tag rules.
 *
 * Split out of `store.ts` when that file crossed the 450-line convention: the
 * normalizers are pure (no fs, no store state) and the store only calls them.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeCwd(cwd: string): string {
  return resolve(cwd);
}

function normalizeOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function normalizeTarget(value: unknown): QueueTarget | null {
  if (!isRecord(value)) return null;
  if (value.kind === "current-session") return { kind: "current-session" };
  if (value.kind === "global") return { kind: "global" };
  if (
    value.kind === "project" &&
    typeof value.cwd === "string" &&
    value.cwd.trim()
  ) {
    const alias = normalizeOptionalString(value.alias);
    return alias
      ? { kind: "project", cwd: normalizeCwd(value.cwd), alias }
      : { kind: "project", cwd: normalizeCwd(value.cwd) };
  }
  return null;
}

function normalizeIntent(value: unknown): QueueIntent | null {
  return value === "steer" ||
    value === "follow-up" ||
    value === "post-compact" ||
    value === "idea"
    ? value
    : null;
}

function normalizeStatus(value: unknown): QueueStatus | null {
  return value === "queued" ||
    value === "blocked" ||
    value === "delivering" ||
    value === "sent" ||
    value === "failed"
    ? value
    : null;
}

function normalizeReviewStatus(value: unknown): IdeaReviewStatus | undefined {
  return IDEA_REVIEW_STATUSES.includes(value as IdeaReviewStatus)
    ? (value as IdeaReviewStatus)
    : undefined;
}

export const MAX_IDEA_TAGS = 8;
export const MAX_TAG_CHARS = 32;

export function normalizeIdeaTags(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const tag = entry.trim().slice(0, MAX_TAG_CHARS);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= MAX_IDEA_TAGS) break;
  }
  return tags.length > 0 ? tags : undefined;
}

function normalizeItem(value: unknown): PowerlineQueueItem | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || !value.id.trim()) return null;
  if (typeof value.text !== "string" || !value.text.trim()) return null;
  if (typeof value.createdAt !== "number" || !Number.isFinite(value.createdAt))
    return null;
  if (typeof value.updatedAt !== "number" || !Number.isFinite(value.updatedAt))
    return null;
  if (
    !isRecord(value.source) ||
    typeof value.source.cwd !== "string" ||
    !value.source.cwd.trim()
  )
    return null;

  const target = normalizeTarget(value.target);
  const intent = normalizeIntent(value.intent);
  const status = normalizeStatus(value.status);
  if (!target || !intent || !status) return null;

  const sessionId = normalizeOptionalString(value.source.sessionId);
  const error = normalizeOptionalString(value.error);
  const reviewStatus =
    intent === "idea" ? normalizeReviewStatus(value.reviewStatus) : undefined;
  const tags = intent === "idea" ? normalizeIdeaTags(value.tags) : undefined;

  return {
    id: value.id.trim(),
    text: value.text,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    source: sessionId
      ? { cwd: normalizeCwd(value.source.cwd), sessionId }
      : { cwd: normalizeCwd(value.source.cwd) },
    target,
    intent,
    status,
    ...(error ? { error } : {}),
    ...(reviewStatus ? { reviewStatus } : {}),
    ...(tags ? { tags } : {}),
  };
}

export {
  isRecord,
  normalizeCwd,
  normalizeIntent,
  normalizeItem,
  normalizeOptionalString,
  normalizeReviewStatus,
  normalizeStatus,
  normalizeTarget,
};
