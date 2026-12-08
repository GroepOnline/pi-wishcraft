/** Shared framed-edge renderer used by the Deck and by configuration previews. */
import type { ThemeLike } from "../config/types.ts";
import { clamp01 } from "../motion/design.ts";

const SWEEP_SEGMENT = 7;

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

/** Directional join glyph for a horizontal divider meeting the side rail. */
export function edgeJoin(cross: string, horizontal: string, side: "left" | "right"): string {
  if (cross === "┼") return side === "left" ? "├" : "┤";
  if (cross === "╋") return side === "left" ? "┣" : "┫";
  if (cross === "╬") return side === "left" ? "╠" : "╣";
  return cross || horizontal;
}

export function edgeLine(
  theme: ThemeLike,
  inner: number,
  entrance: number,
  sweep: number,
  open: string,
  close: string,
  aurora?: EdgeAurora,
  horizontal = "─",
  junctions?: ReadonlyMap<number, string>,
): string {
  const drawn = Math.max(0, Math.min(inner, Math.round(inner * clamp01(entrance))));
  const pad = inner - drawn;
  const leftPad = Math.floor(pad / 2);
  const cells: EdgeCell[] = Array.from({ length: inner }, () => ({ glyph: " ", tone: "border" }));
  for (let i = leftPad; i < leftPad + drawn; i++) {
    cells[i] = { glyph: junctions?.get(i) ?? horizontal, tone: "border" };
  }
  if (sweep < 1 && drawn > 0) {
    const segment = Math.min(SWEEP_SEGMENT, Math.max(2, Math.round(inner * 0.08)));
    const pos = Math.round((inner - segment) * clamp01(sweep));
    for (let i = pos; i < pos + segment && i < inner; i++) {
      const cell = cells[i]!;
      if (cell.glyph !== " ") cells[i] = { glyph: horizontal === "─" ? "━" : horizontal, tone: "accent" };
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
  // Frameless chrome still occupies its corner cells: every Deck row keeps one
  // terminal width, while the absent corner remains visually blank.
  const left = open || " ";
  const right = close || " ";
  return `${theme.fg("borderMuted", left)}${body}${theme.fg("borderMuted", right)}`;
}
