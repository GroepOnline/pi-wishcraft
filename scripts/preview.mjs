#!/usr/bin/env node
/**
 * Contributor-only live preview of the terminal-native Wishcraft Deck / Signal
 * renderers. This is a test harness for the Pi extension, not a website or
 * production runtime.
 */
import http from "node:http";
import { renderDeckFrame } from "../src/extension/ui/deck/render.ts";
import { DECK_ROUTES } from "../src/extension/ui/deck/types.ts";
import { DEFAULT_SHORTCUTS } from "../src/extension/core/constants.ts";
import { MOTION_CATALOG } from "../src/motion/catalog.ts";
import { previewStrip } from "../src/motion/gallery.ts";
import { draftFromMotion, composerPreview } from "../src/motion/composer.ts";
import { getStructuralPreset, STRUCTURAL_PRESET_NAMES } from "../src/config/structural-presets.ts";
import { PRESETS } from "../src/config/presets.ts";
import { createSignalRuntime } from "../src/signal/controller.ts";
import { renderStatusLineV2 } from "../src/render/v2-entry.ts";
import { WelcomeHeader } from "../src/welcome/banner.ts";

const PORT = Number(process.env.WISHCRAFT_PREVIEW_PORT ?? 43147);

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
  usage: { input: 182000, output: 41000, cacheRead: 90000, cost: 1.42 },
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
  let open = 0;
  for (const part of text.split(/(\x1b\[[0-9;]*m)/)) {
    if (!part) continue;
    if (part.startsWith("\x1b[")) {
      const codes = part.slice(2, -1).split(";").filter(Boolean).map(Number);
      if (codes.includes(0) || codes.includes(22)) {
        html += "</span>".repeat(open);
        open = 0;
      } else {
        const triple =
          codes[0] === 38 && codes[1] === 2
            ? [codes[2], codes[3], codes[4]]
            : codes[0] === 38 && codes[1] === 5
              ? ansi256(codes[2])
              : null;
        const rgb = triple ? `color:rgb(${triple[0]},${triple[1]},${triple[2]})` : "";
        const weight = codes[0] === 1 ? "font-weight:600" : "";
        html += `<span style="${rgb};${weight}">`;
        open += 1;
      }
    } else {
      html += escape(part);
    }
  }
  return html + "</span>".repeat(open);
}

function frame(route, extras = {}, tick = Date.now(), theme = previewTheme()) {
  const state = {
    ...nav,
    route,
    selectedNav: DECK_ROUTES.indexOf(route),
    ...extras,
  };
  const ember = MOTION_CATALOG.find((motion) => motion.id === "ember-relay");
  const composer = extras.composerOpen && ember ? draftFromMotion(ember, "streaming") : null;
  return renderDeckFrame(theme, 100, snapshot, state, DEFAULT_SHORTCUTS, composer, tick).join("\n");
}

function statusLine(baseName, width = 120) {
  const signal = createSignalRuntime(0);
  signal.activity = "streaming";
  signal.event = "user.prompt";
  signal.active = true;
  signal.tick = 3;
  const preset = PRESETS[baseName] ?? PRESETS.default ?? Object.values(PRESETS)[0];
  const theme = previewTheme(baseName);
  const ctx = {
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
    git: { branch: "feat/craft", dirty: true },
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
  return renderStatusLineV2(ctx, preset, signal, width, {
    separatorStyle: preset.separator,
    signal: getStructuralPreset(baseName).signal,
    ascii: false,
  });
}

function welcomeFrame() {
  const header = new WelcomeHeader(
    "GPT-5.6",
    "openai",
    [
      { name: "craft pass on the deck", timeAgo: "12m ago" },
      { name: "signal motion sweep", timeAgo: "2h ago" },
      { name: "release 1.28.0", timeAgo: "yesterday" },
    ],
    { contextFiles: 3, extensions: 6, skills: 42, promptTemplates: 4 },
    9400,
    2,
    true,
    [
      "Deck: right rail now tracks the active route",
      "Signal: keyword paint stays on the cached rows",
      "Skills: doctor table keeps duplicate names apart",
    ],
    "Make the Deck worth opening",
  );
  header.setArt("lantern", false);
  return header.render(120).join("\n");
}

function htmlPage(tick, theme) {
  const routes = DECK_ROUTES.map((route) => {
    const body = ansiToHtml(frame(route, {}, tick, theme));
    return `<section id="${route}"><h2>${route}</h2><pre>${body}</pre></section>`;
  }).join("\n");
  const gallery = ansiToHtml(previewStrip(MOTION_CATALOG[0], Math.floor(tick / 90), 36));
  const composer = ansiToHtml(composerPreview(draftFromMotion(MOTION_CATALOG[0]), Math.floor(tick / 90), 36));
  const composerDeck = ansiToHtml(frame("motion", { composerOpen: true }, tick, theme));
  const skillCreate = ansiToHtml(frame("skills", { skillCreate: true, skillCreateName: "lantern" }, tick, theme));
  const signal = statusLine(theme.baseName, 120);
  const status = `<pre>${ansiToHtml(signal.topContent)}</pre>`;
  const welcome = `<pre>${ansiToHtml(welcomeFrame())}</pre>`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta http-equiv="refresh" content="1" />
  <title>Wishcraft Deck preview</title>
  <style>
    :root { color-scheme: dark; }
    body { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #0f172a; color: #e2e8f0; }
    header { padding: 20px 24px 8px; }
    h1 { font-size: 18px; margin: 0 0 6px; }
    p, nav { color: #94a3b8; font-size: 13px; }
    nav a { color: #fbbf24; margin-right: 12px; }
    main { padding: 0 24px 48px; display: grid; gap: 24px; }
    pre { background: #020617; border: 1px solid #1e293b; padding: 12px; overflow: auto; line-height: 1.35; }
    .meta { padding: 0 24px 16px; color: #cbd5e1; }
  </style>
</head>
<body>
  <header>
    <h1>Wishcraft operator layer</h1>
    <p>Contributor preview of the terminal-native Pi extension UI. This is not a standalone website or production runtime.</p>
    <nav>${DECK_ROUTES.map((route) => `<a href="#${route}">${route}</a>`).join("")}</nav>
  </header>
  <div class="meta">
    <div>Base: ${theme.baseName} · catalog: ${MOTION_CATALOG.length} motions · tick ${tick}</div>
    <div>Gallery strip: ${gallery}</div>
    <div>Composer: ${composer}</div>
  </div>
  <main>
    <section id="signal"><h2>signal · status line</h2>${status}</section>
    <section id="welcome"><h2>welcome</h2>${welcome}</section>
    ${routes}
    <section id="composer"><h2>composer</h2><pre>${composerDeck}</pre></section>
    <section id="skill-create"><h2>skill create</h2><pre>${skillCreate}</pre></section>
  </main>
</body>
</html>`;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  if (url.pathname === "/health") {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok\n");
    return;
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(htmlPage(Date.now(), previewTheme(url.searchParams.get("base") ?? undefined)));
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Wishcraft Deck preview http://127.0.0.1:${PORT}`);
});
