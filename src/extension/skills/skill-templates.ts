/**
 * `/skills new` templates. No marketplace, no GitHub/npm install.
 * Writes `~/.pi/agent/skills/<name>/SKILL.md` then opens $EDITOR.
 */

import type { SelectItem } from "@earendil-works/pi-tui";

import { showSelectOverlay } from "../ui/overlay-chrome.ts";
import { invalidateSkillCache } from "./skill-registry.ts";

export {
  SKILL_TEMPLATE_IDS,
  SkillNameError,
  TEMPLATE_META,
  isSkillTemplateId,
  parseSkillsNewArgs,
  renderSkillTemplate,
  sanitizeSkillName,
  writeSkillFromTemplate,
  type SkillTemplateId,
} from "../../skills/templates.ts";
import {
  SKILL_TEMPLATE_IDS,
  TEMPLATE_META,
  isSkillTemplateId,
  parseSkillsNewArgs,
  writeSkillFromTemplate,
  type SkillTemplateId,
} from "../../skills/templates.ts";


export function buildSkillTemplateItems(): SelectItem[] {
  return SKILL_TEMPLATE_IDS.map((id) => ({
    value: id,
    label: TEMPLATE_META[id].label,
    description: TEMPLATE_META[id].description,
  }));
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`;
}

export function editorCommandFor(path: string): string {
  const ed = process.env.EDITOR?.trim() || "nvim";
  return `!${ed} ${shellQuote(path)}`;
}

function appendEditorText(ctx: any, text: string): void {
  const current = ctx.ui.getEditorText?.() ?? "";
  const separator = current && !current.endsWith("\n") ? "\n" : "";
  ctx.ui.setEditorText(`${current}${separator}${text}\n`);
}

export async function pickSkillTemplate(
  ctx: any,
): Promise<SkillTemplateId | null> {
  const selected = await showSelectOverlay(
    ctx,
    "New skill template",
    "↑↓ navigate • enter choose • esc cancel",
    buildSkillTemplateItems(),
    SKILL_TEMPLATE_IDS.length,
  );
  return selected && isSkillTemplateId(selected.value)
    ? selected.value
    : null;
}

export async function runSkillsNew(ctx: any, args: string): Promise<void> {
  let parsed: { name?: string; template: SkillTemplateId };
  try {
    parsed = parseSkillsNewArgs(args);
  } catch (error) {
    ctx.ui.notify(
      error instanceof Error ? error.message : String(error),
      "error",
    );
    return;
  }

  let template = parsed.template;
  let name = parsed.name;
  if (!name) {
    const picked = await pickSkillTemplate(ctx);
    if (!picked) return;
    template = picked;
    appendEditorText(ctx, `/skills new <name> ${template}`);
    ctx.ui.notify(
      `Replace <name> and run to create a ${template} skill.`,
      "info",
    );
    return;
  }

  try {
    const { filePath } = writeSkillFromTemplate(name, template);
    // The pure writer cannot reach the extension cache; invalidate here.
    invalidateSkillCache();
    appendEditorText(ctx, editorCommandFor(filePath));
    ctx.ui.notify(`Created ${name} (${template}). Enter runs the editor.`, "info");
  } catch (error) {
    ctx.ui.notify(
      error instanceof Error ? error.message : String(error),
      "error",
    );
  }
}
