/**
 * frame.ts
 * ---------------------------------------------------------------------------
 * The Deck's framed surface: the outer edge, the reveal masks, the body clip
 * and the footer legend. Split from `render.ts` so the compositor reads as
 * layout and this file owns chrome + motion.
 * ---------------------------------------------------------------------------
 */

import { sliceByColumn, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { clamp01 } from "../../../motion/design.ts";
import { tr } from "../../../i18n/index.ts";
import type { DeckNavState } from "./types.ts";
import { localizedRouteDefs } from "./routes.ts";
import { edgeLine, edgeJoin, type EdgeAurora } from "../../../render/edge-line.ts";

export { edgeLine, edgeJoin, type EdgeAurora };

/** The Deck receives a width but no viewport height, so it bounds its own
 * body: a long ideas queue or a big guardrail list must never grow the box
 * past the screen. */
export const MAX_CENTER_ROWS = 16;
export const MAX_RAIL_ROWS = 16;

/** Below this inner width the Deck drops the rail instead of colliding. */
export const RAIL_MIN_INNER = 88;

/** Exact column widths shared by the live Deck and renderer proofs. */
export function deckColumns(width: number) {
  const inner = Math.max(40, Math.floor(width) - 2);
  const showRail = inner >= RAIL_MIN_INNER;
  const showNav = inner >= 62;
  const leftW = showNav ? Math.max(18, Math.floor(inner * 0.18)) : 0;
  const rightW = showRail ? Math.max(18, Math.floor(inner * 0.24)) : 0;
  const columnChrome = 2 + (showNav ? 2 : 0) + (showRail ? 2 : 0);
  const centerW = Math.max(20, inner - leftW - rightW - columnChrome);
  return { inner, showRail, showNav, leftW, rightW, centerW };
}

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

/** Row in the navigation column occupied by a route, including section spacing. */
export function navRowForRoute(route: DeckNavState["route"], hasGroupGap = true): number {
  let row = 1;
  for (const def of localizedRouteDefs()) {
    if (hasGroupGap && def.id === "appearance") row++;
    if (def.id === route) return row;
    row++;
  }
  return -1;
}
