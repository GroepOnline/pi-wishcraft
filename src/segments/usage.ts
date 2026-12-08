import type { SegmentContext, StatusLineSegment } from "../config/types.ts";
import { getIcons } from "../theme/icons.ts";
import { formatUsdCost } from "../usage/rates.ts";
import { costColorForBudget, tokenBudgetLevel } from "../usage/token-budget.ts";
import { ansi, colorEnabled } from "../theme/colors.ts";
import { color, withIcon, formatTokens } from "./shared.ts";

// ═══════════════════════════════════════════════════════════════════════════
// Segment Implementations
// ═══════════════════════════════════════════════════════════════════════════

export const tokenInSegment: StatusLineSegment = {
  id: "token_in",
  render(ctx) {
    const icons = getIcons();
    const { input } = ctx.usageStats;
    if (!input) return { content: "", visible: false };

    const content = withIcon(icons.input, formatTokens(input));
    return { content: color(ctx, "tokens", content), visible: true };
  },
};

export const tokenOutSegment: StatusLineSegment = {
  id: "token_out",
  render(ctx) {
    const icons = getIcons();
    const { output } = ctx.usageStats;
    if (!output) return { content: "", visible: false };

    const content = withIcon(icons.output, formatTokens(output));
    return { content: color(ctx, "tokens", content), visible: true };
  },
};

export const tokenTotalSegment: StatusLineSegment = {
  id: "token_total",
  render(ctx) {
    const icons = getIcons();
    const { input, output, cacheRead, cacheWrite } = ctx.usageStats;
    const total = input + output + cacheRead + cacheWrite;
    if (!total) return { content: "", visible: false };

    const content = withIcon(icons.tokens, formatTokens(total));
    return { content: color(ctx, "tokens", content), visible: true };
  },
};

export const costSegment: StatusLineSegment = {
  id: "cost",
  render(ctx) {
    const cost = ctx.usageStats.cost + (ctx.usageStats.subagentCost ?? 0);
    const usingSubscription = ctx.usingSubscription;

    if (!cost && !usingSubscription) {
      return { content: "", visible: false };
    }

    const reportedCost =
      cost > 0 ? formatUsdCost(cost, ctx.options.cost?.currency) : null;
    const budgetLevel = tokenBudgetLevel(
      ctx.tokenBudget?.dailyUsed ?? 0,
      ctx.tokenBudget?.dailyLimit ?? null,
    );
    const costColor = costColorForBudget(budgetLevel.level);
    if (!usingSubscription) {
      return reportedCost
        ? { content: color(ctx, costColor, reportedCost), visible: true }
        : { content: "", visible: false };
    }

    const subscriptionDisplay =
      ctx.options.cost?.subscriptionDisplay ?? "subscription";
    if (subscriptionDisplay === "reported-cost" && reportedCost) {
      return { content: color(ctx, costColor, reportedCost), visible: true };
    }
    if (subscriptionDisplay === "both" && reportedCost) {
      return {
        content: color(ctx, costColor, `${reportedCost} (sub)`),
        visible: true,
      };
    }

    return { content: color(ctx, costColor, "(sub)"), visible: true };
  },
};

export const contextPctSegment: StatusLineSegment = {
  id: "context_pct",
  render(ctx) {
    if (ctx.customCompactionEnabled) return { content: "", visible: false };

    const icons = getIcons();
    const { contextTokens, contextPercent, contextWindow, contextApproximate } = ctx;
    if (!contextWindow) {
      return { content: "", visible: false };
    }

    const autoIcon =
      ctx.autoCompactEnabled && icons.auto ? ` ${icons.auto}` : "";
    const percentOnly = ctx.options.context?.format === "percent";
    const hasKnown = contextTokens !== null && contextPercent !== null;
    const approx = contextApproximate ? "~" : "";
    // "full" (default): tokens/window + one-decimal percentage + auto-compact icon.
    // "percent": bare rounded percentage, threshold-colored, no icons.
    // Unknown context (null): "?" — an estimate shows "~x%".
    const text = percentOnly
      ? hasKnown
        ? `${approx}${Math.round(contextPercent)}%`
        : "?"
      : hasKnown
        ? `${approx}${Math.round(contextPercent)}% ${formatTokens(contextTokens)}/${formatTokens(contextWindow)}${autoIcon}`
        : `?/${formatTokens(contextWindow)}`;

    // Icon outside color, text inside - use semantic colors for thresholds
    let content: string;
    const colored = (semantic: "context" | "contextWarn" | "contextError") =>
      percentOnly
        ? color(ctx, semantic, text)
        : withIcon(icons.context, color(ctx, semantic, text));
    let semantic: "context" | "contextWarn" | "contextError";
    if (hasKnown && contextPercent > 90) {
      semantic = "contextError";
    } else if (hasKnown && contextPercent > 70) {
      semantic = "contextWarn";
    } else {
      semantic = "context";
    }
    const baseContent = colored(semantic);

    // Append a compact 8-cell fill bar so usage is scannable at a glance.
    // Filled cells use the semantic color, empty cells use the muted separator.
    // No bar for unknown ("?") — nothing real to fill.
    const meter = ctx.options.context?.meter ?? (ctx.accessibility?.ascii === true ? "ascii" : "bar");
    const bar = hasKnown && meter !== "text"
      ? contextFillBar(contextPercent, (s) => color(ctx, s, ""), meter)
      : "";
    content =
      percentOnly || !hasKnown || meter === "text" ? baseContent : `${baseContent} ${bar}`;

    return { content, visible: true };
  },
};

/**
 * Compact 8-cell context fill bar. Filled cells track the usage percentage;
 * the cell color follows the threshold (normal/warn/error) so the bar doubles
 * as a glanceable usage meter alongside the numeric readout.
 */
function contextFillBar(
  percent: number,
  colorFn: (semantic: "context" | "contextWarn" | "contextError") => string,
  meter: "bar" | "ascii" = "bar",
): string {
  let semantic: "context" | "contextWarn" | "contextError";
  if (percent > 90) {
    semantic = "contextError";
  } else if (percent > 70) {
    semantic = "contextWarn";
  } else {
    semantic = "context";
  }
  return fillBar(percent, semantic, colorFn, meter);
}

/**
 * Draw the 8-cell bar for an already-resolved semantic color. Thresholds are
 * the caller's contract: the budget segment uses its own (80/100) so the bar
 * never disagrees with the label color next to it.
 */
function fillBar(
  percent: number,
  semantic: "context" | "contextWarn" | "contextError",
  colorFn: (semantic: "context" | "contextWarn" | "contextError") => string,
  meter: "bar" | "ascii" = "bar",
): string {
  const CELLS = 8;
  // Clamp to the bar's cell count: percentages above 100 must not grow the
  // status line, and negative percentages must not underflow the empty run.
  const filled = Math.max(0, Math.min(CELLS, Math.round((percent / 100) * CELLS)));
  // Filled cells are left-aligned, so we can emit them as one colored run,
  // then the empty cells as another: just two color codes total, not one per cell.
  const filledColor = colorFn(semantic);
  const emptyColor = colorFn("context");
  const reset = colorEnabled() ? ansi.reset : "";
  const filledGlyph = meter === "ascii" ? "#" : "▓";
  const emptyGlyph = meter === "ascii" ? "-" : "░";
  const filledRun = filled > 0 ? `${filledColor}${filledGlyph.repeat(filled)}${reset}` : "";
  const emptyRun = filled < CELLS ? `${emptyColor}${emptyGlyph.repeat(CELLS - filled)}${reset}` : "";
  return `${filledRun}${emptyRun}`;
}

export const budgetSegment: StatusLineSegment = {
  id: "budget",
  /** Render daily token use, or hide the segment when no positive limit exists. */
  render(ctx) {
    const budget = ctx.tokenBudget;
    if (!budget || !budget.dailyLimit || budget.dailyLimit <= 0) {
      return { content: "", visible: false };
    }
    const percent = Math.max(0, Math.min(100, (budget.dailyUsed / budget.dailyLimit) * 100));
    const level = tokenBudgetLevel(budget.dailyUsed, budget.dailyLimit);
    // The bar must follow the same threshold contract as the label
    // (costColorForBudget via tokenBudgetLevel: warning from 80%, error only
    // at 100%): reusing the context bar's 70/90 thresholds would color the
    // bar error while the label next to it still reads warning.
    const semantic: "context" | "contextWarn" | "contextError" =
      level.level >= 100 ? "contextError" : level.level >= 80 ? "contextWarn" : "context";
    const bar = fillBar(percent, semantic, (s) => color(ctx, s, ""));
    const text = `budget ${Math.round(percent)}%`;
    return { content: `${color(ctx, costColorForBudget(level.level), text)} ${bar}`, visible: true };
  },
};

export const contextTotalSegment: StatusLineSegment = {
  id: "context_total",
  render(ctx) {
    if (ctx.customCompactionEnabled) return { content: "", visible: false };

    const icons = getIcons();
    const window = ctx.contextWindow;
    if (!window) return { content: "", visible: false };

    return {
      content: color(
        ctx,
        "context",
        withIcon(icons.context, formatTokens(window)),
      ),
      visible: true,
    };
  },
};

function hitRatePercent(
  input: number,
  cacheRead: number,
  cacheWrite: number,
): number | undefined {
  const prompt = input + cacheRead + cacheWrite;
  if (prompt === 0) return undefined;
  return (cacheRead / prompt) * 100;
}

function percentText(rate: number | undefined): string {
  return rate === undefined ? "--" : `${rate.toFixed(0)}%`;
}

/** Cache-write tokens are prompt tokens that missed — count them in the base. */
function colorHitRate(
  ctx: SegmentContext,
  rate: number | undefined,
  content: string,
): string {
  if (rate === undefined) return color(ctx, "tokens", content);
  const key = rate < 30 ? "cacheHitError" : rate < 70 ? "cacheHitWarn" : "cacheHit";
  return color(ctx, key, content);
}

export const cacheReadSegment: StatusLineSegment = {
  id: "cache_read",
  render(ctx) {
    const icons = getIcons();
    const { cacheRead, cacheWrite, input } = ctx.usageStats;
    const format = ctx.options.cache_read?.format ?? "tokens";

    if (format === "request" || format === "session-request") {
      // "request" shows only the latest request's cache split — the session
      // totals belong to "session-request" and are not a valid fallback.
      const src =
        format === "request"
          ? ctx.lastRequestCache
          : { input, cacheRead, cacheWrite };
      if (!src || (!src.cacheRead && !src.cacheWrite)) {
        return { content: "", visible: false };
      }
      const rate = hitRatePercent(src.input, src.cacheRead, src.cacheWrite);
      const content = [
        icons.cache,
        `${formatTokens(src.cacheRead)} ${percentText(rate)}`,
      ]
        .filter(Boolean)
        .join(" ");
      return { content: colorHitRate(ctx, rate, content), visible: true };
    }

    if (!cacheRead) return { content: "", visible: false };
    const rate = hitRatePercent(input, cacheRead, cacheWrite);
    const hitRate = percentText(rate);

    let content: string;
    if (format === "percent") {
      content = [icons.cache, hitRate].filter(Boolean).join(" ");
      return { content: colorHitRate(ctx, rate, content), visible: true };
    }
    // One mark, not two: `⟳ ↑ 96k` spent a second icon saying what the cache
    // mark already says.
    const tokens = [icons.cache, formatTokens(cacheRead)].filter(Boolean).join(" ");
    content = format === "both" ? `${tokens} (${hitRate})` : tokens;
    return { content: color(ctx, "tokens", content), visible: true };
  },
};

export const cacheWriteSegment: StatusLineSegment = {
  id: "cache_write",
  render(ctx) {
    const icons = getIcons();
    const { cacheWrite } = ctx.usageStats;
    if (!cacheWrite) return { content: "", visible: false };

    const parts = [icons.cache, icons.output, formatTokens(cacheWrite)].filter(
      Boolean,
    );
    const content = parts.join(" ");
    return { content: color(ctx, "tokens", content), visible: true };
  },
};
