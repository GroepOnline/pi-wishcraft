import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";

/**
 * Path resolution for the standalone bash-mode package.
 *
 * `bash-mode/` is a declared standalone package (AGENTS.md): it may not import
 * `src/`. This is the local copy of the two helpers it needs from
 * `src/paths/agent-dirs.ts`, and it must stay behaviourally identical —
 * `PI_CODING_AGENT_DIR` wins, `~` expands, `file://` URLs resolve.
 *
 * The duplication is the cost of the boundary, not an oversight: importing the
 * src copy is what `bun run boundaries` exists to reject.
 */
export function getHomeDir(): string {
  return process.env.HOME || process.env.USERPROFILE || homedir();
}

export function normalizeAgentDirPath(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith("file://")) {
    return fileURLToPath(new URL(trimmed));
  }
  if (
    trimmed === "~" ||
    trimmed.startsWith("~/") ||
    (process.platform === "win32" && trimmed.startsWith("~\\"))
  ) {
    return resolve(getHomeDir(), `.${trimmed.substring(1)}`);
  }
  return trimmed;
}

export function getAgentDir(): string {
  const configured = process.env.PI_CODING_AGENT_DIR;
  if (configured && configured.trim().length > 0) {
    return normalizeAgentDirPath(configured);
  }
  return join(getHomeDir(), ".pi", "agent");
}

export function getAgentPath(...segments: string[]): string {
  return join(getAgentDir(), ...segments);
}

/** Kept for the one caller that probes a path before writing it. */
export function agentPathExists(...segments: string[]): boolean {
  return existsSync(getAgentPath(...segments));
}
