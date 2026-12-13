import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

import type { SegmentContext } from "../../config/types.ts";
import { getPreset } from "../../config/presets.ts";
import { effectiveAppearanceMix, effectiveAsciiGlyphs, resolveAppearanceMix } from "../../config/appearance.ts";
import {
  collectHiddenExtensionStatusKeys,
  getNotificationExtensionStatuses,
} from "../../config/powerline-config.ts";
import { ansi, colorEnabled, getFgAnsiCode } from "../../theme/colors.ts";
import { hasNerdFonts } from "../../theme/icons.ts";

import {
  buildStatusLineParts,
  composeStatusLine,
} from "../../render/v2-entry.ts";
import { renderActivity } from "../../render/motion-rail.ts";
import { getQueueContext } from "../queue/queue-context.ts";
import { buildSegmentContext } from "../core/segment-context.ts";
import {
  EDITOR_STATUS_DEFER_MS,
  LAYOUT_CACHE_TTL_MS,
  STREAMING_LAYOUT_CACHE_TTL_MS,
} from "../core/constants.ts";
import { config } from "../core/state.ts";
import type { RuntimeState } from "../core/types.ts";
import {
  decorateKeywordLine,
  decoratePowerlineLine,
} from "../../motion/paint.ts";

/**
 * Get cached responsive layout or compute fresh one.
 * The segment context scans session state, so keep it stable across render bursts.
 */
export function getResponsiveLayout(
  rt: RuntimeState,
  width: number,
  theme: Theme,
): { topContent: string; secondaryContent: string } {
  const now = Date.now();
  const cacheTtl = rt.isStreaming
    ? STREAMING_LAYOUT_CACHE_TTL_MS
    : LAYOUT_CACHE_TTL_MS;

  if (rt.lastLayoutResult && rt.lastLayoutWidth === width) {
    const msSinceInput = now - rt.lastEditorInputAt;
    const typingRecently = msSinceInput < EDITOR_STATUS_DEFER_MS;

    if (
      !rt.forceNextLayoutRecompute &&
      typingRecently &&
      (rt.layoutDirty || now - rt.lastLayoutTimestamp >= cacheTtl) &&
      !rt.railDirty
    ) {
      return rt.lastLayoutResult;
    }

    if (
      !rt.layoutDirty &&
      now - rt.lastLayoutTimestamp < cacheTtl &&
      !rt.railDirty
    ) {
      return rt.lastLayoutResult;
    }
  }

  // Fast path: only the motion rail changed — recompose with the cached
  // segment parts instead of re-running every segment renderer.
  if (rt.railDirty && rt.layoutParts && rt.lastLayoutWidth === width) {
    rt.railDirty = false;
    const rail = renderActivity(
      rt.signal,
      rt.layoutParts.options.signal,
      rt.layoutParts.options.ascii,
      width,
      now,
      rt.layoutParts.options.motionTokens,
    );
    rt.lastLayoutResult = composeStatusLine(
      rt.layoutParts.parts,
      rail,
      width,
      rt.layoutParts.options,
    );
    rt.lastLayoutTimestamp = now;
    return rt.lastLayoutResult;
  }
  rt.railDirty = false;

  const presetDef = getPreset(config.preset);
  let segmentCtx: SegmentContext;
  try {
    segmentCtx = buildSegmentContext(rt, rt.currentCtx, theme);
  } catch (error) {
    const isStale =
      error instanceof Error &&
      (error.message.includes("This extension instance is stale") ||
        error.message.includes("This extension ctx is stale"));
    if (!isStale) throw error;
    rt.currentCtx = null;
    rt.lastLayoutWidth = width;
    rt.layoutParts = null;
    rt.lastLayoutResult = { topContent: "", secondaryContent: "" };
    rt.lastLayoutTimestamp = now;
    rt.layoutDirty = false;
    rt.forceNextLayoutRecompute = false;
    return rt.lastLayoutResult;
  }

  rt.lastLayoutWidth = width;
  const appearance = resolveAppearanceMix(
    effectiveAppearanceMix(config.appearance, config.preset),
  );
  const options = {
    separatorStyle: config.separator ?? presetDef.separator,
    signal: { ...appearance.signal, indicator: config.indicator },
    ascii: effectiveAsciiGlyphs(config.appearance, config.preset, rt.motionPolicy, hasNerdFonts()),
    layout: config.layout,
    disabledSegments: config.disabledSegments,
    motionTokens: appearance.tokens,
    density: config.appearance.footerDensity ?? "medium",
    focus: config.appearance.footerFocus ?? "balanced",
    width,
  };
  const parts = buildStatusLineParts(segmentCtx, presetDef, options);
  rt.layoutParts = { parts, options };
  rt.lastLayoutResult = composeStatusLine(
    parts,
    renderActivity(rt.signal, options.signal, options.ascii, width, now, options.motionTokens),
    width,
    options,
  );
  rt.lastLayoutTimestamp = now;
  rt.layoutDirty = false;
  rt.forceNextLayoutRecompute = false;

  return rt.lastLayoutResult;
}

export function renderPowerlineStatusLines(
  rt: RuntimeState,
  width: number,
): string[] {
  if (!rt.currentCtx || !rt.footerDataRef) return [];

  const statuses = rt.footerDataRef.getExtensionStatuses();
  if (!statuses || statuses.size === 0) return [];
  const hiddenExtensionStatusKeys = collectHiddenExtensionStatusKeys(
    config.customItems,
  );

  const notifications: string[] = [];
  const now = Date.now();
  const paint = rt.paint.getPaint(now);
  for (const value of getNotificationExtensionStatuses(
    statuses,
    hiddenExtensionStatusKeys,
  )) {
    const lineContent = ` ${value}`;
    if (visibleWidth(lineContent) <= width) {
      notifications.push(decoratePowerlineLine(lineContent, paint, now));
    }
  }

  return notifications;
}

export function renderPowerlinePrimaryLines(
  rt: RuntimeState,
  width: number,
  theme: Theme,
): string[] {
  if (!rt.currentCtx) return [];

  const layout = getResponsiveLayout(rt, width, theme);
  if (!layout.topContent) return [];
  const now = Date.now();
  const paint = rt.paint.getPaint(now);
  // Multi-row rail (sigil) arrives as \n-joined text; the editor wants one
  // string per visual line.
  return layout.topContent
    .split("\n")
    .map((line) => decoratePowerlineLine(line, paint, now));
}

export function renderPowerlineSecondaryLines(
  rt: RuntimeState,
  width: number,
  theme: Theme,
): string[] {
  if (!rt.currentCtx) return [];

  const layout = getResponsiveLayout(rt, width, theme);
  if (!layout.secondaryContent) return [];
  const now = Date.now();
  const paint = rt.paint.getPaint(now);
  return layout.secondaryContent
    .split("\n")
    .map((line) => decoratePowerlineLine(line, paint, now));
}

export function renderPowerlineQueuePreviewLines(
  rt: RuntimeState,
  width: number,
  theme: Theme,
): string[] {
  if (!rt.currentCtx) return [];
  const summary = rt.queueStore.summarize(
    getQueueContext(rt.currentCtx),
    rt.powerlineCompacting,
  );
  if (!summary.leadingText) return [];

  const prefix =
    summary.leadingStatus === "blocked" || summary.leadingStatus === "failed"
      ? "blocked: "
      : summary.leadingStatus === "delivering"
        ? "sending: "
        : summary.leadingIntent === "idea"
          ? "idea: "
          : "queued: ";
  const text = `${prefix}${summary.leadingText.replace(/\s+/g, " ").trim()}`;
  const color =
    summary.leadingStatus === "blocked" || summary.leadingStatus === "failed"
      ? "warning"
      : "dim";
  return [
    ` ${theme.fg(color, truncateToWidth(text, Math.max(1, width - 1), "…"))}`,
  ];
}

export function renderBashTranscriptLines(
  rt: RuntimeState,
  width: number,
  theme: Theme,
): string[] {
  if (!rt.bashModeActive) return [];

  const snapshot = rt.bashTranscript.recentCommands(4);
  if (snapshot.commands.length === 0) return [];

  const lines: string[] = [];
  if (snapshot.truncatedCommands > 0) {
    lines.push(
      ` ${theme.fg("dim", `… ${snapshot.truncatedCommands} earlier command${snapshot.truncatedCommands === 1 ? "" : "s"} truncated`)}`,
    );
  }

  const recentCommands = snapshot.commands;
  for (const command of recentCommands) {
    const promptGlyph =
      (rt.shellSession?.state.shellName ?? "shell") === "fish" ? ">" : "$";
    const status =
      command.exitCode === null
        ? theme.fg("accent", "running")
        : command.exitCode === 0
          ? theme.fg("success", "ok")
          : theme.fg("error", `exit ${command.exitCode}`);
    const statusWidth = visibleWidth(status);
    const commandLine = truncateToWidth(
      command.command.replace(/\s+/g, " ").trim(),
      Math.max(1, width - statusWidth - 6),
      "…",
    );
    lines.push(
      truncateToWidth(
        ` ${theme.fg("accent", promptGlyph)} ${commandLine} ${theme.fg("dim", "(")}${status}${theme.fg("dim", ")")}`,
        width,
        "…",
      ),
    );

    // recentCommands already tails output to the store's outputTail (6).
    for (const outputLine of command.output) {      lines.push(
        `   ${truncateToWidth(outputLine, Math.max(1, width - 3), "…")}`,
      );
    }
  }

  return lines.slice(-16);
}

export function renderLastPromptLines(
  rt: RuntimeState,
  width: number,
): string[] {
  if (rt.bashModeActive || !rt.showLastPrompt || !rt.lastUserPrompt) return [];

  const reset = colorEnabled() ? ansi.reset : "";
  const prefix = ` ${getFgAnsiCode("sep")}↳${reset} `;
  const availableWidth = width - visibleWidth(prefix);
  if (availableWidth < 10) return [];

  let promptText = rt.lastUserPrompt.replace(/\s+/g, " ").trim();
  if (!promptText) return [];

  promptText = truncateToWidth(promptText, availableWidth, "…");

  const motionPrompt = decorateKeywordLine(
    promptText,
    rt.paint.getSettings(),
    Date.now(),
    undefined,
    undefined,
    rt.motionPolicy,
  );
  const styledPrompt =
    motionPrompt === promptText
      ? `${getFgAnsiCode("sep")}${promptText}${reset}`
      : motionPrompt;
  const line = `${prefix}${styledPrompt}`;
  return [truncateToWidth(line, width, "…")];
}
