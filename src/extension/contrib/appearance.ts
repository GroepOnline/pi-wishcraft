/**
 * Compatibility shim.
 *
 * The contribution registry lives in `src/contrib/` now: it is a pure registry
 * that `src/config/structural-presets.ts` needs, and a `src` domain may not
 * import an extension leaf. Re-exporting keeps one module instance, so the
 * register/resolve contract is unchanged for extension plugins.
 */
export {
  clearAppearanceContributions,
  registerAppearanceContribution,
  resolveAppearance,
  type AppearancePresetPatch,
} from "../../contrib/appearance.ts";
