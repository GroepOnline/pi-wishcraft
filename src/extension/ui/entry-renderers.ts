import type {
  CustomEntry,
  EntryRenderOptions,
  ExtensionAPI,
  Theme,
} from "@earendil-works/pi-coding-agent";
import { truncateToWidth, type Component } from "@earendil-works/pi-tui";
import type {
  WishcraftBashEntryData,
  WishcraftIdeaEntryData,
  WishcraftRepairEntryData,
} from "../../config/types-runtime.ts";

export const WISHCRAFT_IDEA_ENTRY_TYPE = "wishcraft:idea";
export const WISHCRAFT_REPAIR_ENTRY_TYPE = "wishcraft:repair";
export const WISHCRAFT_BASH_ENTRY_TYPE = "wishcraft:bash";

export const WISHCRAFT_ENTRY_TYPES = [
  WISHCRAFT_IDEA_ENTRY_TYPE,
  WISHCRAFT_REPAIR_ENTRY_TYPE,
  WISHCRAFT_BASH_ENTRY_TYPE,
] as const;

type ThemeToken = Parameters<Theme["fg"]>[0];

// Strip ANSI escape sequences (OSC, DCS/SOS/PM/APC, CSI, 2-byte ESC, 8-bit CSI)
// and remaining C0/C1 control characters so raw entry data cannot replay terminal
// controls or break TUI line framing.
const TERMINAL_ESCAPE_RE =
  /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[PX^_][\s\S]*?(?:\x1b\\|\x07)|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[@-Z\\-_]|\x9b[0-?]*[ -/]*[@-~]/g;
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f-\x9f]/g;

function stripTerminalControls(value: string): string {
  return value.replace(TERMINAL_ESCAPE_RE, "").replace(CONTROL_CHARS_RE, "");
}

function sanitizeSingleLine(value: string): string {
  return value
    .replace(TERMINAL_ESCAPE_RE, "")
    .replace(/\s+/g, " ")
    .replace(CONTROL_CHARS_RE, "")
    .trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asSingleLine(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = sanitizeSingleLine(value);
  return normalized.length > 0 ? normalized : undefined;
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const items: string[] = [];
  for (const item of value) {
    const normalized = asSingleLine(item);
    if (normalized) items.push(normalized);
  }
  return items;
}

function formatLocalTimestamp(raw: string | undefined): string | undefined {
  const trimmed = asSingleLine(raw);
  if (!trimmed) return undefined;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  return parsed.toLocaleString();
}

function fg(theme: Theme, color: ThemeToken, text: string): string {
  return typeof theme?.fg === "function" ? theme.fg(color, text) : text;
}

function bold(theme: Theme, text: string): string {
  return typeof theme?.bold === "function" ? theme.bold(text) : text;
}

function createLinesComponent(buildLines: (width: number) => string[]): Component {
  return {
    render(width: number): string[] {
      const safeWidth = Math.max(1, Math.floor(Number.isFinite(width) ? width : 80));
      return buildLines(safeWidth).map((line) => truncateToWidth(line, safeWidth, "…"));
    },
    invalidate(): void {
      // Stateless renderer; lines are computed directly from the immutable entry.
    },
  };
}

function ideaStatusColor(status: string): ThemeToken {
  if (status === "done") return "success";
  if (status === "in-progress") return "warning";
  return "accent";
}

export function renderIdeaEntry(
  entry: CustomEntry<WishcraftIdeaEntryData>,
  options: EntryRenderOptions,
  theme: Theme,
): Component {
  const data = isRecord(entry.data) ? entry.data : {};
  const id = asSingleLine(data.id);
  const text = asSingleLine(data.text) ?? "(empty idea)";
  const status = asSingleLine(data.reviewStatus) ?? "idea";
  const tags = asStringList(data.tags);
  const target = asSingleLine(data.target);
  const localTimestamp = formatLocalTimestamp(entry.timestamp);

  return createLinesComponent(() => {
    const badge = fg(theme, "accent", bold(theme, "[idea]"));
    const statusChip = fg(theme, ideaStatusColor(status), `[${status}]`);
    const idPrefix = id ? `${fg(theme, "dim", `#${id}`)} ` : "";
    const header = `${badge} ${statusChip} ${idPrefix}${fg(theme, "text", text)}`;

    if (!options.expanded) {
      return [header];
    }

    const lines = [header];
    const meta: string[] = [];
    if (tags.length > 0) meta.push(`tags: ${tags.map((tag) => `#${tag}`).join(", ")}`);
    if (target) meta.push(`target: ${target}`);
    if (localTimestamp) meta.push(`at: ${localTimestamp}`);
    if (meta.length > 0) {
      lines.push(fg(theme, "muted", `  ${meta.join(" · ")}`));
    }
    return lines;
  });
}

export function renderRepairEntry(
  entry: CustomEntry<WishcraftRepairEntryData>,
  options: EntryRenderOptions,
  theme: Theme,
): Component {
  const data = isRecord(entry.data) ? entry.data : {};
  const tool = asSingleLine(data.tool) ?? "tool";
  const repairs = asStringList(data.repairs);
  const summary =
    asSingleLine(data.summary) ??
    (repairs.length > 0
      ? `${repairs.length} input repair${repairs.length === 1 ? "" : "s"} applied`
      : "input repaired");
  const detail = asSingleLine(data.detail);

  return createLinesComponent(() => {
    const badge = fg(theme, "warning", bold(theme, "[repair]"));
    const toolName = fg(theme, "accent", tool);
    const header = `${badge} ${toolName} ${fg(theme, "muted", "—")} ${fg(theme, "text", summary)}`;

    if (!options.expanded) {
      return [header];
    }

    const lines = [header];
    for (const repair of repairs.slice(0, 6)) {
      lines.push(fg(theme, "muted", `  - ${repair}`));
    }
    if (repairs.length > 6) {
      lines.push(fg(theme, "dim", `  … and ${repairs.length - 6} more`));
    }
    if (detail) {
      lines.push(fg(theme, "dim", `  ${detail}`));
    }
    return lines;
  });
}

export function renderBashEntry(
  entry: CustomEntry<WishcraftBashEntryData>,
  options: EntryRenderOptions,
  theme: Theme,
): Component {
  const data = isRecord(entry.data) ? entry.data : {};
  const command = asSingleLine(data.command) ?? "(command)";
  const exitCode = typeof data.exitCode === "number" && Number.isFinite(data.exitCode) ? data.exitCode : undefined;
  const durationMs =
    typeof data.durationMs === "number" && Number.isFinite(data.durationMs) && data.durationMs >= 0
      ? Math.round(data.durationMs)
      : undefined;
  const cwd = asSingleLine(data.cwd);
  const outputPreview = asString(data.outputPreview);

  return createLinesComponent(() => {
    const badge = fg(theme, "bashMode", bold(theme, "[bash]"));
    const exitChip =
      exitCode === undefined
        ? ""
        : ` ${fg(theme, exitCode === 0 ? "success" : "error", exitCode === 0 ? "ok" : `exit ${exitCode}`)}`;
    const durationChip = durationMs === undefined ? "" : ` ${fg(theme, "dim", `${durationMs}ms`)}`;
    const header = `${badge}${exitChip}${durationChip} ${fg(theme, "text", command)}`;

    if (!options.expanded) {
      return [header];
    }

    const lines = [header];
    if (cwd) {
      lines.push(fg(theme, "muted", `  cwd: ${cwd}`));
    }
    if (outputPreview) {
      const cleanedPreview = outputPreview.replace(TERMINAL_ESCAPE_RE, "");
      const previewLines = cleanedPreview
        .split(/\r?\n/)
        .slice(0, 4)
        .map((line) => stripTerminalControls(line.replace(/\t/g, "  ")));
      for (const line of previewLines) {
        lines.push(fg(theme, "dim", `  ${line}`));
      }
    }
    return lines;
  });
}

/**
 * Registers structured Pi 1.0+ custom session entry renderers when the host
 * exposes `pi.registerEntryRenderer`. Safe no-op on older hosts/mocks.
 */
export function registerEntryRenderers(pi: Partial<ExtensionAPI> | null | undefined): boolean {
  if (!pi || typeof pi.registerEntryRenderer !== "function") {
    return false;
  }
  pi.registerEntryRenderer<WishcraftIdeaEntryData>(WISHCRAFT_IDEA_ENTRY_TYPE, renderIdeaEntry);
  pi.registerEntryRenderer<WishcraftRepairEntryData>(WISHCRAFT_REPAIR_ENTRY_TYPE, renderRepairEntry);
  pi.registerEntryRenderer<WishcraftBashEntryData>(WISHCRAFT_BASH_ENTRY_TYPE, renderBashEntry);
  return true;
}
