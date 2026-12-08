import type { SettingDefinition } from "../config/settings-registry.ts";
import type { ContributedSetting } from "./types.ts";

function escapeCell(value: string): string {
  return value.replaceAll("|", "\\|").replaceAll("\n", " ").trim();
}

function formatCoreDefault(def: SettingDefinition): string {
  if (def.defaultValue === undefined) return "—";
  return `\`${String(def.defaultValue)}\``;
}

function formatCoreConstraints(def: SettingDefinition): string {
  if (def.kind === "select") return def.choices.map((c) => `\`${c}\``).join(", ");
  if (def.kind === "number") {
    if (def.min !== undefined && def.max !== undefined) return `${def.min}..${def.max}`;
    if (def.min !== undefined) return `>= ${def.min}`;
    if (def.max !== undefined) return `<= ${def.max}`;
    return "number";
  }
  if (def.format) return `\`${def.format}\``;
  return def.kind;
}

function formatContributedConstraints(def: ContributedSetting): string {
  if (def.kind === "select" && def.choices) return def.choices.map((c) => `\`${c}\``).join(", ");
  if (def.kind === "number") {
    if (def.min !== undefined && def.max !== undefined) return `${def.min}..${def.max}`;
    if (def.min !== undefined) return `>= ${def.min}`;
    if (def.max !== undefined) return `<= ${def.max}`;
    return "number";
  }
  return def.kind;
}

/**
 * Generates deterministic Markdown documentation directly from the canonical
 * core `SETTING_DEFINITIONS` registry plus any plugin-contributed settings.
 */
export function generateSettingsContractMarkdown(
  coreSettings: readonly SettingDefinition[],
  contributed: readonly ContributedSetting[] = [],
): string {
  const lines: string[] = [
    "# Wishcraft Settings Contract",
    "",
    "| Path | Group | Kind | Default | Constraints |",
    "| --- | --- | --- | --- | --- |",
  ];

  const sortedCore = [...coreSettings].sort((a, b) => a.path.localeCompare(b.path));
  for (const def of sortedCore) {
    lines.push(
      `| \`${escapeCell(def.path)}\` | ${escapeCell(def.group)} | ${def.kind} | ${formatCoreDefault(def)} | ${escapeCell(formatCoreConstraints(def))} |`,
    );
  }

  if (contributed.length > 0) {
    lines.push(
      "",
      "## Contributed Settings",
      "",
      "| Key | Group | Kind | Default | Constraints |",
      "| --- | --- | --- | --- | --- |",
    );
    const sortedContrib = [...contributed].sort((a, b) => a.key.localeCompare(b.key));
    for (const def of sortedContrib) {
      lines.push(
        `| \`${escapeCell(def.key)}\` | ${escapeCell(def.group ?? "contrib")} | ${def.kind} | \`${escapeCell(String(def.defaultValue))}\` | ${escapeCell(formatContributedConstraints(def))} |`,
      );
    }
  }

  return `${lines.join("\n")}\n`;
}
