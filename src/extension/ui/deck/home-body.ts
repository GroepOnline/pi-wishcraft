/**
 * Home route body: the operator's glance surface — session, right-now state,
 * next intent, and the two keys that matter. Pure over the snapshot.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { appearanceDisplayName } from "../../../config/structural-presets.ts";
import { tr } from "../../../i18n/index.ts";
import type { PowerlineShortcuts } from "../../core/types.ts";
import { bar, contextColor, field, formatK, sectionRule } from "./chrome.ts";
import type { DeckSessionSnapshot } from "./types.ts";

export function homeLines(
  snapshot: DeckSessionSnapshot,
  shortcuts: PowerlineShortcuts,
  theme: Theme,
  width: number,
): string[] {
  const tone = contextColor(snapshot.contextPercent);
  const barWidth = Math.max(6, Math.min(16, width - 26));
  const usage = theme.fg(tone, `${snapshot.contextPercent}% ${bar(snapshot.contextPercent, barWidth)}`);
  const on = tr("common.on", "on"), off = tr("common.off", "off");
  return [
    sectionRule(theme, tr("deck.home.nextIntent", "NEXT INTENT"), width),
    truncateToWidth(snapshot.nextIntent ?? tr("deck.home.noIntent", "No queued intent"), width, "…", true),
    theme.fg("dim", `${snapshot.ideaCount} ${tr("deck.home.workload", "ideas")} · ${snapshot.queueCount} ${tr("deck.keys.queue", "queue")}`),
    "",
    sectionRule(theme, tr("deck.home.currentSession", "CURRENT SESSION"), width),
    field(theme, tr("deck.home.context", "context"), `${usage}  ${formatK(snapshot.contextTokens)} / ${formatK(snapshot.contextWindow)}`, width),
    field(theme, tr("deck.home.base", "base"), `${appearanceDisplayName(snapshot.appearanceBase)} · ${snapshot.signalMotion} · ${snapshot.motionLevel}`, width),
    field(theme, tr("deck.home.policy", "policy"), snapshot.policyEnabled ? `${on} (${snapshot.policyRuleCount})` : theme.fg("warning", off), width),
    ...(snapshot.bashModeActive || snapshot.shellName ? [field(theme, tr("deck.home.bash", "bash"), snapshot.shellName ?? on, width)] : []),
    "",
    sectionRule(theme, tr("deck.home.quickKeys", "QUICK KEYS"), width),
    field(theme, "w", tr("deck.home.studio", "Open Skill Studio"), width),
    field(theme, ",", tr("deck.home.settings", "Change settings"), width),
    field(theme, shortcuts.ideaCapture ?? "#", tr("deck.home.keyIdea", "idea"), width),
  ];
}
