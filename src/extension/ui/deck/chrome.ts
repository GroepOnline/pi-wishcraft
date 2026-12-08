/**
 * Deck chrome primitives: the shared vocabulary every route paints with —
 * the header, aligned label/value rows, section rules, and the small formatters
 * the frame needs. Pure functions over a Theme; no state, no IO.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { stripAnsi } from "../../../tools/text.ts";
import { tr } from "../../../i18n/index.ts";
import type { DeckSessionSnapshot } from "./types.ts";

export function bar(percent: number, width: number): string {
  const filled = Math.round((Math.max(0, Math.min(100, percent)) / 100) * width);
  return `${"█".repeat(filled)}${"░".repeat(Math.max(0, width - filled))}`;
}

/** Eighth-block partials turn a whole-cell bar into a sub-cell meter: the
 * fill advances 8 times per column instead of jumping a full cell. */
const EIGHTHS = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"];

export function meter(percent: number, width: number): string {
  const clamped = Math.max(0, Math.min(100, percent));
  // Round once, in eighths: rounding the fraction to a whole cell after the
  // fact would drop the eighth that carries into the next cell and the fill
  // would step backwards at every cell boundary.
  const eighths = Math.round((clamped / 100) * width * 8);
  const whole = Math.min(width, Math.floor(eighths / 8));
  const partial = EIGHTHS[eighths % 8] ?? "";
  const used = whole + (partial ? 1 : 0);
  return `${"█".repeat(whole)}${partial}${"░".repeat(Math.max(0, width - used))}`;
}

/** Context pressure reads green → amber → red, same thresholds as Signal. */
export function contextColor(percent: number): "success" | "warning" | "error" {
  if (percent >= 90) return "error";
  if (percent >= 70) return "warning";
  return "success";
}

/** Aligned label/value row: dim key, coloured value, one line. */
export function field(
  theme: Theme,
  key: string,
  value: string,
  width: number,
  keyWidth = 10,
): string {
  const head = theme.fg("muted", key.padEnd(keyWidth));
  return truncateToWidth(`${head}${value}`, width, "…", true);
}

/** Sentence-case section label with a hairline that fills the column. */
export function sectionRule(theme: Theme, label: string, width: number, glyph = "─"): string {
  const head = theme.fg("accent", theme.bold(label));
  const used = visibleWidth(label) + 1;
  if (used >= width) return truncateToWidth(head, width, "…", true);
  return `${head} ${theme.fg("borderMuted", glyph.repeat(width - used))}`;
}

export function shortenHome(path: string): string {
  const home = process.env.HOME;
  return home && path.startsWith(home) ? `~${path.slice(home.length)}` : path;
}

/** "ctrl+alt+c" + "ctrl+alt+x" → "ctrl+alt+c/x" so the pair fits one row. */
export function clipKey(copy: string, cut: string): string {
  const shared = copy.slice(0, copy.lastIndexOf("+") + 1);
  if (shared && cut.startsWith(shared)) return `${copy}/${cut.slice(shared.length)}`;
  return `${copy} / ${cut}`;
}

/** Header: identity, workspace, context pressure, live state — each its own tone. */
export function headerLine(
  theme: Theme,
  snapshot: DeckSessionSnapshot,
  inner: number,
  breathe = 0,
): string {
  const dot = theme.fg("dim", "·");
  const idle = snapshot.signalActivity === "ready" || snapshot.signalActivity === "idle";
  // Live state gets a breathing marker: a filled dot on the inhale, a hollow
  // one on the exhale. Two glyphs are enough to read as alive at 20 FPS.
  const activityDot = idle ? "" : breathe > 0.5 ? "● " : "◌ ";
  const includeBranch = inner >= 76;
  const parts = [
    theme.fg("accent", theme.bold(snapshot.modelLabel)),
    ...(includeBranch ? [theme.fg("muted", snapshot.branchLabel)] : []),
    `${theme.fg("muted", tr("deck.header.context", "context"))} ${theme.fg(
      contextColor(snapshot.contextPercent),
      `${snapshot.contextPercent}%`,
    )}`,
    theme.fg(
      idle ? "muted" : "accent",
      idle ? snapshot.signalActivity : `${activityDot}${theme.bold(snapshot.signalActivity)}`,
    ),
  ].join(` ${dot} `);
  return ` ${padCol(parts, Math.max(0, inner - 2))} `;
}

export function padCol(text: string, width: number, ellipsis = "…"): string {
  const plain = stripAnsi(text);
  if (plain.length >= width) return truncateToWidth(text, width, ellipsis, true);
  return text + " ".repeat(width - plain.length);
}


export function formatK(value: number): string {
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
}
