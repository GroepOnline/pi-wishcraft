import { matchesKey } from "@earendil-works/pi-tui";
import { STRUCTURAL_PRESET_NAMES } from "../../../config/types.ts";
import {
  COMPOSER_FIELDS,
  cycleAssignEvent,
  draftFromMotion,
  nudgeComposer,
  type ComposerDraft,
  type ComposerField,
} from "../../../motion/composer.ts";
import { filterMotions } from "../../../motion/gallery.ts";
import {
  applyAppearanceBase,
  applyMotionAssignment,
} from "../../settings/appearance-write.ts";
import {
  insertSkillBody,
  loadSkillCatalog,
  readSkillBody,
} from "../../skills/skill-registry.ts";
import { writeSkillFromTemplate } from "../../skills/skill-templates.ts";
import { createSkillWizard } from "../../skills/workbench.ts";
import { appearanceDisplayName } from "../../../config/structural-presets.ts";
import { searchAppearanceConfig } from "./appearance-search.ts";
import { applyDeckAppearanceHit, reduceSkillWizard } from "./deck-actions.ts";
import {
  applyOverlayQueryKey,
  isOverlayPrintable,
} from "../overlay-chrome.ts";
import type { RuntimeState } from "../../core/types.ts";
import {
  invalidatePortsCache,
  probeListeningPorts,
  requestPorts,
} from "../../../segments/ports.ts";
import { tr } from "../../../i18n/index.ts";
import {
  deckPortsOptions,
  filteredIdeas,
  selectedGalleryMotion,
} from "./route-bodies.ts";
import { filterSkillRows } from "./skills-body.ts";
import {
  buildDeckSessionSnapshot,
  buildDeckStaticSnapshot,
} from "./session-snapshot.ts";
import { deckRouteByJump, deckRouteIndex } from "./routes.ts";
import { filterDeckRoutes, renderDeckFrame } from "./render.ts";
import { DECK_ROUTE_DEFS } from "./routes.ts";
import type { DeckNavState, DeckRoute } from "./types.ts";

function appearanceIndex(base: string): number {
  const idx = (STRUCTURAL_PRESET_NAMES as readonly string[]).indexOf(base);
  return idx >= 0 ? idx : 0;
}

/** Routes where `/` filters the list in place instead of jumping routes. */
const LIST_SEARCH_ROUTES: readonly DeckRoute[] = [
  "motion",
  "skills",
  "appearance",
  "ideas",
];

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
    composerOpen: false,
    composerField: 0,
    assignEvent: "streaming",
    skillCreate: false,
    skillCreateName: "",
    skillWizard: null,
    navMode: false,
  };
}

export function createDeckComponent(
  rt: RuntimeState,
  ctx: any,
  initialRoute: DeckRoute,
  theme: import("@earendil-works/pi-coding-agent").Theme,
  done: (next?: "settings" | "studio") => void,
) {
  let staticSnapshot = buildDeckStaticSnapshot(ctx);
  const liveSnapshot = () => buildDeckSessionSnapshot(rt, ctx, staticSnapshot);
  const refreshStaticSnapshot = (): void => {
    staticSnapshot = buildDeckStaticSnapshot(ctx);
  };

  let state = createDeckNavState(
    initialRoute,
    appearanceIndex(liveSnapshot().appearanceBase),
  );
  let composer: ComposerDraft | null = null;

  const setRoute = (route: DeckRoute): void => {
    const routeChanged = route !== state.route;
    if (routeChanged && (route === "skills" || route === "guardrails")) {
      refreshStaticSnapshot();
    }
    const jumpingToAppearance = route === "appearance" && state.route !== "appearance";
    if (route === "ports") startPortsProbe();
    state = {
      ...state,
      route,
      selectedNav: deckRouteIndex(route),
      composerOpen: false,
      searchOpen: false,
      searchQuery: "",
      selectedAppearance: jumpingToAppearance
        ? appearanceIndex(liveSnapshot().appearanceBase)
        : state.selectedAppearance,
    };
    composer = null;
  };

  const notify = (ok: boolean, okText: string, failText: string) => {
    ctx.ui.notify(ok ? okText : failText, ok ? "info" : "warning");
  };

  /**
   * Ports are probed off the render path: the route body only ever reads the
   * shared cache, and this kicks off (or re-runs) the async probe so a slow
   * fleet host can never stall a frame.
   */
  const startPortsProbe = (force = false): void => {
    const options = deckPortsOptions();
    const run = force
      ? (async () => {
          invalidatePortsCache();
          return probeListeningPorts(options);
        })()
      : requestPorts(options);
    void run.then(() => rt.tuiRef?.requestRender());
  };

  return {
    focused: true,
    invalidate() {},
    render(width: number) {
      return renderDeckFrame(
        theme,
        width,
        liveSnapshot(),
        state,
        rt.resolvedShortcuts,
        composer,
        Date.now(),
      );
    },
    handleInput(data: string) {
      if (matchesKey(data, "escape")) {
        if (state.composerOpen) {
          state = { ...state, composerOpen: false };
          composer = null;
          return;
        }
        if (state.skillWizard) {
          state = reduceSkillWizard(state, "escape", {
            refresh: refreshStaticSnapshot,
            info: () => {},
            warn: () => {},
          });
          return;
        }
        if (state.skillCreate) {
          state = { ...state, skillCreate: false, skillCreateName: "" };
          return;
        }
        if (state.searchOpen) {
          state = { ...state, searchOpen: false, searchQuery: "" };
          return;
        }
        done();
        return;
      }

      if (data === "/" && !state.composerOpen) {
        state = { ...state, searchOpen: true };
        return;
      }

      if (state.searchOpen) {
        handleSearch(data);
        return;
      }

      if (data === "w" && state.route === "home" && !state.pendingJump) return done("studio");
      if (data === "," && state.route === "home" && !state.pendingJump) return done("settings");

      if (data === "g" && !state.composerOpen) {
        state = { ...state, pendingJump: "g" };
        return;
      }

      if (state.pendingJump === "g" && data.length === 1 && isOverlayPrintable(data)) {
        const route = deckRouteByJump(data);
        state = { ...state, pendingJump: null, navMode: false };
        if (route) setRoute(route);
        return;
      }

      state = { ...state, pendingJump: null };

      if (state.composerOpen && composer) {
        handleComposer(data);
        return;
      }

      // ←/tab moves focus to the NAVIGATION column in one press; from there
      // ↑↓ walks the routes and → (or any other key) drops back into the
      // list. The focused pane is highlighted in the frame (◉/○ markers)
      // so ↑↓ never appears to "go right" while the list has focus.
      if (
        !state.composerOpen &&
        !state.skillCreate &&
        !state.skillWizard &&
        (matchesKey(data, "left") ||
          matchesKey(data, "tab") ||
          matchesKey(data, "shift+tab"))
      ) {
        state = { ...state, navMode: true };
        return;
      }
      if (state.navMode && matchesKey(data, "right")) {
        state = { ...state, navMode: false };
        return;
      }
      if (state.navMode) {
        if (matchesKey(data, "up") || matchesKey(data, "down")) {
          // fall through to the nav handlers at the bottom
        } else {
          state = { ...state, navMode: false };
          return;
        }
      }

      if (state.route === "appearance") {
        const query = state.searchQuery.trim();
        const hits = query ? searchAppearanceConfig(query) : [];
        const count = query ? hits.length : STRUCTURAL_PRESET_NAMES.length;
        if (!state.navMode && handleList(data, "selectedAppearance", count)) return;
        if (matchesKey(data, "enter")) {
          if (query) {
            applyDeckAppearanceHit(
              rt,
              ctx.cwd ?? process.cwd(),
              hits[state.selectedAppearance],
              notify,
              (message) => ctx.ui.notify(message, "warning"),
            );
            return;
          }
          const name = STRUCTURAL_PRESET_NAMES[state.selectedAppearance];
          if (name) {
            const ok = applyAppearanceBase(rt, ctx.cwd ?? process.cwd(), name);
            const label = appearanceDisplayName(name);
            notify(ok, `Appearance: ${label}`, `Appearance: ${label} (not persisted)`);
          }
          return;
        }
      }

      if (state.route === "motion") {
        const count = filterMotions(state.searchQuery).length;
        if (!state.navMode && handleList(data, "selectedMotion", count)) return;
        if (data === "t") {
          state = { ...state, assignEvent: cycleAssignEvent(state.assignEvent) };
          return;
        }
        if (data === "e") {
          const motion = selectedGalleryMotion(state);
          if (motion) {
            composer = draftFromMotion(motion, state.assignEvent);
            state = { ...state, composerOpen: true, composerField: 0 };
          }
          return;
        }
        if (matchesKey(data, "enter")) {
          const motion = selectedGalleryMotion(state);
          if (motion) {
            const ok = applyMotionAssignment(
              rt,
              ctx.cwd ?? process.cwd(),
              state.assignEvent,
              motion.id,
            );
            notify(
              ok,
              `Motion ${state.assignEvent}: ${motion.id}`,
              `Motion ${motion.id} (not persisted)`,
            );
          }
          return;
        }
      }

      if (state.route === "skills") {
        if (state.skillWizard) {
          state = reduceSkillWizard(state, data, {
            refresh: refreshStaticSnapshot,
            info: (message) => ctx.ui.notify(message, "info"),
            warn: (message) => ctx.ui.notify(message, "warning"),
          });
          return;
        }
        if (state.skillCreate) {
          if (matchesKey(data, "enter")) {
            const name = state.skillCreateName.trim();
            if (!name) return;
            try {
              const { filePath } = writeSkillFromTemplate(name, "standard");
              refreshStaticSnapshot();
              state = { ...state, skillCreate: false, skillCreateName: "" };
              ctx.ui.notify(`Created ${name}. ${filePath}`, "info");
            } catch (error) {
              ctx.ui.notify(
                error instanceof Error ? error.message : String(error),
                "warning",
              );
            }
            return;
          }
          if (matchesKey(data, "backspace")) {
            state = { ...state, skillCreateName: state.skillCreateName.slice(0, -1) };
            return;
          }
          if (isOverlayPrintable(data)) {
            state = { ...state, skillCreateName: state.skillCreateName + data };
            return;
          }
          return;
        }
        if (data === "n") {
          state = { ...state, skillCreate: true, skillCreateName: "" };
          return;
        }
        if (data === "w") {
          state = { ...state, skillWizard: createSkillWizard() };
          return;
        }
        const snapshot = liveSnapshot();
        const rows = filterSkillRows(snapshot.skills, state.searchQuery);
        if (!state.navMode && handleList(data, "selectedSkill", rows.length)) return;
        if (matchesKey(data, "enter")) {
          const selected = rows[state.selectedSkill];
          if (!selected) return;
          const cwd = ctx.cwd ?? process.cwd();
          const entry = loadSkillCatalog(cwd).find((skill) => skill.name === selected.name);
          if (!entry) {
            ctx.ui.notify(`Skill ${selected.name} not found`, "warning");
            return;
          }
          insertSkillBody(ctx, entry.name, readSkillBody(entry.filePath));
          ctx.ui.notify(`Inserted skill ${entry.name}`, "info");
          done();
          return;
        }
      }

      if (state.route === "ideas") {
        const ideas = filteredIdeas(liveSnapshot(), state);
        if (!state.navMode && handleList(data, "selectedIdea", ideas.length)) return;
        // Nav ↑↓ must reach the route-column handlers below, like every other
        // list route; the body below used to swallow them (trailing return),
        // stranding the cursor on Ideas forever.
        if (matchesKey(data, "up") || matchesKey(data, "down")) {
          if (state.navMode || ideas.length === 0) {
            // fall through to the nav handlers at the bottom
          } else {
            return;
          }
        } else {
        const cursor = Math.min(state.selectedIdea, Math.max(0, ideas.length - 1));
        const idea = ideas[cursor];
        if (!idea?.id) return;

        if (matchesKey(data, "enter")) {
          // idea → in-progress → done → idea: the same three states the
          // `/ideas` review overlay offers, one keypress away.
          const next =
            idea.reviewStatus === "idea"
              ? "in-progress"
              : idea.reviewStatus === "in-progress"
                ? "done"
                : "idea";
          rt.queueStore.update(idea.id, { reviewStatus: next as never });
          ctx.ui.notify(
            tr("deck.ideas.set", "Idea → {status}", { status: next }),
            "info",
          );
          return;
        }
        if (data === "d") {
          const removed = rt.queueStore.clear(idea.id);
          state = { ...state, selectedIdea: Math.max(0, cursor - 1) };
          ctx.ui.notify(
            removed
              ? tr("deck.ideas.removed", "Idea removed: {text}", {
                  text: removed.text.slice(0, 40),
                })
              : tr("deck.ideas.removeFailed", "Idea could not be removed"),
            removed ? "info" : "warning",
          );
          return;
        }
        return;
        }
      }

      if (state.route === "ports") {
        if (data === "r" || data === "R") {
          startPortsProbe(true);
          return;
        }
        if (!state.navMode) return;
      }

      if (matchesKey(data, "up")) {
        const next = Math.max(0, state.selectedNav - 1);
        setRoute(DECK_ROUTE_DEFS[next]?.id ?? state.route);
        // Sticky focus: once ↑↓ drives the nav column it keeps driving the
        // nav column. Without this, ↓ arriving at a list route (skills,
        // appearance, motion, ideas) is silently consumed by the center
        // list and focus appears to jump sideways mid-walk.
        state = { ...state, navMode: true };
        return;
      }
      if (matchesKey(data, "down")) {
        const next = Math.min(DECK_ROUTE_DEFS.length - 1, state.selectedNav + 1);
        setRoute(DECK_ROUTE_DEFS[next]?.id ?? state.route);
        state = { ...state, navMode: true };
        return;
      }

      if (data === "?") {
        setRoute("shortcuts");
      }
    },
    dispose() {},
  };

  function handleList(
    data: string,
    key: "selectedAppearance" | "selectedMotion" | "selectedSkill" | "selectedIdea",
    length: number,
  ): boolean {
    if (length <= 0) return false;
    // Clamp first: the catalog can shrink (filter/refresh) while the stored
    // cursor still points past the end. Without this, ↑ from a stale cursor
    // lands out of range and the highlight appears stuck.
    const cursor = Math.min(Math.max(0, state[key]), length - 1);
    if (matchesKey(data, "up")) {
      state = { ...state, [key]: Math.max(0, cursor - 1) };
      return true;
    }
    if (matchesKey(data, "down")) {
      state = { ...state, [key]: Math.min(length - 1, cursor + 1) };
      return true;
    }
    return false;
  }

  function handleSearch(data: string): void {
    const next = applyOverlayQueryKey(state.searchQuery, data);
    if (next !== null) {
      state = {
        ...state,
        searchQuery: next,
        selectedMotion: 0,
        selectedSkill: 0,
        selectedAppearance: 0,
        selectedIdea: 0,
      };
      // List routes consume the query as their own filter; every other route
      // uses it to jump to a matching route.
      if (!LIST_SEARCH_ROUTES.includes(state.route)) {
        const matches = filterDeckRoutes(next);
        if (matches.length === 1) {
          state = { ...state, searchOpen: false, searchQuery: "", navMode: false };
          setRoute(matches[0]!);
        }
      }
      return;
    }
    if (matchesKey(data, "enter")) {
      if (LIST_SEARCH_ROUTES.includes(state.route)) {
        state = { ...state, searchOpen: false };
        return;
      }
      const matches = filterDeckRoutes(state.searchQuery);
      if (matches[0]) {
        state = { ...state, searchOpen: false, searchQuery: "", navMode: false };
        setRoute(matches[0]);
      }
    }
  }

  function handleComposer(data: string): void {
    if (!composer) return;
    if (matchesKey(data, "up")) {
      state = { ...state, composerField: Math.max(0, state.composerField - 1) };
      return;
    }
    if (matchesKey(data, "down")) {
      state = {
        ...state,
        composerField: Math.min(COMPOSER_FIELDS.length - 1, state.composerField + 1),
      };
      return;
    }
    const field = COMPOSER_FIELDS[state.composerField] as ComposerField;
    if (matchesKey(data, "left")) {
      composer = nudgeComposer(composer, field, -1);
      return;
    }
    if (matchesKey(data, "right")) {
      composer = nudgeComposer(composer, field, 1);
      return;
    }
    if (matchesKey(data, "enter")) {
      const ok = applyMotionAssignment(
        rt,
        ctx.cwd ?? process.cwd(),
        composer.assignEvent,
        composer.id,
      );
      notify(
        ok,
        `Motion ${composer.assignEvent}: ${composer.id}`,
        `Motion ${composer.id} (not persisted)`,
      );
      state = { ...state, composerOpen: false, assignEvent: composer.assignEvent };
      composer = null;
    }
  }
}
