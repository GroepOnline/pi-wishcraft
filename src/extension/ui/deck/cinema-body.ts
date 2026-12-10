/**
 * cinema-body.ts
 * ---------------------------------------------------------------------------
 * Causal session evidence. The horizontal axis is time: letters name the kind
 * of beat at each shared time bucket, the braille band under them carries the
 * intensity shape, and the concise reel explains cause and effect in words.
 * Markers stay letters first, so the surface remains intelligible without
 * unicode, colour, or motion; ASCII hosts keep that semantic layer without the
 * braille density matrix.
 * ---------------------------------------------------------------------------
 */

import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { clamp01 } from "../../../motion/design.ts";
import {
  cinemaTimeColumn,
  renderCinemaBandCells,
  type CinemaBandCell,
} from "../../../render/cinema-band.ts";
import {
  cinemaSummary,
  locateBeat,
  type CinemaBeat,
  type CinemaBeatKind,
} from "../../../session/cinema.ts";
import { motionRampCode, motionRampPalette } from "../../../theme/colors.ts";
import { tr } from "../../../i18n/index.ts";
import type { ChromeDensity } from "../../../config/types-appearance.ts";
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
  priority: number;
}

function markerFor(beat: CinemaBeat): MarkerSpec {
  const text = beat.label.toLowerCase();
  if (text.includes("block") || text.includes("deny") || text.includes("error")) {
    return { glyph: "!", color: "error", priority: 5 };
  }
  if (text.includes("complete") || text.includes("done")) {
    return { glyph: "*", color: "success", priority: 4 };
  }
  switch (beat.kind) {
    case "turn":
      return { glyph: "T", color: "text", priority: 3 };
    case "stream":
      return { glyph: "s", color: "accent", priority: 1 };
    case "tool":
      return { glyph: "t", color: "warning", priority: 2 };
    case "idle":
      return { glyph: "i", color: "dim", priority: 1 };
    default:
      return { glyph: "e", color: "muted", priority: 1 };
  }
}

function proportionalColumn(at: number, from: number, to: number, width: number): number {
  return cinemaTimeColumn(at, from, to, width);
}

/** Keep significant beats visible when several events share one terminal cell. */
function timelineCells(
  beats: readonly CinemaBeat[],
  from: number,
  to: number,
  width: number,
  ascii: boolean,
): MarkerSpec[] {
  const cells: MarkerSpec[] = Array.from({ length: width }, () => ({
    glyph: ascii ? "." : "·",
    color: "dim",
    priority: 0,
  }));
  for (const beat of beats) {
    const column = proportionalColumn(beat.at, from, to, width);
    const marker = markerFor(beat);
    if (marker.priority >= cells[column]!.priority) cells[column] = marker;
  }
  return cells;
}

function timeScale(width: number, span: number): string {
  const end = spanLabel(span);
  if (width < end.length + 5) return truncateToWidth(`+${end}`, width);
  const tail = `+${end}`;
  const center = `+${spanLabel(span / 2)}`;
  // Centre the midpoint label over its timeline cell. Leave both ends readable.
  const middle = Math.round((width - 1) / 2) - Math.floor(center.length / 2);
  const right = width - tail.length;
  if (span === 0 || width < 32 || middle < 3 || middle + center.length >= right) {
    return `0${" ".repeat(right - 1)}${tail}`;
  }
  return `0${" ".repeat(middle - 1)}${center}${" ".repeat(right - middle - center.length)}${tail}`;
}

/**
 * Two rows fit the Deck's fixed body without dropping the causal legend or a
 * reel entry. Compact chrome omits this optional matrix first so the semantic
 * reel keeps its full evidence budget. The pure renderer still defaults to
 * three rows; here sixteen dot levels are enough because the letter row
 * already carries beat identity.
 */
const DECK_CINEMA_BAND_ROWS = 2;
const COMPACT_CINEMA_BAND_ROWS = 0;
const BRAILLE_BLANK = "\u2800";

/** Paint bucket density through the same ember ramp as the Hearth. */
function paintCinemaBand(
  rows: CinemaBandCell[][],
  paint: (color: ThemeColor, text: string) => string,
): string[] {
  const ramp = motionRampPalette("accent", "sep");
  return rows.map((row) =>
    row
      .map((cell) => {
        if (cell.playhead) return paint("accent", cell.glyph);
        if (cell.heat <= 0 || cell.glyph === BRAILLE_BLANK) return cell.glyph;
        const code = motionRampCode(ramp, 1 - clamp01(cell.heat));
        return code ? `${code}${cell.glyph}\x1b[39m` : cell.glyph;
      })
      .join(""),
  );
}

type CinemaBeatList = DeckSessionSnapshot["cinema"]["beats"];
type CinemaPaint = (color: ThemeColor, text: string) => string;

function cinemaTimelineLines(
  cinema: DeckSessionSnapshot["cinema"],
  state: DeckNavState,
  width: number,
  paint: CinemaPaint,
  { ascii = false, density = "medium" }: { ascii?: boolean; density?: ChromeDensity } = {},
): { lines: string[]; cursor: number; inner: number } {
  const beats = cinema.beats;
  const summary = cinemaSummary(cinema);
  const cursor = locateBeat(
    cinema,
    state.selectedCinema,
    state.cinemaAnchorAt,
    state.cinemaAnchorBeat ?? null,
  );
  const first = beats[0]!;
  const last = beats[beats.length - 1]!;
  const from = first.at;
  const to = Math.max(last.at, first.at + 1);
  const selected = beats[cursor]!;
  const inner = Math.max(1, Math.floor(width));
  const timeline = timelineCells(beats, from, to, inner, ascii)
    .map((cell) => paint(cell.color, cell.glyph))
    .join("");
  const cursorColumn = proportionalColumn(selected.at, from, to, inner);
  const liveColumn = proportionalColumn(last.at, from, to, inner);
  const guides = Array.from({ length: inner }, (_, column) => {
    if (column === cursorColumn) return paint("accent", "^");
    if (column === liveColumn) return paint("dim", "|");
    return " ";
  }).join("");
  const lines = [
    paint("dim", timeScale(inner, summary.spanMs)),
    truncateToWidth(timeline, inner, "", true),
    guides,
    paint(
      "text",
      tr("deck.cinema.playhead", "{clock} · {label} · intensity {pct}%", {
        clock: clock(selected.at),
        label: selected.label,
        pct: Math.round(selected.intensity * 100),
      }),
    ),
  ];
  const bandRows = density === "compact" ? COMPACT_CINEMA_BAND_ROWS : DECK_CINEMA_BAND_ROWS;
  if (!ascii && bandRows > 0) {
    lines.push(
      ...paintCinemaBand(
        renderCinemaBandCells({
          width: inner,
          height: bandRows,
          beats,
          from,
          to,
          playhead: selected.at,
        }),
        paint,
      ),
    );
  }
  return { lines, cursor, inner };
}

function cinemaLegendLine(inner: number, ascii: boolean): string | null {
  const legends = [
    tr("deck.cinema.timelineLegend", "T turn · s stream · t tool · i idle · e event · ! blocked · * complete · ^ scrub · | live"),
    tr("deck.cinema.timelineLegendCompact", "T turn · s stream · t tool · i idle · e event · ! block · * done"),
    tr("deck.cinema.timelineLegendMinimal", "T turn · s stream · t tool · ! blocked"),
  ];
  const legend = legends.find((text) => visibleWidth(text) <= inner);
  return legend ? (ascii ? legend.replaceAll("·", ".") : legend) : null;
}

function cinemaReelLines(
  beats: CinemaBeatList,
  cursor: number,
  inner: number,
  ascii: boolean,
  paint: CinemaPaint,
): string[] {
  const lines: string[] = [];
  const start = Math.max(
    0,
    Math.min(beats.length - REEL_WINDOW, cursor - Math.floor(REEL_WINDOW / 2)),
  );
  const end = Math.min(beats.length, start + REEL_WINDOW);
  for (let i = start; i < end; i++) {
    const beat = beats[i]!;
    const active = i === cursor;
    const marker = paint(active ? "accent" : "muted", active ? (ascii ? ">" : "›") : " ");
    const kind = paint(active ? "accent" : "muted", kindLabel(beat.kind).padEnd(6));
    const evidence = active ? paint("text", beat.label) : beat.label;
    const compact = inner < 42;
    const time = compact ? clock(beat.at).slice(0, 5) : clock(beat.at);
    const pct = compact ? "" : ` ${paint("dim", `${Math.round(beat.intensity * 100)}%`)}`;
    const row = `${marker} ${time} ${kind} ${evidence}${pct}`;
    lines.push(truncateToWidth(row, inner, "…", true));
  }
  return lines;
}

export function cinemaLines(
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
  width: number,
  theme: Theme,
  { ascii = false, rule, density = "medium" }: { ascii?: boolean; rule?: string; density?: ChromeDensity } = {},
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

  const timeline = cinemaTimelineLines(snapshot.cinema, state, width, paint, { ascii, density });
  const inner = timeline.inner;
  lines.push(...timeline.lines);
  const legend = cinemaLegendLine(inner, ascii);
  if (legend) {
    lines.push(paint("muted", legend));
  }
  lines.push(sectionRule(theme, tr("deck.cinema.reel", "Last beats"), inner, rule ?? (ascii ? "-" : "─")));
  lines.push(...cinemaReelLines(beats, timeline.cursor, inner, ascii, paint));

  // The rows above are already semantic text. At very narrow widths keep the
  // causal row and evidence; the legend is the first optional rail to disappear.
  return lines.filter((line) => visibleWidth(line) > 0 || line === "");
}
