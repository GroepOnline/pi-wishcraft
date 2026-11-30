/**
 * Center-pane bodies for Craft, Motion Gallery, and Composer.
 * Pure: given snapshot + nav + optional composer draft, return lines.
 */

import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import {
  COMPOSER_FIELDS,
  composerPreview,
  type ComposerDraft,
} from "../../../motion/composer.ts";
import { createSignalRuntime } from "../../../signal/controller.ts";
import { renderActivity } from "../../../render/motion-rail.ts";
import { filterMotions, GALLERY_CATEGORIES, previewStrip } from "../../../motion/gallery.ts";
import { getMotion } from "../../../motion/catalog.ts";
import { STRUCTURAL_PRESET_NAMES } from "../../../config/types.ts";
import { searchAppearanceConfig } from "./appearance-search.ts";
import { renderSkillWizard } from "../../skills/workbench.ts";
import {
  appearanceDisplayName,
  getStructuralPreset,
} from "../../../config/structural-presets.ts";
import { config } from "../../core/state.ts";
import { tr } from "../../../i18n/index.ts";
import {
  formatPortsSummary,
  peekPorts,
  portsTableLines,
  summarizePorts,
} from "../../../segments/ports.ts";
import type { DeckNavState, DeckSessionSnapshot, DeckSkillRow } from "./types.ts";

/** Tone a string when a theme is present; route bodies also render headless. */
function paintWith(theme: Theme | undefined, color: ThemeColor, text: string): string {
  return theme ? theme.fg(color, text) : text;
}

/** Status glyph for a skill row, toned by verdict. */
function skillGlyph(status: string, theme?: Theme): string {
  if (status === "ok") return paintWith(theme, "success", "✓");
  if (status === "fail") return paintWith(theme, "error", "✗");
  return paintWith(theme, "warning", "!");
}

/**
 * Review status as a single glyph: a bracketed word ate a third of the row
 * and pushed the idea text into a mid-word ellipsis.
 */
function ideaStatusBadge(status: string): string {
  if (status === "done") return tr("deck.ideas.statusDone", "✓");
  if (status === "in-progress") return tr("deck.ideas.statusDoing", "▸");
  return tr("deck.ideas.statusIdea", "·");
}

export function filterSkillRows(skills: readonly DeckSkillRow[], query: string): DeckSkillRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...skills];
  return skills.filter((skill) =>
    `${skill.name} ${skill.category} ${skill.description}`.toLowerCase().includes(q),
  );
}

/**
 * Live signal preview for the appearance route: renders the candidate
 * preset's own signal spec with a travelling head at `tick`, so browsing
 * the preset list shows each base's rail look before applying it.
 * Pure in (snapshot, state, tick); no dispatch, no persistence.
 */
export function appearanceRailPreview(
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
  tick = Date.now(),
  width = 80,
): string | null {
  const selected = STRUCTURAL_PRESET_NAMES[state.selectedAppearance];
  if (!selected) return null;
  const frameTick = Math.floor(tick / 90);
  const spec = getStructuralPreset(selected).signal;
  const runtime = createSignalRuntime(0);
  runtime.event = "streaming";
  runtime.motionId = spec.animation;
  runtime.activity = appearanceDisplayName(selected);
  runtime.active = true;
  runtime.tick = frameTick;
  return renderActivity(runtime, spec, false, Math.max(24, width), 0);
}

export function appearanceLines(
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
  width = 80,
  theme?: Theme,
): string[] {
  const query = state.route === "appearance" ? state.searchQuery.trim() : "";
  if (query) {
    const hits = searchAppearanceConfig(query);
    if (hits.length === 0) return [`No appearance hits for "${query}"`];
    const cursor = Math.min(state.selectedAppearance, hits.length - 1);
    const start = Math.max(0, cursor - 4);
    const lines = [`Search ${hits.length} · enter applies preset, motion, or level`];
    for (let i = start; i < Math.min(hits.length, start + 10); i++) {
      const hit = hits[i]!;
      const marker = i === cursor ? "→" : " ";
      lines.push(`${marker}${hit.group}: ${hit.label}`);
    }
    return lines;
  }
  const selected = STRUCTURAL_PRESET_NAMES[state.selectedAppearance];
  const selectedDef = selected ? getStructuralPreset(selected) : null;
  const paint = (color: ThemeColor, text: string) =>
    theme ? theme.fg(color, text) : text;
  const lines = [
    `${paint("muted", "active")} ${appearanceDisplayName(snapshot.appearanceBase)}`,
    `${paint("muted", "cursor")} ${selected ? appearanceDisplayName(selected) : "—"} ${paint("muted", "· enter applies")}`,
  ];
  if (selectedDef) {
    // Wrap instead of cutting the description mid-word: the preset copy is
    // the only explanation of what the base actually changes.
    for (const line of wrapTextWithAnsi(selectedDef.description, Math.max(20, width - 2))) {
      lines.push(paint("muted", line));
    }
  }
  lines.push(paint("muted", `layout ${config.preset} · motion ${snapshot.motionLevel}`));
  lines.push("");
  const cursor = state.selectedAppearance;
  const window = 5;
  const start = Math.max(0, Math.min(STRUCTURAL_PRESET_NAMES.length - window, cursor - 2));
  const end = Math.min(STRUCTURAL_PRESET_NAMES.length, start + window);
  for (let i = start; i < end; i++) {
    const name = STRUCTURAL_PRESET_NAMES[i]!;
    const preset = getStructuralPreset(name);
    const active = i === cursor;
    const marker = paint(active ? "accent" : "muted", active ? "→" : " ");
    const star = name === snapshot.appearanceBase ? paint("success", "* ") : "  ";
    const key = name === preset.displayName.toLowerCase() ? "" : paint("muted", ` ${name}`);
    lines.push(`${marker} ${star}${active ? paint("accent", preset.displayName) : preset.displayName}${key}`);
  }
  if (start > 0) lines.push(paint("muted", `… ${start} above`));
  if (end < STRUCTURAL_PRESET_NAMES.length) {
    lines.push(paint("muted", `… ${STRUCTURAL_PRESET_NAMES.length - end} below`));
  }
  return lines;
}

export function motionGalleryLines(
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
  width: number,
  composer: ComposerDraft | null,
  tick = Date.now(),
): string[] {
  if (state.composerOpen && composer) {
    return composerLines(composer, state, width, tick);
  }
  const query = state.route === "motion" ? state.searchQuery : "";
  const motions = filterMotions(query);
  const cursor = Math.min(state.selectedMotion, Math.max(0, motions.length - 1));
  const selected = motions[cursor];
  const counts = GALLERY_CATEGORIES.map((category) => {
    const n = motions.filter((entry) => entry.category === category).length;
    return n > 0 ? `${category} ${n}` : "";
  })
    .filter(Boolean)
    // Three counts fit one line; the rest would truncate mid-number.
    .slice(0, 3);
  const frameTick = Math.floor(tick / (selected ? (selected.generator?.intervalMs ?? 100) : 100));
  const lines = [
    `${motions.length} motions · ${counts.join(" · ")}`,
    `assign ${state.assignEvent} · live ${snapshot.signalMotion}`,
    selected
      ? previewStrip(selected, frameTick, Math.min(28, width - 2))
      : "No motions match",
    "↑↓ select · t event · e composer · enter apply",
  ];
  const window = 6;
  const start = Math.max(0, cursor - 2);
  const end = Math.min(motions.length, start + window);
  for (let i = start; i < end; i++) {
    const def = motions[i]!;
    const marker = i === cursor ? "→" : " ";
    // The category counts are already in the header; repeating it on every
    // row spends the column on identical text.
    lines.push(`${marker} ${def.name}`);
  }
  if (selected) {
    lines.push("");
    for (const line of wrapTextWithAnsi(selected.description, Math.max(20, width - 2))) {
      lines.push(line);
    }
  }
  return lines;
}

function composerLines(
  draft: ComposerDraft,
  state: DeckNavState,
  width: number,
  tick = Date.now(),
): string[] {
  const frameTick = Math.floor(tick / draft.intervalMs);
  const field = COMPOSER_FIELDS[state.composerField] ?? "intervalMs";
  const lines = [
    `COMPOSER · ${draft.name}`,
    composerPreview(draft, frameTick, Math.min(28, width - 2)),
    `Assign to ${draft.assignEvent}`,
    "←→ nudge · ↑↓ field · enter apply · esc back",
  ];
  for (const name of COMPOSER_FIELDS) {
    const marker = name === field ? "→" : " ";
    const value =
      name === "geometry"
        ? draft.geometry
        : name === "intervalMs"
          ? `${draft.intervalMs}ms`
          : name === "trail"
            ? String(draft.trail)
            : name === "direction"
              ? draft.direction
              : name === "ease"
                ? draft.ease
                : draft.assignEvent;
    lines.push(`${marker} ${name}: ${value}`);
  }
  return lines;
}

export function skillsWorkbenchLines(
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
  width: number,
  theme?: Theme,
): string[] {
  if (state.skillWizard) {
    const paint = theme ?? { fg: (_color: string, text: string) => text };
    return renderSkillWizard(paint as Theme, width, state.skillWizard);
  }
  const query = state.route === "skills" ? state.searchQuery : "";
  const rows = filterSkillRows(snapshot.skills, query);
  const cursor = Math.min(state.selectedSkill, Math.max(0, rows.length - 1));
  const selected = rows[cursor];
  if (state.skillCreate) {
    return [
      "NEW SKILL",
      `Name: ${state.skillCreateName}_`,
      "Writes ~/.pi/agent/skills/<name>/SKILL.md from the standard template.",
      "type a name · enter create · esc cancel",
    ];
  }
  const lines = [
    `WORKBENCH · ${snapshot.skillsTotal} skills · ${snapshot.skillsWarnings} ${
      snapshot.skillsWarnings === 1 ? "warning" : "warnings"
    }`,
    "↑↓ select · enter insert · n new skill",
  ];
  if (rows.length === 0) {
    lines.push(query ? "No skills match this search" : "No skills loaded");
    return lines;
  }
  const start = Math.max(0, cursor - 4);
  const end = Math.min(rows.length, start + 8);
  for (let i = start; i < end; i++) {
    lines.push(skillRowLine(rows[i]!, i === cursor, theme));
  }
  if (selected) {
    lines.push("");
    lines.push(
      theme
        ? `${theme.fg("muted", selected.category.padEnd(8))} ${theme.fg(
            selected.status === "ok" ? "success" : "warning",
            `[${selected.status}]`,
          )}`
        : `${selected.category} [${selected.status}]`,
    );
    lines.push(selected.description || "No description");
  }
  return lines;
}

/**
 * One skill row: cursor marker, toned status glyph, name, category, and a run
 * count. A six-cell hash bar ("####··") read as progress toward a goal that
 * does not exist, so usage is a plain number or nothing.
 */
function skillRowLine(
  skill: DeckSkillRow,
  active: boolean,
  theme?: Theme,
): string {
  const marker = paintWith(theme, active ? "accent" : "muted", active ? "→" : " ");
  const name = active ? paintWith(theme, "text", skill.name) : skill.name;
  const used = skill.usage > 0 ? paintWith(theme, "muted", ` ${skill.usage}×`) : "";
  return `${marker}${skillGlyph(skill.status, theme)} ${name} ${paintWith(theme, "muted", "·")} ${skill.category}${used}`;
}

const IDEA_WINDOW = 8;
const GUARDRAIL_MAX = 10;

/**
 * The ports route's probe options, derived from config. Shared by the renderer
 * (to read the cache) and the component (to kick off the probe) so both always
 * ask for the same thing.
 */
export function deckPortsOptions(): { includeUdp: boolean; host?: string } {
  return {
    includeUdp: config.segmentOptions?.openPorts?.includeUdp === true,
    host: config.segmentOptions?.openPorts?.host,
  };
}

/** Ideas for the current route, filtered by the Deck's `/` search. */
export function filteredIdeas(
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
): DeckSessionSnapshot["ideas"] {
  const query = state.route === "ideas" ? state.searchQuery.trim().toLowerCase() : "";
  if (!query) return snapshot.ideas;
  return snapshot.ideas.filter(
    (idea) =>
      idea.text.toLowerCase().includes(query) ||
      idea.reviewStatus.toLowerCase().includes(query),
  );
}

/**
 * Ideas route: filterable by the Deck's `/` search, windowed around the
 * cursor (the window *is* the scroll — ↑↓ moves it), and bounded so a long
 * queue cannot grow the frame past the screen.
 */
export function ideasLines(
  snapshot: DeckSessionSnapshot,
  state: DeckNavState,
  theme?: Theme,
): string[] {
  const query = state.route === "ideas" ? state.searchQuery.trim().toLowerCase() : "";
  const ideas = filteredIdeas(snapshot, state);

  const lines = [
    tr("deck.ideas.header", "{ideas} ideas · {queue} queued", {
      ideas: snapshot.ideaCount,
      queue: snapshot.queueCount,
    }),
    query
      ? tr("deck.ideas.filtered", "{n} match '{q}'", { n: ideas.length, q: state.searchQuery })
      : tr("deck.ideas.capture", "Capture with # or /ideas"),
    "",
  ];

  if (ideas.length === 0) {
    lines.push(
      query
        ? tr("deck.ideas.noMatch", "No ideas match this search")
        : tr("deck.ideas.none", "No captured ideas"),
    );
    return lines;
  }

  const cursor = Math.min(state.selectedIdea, ideas.length - 1);
  const start = Math.max(0, Math.min(ideas.length - IDEA_WINDOW, cursor - Math.floor(IDEA_WINDOW / 2)));
  const end = Math.min(ideas.length, start + IDEA_WINDOW);
  if (start > 0) {
    lines.push(tr("deck.ideas.above", "… {n} above", { n: start }));
  }
  const paint = (color: ThemeColor, text: string) =>
    theme ? theme.fg(color, text) : text;
  for (let i = start; i < end; i++) {
    const idea = ideas[i]!;
    const active = i === cursor;
    const marker = paint(active ? "accent" : "muted", active ? "→" : " ");
    const status = idea.reviewStatus;
    const badge = paint(
      status === "done" ? "success" : status === "in-progress" ? "accent" : "muted",
      ideaStatusBadge(status),
    );
    lines.push(`${marker}${badge} ${active ? paint("text", idea.text) : idea.text}`);
  }
  if (end < ideas.length) {
    lines.push(tr("deck.ideas.below", "… {n} below", { n: ideas.length - end }));
  }
  return lines;
}

export function guardrailLines(snapshot: DeckSessionSnapshot, theme?: Theme): string[] {
  const paint = (color: ThemeColor, text: string) =>
    theme ? theme.fg(color, text) : text;
  const lines = [
    tr("deck.guard.policy", "Policy: {state} ({n} rules)", {
      state: tr(
        snapshot.policyEnabled ? "common.on" : "common.off",
        snapshot.policyEnabled ? "ENABLED" : "OFF",
      ),
      n: snapshot.policyRuleCount,
    }),
    paint("muted", snapshot.policySummary),
    "",
  ];
  if (snapshot.guardrailRules.length === 0) {
    lines.push(tr("deck.guard.none", "No declarative rules in wishcraft.policy"));
    return lines;
  }
  const shown = snapshot.guardrailRules.slice(0, GUARDRAIL_MAX);
  for (const rule of shown) {
    const tone: ThemeColor =
      rule.action === "deny" ? "error" : rule.action === "ask" ? "warning" : "success";
    lines.push(
      `${paint(tone, rule.action.padEnd(6))}${rule.tool} ${paint("muted", "·")} ${rule.reason}`,
    );
  }
  if (snapshot.guardrailRules.length > shown.length) {
    lines.push(
      tr("deck.guard.more", "… {n} more", {
        n: snapshot.guardrailRules.length - shown.length,
      }),
    );
  }
  return lines;
}

/**
 * Ports route body. Reads the shared probe cache so the Deck never spawns
 * `ss` during a render; the component kicks off the async probe when the
 * route is entered (and on `r`).
 */
export function portsLines(
  width: number,
  options: { includeUdp: boolean; host?: string },
): string[] {
  const probe = peekPorts(options);
  if (!probe) {
    return [
      tr("deck.ports.probing", "Probing listening sockets…"),
      "",
      tr("deck.ports.hint", "press r to re-probe"),
    ];
  }
  if (probe.rows.length === 0) {
    return [
      probe.error ?? tr("deck.ports.none", "No listening sockets"),
      "",
      tr("deck.ports.hint", "press r to re-probe"),
    ];
  }

  const summary = summarizePorts(probe.rows);
  const lines = [
    formatPortsSummary(summary, probe.host, options.includeUdp),
    "",
    ...portsTableLines(probe.rows, width, 12),
    "",
    tr("deck.ports.exposed", "{n} reachable from other machines", {
      n: summary.exposed,
    }),
  ];
  return lines;
}

export function selectedGalleryMotion(state: DeckNavState) {
  const motions = filterMotions(state.route === "motion" ? state.searchQuery : "");
  return motions[Math.min(state.selectedMotion, Math.max(0, motions.length - 1))] ?? getMotion("ember-relay");
}

