import { matchesKey } from "@earendil-works/pi-tui";
import { STRUCTURAL_PRESET_NAMES } from "../../../config/types.ts";
import {
  cycleAssignEvent,
  draftFromMotion,
  type ComposerDraft,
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
import {
  createDeckAnim,
  deckAnimFrame,
  deckAnimRemainingMs,
  noteDeckInput,
  noteDeckRoute,
} from "./anim.ts";
import { createDeckFrames } from "./frames.ts";
import {
  appearanceIndex,
  cinemaLiveEdge,
  createDeckNavState,
  handleCinema,
  handleComposer,
  handleList,
  handleSearch,
  type NavStore,
} from "./navigation.ts";
import { searchAppearanceConfig } from "./appearance-search.ts";
import { applyDeckAppearanceHit, reduceSkillWizard } from "./deck-actions.ts";
import { isOverlayPrintable } from "../overlay-chrome.ts";
import type { RuntimeState } from "../../core/types.ts";
import { tr } from "../../../i18n/index.ts";
import { filteredIdeas, selectedGalleryMotion } from "./route-bodies.ts";
import { createPortsProbe } from "./ports-probe.ts";
import { filterSkillRows } from "./skills-body.ts";
import {
  buildDeckSessionSnapshot,
  buildDeckStaticSnapshot,
} from "./session-snapshot.ts";
import { deckRouteByJump, deckRouteIndex } from "./routes.ts";
import { renderDeckFrame } from "./render.ts";
import { DECK_ROUTE_DEFS } from "./routes.ts";
import type { DeckRoute } from "./types.ts";

export { createDeckNavState } from "./navigation.ts";

export function createDeckComponent(
  rt: RuntimeState,
  ctx: any,
  initialRoute: DeckRoute,
  theme: import("@earendil-works/pi-coding-agent").Theme,
  done: () => void,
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
  if (initialRoute === "cinema") state = { ...state, ...cinemaLiveEdge(liveSnapshot().cinema) };
  let composer: ComposerDraft | null = null;
  const frames = createDeckFrames(rt);
  let anim = createDeckAnim(Date.now(), initialRoute);
  // The initial route never goes through setRoute, so acquire its live lease
  // here: opening the Deck directly on Hearth must animate too.
  frames.syncLive(initialRoute);
  frames.request(deckAnimRemainingMs(anim, Date.now()));
  const store: NavStore = {
    get: () => state,
    set: (next) => {
      state = next;
    },
  };

  const setRoute = (route: DeckRoute): void => {
    const routeChanged = route !== state.route;
    if (routeChanged && (route === "skills" || route === "guardrails")) {
      refreshStaticSnapshot();
    }
    const jumpingToAppearance = route === "appearance" && state.route !== "appearance";
    // Entering the Cinema parks the playhead on the live edge: the operator
    // wants the newest beat first, then scrubs backwards from there.
    const jumpingToCinema = route === "cinema" && state.route !== "cinema";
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
    if (jumpingToCinema) state = { ...state, ...cinemaLiveEdge(liveSnapshot().cinema) };
    composer = null;
    anim = noteDeckRoute(anim, route, Date.now());
    frames.request(deckAnimRemainingMs(anim, Date.now()));
    frames.syncLive(route);
  };

  const notify = (ok: boolean, okText: string, failText: string) => {
    ctx.ui.notify(ok ? okText : failText, ok ? "info" : "warning");
  };

  const startPortsProbe = createPortsProbe(rt);

  return {
    focused: true,
    invalidate() {},
    render(width: number) {
      const now = Date.now();
      const canAnimate = frames.canAnimate;
      if (!canAnimate) frames.release();
      else frames.syncLive(state.route);
      return renderDeckFrame(
        theme,
        width,
        liveSnapshot(),
        state,
        rt.resolvedShortcuts,
        composer,
        now,
        canAnimate ? deckAnimFrame(anim, now) : deckAnimFrame(null, 0),
        canAnimate,
      );
    },
    handleInput(data: string) {
      // Every keypress pulses the focus marker; only the pointer-free subset
      // needs the cue, so the pulse is cheap and always local.
      anim = noteDeckInput(anim, Date.now());
      frames.request(deckAnimRemainingMs(anim, Date.now()));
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
        frames.release();
        done();
        return;
      }

      if (data === "/" && !state.composerOpen) {
        state = { ...state, searchOpen: true };
        return;
      }

      if (state.searchOpen) {
        handleSearch(store, data, setRoute);
        return;
      }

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
        handleComposer({
          store,
          data,
          composer,
          setComposer: (next) => {
            composer = next;
          },
          apply: (event, id) =>
            applyMotionAssignment(rt, ctx.cwd ?? process.cwd(), event, id),
          notify,
        });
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
        if (!state.navMode && handleList(store, data, "selectedAppearance", count)) return;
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
        if (!state.navMode && handleList(store, data, "selectedMotion", count)) return;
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

      if (state.route === "cinema" && handleCinema(store, data, liveSnapshot().cinema)) {
        return;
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
        if (!state.navMode && handleList(store, data, "selectedSkill", rows.length)) return;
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
          frames.release();
          done();
          return;
        }
      }

      if (state.route === "ideas") {
        const ideas = filteredIdeas(liveSnapshot(), state);
        if (!state.navMode && handleList(store, data, "selectedIdea", ideas.length)) return;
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
    dispose() {
      frames.release();
    },
  };

}
