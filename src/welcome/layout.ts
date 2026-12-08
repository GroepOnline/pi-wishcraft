import { visibleWidth, truncateToWidth } from "@earendil-works/pi-tui";

export function fitToWidth(str: string, width: number): string {
  const visLen = visibleWidth(str);
  if (visLen > width) return truncateToWidth(str, width, "…");
  return str + " ".repeat(width - visLen);
}

export function centerText(text: string, width: number): string {
  const visLen = visibleWidth(text);
  if (visLen > width) return truncateToWidth(text, width, "…");
  if (visLen === width) return text;
  const leftPad = Math.floor((width - visLen) / 2);
  const rightPad = width - visLen - leftPad;
  return " ".repeat(leftPad) + text + " ".repeat(rightPad);
}

export function getBoxLayout(termWidth: number) {
  const minLayoutWidth = 44;
  if (!Number.isFinite(termWidth) || termWidth < minLayoutWidth) return null;

  // Enterprise width discipline: never outgrow the terminal or the design's
  // measure. Narrow terminals become one legible column instead of protecting
  // decorative art while labels truncate.
  const boxWidth = Math.max(minLayoutWidth, Math.min(Math.floor(termWidth), 96));
  const twoColumn = boxWidth >= 76;
  const leftCol = twoColumn ? 24 : 0;
  const rightCol = Math.max(1, boxWidth - leftCol - (twoColumn ? 3 : 2));
  return { boxWidth, leftCol, rightCol, twoColumn };
}
