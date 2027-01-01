import type { DeckRoute, DeckRouteDef } from "./types.ts";
import { tr } from "../../../i18n/index.ts";
import { getContributedDeckRoutes } from "../../contrib/registry.ts";

export const BUILTIN_DECK_ROUTE_DEFS: readonly DeckRouteDef[] = [
  { id: "home", label: "Home", jumpKey: "h", description: "Session overview and next intent" },
  {
    id: "hearth",
    label: "Hearth",
    jumpKey: "f",
    description: "A lantern that burns with the session's real throughput",
  },
  { id: "signal", label: "Signal", jumpKey: "s", description: "Lane layout and live activity" },
  { id: "skills", label: "Skills", jumpKey: "k", description: "Catalog and health diagnostics" },
  { id: "ideas", label: "Ideas", jumpKey: "i", description: "Captured intents and queue" },
  { id: "guardrails", label: "Guardrails", jumpKey: "r", description: "Policy rules and enforcement" },
  { id: "shell", label: "Shell", jumpKey: "l", description: "Terminal and bash mode" },
  { id: "ports", label: "Ports", jumpKey: "p", description: "Listening sockets, owners and exposure" },
  { id: "usage", label: "Usage", jumpKey: "u", description: "Context and token metrics" },
  { id: "appearance", label: "Appearance", jumpKey: "a", description: "Presets, palette, and chrome" },
  { id: "motion", label: "Motion", jumpKey: "m", description: "Animation gallery and sensitivity" },
  {
    id: "cinema",
    label: "Cinema",
    jumpKey: "v",
    description: "Replay the session so far as a film you can scrub",
  },
  { id: "shortcuts", label: "Shortcuts", jumpKey: "c", description: "Keyboard navigation reference" },
  { id: "diagnostics", label: "Diagnostics", jumpKey: "d", description: "Environment and capability checks" },
];

export const DECK_ROUTE_DEFS: readonly DeckRouteDef[] = BUILTIN_DECK_ROUTE_DEFS;

export function getAllDeckRouteDefs(): readonly DeckRouteDef[] {
  const routes = [...BUILTIN_DECK_ROUTE_DEFS];
  const ids = new Set<string>([...routes.map((r) => r.id), "deck", "settings", "config"]);
  const keys = new Set(routes.map((r) => r.jumpKey));
  for (const route of getContributedDeckRoutes()) {
    if (ids.has(route.id)) continue;
    ids.add(route.id);
    const jumpKey = route.jumpKey && !keys.has(route.jumpKey) ? route.jumpKey : "";
    if (jumpKey) keys.add(jumpKey);
    routes.push({
      id: route.id as DeckRoute,
      label: route.label,
      jumpKey,
      description: route.description ?? "",
    });
  }
  return routes;
}

/** Localised label for one route def (English literal as the fallback). */
export function routeLabel(def: DeckRouteDef): string {
  return tr(`deck.${def.id}.label`, def.label);
}

/** Localised one-line description for one route def. */
export function routeDescription(def: DeckRouteDef): string {
  return tr(`deck.${def.id}.desc`, def.description);
}

/**
 * Route defs with localised `label`/`description`, for every render path.
 * Order and ids match the same dynamic catalog used by navigation.
 */
export function localizedRouteDefs(): readonly DeckRouteDef[] {
  return getAllDeckRouteDefs().map((def) => ({
    ...def,
    label: routeLabel(def),
    description: routeDescription(def),
  }));
}

export function isDeckRoute(value: string): value is DeckRoute {
  return getAllDeckRouteDefs().some((r) => r.id === value);
}

export function parseDeckRouteArg(args: string | undefined): DeckRoute {
  const token = args?.trim().toLowerCase().split(/\s+/)[0] ?? "";
  if (!token || token === "home" || token === "deck") return "home";
  if (token === "settings" || token === "config") return "appearance";
  if (isDeckRoute(token)) return token;
  return "home";
}

export function deckRouteByJump(key: string): DeckRoute | null {
  if (!key) return null;
  const match = getAllDeckRouteDefs().find((route) => route.jumpKey === key);
  return match?.id ?? null;
}

export function deckRouteIndex(route: DeckRoute): number {
  return getAllDeckRouteDefs().findIndex((entry) => entry.id === route);
}

/** Contributions are metadata-only; no arbitrary plugin renderer is invoked. */
export function contributedDeckBody(route: DeckRoute): string[] {
  if (BUILTIN_DECK_ROUTE_DEFS.some((def) => def.id === route)) return [];
  const def = getAllDeckRouteDefs().find((entry) => entry.id === route);
  if (!def) return [tr("deck.contrib.unavailable", "Contribution unavailable")];
  return [
    tr("deck.contrib.metadataOnly", "Plugin contribution · metadata only"),
    ...(def.description ? [routeDescription(def)] : []),
  ];
}
