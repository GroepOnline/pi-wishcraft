/**
 * Home route body: the operator's glance surface — session, right-now state,
 * next intent, and the two keys that matter. Pure over the snapshot.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { appearanceDisplayName } from "../../../config/structural-presets.ts";
import { tr } from "../../../i18n/index.ts";
import type { PowerlineShortcuts } from "../../core/types.ts";
import { contextColor, field, formatK, meter, sectionRule } from "./chrome.ts";
import type { DeckSessionSnapshot } from "./types.ts";

export function homeLines(
  snapshot: DeckSessionSnapshot,
  shortcuts: PowerlineShortcuts,
  theme: Theme,
  width: number,
  rule?: string,
): string[] {
  const tone = contextColor(snapshot.contextPercent);
  const barWidth = Math.max(6, Math.min(16, width - 26));
  const usage = `${theme.fg(tone, `${snapshot.contextPercent}%`)} ${theme.fg(tone, meter(snapshot.contextPercent, barWidth))}`;
  const on = tr("common.on", "on");
  const off = tr("common.off", "off");
  const body = [
    sectionRule(theme, tr("deck.home.nextIntent", "Next intent"), width, rule),
    theme.fg("text", truncateToWidth(snapshot.nextIntent ?? tr("deck.home.noIntent", "No queued intent"), width, "…", true)),
    theme.fg("dim", `${snapshot.ideaCount} ${tr("deck.home.workload", "ideas")} · ${snapshot.queueCount} ${tr("deck.keys.queue", "queue")}`),
    "",
    sectionRule(theme, tr("deck.home.currentSession", "Current session"), width, rule),
    field(theme, tr("deck.home.context", "context"), `${usage} ${theme.fg("dim", `${formatK(snapshot.contextTokens)} / ${formatK(snapshot.contextWindow)}`)}`, width),
    field(theme, tr("deck.home.base", "base"), `${appearanceDisplayName(snapshot.appearanceBase)} ${theme.fg("dim", "·")} ${snapshot.signalMotion} ${theme.fg("dim", "·")} ${snapshot.motionLevel}`, width),
    field(
      theme,
      tr("deck.home.bash", "bash"),
      `${snapshot.bashModeActive ? on : theme.fg("muted", off)} ${theme.fg("muted", `· ${tr("deck.home.shell", "shell")}`)} ${snapshot.shellName ?? theme.fg("dim", tr("deck.home.shellIdle", "not started"))}`,
      width,
    ),
    field(
      theme,
      tr("deck.home.policy", "policy"),
      snapshot.policyEnabled ? `${on} ${theme.fg("muted", `(${snapshot.policyRuleCount})`)}` : theme.fg("warning", off),
      width,
    ),
  ];
  if (snapshot.tps && snapshot.tps.outRate > 0) {
    const ttft = snapshot.tps.ttftMs == null ? "–" : `${(snapshot.tps.ttftMs / 1000).toFixed(1)}s`;
    body.push(
      field(
        theme,
        tr("deck.home.throughput", "tps"),
        `${theme.fg("accent", `${snapshot.tps.outRate}/s`)} ${theme.fg("dim", `out · ${snapshot.tps.inRate}/s in · ttft ${ttft}`)}`,
        width,
      ),
    );
  }
  body.push(
    "",
    sectionRule(theme, tr("deck.home.quickKeys", "Quick keys"), width, rule),
    field(theme, "w", tr("deck.home.studio", "Open Skill Studio"), width),
    field(theme, ",", tr("deck.home.settings", "Change settings"), width),
    field(theme, shortcuts.ideaCapture ?? "#", tr("deck.home.keyIdea", "idea in editor"), width),
  );
  return body;
}
