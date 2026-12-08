import type { Theme } from "@earendil-works/pi-coding-agent";
import { tr } from "../../../i18n/index.ts";
import type { PowerlineShortcuts } from "../../core/types.ts";
import {
  clipKey,
  contextColor,
  field,
  formatK,
  meter,
  sectionRule,
  shortenHome,
} from "./chrome.ts";
import type { DeckSessionSnapshot } from "./types.ts";

export function shortcutLines(shortcuts: PowerlineShortcuts, theme: Theme, width: number, rule?: string): string[] {
  const body: string[] = [];
  body.push(sectionRule(theme, tr("deck.keys.powerline", "Powerline"), width, rule));
  const keys: Array<[string, string]> = [
    [shortcuts.menu ?? "alt+p", tr("deck.home.keyDeck", "deck")],
    [shortcuts.info ?? "alt+i", tr("deck.home.keyInfo", "info")],
    [shortcuts.queueOpen ?? "ctrl+alt+q", tr("deck.keys.queue", "queue")],
    [shortcuts.stashHistory ?? "ctrl+alt+h", tr("deck.keys.stash", "stash history")],
    [
      clipKey(shortcuts.copyEditor ?? "ctrl+alt+c", shortcuts.cutEditor ?? "ctrl+alt+x"),
      tr("deck.keys.clipboard", "copy · cut prompt"),
    ],
    [shortcuts.editorStart ?? "super+shift+up", tr("deck.keys.editorStart", "editor top")],
    [shortcuts.editorEnd ?? "super+shift+down", tr("deck.keys.editorEnd", "editor bottom")],
  ];
  for (const [key, label] of keys) body.push(field(theme, key, label, width, 18));
  body.push("");
  body.push(sectionRule(theme, tr("deck.keys.operator", "Operator"), width, rule));
  const operator: Array<[string, string]> = [
    [shortcuts.ideaCapture ?? "#", tr("deck.home.keyIdea", "idea in editor")],
    ["!", tr("deck.home.keyBash", "bash command")],
    ["g h · g s · g i · g f", tr("deck.keys.jumps", "jump to Home · Signal · Ideas · Hearth")],
    ["/ · ? · esc", tr("deck.keys.deck", "search · help · close")],
  ];
  for (const [key, label] of operator) body.push(field(theme, key, label, width, 18));
  return body;
}

export function shellLines(snapshot: DeckSessionSnapshot, theme: Theme, width: number, rule?: string): string[] {
  const body: string[] = [];
  body.push(sectionRule(theme, tr("deck.shell.mode", "Bash mode"), width, rule));
  body.push(
    field(
      theme,
      tr("deck.shell.state", "state"),
      snapshot.bashModeActive
        ? theme.fg("success", tr("common.on", "on"))
        : theme.fg("muted", tr("common.off", "off")),
      width,
    ),
  );
  body.push(
    field(
      theme,
      tr("deck.shell.running", "running"),
      snapshot.shellRunning
        ? theme.fg("accent", tr("deck.shell.busy", "command in flight"))
        : theme.fg("muted", tr("deck.shell.idle", "idle")),
      width,
    ),
  );
  body.push(
    field(
      theme,
      tr("deck.shell.shell", "shell"),
      snapshot.shellName ?? theme.fg("muted", tr("deck.home.shellIdle", "not started")),
      width,
    ),
  );
  body.push(
    field(
      theme,
      tr("deck.shell.cwd", "cwd"),
      snapshot.shellCwd ? shortenHome(snapshot.shellCwd) : theme.fg("muted", "—"),
      width,
    ),
  );
  body.push("");
  body.push(sectionRule(theme, tr("deck.shell.keys", "Keys"), width, rule));
  body.push(field(theme, "!", tr("deck.home.keyBash", "bash command"), width, 12));
  body.push(field(theme, "/bash-mode", tr("deck.shell.toggle", "toggle the session"), width, 12));
  return body;
}

export function usageLines(snapshot: DeckSessionSnapshot, theme: Theme, width: number, rule?: string): string[] {
  const body: string[] = [];
  const tone = contextColor(snapshot.contextPercent);
  const barWidth = Math.max(6, Math.min(16, width - 26));
  body.push(sectionRule(theme, tr("deck.usage.context", "Context"), width, rule));
  body.push(
    field(
      theme,
      tr("deck.usage.used", "used"),
      `${theme.fg(tone, `${snapshot.contextPercent}%`)} ${theme.fg(tone, meter(snapshot.contextPercent, barWidth))} ${theme.fg("muted", `${formatK(snapshot.contextTokens)} / ${formatK(snapshot.contextWindow)}`)}`,
      width,
    ),
  );
  body.push("");
  body.push(sectionRule(theme, tr("deck.usage.tokens", "Tokens"), width, rule));
  body.push(
    field(theme, tr("deck.usage.input", "in"), formatK(snapshot.usage.input), width),
  );
  body.push(
    field(theme, tr("deck.usage.output", "out"), formatK(snapshot.usage.output), width),
  );
  body.push(
    field(
      theme,
      tr("deck.usage.cache", "cache"),
      `${formatK(snapshot.usage.cacheRead)} ${theme.fg("muted", tr("deck.usage.read", "read"))}`,
      width,
    ),
  );
  body.push(
    field(theme, tr("deck.usage.cost", "cost"), `$${snapshot.usage.cost.toFixed(2)}`, width),
  );
  return body;
}
