/**
 * The Deck's right rail: activity, alerts, skill health, guardrails, and one
 * route-specific context block. Pure over the snapshot — the rail never reads
 * config or IO during paint.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { tr } from "../../../i18n/index.ts";
import { brailleTrace } from "../../../render/rail-wake.ts";
import { sectionRule } from "./chrome.ts";
import type { DeckRoute, DeckSessionSnapshot } from "./types.ts";

export function rightRail(
  snapshot: DeckSessionSnapshot,
  theme: Theme,
  width: number,
  route: DeckRoute,
  rule?: string,
  ascii = false,
): string[] {
  const fit = (text: string) => truncateToWidth(text, width, ascii ? "..." : "…", true);
  const lines: string[] = [sectionRule(theme, tr("deck.rail.activity", "Activity"), width, rule)];

  // Lead with what is happening *now* instead of an undifferentiated list.
  const [latest, ...recent] = snapshot.recentActivity;
  if (latest) {
    lines.push(fit(theme.fg("text", `${latest}`)));
    for (const item of recent.slice(0, 2)) lines.push(theme.fg("dim", fit(`· ${item}`)));
  } else {
    lines.push(theme.fg("muted", tr("deck.rail.noActivity", "No recent activity")));
  }

  // Throughput trace: real samples from the shared TPS ring, drawn with the
  // same braille sub-cell grammar as Signal so the Deck and the rail read as
  // one instrument rather than two.
  const tps = snapshot.tps;
  if (tps && tps.spark.length > 1 && (tps.outRate > 0 || tps.spark.some((v) => v > 0))) {
    lines.push(
      truncateToWidth(
        `${theme.fg("accent", brailleTrace(tps.spark, Math.max(4, width - 7)))} ${theme.fg("muted", `${tps.outRate}/s`)}`,
        width,
        "…",
        true,
      ),
    );
  }

  // Alerts only when there is something to act on — an always-green rail is
  // noise, so the block is absent until it earns its space.
  // Skill warnings already have their own block below; repeating them here
  // spends the rail's scarcest rows on the same fact.
  const alerts: string[] = [];
  if (!snapshot.policyEnabled) {
    alerts.push(tr("deck.rail.alertPolicy", "guardrails are OFF"));
  }
  if (snapshot.contextPercent >= 90) {
    alerts.push(
      tr("deck.rail.alertContext", "context {pct}% full", {
        pct: snapshot.contextPercent,
      }),
    );
  }
  if (alerts.length > 0) {
    lines.push("");
    lines.push(sectionRule(theme, tr("deck.rail.alerts", "Attention"), width, rule));
    for (const alert of alerts) {
      lines.push(theme.fg("warning", fit(`! ${alert}`)));
    }
  }

  lines.push("");
  const healthy = Math.max(0, snapshot.skillsTotal - snapshot.skillsFlagged);
  lines.push(
    sectionRule(theme, tr("deck.rail.skills", "Skills"), width, rule),
  );
  lines.push(
    fit(
      `${theme.fg("success", `✓ ${healthy}`)} ${theme.fg("dim", tr("deck.rail.healthy", "healthy"))}`,
    ),
  );
  if (snapshot.skillsWarnings > 0) {
    lines.push(
      theme.fg(
        "warning",
        fit(
          `! ${snapshot.skillsWarnings} ${
            snapshot.skillsWarnings === 1
              ? tr("deck.rail.warning", "warning")
              : tr("deck.rail.warnings", "warnings")
          }`,
        ),
      ),
    );
  }

  lines.push("");
  lines.push(sectionRule(theme, tr("deck.rail.guardrails", "Guardrails"), width, rule));
  lines.push(
    fit(
      `${theme.fg("muted", tr("deck.rail.policy", "policy"))} ${
        snapshot.policyEnabled
          ? tr("common.on", "on")
          : theme.fg("warning", tr("common.off", "off"))
      } ${theme.fg("dim", `· ${snapshot.policyRuleCount} ${tr("deck.rail.rules", "rules")}`)}`,
    ),
  );

  // Route context: one block that answers "what am I looking at" without
  // repeating the center pane's job.
  const context = routeContextLines(snapshot, route);
  if (context.length > 0) {
    lines.push("");
    // The block is titled for what it holds: `CONTEXT` belongs to the context
    // window on Home and Usage, not to an idea-status or ports hint.
    lines.push(sectionRule(theme, routeContextTitle(route), width, rule));
    lines.push(...context.map(fit));
  }
  return lines;
}

function routeContextTitle(route: DeckRoute): string {
  switch (route) {
    case "ideas":
      return tr("deck.rail.ideas", "Ideas");
    case "ports":
      return tr("deck.rail.ports", "Ports");
    default:
      return tr("deck.rail.context", "Context");
  }
}

function routeContextLines(
  snapshot: DeckSessionSnapshot,
  route: DeckRoute,
): string[] {
  switch (route) {
    case "ideas": {
      const done = snapshot.ideas.filter((idea) => idea.reviewStatus === "done").length;
      const doing = snapshot.ideas.filter((idea) => idea.reviewStatus === "in-progress").length;
      return [`${doing} doing · ${done} done`];
    }
    case "ports":
      return [tr("deck.rail.portsHint", "r re-probes")];
    default:
      return [];
  }
}
