/**
 * Skill domain types.
 *
 * These live in `src/skills/` because `src/studio` needs them and a `src` domain
 * may not import an extension leaf. `extension/skills/skill-registry.ts`
 * re-exports them, so existing importers are unaffected.
 */

/** Category: where the skill came from. */
export type SkillCategory = "global" | "project" | "prompts" | "extra";

export interface SkillUsage {
  count: number;
  lastUsed: number;
}

export interface SkillEntry {
  name: string;
  description: string;
  filePath: string;
  baseDir: string;
  /** True only for core skills that own a skill directory. */
  isDirectorySkill?: boolean;
  category: SkillCategory;
  disableModelInvocation: boolean;
  sizeBytes: number;
  lineCount: number;
  mtimeMs: number;
  /** All frontmatter keys (raw, including unknown). */
  frontmatterKeys: string[];
  /** Frontmatter trigger value (e.g. /test, /showcase). */
  trigger: string | null;
  /** Machine-side ChefGroep routing metadata when the global registry is installed. */
  routingCategory?: string;
  routingFamily?: string;
  metaSkill?: string | null;
  role?: string | null;
  routerParent?: string | null;
  mounts?: string[];
  registryDrift?: boolean;
  /** Diagnostic message (core diagnostics, or empty description). */
  warning?: string;
}
