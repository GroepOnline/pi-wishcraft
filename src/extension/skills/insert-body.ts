import { recordSkillUsage } from "../../skills/catalog.ts";

/**
 * Insert a skill body into the editor. UI + ledger, so it stays on the extension
 * side; the catalog it records against lives in `src/skills/`.
 */
export function insertSkillBody(
  ctx: any,
  skillName: string,
  body: string,
  appendedText = "",
): void {
  const chunk = appendedText.trim()
    ? `${body.trim()}\n\n${appendedText.trim()}`
    : body.trim();
  const current = ctx.ui.getEditorText?.() ?? "";
  const separator = current && !current.endsWith("\n") ? "\n\n" : "";
  ctx.ui.setEditorText(`${current}${separator}${chunk}\n`);
  recordSkillUsage(skillName);
}
