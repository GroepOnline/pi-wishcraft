import type { AutocompleteItem, AutocompleteProvider } from "@earendil-works/pi-tui";
import {
  commandHead,
  getGitSuggestions,
  getPathSuggestions,
  getTokenContext,
  type TokenContext,
} from "./completion-sources.ts";
import { matchHistoryEntries, readGlobalShellHistory, readProjectHistory } from "./history.ts";
import type { ExtendedCompletionItem, GhostSuggestion } from "./types.ts";

export interface OneOffBashCommandContext {
  prefix: string;
  command: string;
  offset: number;
}

export function getOneOffBashCommandContext(line: string): OneOffBashCommandContext | null {
  if (line.startsWith("!!")) {
    return {
      prefix: "!!",
      command: line.slice(2),
      offset: 2,
    };
  }

  if (line.startsWith("!")) {
    return {
      prefix: "!",
      command: line.slice(1),
      offset: 1,
    };
  }

  return null;
}

export function supportsShouldTriggerFileCompletion(
  provider: AutocompleteProvider,
): provider is AutocompleteProvider & {
  shouldTriggerFileCompletion(lines: string[], cursorLine: number, cursorCol: number): boolean;
} {
  return "shouldTriggerFileCompletion" in provider && typeof provider.shouldTriggerFileCompletion === "function";
}

export function isExtendedCompletionItem(item: AutocompleteItem): item is ExtendedCompletionItem {
  return "replacement" in item
    && typeof item.replacement === "string"
    && "startCol" in item
    && typeof item.startCol === "number"
    && "endCol" in item
    && typeof item.endCol === "number";
}

function uniqueByReplacement(items: ExtendedCompletionItem[]): ExtendedCompletionItem[] {
  const best = new Map<string, ExtendedCompletionItem>();
  for (const item of items) {
    const key = `${item.startCol}:${item.endCol}:${item.replacement}`;
    const existing = best.get(key);
    if (!existing || item.score > existing.score) {
      best.set(key, item);
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
}

function canUseHistorySuggestion(ctx: TokenContext): boolean {
  return ctx.cursorCol === ctx.line.length && ctx.line.trim().length > 0;
}

function withRange(items: ExtendedCompletionItem[], startCol: number, endCol: number): ExtendedCompletionItem[] {
  return items.map((item) => ({ ...item, startCol, endCol }));
}

function applyCompletionToLine(line: string, item: ExtendedCompletionItem): string {
  return line.slice(0, item.startCol) + item.replacement + line.slice(item.endCol);
}

function findNewestHistoryMatchForHead(entries: string[], prefix: string, head: string): string | null {
  for (const rawEntry of entries) {
    const entry = rawEntry.trim();
    if (!entry || !entry.startsWith(prefix)) continue;
    if (commandHead(entry) !== head) continue;
    return entry;
  }
  return null;
}

function getCuratedCommandFallback(prefix: string): GhostSuggestion | null {
  const trimmed = prefix.trim();
  if (!trimmed) return null;

  if ("cd".startsWith(trimmed)) {
    return { value: "cd ..", source: "path" };
  }

  if ("git".startsWith(trimmed)) {
    return { value: "git status", source: "git" };
  }

  return null;
}

function isLikelyGitCommandHead(prefix: string): boolean {
  const trimmed = prefix.trim();
  return trimmed.length >= 2 && "git".startsWith(trimmed);
}

function boostValidatedItemsFromGlobalHistory(
  line: string,
  items: ExtendedCompletionItem[],
  globalHistoryMatches: string[],
): ExtendedCompletionItem[] {
  if (items.length === 0 || globalHistoryMatches.length === 0) {
    return items;
  }

  const boosts = new Map<string, number>();
  for (const [index, value] of globalHistoryMatches.entries()) {
    boosts.set(value, Math.max(1, 4 - index));
  }

  return items.map((item) => {
    const boost = boosts.get(applyCompletionToLine(line, item));
    return boost ? { ...item, score: item.score + boost } : item;
  });
}

export class BashCompletionEngine {
  async getGhostSuggestion(line: string, cwd: string, shellPath: string, _signal: AbortSignal): Promise<GhostSuggestion | null> {
    const projectHistoryEntries = readProjectHistory(cwd);

    if (line.trim().length === 0) {
      const prefix = line;
      const projectHistory = matchHistoryEntries(
        projectHistoryEntries.map((entry) => entry.command),
        line,
        1,
      );
      if (projectHistory.length > 0) {
        return { value: `${prefix}${projectHistory[0]!}`, source: "project-history" };
      }

      return null;
    }

    const ctx = getTokenContext(line, line.length);
    if (!canUseHistorySuggestion(ctx)) return null;

    const projectHistory = matchHistoryEntries(
      projectHistoryEntries.map((entry) => entry.command),
      line,
      10,
    );
    if (projectHistory.length > 0) {
      return { value: projectHistory[0]!, source: "project-history" };
    }

    if (ctx.tokenIndex === 0) {
      return this.getCommandPositionGhostSuggestion(line, readGlobalShellHistory(shellPath));
    }

    const deterministic = this.getDeterministicInlineSuggestions(ctx, cwd);
    const globalHistory = matchHistoryEntries(readGlobalShellHistory(shellPath), line, 5);
    const ranked = boostValidatedItemsFromGlobalHistory(
      line,
      uniqueByReplacement(deterministic),
      globalHistory,
    );

    for (const item of ranked) {
      const value = this.buildInlineSuggestionValue(line, item);
      if (value) {
        return { value, source: item.source };
      }
    }

    return null;
  }

  private getCommandPositionGhostSuggestion(
    line: string,
    globalHistoryEntries: string[],
  ): GhostSuggestion | null {
    if (isLikelyGitCommandHead(line)) {
      const globalMatch = findNewestHistoryMatchForHead(globalHistoryEntries, line, "git");
      if (globalMatch) {
        return { value: globalMatch, source: "global-history" };
      }
    }

    return getCuratedCommandFallback(line);
  }

  private getDeterministicInlineSuggestions(ctx: TokenContext, cwd: string): ExtendedCompletionItem[] {
    const items: ExtendedCompletionItem[] = [];
    items.push(...withRange(getGitSuggestions(ctx, cwd), ctx.tokenStart, ctx.tokenEnd));
    items.push(...getPathSuggestions(ctx, cwd));

    return uniqueByReplacement(items);
  }

  private buildInlineSuggestionValue(line: string, item: ExtendedCompletionItem): string | null {
    const value = applyCompletionToLine(line, item);
    if (!value.startsWith(line) || value === line) {
      return null;
    }
    return value;
  }
}
