/**
 * Compatibility shim.
 *
 * The contribution registry lives in `src/contrib/` now: it is a pure registry
 * that `src/render/v2-entry.ts` and `src/motion/catalog.ts` need, and a `src`
 * domain may not import an extension leaf. Re-exporting keeps one module
 * instance, so plugins that register contributions see no difference.
 */
export {
  clearContributions,
  contributeSettings,
  getContributedDeckRoutes,
  getContributedMotion,
  getContributedMotions,
  getContributedRecipesOrActions,
  getContributedSetting,
  getContributedSettings,
  getContributedSignalSources,
  invokeContributedAction,
  registerDeckRoute,
  registerMotion,
  registerRecipeOrAction,
  registerSignalSource,
  renderContributedSignal,
} from "../../contrib/registry.ts";
export { generateSettingsContractMarkdown } from "../../contrib/docgen.ts";
