import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { meteorRow } from "../../../motion/meteor.ts";
import { clamp01 } from "../../../motion/design.ts";
import { MOTION_CATALOG } from "../../../motion/catalog.ts";
import { appearanceDisplayName } from "../../../config/structural-presets.ts";
import { effectiveAppearanceMix, resolveAppearanceMix } from "../../../config/appearance.ts";
import { wishcraftSurfaceTheme } from "../../../theme/wishcraft-theme.ts";
import { paintSelectionCell, paintSurfaceLine, tokenBackgroundCode } from "../../../render/surface-paint.ts";
import { config } from "../../core/state.ts";
import type { PowerlineShortcuts } from "../../core/types.ts";
import type { ComposerDraft } from "../../../motion/composer.ts";
import { tr } from "../../../i18n/index.ts";
import { BUILTIN_DECK_ROUTE_DEFS, localizedRouteDefs } from "./routes.ts";
import { configDiagnosticLines } from "./config-diagnostic-lines.ts";
import { portsLines, deckPortsOptions } from "./route-bodies.ts";
import {
  clipKey,
  contextColor,
  field,
  formatK,
  headerLine,
  meter,
  padCol,
  sectionRule,
  shortenHome,
} from "./chrome.ts";
import { rightRail } from "./rail.ts";
import { homeLines } from "./home-body.ts";
import { hearthDrive, hearthLines } from "./hearth-body.ts";
import { cinemaLines } from "./cinema-body.ts";
import { auroraActive, auroraCode } from "../../../render/aurora.ts";
import { motionRampPalette } from "../../../theme/colors.ts";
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
import {
  MAX_CENTER_ROWS,
  MAX_RAIL_ROWS,
  RAIL_MIN_INNER,
  clipBody,
  deckFooter,
  fitFooter,
  edgeLine,
  edgeJoin,
  navRowForRoute,
  reveal,
  type EdgeAurora,
} from "./frame.ts";

export { deckFooter, fitFooter } from "./frame.ts";

function routeTitle(route: DeckRoute): string {
  return localizedRouteDefs().find((entry) => entry.id === route)?.label ?? "Home";
}

/** Localised sentence-case heading for the center pane. */
function routeHeading(route: DeckRoute): string {
  return tr("deck.activeRoute", "Active route: {route}", {
    route: routeTitle(route),
  });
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
): string[] {
  const visualTick = motionAllowed ? tick : 0;
  const inner = Math.max(40, width - 2);
  const appearance = resolveAppearanceMix(
    effectiveAppearanceMix(config.appearance, config.preset),
  );
  theme = wishcraftSurfaceTheme(theme, appearance.tokens);
  const chrome = appearance.chrome;
  const surfaceBackground = tokenBackgroundCode("surface", appearance.tokens);
  const raisedBackground = tokenBackgroundCode("surfaceRaised", appearance.tokens);
  const selectionBackground = tokenBackgroundCode("selection", appearance.tokens);
  const vertical = chrome.dividers.vertical;
  const border = (text: string) => theme.fg("borderMuted", text);
  const wrap = (text: string) =>
    `${border(vertical)}${truncateToWidth(text, inner, "…", true)}${border(vertical)}`;

  // Three columns need room to breathe; below this the rail would collide with
  // the center pane, so a narrow terminal gets nav + body only.
  const showRail = inner >= RAIL_MIN_INNER;
  const showNav = inner >= 62;
  const leftW = showNav ? Math.max(18, Math.floor(inner * 0.18)) : 0;
  const rightW = showRail ? Math.max(18, Math.floor(inner * 0.24)) : 0;
  const centerW = Math.max(20, inner - leftW - rightW - (showRail ? 4 : 2));

  const entrance = clamp01(anim?.entrance ?? 1);
  const sweep = clamp01(anim?.sweep ?? 1);
  const pulse = clamp01(anim?.pulse ?? 0);
  const breathe = anim?.breathe ?? 0;

  // The frame's own light: every border cell is sampled from a drifting field,
  // so the edge of the window breathes with the session instead of sitting
  // there as a grey rectangle. Colour policy still decides whether it paints.
  const auroraRamp = motionRampPalette("accent", "sep");
  const frameDrive = hearthDrive(snapshot);
  const auroraFor = (edge: "top" | "bottom"): EdgeAurora => ({
    active: pulse > 0 && auroraActive(frameDrive, pulse),
    code: (position) =>
      auroraCode(auroraRamp, {
        position,
        now: visualTick,
        drive: frameDrive,
        flare: pulse,
        edge,
      }),
  });

  const header = headerLine(theme, snapshot, inner, breathe);
  const lines: string[] = [];
  lines.push(edgeLine(theme, inner, entrance, sweep, chrome.corners.tl, chrome.corners.tr, auroraFor("top"), chrome.dividers.horizontal));
  lines.push(wrap(reveal(header, (entrance - 0.15) / 0.6, inner)));
  lines.push(edgeLine(theme, inner, entrance, 1, chrome.dividers.joinLeft ?? edgeJoin(chrome.dividers.cross, chrome.dividers.horizontal, "left"), chrome.dividers.joinRight ?? edgeJoin(chrome.dividers.cross, chrome.dividers.horizontal, "right"), auroraFor("top"), chrome.dividers.horizontal));

  const nav = showNav
    ? navLines(snapshot, state, theme, leftW, state.navMode, pulse)
    : [];
  const center = clipBody(
    centerRouteBody(snapshot, state, theme, centerW, shortcuts, composer, visualTick, motionAllowed),
    MAX_CENTER_ROWS,
    (overflow) => theme.fg("dim", tr("deck.moreRows", "… {n} more — ↑↓ to scroll", { n: overflow })),
  );
  const right = showRail
    ? clipBody(
        rightRail(snapshot, theme, rightW, state.route),
        MAX_RAIL_ROWS,
        (overflow) => theme.fg("dim", tr("deck.moreHidden", "… {n} hidden", { n: overflow })),
      )
    : [];

  // Staggered reveal: the nav column lands first, the body follows, the rail
  // settles last. Three offsets read as one motion instead of three wipes.
  const navReveal = (entrance - 0.1) / 0.5;
  const centerReveal = (entrance - 0.22) / 0.55;
  const railReveal = (entrance - 0.35) / 0.6;
  // A constant body height keeps the modal from resizing on route changes:
  // the frame is a surface, not an accordion. Routes pad into it.
  const densityRows = chrome.density === "compact" ? MAX_CENTER_ROWS - 2 : chrome.density === "spacious" ? MAX_CENTER_ROWS + 2 : MAX_CENTER_ROWS;
  const rowCount = Math.max(nav.length, center.length, right.length, densityRows);
  const selectedNavRow = navRowForRoute(state.route);
  for (let i = 0; i < rowCount; i++) {
    const navCell = reveal(padCol(nav[i] ?? "", leftW), navReveal, leftW);
    const left = i === selectedNavRow
      ? paintSelectionCell(navCell, selectionBackground, surfaceBackground)
      : navCell;
    const sky = snapshot.skyPhase !== undefined && !center[i]
      ? theme.fg("dim", meteorRow(centerW, i, snapshot.skyPhase))
      : "";
    const mid = reveal(padCol(center[i] || sky, centerW), centerReveal, centerW);
    const rightCol = showRail
      ? ` ${reveal(padCol(right[i] ?? "", rightW), railReveal, rightW)}`
      : "";
    lines.push(wrap(showNav ? ` ${left} ${mid}${rightCol}` : ` ${mid}${rightCol}`));
  }

  lines.push(edgeLine(theme, inner, entrance, 1, chrome.dividers.joinLeft ?? edgeJoin(chrome.dividers.cross, chrome.dividers.horizontal, "left"), chrome.dividers.joinRight ?? edgeJoin(chrome.dividers.cross, chrome.dividers.horizontal, "right"), undefined, chrome.dividers.horizontal));
  const footer = fitFooter(deckFooter(state), inner);
  lines.push(wrap(reveal(theme.fg("dim", truncateToWidth(footer, inner, "…", true)), (entrance - 0.3) / 0.6, inner)));
  lines.push(edgeLine(theme, inner, entrance, 1, chrome.corners.bl, chrome.corners.br, auroraFor("bottom"), chrome.dividers.horizontal));

  // The aurora is a ring, not two rails: colour the vertical sides of every
  // wrapped row with the same drifting field, positioned by row.
  const rows = lines.length;
  const sideBorder = border(vertical);
  const sideCell = (edge: "left" | "right", position: number): string => {
    if (!auroraActive(frameDrive, pulse)) return sideBorder;
    const code = auroraCode(auroraRamp, {
      position,
      now: visualTick,
      drive: frameDrive,
      flare: pulse,
      edge,
    });
    return code ? `${code}${vertical}\x1b[39m` : sideBorder;
  };
  const framed = lines.map((line, row) => {
    if (!line.startsWith(sideBorder) || !line.endsWith(sideBorder)) return line;
    const position = rows <= 1 ? 0 : row / (rows - 1);
    const body = line.slice(sideBorder.length, line.length - sideBorder.length);
    return `${sideCell("left", position)}${body}${sideCell("right", position)}`;
  });
  return framed.map((line, row) => paintSurfaceLine(
    line,
    row === 1 || row === framed.length - 2 ? raisedBackground : surfaceBackground,
  ));
}

/** ~/ for the operator's home directory, so the cwd row stays short. */
function navLines(
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
  theme: Theme,
  width: number,
  focused: boolean,
  pulse = 0,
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
    const markerGlyph = active ? "›" : " ";
    // Inverse without padding: the pulse has to read as a flash, not as the
    // label jumping two columns to the right and back for one beat.
    const marker = active && pulse > 0.45
      ? theme.fg("accent", theme.inverse(markerGlyph))
      : theme.fg(active ? "accent" : "dim", markerGlyph);
    let suffix = "";
    if (route.id === "skills") suffix = ` ${snapshot.skillsTotal}`;
    if (route.id === "ideas") suffix = ` ${snapshot.ideaCount}`;
    const label = theme.fg(active ? "accent" : "muted", route.label);
    const tail = suffix ? theme.fg("dim", suffix) : "";
    lines.push(
      truncateToWidth(`${marker} ${label}${tail}`, width, "…", true),
    );
  }
  return lines;
}

function shortcutLines(shortcuts: PowerlineShortcuts, theme: Theme, width: number): string[] {
  const body: string[] = [];
  body.push(sectionRule(theme, tr("deck.keys.powerline", "Powerline"), width));
  const keys: Array<[string, string]> = [
    [shortcuts.menu ?? "alt+p", tr("deck.home.keyDeck", "deck")],
    [shortcuts.info ?? "alt+i", tr("deck.home.keyInfo", "info")],
    [shortcuts.queueOpen ?? "ctrl+alt+q", tr("deck.keys.queue", "queue")],
    [shortcuts.stashHistory ?? "ctrl+alt+h", tr("deck.keys.stash", "stash history")],
    [
      clipKey(shortcuts.copyEditor ?? "ctrl+alt+c", shortcuts.cutEditor ?? "ctrl+alt+x"),
      tr("deck.keys.clipboard", "copy · cut prompt"),
    ],
    [shortcuts.editorStart ?? "super+shift+up", tr("deck.keys.editorStart", "editor top")],
    [shortcuts.editorEnd ?? "super+shift+down", tr("deck.keys.editorEnd", "editor bottom")],
  ];
  for (const [key, label] of keys) body.push(field(theme, key, label, width, 18));
  body.push("");
  body.push(sectionRule(theme, tr("deck.keys.operator", "Operator"), width));
  const operator: Array<[string, string]> = [
    [shortcuts.ideaCapture ?? "#", tr("deck.home.keyIdea", "idea")],
    ["!", tr("deck.home.keyBash", "bash command")],
    ["g h · g s · g i · g f", tr("deck.keys.jumps", "jump to Home · Signal · Ideas · Hearth")],
    ["/ · ? · esc", tr("deck.keys.deck", "search · help · close")],
  ];
  for (const [key, label] of operator) body.push(field(theme, key, label, width, 18));
  return body;
}

function shellLines(snapshot: DeckSessionSnapshot, theme: Theme, width: number): string[] {
  const body: string[] = [];
  body.push(sectionRule(theme, tr("deck.shell.mode", "Bash mode"), width));
  body.push(
    field(
      theme,
      tr("deck.shell.state", "state"),
      snapshot.bashModeActive
        ? theme.fg("success", tr("common.on", "on"))
        : theme.fg("muted", tr("common.off", "off")),
      width,
    ),
  );
  body.push(
    field(
      theme,
      tr("deck.shell.running", "running"),
      snapshot.shellRunning
        ? theme.fg("accent", tr("deck.shell.busy", "command in flight"))
        : theme.fg("muted", tr("deck.shell.idle", "idle")),
      width,
    ),
  );
  body.push(
    field(
      theme,
      tr("deck.shell.shell", "shell"),
      snapshot.shellName ?? theme.fg("muted", tr("deck.home.shellIdle", "not started")),
      width,
    ),
  );
  body.push(
    field(
      theme,
      tr("deck.shell.cwd", "cwd"),
      snapshot.shellCwd ? shortenHome(snapshot.shellCwd) : theme.fg("muted", "—"),
      width,
    ),
  );
  body.push("");
  body.push(sectionRule(theme, tr("deck.shell.keys", "Keys"), width));
  body.push(field(theme, "!", tr("deck.home.keyBash", "bash command"), width, 12));
  body.push(field(theme, "/bash-mode", tr("deck.shell.toggle", "toggle the session"), width, 12));
  return body;
}

function usageLines(snapshot: DeckSessionSnapshot, theme: Theme, width: number): string[] {
  const body: string[] = [];
  const tone = contextColor(snapshot.contextPercent);
  const barWidth = Math.max(6, Math.min(16, width - 26));
  body.push(sectionRule(theme, tr("deck.usage.context", "Context"), width));
  body.push(
    field(
      theme,
      tr("deck.usage.used", "used"),
      `${theme.fg(tone, `${snapshot.contextPercent}%`)} ${theme.fg(tone, meter(snapshot.contextPercent, barWidth))} ${theme.fg("muted", `${formatK(snapshot.contextTokens)} / ${formatK(snapshot.contextWindow)}`)}`,
      width,
    ),
  );
  body.push("");
  body.push(sectionRule(theme, tr("deck.usage.tokens", "Tokens"), width));
  body.push(
    field(theme, tr("deck.usage.input", "in"), formatK(snapshot.usage.input), width),
  );
  body.push(
    field(theme, tr("deck.usage.output", "out"), formatK(snapshot.usage.output), width),
  );
  body.push(
    field(
      theme,
      tr("deck.usage.cache", "cache"),
      `${formatK(snapshot.usage.cacheRead)} ${theme.fg("muted", tr("deck.usage.read", "read"))}`,
      width,
    ),
  );
  body.push(
    field(theme, tr("deck.usage.cost", "cost"), `$${snapshot.usage.cost.toFixed(2)}`, width),
  );
  return body;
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
): string[] {
  const listFocused =
    !state.navMode && !state.searchOpen && !state.composerOpen;
  const heading = listFocused
    ? `${routeHeading(state.route)} · ${tr("deck.focus", "focus")}`
    : routeHeading(state.route);
  const title = listFocused
    ? theme.fg("accent", theme.bold(heading))
    : theme.fg("muted", heading);
  const body: string[] = [title, ""];
  switch (state.route) {
    case "home":
      body.push(...homeLines(snapshot, shortcuts, theme, width));
      break;
    case "hearth":
      body.push(...hearthLines(snapshot, theme, width, { now: tick, ascii: !motionAllowed }));
      break;
    case "cinema":
      body.push(...cinemaLines(snapshot, state, width, theme));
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
      body.push(...shellLines(snapshot, theme, width));
      break;
    case "usage":
      body.push(...usageLines(snapshot, theme, width));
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
      body.push(...motionGalleryLines(snapshot, state, width, composer, tick));
      break;
    case "shortcuts":
      body.push(...shortcutLines(shortcuts, theme, width));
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
      body.push(`Catalog: ${MOTION_CATALOG.length} motions`);
      body.push("");
      // Config half of the diagnosis: which settings.json wins, which keys
      // are shadowed or typos, which stored values are being discarded.
      body.push(...configDiagnosticLines(process.cwd(), width));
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
