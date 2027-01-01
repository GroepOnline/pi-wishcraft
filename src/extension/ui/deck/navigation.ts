/**
 * navigation.ts
 * ---------------------------------------------------------------------------
 * Deck navigation state and the small input reductions that move it: list
 * cursors, search, and the motion composer.
 *
 * These were closed over inside the component, which made the component both
 * the state owner and the keymap. They are pure reductions over a store here,
 * so each one can be reasoned about (and tested) without a component.
 * ---------------------------------------------------------------------------
 */

import { matchesKey } from "@earendil-works/pi-tui";
import { STRUCTURAL_PRESET_NAMES } from "../../../config/types.ts";
import {
  COMPOSER_FIELDS,
  nudgeComposer,
  type ComposerDraft,
  type ComposerField,
} from "../../../motion/composer.ts";
import { applyOverlayQueryKey } from "../overlay-chrome.ts";
import { filterDeckRoutes } from "./render.ts";
import { getAllDeckRouteDefs, deckRouteIndex } from "./routes.ts";
import { locateBeat, type CinemaBuffer } from "../../../session/cinema.ts";
import type { DeckNavState, DeckRoute } from "./types.ts";

/** Routes where `/` filters the list in place instead of jumping routes. */
export const LIST_SEARCH_ROUTES: readonly DeckRoute[] = [
  "motion",
  "skills",
  "appearance",
  "ideas",
];

/** Read/write handle on the component's current nav state. */
export interface NavStore {
  get(): DeckNavState;
  set(next: DeckNavState): void;
}

/** Where the cinema playhead parks: the newest beat, so the route opens live. */
export function cinemaLiveEdge(cinema: CinemaBuffer): {
  selectedCinema: number;
  cinemaAnchorAt: number | null;
  cinemaAnchorBeat: CinemaBuffer["beats"][number] | null;
} {
  const index = Math.max(0, cinema.beats.length - 1);
  return { selectedCinema: index, cinemaAnchorAt: null, cinemaAnchorBeat: null };
}

export function appearanceIndex(base: string): number {
  const idx = (STRUCTURAL_PRESET_NAMES as readonly string[]).indexOf(base);
  return idx >= 0 ? idx : 0;
}

export function createDeckNavState(
  route: DeckRoute,
  selectedAppearance = 0,
): DeckNavState {
  return {
    route,
    selectedNav: deckRouteIndex(route),
    searchOpen: false,
    searchQuery: "",
    pendingJump: null,
    selectedAppearance,
    selectedMotion: 0,
    selectedSkill: 0,
    selectedIdea: 0,
    selectedCinema: 0,
    cinemaAnchorAt: null,
    cinemaAnchorBeat: null,
    composerOpen: false,
    composerField: 0,
    assignEvent: "streaming",
    skillCreate: false,
    skillCreateName: "",
    skillWizard: null,
    navMode: false,
  };
}

export type ListCursorKey =
  | "selectedAppearance"
  | "selectedMotion"
  | "selectedSkill"
  | "selectedIdea"
  | "selectedCinema";

/** ↑↓ over a route's list. Returns true when the key was consumed. */
export function handleList(
  store: NavStore,
  data: string,
  key: ListCursorKey,
  length: number,
): boolean {
  if (length <= 0) return false;
  const state = store.get();
  // Clamp first: the catalog can shrink (filter/refresh) while the stored
  // cursor still points past the end. Without this, ↑ from a stale cursor
  // lands out of range and the highlight appears stuck.
  const cursor = Math.min(Math.max(0, state[key]), length - 1);
  if (matchesKey(data, "up")) {
    store.set({ ...state, [key]: Math.max(0, cursor - 1) });
    return true;
  }
  if (matchesKey(data, "down")) {
    store.set({ ...state, [key]: Math.min(length - 1, cursor + 1) });
    return true;
  }
  return false;
}

/**
 * Cinema keys: ↑↓ walk the recorded reel and `t` returns to the live edge.
 * Scrub state lives in the nav store, never in the session, so browsing the
 * film cannot disturb the recording. The anchor keeps the cursor on the same
 * beat when a late event inserts before it.
 */
export function handleCinema(store: NavStore, data: string, cinema: CinemaBuffer): boolean {
  const beats = cinema.beats;
  const state = store.get();
  if (beats.length === 0) {
    return !state.navMode && (matchesKey(data, "up") || matchesKey(data, "down") || data === "t");
  }
  const cursor = locateBeat(cinema, state.selectedCinema, state.cinemaAnchorAt, state.cinemaAnchorBeat ?? null);
  if (!state.navMode) {
    let next: number | null = null;
    if (matchesKey(data, "up")) next = Math.max(0, cursor - 1);
    if (matchesKey(data, "down")) next = Math.min(beats.length - 1, cursor + 1);
    if (next !== null) {
      store.set({
        ...state,
        selectedCinema: next,
        cinemaAnchorAt: beats[next]?.at ?? null,
        cinemaAnchorBeat: beats[next] ?? null,
      });
      return true;
    }
  }
  if (data !== "t") return false;
  store.set({ ...state, ...cinemaLiveEdge(cinema), navMode: false });
  return true;
}


/** Route-column navigation shared by the component's input loop. */
export function handleDeckNavigation(
  store: NavStore,
  data: string,
  setRoute: (route: DeckRoute) => void,
): void {
  const state = store.get();
  const routes = getAllDeckRouteDefs();
  const cursor = routes.findIndex((entry) => entry.id === state.route);
  if (matchesKey(data, "up")) {
    const next = Math.max(0, cursor - 1);
    setRoute(routes[next]?.id ?? state.route);
    store.set({ ...store.get(), navMode: true });
    return;
  }
  if (matchesKey(data, "down")) {
    const next = cursor < 0 ? 0 : Math.min(routes.length - 1, cursor + 1);
    setRoute(routes[next]?.id ?? state.route);
    store.set({ ...store.get(), navMode: true });
    return;
  }

  if (data === "?") {
    setRoute("shortcuts");
  }
}

/**
 * `/` query editing. List routes filter in place; other routes jump to the
 * first matching route on enter or on a unique match.
 */
export function handleSearch(store: NavStore, data: string, setRoute: (route: DeckRoute) => void): void {
  const state = store.get();
  const next = applyOverlayQueryKey(state.searchQuery, data);
  if (next !== null) {
    store.set({
      ...state,
      searchQuery: next,
      selectedMotion: 0,
      selectedSkill: 0,
      selectedAppearance: 0,
      selectedIdea: 0,
    });
    if (!LIST_SEARCH_ROUTES.includes(state.route)) {
      const matches = filterDeckRoutes(next);
      if (matches.length === 1) {
        store.set({ ...store.get(), searchOpen: false, searchQuery: "", navMode: false });
        setRoute(matches[0]!);
      }
    }
    return;
  }
  if (matchesKey(data, "enter")) {
    if (LIST_SEARCH_ROUTES.includes(state.route)) {
      store.set({ ...state, searchOpen: false });
      return;
    }
    const matches = filterDeckRoutes(state.searchQuery);
    if (matches[0]) {
      store.set({ ...store.get(), searchOpen: false, searchQuery: "", navMode: false });
      setRoute(matches[0]);
    }
  }
}

export interface ComposerInput {
  store: NavStore;
  data: string;
  composer: ComposerDraft;
  setComposer(next: ComposerDraft | null): void;
  /** Persist the edited draft; returns whether it was written. */
  apply(draft: ComposerDraft): boolean;
  notify(ok: boolean, okText: string, failText: string): void;
}

/**
 * Composer keys: ↑↓ field, ←→ nudge, enter apply. The composer is a draft in
 * the component, not in nav state, so it is passed in and handed back.
 */
export function handleComposer(input: ComposerInput): void {
  const { store, data, composer } = input;
  const state = store.get();
  if (matchesKey(data, "up")) {
    store.set({ ...state, composerField: Math.max(0, state.composerField - 1) });
    return;
  }
  if (matchesKey(data, "down")) {
    store.set({
      ...state,
      composerField: Math.min(COMPOSER_FIELDS.length - 1, state.composerField + 1),
    });
    return;
  }
  const field = COMPOSER_FIELDS[state.composerField] as ComposerField;
  if (matchesKey(data, "left")) {
    input.setComposer(nudgeComposer(composer, field, -1));
    return;
  }
  if (matchesKey(data, "right")) {
    input.setComposer(nudgeComposer(composer, field, 1));
    return;
  }
  if (matchesKey(data, "enter")) {
    const ok = input.apply(composer);
    input.notify(
      ok,
      `Motion ${composer.assignEvent}: ${composer.id} (custom motion saved)`,
      `Motion ${composer.id} (custom motion not persisted)`,
    );
    store.set({ ...store.get(), composerOpen: false, assignEvent: composer.assignEvent });
    input.setComposer(null);
  }
}
