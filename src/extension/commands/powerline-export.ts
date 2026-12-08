import { copyToClipboard } from "@earendil-works/pi-coding-agent";
import type { SelectItem } from "@earendil-works/pi-tui";

import { getPreset } from "../../config/presets.ts";
import {
  mergeSegmentsWithCustomItems,
  type PowerlineConfig,
} from "../../config/powerline-config.ts";
import type { AppearanceMixConfig, AppearanceAccessibility, StatusLineSegmentId, StatusLineSegmentOptions } from "../../config/types.ts";
import { config } from "../core/state.ts";
import { showSelectOverlay } from "../ui/menu-views.ts";

/**
 * A settings-ready snapshot of the currently rendered powerline look. Pasted
 * under `powerline` it reproduces the same preset + effective layout + labels
 * (disabled segments are already filtered out of the layout groups).
 */
export interface PowerlineExportSnippet {
  preset: string;
  /** Included only when the user explicitly overrode the preset separator. */
  separator?: string;
  layout: {
    left: StatusLineSegmentId[];
    right: StatusLineSegmentId[];
    secondary?: StatusLineSegmentId[];
  };
  /** Included only when at least one label is configured. */
  segmentLabels?: Record<string, string>;
  /** Included only when operator segment formatting differs from preset defaults. */
  segmentOptions?: StatusLineSegmentOptions;
  /** Enterprise visual mix and direct token/chrome/signal/welcome overrides. */
  appearance?: AppearanceMixConfig;
  accessibility?: AppearanceAccessibility;
  indicator?: string;
  motionLevel?: string;
  deckSky?: boolean;
  /** User presets are exported with the snippet so a custom active preset remains paste-ready. */
  presets?: PowerlineConfig["presets"];
}

function cleanAppearance(appearance: AppearanceMixConfig): AppearanceMixConfig | undefined {
  const clean: AppearanceMixConfig = { ...appearance };
  delete clean.accessibility;
  if (clean.chromeFrame === "rounded") delete clean.chromeFrame;
  if (clean.chromeDensity === "medium") delete clean.chromeDensity;
  if (clean.footerDensity === "medium") delete clean.footerDensity;
  if (clean.footerFocus === "balanced") delete clean.footerFocus;
  for (const key of Object.keys(clean) as Array<keyof AppearanceMixConfig>) {
    const value = clean[key];
    if (value === undefined || (typeof value === "object" && value !== null && Object.keys(value).length === 0)) delete clean[key];
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

function cleanAccessibility(accessibility: AppearanceAccessibility): AppearanceAccessibility | undefined {
  const clean = Object.fromEntries(Object.entries(accessibility).filter(([, value]) => value !== undefined)) as AppearanceAccessibility;
  return Object.keys(clean).length > 0 ? clean : undefined;
}

/** Resolve the effective segment layout for the current config (pure). */
export function buildPowerlineExportSnippet(
  cfg: PowerlineConfig,
): PowerlineExportSnippet {
  const presetDef = getPreset(cfg.preset);
  const merged = mergeSegmentsWithCustomItems(presetDef, cfg.customItems, {
    layout: cfg.layout,
    disabledSegments: cfg.disabledSegments,
  });

  const layout: PowerlineExportSnippet["layout"] = {
    left: [...merged.leftSegments],
    right: [...merged.rightSegments],
  };
  if (merged.secondarySegments.length > 0) {
    layout.secondary = [...merged.secondarySegments];
  }

  const snippet: PowerlineExportSnippet = { preset: cfg.preset, layout };
  if (cfg.separator) snippet.separator = cfg.separator;
  if (Object.keys(cfg.segmentLabels).length > 0) {
    snippet.segmentLabels = { ...cfg.segmentLabels };
  }
  if (Object.keys(cfg.segmentOptions).length > 0) {
    snippet.segmentOptions = structuredClone(cfg.segmentOptions);
  }
  const appearance = cleanAppearance(cfg.appearance);
  if (appearance) snippet.appearance = appearance;
  const accessibility = cleanAccessibility(cfg.accessibility);
  if (accessibility) snippet.accessibility = accessibility;
  if (cfg.indicator && cfg.indicator !== "rail") snippet.indicator = cfg.indicator;
  if (cfg.motionLevel !== "full") snippet.motionLevel = cfg.motionLevel;
  if (cfg.deckSky) snippet.deckSky = true;
  if (cfg.presets[cfg.preset]) snippet.presets = { [cfg.preset]: cfg.presets[cfg.preset]! };
  return snippet;
}

/** Pretty-print the export as the JSON users paste into settings.json. */
export function formatPowerlineExport(snippet: PowerlineExportSnippet): string {
  return JSON.stringify(snippet, null, 2);
}

/** Review the export in a scrollable overlay; Enter copies the full snippet. */
export async function runPowerlineExport(ctx: any): Promise<void> {
  const snippet = buildPowerlineExportSnippet(config);
  const json = formatPowerlineExport(snippet);
  const lines = json.split("\n");
  const items: SelectItem[] = lines.map((line) => ({
    label: line,
    value: line,
  }));

  const picked = await showSelectOverlay(
    ctx,
    "Powerline export",
    "↑↓ scroll · enter copy full snippet · esc close",
    items,
    Math.min(items.length, 24),
  );
  if (!picked) return;

  let copied = false;
  try {
    await copyToClipboard(json);
    copied = true;
  } catch {
    copied = false;
  }
  ctx.ui.notify(
    copied
      ? "Powerline config copied to clipboard"
      : "Could not copy to clipboard; the snippet is shown above",
    copied ? "info" : "warning",
  );
}
