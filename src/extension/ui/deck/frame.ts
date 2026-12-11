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
import { meteorRow } from "../../../motion/meteor.ts";
import { tr } from "../../../i18n/index.ts";
import { effectiveAppearanceMix, resolveAppearanceMix } from "../../../config/appearance.ts";
import type { ResolvedAppearance } from "../../../config/types-appearance.ts";
import { config } from "../../core/state.ts";
import { auroraActive, auroraCode } from "../../../render/aurora.ts";
import { paintSelectionCell, paintSurfaceLine, tokenBackgroundCode } from "../../../render/surface-paint.ts";
import { motionRampPalette, type MotionRampPalette } from "../../../theme/colors.ts";
import { hearthDrive } from "./hearth-body.ts";
import type { DeckNavState, DeckSessionSnapshot } from "./types.ts";
import { padCol } from "./chrome.ts";
import { localizedRouteDefs } from "./routes.ts";
import { edgeLine, edgeJoin, type EdgeAurora } from "../../../render/edge-line.ts";

export { edgeLine, edgeJoin, type EdgeAurora };

export type DeckChrome = ResolvedAppearance["chrome"];

export function resolveDeckFrameChrome(hostAscii: boolean): {
  appearance: ResolvedAppearance;
  chrome: DeckChrome;
  ascii: boolean;
  surfaceBackground: string;
  raisedBackground: string;
  selectionBackground: string;
  vertical: string;
} {
  const appearance = resolveAppearanceMix(
    effectiveAppearanceMix(config.appearance, config.preset),
  );
  const chrome = appearance.glyphs.mode === "ascii" || hostAscii ? asciiChromeGeometry(appearance.chrome) : appearance.chrome;
  const ascii = appearance.glyphs.mode === "ascii" || hostAscii;
  return {
    appearance,
    chrome,
    ascii,
    surfaceBackground: tokenBackgroundCode("surface", appearance.tokens),
    raisedBackground: tokenBackgroundCode("surfaceRaised", appearance.tokens),
    selectionBackground: tokenBackgroundCode("selection", appearance.tokens),
    vertical: chrome.dividers.vertical,
  };
}

function deckJoinGlyphs(cross: string, ascii: boolean): [string, string] {
  if (cross === "╬") return ["╦", "╩"];
  if (cross === "╋") return ["┳", "┻"];
  if (ascii) return ["+", "+"];
  return ["┬", "┴"];
}

export function deckJunctions(
  chrome: DeckChrome,
  { hasNav: showNav, hasRail: showRail, leftW, centerW, isAscii: ascii }: {
    hasNav: boolean; hasRail: boolean; leftW: number; centerW: number; isAscii: boolean;
  },
): { junctions: (glyph: string) => Map<number, string>; topJoin: string; bottomJoin: string } {
  const junctionColumns = chrome.dividers.cross.trim()
    ? [...(showNav ? [leftW + 1] : []), ...(showRail ? [leftW + centerW + 3] : [])]
    : [];
  const [topJoin, bottomJoin] = deckJoinGlyphs(chrome.dividers.cross, ascii);
  return {
    junctions: (glyph: string) => new Map(junctionColumns.map((column) => [column, glyph])),
    topJoin,
    bottomJoin,
  };
}

export function deckAuroraFor(
  snapshot: DeckSessionSnapshot,
  visualTick: number,
  pulse: number,
  ambientMotionAllowed: boolean,
): { auroraRamp: ReturnType<typeof motionRampPalette>; frameDrive: number; auroraFor: (edge: "top" | "bottom") => EdgeAurora } {
  const auroraRamp = motionRampPalette("accent", "sep");
  const frameDrive = hearthDrive(snapshot);
  return {
    auroraRamp,
    frameDrive,
    auroraFor: (edge) => ({
      active: ambientMotionAllowed && pulse > 0 && auroraActive(frameDrive, pulse),
      code: (position) =>
        auroraCode(auroraRamp, {
          position,
          now: visualTick,
          drive: frameDrive,
          flare: pulse,
          edge,
        }),
    }),
  };
}

/** Map one structural chrome cell to ASCII. Anything that is not unicode box
 * drawing — spaces and empty strings from explicit borderless/minimal frames,
 * custom glyphs — passes through untouched. */
function asciiChromeCell(cell: string): string {
  if (cell.length !== 1) return cell;
  if ("╭╮╰╯┌┐└┘╔╗╚╝".includes(cell)) return "+";
  if ("─━═".includes(cell)) return "-";
  if ("│┃║".includes(cell)) return "|";
  if ("┼╋╬┬┳╦┴┻╩├┣╠┤┫╣".includes(cell)) return "+";
  return cell;
}

/** ASCII fallback for deck chrome copy: structural separators and arrows in
 * labels and legends. User content never passes through here — only tr() copy. */
export function asciifyDeckCopy(text: string): string {
  return text
    .replaceAll("·", ".")
    .replaceAll("—", "-")
    .replaceAll("…", "...")
    .replaceAll("↑", "^")
    .replaceAll("↓", "v")
    .replaceAll("←", "<")
    .replaceAll("→", ">");
}

/** ASCII fallback for structural glyphs embedded in chrome copy: separators,
 * activity markers, meters and status marks. Width-neutral except the contract
 * success mark "ok", which columns absorb through their own truncation. */
export function asciifyDeckStructure(text: string): string {
  return asciifyDeckCopy(text)
    .replaceAll("◌", "o")
    .replaceAll("●", "*")
    .replaceAll("▸", ">")
    .replaceAll("✓", "ok")
    .replaceAll("×", "x")
    .replaceAll("█", "#")
    .replaceAll("░", "-")
    .replace(/[▏▎▍▌▋▊▉]/g, "#");
}

function asciiChromeGeometry(chrome: DeckChrome): DeckChrome {
  return {
    ...chrome,
    corners: {
      tl: asciiChromeCell(chrome.corners.tl),
      tr: asciiChromeCell(chrome.corners.tr),
      bl: asciiChromeCell(chrome.corners.bl),
      br: asciiChromeCell(chrome.corners.br),
    },
    dividers: Object.fromEntries(
      Object.entries(chrome.dividers).map(([key, value]) => [key, typeof value === "string" ? asciiChromeCell(value) : value]),
    ) as typeof chrome.dividers,
  };
}

/** The Deck receives a width but no viewport height, so it bounds its own
 * body: a long ideas queue or a big guardrail list must never grow the box
 * past the screen. */
export const MAX_CENTER_ROWS = 16;
export const MAX_RAIL_ROWS = 16;

/** Below this inner width the Deck drops the rail instead of colliding. */
export const RAIL_MIN_INNER = 76;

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


export interface DeckBodyRowsOptions {
  theme: Theme;
  nav: string[];
  center: string[];
  right: string[];
  showNav: boolean;
  showRail: boolean;
  leftW: number;
  centerW: number;
  rightW: number;
  densityRows: number;
  selectedNavRow: number;
  entrance: number;
  skyPhase?: number;
  ascii: boolean;
  vertical: string;
  selectionBackground: string;
  surfaceBackground: string;
  border: (text: string) => string;
}

/** Compose the aligned nav/body/rail cells before the outer border wraps them. */
export function composeDeckBodyRows(options: DeckBodyRowsOptions): string[] {
  const {
    theme,
    nav,
    center,
    right,
    showNav,
    showRail,
    leftW,
    centerW,
    rightW,
    densityRows,
    selectedNavRow,
    entrance,
    skyPhase,
    ascii,
    vertical,
    selectionBackground,
    surfaceBackground,
    border,
  } = options;
  const ellipsis = ascii ? "..." : "…";
  const navReveal = (entrance - 0.1) / 0.5;
  const centerReveal = (entrance - 0.22) / 0.55;
  const railReveal = (entrance - 0.35) / 0.6;
  const rowCount = Math.max(nav.length, center.length, right.length, densityRows);
  const rows: string[] = [];
  for (let i = 0; i < rowCount; i++) {
    const navCell = reveal(padCol(nav[i] ?? "", leftW, ellipsis), navReveal, leftW);
    const left = i === selectedNavRow
      ? paintSelectionCell(navCell, selectionBackground, surfaceBackground)
      : navCell;
    const sky = skyPhase !== undefined && !center[i]
      ? theme.fg("dim", meteorRow(centerW, i, skyPhase, 16, ascii))
      : "";
    const mid = reveal(padCol(center[i] || sky, centerW, ellipsis), centerReveal, centerW);
    const railCell = reveal(padCol(right[i] ?? "", rightW, ellipsis), railReveal, rightW);
    const rightCol = showRail ? `${border(vertical)} ${railCell}` : "";
    const centerCell = showNav ? ` ${mid}` : mid;
    const trailing = showRail || showNav ? " " : "";
    rows.push(showNav ? ` ${left}${border(vertical)}${centerCell}${rightCol}${trailing}` : ` ${centerCell}${rightCol}${trailing}`);
  }
  return rows;
}

export interface DeckFrameSurfaceOptions {
  lines: string[];
  vertical: string;
  sideBorder: string;
  isAmbientMotionAllowed: boolean;
  pulse: number;
  frameDrive: number;
  auroraRamp: MotionRampPalette;
  visualTick: number;
  surfaceBackground: string;
  raisedBackground: string;
}

/** Paint the aurora side cells and flat surface backgrounds around framed rows. */
export function paintDeckFrameSurface(options: DeckFrameSurfaceOptions): string[] {
  const {
    lines,
    vertical,
    sideBorder,
    isAmbientMotionAllowed,
    pulse,
    frameDrive,
    auroraRamp,
    visualTick,
    surfaceBackground,
    raisedBackground,
  } = options;
  const rows = lines.length;
  const sideCell = (edge: "left" | "right", position: number): string => {
    if (!isAmbientMotionAllowed || pulse <= 0 || !auroraActive(frameDrive, pulse)) return sideBorder;
    const code = auroraCode(auroraRamp, {
      position,
      now: visualTick,
      drive: frameDrive,
      flare: pulse,
      edge,
    });
    return code ? `${code}${vertical}\x1b[39m` : sideBorder;
  };
  const framed = lines.map((line, row) => {
    if (!line.startsWith(sideBorder) || !line.endsWith(sideBorder)) return line;
    const position = rows <= 1 ? 0 : row / (rows - 1);
    const body = line.slice(sideBorder.length, line.length - sideBorder.length);
    return `${sideCell("left", position)}${body}${sideCell("right", position)}`;
  });
  return framed.map((line, row) => paintSurfaceLine(
    line,
    row === 1 || row === framed.length - 2 ? raisedBackground : surfaceBackground,
  ));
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
