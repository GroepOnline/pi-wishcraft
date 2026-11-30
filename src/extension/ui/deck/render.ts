import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { MOTION_CATALOG } from "../../../motion/catalog.ts";
import { appearanceDisplayName } from "../../../config/structural-presets.ts";
import { config } from "../../core/state.ts";
import type { PowerlineShortcuts } from "../../core/types.ts";
import type { ComposerDraft } from "../../../motion/composer.ts";
import { tr } from "../../../i18n/index.ts";
import { BUILTIN_DECK_ROUTE_DEFS, localizedRouteDefs } from "./routes.ts";
import { configDiagnosticLines } from "./config-diagnostic-lines.ts";
import { portsLines, deckPortsOptions } from "./route-bodies.ts";
import {
  bar,
  clipKey,
  contextColor,
  field,
  formatK,
  headerLine,
  padCol,
  sectionRule,
  shortenHome,
} from "./chrome.ts";
import { rightRail } from "./rail.ts";
import type { DeckNavState, DeckRoute, DeckSessionSnapshot } from "./types.ts";
import {
  appearanceLines,
  appearanceRailPreview,
  guardrailLines,
  ideasLines,
  motionGalleryLines,
  skillsWorkbenchLines,
} from "./route-bodies.ts";

/**
 * The Deck receives a width but no viewport height, so the frame bounds its own
 * body instead of trusting the terminal: a long ideas queue or a big guardrail
 * list used to grow the box past the screen. Clipping here means every route is
 * safe regardless of terminal size.
 */
const MAX_CENTER_ROWS = 16;
const MAX_RIGHT_ROWS = 16;

/** Below this inner width the Deck drops the rail instead of colliding. */
const RAIL_MIN_INNER = 76;

function clipBody(
  lines: string[],
  maxRows: number,
  tail: (overflow: number) => string,
): string[] {
  if (lines.length <= maxRows) return lines;
  return [...lines.slice(0, maxRows), tail(lines.length - maxRows)];
}


function routeTitle(route: DeckRoute): string {
  return localizedRouteDefs().find((entry) => entry.id === route)?.label ?? "Home";
}

/** "ACTIVE ROUTE: HOME" → localised heading for the center pane. */
function routeHeading(route: DeckRoute): string {
  return tr("deck.activeRoute", "ACTIVE ROUTE: {route}", {
    route: routeTitle(route).toUpperCase(),
  });
}

export function deckFooter(state: DeckNavState): string {
  if (state.searchOpen) return `/ ${state.searchQuery}_`;
  if (state.composerOpen)
    return tr("deck.footer.composer", "←→ nudge · ↑↓ field · enter apply · esc back");
  if (state.skillWizard)
    return tr("deck.footer.wizard", "type · enter next · [ ] template · esc back");
  if (state.skillCreate)
    return tr("deck.footer.create", "type a name · enter create · esc cancel");
  // Nav column has focus: ↑↓ walks routes, → jumps back into the list.
  if (state.navMode)
    return tr("deck.footer.nav", "↑↓ route · → list · / Search · g h Home · Esc Close");
  switch (state.route) {
    case "appearance":
      return tr(
        "deck.footer.appearance",
        "↑↓ select base · enter apply · ←/tab nav · → list · / Search · Esc Close",
      );
    case "motion":
      return tr(
        "deck.footer.motion",
        "↑↓ motion · t event · e composer · enter apply · ←/tab nav · → list · Esc Close",
      );
    case "skills":
      return tr(
        "deck.footer.skills",
        "↑↓ skill · enter insert · n new · w wizard · / filter · ←/tab nav · → list · Esc Close",
      );
    case "ideas":
      return tr(
        "deck.footer.ideas",
        "↑↓ idea · enter status · / filter · ←/tab nav · → list · Esc Close",
      );
    case "ports":
      return tr(
        "deck.footer.ports",
        "↑↓ select · enter copy · r re-probe · / filter · ←/tab nav · Esc Close",
      );
    default:
      return tr(
        "deck.footer.default",
        "/ Search · g h Home · g s Signal · g i Ideas · ? Help · Esc Close",
      );
  }
}

export function renderDeckFrame(
  theme: Theme,
  width: number,
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
  shortcuts: PowerlineShortcuts,
  composer: ComposerDraft | null = null,
  tick = Date.now(),
): string[] {
  const inner = Math.max(40, width - 2);
  const border = (text: string) => theme.fg("borderMuted", text);
  const wrap = (text: string) =>
    `${border("│")}${truncateToWidth(text, inner, "…", true)}${border("│")}`;

  // Three columns need room to breathe; below this the rail would collide with
  // the center pane, so a narrow terminal gets nav + body only.
  const showRail = inner >= RAIL_MIN_INNER;
  const leftW = Math.max(14, Math.floor(inner * 0.18));
  const rightW = showRail ? Math.max(18, Math.floor(inner * 0.24)) : 0;
  const centerW = Math.max(20, inner - leftW - rightW - (showRail ? 4 : 2));

  const header = headerLine(theme, snapshot, inner);
  const lines: string[] = [];
  lines.push(border(`╭${"─".repeat(inner)}╮`));
  lines.push(wrap(header));
  lines.push(border(`├${"─".repeat(inner)}┤`));

  const nav = navLines(snapshot, state, theme, leftW, state.navMode);
  const center = clipBody(
    centerRouteBody(snapshot, state, theme, centerW, shortcuts, composer, tick),
    MAX_CENTER_ROWS,
    (overflow) => theme.fg("dim", tr("deck.moreRows", "… {n} more — ↑↓ to scroll", { n: overflow })),
  );
  const right = showRail
    ? clipBody(
        rightRail(snapshot, theme, rightW, state.route),
        MAX_RIGHT_ROWS,
        (overflow) => theme.fg("dim", tr("deck.moreHidden", "… {n} hidden", { n: overflow })),
      )
    : [];

  const rowCount = Math.max(nav.length, center.length, right.length, 8);
  for (let i = 0; i < rowCount; i++) {
    const left = padCol(nav[i] ?? "", leftW);
    const mid = padCol(center[i] ?? "", centerW);
    const rightCol = showRail ? ` ${padCol(right[i] ?? "", rightW)}` : "";
    lines.push(wrap(`${left} ${mid}${rightCol}`));
  }

  lines.push(border(`├${"─".repeat(inner)}┤`));
  const footer = deckFooter(state);
  lines.push(wrap(theme.fg("dim", truncateToWidth(footer, inner, "…", true))));
  lines.push(border(`╰${"─".repeat(inner)}╯`));
  return lines;
}

/** ~/ for the operator's home directory, so the cwd row stays short. */
function navLines(
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
  theme: Theme,
  width: number,
  focused: boolean,
): string[] {
  // Focus marker: ◉ = ↑↓ walks this column, ○ = ↑↓ moves the center list.
  // Without this the cursor appears to "go right" on ↓ while list-focused.
  const header = focused
    ? theme.fg(
        "accent",
        theme.bold(`◉ ${tr("deck.nav", "NAVIGATION")}`),
      )
    : theme.fg("muted", `○ ${tr("deck.nav", "NAVIGATION")}`);
  const lines: string[] = [header];
  for (const route of localizedRouteDefs()) {
    // One breath between "what the session holds" and "how it looks".
    if (route.id === "appearance") lines.push("");
    const active = route.id === state.route;
    const marker = theme.fg(active ? "accent" : "dim", active ? "◉" : "◇");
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

function centerRouteBody(
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
  theme: Theme,
  width: number,
  shortcuts: PowerlineShortcuts,
  composer: ComposerDraft | null = null,
  tick = Date.now(),
): string[] {
  const listFocused =
    !state.navMode && !state.searchOpen && !state.composerOpen;
  const title = listFocused
    ? theme.fg("accent", theme.bold(`◉ ${routeHeading(state.route)}`))
    : theme.fg("muted", `○ ${routeHeading(state.route)}`);
  const body: string[] = [title, ""];
  switch (state.route) {
    case "home": {
      body.push(sectionRule(theme, tr("deck.home.currentSession", "CURRENT SESSION"), width));
      const barWidth = Math.max(6, Math.min(16, width - 26));
      const tone = contextColor(snapshot.contextPercent);
      body.push(
        field(
          theme,
          tr("deck.home.context", "context"),
          `${theme.fg(tone, `${snapshot.contextPercent}%`)} ${theme.fg(tone, bar(snapshot.contextPercent, barWidth))} ${theme.fg("dim", `${formatK(snapshot.contextTokens)} / ${formatK(snapshot.contextWindow)}`)}`,
          width,
        ),
      );
      body.push(
        field(
          theme,
          tr("deck.home.base", "base"),
          `${appearanceDisplayName(snapshot.appearanceBase)} ${theme.fg("dim", "·")} ${snapshot.signalMotion} ${theme.fg("dim", "·")} ${snapshot.motionLevel}`,
          width,
        ),
      );
      body.push("");
      // Right-now state: everything an operator glances at before deciding
      // what to do next, one aligned row per concern.
      body.push(sectionRule(theme, tr("deck.home.rightNow", "RIGHT NOW"), width));
      body.push(
        field(
          theme,
          tr("deck.home.workload", "ideas"),
          `${snapshot.ideaCount} ${theme.fg("muted", "· queue")} ${snapshot.queueCount}`,
          width,
        ),
      );
      body.push(
        field(
          theme,
          tr("deck.home.bash", "bash"),
          `${snapshot.bashModeActive ? tr("common.on", "on") : theme.fg("muted", tr("common.off", "off"))} ${theme.fg("muted", `· ${tr("deck.home.policy", "policy")}`)} ${
            snapshot.policyEnabled
              ? `${tr("common.on", "on")} ${theme.fg("muted", `(${snapshot.policyRuleCount})`)}`
              : theme.fg("warning", tr("common.off", "off"))
          }`,
          width,
        ),
      );
      body.push(
        field(
          theme,
          tr("deck.home.shell", "shell"),
          snapshot.shellName ?? theme.fg("dim", tr("deck.home.shellIdle", "not started")),
          width,
        ),
      );
      body.push("");
      body.push(sectionRule(theme, tr("deck.home.nextIntent", "NEXT INTENT"), width));
      body.push(
        theme.fg(
          "text",
          truncateToWidth(
            snapshot.nextIntent ?? tr("deck.home.noIntent", "No queued intent"),
            width,
            "…",
            true,
          ),
        ),
      );
      body.push("");
      body.push(sectionRule(theme, tr("deck.home.quickKeys", "QUICK KEYS"), width));
      body.push(
        field(
          theme,
          shortcuts.menu ?? "alt+p",
          `${tr("deck.home.keyDeck", "deck")} ${theme.fg("muted", "·")} ${shortcuts.ideaCapture ?? "#"} ${tr("deck.home.keyIdea", "idea")} ${theme.fg("muted", "·")} ${shortcuts.info ?? "alt+i"} ${tr("deck.home.keyInfo", "info")}`,
          width,
        ),
      );
      break;
    }
    case "signal":
      body.push("THREE LANES");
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
    case "shell": {
      body.push(sectionRule(theme, tr("deck.shell.mode", "BASH MODE"), width));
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
      body.push(sectionRule(theme, tr("deck.shell.keys", "KEYS"), width));
      body.push(field(theme, "!", tr("deck.home.keyBash", "bash command"), width, 12));
      body.push(field(theme, "/bash-mode", tr("deck.shell.toggle", "toggle the session"), width, 12));
      break;
    }
    case "usage": {
      const tone = contextColor(snapshot.contextPercent);
      const barWidth = Math.max(6, Math.min(16, width - 26));
      body.push(sectionRule(theme, tr("deck.usage.context", "CONTEXT"), width));
      body.push(
        field(
          theme,
          tr("deck.usage.used", "used"),
          `${theme.fg(tone, `${snapshot.contextPercent}%`)} ${theme.fg(tone, bar(snapshot.contextPercent, barWidth))} ${theme.fg("muted", `${formatK(snapshot.contextTokens)} / ${formatK(snapshot.contextWindow)}`)}`,
          width,
        ),
      );
      body.push("");
      body.push(sectionRule(theme, tr("deck.usage.tokens", "TOKENS"), width));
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
      break;
    }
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
    case "shortcuts": {
      body.push(sectionRule(theme, tr("deck.keys.powerline", "POWERLINE"), width));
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
      body.push(sectionRule(theme, tr("deck.keys.operator", "OPERATOR"), width));
      const operator: Array<[string, string]> = [
        [shortcuts.ideaCapture ?? "#", tr("deck.home.keyIdea", "idea")],
        ["!", tr("deck.home.keyBash", "bash command")],
        ["g h · g s · g i", tr("deck.keys.jumps", "jump to Home · Signal · Ideas")],
        ["/ · ? · esc", tr("deck.keys.deck", "search · help · close")],
      ];
      for (const [key, label] of operator) body.push(field(theme, key, label, width, 18));
      break;
    }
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
