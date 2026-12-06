/**
 * The built-in powerline preset table.
 *
 * The colour schemes and design-token walls that the presets reference live in
 * `preset-colors.ts` — they are a data wall of their own, and keeping them beside
 * the preset table pushed one file past the 450-line convention.
 */
import {
  CHEF_CALM_COLORS,
  CHEF_COLORS,
  CRUCIBLE_TOKENS,
  DEFAULT_COLORS,
  HEXFORGE_TOKENS,
  LANTERNWAKE_TOKENS,
  MINIMAL_COLORS,
  MOONWELL_TOKENS,
  NERD_COLORS,
  RUNEBLOOM_TOKENS,
  SCRYGLASS_TOKENS,
  STARWEAVE_TOKENS,
  THREADBOUND_TOKENS,
  VELLUM_TOKENS,
  WISP_TOKENS,
} from "./preset-colors.ts";
import type { PresetDef, StatusLinePreset } from "./types.ts";
import { deriveColorSchemeFromTokens } from "../theme/tokens/mapping.ts";

export const PRESETS: Record<StatusLinePreset, PresetDef> = {
  // v2 preset lineup — an explicit information ladder:
  //   minimal (branch only) → compact (+ short commit) → default (full git,
  //   tokens, cost, extension-statuses row) → full (host, clock, totals) →
  //   nerd (maximum, qualified model, seconds) → ascii (no Nerd Font fallback) →
  //   chef (GroepOnline ops: live TPS in/out, open ports, subagent cost).
  // Git extras (latest commit, upstream ahead/behind, host icon) are on by
  // default wherever meaningful and listed explicitly per preset.
  default: {
    leftSegments: [
      "model",
      "thinking",
      "shell_mode",
      "path",
      "git",
      "session",
      "queue",
      "subagents",
    ],
    rightSegments: [
      "token_in",
      "token_out",
      "cache_read",
      "cost",
      "context_pct",
      "time_spent",
    ],
    secondarySegments: ["extension_statuses"],
    separator: "powerline-thin",
    colors: DEFAULT_COLORS,
    segmentOptions: {
      model: { showThinkingLevel: false },
      path: { mode: "basename" },
      git: {
        showBranch: true,
        showStaged: true,
        showUnstaged: true,
        showUntracked: true,
        polling: "full",
        hostIcon: true,
        showAheadBehind: true,
        showCommit: true,
        maxCommitSubjectLength: 24,
      },
      context: { format: "adaptive" },
      cache_read: { format: "both" },
      cost: { subscriptionDisplay: "both" },
      time: { format: "24h", showSeconds: false },
    },
  },

  minimal: {
    leftSegments: ["shell_mode", "path", "git"],
    rightSegments: ["context_pct"],
    separator: "slash",
    colors: MINIMAL_COLORS,
    segmentOptions: {
      path: { mode: "basename" },
      git: {
        showBranch: true,
        showStaged: false,
        showUnstaged: false,
        showUntracked: false,
        polling: "branch",
        hostIcon: false,
        showAheadBehind: false,
        showCommit: false,
      },
      context: { format: "percent" },
    },
  },

  compact: {
    leftSegments: ["model", "shell_mode", "git"],
    rightSegments: ["queue", "cost", "context_pct", "session"],
    separator: "powerline-thin",
    colors: DEFAULT_COLORS,
    segmentOptions: {
      model: { showThinkingLevel: true },
      git: {
        showBranch: true,
        showStaged: false,
        showUnstaged: false,
        showUntracked: false,
        polling: "full",
        hostIcon: true,
        showAheadBehind: true,
        showCommit: true,
        maxCommitSubjectLength: 12,
      },
      context: { format: "percent" },
      cost: { subscriptionDisplay: "both" },
    },
  },

  full: {
    leftSegments: [
      "hostname",
      "model",
      "thinking",
      "shell_mode",
      "path",
      "git",
      "session",
      "queue",
      "subagents",
    ],
    rightSegments: [
      "token_total",
      "cache_read",
      "cache_write",
      "cost",
      "context_pct",
      "context_total",
      "budget",
      "time_spent",
      "time",
      "extension_statuses",
    ],
    separator: "powerline",
    colors: DEFAULT_COLORS,
    segmentOptions: {
      model: { showThinkingLevel: false },
      path: { mode: "abbreviated", maxLength: 50 },
      git: {
        showBranch: true,
        showStaged: true,
        showUnstaged: true,
        showUntracked: true,
        polling: "full",
        hostIcon: true,
        showAheadBehind: true,
        showCommit: true,
        maxCommitSubjectLength: 28,
      },
      context: { format: "adaptive" },
      cache_read: { format: "both" },
      cost: { subscriptionDisplay: "both" },
      time: { format: "24h", showSeconds: true },
    },
  },

  nerd: {
    leftSegments: [
      "hostname",
      "model",
      "thinking",
      "shell_mode",
      "path",
      "git",
      "session",
      "queue",
      "subagents",
    ],
    rightSegments: [
      "token_in",
      "token_out",
      "token_total",
      "cache_read",
      "cache_write",
      "cost",
      "context_pct",
      "context_total",
      "budget",
      "time_spent",
      "time",
      "extension_statuses",
    ],
    separator: "powerline",
    colors: NERD_COLORS,
    segmentOptions: {
      model: { showThinkingLevel: false, display: "qualified" },
      path: { mode: "abbreviated", maxLength: 60 },
      git: {
        showBranch: true,
        showStaged: true,
        showUnstaged: true,
        showUntracked: true,
        polling: "full",
        hostIcon: true,
        showAheadBehind: true,
        showCommit: true,
        maxCommitSubjectLength: 32,
      },
      context: { format: "adaptive" },
      cache_read: { format: "both" },
      cost: { subscriptionDisplay: "both" },
      time: { format: "24h", showSeconds: true },
    },
  },

  ascii: {
    leftSegments: ["model", "shell_mode", "path", "git", "queue"],
    rightSegments: ["token_total", "cost", "context_pct"],
    separator: "ascii",
    colors: MINIMAL_COLORS,
    segmentOptions: {
      model: { showThinkingLevel: true },
      path: { mode: "abbreviated", maxLength: 40 },
      git: {
        showBranch: true,
        showStaged: true,
        showUnstaged: true,
        showUntracked: true,
        polling: "full",
        hostIcon: false,
        showAheadBehind: true,
        showCommit: true,
        maxCommitSubjectLength: 20,
      },
      context: { format: "percent" },
      cost: { subscriptionDisplay: "both" },
    },
  },

  chef: {
    leftSegments: [
      "hostname",
      "model",
      "thinking",
      "shell_mode",
      "path",
      "git",
      "session",
      "queue",
    ],
    rightSegments: [
      "tps",
      "open_ports",
      "token_out",
      "cache_read",
      "subagents",
      "cost",
      "context_pct",
      "budget",
      "time",
    ],
    separator: "slash",
    colors: CHEF_COLORS,
    segmentOptions: {
      model: { showThinkingLevel: false },
      path: { mode: "basename" },
      git: {
        showBranch: true,
        showStaged: true,
        showUnstaged: true,
        showUntracked: true,
        polling: "full",
        hostIcon: true,
        showAheadBehind: true,
        showCommit: true,
        maxCommitSubjectLength: 24,
      },
      context: { format: "percent" },
      cost: { subscriptionDisplay: "both" },
      time: { format: "24h", showSeconds: false },
      openPorts: { includeUdp: false },
    },
  },

  // chef-calm: five segments, dot separator, quiet motion. The operational
  // row without the noise — tps/open_ports/subagents/cost/hostname dropped,
  // git commit subjects off (ahead/behind stays). Colours: text/dim with a
  // single accent for context so the line reads as one calm row.
  "chef-calm": {
    leftSegments: ["model", "path", "git"],
    rightSegments: ["context_pct", "time"],
    secondarySegments: [],
    separator: "dot",
    colors: CHEF_CALM_COLORS,
    segmentOptions: {
      model: { showThinkingLevel: false },
      path: { mode: "basename" },
      git: {
        showBranch: true,
        showStaged: false,
        showUnstaged: false,
        showUntracked: false,
        polling: "branch",
        hostIcon: false,
        showAheadBehind: true,
        showCommit: false,
      },
      context: { format: "percent" },
      time: { format: "24h", showSeconds: false },
    },
    motion: {
      idle: "nimbus",
      thinking: "nimbus",
      streaming: "nimbus",
      "tool.end": "copper-switch",
      success: "copper-switch",
      error: "copper-switch",
    },
  },

  // 10 vNext Structural Presets
  lanternwake: {
    leftSegments: ["model", "thinking", "shell_mode", "path", "git", "session", "queue"],
    rightSegments: ["token_in", "token_out", "cost", "context_pct", "time_spent"],
    secondarySegments: ["extension_statuses"],
    separator: "powerline",
    colors: deriveColorSchemeFromTokens(LANTERNWAKE_TOKENS),
    tokens: LANTERNWAKE_TOKENS,
    // The dedicated thinking segment already names the level; the model
    // segment repeating it as `[high]` reads as a second state.
    segmentOptions: { model: { showThinkingLevel: false } },
    motion: {
      streaming: "ember-relay",
      thinking: "ember-relay",
      "tool.start": "hex-relay",
      success: "rune-bloom",
    },
  },

  threadbound: {
    leftSegments: ["model", "path", "git", "queue"],
    rightSegments: ["tps", "cost", "context_pct"],
    separator: "powerline-thin",
    colors: deriveColorSchemeFromTokens(THREADBOUND_TOKENS),
    tokens: THREADBOUND_TOKENS,
  },

  scryglass: {
    leftSegments: ["model", "path", "git"],
    rightSegments: ["token_total", "cost", "context_pct"],
    separator: "chevron",
    colors: deriveColorSchemeFromTokens(SCRYGLASS_TOKENS),
    tokens: SCRYGLASS_TOKENS,
  },

  runebloom: {
    leftSegments: ["model", "git", "queue"],
    rightSegments: ["context_pct", "time_spent"],
    separator: "dot",
    colors: deriveColorSchemeFromTokens(RUNEBLOOM_TOKENS),
    tokens: RUNEBLOOM_TOKENS,
  },

  moonwell: {
    leftSegments: ["model", "thinking", "git"],
    rightSegments: ["context_pct", "time"],
    separator: "slash",
    colors: deriveColorSchemeFromTokens(MOONWELL_TOKENS),
    tokens: MOONWELL_TOKENS,
  },

  hexforge: {
    leftSegments: ["hostname", "model", "shell_mode", "git", "queue"],
    rightSegments: ["tps", "open_ports", "cost", "context_pct"],
    separator: "block",
    colors: deriveColorSchemeFromTokens(HEXFORGE_TOKENS),
    tokens: HEXFORGE_TOKENS,
  },

  vellum: {
    leftSegments: ["model", "path", "git"],
    rightSegments: ["cost", "context_pct"],
    separator: "none",
    colors: deriveColorSchemeFromTokens(VELLUM_TOKENS),
    tokens: VELLUM_TOKENS,
  },

  wisp: {
    leftSegments: ["model", "git"],
    rightSegments: ["context_pct"],
    separator: "none",
    colors: deriveColorSchemeFromTokens(WISP_TOKENS),
    tokens: WISP_TOKENS,
  },

  starweave: {
    leftSegments: ["model", "path", "git", "subagents"],
    rightSegments: ["token_in", "token_out", "context_pct"],
    separator: "star",
    colors: deriveColorSchemeFromTokens(STARWEAVE_TOKENS),
    tokens: STARWEAVE_TOKENS,
  },

  crucible: {
    leftSegments: ["model", "thinking", "shell_mode", "git"],
    rightSegments: ["tps", "cost", "context_pct"],
    separator: "block",
    colors: deriveColorSchemeFromTokens(CRUCIBLE_TOKENS),
    tokens: CRUCIBLE_TOKENS,
    segmentOptions: { model: { showThinkingLevel: false } },
  },
};
