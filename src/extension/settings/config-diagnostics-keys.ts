/**
 * Which configuration keys are known, per managed root.
 *
 * Split out of `config-diagnostics.ts` when that module crossed the 450-line
 * convention: the key knowledge is data plus one lookup, and the detector above
 * it only asks "is this key known?".
 *
 * Two sources, deliberately together: each root's own key list (keys a reader
 * consumes without a registry entry) and the settings registry itself, which is
 * the known-set for every managed root it touches — `powerlineShortcuts.copyEditor`
 * has a live reader in the shortcuts router, so a registry entry is what keeps it
 * from being reported as a typo.
 */
import { isRecord } from "../../config/primitives.ts";
import { SETTINGS_REGISTRY } from "../../config/settings-registry.ts";

const KNOWN_POWERLINE_KEYS = new Set([
  "preset",
  "layout",
  "separator",
  "placement",
  "welcome",
  "stashSharpSShortcut",
  "costAlert",
  "customItems",
  "customItemsAuto",
  "disabledSegments",
  "segmentOptions",
  "segmentLabels",
  "segments",
  "presets",
  "queue",
  "appearance",
  "accessibility",
  "motionLevel",
  // read by the i18n layer rather than the powerline parser
  "locale",
]);

/**
 * Keys directly under `wishcraft` with no registry entry but a live reader.
 * `hooks` and `policy` are structured (definitions/rules) so the registry has
 * no scalar entry for them — without them here the doctor flagged working
 * configuration as "no reader consumes this key".
 */
const KNOWN_WISHCRAFT_EXTRA = new Set([
  "locale",
  "welcome",
  "bashMode",
  "queue",
  "budget",
  "hooks",
  "policy",
]);
const MANAGED_ROOTS = ["powerline", "wishcraft", "powerlineShortcuts", "bashMode"] as const;

function flattenManagedLeaves(
  settings: Record<string, unknown>,
  prefix = "",
  out = new Map<string, string>(),
  depth = 0,
): Map<string, string> {
  if (depth > 5) return out;
  for (const [key, value] of Object.entries(settings)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (!prefix && !(MANAGED_ROOTS as readonly string[]).includes(key)) continue;
    if (isRecord(value) && Object.keys(value).length > 0) {
      flattenManagedLeaves(value, path, out, depth + 1);
    } else {
      try {
        out.set(path, JSON.stringify(value) ?? String(value));
      } catch {
        out.set(path, String(value));
      }
    }
  }
  return out;
}

function knownKeysFor(root: string): string[] {
  const known = new Set<string>();
  if (root === "powerline") {
    for (const key of KNOWN_POWERLINE_KEYS) known.add(key);
  } else if (root === "wishcraft") {
    for (const key of KNOWN_WISHCRAFT_EXTRA) known.add(key);
  }
  // The registry is the known-set for every managed root it touches —
  // `powerlineShortcuts.copyEditor` and friends have live readers in the
  // shortcuts router, so a registry entry is what keeps them from being
  // reported as typos.
  for (const definition of SETTINGS_REGISTRY) {
    const parts = definition.path.split(".");
    if (parts[0] !== root || parts.length < 2) continue;
    known.add(parts[1]!);
  }
  return [...known];
}

export {
  KNOWN_POWERLINE_KEYS,
  KNOWN_WISHCRAFT_EXTRA,
  MANAGED_ROOTS,
  flattenManagedLeaves,
  knownKeysFor,
};
