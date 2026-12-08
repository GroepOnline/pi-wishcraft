import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { matchesKey, SelectList, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { parsePowerlineConfig } from "../../config/parse.ts";
import { PRESET_NAMES } from "../core/state.ts";
import { appearanceAudition } from "./appearance-audition.ts";
import { settingHint, settingLabel } from "../../config/settings-registry.ts";
import { tr } from "../../i18n/index.ts";
import type { RuntimeState } from "../core/types.ts";
import { applyOverlayQueryKey, overlaySelectListTheme, renderOverlayBox } from "../../surfaces/overlay-components.ts";
import { renderPowerlinePrimaryLines } from "../ui/status-line-renderers.ts";
import { getWishcraftArgumentCompletions, parseConfigCliArgs, runConfigCli, refreshAfterConfigWrite } from "./config-cli.ts";
import { inspectSetting, sourceWord } from "./config-cli-read.ts";
import { coerceConfigValue, displayValue, nextToggleValue, readConfigPath, writeConfigPath } from "./config-paths.ts";
import { getProjectSettingsPath, getSettingsPath, mergeSettings, readSettingsFile } from "./settings-io.ts";
import { buildConfigGroups, type ConfigItem, type ConfigValue } from "./wishcraft-config-items.ts";

import { openWishcraftDeck } from "../ui/deck/index.ts";
import { parseDeckRouteArg } from "../ui/deck/routes.ts";
import { runConfigDoctor } from "./config-doctor.ts";
import { runSetupWizard } from "./setup-wizard.ts";

export * from "./wishcraft-config-items.ts";
export * from "./config-paths.ts";

export function safeStatusPreview(rt: RuntimeState, width: number, theme: Theme): string[] {
  if (!rt.currentCtx) return [];
  try { return renderPowerlinePrimaryLines(rt, width, theme); } catch { return []; }
}

export async function showWishcraftConfig(rt: RuntimeState, ctx: ExtensionContext): Promise<void> {
  const cwd = ctx.cwd;
  const load = () => {
    const global = readSettingsFile(getSettingsPath());
    const project = readSettingsFile(getProjectSettingsPath(cwd));
    const settings = mergeSettings(global, project);
    const rows = buildConfigGroups(settings).flatMap(({ title, items }) => items.map(item => ({
      item, title, label: settingLabel(item), info: inspectSetting(global, project, item.path),
      terms: [title, item.id, item.path, item.label, settingLabel(item), settingHint(item)].join(" ").toLowerCase(),
    })));
    return { rows, settings, project, powerline: parsePowerlineConfig(settings.powerline, PRESET_NAMES) };
  };
  let snapshot = load();
  await ctx.ui.custom<null>((tui, theme, _kb, done) => {
    let rows = snapshot.rows;
    let cursor = 0;
    let query = "";
    let savedOnly = false;
    let scene = 0;
    let mode: "browse" | "search" | "edit" | "reset" = "browse";
    let buffer = "";
    let picker: SelectList | undefined;
    const filter = (path?: string) => {
      const terms = query.toLowerCase().trim().split(/\s+/);
      rows = snapshot.rows.filter(row => (!savedOnly || row.info.source !== "default") && terms.every(term => row.terms.includes(term)));
      cursor = Math.max(0, rows.findIndex(row => row.item.path === path));
    };
    const save = (item: ConfigItem, value: ConfigValue) => {
      if (!writeConfigPath(cwd, item.path, value)) {
        ctx.ui.notify(`${settingLabel(item)} ${tr("config.notSaved", "not saved (settings.json?)")}`, "warning");
        return;
      }
      refreshAfterConfigWrite(rt, cwd, item.path);
      snapshot = load();
      filter(item.path);
      mode = "browse";
      picker = undefined;
      const current = readConfigPath(snapshot.settings, item.path);
      ctx.ui.notify(`${settingLabel(item)}: ${displayValue(item, current)} (${tr("config.saved", "saved")})`, "info");
    };
    const edit = (item: ConfigItem) => {
      const value = readConfigPath(snapshot.settings, item.path);
      if (item.kind === "toggle") return save(item, nextToggleValue(item, value));
      mode = "edit";
      if (item.kind === "select") {
        scene = 0;
        picker = new SelectList(item.choices.map(choice => ({ label: choice, value: choice })), Math.max(2, Math.min(8, tui.terminal.rows - 12)), overlaySelectListTheme(theme));
        picker.setSelectedIndex(Math.max(0, item.choices.indexOf(String(value ?? item.defaultValue))));
        picker.onSelect = choice => save(item, choice.value);
        picker.onCancel = () => { picker = undefined; mode = "browse"; };
      } else buffer = value === null ? "" : String(value);
    };
    const pageSize = () => Math.min(10, Math.max(2, tui.terminal.rows - 13));
    return {
      invalidate: () => picker?.invalidate(),
      render(width) {
        const inner = Math.max(1, width - 2);
        const body: string[] = [];
        const row = rows[cursor];
        const title = tr("config.title", "Wishcraft · configuration");
        let hint = tr("config.hint.browsing", "/ find · * saved · enter edit · r reset · esc close");
        if (row && (mode === "edit" || mode === "reset")) {
          body.push(theme.bold(row.label), theme.fg("dim", row.item.path));
          if (mode === "reset") {
            body.push(tr("config.reset", "Remove the override from {source}?", { source: sourceWord(row.info.source) }));
            hint = tr("config.confirmReset", "enter remove · esc cancel");
          } else if (picker) {
            body.push(...picker.render(inner));
            const audition = appearanceAudition(snapshot.powerline, row.item.id, picker.getSelectedItem()?.value ?? "", { sceneIndex: scene, policy: rt.motionPolicy, theme, width: inner, currentValue: String(readConfigPath(snapshot.settings, row.item.path) ?? row.item.defaultValue ?? "") });
            body.push(...audition);
            hint = audition.length && (row.item.id.startsWith("appearance.") || row.item.id === "signal.indicator")
              ? tr("config.audition.keys", "Tab scene · ↑↓ choose · enter save · esc cancel")
              : tr("config.choose", "↑↓ choose · enter save · esc cancel");
          } else {
            body.push(buffer + "▏");
            if (row.item.id.startsWith("appearance.")) {
              body.push(...appearanceAudition(snapshot.powerline, row.item.id, buffer, { sceneIndex: 0, policy: rt.motionPolicy, theme, width: inner }));
            }
            hint = tr("config.hint.editing", "type=value · enter=save · esc=cancel");
          }
        } else {
          if (savedOnly) body.push(theme.bold(tr("config.savedOnly", "Saved settings · * show all")));
          if (query || mode === "search") body.push(theme.fg("accent", `/ ${query}${mode === "search" ? "▏" : ""}`));
          if (mode === "search") hint = tr("config.searchHint", "type to filter · enter browse · esc clear");
          if (!row) body.push(savedOnly && !query ? tr("config.noneSaved", "No saved settings. Press * to browse defaults.") : tr("config.noMatches", "No matching settings. Try a shorter search."));
          else {
            body.push(theme.fg("dim", `${row.title}   ${cursor + 1}/${rows.length}`));
            const size = pageSize();
            const start = Math.max(0, Math.min(cursor - Math.floor(size / 2), rows.length - size));
            rows.slice(start, start + size).forEach(({ item, info, label }, i) => {
              const selected = start + i === cursor;
              const value = truncateToWidth(displayValue(item, readConfigPath(snapshot.settings, item.path)), Math.max(1, Math.floor(inner / 3)));
              const name = truncateToWidth(`${selected ? "›" : " "} ${info.problem ? "⚠ " : ""}${label}`, Math.max(1, inner - visibleWidth(value) - 1));
              const gap = " ".repeat(Math.max(1, inner - visibleWidth(name) - visibleWidth(value)));
              body.push(theme.fg(selected ? "accent" : "text", name) + gap + theme.fg(info.problem ? "warning" : "muted", value));
            });
            const target = Object.hasOwn(snapshot.project, row.item.path.split(".")[0]!) ? "project" : "global";
            body.push(theme.fg("dim", `${sourceWord(target)} · ${row.item.path}`));
            const detail = row.info.problem ?? row.info.hint;
            if (detail) body.push(theme.fg(row.info.problem ? "warning" : "dim", detail));
            if (row.item.restartRequired) body.push(tr("config.restartNeeded", "restart required to take effect"));
            const preview = safeStatusPreview(rt, inner, theme);
            if (preview.length) body.push(theme.fg("dim", tr("config.preview", "live status line")), ...preview);
          }
        }
        return renderOverlayBox(theme, width, { title, body, hint });
      },
      handleInput(data) {
        const row = rows[cursor];
        if (data === "\x03") return done(null);
        if (picker && matchesKey(data, "tab") && (row?.item.id.startsWith("appearance.") || row?.item.id === "signal.indicator")) scene++;
        else if (picker) picker.handleInput(data);
        else if (mode === "search") {
          if (matchesKey(data, "escape")) { query = ""; filter(row?.item.path); mode = "browse"; }
          else if (matchesKey(data, "enter")) mode = "browse";
          else {
            const next = applyOverlayQueryKey(query, data);
            if (next !== null) { query = next; filter(); }
          }
        } else if (mode === "edit" && row) {
          if (matchesKey(data, "escape")) mode = "browse";
          else if (matchesKey(data, "enter")) {
            const result = coerceConfigValue(row.item, readConfigPath(snapshot.settings, row.item.path), buffer);
            if (result.ok) save(row.item, result.value);
            else ctx.ui.notify(result.reason, "warning");
          } else buffer = applyOverlayQueryKey(buffer, data) ?? buffer;
        } else if (mode === "reset" && row) {
          if (matchesKey(data, "escape")) mode = "browse";
          else if (matchesKey(data, "enter")) save(row.item, null);
        } else if (matchesKey(data, "escape")) {
          if (!query) return done(null);
          query = ""; filter(row?.item.path);
        } else if (data === "/") mode = "search";
        else if (data === "*") { savedOnly = !savedOnly; filter(row?.item.path); }
        else if (row) {
          if (matchesKey(data, "up")) cursor = (cursor + rows.length - 1) % rows.length;
          else if (matchesKey(data, "down")) cursor = (cursor + 1) % rows.length;
          else if (matchesKey(data, "pageUp")) cursor = Math.max(0, cursor - pageSize());
          else if (matchesKey(data, "pageDown")) cursor = Math.min(rows.length - 1, cursor + pageSize());
          else if (data === "r") {
            const projectOwnsRoot = Object.hasOwn(snapshot.project, row.item.path.split(".")[0]!);
            if (row.info.source === (projectOwnsRoot ? "project" : "global")) mode = "reset";
            else ctx.ui.notify(tr("config.noOverride", "No override in the active settings file."), "info");
          } else if (matchesKey(data, "enter") || matchesKey(data, "right") ||
            (row.item.kind === "toggle" && (data === " " || data === "t"))) edit(row.item);
        }
        tui.requestRender();
      },
    };
  }, { overlay: true });
}

/**
 * Register /wishcraft.
 *
 * Grammar, in priority order:
 *   get|set|unset|help …  → config CLI (works even with Signal disabled —
 *                           configuration must never depend on the UI)
 *   settings|config       → the searchable settings browser
 *   setup | doctor        → wizard / diagnosis overlays
 *   <route>               → the Deck at that route
 *   (empty)               → the Deck at home
 */
export function registerWishcraftConfigCommand(pi: ExtensionAPI, rt: RuntimeState): void {
  rt.openSettings = ctx => showWishcraftConfig(rt, ctx);
  pi.registerCommand("wishcraft", {
    description: tr(
      "cmd.wishcraft.desc",
      "Wishcraft Deck · get/set/unset a setting · settings/setup/doctor",
    ),
    getArgumentCompletions(argumentPrefix: string) {
      return getWishcraftArgumentCompletions(argumentPrefix);
    },
    handler: async (args: string, ctx: any) => {
      rt.currentCtx = ctx;
      const trimmed = args?.trim() ?? "";

      // The config CLI is deliberately checked before the UI gate: `get`
      // answers a question and `set` edits settings.json — neither needs a
      // single pixel of the status line.
      const cliArgs = parseConfigCliArgs(trimmed);
      if (cliArgs) {
        runConfigCli(rt, ctx, ctx.cwd ?? process.cwd(), cliArgs);
        return;
      }

      if (!ctx.hasUI) {
        ctx.ui.notify(tr("cmd.signalDisabled", "Signal UI is disabled"), "info");
        return;
      }
      if (trimmed === "config" || trimmed === "settings") {
        await showWishcraftConfig(rt, ctx);
        return;
      }
      if (trimmed === "setup") {
        await runSetupWizard(rt, ctx);
        return;
      }
      if (trimmed === "doctor" || trimmed === "diagnose") {
        await runConfigDoctor(rt, ctx);
        return;
      }
      if (!rt.enabled) {
        ctx.ui.notify(tr("cmd.signalDisabled", "Signal UI is disabled"), "info");
        return;
      }
      await openWishcraftDeck(rt, ctx, parseDeckRouteArg(trimmed));
    },
  });
}
