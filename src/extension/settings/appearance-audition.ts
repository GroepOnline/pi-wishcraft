import { effectiveAppearanceMix, liveColorScheme, resolveAppearanceMix } from "../../config/appearance.ts";
import type { PowerlineConfig } from "../../config/parse.ts";
import { getPreset } from "../../config/presets.ts";
import { isStructuralPresetName } from "../../config/structural-presets.ts";
import type { AppearanceMixConfig, ThemeLike } from "../../config/types.ts";
import { tr } from "../../i18n/index.ts";
import type { MotionPolicy } from "../../motion/types.ts";
import { prefersAsciiGlyphs } from "../../motion/policy.ts";
import { hasNerdFonts } from "../../theme/icons.ts";
import { renderActivity } from "../../render/motion-rail.ts";
import { SIGNAL_INDICATORS, type SignalIndicator } from "../../config/indicator-values.ts";
import { createSignalRuntime } from "../../signal/controller.ts";
import { colorEnabled } from "../../theme/colors.ts";
import { applyColor, getDefaultColors } from "../../theme/theme.ts";

const SCENES = [
  { path: "src/", label: "edit", context: "24%", role: "context", event: "streaming" },
  { path: "tests/", label: "test", context: "78%", role: "contextWarn", event: "tool.start" },
  { path: "docs/", label: "compact", context: "96%", role: "contextError", event: "compact" },
] as const;

/** Compare identical fixture data; never dispatch to the session signal or schedule frames. */
export function appearanceAudition(
  config: Pick<PowerlineConfig, "preset" | "appearance" | "indicator">, setting: string, candidate: string,
  { sceneIndex, policy, theme, width }: { sceneIndex: number; policy: MotionPolicy; theme: ThemeLike; width: number },
): string[] {
  const layer = setting === "appearance.palette" ? "palette" : setting === "appearance.signalLayout" ? "signalLayout" : null;
  const indicator = setting === "signal.indicator";
  if (indicator ? !SIGNAL_INDICATORS.includes(candidate as SignalIndicator) : !layer || !isStructuralPresetName(candidate)) return [];
  const scene = SCENES[sceneIndex % SCENES.length]!;
  const plain = policy.noColor || policy.lowColor || policy.screenReader || !colorEnabled();
  const sample = (appearance: AppearanceMixConfig, choice = config.indicator ?? "rail") => {
    const mix = effectiveAppearanceMix(appearance, config.preset);
    if (layer === "palette") {
      const colors = liveColorScheme(getPreset(config.preset), mix, config.preset, getDefaultColors);
      const paint = (role: "model" | "path" | typeof scene.role, value: string) => plain ? value : applyColor(theme, colors[role] ?? "text", value);
      const name = mix.palette ?? mix.base ?? config.preset;
      return `${name}   ${paint("model", "Pi")}  ${paint("path", scene.path)}  ${paint(scene.role, `ctx ${scene.context}`)}${plain ? `  (${colors.model})` : ""}`;
    }
    const resolved = resolveAppearanceMix(mix);
    const { signal } = resolved;
    const eventMotion = resolved.motion[scene.event] ?? signal.animation;
    const name = indicator ? choice : signal.layout;
    if (plain) return `${name} · ${eventMotion} · ${scene.label}`;
    const runtime = createSignalRuntime(0);
    runtime.active = true;
    runtime.event = scene.event;
    runtime.activity = scene.label;
    runtime.motionId = eventMotion;
    runtime.tick = 6;
    return `${name}   ${renderActivity(runtime, { ...signal, indicator: choice }, prefersAsciiGlyphs(policy, hasNerdFonts()), width, 0)}`;
  };
  return [
    `${tr("config.audition.now", "Now")}  ${sample(config.appearance)}`,
    `${tr("config.audition.try", "Try")}  ${layer ? sample({ ...config.appearance, [layer]: candidate }) : sample(config.appearance, candidate as NonNullable<PowerlineConfig["indicator"]>)}`,
  ];
}
