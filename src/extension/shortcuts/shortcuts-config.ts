/**
 * Compatibility shim.
 *
 * The shortcut/bas-mode settings parser lives in the hub now
 * (`../core/shortcuts-config.ts`): it already imported `core/constants` and
 * `core/types`, and the hub itself needs it — which made `core -> shortcuts` a
 * hub-to-leaf edge. Leaf code may keep importing this path; hub code must import
 * the real module so the direction stays leaf -> hub.
 */
export {
  parseBashModeSettings,
  resolveShortcutConfig,
} from "../core/shortcuts-config.ts";
