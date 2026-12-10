/**
 * frame-shell.ts
 * ---------------------------------------------------------------------------
 * Opening and closing chrome rows for the framed Deck. `render.ts` owns route
 * content; `frame.ts` owns measurements and paint; this module keeps the
 * repetitive edge assembly out of the compositor.
 * ---------------------------------------------------------------------------
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import type { DeckNavState } from "./types.ts";
import {
  asciifyDeckCopy,
  deckFooter,
  edgeJoin,
  edgeLine,
  fitFooter,
  reveal,
  type DeckChrome,
  type EdgeAurora,
} from "./frame.ts";

type AuroraFor = (edge: "top" | "bottom") => EdgeAurora;
type Junctions = (glyph: string) => Map<number, string>;
type Wrap = (text: string) => string;

interface DeckFrameOpeningOptions {
  theme: Theme;
  inner: number;
  entrance: number;
  sweep: number;
  chrome: DeckChrome;
  auroraFor: AuroraFor;
  junctions: Junctions;
  topJoin: string;
  header: string;
  wrap: Wrap;
}

export function appendDeckFrameOpening(lines: string[], options: DeckFrameOpeningOptions): void {
  const { theme, inner, entrance, sweep, chrome, auroraFor, junctions, topJoin, header, wrap } = options;
  lines.push(edgeLine(theme, inner, entrance, sweep, chrome.corners.tl, chrome.corners.tr, auroraFor("top"), chrome.dividers.horizontal));
  lines.push(wrap(reveal(header, (entrance - 0.15) / 0.6, inner)));
  lines.push(edgeLine(theme, inner, entrance, 1, chrome.dividers.joinLeft ?? edgeJoin(chrome.dividers.cross, chrome.dividers.horizontal, "left"), chrome.dividers.joinRight ?? edgeJoin(chrome.dividers.cross, chrome.dividers.horizontal, "right"), auroraFor("top"), chrome.dividers.horizontal, junctions(topJoin)));
}

interface DeckFrameClosingOptions {
  theme: Theme;
  inner: number;
  entrance: number;
  chrome: DeckChrome;
  auroraFor: AuroraFor;
  junctions: Junctions;
  bottomJoin: string;
  state: DeckNavState;
  ascii: boolean;
  wrap: Wrap;
}

export function appendDeckFrameClosing(lines: string[], options: DeckFrameClosingOptions): void {
  const { theme, inner, entrance, chrome, auroraFor, junctions, bottomJoin, state, ascii, wrap } = options;
  lines.push(edgeLine(theme, inner, entrance, 1, chrome.dividers.joinLeft ?? edgeJoin(chrome.dividers.cross, chrome.dividers.horizontal, "left"), chrome.dividers.joinRight ?? edgeJoin(chrome.dividers.cross, chrome.dividers.horizontal, "right"), undefined, chrome.dividers.horizontal, junctions(bottomJoin)));
  const footer = fitFooter(ascii ? asciifyDeckCopy(deckFooter(state)) : deckFooter(state), inner);
  lines.push(wrap(reveal(theme.fg("dim", truncateToWidth(footer, inner, ascii ? "..." : "…", true)), (entrance - 0.3) / 0.6, inner)));
  lines.push(edgeLine(theme, inner, entrance, 1, chrome.corners.bl, chrome.corners.br, auroraFor("bottom"), chrome.dividers.horizontal));
}
