import type { SettingDefinition } from "../config/settings-registry.ts";
import type { ContributedSetting } from "./types.ts";

function compareCodePoints(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function escapeCell(value: string): string {
  return value.replaceAll("\r\n", "\\n").replaceAll("\n", "\\n").replaceAll("|", "\\|");
}

function formatCodeSpan(raw: string): string {
  const safe = escapeCell(raw);
  let maxRun = 0;
  let run = 0;
  for (let i = 0; i < safe.length; i += 1) {
    if (safe[i] === "`") {
      run += 1;
      if (run > maxRun) maxRun = run;
    } else {
      run = 0;
    }
  }
  const fence = "`".repeat(maxRun + 1);
  const needsPad =
    safe.length > 0 &&
    (safe.startsWith("`") || safe.endsWith("`") || safe.startsWith(" ") || safe.endsWith(" "));
  return needsPad ? `${fence} ${safe} ${fence}` : `${fence}${safe}${fence}`;
}

function formatCoreDefault(def: SettingDefinition): string {
  if (def.defaultValue === undefined) return "—";
  return formatCodeSpan(String(def.defaultValue));
}

function formatCoreConstraints(def: SettingDefinition): string {
  if (def.kind === "select") return def.choices.map((c) => formatCodeSpan(c)).join(", ");
  if (def.kind === "number") {
    if (def.min !== undefined && def.max !== undefined) return `${def.min}..${def.max}`;
    if (def.min !== undefined) return `>= ${def.min}`;
    if (def.max !== undefined) return `<= ${def.max}`;
    return "number";
  }
  if (def.format) return formatCodeSpan(def.format);
  return def.kind;
}

function formatContributedConstraints(def: ContributedSetting): string {
  if (def.kind === "select") return def.choices.map((c) => formatCodeSpan(c)).join(", ");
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

  const sortedCore = [...coreSettings].sort((a, b) => compareCodePoints(a.path, b.path));
  for (const def of sortedCore) {
    lines.push(
      `| ${formatCodeSpan(def.path)} | ${escapeCell(def.group)} | ${def.kind} | ${formatCoreDefault(def)} | ${formatCoreConstraints(def)} |`,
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
    const sortedContrib = [...contributed].sort((a, b) => compareCodePoints(a.key, b.key));
    for (const def of sortedContrib) {
      lines.push(
        `| ${formatCodeSpan(def.key)} | ${escapeCell(def.group ?? "contrib")} | ${def.kind} | ${formatCodeSpan(String(def.defaultValue))} | ${formatContributedConstraints(def)} |`,
      );
    }
  }

  return `${lines.join("\n")}\n`;
}
