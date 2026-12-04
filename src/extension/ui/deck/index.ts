import type { RuntimeState } from "../../core/types.ts";
import { showWishcraftConfig } from "../../settings/settings-browser.ts";
import { createDeckComponent } from "./component.ts";
import type { DeckRoute } from "./types.ts";

export type { DeckRoute } from "./types.ts";
export { DECK_ROUTES } from "./types.ts";
export { parseDeckRouteArg, deckRouteByJump } from "./routes.ts";
export { renderDeckFrame, filterDeckRoutes, deckFooter } from "./render.ts";
export { buildDeckSessionSnapshot } from "./session-snapshot.ts";

/** Open the unified Wishcraft Deck at the requested route. */
export async function openWishcraftDeck(
  rt: RuntimeState,
  ctx: any,
  route: DeckRoute = "home",
): Promise<void> {
  if (!rt.enabled || !ctx.hasUI) {
    ctx.ui.notify("Signal UI is disabled", "info");
    return;
  }
  rt.currentCtx = ctx;

  const next = await ctx.ui.custom(
    (_tui: any, theme: any, _keybindings: any, done: (next?: "settings") => void) =>
      createDeckComponent(rt, ctx, route, theme, done),
    {
      overlay: true,
      overlayOptions: () => ({
        verticalAlign: "center",
        horizontalAlign: "center",
      }),
    },
  );
  if (next === "settings") await showWishcraftConfig(rt, ctx);
}
