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
  const body: string[] = [];
  body.push(sectionRule(theme, tr("deck.home.currentSession", "CURRENT SESSION"), width));
  const barWidth = Math.max(6, Math.min(16, width - 26));
  const tone = contextColor(snapshot.contextPercent);
  body.push(
    field(
      theme,
      tr("deck.home.context", "context"),
      `${theme.fg(tone, `${snapshot.contextPercent}%`)} ${theme.fg(tone, bar(snapshot.contextPercent, barWidth))} ${theme.fg("dim", `${formatK(snapshot.contextTokens)} / ${formatK(snapshot.contextWindow)}`)}`,
      width,
    ),
  );
  body.push(
    field(
      theme,
      tr("deck.home.base", "base"),
      `${appearanceDisplayName(snapshot.appearanceBase)} ${theme.fg("dim", "·")} ${snapshot.signalMotion} ${theme.fg("dim", "·")} ${snapshot.motionLevel}`,
      width,
    ),
  );
  body.push("");
  // Right-now state: everything an operator glances at before deciding
  // what to do next, one aligned row per concern.
  body.push(sectionRule(theme, tr("deck.home.rightNow", "RIGHT NOW"), width));
  body.push(
    field(
      theme,
      tr("deck.home.workload", "ideas"),
      `${snapshot.ideaCount} ${theme.fg("muted", "· queue")} ${snapshot.queueCount}`,
      width,
    ),
  );
  body.push(
    field(
      theme,
      tr("deck.home.bash", "bash"),
      `${snapshot.bashModeActive ? tr("common.on", "on") : theme.fg("muted", tr("common.off", "off"))} ${theme.fg("muted", `· ${tr("deck.home.policy", "policy")}`)} ${
        snapshot.policyEnabled
          ? `${tr("common.on", "on")} ${theme.fg("muted", `(${snapshot.policyRuleCount})`)}`
          : theme.fg("warning", tr("common.off", "off"))
      }`,
      width,
    ),
  );
  body.push(
    field(
      theme,
      tr("deck.home.shell", "shell"),
      snapshot.shellName ?? theme.fg("dim", tr("deck.home.shellIdle", "not started")),
      width,
    ),
  );
  body.push("");
  body.push(sectionRule(theme, tr("deck.home.nextIntent", "NEXT INTENT"), width));
  body.push(
    theme.fg(
      "text",
      truncateToWidth(
        snapshot.nextIntent ?? tr("deck.home.noIntent", "No queued intent"),
        width,
        "…",
        true,
      ),
    ),
  );
  body.push("");
  body.push(sectionRule(theme, tr("deck.home.quickKeys", "QUICK KEYS"), width));
  body.push(
    field(
      theme,
      shortcuts.menu ?? "alt+p",
      `${tr("deck.home.keyDeck", "deck")} ${theme.fg("muted", "·")} ${shortcuts.ideaCapture ?? "#"} ${tr("deck.home.keyIdea", "idea")} ${theme.fg("muted", "·")} ${shortcuts.info ?? "alt+i"} ${tr("deck.home.keyInfo", "info")}`,
      width,
    ),
  );
  return body;
}
