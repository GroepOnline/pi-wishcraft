#!/usr/bin/env bun
/**
 * Offline preview of the Wishcraft status bar (the two powerline rows Pi paints
 * above and below the editor). The Deck has its own preview in preview.mjs; the
 * bar had none, so every spacing, glyph and label change had to be eyeballed in a
 * live session. This renders a realistic session at several widths so a finetune is
 * a one-second loop:
 *
 *   bun scripts/statusline-preview.mjs              # 56/72/80/100/120 by default
 *   bun scripts/statusline-preview.mjs 100 140      # explicit widths
 *   NO_COLOR=1 bun scripts/statusline-preview.mjs   # plain text
 */
import { PRESETS } from "../src/config/preset-table.ts";
import {
  buildStatusLineParts,
  composeStatusLine,
} from "../src/render/v2-entry.ts";
import { WIDTH_PROOF_COLUMNS } from "../src/render/width-tiers.ts";

const widths = process.argv.slice(2).map(Number).filter((n) => n > 0);
const targets = widths.length > 0 ? widths : [...WIDTH_PROOF_COLUMNS];

// A stub theme keeps this dependency-free: colours are only used for the escape
// codes, and the point of the preview is shape (what sits where, what is dropped).
const theme = {
  fg: (_color, text) => text,
  bg: (_color, text) => text,
  bold: (text) => text,
};

const context = {
  theme,
  model: { id: "gpt-5.6-sol", name: "GPT-5.6 Sol", provider: "openai" },
  thinkingLevel: "high",
  sessionId: "sess-preview",
  sessionName: "ocx hardening",
  cwd: "/home/joep/groeponline/opencodex",
  usageStats: {
    input: 128_400,
    output: 9_120,
    cacheRead: 96_300,
    cacheWrite: 0,
    cost: 0.4213,
    subagentCost: 0.041,
    totalTokens: 137_520,
  },
  lastRequestCache: undefined,
  contextTokens: 94_000,
  contextPercent: 47,
  contextApproximate: false,
  contextWindow: 200_000,
  autoCompactEnabled: true,
  customCompactionEnabled: false,
  usingSubscription: false,
  queueSummary: { count: 1, items: [] },
  sessionStartTime: Date.now() - 42 * 60_000,
  shellModeActive: false,
  shellRunning: false,
  shellName: "bash",
  shellCwd: null,
  git: {
    branch: "fix/ocx-gateway-mode-proxy",
    dirty: true,
    staged: 1,
    unstaged: 3,
    untracked: 2,
    ahead: 2,
    behind: 0,
  },
  extensionStatuses: new Map(),
  ports: { entries: [], warnings: [] },
  skillsSummary: { total: 12, warnings: 1 },
  policy: { enabled: true, ruleCount: 2 },
  effectiveCustomItems: [],
  options: {},
  colors: {},
};

const preset = PRESETS.default;
const options = {
  separatorStyle: preset.separator,
  signal: {},
  ascii: process.env.WISHCRAFT_ASCII !== "0",
  layout: null,
  disabledSegments: [],
  rightAlign: true,
};

const strip = (value) => value.replace(/\x1b\[[0-9;]*m/g, "");
const show = (value) =>
  process.env.NO_COLOR === "1" ? strip(value) : value;

const runtime = { activity: [], isStreaming: false, startedAt: Date.now() };

for (const width of targets) {
  const parts = buildStatusLineParts(context, preset, options);
  const line = composeStatusLine(parts, "▁▂▃", width, options);
  console.log(`\n── ${width} cols ${"─".repeat(Math.max(0, width - 12))}`);
  console.log("above │" + show(line.topContent) + "│");
  console.log("below │" + show(line.secondaryContent) + "│");
  const dropped = parts.segments.length === 0 ? [] : [];
  if (dropped.length > 0) console.log("dropped:", dropped.join(", "));
}

void runtime;
