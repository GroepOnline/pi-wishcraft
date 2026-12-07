/**
 * cinema-body.ts
 * ---------------------------------------------------------------------------
 * Causal session evidence. The horizontal axis is time, not amplitude: each
 * marker sits at its proportional timestamp, the scrub/live marker names the
 * selected beat, and the concise reel below explains cause and effect in words.
 * Markers are letters first, so the surface stays intelligible without unicode,
 * colour, or motion.
 * ---------------------------------------------------------------------------
 */

import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import {
  cinemaSummary,
  locateBeat,
  type CinemaBeat,
  type CinemaBeatKind,
} from "../../../session/cinema.ts";
import { tr } from "../../../i18n/index.ts";
import { sectionRule } from "./chrome.ts";
import type { DeckNavState, DeckSessionSnapshot } from "./types.ts";

/** How many beats the reel names around the playhead. */
const REEL_WINDOW = 5;

function clock(at: number): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** Elapsed session time: milliseconds below a second, then s / m / h. */
function spanLabel(ms: number): string {
  const elapsed = Math.max(0, ms);
  if (elapsed < 1000) return `${Math.round(elapsed)}ms`;
  const seconds = Math.round(elapsed / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

function kindLabel(kind: CinemaBeatKind): string {
  switch (kind) {
    case "tool":
      return tr("deck.cinema.kindTool", "tool");
    case "turn":
      return tr("deck.cinema.kindTurn", "turn");
    case "stream":
      return tr("deck.cinema.kindStream", "stream");
    case "idle":
      return tr("deck.cinema.kindIdle", "idle");
    default:
      return tr("deck.cinema.kindMotion", "event");
  }
}

interface MarkerSpec {
  glyph: string;
  color: ThemeColor;
  meaning: string;
}

function markerFor(beat: CinemaBeat): MarkerSpec {
  const text = beat.label.toLowerCase();
  if (text.includes("block") || text.includes("deny") || text.includes("error")) {
    return { glyph: "!", color: "error", meaning: "blocked" };
  }
  if (text.includes("complete") || text.includes("done")) {
    return { glyph: "*", color: "success", meaning: "complete" };
  }
  switch (beat.kind) {
    case "turn":
      return { glyph: "T", color: "text", meaning: "turn" };
    case "stream":
      return { glyph: "s", color: "accent", meaning: "stream" };
    case "tool":
      return { glyph: "t", color: "warning", meaning: "tool" };
    case "idle":
      return { glyph: "i", color: "dim", meaning: "idle" };
    default:
      return { glyph: "e", color: "muted", meaning: "event" };
  }
}

function proportionalColumn(at: number, from: number, to: number, width: number): number {
  const span = Math.max(1, to - from);
  const position = Math.round(((at - from) / span) * Math.max(0, width - 1));
  return Math.max(0, Math.min(width - 1, position));
}

interface TimelineCell {
  glyph: string;
  color: ThemeColor;
  priority: number;
}

/** One proportional time row. Later beats win collisions; structure beats intensity. */
function timelineCells(
  beats: readonly CinemaBeat[],
  from: number,
  to: number,
  width: number,
): TimelineCell[] {
  const cells: TimelineCell[] = Array.from({ length: width }, () => ({
    glyph: "·",
    color: "dim" as ThemeColor,
    priority: 0,
  }));
  const priorityFor = (beat: CinemaBeat): number => {
    if (beat.kind === "turn") return 3;
    if (beat.kind === "tool") return 2;
    return 1;
  };
  for (const beat of beats) {
    const column = proportionalColumn(beat.at, from, to, width);
    const marker = markerFor(beat);
    const priority = priorityFor(beat);
    if (priority >= cells[column]!.priority) {
      cells[column] = { glyph: marker.glyph, color: marker.color, priority };
    }
  }
  return cells;
}

export function cinemaLines(
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
  width: number,
  theme: Theme,
): string[] {
  const paint = (color: ThemeColor, text: string) => theme.fg(color, text);
  const beats = snapshot.cinema.beats;
  const summary = cinemaSummary(snapshot.cinema);
  const lines: string[] = [
    paint(
      "muted",
      tr("deck.cinema.header", "{beats} beats · {span}", {
        beats: summary.beats,
        span: spanLabel(summary.spanMs),
      }),
    ),
  ];
  if (beats.length === 0) {
    lines.push(
      paint(
        "muted",
        tr(
          "deck.cinema.empty",
          "No beats yet — this session has not done anything to replay.",
        ),
      ),
    );
    return lines;
  }

  const cursor = locateBeat(
    snapshot.cinema,
    state.selectedCinema,
    state.cinemaAnchorAt,
    state.cinemaAnchorBeat ?? null,
  );
  const first = beats[0]!;
  const last = beats[beats.length - 1]!;
  const from = first.at;
  const to = Math.max(last.at, first.at + 1);
  const selected = beats[cursor]!;
  const inner = Math.max(12, width);

  const timeline = timelineCells(beats, from, to, inner)
    .map((cell) => paint(cell.color, cell.glyph))
    .join("");
  const cursorColumn = proportionalColumn(selected.at, from, to, inner);
  const liveColumn = proportionalColumn(last.at, from, to, inner);
  const guides = Array.from({ length: inner }, (_, column) => {
    if (column === cursorColumn) return paint("accent", "^");
    if (column === liveColumn) return paint("dim", "|");
    return " ";
  }).join("");

  const scale = Array.from({ length: inner }, (_, column) => {
    if (column === 0) return paint("dim", "|");
    if (column === inner - 1) return paint("dim", "|");
    if ((inner >= 40 && column % 10 === 0) || (inner < 40 && column % 8 === 0)) return paint("dim", "+");
    return " ";
  }).join("");
  lines.push(scale);
  lines.push(truncateToWidth(timeline, inner, "", true));
  lines.push(guides);
  lines.push(
    paint(
      "text",
      tr("deck.cinema.playhead", "{clock} · {label} · intensity {pct}%", {
        clock: clock(selected.at),
        label: selected.label,
        pct: Math.round(selected.intensity * 100),
      }),
    ),
  );
  if (inner >= 64) {
    lines.push(paint("muted", tr(
      "deck.cinema.timelineLegend",
      "T turn · s stream · t tool · i idle · ! blocked · * complete · ^ scrub · | live",
    )));
  } else if (inner >= 42) {
    lines.push(paint("muted", tr(
      "deck.cinema.timelineLegendCompact",
      "T turn · s stream · t tool · i idle · ! block · * done",
    )));
  }
  lines.push("");
  lines.push(sectionRule(theme, tr("deck.cinema.reel", "Last beats"), inner));

  const start = Math.max(
    0,
    Math.min(beats.length - REEL_WINDOW, cursor - Math.floor(REEL_WINDOW / 2)),
  );
  const end = Math.min(beats.length, start + REEL_WINDOW);
  for (let i = start; i < end; i++) {
    const beat = beats[i]!;
    const active = i === cursor;
    const marker = paint(active ? "accent" : "muted", active ? "›" : " ");
    const kind = paint(active ? "accent" : "muted", kindLabel(beat.kind).padEnd(6));
    const evidence = active ? paint("text", beat.label) : beat.label;
    const compact = inner < 42;
    const time = compact ? clock(beat.at).slice(0, 5) : clock(beat.at);
    const pct = compact ? "" : ` ${paint("dim", `${Math.round(beat.intensity * 100)}%`)}`;
    const row = `${marker} ${time} ${kind} ${evidence}${pct}`;
    lines.push(truncateToWidth(row, inner, "…", true));
  }

  // The rows above are already semantic text. At very narrow widths keep the
  // causal row and evidence; the legend is the first optional rail to disappear.
  return lines.filter((line) => visibleWidth(line) > 0 || line === "");
}
