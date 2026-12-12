#!/usr/bin/env bun
/**
 * Renderer-output proof for canonical terminal widths. Unlike browser scaling,
 * every row here is produced by the real renderers at 56/72/80/100/120 columns:
 * welcome overlay, signal status line, session cinema and the deck frame. The
 * fixture is a complete representative contract — real semantic theme colors,
 * full segment context, full deck snapshot — so the proof is itself product
 * evidence: no placeholder segments, no theme fallbacks, no mock gaps.
 */
import { composeHeroArt } from "../src/render/hero-art.ts";
import { WIDTH_PROOF_COLUMNS } from "../src/render/width-tiers.ts";
import { renderWelcomeBox } from "../src/welcome/renderer.ts";
import { renderStatusLineV2 } from "../src/render/v2-entry.ts";
import { PRESETS } from "../src/config/presets.ts";
import { getStructuralPreset } from "../src/config/structural-presets.ts";
import { resolveAppearanceMix } from "../src/config/appearance.ts";
import { createSignalRuntime } from "../src/signal/controller.ts";
import { createCinemaBuffer, recordBeat } from "../src/session/cinema.ts";
import { cinemaLines } from "../src/extension/ui/deck/cinema-body.ts";
import { renderDeckFrame } from "../src/extension/ui/deck/render.ts";
import { deckColumns } from "../src/extension/ui/deck/frame.ts";
import { DEFAULT_SHORTCUTS } from "../src/extension/core/constants.ts";
import { config, setConfig } from "../src/extension/core/state.ts";
import { SIGNAL_INDICATORS } from "../src/config/indicator-values.ts";
import { workingIndicatorStyles } from "../src/working-vibes/frames.ts";
import { resolveNativeWorkingIndicator } from "../src/working-vibes/native-indicator.ts";
import { DEFAULT_MOTION_POLICY } from "../src/motion/types.ts";

// Complete semantic theme contract: every role the renderers may reference,
// painted as truecolor so the proof shows the real palette rather than
// stripped text. Roles resolve through the structural preset's tokens first.
const NAMED_TOKENS = {
  text: "#e2e8f0", muted: "#94a3b8", dim: "#64748b", accent: "#fbbf24",
  warning: "#fb923c", error: "#f87171", success: "#4ade80",
  background: "#0f172a", borderMuted: "#334155", borderAccent: "#f59e0b",
};
const lanternwake = getStructuralPreset("lanternwake");
const presetTokens = lanternwake.tokens ?? {};
const roleTokens = {
  accent: presetTokens.primary ?? presetTokens.accent,
  text: presetTokens.text,
  muted: presetTokens.textMuted,
  dim: presetTokens.motionDim,
  warning: presetTokens.warning,
  error: presetTokens.error,
  success: presetTokens.success,
};
function hexFor(color) {
  const value = roleTokens[color] ?? presetTokens[color] ?? color;
  if (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)) return value;
  return NAMED_TOKENS[value] ?? NAMED_TOKENS.text;
}
function ansiFor(color) {
  const hex = hexFor(color);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `\x1b[38;2;${r};${g};${b}m`;
}
const theme = {
  fg: (color, text) => `${ansiFor(color)}${text}\x1b[0m`,
  bold: (text) => `\x1b[1m${text}\x1b[22m`,
  inverse: (text) => `\x1b[7m${text}\x1b[27m`,
};

// A causal cinema: beats chain turn → stream → tool evidence → completion,
// so the proof reads as cause and effect, not an equalizer.
let cinema = createCinemaBuffer();
const base = new Date(2026, 0, 1, 9, 0, 0).getTime() - 90_000;
for (const [offset, kind, label, intensity] of [
  [0, "turn", "turn 1", 0.3],
  [8_000, "stream", "streaming burst", 0.55],
  [16_000, "tool", "read_file", 0.9],
  [29_000, "tool", "grep_pattern", 0.9],
  [43_000, "stream", "streaming burst", 0.55],
  [58_000, "motion", "blocked", 0.9],
  [75_000, "motion", "turn complete", 0.5],
]) cinema = recordBeat(cinema, { at: base + offset, kind, label, intensity });

const deckSnapshot = {
  modelLabel: "swe-2.1", branchLabel: "devin/enterprise-visual-surfaces",
  contextPercent: 47, contextTokens: 94000, contextWindow: 200000,
  signalActivity: "streaming", signalMotion: "ember-relay", queueCount: 3,
  ideaCount: 4, skillsTotal: 12, skillsWarnings: 0, skillsFlagged: 0,
  policyEnabled: true, policyRuleCount: 3, shellName: "bash",
  shellCwd: "/workspace/pi-wishcraft", shellRunning: false, bashModeActive: false,
  appearanceBase: "lanternwake", recentActivity: ["read_file", "grep_pattern"],
  nextIntent: "audit the operator journey", motionLevel: "full", policySummary: "motion full",
  cinema, usage: { input: 182000, output: 41000, cacheRead: 90000, cost: 1.42 },
  skills: [], ideas: [], guardrailRules: [],
};
const navState = {
  route: "home", selectedNav: 0, searchOpen: false, searchQuery: "", pendingJump: null,
  selectedAppearance: 0, selectedMotion: 0, selectedSkill: 0, selectedIdea: 0,
  selectedCinema: cinema.beats.length - 1, cinemaAnchorAt: cinema.beats.at(-1)?.at ?? null,
  composerOpen: false, composerField: 0, assignEvent: "streaming", skillCreate: false,
  skillCreateName: "", skillWizard: null, navMode: false,
};

// Complete segment context: every field the builtin segments read, so no
// renderer falls back to a placeholder. Model/state first; usage and context
// secondary — the same ranking the production line applies.
const segmentContext = {
  model: { id: "swe-2.1", name: "swe-2.1", reasoning: true, contextWindow: 200000 },
  thinkingLevel: "off", sessionId: "proof", sessionName: "visual proof",
  cwd: "/workspace/pi-wishcraft",
  usageStats: { input: 182000, output: 41000, cacheRead: 90000, cacheWrite: 0, cost: 1.42, subagentCost: 0 },
  lastRequestCache: { cacheRead: 90000, cacheWrite: 0, input: 92000 },
  contextTokens: 94000, contextPercent: 47, contextApproximate: false, contextWindow: 200000,
  autoCompactEnabled: true, customCompactionEnabled: false, usingSubscription: false,
  queueSummary: { queueCount: 3, ideaCount: 4, blockedCount: 0, compacting: false, leadingText: null, leadingIntent: null, leadingStatus: null },
  sessionStartTime: Date.UTC(2026, 0, 1, 9) - 3_720_000,
  shellModeActive: false, shellRunning: false, shellName: null, shellCwd: null,
  git: { branch: "devin/enterprise-visual-surfaces", dirty: false },
  extensionStatuses: new Map(), hiddenExtensionStatusKeys: new Set(),
  customItemsById: new Map(), effectiveCustomItems: [],
  options: PRESETS.minimal.segmentOptions ?? {},
  segmentLabels: new Map(), tokenBudget: { dailyLimit: null, dailyUsed: 0 },
  theme, colors: PRESETS.minimal.colors ?? {},
};

function signalLine(width, appearance = lanternwake, options = {}) {
  const signal = createSignalRuntime(0);
  signal.event = "streaming";
  signal.motionId = appearance.signal.animation;
  signal.activity = options.reducedMotion ? "state changed" : "streaming";
  signal.active = true;
  signal.tick = options.reducedMotion ? 0 : 8;
  signal.lastTickAt = 1200 - 8 * 62;
  signal.startedAt = 1200 - 8 * 62;
  const context = options.contextMeter
    ? {
        ...segmentContext,
        options: {
          ...segmentContext.options,
          context: { ...segmentContext.options?.context, format: "full", meter: options.contextMeter },
        },
      }
    : segmentContext;
  return renderStatusLineV2(context, PRESETS.minimal, signal, width, {
    separatorStyle: "slash", signal: appearance.signal,
    motionTokens: appearance.tokens,
    ascii: options.ascii ?? width < 72, now: 1200,
    density: options.density,
    width,
  }).topContent;
}

const fullMotionPolicy = { ...DEFAULT_MOTION_POLICY, level: "full", noColor: false, lowColor: false };

console.log("\n# Activity indicator gallery — every choice the settings list offers");
for (const indicator of SIGNAL_INDICATORS) {
  console.log(`\n## indicator ${indicator}`);
  for (const width of [56, 120]) {
    const signal = createSignalRuntime(0);
    signal.event = "streaming";
    signal.motionId = lanternwake.signal.animation;
    signal.activity = "streaming";
    signal.active = true;
    signal.tick = 4;
    signal.lastTickAt = 1200 - 4 * 62;
    signal.startedAt = 0;
    console.log(renderStatusLineV2(segmentContext, PRESETS.minimal, signal, width, {
      separatorStyle: "slash",
      signal: { ...lanternwake.signal, indicator },
      motionTokens: lanternwake.tokens,
      ascii: false,
      now: 1200,
      width,
    }).topContent);
  }
  if (workingIndicatorStyles().includes(indicator)) {
    const spec = resolveNativeWorkingIndicator(indicator, fullMotionPolicy, lanternwake);
    console.log(`spinner frames: ${spec.frames.length} at ${spec.intervalMs}ms · first ${spec.frames[0]}`);
  }
}

console.log("\n# Working spinner gallery — the inline style list");
for (const style of workingIndicatorStyles()) {
  const spec = resolveNativeWorkingIndicator(style, fullMotionPolicy, lanternwake);
  const reduced = resolveNativeWorkingIndicator(style, { ...fullMotionPolicy, reducedMotion: true }, lanternwake);
  console.log(`${style.padEnd(8)} ${String(spec.frames.length).padStart(2)} frames · ${spec.intervalMs}ms · still ${reduced.frames.length} · ${spec.frames.slice(0, 4).join(" ")}`);
}

const data = {
  modelName: "swe-2.1",
  providerName: "cognition",
  sessionName: "visual proof",
  branch: "devin/enterprise-visual-surfaces",
  cwd: "/workspace/pi-wishcraft",
  recentSessions: [
    { name: "craft pass", timeAgo: "12m ago" },
    { name: "cinema causal chain", timeAgo: "1h ago" },
  ],
  loadedCounts: { contextFiles: 2, extensions: 1, skills: 12, promptTemplates: 3 },
  initialContextTokens: 94000,
  queueCount: 3,
  ideaCount: 4,
  hasStash: true,
  whatsNew: ["Semantic visual tokens", "Responsive renderer proof"],
  nextIdeaText: "audit the operator journey",
  art: "normal",
  animateArt: false,
};

console.log("# Hero art close-up — batch 4 scale (20/26/52 cols)");
for (const heroWidth of [20, 26, 52]) {
  console.log(`\n## ${heroWidth} cols hero art`);
  console.log(composeHeroArt(heroWidth).lines.join("\n"));
}
console.log("\n## 52 cols hero art ascii fallback");
console.log(composeHeroArt(52, true).lines.join("\n"));

console.log("\n# Operator preset footer proof — adaptive context and priority zones");
for (const width of WIDTH_PROOF_COLUMNS) {
  const signal = createSignalRuntime(0);
  signal.event = "streaming";
  signal.motionId = lanternwake.signal.animation;
  signal.activity = "streaming";
  signal.active = true;
  signal.tick = 8;
  signal.lastTickAt = 1200 - 8 * 62;
  signal.startedAt = 1200 - 8 * 62;
  const context = {
    ...segmentContext,
    options: PRESETS.default.segmentOptions ?? {},
    colors: PRESETS.default.colors ?? {},
  };
  for (const focus of ["balanced", "workspace", "telemetry"]) {
    console.log(`\n## ${width} cols operator preset footer — ${focus}`);
    console.log(renderStatusLineV2(context, PRESETS.default, signal, width, {
      separatorStyle: PRESETS.default.separator,
      signal: lanternwake.signal,
      motionTokens: lanternwake.tokens,
      ascii: width < 72,
      now: 1200,
      width,
      focus,
    }).topContent);
  }
}

for (const width of WIDTH_PROOF_COLUMNS) {
  console.log(`\n## ${width} cols welcome renderer`);
  console.log(renderWelcomeBox(data, width, " proof ").join("\n"));
  console.log(`\n## ${width} cols signal renderer`);
  console.log(signalLine(width));
  console.log(`\n## ${width} cols cinema renderer`);
  console.log(cinemaLines(deckSnapshot, navState, deckColumns(width).centerW, theme).join("\n"));
  console.log(`\n## ${width} cols deck renderer`);
  console.log(renderDeckFrame(theme, width, deckSnapshot, navState, DEFAULT_SHORTCUTS, null, 0, null, false).join("\n"));
}

// Hearth and Motion Gallery: the Deck's two live object routes, proven inside
// their real frames at every canonical width. The Hearth burns on a fixed
// throughput fixture at a fixed clock — the ember field is seeded and steps on
// the shared motion grid, so a replayed instant repaints the same fire.
// Reduced motion keeps the static lantern and the throughput readout (the
// product's own degradation, not a hidden surface); the ASCII variant comes
// from the real accessibility setting, the way an operator's host would.
const hearthSnapshot = {
  ...deckSnapshot,
  tps: {
    outRate: 64, inRate: 2100,
    spark: [0.2, 0.3, 0.5, 0.4, 0.7, 0.9, 0.6, 0.8, 1, 0.7, 0.9, 0.5],
    ttftMs: 420,
  },
};
const objectRoutes = [
  ["hearth", "hearth"],
  ["motion", "motion gallery"],
];
for (const [route, label] of objectRoutes) {
  const routeState = { ...navState, route };
  for (const [variant, tick, motionAllowed] of [
    ["full motion", 1200, true],
    ["reduced motion", 0, false],
  ]) {
    for (const width of WIDTH_PROOF_COLUMNS) {
      console.log(`\n## ${width} cols ${label} renderer — ${variant}`);
      console.log(renderDeckFrame(theme, width, hearthSnapshot, routeState, DEFAULT_SHORTCUTS, null, tick, null, motionAllowed).join("\n"));
    }
  }
}
const preAsciiConfig = { ...config, appearance: { ...config.appearance } };
setConfig({ ...config, appearance: { base: "lanternwake", accessibility: { ascii: true } } });
for (const [route, label] of objectRoutes) {
  const routeState = { ...navState, route };
  for (const width of WIDTH_PROOF_COLUMNS) {
    console.log(`\n## ${width} cols ${label} renderer — ascii`);
    console.log(renderDeckFrame(theme, width, hearthSnapshot, routeState, DEFAULT_SHORTCUTS, null, 1200, null, true).join("\n"));
  }
}
setConfig(preAsciiConfig);


// Batch 3 customization matrix: the same real renderers at every canonical
// width, under representative operator-controlled combinations.
const combinations = [
  ["default enterprise", {}, {}],
  ["high contrast accessibility", { accessibility: { contrast: "high" } }, {}],
  ["ascii fallback", { accessibility: { ascii: true } }, { ascii: true }],
  ["reduced motion", { accessibility: { reducedMotion: true } }, { reducedMotion: true }],
  ["custom tokens", { tokens: { primary: "#ff5f87", secondary: "#5fd7ff", accent: "#ffd75f", motionHot: "#ff5f87", motionTrail: "#875faf" } }, {}],
  ["compact footer density", {}, { density: "compact" }],
  ["ascii context meter", {}, { ascii: true, contextMeter: "ascii" }],
];
const originalConfig = { ...config, appearance: { ...config.appearance } };
for (const [name, mix, renderOptions] of combinations) {
  const appearanceMix = { base: "lanternwake", ...mix };
  const appearance = resolveAppearanceMix(appearanceMix);
  setConfig({ ...config, appearance: appearanceMix });
  const proofData = {
    ...data,
    art: appearance.welcome.lantern ? "lantern" : "normal",
    animateArt: false,
    visualTokens: appearance.tokens,
    artFrameMs: 160,
    ascii: renderOptions.ascii === true,
    artNow: 960,
  };
  for (const width of WIDTH_PROOF_COLUMNS) {
    console.log(`\n## ${width} cols customization proof — ${name}`);
    console.log(signalLine(width, appearance, renderOptions));
    console.log(`\n## ${width} cols welcome customization — ${name}`);
    console.log(renderWelcomeBox(proofData, width, " proof ").join("\n"));
    console.log(`\n## ${width} cols deck customization — ${name}`);
    console.log(renderDeckFrame(theme, width, deckSnapshot, navState, DEFAULT_SHORTCUTS, null, renderOptions.reducedMotion ? 0 : 1200, null, !renderOptions.reducedMotion).join("\n"));
  }
}
setConfig(originalConfig);
