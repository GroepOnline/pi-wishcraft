/**
 * cinema-body.ts
 * ---------------------------------------------------------------------------
 * The Deck's Cinema route: the session so far, replayed. A braille timeline
 * shows every recorded beat as dot density, the playhead marks the beat under
 * the scrub cursor, and the reel below names the newest beats with the current
 * one highlighted.
 *
 * Scrubbing only moves `state.selectedCinema`. Nothing here reads the live
 * signal or rewrites the buffer, so browsing the film cannot disturb the
 * session that is still recording it.
 * ---------------------------------------------------------------------------
 */

import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { clamp01 } from "../../../motion/design.ts";
import {
  CINEMA_BAND_ROWS,
  renderCinemaBandCells,
  cinemaPlayheadColumn,
} from "../../../render/cinema-band.ts";
import {
  cinemaSummary,
  locateBeat,
  type CinemaBeatKind,
} from "../../../session/cinema.ts";
import { motionRampCode, motionRampPalette } from "../../../theme/colors.ts";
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
      return tr("deck.cinema.kindMotion", "motion");
  }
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
    tr("deck.cinema.header", "{beats} beats · {span}", {
      beats: summary.beats,
      span: spanLabel(summary.spanMs),
    }),
    "",
  ];
  if (beats.length === 0) {
    lines.push(
      tr(
        "deck.cinema.empty",
        "No beats yet — this session has not done anything to replay.",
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
  // A one-beat session has no span: give the band a one-millisecond window so
  // the playhead has a column instead of dividing by zero.
  const from = first.at;
  const to = Math.max(last.at, first.at + 1);
  const selected = beats[cursor]!;

  const cells = renderCinemaBandCells({
    width,
    height: CINEMA_BAND_ROWS,
    beats,
    from,
    to,
    playhead: selected.at,
  });
  const ramp = motionRampPalette("accent", "sep");
  for (const row of cells) {
    lines.push(
      row
        .map((cell) => {
          if (cell.playhead) return paint("accent", cell.glyph);
          if (cell.heat <= 0) return cell.glyph;
          const code = motionRampCode(ramp, 1 - clamp01(cell.heat));
          return code ? `${code}${cell.glyph}\x1b[39m` : cell.glyph;
        })
        .join(""),
    );
  }

  const column = cinemaPlayheadColumn({ width, from, to, playhead: selected.at });
  lines.push(`${" ".repeat(column)}${paint("accent", "▲")}`);
  // The caption must describe the *selected* beat, not whichever equal-timestamp
  // beat a lookup happens to return: with two beats in one millisecond the
  // highlighted reel row and the caption have to agree.
  lines.push(
    paint(
      "muted",
      tr("deck.cinema.playhead", "{clock} · {label} · {pct}%", {
        clock: clock(selected.at),
        label: selected.label,
        pct: Math.round(selected.intensity * 100),
      }),
    ),
  );
  lines.push("");
  lines.push(sectionRule(theme, tr("deck.cinema.reel", "LAST BEATS"), width));

  const start = Math.max(
    0,
    Math.min(beats.length - REEL_WINDOW, cursor - Math.floor(REEL_WINDOW / 2)),
  );
  const end = Math.min(beats.length, start + REEL_WINDOW);
  for (let i = start; i < end; i++) {
    const beat = beats[i]!;
    const active = i === cursor;
    const marker = paint(active ? "accent" : "muted", active ? "→" : " ");
    const badge = paint(active ? "accent" : "muted", kindLabel(beat.kind).padEnd(6));
    const label = active ? paint("text", beat.label) : beat.label;
    const pct = theme.fg("dim", `${Math.round(beat.intensity * 100)}%`);
    lines.push(
      truncateToWidth(
        `${marker}${clock(beat.at)} ${badge} ${label} ${pct}`,
        width,
        "…",
        true,
      ),
    );
  }
  return lines;
}
