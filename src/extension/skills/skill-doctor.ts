/**
 * Skill health table for `/skills doctor`.
 * Rows only — no essay. Overlay chrome matches `/powerline doctor`.
 */

import { copyToClipboard } from "@earendil-works/pi-coding-agent";
import type { SelectItem } from "@earendil-works/pi-tui";

import { showSelectOverlay } from "../ui/overlay-chrome.ts";

export {
  SKILL_DESCRIPTION_MAX_CHARS,
  collectSkillDoctorInputs,
  diagnoseSkills,
  formatSkillDoctorRow,
  hasClosedFrontmatter,
  hasUnclosedFrontmatter,
  type SkillDoctorIssue,
  type SkillDoctorRow,
  type SkillDoctorStatus,
} from "../../skills/doctor.ts";
import {
  collectSkillDoctorInputs,
  diagnoseSkills,
  formatSkillDoctorRow,
  type SkillDoctorRow,
} from "../../skills/doctor.ts";


export function skillDoctorRowsToSelectItems(
  rows: readonly SkillDoctorRow[],
): SelectItem[] {
  return rows.map((row) => ({
    label: formatSkillDoctorRow(row),
    value: `${row.skill}: ${row.detail}`,
    description: row.detail,
  }));
}

/** Build doctor rows and file contents for a cwd (testable without overlay). */
/** Overlay table. Enter copies the selected line. */
export async function runSkillDoctor(ctx: any): Promise<void> {
  const cwd = ctx.cwd ?? process.cwd();
  const { entries, usage, contents } = collectSkillDoctorInputs(cwd);
  const items = skillDoctorRowsToSelectItems(
    diagnoseSkills(entries, usage, contents),
  );
  const picked = await showSelectOverlay(
    ctx,
    "Skills doctor",
    "↑↓ navigate · enter copy · esc close",
    items,
    Math.min(Math.max(items.length, 1), 20),
  );
  if (!picked) return;
  try {
    await copyToClipboard(picked.value);
    ctx.ui.notify("Skill doctor row copied to clipboard", "info");
  } catch {
    ctx.ui.notify("Could not copy skill doctor row to clipboard", "warning");
  }
}
