import type { TokenRole, WishcraftTokens } from "../config/types.ts";
import { ansi, colorEnabled } from "../theme/colors.ts";
import { tokenRgb } from "../theme/token-palette.ts";

export function tokenBackgroundCode(role: TokenRole, tokens: Partial<WishcraftTokens>): string {
  if (!colorEnabled()) return "";
  const [r, g, b] = tokenRgb(role, tokens);
  return ansi.getBgAnsi(r, g, b);
}

export function paintSurfaceLine(line: string, background: string): string {
  return background ? `${background}${line}\x1b[49m` : line;
}

export function paintSelectionCell(cell: string, selection: string, restoreSurface = ""): string {
  return selection ? `${selection}${cell}\x1b[49m${restoreSurface}` : cell;
}
