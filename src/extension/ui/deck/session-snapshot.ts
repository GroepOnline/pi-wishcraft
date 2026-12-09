import type { Theme } from "@earendil-works/pi-coding-agent";
import { effectiveAppearanceMix, resolveAppearanceMix } from "../../../config/appearance.ts";
import { config } from "../../core/state.ts";
import type { RuntimeState } from "../../core/types.ts";
import { buildSegmentContext } from "../../core/segment-context.ts";
import { getQueueContext } from "../../queue/queue-context.ts";
import { mergeSegmentOptions } from "../../../config/segment-options.ts";
import { getPreset } from "../../../config/presets.ts";
import { loadSkillCatalog } from "../../skills/skill-registry.ts";
import { collectSkillDoctorInputs, diagnoseSkills } from "../../skills/skill-doctor.ts";
import { parsePolicySettings } from "../../hooks/policy-config.ts";
import { readSettings } from "../../settings/settings-io.ts";
import { describePolicy } from "../../../motion/accessibility.ts";
import { channelAllowed } from "../../../motion/policy.ts";
import { summarizeTpsRing, tpsSamples } from "../../../usage/tps-ring.ts";
import type { DeckSessionSnapshot, DeckStaticSnapshot } from "./types.ts";

/**
 * Build the expensive Deck data once per open/navigation refresh.
 * This intentionally owns filesystem-backed skill discovery/doctor and settings reads.
 */
export function buildDeckStaticSnapshot(ctx: any): DeckStaticSnapshot {
  const cwd = ctx.cwd ?? process.cwd();
  const skills = loadSkillCatalog(cwd);
  const doctorInputs = collectSkillDoctorInputs(cwd);
  const doctor = diagnoseSkills(
    doctorInputs.entries,
    doctorInputs.usage,
    doctorInputs.contents,
  );
  const flaggedRows = doctor.filter((row) => row.status !== "ok");
  const warnings = flaggedRows.length;
  // The doctor labels each row by skill name, and one name can describe two
  // catalog entries (a loose `foo.md` and a loose `foo.txt`). Resolve the
  // flagged names against the same entries `skillsTotal` counts, so several
  // rows for one skill still count once while a duplicate name cannot shrink
  // the flagged set below the number of failing entries.
  const flaggedNames = new Set(flaggedRows.map((row) => row.skill));
  const flagged = skills.filter((skill) => flaggedNames.has(skill.name)).length;
  const settings = readSettings(cwd);
  const policy = parsePolicySettings(settings.wishcraft);

  return {
    skillsTotal: skills.length,
    skillsWarnings: warnings,
    skillsFlagged: flagged,
    policyEnabled: policy.enabled,
    policyRuleCount: policy.rules.length,
    skills: skills.slice(0, 24).map((skill) => {
      const row = doctor.find((entry) => entry.skill === skill.name);
      const usage = doctorInputs.usage.get(skill.name);
      return {
        name: skill.name,
        category: skill.category,
        status: row?.status ?? (skill.warning ? "warn" : "ok"),
        description: skill.description.slice(0, 72),
        usage: usage?.count ?? 0,
      };
    }),
    guardrailRules: policy.rules.slice(0, 8).map((rule) => ({
      action: rule.action,
      tool: rule.tool,
      reason: rule.action === "deny" ? rule.reason : rule.context.slice(0, 48),
    })),
  };
}

/** Build only runtime-backed data during paint; no filesystem discovery here. */
export function buildDeckSessionSnapshot(
  rt: RuntimeState,
  ctx: any,
  staticSnapshot: DeckStaticSnapshot = buildDeckStaticSnapshot(ctx),
): DeckSessionSnapshot {
  const theme = { fg: (_color: string, text: string) => text } as Theme;
  let segmentCtx;
  try {
    segmentCtx = buildSegmentContext(rt, ctx, theme, {
      includeTokenBudget: false,
    });
  } catch {
    segmentCtx = null;
  }

  const queue = rt.queueStore.summarize(
    getQueueContext(ctx),
    rt.powerlineCompacting,
  );
  const appearance = resolveAppearanceMix(
    effectiveAppearanceMix(config.appearance, config.preset),
  );

  const model = segmentCtx?.model;
  const modelLabel = model?.name ?? model?.id ?? "no model";
  const branch = segmentCtx?.git.branch;
  const branchLabel = branch ?? "no branch";

  const usage = deckUsage(segmentCtx?.usageStats);


  return {
    ...staticSnapshot,
    modelLabel,
    branchLabel,
    contextPercent: Math.round(segmentCtx?.contextPercent ?? 0),
    contextTokens: segmentCtx?.contextTokens ?? 0,
    contextWindow: segmentCtx?.contextWindow ?? 0,
    skyPhase: config.deckSky && !rt.motionPolicy.screenReader ? (rt.motionPolicy.level === "full" && !rt.motionPolicy.reducedMotion && !rt.motionPolicy.noColor && !rt.motionPolicy.lowColor ? Math.floor(rt.signal.tick / 2) : 3) : undefined,
    signalActivity: rt.signal.activity,
    signalMotion: rt.signal.motionId,
    cinema: rt.cinema,
    queueCount: queue.queueCount,
    ideaCount: queue.ideaCount,
    shellName: rt.shellSession?.state.shellName ?? null,
    shellCwd: rt.shellSession?.state.cwd ?? null,
    shellRunning: rt.shellSession?.state.running ?? false,
    bashModeActive: rt.bashModeActive,
    appearanceBase: appearance.base,
    recentActivity: deckRecentActivity(rt, queue.leadingText),
    nextIntent: queue.leadingText,
    motionLevel: config.motionLevel,
    isAmbientMotionAllowed: channelAllowed("ambient", rt.motionPolicy),
    policySummary: describePolicy(rt.motionPolicy),
    usage,
    tps: deckTps(usage),
    ideas: rt.queueStore
      .list()
      .filter((item) => item.intent === "idea")
      .slice(0, 12)
      .map((item) => ({
        id: item.id,
        text: item.text.slice(0, 64),
        reviewStatus: item.reviewStatus ?? "idea",
      })),
  };
}

function deckUsage(
  usageStats: ReturnType<typeof buildSegmentContext>["usageStats"] | undefined,
): DeckSessionSnapshot["usage"] {
  return {
    input: usageStats?.input ?? 0,
    output: usageStats?.output ?? 0,
    cacheRead: usageStats?.cacheRead ?? 0,
    cost: usageStats?.cost ?? 0,
  };
}

function deckRecentActivity(rt: RuntimeState, leadingText: string | null | undefined): string[] {
  const recentActivity: string[] = [];
  if (rt.signal.activity && rt.signal.activity !== "ready") {
    recentActivity.push(rt.signal.activity);
  }
  if (leadingText) {
    recentActivity.push(leadingText);
  }
  if (rt.lastUserPrompt) {
    recentActivity.push(rt.lastUserPrompt.slice(0, 48));
  }
  return recentActivity;
}

function deckTps(usage: DeckSessionSnapshot["usage"]): DeckSessionSnapshot["tps"] {
  // Same window the status line's TPS segment resolves, so the Deck and the
  // rail read one window. The POWERLINE_TPS override is a display-only value
  // in the segment and is deliberately not applied here.
  const tpsWindowMs =
    mergeSegmentOptions(getPreset(config.preset).segmentOptions, config.segmentOptions)
      .tps?.windowMs ?? 1000;
  let tps: DeckSessionSnapshot["tps"];
  try {
    const summary = summarizeTpsRing(
      tpsSamples,
      Date.now(),
      usage,
      { windowMs: tpsWindowMs },
    );
    if (summary.samples > 0) {
      tps = {
        outRate: Math.round(summary.outRate),
        inRate: Math.round(summary.inRate),
        spark: summary.spark.slice(-40),
        ttftMs: summary.ttftMs ?? null,
      };
    }
  } catch {
    // The ring is best-effort telemetry; a Deck frame must never fail on it.
  }

  return tps;
}
