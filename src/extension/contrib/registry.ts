/**
 * Compatibility shim.
 *
 * The contribution registry lives in `src/contrib/` now: it is a pure registry
 * that `src/render/v2-entry.ts` needs, and a `src` domain may not import an
 * extension leaf. Re-exporting keeps one module instance, so plugins that
 * register routes or signal sources see no difference.
 */
export {
  clearContributions,
  getContributedDeckRoutes,
  getContributedSignalSources,
  registerDeckRoute,
  registerSignalSource,
} from "../../contrib/registry.ts";
