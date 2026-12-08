/**
 * frame.ts
 * ---------------------------------------------------------------------------
 * The Deck's framed surface: the outer edge, the reveal masks, the body clip
 * and the footer legend. Split from `render.ts` so the compositor reads as
 * layout and this file owns chrome + motion.
 * ---------------------------------------------------------------------------
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { sliceByColumn, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { clamp01 } from "../../../motion/design.ts";
import { tr } from "../../../i18n/index.ts";
import type { DeckNavState } from "./types.ts";

/** The Deck receives a width but no viewport height, so it bounds its own
 * body: a long ideas queue or a big guardrail list must never grow the box
 * past the screen. */
export const MAX_CENTER_ROWS = 16;
export const MAX_RAIL_ROWS = 16;

/** Below this inner width the Deck drops the rail instead of colliding. */
export const RAIL_MIN_INNER = 76;

/** Width of the travelling highlight that marks a route change. */
const SWEEP_SEGMENT = 7;

/**
 * Horizontal reveal used by the entrance and route transitions. Colour codes
 * survive because the slice is ANSI-aware: the pane slides in instead of
 * fading to plain text and back.
 */
export function reveal(text: string, p: number, width: number): string {
  const amount = clamp01(p);
  if (amount >= 1 || width <= 0) return text;
  // The peer guard registers this symbol, but a host below the floor still
  // hands us a module without it: reveal the text instead of throwing.
  if (typeof sliceByColumn !== "function") return text;
  const cut = Math.min(width, Math.ceil(width * (1 - amount)));
  if (cut <= 0) return text;
  const rest = sliceByColumn(text, cut, Math.max(0, width - cut));
  return `${" ".repeat(cut)}${rest}`;
}

/** Clip a body to a row budget, counting the overflow notice as one row. */
export function clipBody(
  lines: string[],
  maxRows: number,
  tail: (overflow: number) => string,
): string[] {
  if (lines.length <= maxRows) return lines;
  return [...lines.slice(0, Math.max(0, maxRows - 1)), tail(lines.length - maxRows + 1)];
}

interface EdgeCell {
  glyph: string;
  tone: "border" | "accent";
}

/**
 * The Deck's outer edge, drawn from the centre outward while the entrance
 * runs. A route change adds one travelling accent segment: the operator sees
 * the transition without the content moving under the cursor.
 */
export interface EdgeAurora {
  /** Per-cell colour for the drawn edge; "" falls back to the flat tone. */
  code(position: number): string;
  /** Paint the edge with individual cell colours (colour on, motion allowed). */
  active: boolean;
}

export function edgeLine(
  theme: Theme,
  inner: number,
  entrance: number,
  sweep: number,
  open: string,
  close: string,
  aurora?: EdgeAurora,
): string {
  const drawn = Math.max(0, Math.min(inner, Math.round(inner * clamp01(entrance))));
  const pad = inner - drawn;
  const leftPad = Math.floor(pad / 2);
  const cells: EdgeCell[] = Array.from({ length: inner }, () => ({ glyph: " ", tone: "border" }));
  for (let i = 0; i < drawn; i++) cells[leftPad + i] = { glyph: "─", tone: "border" };
  if (sweep < 1 && drawn > 0) {
    const segment = Math.min(SWEEP_SEGMENT, Math.max(2, Math.round(inner * 0.08)));
    const pos = Math.round((inner - segment) * clamp01(sweep));
    for (let i = pos; i < pos + segment && i < inner; i++) {
      const cell = cells[i]!;
      if (cell.glyph !== " ") cells[i] = { glyph: "━", tone: "accent" };
    }
  }
  const body = cells
    .map((cell, index) => {
      if (cell.tone === "accent") return theme.fg("accent", cell.glyph);
      if (cell.glyph === " " || !aurora?.active) return theme.fg("borderMuted", cell.glyph);
      const code = aurora.code(index / Math.max(1, inner - 1));
      return code ? `${code}${cell.glyph}\x1b[39m` : theme.fg("borderMuted", cell.glyph);
    })
    .join("");
  return `${theme.fg("borderMuted", open)}${body}${theme.fg("borderMuted", close)}`;
}

/**
 * Fit the footer to the frame. When a route's key list overruns, drop its
 * leading segments instead of clipping the tail: the per-route keys are also
 * printed in the body above, while `Esc Close` is the one hint that always
 * applies and must survive a narrow terminal.
 */
export function fitFooter(footer: string, width: number): string {
  if (visibleWidth(footer) <= width) return footer;
  const parts = footer.split(" · ");
  while (parts.length > 1) {
    parts.shift();
    const candidate = `… · ${parts.join(" · ")}`;
    if (visibleWidth(candidate) <= width) return candidate;
  }
  return truncateToWidth(footer, width, "…", true);
}

/** Footer hint for the current mode. */
export function deckFooter(state: DeckNavState): string {
  if (state.searchOpen) return `/ ${state.searchQuery}_`;
  if (state.composerOpen)
    return tr("deck.footer.composer", "←→ nudge · ↑↓ field · enter apply · esc back");
  if (state.skillWizard)
    return tr("deck.footer.wizard", "type · enter next · [ ] template · esc back");
  if (state.skillCreate)
    return tr("deck.footer.create", "type a name · enter create · esc cancel");
  // Nav column has focus: ↑↓ walks routes, → jumps back into the list.
  if (state.navMode)
    return tr("deck.footer.nav", "↑↓ route · → list · / Search · g h Home · Esc Close");
  switch (state.route) {
    case "appearance":
      return tr(
        "deck.footer.appearance",
        "↑↓ select base · enter apply · ←/tab nav · → list · / Search · Esc Close",
      );
    case "cinema":
      return tr(
        "deck.footer.cinema",
        "↑↓ scrub · t live edge · ←/tab nav · → list · Esc Close",
      );
    case "motion":
      return tr(
        "deck.footer.motion",
        "↑↓ motion · t event · e composer · enter apply · ←/tab nav · → list · Esc Close",
      );
    case "skills":
      return tr(
        "deck.footer.skills",
        "↑↓ skill · enter insert · n new · w wizard · / filter · ←/tab nav · → list · Esc Close",
      );
    case "ideas":
      return tr(
        "deck.footer.ideas",
        "↑↓ idea · enter status · / filter · ←/tab nav · → list · Esc Close",
      );
    case "ports":
      return tr(
        "deck.footer.ports",
        "↑↓ select · enter copy · r re-probe · / filter · ←/tab nav · Esc Close",
      );
    default:
      return tr(
        "deck.footer.default",
        "/ Search · g h Home · g s Signal · g f Hearth · ? Help · Esc Close",
      );
  }
}
