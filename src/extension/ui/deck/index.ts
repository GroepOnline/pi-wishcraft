import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { RuntimeState } from "../../core/types.ts";
import { openSkillStudio } from "../../../studio/open.ts";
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
  ctx: ExtensionContext,
  route: DeckRoute = "home",
): Promise<void> {
  if (!rt.enabled || !ctx.hasUI) {
    ctx.ui.notify("Signal UI is disabled", "info");
    return;
  }
  rt.currentCtx = ctx;

  const next = await ctx.ui.custom<"settings" | "studio" | undefined>(
    (_tui, theme, _keybindings, done) =>
      createDeckComponent(rt, ctx, route, theme, done),
    { overlay: true },
  );
  if (next === "settings") await rt.openSettings?.(ctx);
  if (next === "studio") await openSkillStudio(rt, ctx);
}
