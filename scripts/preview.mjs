#!/usr/bin/env node
/**
 * Contributor-only live motion lab for the terminal-native Wishcraft surfaces.
 * This is a test harness for the Pi extension, not a website or a production
 * runtime.
 *
 * The previous preview served one frozen frame per surface, which made motion
 * impossible to judge or QA. This serves time-indexed *reels* rendered by the
 * real renderers on a virtual clock (no wall-clock sampling, no randomness),
 * and plays them back in the browser. What you see is what the terminal paints:
 * the same `renderActivity`, `renderStatusLineV2` and `renderDeckFrame` paths.
 *
 *   bun run preview                 # 30 FPS, 5s loops
 *   bun run preview -- --fps=60     # hotter reels
 *   WISHCRAFT_PREVIEW_PORT=43147 bun run preview
 */
import http from "node:http";
import { renderDeckFrame } from "../src/extension/ui/deck/render.ts";
import { DECK_ROUTES } from "../src/extension/ui/deck/types.ts";
import {
  createDeckAnim,
  deckAnimFrame,
  noteDeckInput,
  noteDeckRoute,
} from "../src/extension/ui/deck/anim.ts";
import { DEFAULT_SHORTCUTS } from "../src/extension/core/constants.ts";
import { MOTION_CATALOG } from "../src/motion/catalog.ts";
import { previewStrip } from "../src/motion/gallery.ts";
import { getStructuralPreset, STRUCTURAL_PRESET_NAMES } from "../src/config/structural-presets.ts";
import { PRESETS } from "../src/config/presets.ts";
import { createSignalRuntime } from "../src/signal/controller.ts";
import { renderStatusLineV2 } from "../src/render/v2-entry.ts";
import { WelcomeHeader } from "../src/welcome/banner.ts";

// The lab shows colour regardless of the shell's NO_COLOR: the whole point is
// to inspect the truecolor motion path. Set before any render call.
process.env.NO_COLOR = "";

const PORT = Number(process.env.WISHCRAFT_PREVIEW_PORT ?? 43147);
const DECK_WIDTH = 100;
const STATUS_WIDTH = 118;

const snapshot = {
  modelLabel: "GPT-5.6",
  branchLabel: "main",
  contextPercent: 47,
  contextTokens: 94000,
  contextWindow: 200000,
  signalActivity: "streaming",
  signalMotion: "ember-relay",
  queueCount: 1,
  ideaCount: 3,
  skillsTotal: 12,
  skillsWarnings: 1,
  skillsFlagged: 1,
  policyEnabled: true,
  policyRuleCount: 2,
  shellName: "bash",
  shellCwd: "/home/joep/Code/GroepOnline/pi-wishcraft/repo",
  shellRunning: false,
  bashModeActive: false,
  appearanceBase: "lanternwake",
  recentActivity: ["read_file", "ember-relay"],
  nextIntent: "Ship the Motion Gallery",
  motionLevel: "full",
  policySummary: "motion full",
  cinema: { beats: [], turnBase: 0 },
  usage: { input: 182000, output: 41000, cacheRead: 90000, cost: 1.42 },
  tps: {
    outRate: 64,
    inRate: 2100,
    spark: [0.2, 0.3, 0.5, 0.4, 0.7, 0.9, 0.6, 0.8, 1, 0.7, 0.9, 0.5],
    ttftMs: 420,
  },
  skills: [
    { name: "wishcraft-tui", category: "project", status: "ok", description: "TUI design skill", usage: 4 },
    { name: "review", category: "global", status: "warn", description: "Review checklist", usage: 0 },
  ],
  ideas: [{ text: "Animated Signal on the existing powerline", reviewStatus: "in-progress" }],
  guardrailRules: [{ action: "deny", tool: "bash", reason: "destructive rm" }],
};

const nav = {
  route: "home",
  selectedNav: 0,
  searchOpen: false,
  searchQuery: "",
  pendingJump: null,
  selectedAppearance: 0,
  selectedMotion: 0,
  selectedSkill: 0,
  selectedIdea: 0,
  selectedCinema: 0,
  cinemaAnchorAt: null,
  composerOpen: false,
  composerField: 0,
  assignEvent: "streaming",
  skillCreate: false,
  skillCreateName: "",
};

// Pi theme tokens that Wishcraft presets reference by name. The preview has no
// terminal to ask, so it resolves them against one dark baseline; hex tokens
// from the preset are used verbatim.
const NAMED_TOKENS = {
  text: "#e2e8f0",
  muted: "#94a3b8",
  dim: "#64748b",
  accent: "#fbbf24",
  warning: "#fb923c",
  error: "#f87171",
  success: "#4ade80",
  background: "#0f172a",
  borderMuted: "#334155",
  borderAccent: "#f59e0b",
};

function colorHex(value) {
  if (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)) return value;
  return NAMED_TOKENS[value] ?? NAMED_TOKENS.text;
}

/** Deck roles → preset tokens, so the preview shows the real palette. */
function previewTheme(baseName) {
  const name = STRUCTURAL_PRESET_NAMES.includes(baseName) ? baseName : "lanternwake";
  const tokens = getStructuralPreset(name).tokens ?? {};
  const role = {
    accent: tokens.primary ?? tokens.accent,
    text: tokens.text,
    muted: tokens.textMuted,
    dim: tokens.motionDim,
    warning: tokens.warning,
    error: tokens.error,
    success: tokens.success,
  };
  const ansiFor = (color) => {
    const hex = colorHex(role[color] ?? tokens[color] ?? color);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return `\x1b[38;2;${r};${g};${b}m`;
  };
  return {
    baseName: name,
    fg: (color, text) => `${ansiFor(color)}${text}\x1b[0m`,
    bold: (text) => `\x1b[1m${text}\x1b[22m`,
    inverse: (text) => `\x1b[7m${text}\x1b[27m`,
  };
}

/** xterm-256 code → rgb triple, so 256-colour chrome renders faithfully. */
function ansi256(code) {
  if (code >= 232) {
    const v = 8 + (code - 232) * 10;
    return [v, v, v];
  }
  if (code >= 16) {
    const c = code - 16;
    const step = [0, 95, 135, 175, 215, 255];
    return [step[Math.floor(c / 36)], step[Math.floor((c % 36) / 6)], step[c % 6]];
  }
  return [200, 200, 200];
}

/** ANSI SGR → spans, so the browser shows what the terminal shows. */
function ansiToHtml(text) {
  const escape = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  let html = "";
  let activeStyle = "";
  let fg = null;
  let bg = null;
  let bold = false;
  let inverse = false;
  const syncStyle = () => {
    const next = [
      fg ? `color:rgb(${fg[0]},${fg[1]},${fg[2]})` : "",
      bg ? `background:rgb(${bg[0]},${bg[1]},${bg[2]})` : "",
      bold ? "font-weight:600" : "",
      inverse ? "filter:invert(1)" : "",
    ].filter(Boolean).join(";");
    if (next === activeStyle) return;
    if (activeStyle) html += "</span>";
    if (next) html += `<span style="${next}">`;
    activeStyle = next;
  };
  for (const part of text.split(/(\x1b\[[0-9;]*m)/)) {
    if (!part) continue;
    if (!part.startsWith("\x1b[")) {
      html += escape(part);
      continue;
    }
    const raw = part.slice(2, -1);
    const codes = raw === "" ? [0] : raw.split(";").map((value) => value === "" ? 0 : Number(value));
    for (let index = 0; index < codes.length; index++) {
      const code = codes[index];
      if (code === 0) {
        fg = null;
        bg = null;
        bold = false;
        inverse = false;
      } else if (code === 1) bold = true;
      else if (code === 22) bold = false;
      else if (code === 7) inverse = true;
      else if (code === 27) inverse = false;
      else if (code === 39) fg = null;
      else if (code === 49) bg = null;
      else if ((code === 38 || code === 48) && codes[index + 1] === 2) {
        if (index + 4 >= codes.length) break;
        const rgb = [codes[index + 2], codes[index + 3], codes[index + 4]];
        if (code === 38) fg = rgb;
        else bg = rgb;
        index += 4;
      } else if ((code === 38 || code === 48) && codes[index + 1] === 5) {
        if (index + 2 >= codes.length) break;
        const rgb = ansi256(codes[index + 2]);
        if (code === 38) fg = rgb;
        else bg = rgb;
        index += 2;
      }
    }
    syncStyle();
  }
  if (activeStyle) html += "</span>";
  return html;
}

function segmentContext(preset, theme) {
  return {
    model: { id: "gpt-5.6", name: "GPT-5.6", reasoning: true, contextWindow: 200000 },
    thinkingLevel: "high",
    sessionId: "session",
    sessionName: "craft pass",
    cwd: "/workspace/pi-wishcraft",
    usageStats: { input: 182000, output: 41000, cacheRead: 90000, cacheWrite: 0, cost: 1.42, subagentCost: 0 },
    lastRequestCache: { cacheRead: 90000, cacheWrite: 0, input: 92000 },
    contextTokens: 94000,
    contextPercent: 47,
    contextApproximate: false,
    contextWindow: 200000,
    autoCompactEnabled: true,
    customCompactionEnabled: false,
    usingSubscription: false,
    queueSummary: { queueCount: 2, ideaCount: 3, blockedCount: 0, compacting: false, leadingText: null, leadingIntent: null, leadingStatus: null },
    sessionStartTime: Date.now() - 3720000,
    shellModeActive: false,
    shellRunning: false,
    shellName: null,
    shellCwd: null,
    git: { branch: "feat/motion-core", dirty: true },
    extensionStatuses: new Map(),
    hiddenExtensionStatusKeys: new Set(),
    customItemsById: new Map(),
    effectiveCustomItems: [],
    options: preset.segmentOptions ?? {},
    segmentLabels: new Map(),
    tokenBudget: { dailyLimit: null, dailyUsed: 0 },
    theme,
    colors: preset.colors ?? {},
  };
}

/** Rail beat sheet for the Signal reel: the transitions an operator sees most. */
const SIGNAL_BEATS = [
  { at: 0, event: "streaming", motion: "ember-relay", activity: "streaming", interval: 62, active: true },
  { at: 1500, event: "thinking", motion: "ember-relay", activity: "thinking", interval: 62, active: true },
  { at: 2400, event: "tool.start", motion: "heat-relay", activity: "running command", interval: 55, active: true },
  { at: 3300, event: "compact", motion: "bar", activity: "compacting", interval: 100, active: true },
  { at: 3900, event: "success", motion: "rune-bloom", activity: "done", interval: 70, active: true },
  { at: 4600, event: "idle", motion: "wisp", activity: "ready", interval: 290, active: false },
];

function beatAt(t) {
  let current = SIGNAL_BEATS[0];
  for (const beat of SIGNAL_BEATS) if (t >= beat.at) current = beat;
  return current;
}

function signalFrame(t, baseName, statusWidth = STATUS_WIDTH) {
  const beat = beatAt(t);
  const signal = createSignalRuntime(0);
  signal.event = beat.event;
  signal.motionId = beat.motion;
  signal.activity = beat.activity;
  signal.active = beat.active;
  signal.idleAnimated = !beat.active;
  const sinceBeat = t - beat.at;
  const tick = Math.floor(sinceBeat / beat.interval);
  signal.tick = tick;
  // The rail interpolates (now − lastTickAt) / interval, so the anchor has to
  // live on the same virtual clock the frame is rendered at.
  signal.lastTickAt = beat.at + tick * beat.interval;
  signal.startedAt = beat.at;
  const preset = PRESETS[baseName] ?? PRESETS.default ?? Object.values(PRESETS)[0];
  const theme = previewTheme(baseName);
  const line = renderStatusLineV2(segmentContext(preset, theme), preset, signal, statusWidth, {
    separatorStyle: preset.separator,
    signal: getStructuralPreset(baseName).signal,
    ascii: false,
    now: t,
  });
  return [line.topContent, line.secondaryContent].filter(Boolean).join("\n");
}

/** Deck beat sheet: open, three route changes, one keypress pulse. */
const DECK_BEATS = [
  { at: 900, route: "motion" },
  { at: 2300, route: "skills" },
  { at: 3300, route: "home" },
  { at: 3900, input: true },
];

function deckFrame(t, theme, deckWidth = DECK_WIDTH) {
  let anim = createDeckAnim(0, "home");
  for (const beat of DECK_BEATS) {
    if (t < beat.at) continue;
    anim = beat.input ? noteDeckInput(anim, beat.at) : noteDeckRoute(anim, beat.route, beat.at);
  }
  const state = { ...nav, route: anim.route, selectedNav: DECK_ROUTES.indexOf(anim.route) };
  const lines = renderDeckFrame(
    theme,
    deckWidth,
    snapshot,
    state,
    DEFAULT_SHORTCUTS,
    null,
    t,
    deckAnimFrame(anim, t),
  );
  return lines.join("\n");
}

/** Cinema reel: a recorded session, scrubbed from the first beat to the live edge.
 * Relative beat times are offset onto a realistic wall clock so the lab's
 * captions show session times, not 1970. */
const CINEMA_EPOCH = Date.UTC(2026, 11, 4, 12, 4, 0);
const CINEMA_BEATS = [
  { at: 400, kind: "turn", label: "turn 1", intensity: 0.3 },
  { at: 900, kind: "tool", label: "tool read_file", intensity: 0.9 },
  { at: 1400, kind: "stream", label: "streaming burst", intensity: 0.55 },
  { at: 1900, kind: "tool", label: "tool grep_pattern", intensity: 0.9 },
  { at: 2500, kind: "motion", label: "blocked", intensity: 0.9 },
  { at: 3200, kind: "tool", label: "tool edit", intensity: 0.45 },
  { at: 3900, kind: "motion", label: "turn complete", intensity: 0.5 },
  { at: 4600, kind: "turn", label: "turn 2", intensity: 0.3 },
  { at: 5200, kind: "tool", label: "tool bash", intensity: 0.9 },
  { at: 5900, kind: "motion", label: "compacting", intensity: 0.75 },
];

function cinemaFrame(t, theme, spanMs, deckWidth = DECK_WIDTH) {
  // Map the generated frame span onto the beats; the final generated frame is
  // the live edge rather than an unreachable one-frame remainder.
  const index = Math.min(
    CINEMA_BEATS.length - 1,
    spanMs <= 0 ? 0 : Math.floor((t / spanMs) * CINEMA_BEATS.length),
  );
  const beats = CINEMA_BEATS.map((beat) => ({ ...beat, at: CINEMA_EPOCH + beat.at }));
  const state = {
    ...nav,
    route: "cinema",
    selectedNav: DECK_ROUTES.indexOf("cinema"),
    selectedCinema: index,
    cinemaAnchorAt: beats[index].at,
  };
  const live = { ...snapshot, cinema: { beats, turnBase: 0 } };
  return renderDeckFrame(theme, deckWidth, live, state, DEFAULT_SHORTCUTS, null, t).join("\n");
}

/** Hearth reel: the same route with a throughput sweep, so the fire answers. */
function hearthFrame(t, theme, deckWidth = DECK_WIDTH) {
  const outRate = Math.round(70 * (0.5 + 0.5 * Math.sin(t / 1000)));
  const state = { ...nav, route: "hearth", selectedNav: DECK_ROUTES.indexOf("hearth") };
  const live = {
    ...snapshot,
    tps: { ...snapshot.tps, outRate, inRate: Math.round(outRate / 3) },
  };
  return renderDeckFrame(theme, deckWidth, live, state, DEFAULT_SHORTCUTS, null, t).join("\n");
}

function routeStill(route, theme, deckWidth = DECK_WIDTH) {
  const state = { ...nav, route, selectedNav: DECK_ROUTES.indexOf(route) };
  return renderDeckFrame(theme, deckWidth, snapshot, state, DEFAULT_SHORTCUTS, null, 620).join("\n");
}

function welcomeStill(width = 96) {
  const header = new WelcomeHeader(
    "GPT-5.6",
    "openai",
    [
      { name: "craft pass on the deck", timeAgo: "12m ago" },
      { name: "signal motion sweep", timeAgo: "2h ago" },
      { name: "release 1.34.0", timeAgo: "yesterday" },
    ],
    { contextFiles: 3, extensions: 6, skills: 42, promptTemplates: 4 },
    9400,
    2,
    true,
    [
      "Motion: the rail paints on a wall-clock phase at 30 FPS",
      "Deck: entrance, route sweep and focus pulse",
      "Gallery: previews run the real wake geometry",
    ],
    "Make the Deck worth opening",
  );
  header.setArt("lantern", false);
  return header.render(width).join("\n");
}

function buildReels({ fps, seconds, baseName, width = DECK_WIDTH }) {
  const deckWidth = width;
  const statusWidth = width;
  const galleryWidth = Math.max(18, Math.round(width * 0.3));
  // Resolve the preset once: an unknown `?base=` name has to fall back here,
  // before any renderer reaches `getStructuralPreset` with it.
  const theme = previewTheme(baseName);
  const preset = theme.baseName;
  const count = Math.max(1, Math.round(fps * seconds));
  const step = 1000 / fps;
  const signal = [];
  const deck = [];
  for (let i = 0; i < count; i++) {
    const t = i * step;
    signal.push(ansiToHtml(signalFrame(t, preset, statusWidth)));
    deck.push(ansiToHtml(deckFrame(t, theme, deckWidth)));
  }
  // Gallery: every catalog motion on the shared virtual clock. Frame motions
  // advance by their authored interval; generator geometry is continuous.
  const gallery = [];
  const galleryFrames = Math.min(count, 90);
  for (let i = 0; i < galleryFrames; i++) {
    const t = i * step;
    const rows = MOTION_CATALOG.map((def) => {
      const interval = def.generator?.intervalMs ?? 100;
      const tick = t / interval;
      const strip = previewStrip(def, tick, galleryWidth, false);
      return `${def.name.padEnd(20)} ${strip}`;
    });
    gallery.push(ansiToHtml(rows.join("\n")));
  }
  const hearth = [];
  for (let i = 0; i < count; i++) hearth.push(ansiToHtml(hearthFrame(i * step, theme, deckWidth)));
  const cinema = [];
  for (let i = 0; i < count; i++) cinema.push(ansiToHtml(cinemaFrame(i * step, theme, (count - 1) * step, deckWidth)));
  const routes = DECK_ROUTES.map((route) => ({ route, html: ansiToHtml(routeStill(route, theme, deckWidth)) }));
  return {
    fps,
    seconds,
    base: theme.baseName,
    signal,
    deck,
    hearth,
    cinema,
    gallery,
    routes,
    welcome: ansiToHtml(welcomeStill(deckWidth)),
    width: deckWidth,
  };
}

function htmlPage(reels) {
  const json = JSON.stringify(reels).replace(/<\/script/gi, "<\\/script");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<script>
  // Narrow devices cannot make a 100-column terminal readable. Re-request the
  // same lab at a terminal width that fits before first paint.
  (() => {
    const params = new URLSearchParams(location.search);
    if (params.has("width")) return;
    const width = innerWidth < 520 ? 56 : innerWidth < 760 ? 72 : 0;
    if (!width) return;
    params.set("width", String(width));
    location.replace(location.pathname + "?" + params.toString());
  })();
</script>
<title>Wishcraft motion lab</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  html, body { overflow-x: hidden; }
  body {
    margin: 0; padding: clamp(10px, 3vw, 24px);
    background: #0b0f19; color: #cbd5e1;
    font: 13px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  h1 { font-size: 14px; letter-spacing: .14em; text-transform: uppercase; color: #94a3b8; margin: 0 0 4px; font-weight: 600; }
  p.sub { margin: 0 0 18px; color: #64748b; }
  nav { display: flex; gap: 6px; margin-bottom: 14px; flex-wrap: wrap; }
  button {
    background: #111827; color: #cbd5e1; border: 1px solid #1f2937;
    border-radius: 6px; padding: 6px 12px; font: inherit; cursor: pointer;
  }
  button[aria-selected="true"] { border-color: #f59e0b; color: #fde68a; }
  .bar { display: flex; gap: 10px; align-items: center; margin-bottom: 12px; flex-wrap: wrap; color: #64748b; }
  .screen { background: #0f172a; border: 1px solid #1f2937; border-radius: 10px; padding: 14px 16px; overflow: hidden; }
  pre { margin: 0; white-space: pre; line-height: 1.2; font-size: 12.5px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(460px, 100%), 1fr)); gap: 12px; }
  .card { background: #0f172a; border: 1px solid #1f2937; border-radius: 10px; padding: 10px 12px; overflow: hidden; }
  .terminal-fit { position: relative; overflow: visible; }
  .terminal-fit pre { transform-origin: top left; display: inline-block; }
  .card h2 { font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: #64748b; margin: 0 0 6px; }
  input[type=range] { width: 240px; accent-color: #f59e0b; }
  .hint { color: #475569; margin-top: 14px; }
</style>
</head>
<body>
<h1>Wishcraft motion lab</h1>
<p class="sub">Real renderers on a virtual clock · preset <strong id="base"></strong> · <span id="fps"></span> FPS · static reels, no terminal required</p>
<nav id="tabs"></nav>
<div class="bar">
  <button id="play">Pause</button>
  <input id="scrub" type="range" min="0" max="100" value="0" />
  <span id="clock">0.00s</span>
</div>
<section class="screen" id="screen"><div class="terminal-fit" id="fit"><pre id="frame"></pre></div></section>
<section class="grid" id="routes" hidden></section>
<script type="application/json" id="reels">${json}</script>
<script>
  const reels = JSON.parse(document.getElementById("reels").textContent);
  const tabs = ["signal", "deck", "hearth", "cinema", "gallery", "welcome", "routes"];
  const labels = {
    signal: "Signal rail",
    deck: "Deck · transitions",
    hearth: "Hearth · live fire",
    cinema: "Cinema · session reel",
    gallery: "Motion gallery",
    welcome: "Welcome frame",
    routes: "Deck routes",
  };
  const state = { tab: "signal", playing: true, index: 0, last: performance.now() };
  const frameEl = document.getElementById("frame");
  const fitEl = document.getElementById("fit");
  const screenEl = document.getElementById("screen");
  const routesEl = document.getElementById("routes");
  const scrub = document.getElementById("scrub");
  const clockEl = document.getElementById("clock");
  document.getElementById("base").textContent = reels.base;
  document.getElementById("fps").textContent = reels.fps;

  const tabNav = document.getElementById("tabs");
  tabs.forEach((tab) => {
    const b = document.createElement("button");
    b.textContent = labels[tab];
    b.onclick = () => { state.tab = tab; state.index = 0; syncTabs(); };
    b.dataset.tab = tab;
    tabNav.appendChild(b);
  });
  function syncTabs() {
    for (const b of tabNav.children) b.setAttribute("aria-selected", String(b.dataset.tab === state.tab));
    const routes = state.tab === "routes";
    screenEl.hidden = routes;
    routesEl.hidden = !routes;
    if (routes) {
      routesEl.innerHTML = "";
      for (const entry of reels.routes) {
        const card = document.createElement("div");
        card.className = "card";
        card.innerHTML = '<h2>' + entry.route + '</h2><div class="terminal-fit"><pre>' + entry.html + '</pre></div>';
        routesEl.appendChild(card);
      }
    }
    draw();
  }
  function currentReel() {
    if (state.tab === "deck") return reels.deck;
    if (state.tab === "hearth") return reels.hearth;
    if (state.tab === "cinema") return reels.cinema;
    if (state.tab === "gallery") return reels.gallery;
    // The welcome frame is a still: one entry keeps the same player running.
    if (state.tab === "welcome") return [reels.welcome];
    return reels.signal;
  }
  function fitTerminal(pre, box, availableWidth) {
    pre.style.transform = "";
    const width = Math.max(1, pre.scrollWidth);
    const height = Math.max(1, pre.scrollHeight);
    const scale = Math.min(1, availableWidth / width);
    pre.style.transform = "scale(" + scale + ")";
    box.style.width = Math.ceil(width * scale) + "px";
    box.style.height = Math.ceil(height * scale) + "px";
  }
  function draw() {
    if (state.tab === "routes") {
      for (const card of routesEl.children) {
        const box = card.querySelector(".terminal-fit");
        fitTerminal(box.querySelector("pre"), box, Math.max(120, card.clientWidth - 24));
      }
      return;
    }
    const reel = currentReel();
    state.index = ((state.index % reel.length) + reel.length) % reel.length;
    frameEl.innerHTML = reel[state.index];
    fitTerminal(frameEl, fitEl, Math.max(120, screenEl.clientWidth - 32));
    scrub.value = String(Math.round((state.index / reel.length) * 100));
    clockEl.textContent = (state.index / reels.fps).toFixed(2) + "s";
  }
  document.getElementById("play").onclick = (event) => {
    state.playing = !state.playing;
    event.target.textContent = state.playing ? "Pause" : "Play";
    state.last = performance.now();
  };
  scrub.oninput = () => {
    const reel = currentReel();
    state.index = Math.round((Number(scrub.value) / 100) * (reel.length - 1));
    draw();
  };
  addEventListener("keydown", (event) => {
    if (event.code === "Space") { event.preventDefault(); document.getElementById("play").click(); }
    if (event.code === "ArrowRight") { state.index += 1; draw(); }
    if (event.code === "ArrowLeft") { state.index -= 1; draw(); }
  });
  function loop(now) {
    const step = 1000 / reels.fps;
    if (state.playing && now - state.last >= step) {
      state.index += Math.max(1, Math.floor((now - state.last) / step));
      state.last = now;
      if (state.tab !== "routes") draw();
    }
    requestAnimationFrame(loop);
  }
  addEventListener("resize", () => draw());
  syncTabs();
  requestAnimationFrame(loop);
</script>
<p class="hint">Space pause · ←/→ step · the deck reels run open → motion → skills → home → keypress, so the entrance, route sweep and focus pulse are all visible. The cinema reel scrubs a recorded session from its first beat to the live edge.</p>
</body>
</html>`;
}

/** A query number, clamped to the lab's supported range. A non-numeric or
 * absent value falls back: `?fps=high` must not produce NaN reels. */
function queryNumber(url, key, fallback, min, max) {
  const raw = url.searchParams.get(key);
  if (raw === null || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

const cliFps = (() => {
  const arg = process.argv.find((value) => value.startsWith("--fps="));
  const value = arg === undefined ? NaN : Number(arg.slice(6));
  return Number.isFinite(value) ? Math.max(6, Math.min(60, value)) : 30;
})();

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  if (url.pathname === "/health") {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    res.end("ok");
    return;
  }
  if (url.pathname !== "/") {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  const fps = queryNumber(url, "fps", cliFps, 6, 60);
  const seconds = queryNumber(url, "seconds", 5, 1, 20);
  const baseName = url.searchParams.get("base") ?? "lanternwake";
  const width = queryNumber(url, "width", DECK_WIDTH, 44, DECK_WIDTH);
  const html = htmlPage(buildReels({ fps, seconds, baseName, width }));
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(html);
});

server.listen(PORT, () => {
  console.log(`Wishcraft motion lab: http://localhost:${PORT}/`);
});
