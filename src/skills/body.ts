import { readFileSync } from "node:fs";

import { stripFrontmatter } from "../core/frontmatter.ts";

/**
 * Skill body reading, in the `src/skills/` domain so `src/studio` can use it
 * without importing an extension leaf. `extension/skills/skill-registry.ts`
 * re-exports both, so existing callers are unaffected.
 */
export function readSkillBody(path: string): string {
  try {
    return stripFrontmatter(readFileSync(path, "utf8")).trim();
  } catch {
    return "";
  }
}

export function readSkillBodyStrict(path: string): string {
  return stripFrontmatter(readFileSync(path, "utf8")).trim();
}
