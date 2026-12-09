import powerlineFooter from "./src/extension/session/activate.ts";
import { readPersistedStashHistory } from "./src/extension/history/stash-history.ts";
import { dismissWelcome } from "./src/extension/welcome/welcome-control.ts";
import { registerIdeasTool } from "./src/extension/tools/ideas-tool.ts";
import { registerEntryRenderers } from "./src/extension/ui/entry-renderers.ts";

export {
  parseBashModeSettings,
  resolveShortcutConfig,
} from "./src/extension/shortcuts/shortcuts-config.ts";
export type { PowerlineShortcuts } from "./src/extension/core/types.ts";

/**
 * Package entry. This barrel is the one module allowed to reach every leaf, so
 * the hub's construction deps are wired here and handed to the activator.
 */
export default function entry(pi: Parameters<typeof powerlineFooter>[0]) {
  return powerlineFooter(pi, {
    readStashedPromptHistory: readPersistedStashHistory,
    dismissWelcome: (rt, ctx) => dismissWelcome(rt as never, ctx),
    registerIdeasTool,
    registerEntryRenderers,
  });
}
