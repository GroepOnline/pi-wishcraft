// native-indicator.ts
// Drives Pi's own working spinner (`ctx.ui.setWorkingIndicator`) from the
// `wishcraft.workingIndicatorStyle` setting and the active motion policy.
// Pi owns the animation timer; this only hands it frames once per run, so it
// never competes with the MotionScheduler and idle sessions cost zero ticks.

import { effectiveLevel, framesOf, getMotion, prefersAsciiGlyphs } from "../motion/index.ts";
import type { MotionPolicy } from "../motion/index.ts";
import type { ResolvedAppearance } from "../config/types.ts";
import { colorEnabled } from "../theme/colors.ts";

/** Dense braille blocks whose missing dot travels, so the pair reads at cell size. */
const BRAILLE_BLOCK = ["⠿", "⣷", "⠿", "⣯"] as const;
import { hasNerdFonts } from "../theme/icons.ts";
import { fgRgbCode, mixOklab } from "../theme/colors.ts";
import { tokenRgb } from "../theme/token-palette.ts";
import { nativeWorkingIndicator } from "./frames.ts";
import { isPatternStyle, patternFrames } from "./patterns.ts";
import type { NativeIndicatorSpec, WorkingIndicatorStyle } from "./frames.ts";
import { vibeState } from "./storage.ts";
import { debugLog } from "../extension/core/debug-log.ts";

type NativeIndicatorUi = {
  setWorkingIndicator?: (options?: { frames?: string[]; intervalMs?: number }) => void;
  theme?: { fg?: (color: "accent", text: string) => string };
};

/**
 * Catalog frames for the `motion` style. Resolved from the Motion Catalog so
 * the native spinner runs the same glyphs as the status rail instead of a
 * second, divergent animation.
 */
function motionSpec(motionId: string | undefined): NativeIndicatorSpec | undefined {
  if (!motionId) return undefined;
  const def = getMotion(motionId);
  if (!def) return undefined;
  const frames = framesOf(def);
  if (frames.length === 0) return undefined;
  return { frames: [...frames], intervalMs: def.generator?.intervalMs ?? 100 };
}

export function resolveNativeWorkingIndicator(
  style: WorkingIndicatorStyle,
  policy: MotionPolicy,
  appearance: ResolvedAppearance,
): NativeIndicatorSpec {
  const level = effectiveLevel(policy);
  // Braille needs a font that draws the block; punctuation patterns do not, so
  // only an explicit ASCII preference or a plain policy forces them to fall back.
  const strictAscii = appearance.glyphs.mode === "ascii" || policy.lowColor || policy.screenReader;
  const brailleTerminal = hasNerdFonts() || /^(truecolor|24bit)$/i.test(process.env.COLORTERM ?? "");
  const ascii = strictAscii || (style === "weave" && prefersAsciiGlyphs(policy, brailleTerminal));
  if (style === "weave" && level === "full" && !ascii && !policy.noColor && colorEnabled()) {
    // Prepaint both orbits once; Pi's native clock plays them. Each cell carries
    // a point of light, and the two cells trade brightness as it passes.
    const steps = BRAILLE_BLOCK.length;
    const count = steps * 18;
    const hot = tokenRgb("motionHot", appearance.tokens);
    const cool = tokenRgb("motionTrail", appearance.tokens);
    const frames = Array.from({ length: count }, (_, index) => {
      const phase = index / count;
      const step = Math.floor(phase * steps * 2) % steps;
      const heat = (1 + Math.cos(4 * Math.PI * phase)) / 2;
      const cell = (position: number, strength: number) =>
        `${fgRgbCode(mixOklab(cool, hot, strength))}${BRAILLE_BLOCK[position]}`;
      return `${cell(step, heat)}${cell((step + 2) % steps, 1 - heat)}\x1b[39m`;
    });
    return { frames, intervalMs: 34 };
  }
  if (isPatternStyle(style)) {
    return patternFrames(style, appearance.tokens, strictAscii, level === "full" && !policy.reducedMotion);
  }
  const motionId = appearance.motion.thinking ?? appearance.signal.animation;
  return nativeWorkingIndicator(style, level, ascii, style === "motion" && !ascii ? motionSpec(motionId) : undefined);
}

export function applyNativeWorkingIndicator(
  ui: NativeIndicatorUi | undefined,
  policy: MotionPolicy,
  appearance: ResolvedAppearance,
): void {
  if (!ui?.setWorkingIndicator) return;
  try {
    const spec = resolveNativeWorkingIndicator(vibeState.config.workingIndicatorStyle, policy, appearance);
    // Custom frames render verbatim, so colour them like Pi's default spinner.
    const paint = (frame: string): string => {
      if (frame.startsWith("\x1b[") || policy.noColor || !colorEnabled()) return frame;
      try {
        return ui.theme?.fg?.("accent", frame) ?? frame;
      } catch {
        return frame;
      }
    };
    ui.setWorkingIndicator({ frames: spec.frames.map(paint), intervalMs: spec.intervalMs });
  } catch (error) {
    debugLog("[working-vibes] native indicator failed:", error);
  }
}

export function resetNativeWorkingIndicator(ui: NativeIndicatorUi | undefined): void {
  try {
    ui?.setWorkingIndicator?.();
  } catch (error) {
    debugLog("[working-vibes] native indicator reset failed:", error);
  }
}
