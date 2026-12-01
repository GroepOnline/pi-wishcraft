/**
 * Compatibility shim.
 *
 * The skill data layer lives in `src/skills/catalog.ts` now: `src/studio` reads
 * the same catalog and usage ledger, and a `src` domain may not import an
 * extension leaf. Everything below is re-exported from that one module, so the
 * cache, ledger and catalog identities are unchanged.
 */
export {
  applySkillFilter,
  flushSkillUsage,
  getAvailableCommands,
  getAvailableSkills,
  getSkillUsage,
  invalidateSkillCache,
  listSkills,
  loadSkillCatalog,
  loadSkillStudioCatalog,
  readSkillBody,
  readSkillBodyStrict,
  recordSkillUsage,
  setSkillCacheInvalidationHandler,
  type SkillCategory,
  type SkillEntry,
  type SkillUsage,
} from "../../skills/catalog.ts";
export { insertSkillBody } from "./insert-body.ts";
