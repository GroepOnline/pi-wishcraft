import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { RuntimeState } from "../core/types.ts";
import { openWishcraftDeck } from "../ui/deck/index.ts";
import { parseDeckRouteArg } from "../ui/deck/routes.ts";
import { tr } from "../../i18n/index.ts";
import { runConfigDoctor } from "./config-doctor.ts";
import { runSetupWizard } from "./setup-wizard.ts";
import { showWishcraftConfig } from "./settings-browser.ts";
import { getWishcraftArgumentCompletions, parseConfigCliArgs, runConfigCli } from "./config-cli.ts";

export { showWishcraftConfig, safeStatusPreview } from "./settings-browser.ts";
export * from "./wishcraft-config-items.ts";
export * from "./config-paths.ts";

/**
 * Register /wishcraft.
 *
 * Grammar, in priority order:
 *   get|set|unset|help …  → config CLI (works even with Signal disabled —
 *                           configuration must never depend on the UI)
 *   settings|config       → the searchable settings browser
 *   setup | doctor        → wizard / diagnosis overlays
 *   <route>               → the Deck at that route
 *   (empty)               → the Deck at home
 */
export function registerWishcraftConfigCommand(pi: ExtensionAPI, rt: RuntimeState): void {
  pi.registerCommand("wishcraft", {
    description: tr(
      "cmd.wishcraft.desc",
      "Wishcraft Deck · get/set/unset a setting · settings/setup/doctor",
    ),
    getArgumentCompletions(argumentPrefix: string) {
      return getWishcraftArgumentCompletions(argumentPrefix);
    },
    handler: async (args: string, ctx: any) => {
      rt.currentCtx = ctx;
      const trimmed = args?.trim() ?? "";

      // The config CLI is deliberately checked before the UI gate: `get`
      // answers a question and `set` edits settings.json — neither needs a
      // single pixel of the status line.
      const cliArgs = parseConfigCliArgs(trimmed);
      if (cliArgs) {
        runConfigCli(rt, ctx, ctx.cwd ?? process.cwd(), cliArgs);
        return;
      }

      if (!ctx.hasUI) {
        ctx.ui.notify(tr("cmd.signalDisabled", "Signal UI is disabled"), "info");
        return;
      }
      if (trimmed === "config" || trimmed === "settings") {
        await showWishcraftConfig(rt, ctx);
        return;
      }
      if (trimmed === "setup") {
        await runSetupWizard(rt, ctx);
        return;
      }
      if (trimmed === "doctor" || trimmed === "diagnose") {
        await runConfigDoctor(rt, ctx);
        return;
      }
      if (!rt.enabled) {
        ctx.ui.notify(tr("cmd.signalDisabled", "Signal UI is disabled"), "info");
        return;
      }
      await openWishcraftDeck(rt, ctx, parseDeckRouteArg(trimmed));
    },
  });
}
