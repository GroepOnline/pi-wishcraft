/**
 * Zero-dependency handoff from `/ideas` to `pi-missions`.
 *
 * When `.pi/missions` exists in the workspace, writes a structured Markdown
 * brief into `.pi/missions/inbox/<slug>-<id>.md`. When `pi-missions` is not
 * initialized in the workspace, returns a ready-to-run mission brief and
 * command so `/ideas` can hand it off via the prompt editor without adding
 * any external dependency.
 */

import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

import type { PowerlineQueueItem } from "../../../queue/types.ts";

export type MissionPromoteMode = "inbox-file" | "prompt-handoff";

export interface MissionPromoteResult {
  promotedPath: string | null;
  mode: MissionPromoteMode;
  brief: string;
  command?: string;
  message: string;
}

export interface MissionPromoteOptions {
  /** Override current timestamp (ms) for deterministic formatting in tests. */
  now?: number;
  /** Create `.pi/missions/inbox` even when `.pi/missions` does not yet exist. */
  forceCreateInbox?: boolean;
}

const MAX_TITLE_CHARS = 80;
const MAX_SLUG_CHARS = 40;
const MAX_COLLISION_ATTEMPTS = 1000;

/** Derive a concise single-line title from raw idea text. */
export function extractMissionTitle(text: string): string {
  const firstLine = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) return "Untitled mission";
  const cleaned = firstLine.replace(/^#+\s*/, "").replace(/\s+/g, " ").trim();
  if (cleaned.length <= MAX_TITLE_CHARS) return cleaned;
  return `${cleaned.slice(0, MAX_TITLE_CHARS - 1).trimEnd()}…`;
}

/** Convert an idea title into a safe lowercase kebab-case filename slug. */
export function slugifyMissionTitle(
  text: string,
  maxLength: number = MAX_SLUG_CHARS,
): string {
  const slug = extractMissionTitle(text)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
  return slug || "mission";
}

/** Sanitize an idea ID so it is safe to embed in a single filename. */
export function sanitizeMissionId(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned || "idea";
}

/** Return true when `<cwd>/.pi/missions` exists and is a directory. */
export function hasPiMissionsDir(cwd: string): boolean {
  const stat = statSync(join(cwd, ".pi", "missions"), {
    throwIfNoEntry: false,
  });
  return Boolean(stat?.isDirectory());
}

/** Format a queue idea into a `pi-missions`-compatible Markdown brief. */
export function formatMissionBrief(
  item: PowerlineQueueItem,
  now: number = Date.now(),
): string {
  const title = extractMissionTitle(item.text);
  const status = item.reviewStatus ?? "idea";
  const createdIso = new Date(item.createdAt).toISOString();
  const promotedIso = new Date(now).toISOString();
  const tags = item.tags?.length ? item.tags.join(", ") : "none";
  const body = item.text.trim() || "(no additional notes)";

  return [
    "---",
    `title: ${JSON.stringify(title)}`,
    `status: draft`,
    `source_idea_id: ${item.id}`,
    `source_review_status: ${status}`,
    `created_at: ${createdIso}`,
    `promoted_at: ${promotedIso}`,
    `tags: [${item.tags?.length ? item.tags.map((tag) => JSON.stringify(tag)).join(", ") : ""}]`,
    "---",
    "",
    `# ${title}`,
    "",
    `- **Status:** draft (from idea \`${status}\`)`,
    `- **Source Idea ID:** \`${item.id}\``,
    `- **Created:** ${createdIso}`,
    `- **Workspace:** \`${item.source.cwd}\``,
    `- **Tags:** ${tags}`,
    "",
    "## Notes",
    "",
    body,
    "",
    "## Acceptance Criteria",
    "",
    "- [ ] Define concrete, verifiable acceptance criteria",
    "- [ ] Confirm target files, constraints, and verification gates",
    "",
  ].join("\n");
}

function assertPathWithinDir(dir: string, candidate: string): void {
  const rel = relative(dir, candidate);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`Resolved mission path escapes inbox directory: ${candidate}`);
  }
}

function writeUniqueMissionFile(
  inboxDir: string,
  baseName: string,
  content: string,
): string {
  const resolvedInbox = resolve(inboxDir);
  for (let attempt = 1; attempt <= MAX_COLLISION_ATTEMPTS; attempt += 1) {
    const filename =
      attempt === 1 ? `${baseName}.md` : `${baseName}-${attempt}.md`;
    const filePath = resolve(resolvedInbox, filename);
    assertPathWithinDir(resolvedInbox, filePath);
    try {
      writeFileSync(filePath, content, { encoding: "utf-8", flag: "wx" });
      return filePath;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code;
      if (code === "EEXIST") continue;
      throw error;
    }
  }
  throw new Error(
    `Could not allocate a unique mission file for ${baseName} after ${MAX_COLLISION_ATTEMPTS} attempts`,
  );
}

/**
 * Promote an idea to `pi-missions`.
 *
 * - If `.pi/missions` exists (or `forceCreateInbox` is true), writes a unique
 *   `.pi/missions/inbox/<slug>-<id>.md` file (appending `-2`, `-3`, ... rather
 *   than overwriting existing files) and returns `mode: "inbox-file"`.
 * - Otherwise returns `mode: "prompt-handoff"` with a ready-to-run brief and
 *   `/mission` command so `/ideas` can hand off cleanly without mutating the
 *   workspace.
 */
export function promoteIdeaToMission(
  item: PowerlineQueueItem,
  cwd: string,
  options: MissionPromoteOptions = {},
): MissionPromoteResult {
  const brief = formatMissionBrief(item, options.now);
  const missionsPresent = hasPiMissionsDir(cwd);

  if (missionsPresent || options.forceCreateInbox) {
    const resolvedCwd = resolve(cwd);
    const inboxDir = resolve(resolvedCwd, ".pi", "missions", "inbox");
    mkdirSync(inboxDir, { recursive: true });
    const slug = slugifyMissionTitle(item.text);
    const safeId = sanitizeMissionId(item.id);
    const filePath = writeUniqueMissionFile(inboxDir, `${slug}-${safeId}`, brief);
    const relPath = relative(resolvedCwd, filePath) || filePath;
    return {
      promotedPath: filePath,
      mode: "inbox-file",
      brief,
      message: `Promoted idea ${item.id} to ${relPath}`,
    };
  }

  const title = extractMissionTitle(item.text);
  const command = `/mission ${title}`;
  return {
    promotedPath: null,
    mode: "prompt-handoff",
    brief,
    command,
    message: `No .pi/missions directory found; loaded mission brief (${command}) for ${item.id} into editor`,
  };
}
