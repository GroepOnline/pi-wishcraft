import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { meteorRow } from "../../../motion/meteor.ts";
import { clamp01 } from "../../../motion/design.ts";
import { getAllMotions } from "../../../motion/catalog.ts";
import { appearanceDisplayName } from "../../../config/structural-presets.ts";
import { effectiveAppearanceMix, resolveAppearanceMix } from "../../../config/appearance.ts";
import type { ChromeDensity } from "../../../config/types-appearance.ts";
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
  headerLine,
  padCol,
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
import { shellLines, shortcutLines, usageLines } from "./session-lines.ts";
import {
  MAX_CENTER_ROWS,
  MAX_RAIL_ROWS,
  deckColumns,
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



/** Map one structural chrome cell to ASCII. Anything that is not unicode box
 * drawing — spaces and empty strings from explicit borderless/minimal frames,
 * custom glyphs — passes through untouched. */
function asciiChromeCell(cell: string): string {
  if ("╭╮╰╯┌┐└┘".includes(cell)) return "+";
  if ("─━".includes(cell)) return "-";
  if ("│┃".includes(cell)) return "|";
  if ("┼╋╬┬┳╦┴┻╩├┣╠┤┫╣".includes(cell)) return "+";
  return cell;
}

/** ASCII fallback for deck chrome copy: structural separators and arrows in
 * labels and legends. User content never passes through here — only tr() copy. */
export function asciifyDeckCopy(text: string): string {
  return text
    .replaceAll("·", ".")
    .replaceAll("—", "-")
    .replaceAll("…", "...")
    .replaceAll("↑", "^")
    .replaceAll("↓", "v")
    .replaceAll("←", "<")
    .replaceAll("→", ">");
}

/** ASCII fallback for structural glyphs embedded in chrome copy: separators,
 * activity markers, meters and status marks. Width-neutral except the contract
 * success mark "ok", which columns absorb through their own truncation. */
export function asciifyDeckStructure(text: string): string {
  return asciifyDeckCopy(text)
    .replaceAll("◌", "o")
    .replaceAll("●", "*")
    .replaceAll("▸", ">")
    .replaceAll("✓", "ok")
    .replaceAll("×", "x")
    .replaceAll("█", "#")
    .replaceAll("░", "-")
    .replace(/[▏▎▍▌▋▊▉]/g, "#");
}

function asciiChromeGeometry(chrome: ReturnType<typeof resolveAppearanceMix>["chrome"]): typeof chrome {
  return {
    ...chrome,
    corners: {
      tl: asciiChromeCell(chrome.corners.tl),
      tr: asciiChromeCell(chrome.corners.tr),
      bl: asciiChromeCell(chrome.corners.bl),
      br: asciiChromeCell(chrome.corners.br),
    },
    dividers: Object.fromEntries(
      Object.entries(chrome.dividers).map(([key, value]) => [key, typeof value === "string" ? asciiChromeCell(value) : value]),
    ) as typeof chrome.dividers,
  };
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
  const appearance = resolveAppearanceMix(
    effectiveAppearanceMix(config.appearance, config.preset),
  );
  theme = wishcraftSurfaceTheme(theme, appearance.tokens);
  const chrome = appearance.glyphs.mode === "ascii" || hostAscii ? asciiChromeGeometry(appearance.chrome) : appearance.chrome;
  const ascii = appearance.glyphs.mode === "ascii" || hostAscii;
  const surfaceBackground = tokenBackgroundCode("surface", appearance.tokens);
  const raisedBackground = tokenBackgroundCode("surfaceRaised", appearance.tokens);
  const selectionBackground = tokenBackgroundCode("selection", appearance.tokens);
  const vertical = chrome.dividers.vertical;
  const border = (text: string) => theme.fg("borderMuted", text);
  const wrap = (text: string) =>
    `${border(vertical)}${truncateToWidth(text, inner, ascii ? "..." : "…", true)}${border(vertical)}`;

  const junctionColumns = chrome.dividers.cross.trim()
    ? [...(showNav ? [leftW + 1] : []), ...(showRail ? [leftW + centerW + 3] : [])]
    : [];
  const junctions = (glyph: string) => new Map(junctionColumns.map((column) => [column, glyph]));
  const [topJoin, bottomJoin] = chrome.dividers.cross === "╬" ? ["╦", "╩"]
    : chrome.dividers.cross === "╋" ? ["┳", "┻"] : ascii ? ["+", "+"] : ["┬", "┴"];

  const entrance = clamp01(anim?.entrance ?? 1);
  const sweep = clamp01(anim?.sweep ?? 1);
  const pulse = clamp01(anim?.pulse ?? 0);
  const breathe = ambientMotionAllowed ? anim?.breathe ?? 0 : 0;

  // The frame's own light: every border cell is sampled from a drifting field,
  // so the edge of the window breathes with the session instead of sitting
  // there as a grey rectangle. Colour policy still decides whether it paints.
  const auroraRamp = motionRampPalette("accent", "sep");
  const frameDrive = hearthDrive(snapshot);
  const auroraFor = (edge: "top" | "bottom"): EdgeAurora => ({
    active: ambientMotionAllowed && pulse > 0 && auroraActive(frameDrive, pulse),
    code: (position) =>
      auroraCode(auroraRamp, {
        position,
        now: visualTick,
        drive: frameDrive,
        flare: pulse,
        edge,
      }),
  });

  const header = ascii
    ? asciifyDeckStructure(headerLine(theme, snapshot, inner, breathe))
    : headerLine(theme, snapshot, inner, breathe);
  const lines: string[] = [];
  lines.push(edgeLine(theme, inner, entrance, sweep, chrome.corners.tl, chrome.corners.tr, auroraFor("top"), chrome.dividers.horizontal));
  lines.push(wrap(reveal(header, (entrance - 0.15) / 0.6, inner)));
  lines.push(edgeLine(theme, inner, entrance, 1, chrome.dividers.joinLeft ?? edgeJoin(chrome.dividers.cross, chrome.dividers.horizontal, "left"), chrome.dividers.joinRight ?? edgeJoin(chrome.dividers.cross, chrome.dividers.horizontal, "right"), auroraFor("top"), chrome.dividers.horizontal, junctions(topJoin)));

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

  // Staggered reveal: the nav column lands first, the body follows, the rail
  // settles last. Three offsets read as one motion instead of three wipes.
  const navReveal = (entrance - 0.1) / 0.5;
  const centerReveal = (entrance - 0.22) / 0.55;
  const railReveal = (entrance - 0.35) / 0.6;
  // A constant body height keeps the modal from resizing on route changes:
  // the frame is a surface, not an accordion. Routes pad into it.
  const rowCount = Math.max(nav.length, center.length, right.length, densityRows);
  const selectedNavRow = navRowForRoute(state.route, chrome.density !== "compact");
  for (let i = 0; i < rowCount; i++) {
    const navCell = reveal(padCol(nav[i] ?? "", leftW, ascii ? "..." : "…"), navReveal, leftW);
    const left = i === selectedNavRow
      ? paintSelectionCell(navCell, selectionBackground, surfaceBackground)
      : navCell;
    const sky = snapshot.skyPhase !== undefined && !center[i]
      ? theme.fg("dim", meteorRow(centerW, i, snapshot.skyPhase, 16, ascii))
      : "";
    const mid = reveal(padCol(center[i] || sky, centerW, ascii ? "..." : "…"), centerReveal, centerW);
    const railCell = reveal(padCol(right[i] ?? "", rightW, ascii ? "..." : "…"), railReveal, rightW);
    const rightCol = showRail ? `${border(vertical)} ${railCell}` : "";
    const centerCell = showNav ? ` ${mid}` : mid;
    const trailing = showRail || showNav ? " " : "";
    lines.push(wrap(showNav ? ` ${left}${border(vertical)}${centerCell}${rightCol}${trailing}` : ` ${centerCell}${rightCol}${trailing}`));
  }

  lines.push(edgeLine(theme, inner, entrance, 1, chrome.dividers.joinLeft ?? edgeJoin(chrome.dividers.cross, chrome.dividers.horizontal, "left"), chrome.dividers.joinRight ?? edgeJoin(chrome.dividers.cross, chrome.dividers.horizontal, "right"), undefined, chrome.dividers.horizontal, junctions(bottomJoin)));
  const footer = fitFooter(ascii ? asciifyDeckCopy(deckFooter(state)) : deckFooter(state), inner);
  lines.push(wrap(reveal(theme.fg("dim", truncateToWidth(footer, inner, ascii ? "..." : "…", true)), (entrance - 0.3) / 0.6, inner)));
  lines.push(edgeLine(theme, inner, entrance, 1, chrome.corners.bl, chrome.corners.br, auroraFor("bottom"), chrome.dividers.horizontal));

  // The aurora is a ring, not two rails: colour the vertical sides of every
  // wrapped row with the same drifting field, positioned by row.
  const rows = lines.length;
  const sideBorder = border(vertical);
  const sideCell = (edge: "left" | "right", position: number): string => {
    if (!ambientMotionAllowed || pulse <= 0 || !auroraActive(frameDrive, pulse)) return sideBorder;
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
