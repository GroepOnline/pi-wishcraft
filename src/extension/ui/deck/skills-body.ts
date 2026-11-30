/**
 * Skills route body: the workbench list, its cursor, the inline create field,
 * and the new-skill wizard. Split out of route-bodies.ts to keep both files
 * under the module-size gate.
 */

import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import { renderSkillWizard } from "../../skills/workbench.ts";
import type { DeckNavState, DeckSessionSnapshot, DeckSkillRow } from "./types.ts";

/** Tone a string when a theme is present; route bodies also render headless. */
function paintWith(theme: Theme | undefined, color: ThemeColor, text: string): string {
  return theme ? theme.fg(color, text) : text;
}

/** Status glyph for a skill row, toned by verdict. */
function skillGlyph(status: string, theme?: Theme): string {
  if (status === "ok") return paintWith(theme, "success", "✓");
  if (status === "fail") return paintWith(theme, "error", "✗");
  return paintWith(theme, "warning", "!");
}

export function skillsWorkbenchLines(
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
  width: number,
  theme?: Theme,
): string[] {
  if (state.skillWizard) {
    const paint = theme ?? { fg: (_color: string, text: string) => text };
    return renderSkillWizard(paint as Theme, width, state.skillWizard);
  }
  const query = state.route === "skills" ? state.searchQuery : "";
  const rows = filterSkillRows(snapshot.skills, query);
  const cursor = Math.min(state.selectedSkill, Math.max(0, rows.length - 1));
  const selected = rows[cursor];
  if (state.skillCreate) {
    return [
      "NEW SKILL",
      `Name: ${state.skillCreateName}_`,
      "Writes ~/.pi/agent/skills/<name>/SKILL.md from the standard template.",
      "type a name · enter create · esc cancel",
    ];
  }
  const lines = [
    `WORKBENCH · ${snapshot.skillsTotal} skills · ${snapshot.skillsWarnings} ${
      snapshot.skillsWarnings === 1 ? "warning" : "warnings"
    }`,
    "↑↓ select · enter insert · n new skill",
  ];
  if (rows.length === 0) {
    lines.push(query ? "No skills match this search" : "No skills loaded");
    return lines;
  }
  const start = Math.max(0, cursor - 4);
  const end = Math.min(rows.length, start + 8);
  for (let i = start; i < end; i++) {
    lines.push(skillRowLine(rows[i]!, i === cursor, theme));
  }
  if (selected) {
    lines.push("");
    lines.push(
      theme
        ? `${theme.fg("muted", selected.category.padEnd(8))} ${theme.fg(
            selected.status === "ok" ? "success" : "warning",
            `[${selected.status}]`,
          )}`
        : `${selected.category} [${selected.status}]`,
    );
    lines.push(selected.description || "No description");
  }
  return lines;
}

/**
 * One skill row: cursor marker, toned status glyph, name, category, and a run
 * count. A six-cell hash bar ("####··") read as progress toward a goal that
 * does not exist, so usage is a plain number or nothing.
 */
function skillRowLine(
  skill: DeckSkillRow,
  active: boolean,
  theme?: Theme,
): string {
  const marker = paintWith(theme, active ? "accent" : "muted", active ? "→" : " ");
  const name = active ? paintWith(theme, "text", skill.name) : skill.name;
  const used = skill.usage > 0 ? paintWith(theme, "muted", ` ${skill.usage}×`) : "";
  return `${marker}${skillGlyph(skill.status, theme)} ${name} ${paintWith(theme, "muted", "·")} ${skill.category}${used}`;
}

export function filterSkillRows(skills: readonly DeckSkillRow[], query: string): DeckSkillRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...skills];
  return skills.filter((skill) =>
    `${skill.name} ${skill.category} ${skill.description}`.toLowerCase().includes(q),
  );
}
