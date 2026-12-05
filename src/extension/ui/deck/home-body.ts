/**
 * Home route body: the operator's glance surface — session, right-now state,
 * next intent, and the two keys that matter. Pure over the snapshot.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { appearanceDisplayName } from "../../../config/structural-presets.ts";
import { tr } from "../../../i18n/index.ts";
import { contextColor, field, formatK, meter, sectionRule } from "./chrome.ts";
import type { DeckSessionSnapshot } from "./types.ts";

export function homeLines(
  snapshot: DeckSessionSnapshot,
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
      `${theme.fg(tone, `${snapshot.contextPercent}%`)} ${theme.fg(tone, meter(snapshot.contextPercent, barWidth))} ${theme.fg("dim", `${formatK(snapshot.contextTokens)} / ${formatK(snapshot.contextWindow)}`)}`,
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
  if (snapshot.tps && snapshot.tps.outRate > 0) {
    // An unmeasured TTFT is not a zero: `0.0s` would claim a measurement the
    // session never took, so the segment shows a dash instead.
    const ttft =
      snapshot.tps.ttftMs == null
        ? "–"
        : `${(snapshot.tps.ttftMs / 1000).toFixed(1)}s`;
    body.push(
      field(
        theme,
        tr("deck.home.throughput", "tps"),
        `${theme.fg("accent", `${snapshot.tps.outRate}/s`)} ${theme.fg("dim", `out · ${snapshot.tps.inRate}/s in · ttft ${ttft}`)}`,
        width,
      ),
    );
  }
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
  // Home keeps its two spare rows for live state: the deck keys it would list
  // are global shortcuts documented in help (`?`), not footer entries.
  return body;
}
