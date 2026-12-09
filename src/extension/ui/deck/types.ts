/**
 * src/extension/ui/deck/types.ts
 * ---------------------------------------------------------------------------
 * Types for the Wishcraft Deck control surface.
 * ---------------------------------------------------------------------------
 */

import type { CinemaBeat, CinemaBuffer } from "../../../session/cinema.ts";
import type { SkillWizardState } from "../../skills/workbench.ts";

export const DECK_ROUTES = [
  "home",
  "hearth",
  "signal",
  "skills",
  "ideas",
  "guardrails",
  "shell",
  "ports",
  "usage",
  "appearance",
  "motion",
  "cinema",
  "shortcuts",
  "diagnostics",
] as const;

export type DeckRoute = (typeof DECK_ROUTES)[number];

export interface DeckRouteDef {
  id: DeckRoute;
  label: string;
  jumpKey: string;
  description: string;
}

/** Expensive discovery/config data cached outside the render hot path. */
export interface DeckStaticSnapshot {
  skillsTotal: number;
  /** Doctor rows that are not `ok` — several rows can describe one skill. */
  skillsWarnings: number;
  /** Catalog entries whose skill has a non-ok doctor row; what `total - flagged` counts. */
  skillsFlagged: number;
  policyEnabled: boolean;
  policyRuleCount: number;
  skills: DeckSkillRow[];
  guardrailRules: DeckGuardrailRow[];
}

/** Cheap session/runtime data that may be rebuilt for each paint. */
export interface DeckSessionSnapshot extends DeckStaticSnapshot {
  modelLabel: string;
  branchLabel: string;
  contextPercent: number;
  contextTokens: number;
  contextWindow: number;
  skyPhase?: number;
  signalActivity: string;
  signalMotion: string;
  queueCount: number;
  ideaCount: number;
  shellName: string | null;
  /** Working directory of the sticky shell, when one is alive. */
  shellCwd: string | null;
  shellRunning: boolean;
  bashModeActive: boolean;
  appearanceBase: string;
  recentActivity: string[];
  nextIntent: string | null;
  motionLevel: string;
  /** Structured ambient permission from the live motion policy, when the snapshot came from the runtime. */
  isAmbientMotionAllowed?: boolean;
  policySummary: string;
  /** Session usage as the status line sees it, so /usage has real numbers. */
  usage: DeckUsageRow;
  /** Live throughput from the shared TPS ring; absent when unmeasured. */
  tps?: DeckTpsRow;
  /** Session reel the Cinema route replays; empty until the session acts. */
  cinema: CinemaBuffer;
  ideas: DeckIdeaRow[];
}

export interface DeckTpsRow {
  /** Output tokens/second, steady window. */
  outRate: number;
  /** Uncached prompt tokens/second. */
  inRate: number;
  /** Output-rate series, newest last. */
  spark: number[];
  ttftMs: number | null;
}

export interface DeckUsageRow {
  input: number;
  output: number;
  cacheRead: number;
  cost: number;
}

export interface DeckSkillRow {
  name: string;
  category: string;
  status: string;
  description: string;
  usage: number;
}

export interface DeckIdeaRow {
  /** Queue item id — optional because hand-built fixtures omit it; actions
   * that mutate the store guard on it. */
  id?: string;
  text: string;
  reviewStatus: string;
}

export interface DeckGuardrailRow {
  action: string;
  tool: string;
  reason: string;
}

export interface DeckNavState {
  route: DeckRoute;
  selectedNav: number;
  searchOpen: boolean;
  searchQuery: string;
  pendingJump: string | null;
  /** Cursor into STRUCTURAL_PRESET_NAMES on the Appearance route. */
  selectedAppearance: number;
  selectedMotion: number;
  selectedSkill: number;
  selectedIdea: number;
  /** Cursor into the cinema reel's beats; the playhead sits on that beat. */
  selectedCinema: number;
  /** Timestamp of the selected beat, so ring inserts cannot re-point the cursor. */
  cinemaAnchorAt: number | null;
  /** Disambiguates matching timestamps while the beat retains object identity. A renumbered turn can fall back to its timestamp. */
  cinemaAnchorBeat?: CinemaBeat | null;
  composerOpen: boolean;
  composerField: number;
  assignEvent: import("../../../motion/types.ts").MotionEvent;
  skillCreate: boolean;
  skillCreateName: string;
  /** Multi-step new-skill wizard. `n` stays the one-field create. */
  skillWizard: SkillWizardState | null;
  /** True when ↑↓ moves the NAVIGATION column instead of the route list. */
  navMode: boolean;
}
