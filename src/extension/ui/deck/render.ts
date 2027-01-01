import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { clamp01 } from "../../../motion/design.ts";
import { getAllMotions } from "../../../motion/catalog.ts";
import { appearanceDisplayName } from "../../../config/structural-presets.ts";
import type { ChromeDensity } from "../../../config/types-appearance.ts";
import { wishcraftSurfaceTheme } from "../../../theme/wishcraft-theme.ts";
import { config } from "../../core/state.ts";
import type { PowerlineShortcuts } from "../../core/types.ts";
import type { ComposerDraft } from "../../../motion/composer.ts";
import { tr } from "../../../i18n/index.ts";
import { BUILTIN_DECK_ROUTE_DEFS, contributedDeckBody, localizedRouteDefs } from "./routes.ts";
import { configDiagnosticLines } from "./config-diagnostic-lines.ts";
import { portsLines, deckPortsOptions } from "./route-bodies.ts";
import { headerLine } from "./chrome.ts";
import { rightRail } from "./rail.ts";
import { homeLines } from "./home-body.ts";
import { hearthLines } from "./hearth-body.ts";
import { cinemaLines } from "./cinema-body.ts";
import type { DeckAnimFrame } from "./anim.ts";
import type { DeckNavState, DeckRoute, DeckSessionSnapshot } from "./types.ts";
import {
  appearanceLines,
  appearanceRailPreview,
  guardrailLines,
  ideasLines,
  motionGalleryLines,
} from "./route-bodies.ts";
import { skillsWorkbenchLines } from "./skills-body.ts";
import { appendDeckFrameClosing, appendDeckFrameOpening } from "./frame-shell.ts";
import { shellLines, shortcutLines, usageLines } from "./session-lines.ts";
import {
  MAX_CENTER_ROWS,
  MAX_RAIL_ROWS,
  deckColumns,
  clipBody,
  navRowForRoute,
  asciifyDeckStructure,
  resolveDeckFrameChrome,
  deckJunctions,
  deckAuroraFor,
  composeDeckBodyRows,
  paintDeckFrameSurface,
  type DeckChrome,
} from "./frame.ts";

export { asciifyDeckCopy, asciifyDeckStructure, deckFooter, fitFooter } from "./frame.ts";

function routeTitle(route: DeckRoute): string {
  return localizedRouteDefs().find((entry) => entry.id === route)?.label ?? "Home";
}

/** Localised sentence-case heading for the center pane. */
function routeHeading(route: DeckRoute): string {
  return tr("deck.activeRoute", "Active route: {route}", {
    route: routeTitle(route),
  });
}


interface DeckPaneContentOptions {
  snapshot: DeckSessionSnapshot;
  state: DeckNavState;
  theme: Theme;
  shortcuts: PowerlineShortcuts;
  composer: ComposerDraft | null;
  visualTick: number;
  isMotionAllowed: boolean;
  pulse: number;
  hearthOwner?: object;
  isAmbientMotionAllowed: boolean;
  chrome: DeckChrome;
  isAscii: boolean;
  hasNav: boolean;
  hasRail: boolean;
  leftW: number;
  centerW: number;
  rightW: number;
}

function deckPaneContent(options: DeckPaneContentOptions): { nav: string[]; center: string[]; right: string[]; densityRows: number } {
  const {
    snapshot,
    state,
    theme,
    shortcuts,
    composer,
    visualTick,
    isMotionAllowed: motionAllowed,
    pulse,
    hearthOwner,
    isAmbientMotionAllowed: ambientMotionAllowed,
    chrome,
    isAscii: ascii,
    hasNav: showNav,
    hasRail: showRail,
    leftW,
    centerW,
    rightW,
  } = options;
  let nav = showNav
    ? navLines(snapshot, state, theme, leftW, state.navMode, pulse, ascii)
    : [];
  if (chrome.density === "compact") nav = nav.filter((line) => line.length > 0);
  const densityRows = chrome.density === "compact" ? MAX_CENTER_ROWS - 2 : chrome.density === "spacious" ? MAX_CENTER_ROWS + 2 : MAX_CENTER_ROWS;
  const centerRaw = clipBody(
    centerRouteBody(snapshot, state, theme, centerW, shortcuts, composer, visualTick, motionAllowed, { isAscii: ascii, rule: chrome.dividers.horizontal, hearthOwner, isAmbientMotionAllowed: ambientMotionAllowed, density: chrome.density }),
    densityRows,
    (overflow) => theme.fg("dim", tr("deck.moreRows", "… {n} more — ↑↓ to scroll", { n: overflow })),
  );
  const center = ascii ? centerRaw.map(asciifyDeckStructure) : centerRaw;
  const rightRaw = showRail
    ? clipBody(
        rightRail(snapshot, theme, rightW, state.route, chrome.dividers.horizontal, ascii),
        Math.min(MAX_RAIL_ROWS, densityRows),
        (overflow) => theme.fg("dim", tr("deck.moreHidden", "… {n} hidden", { n: overflow })),
      )
    : [];
  const right = ascii ? rightRaw.map(asciifyDeckStructure) : rightRaw;
  return { nav, center, right, densityRows };
}

export function renderDeckFrame(
  theme: Theme,
  width: number,
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
  shortcuts: PowerlineShortcuts,
  composer: ComposerDraft | null = null,
  tick = Date.now(),
  anim: DeckAnimFrame | null = null,
  motionAllowed = true,
  hearthOwner?: object,
  hostAscii = false,
  ambientMotionAllowed = motionAllowed && (snapshot.isAmbientMotionAllowed ?? snapshot.motionLevel === "full"),
): string[] {
  const visualTick = motionAllowed ? tick : 0;
  const { inner, showRail, showNav, leftW, rightW, centerW } = deckColumns(width);
  const { appearance, chrome, ascii, surfaceBackground, raisedBackground, selectionBackground, vertical } = resolveDeckFrameChrome(hostAscii);
  theme = wishcraftSurfaceTheme(theme, appearance.tokens);
  const border = (text: string) => theme.fg("borderMuted", text);
  const wrap = (text: string) =>
    `${border(vertical)}${truncateToWidth(text, inner, ascii ? "..." : "…", true)}${border(vertical)}`;

  const { junctions, topJoin, bottomJoin } = deckJunctions(chrome, { hasNav: showNav, hasRail: showRail, leftW, centerW, isAscii: ascii });

  const entrance = clamp01(anim?.entrance ?? 1);
  const sweep = clamp01(anim?.sweep ?? 1);
  const pulse = clamp01(anim?.pulse ?? 0);
  const breathe = ambientMotionAllowed ? anim?.breathe ?? 0 : 0;

  // The frame's own light: every border cell is sampled from a drifting field,
  // so the edge of the window breathes with the session instead of sitting
  // there as a grey rectangle. Colour policy still decides whether it paints.
  const { auroraRamp, frameDrive, auroraFor } = deckAuroraFor(snapshot, visualTick, pulse, ambientMotionAllowed);

  const header = ascii
    ? asciifyDeckStructure(headerLine(theme, snapshot, inner, breathe))
    : headerLine(theme, snapshot, inner, breathe);
  const lines: string[] = [];
  appendDeckFrameOpening(lines, {
    theme,
    inner,
    entrance,
    sweep,
    chrome,
    auroraFor,
    junctions,
    topJoin,
    header,
    wrap,
  });

  const panes = deckPaneContent({
    snapshot,
    state,
    theme,
    shortcuts,
    composer,
    visualTick,
    isMotionAllowed: motionAllowed,
    pulse,
    hearthOwner,
    isAmbientMotionAllowed: ambientMotionAllowed,
    chrome,
    isAscii: ascii,
    hasNav: showNav,
    hasRail: showRail,
    leftW,
    centerW,
    rightW,
  });
  const { nav, center, right, densityRows } = panes;

  // A constant body height keeps the modal from resizing on route changes:
  // the frame is a surface, not an accordion. Routes pad into it.
  const selectedNavRow = navRowForRoute(state.route, chrome.density !== "compact");
  for (const row of composeDeckBodyRows({
    theme,
    nav,
    center,
    right,
    showNav,
    showRail,
    leftW,
    centerW,
    rightW,
    densityRows,
    selectedNavRow,
    entrance,
    skyPhase: snapshot.skyPhase,
    ascii,
    vertical,
    selectionBackground,
    surfaceBackground,
    border,
  })) {
    lines.push(wrap(row));
  }

  appendDeckFrameClosing(lines, {
    theme,
    inner,
    entrance,
    chrome,
    auroraFor,
    junctions,
    bottomJoin,
    state,
    ascii,
    wrap,
  });

  // The aurora is a ring, not two rails: colour the vertical sides of every
  // wrapped row with the same drifting field, positioned by row.
  return paintDeckFrameSurface({
    lines,
    vertical,
    sideBorder: border(vertical),
    isAmbientMotionAllowed: ambientMotionAllowed,
    pulse,
    frameDrive,
    auroraRamp,
    visualTick,
    surfaceBackground,
    raisedBackground,
  });
}

/** ~/ for the operator's home directory, so the cwd row stays short. */
function navLines(
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
  theme: Theme,
  width: number,
  focused: boolean,
  pulse = 0,
  ascii = false,
): string[] {
  // Focus is explicit text; the single › marker means the active route.
  const navTitle = focused
    ? `${tr("deck.nav", "Navigation")} · ${tr("deck.focus", "focus")}`
    : tr("deck.nav", "Navigation");
  const header = focused
    ? theme.fg("accent", theme.bold(navTitle))
    : theme.fg("muted", navTitle);
  const lines: string[] = [header];
  for (const route of localizedRouteDefs()) {
    // One breath between "what the session holds" and "how it looks".
    if (route.id === "appearance") lines.push("");
    const active = route.id === state.route;
    // Confirm feedback: the active marker flashes in reverse for one beat, so
    // a keypress registers even when the pane's content does not change.
    const markerGlyph = active ? (ascii ? ">" : "›") : " ";
    // Inverse without padding: the pulse has to read as a flash, not as the
    // label jumping two columns to the right and back for one beat.
    const marker = active && pulse > 0.45
      ? theme.fg("accent", theme.inverse(markerGlyph))
      : theme.fg(active ? "accent" : "dim", markerGlyph);
    let suffix = "";
    if (route.id === "skills") suffix = ` ${snapshot.skillsTotal}`;
    if (route.id === "ideas") suffix = ` ${snapshot.ideaCount}`;
    const label = active
      ? theme.fg("text", theme.bold(route.label))
      : theme.fg("muted", route.label);
    const tail = suffix ? theme.fg("dim", suffix) : "";
    lines.push(
      truncateToWidth(`${marker} ${label}${tail}`, width, ascii ? "..." : "…", true),
    );
  }
  return lines;
}

function centerRouteBody(
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
  theme: Theme,
  width: number,
  shortcuts: PowerlineShortcuts,
  composer: ComposerDraft | null = null,
  tick = Date.now(),
  motionAllowed = true,
  { isAscii: ascii = false, rule, hearthOwner, isAmbientMotionAllowed: ambientMotionAllowed = motionAllowed && (snapshot.isAmbientMotionAllowed ?? snapshot.motionLevel === "full"), density = "medium" }: { isAscii?: boolean; rule?: string; hearthOwner?: object | undefined; isAmbientMotionAllowed?: boolean; density?: ChromeDensity } = {},
): string[] {
  const listFocused =
    !state.navMode && !state.searchOpen && !state.composerOpen;
  const heading = listFocused
    ? `${routeHeading(state.route)} · ${tr("deck.focus", "focus")}`
    : routeHeading(state.route);
  const title = listFocused
    ? theme.fg("text", theme.bold(heading))
    : theme.fg("muted", heading);
  const body: string[] = [title, ""];
  switch (state.route) {
    case "home":
      body.push(...homeLines(snapshot, shortcuts, theme, width, rule));
      break;
    case "hearth":
      body.push(...hearthLines(snapshot, theme, width, { now: tick, ascii: ascii || !motionAllowed, owner: hearthOwner, isMotionAllowed: ambientMotionAllowed }));
      break;
    case "cinema":
      body.push(...cinemaLines(snapshot, state, width, theme, { ascii, rule, density }));
      break;
    case "signal":
      body.push("Signal lanes");
      body.push("Identity · Activity · Context");
      body.push(`Layout ${config.preset} · placement ${config.placement}`);
      body.push(
        `Base ${appearanceDisplayName(snapshot.appearanceBase)} · motion ${snapshot.signalMotion}`,
      );
      body.push(`Level ${snapshot.motionLevel} · activity ${snapshot.signalActivity}`);
      body.push("Use /signal preset · placement · doctor");
      break;
    case "skills":
      body.push(...skillsWorkbenchLines(snapshot, state, width, theme));
      break;
    case "ideas":
      body.push(...ideasLines(snapshot, state, theme));
      break;
    case "guardrails":
      body.push(...guardrailLines(snapshot, theme));
      break;
    case "shell":
      body.push(...shellLines(snapshot, theme, width, rule));
      break;
    case "usage":
      body.push(...usageLines(snapshot, theme, width, rule));
      break;
    case "appearance": {
      body.push(...appearanceLines(snapshot, state, width, theme));
      // Live rail preview of the preset under the cursor — see what the
      // base looks like on the signal rail before applying it.
      const railPreview = appearanceRailPreview(snapshot, state, tick, width);
      if (railPreview) {
        body.push("");
        body.push(truncateToWidth(railPreview, width, "…", true));
      }
      break;
    }
    case "ports":
      body.push(...portsLines(width, deckPortsOptions()));
      break;
    case "motion":
      body.push(...motionGalleryLines(snapshot, state, width, composer, tick, ascii));
      break;
    case "shortcuts":
      body.push(...shortcutLines(shortcuts, theme, width, rule));
      break;
    case "diagnostics":
      body.push(
        tr(
          "deck.diag.envHint",
          "Run /signal doctor for the full environment report",
        ),
      );
      body.push(snapshot.policySummary);
      body.push(`Preset: ${config.preset} · base ${snapshot.appearanceBase}`);
      body.push(`Catalog: ${getAllMotions().length} motions`);
      body.push("");
      // Config half of the diagnosis: which settings.json wins, which keys
      // are shadowed or typos, which stored values are being discarded.
      body.push(...configDiagnosticLines(process.cwd(), width));
      break;
    default:
      body.push(...contributedDeckBody(state.route));
      break;
  }
  return body.map((line) => truncateToWidth(line, width, "…", true));
}

export function filterDeckRoutes(query: string): DeckRoute[] {
  const q = query.trim().toLowerCase();
  const defs = localizedRouteDefs();
  if (!q) return defs.map((route) => route.id);
  return defs.filter((route) => {
    // Match the localised copy first, then the English labels and the raw id
    // so "skills" still jumps even in Dutch.
    const hay = `${route.label} ${route.id} ${route.description}`.toLowerCase();
    const english =
      BUILTIN_DECK_ROUTE_DEFS.find((entry) => entry.id === route.id) ?? route;
    const raw = `${english.label} ${english.description}`.toLowerCase();
    return hay.includes(q) || raw.includes(q);
  }).map((route) => route.id);
}
