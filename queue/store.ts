import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { getAgentPath } from "./paths.ts";
import type {
  CreateQueueItemInput,
  PowerlineQueueItem,
  QueueAliasMap,
  QueueContext,
  QueueIntent,
  QueueSummary,
} from "./types.ts";

const STORE_DIR = "powerline-footer";
const INBOX_FILE = "inbox.jsonl";
const ARCHIVE_FILE = "inbox.archive.jsonl";
const ALIASES_FILE = "projects.json";
const DEFAULT_SENT_RETENTION_MS = 24 * 60 * 60 * 1000;
const LOCK_RETRY_MS = 25;
const LOCK_TIMEOUT_MS = 2000;

export function getQueueStorePaths(): {
  inboxPath: string;
  aliasesPath: string;
  archivePath: string;
} {
  return {
    inboxPath: getAgentPath(STORE_DIR, INBOX_FILE),
    aliasesPath: getAgentPath(STORE_DIR, ALIASES_FILE),
    archivePath: getAgentPath(STORE_DIR, ARCHIVE_FILE),
  };
}

export function createQueueItem(
  input: CreateQueueItemInput,
): PowerlineQueueItem {
  const now = input.now ?? Date.now();
  const sourceSessionId = input.source.sessionId?.trim();
  const reviewStatus =
    input.intent === "idea"
      ? (input.reviewStatus ?? "idea")
      : undefined;
  const tags =
    input.intent === "idea" ? normalizeIdeaTags(input.tags) : undefined;
  return {
    id: randomUUID().slice(0, 8),
    text: input.text,
    createdAt: now,
    updatedAt: now,
    source: sourceSessionId
      ? { cwd: normalizeCwd(input.source.cwd), sessionId: sourceSessionId }
      : { cwd: normalizeCwd(input.source.cwd) },
    target: normalizeTarget(input.target) ?? input.target,
    intent: input.intent,
    status: input.status ?? "queued",
    ...(reviewStatus ? { reviewStatus } : {}),
    ...(tags ? { tags } : {}),
  };
}

export class PowerlineQueueStore {
  private readonly inboxPath: string;
  private readonly aliasesPath: string;
  private readonly archivePath: string;
  /** How long completed (sent) items stay in the inbox before pruning/archiving. */
  private sentRetentionMs: number = DEFAULT_SENT_RETENTION_MS;
  /**
   * Last parsed inbox, keyed on file identity. The status line calls `list()`
   * (via `summarize`/`activeItems`) multiple times per paint; an unchanged
   * mtime+size means the parse result cannot differ, so we skip the read.
   */
  private listCache: {
    mtimeMs: number;
    size: number;
    items: PowerlineQueueItem[];
  } | null = null;

  constructor(
    inboxPath: string = getQueueStorePaths().inboxPath,
    aliasesPath: string = getQueueStorePaths().aliasesPath,
    archivePath: string = getQueueStorePaths().archivePath,
  ) {
    this.inboxPath = inboxPath;
    this.aliasesPath = aliasesPath;
    this.archivePath = archivePath;
  }

  /** Configure the retention window for completed items (clamped to >= 1 hour). */
  setSentRetentionMs(ms: number): void {
    this.sentRetentionMs = Math.max(60 * 60 * 1000, Number.isFinite(ms) ? ms : DEFAULT_SENT_RETENTION_MS);
  }

  list(): PowerlineQueueItem[] {
    const stat = statSync(this.inboxPath, { throwIfNoEntry: false });
    if (!stat) {
      this.listCache = null;
      return [];
    }
    if (
      this.listCache &&
      this.listCache.mtimeMs === stat.mtimeMs &&
      this.listCache.size === stat.size
    ) {
      return this.listCache.items;
    }
    const lines = readFileSync(this.inboxPath, "utf-8").split("\n");
    const items: PowerlineQueueItem[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const item = normalizeItemImpl(JSON.parse(trimmed));
        if (item) items.push(item);
      } catch {
        // Ignore malformed internal lines rather than breaking the footer during startup.
      }
    }
    items.sort((a, b) => a.createdAt - b.createdAt);
    this.listCache = { mtimeMs: stat.mtimeMs, size: stat.size, items };
    return items;
  }

  add(input: CreateQueueItemInput): PowerlineQueueItem {
    const item = createQueueItem(input);
    return this.withStoreLock(() => {
      this.writeItems([...this.list(), item]);
      return item;
    });
  }

  get(idPrefix: string): PowerlineQueueItem | null {
    const normalized = idPrefix.trim();
    if (!normalized) return null;
    const matches = this.list().filter(
      (item) => item.id === normalized || item.id.startsWith(normalized),
    );
    return matches.length === 1 ? matches[0] : null;
  }

  update(
    id: string,
    updates: Partial<Omit<PowerlineQueueItem, "id" | "createdAt">>,
  ): PowerlineQueueItem | null {
    return this.withStoreLock(() => {
      let updated: PowerlineQueueItem | null = null;
      const next = this.list().map((item) => {
        if (item.id !== id) return item;
        updated = {
          ...item,
          ...updates,
          updatedAt: updates.updatedAt ?? Date.now(),
        };
        return updated;
      });
      if (updated) this.writeItems(next);
      return updated;
    });
  }

  clear(id: string): PowerlineQueueItem | null {
    return this.update(id, { status: "sent", error: undefined });
  }

  activeItems(context: QueueContext): PowerlineQueueItem[] {
    return this.list().filter((item) => isActiveForContext(item, context));
  }

  queuedDeliveryItems(
    context: QueueContext,
    intent?: QueueIntent,
  ): PowerlineQueueItem[] {
    return this.activeItems(context).filter((item) => {
      if (item.status !== "queued") return false;
      if (item.intent === "idea") return false;
      return intent ? item.intent === intent : true;
    });
  }

  summarize(context: QueueContext, compacting: boolean): QueueSummary {
    const active = this.activeItems(context);
    const queueItems = active.filter((item) => item.intent !== "idea");
    const ideaItems = active.filter((item) => item.intent === "idea");
    const blockedItems = active.filter(
      (item) => item.status === "blocked" || item.status === "failed",
    );
    const leading = [...blockedItems, ...queueItems, ...ideaItems][0] ?? null;

    return {
      queueCount: queueItems.length,
      ideaCount: ideaItems.length,
      blockedCount: blockedItems.length,
      compacting,
      leadingText: leading?.text ?? null,
      leadingIntent: leading?.intent ?? null,
      leadingStatus: leading?.status ?? null,
    };
  }

  readAliases(): QueueAliasMap {
    const parsed = readJsonObject(this.aliasesPath);
    const aliases: QueueAliasMap = {};
    for (const [alias, cwd] of Object.entries(parsed)) {
      if (
        /^[a-zA-Z0-9_-]+$/.test(alias) &&
        typeof cwd === "string" &&
        cwd.trim()
      ) {
        aliases[alias] = normalizeCwd(cwd);
      }
    }
    return aliases;
  }

  setAlias(alias: string, cwd: string): QueueAliasMap {
    const normalizedAlias = alias.trim();
    if (!/^[a-zA-Z0-9_-]+$/.test(normalizedAlias)) {
      throw new Error(
        "Alias must contain only letters, numbers, dashes, or underscores",
      );
    }
    return this.withStoreLock(() => {
      const aliases = {
        ...this.readAliases(),
        [normalizedAlias]: normalizeCwd(cwd),
      };
      this.writeJson(this.aliasesPath, aliases);
      return aliases;
    });
  }

  resolveAlias(alias: string): string | null {
    return this.readAliases()[alias] ?? null;
  }

  private withStoreLock<T>(fn: () => T): T {
    mkdirSync(dirname(this.inboxPath), { recursive: true });
    const lockPath = `${this.inboxPath}.lock`;
    const startedAt = Date.now();

    while (true) {
      try {
        mkdirSync(lockPath);
        break;
      } catch (error) {
        const code =
          error && typeof error === "object" && "code" in error
            ? error.code
            : undefined;
        if (code !== "EEXIST") throw error;

        if (Date.now() - startedAt >= LOCK_TIMEOUT_MS) {
          throw new Error("Timed out waiting for Powerline queue store lock");
        }
        sleepSync(LOCK_RETRY_MS);
      }
    }

    try {
      return fn();
    } finally {
      rmSync(lockPath, { recursive: true, force: true });
    }
  }

  private writeItems(
    items: readonly PowerlineQueueItem[],
    now: number = Date.now(),
  ): void {
    mkdirSync(dirname(this.inboxPath), { recursive: true });
    const retentionCutoff = now - this.sentRetentionMs;
    const activeOrRecent = items
      .filter(
        (item) =>
          item.status !== "sent" || item.updatedAt >= retentionCutoff,
      )
      .map((item) => JSON.stringify(item))
      .join("\n");
    this.writeAtomic(
      this.inboxPath,
      activeOrRecent ? `${activeOrRecent}\n` : "",
    );
    this.listCache = null;
  }

  /**
   * Move completed (sent) items older than the retention window out of the
   * inbox into the archive file, keeping the inbox lean. Returns how many
   * items were archived and how many sent items remain in the inbox.
   *
   * `archiveSentItems` and `writeItems` share one `now` snapshot so a sent
   * item counted as remaining cannot be pruned on the same write.
   */
  archiveSentItems(
    olderThanMs: number = this.sentRetentionMs,
    now: number = Date.now(),
  ): {
    archived: number;
    remainingSent: number;
  } {
    return this.withStoreLock(() => {
      const items = this.list();
      // writeItems prunes sent items older than sentRetentionMs on every write.
      // If the requested archive window were wider than that, items in the gap
      // would be silently dropped (neither archived nor kept) while still being
      // reported as "remaining". Clamp the cutoff so anything past the inbox
      // retention window is archived rather than lost.
      const effectiveOlderThanMs = Math.min(olderThanMs, this.sentRetentionMs);
      const cutoff = now - effectiveOlderThanMs;
      const archived: PowerlineQueueItem[] = [];
      const kept: PowerlineQueueItem[] = [];
      let remainingSent = 0;

      for (const item of items) {
        if (item.status === "sent" && item.updatedAt < cutoff) {
          archived.push(item);
        } else {
          kept.push(item);
          if (item.status === "sent") remainingSent += 1;
        }
      }

      if (archived.length > 0) {
        // ponytail: commit the inbox (now without the archived items) before
        // the archive. If the archive write fails, the items stay in the inbox
        // and are re-archived next run instead of being duplicated.
        this.writeItems(kept, now);
        mkdirSync(dirname(this.archivePath), { recursive: true });
        const existing = existsSync(this.archivePath)
          ? readFileSync(this.archivePath, "utf-8")
          : "";
        const lines = archived.map((item) => JSON.stringify(item)).join("\n");
        this.writeAtomic(
          this.archivePath,
          `${existing.trimEnd() ? `${existing.trimEnd()}\n` : ""}${lines}\n`,
        );
      }

      return { archived: archived.length, remainingSent };
    });
  }

  private writeJson(path: string, value: unknown): void {
    mkdirSync(dirname(path), { recursive: true });
    this.writeAtomic(path, `${JSON.stringify(value, null, 2)}\n`);
  }

  private writeAtomic(path: string, content: string): void {
    const tempPath = `${path}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tempPath, content, "utf-8");
    renameSync(tempPath, path);
  }
}

/**
 * Re-exported so `queue/store.ts` stays the single import site for consumers:
 * the normalizers and context helpers live in their own modules now.
 */
export {
  MAX_IDEA_TAGS,
  MAX_TAG_CHARS,
  normalizeIdeaTags,
  normalizeItem,
} from "./normalize.ts";
import {
  isRecord,
  normalizeCwd,
  normalizeItem as normalizeItemImpl,
  normalizeIdeaTags,
  normalizeTarget,
} from "./normalize.ts";
import { isActiveForContext } from "./context.ts";

function readJsonObject(path: string): Record<string, unknown> {
  // A missing aliases file is the normal first run, not an error.
  if (!existsSync(path)) return {};
  const parsed = JSON.parse(readFileSync(path, "utf-8"));
  return isRecord(parsed) ? parsed : {};
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
export {
  currentQueueContext,
  parseCompactQueuedPrompt,
  formatIdeaIssuePrompt,
  formatQueueDeliveryText,
  isActiveForContext,
  parseSigilIdeaCapture,
  parseTargetPrefix,
  targetForIdea,
} from "./context.ts";
