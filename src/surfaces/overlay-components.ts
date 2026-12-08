import type { Theme } from "@earendil-works/pi-coding-agent";
import { matchesKey, truncateToWidth, type SelectItem } from "@earendil-works/pi-tui";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function isTextInput(data: string): boolean {
  const withoutJoiners = data.replace(/[\u200c\u200d]/gu, "");
  return withoutJoiners.length > 0 && !/[\p{Cc}\p{Cf}]/u.test(withoutJoiners);
}

export function overlaySelectListTheme(theme: Theme) {
  return {
    selectedPrefix: (text: string) => theme.fg("accent", text),
    selectedText: (text: string) => theme.fg("accent", text),
    description: (text: string) => theme.fg("muted", text),
    scrollInfo: (text: string) => theme.fg("dim", text),
    noMatch: (text: string) => theme.fg("warning", text),
  };
}

/** Case-insensitive substring match on value, label, and description. */
export function applyOverlayFilter(
  items: readonly SelectItem[],
  query: string,
): SelectItem[] {
  const q = query.trim().normalize().toLowerCase();
  if (!q) return [...items];
  return items.filter((item) => {
    const hay = `${item.value}\n${item.label}\n${item.description ?? ""}`;
    return hay.normalize().toLowerCase().includes(q);
  });
}

export function isOverlayPrintable(data: string): boolean {
  return isTextInput(data) && graphemes.segment(data).containing(0)?.segment === data;
}

export function applyOverlayQueryKey(query: string, data: string): string | null {
  if (data === "\x15") return "";
  if (data === "\x7f" || data === "\b" || matchesKey(data, "backspace")) {
    return query.slice(0, graphemes.segment(query).containing(query.length - 1)?.index ?? 0);
  }
  if (isTextInput(data)) return query + data;
  return null;
}

export function renderOverlayBox(
  theme: Theme,
  width: number,
  { title, body, hint }: { title: string; body: readonly string[]; hint: string },
): string[] {
  const innerWidth = Math.max(1, width - 2);
  const border = (text: string) => theme.fg("dim", text);
  const wrapRow = (text: string): string =>
    `${border("│")}${truncateToWidth(text, innerWidth, "…", true)}${border("│")}`;
  const lines: string[] = [];
  lines.push(border(`╭${"─".repeat(innerWidth)}╮`));
  lines.push(wrapRow(theme.fg("accent", theme.bold(title))));
  lines.push(border(`├${"─".repeat(innerWidth)}┤`));
  for (const line of body) lines.push(wrapRow(line));
  lines.push(border(`├${"─".repeat(innerWidth)}┤`));
  lines.push(wrapRow(theme.fg("dim", hint)));
  lines.push(border(`╰${"─".repeat(innerWidth)}╯`));
  return lines;
}
