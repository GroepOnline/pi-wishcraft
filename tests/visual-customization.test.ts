import test from "node:test";
import assert from "node:assert/strict";

import { resolveAppearanceMix } from "../src/config/appearance.ts";
import { parsePowerlineConfig } from "../src/config/parse.ts";
import { PRESETS } from "../src/config/presets.ts";
import { explainSettingValue, getSettingDefinition, SETTINGS_REGISTRY } from "../src/config/settings-registry.ts";
import { appearanceAudition } from "../src/extension/settings/appearance-audition.ts";
import { buildPowerlineExportSnippet } from "../src/extension/commands/powerline-export.ts";
import { config, createRuntimeState, setConfig } from "../src/extension/core/state.ts";
import { coerceConfigValue } from "../src/extension/settings/config-paths.ts";
import { stripAnsi } from "./helpers/strip-ansi.ts";
import { edgeJoin, edgeLine } from "../src/render/edge-line.ts";
import { tokenBackgroundCode, paintSurfaceLine } from "../src/render/surface-paint.ts";
import { knownKeysFor } from "../src/extension/settings/config-diagnostics-keys.ts";
import { applyWelcomeSpec } from "../src/extension/welcome/welcome-integration.ts";
import { DEFAULT_MOTION_POLICY } from "../src/motion/types.ts";
import { visibleWidth } from "@earendil-works/pi-tui";

const presetNames = Object.keys(PRESETS).filter((name): name is keyof typeof PRESETS => Object.prototype.hasOwnProperty.call(PRESETS, name));

test("every semantic token role is exposed in the settings registry", () => {
  for (const role of ["surface","surfaceRaised","text","textMuted","primary","secondary","accent","success","warning","error","focus","selection","motionDim","motionHot","motionTrail"]) {
    assert.ok(SETTINGS_REGISTRY.some((item) => item.path === `powerline.appearance.tokens.${role}`), role);
  }
  for (const path of [
    "powerline.appearance.chromeFrame",
    "powerline.appearance.chromeDensity",
    "powerline.appearance.welcomeLantern",
    "powerline.appearance.welcomeAmbient",
    "powerline.appearance.welcomeMotionId",
    "powerline.accessibility.contrast",
    "powerline.accessibility.ascii",
    "powerline.accessibility.reducedMotion",
    "powerline.deckSky",
    "powerline.indicator",
    "powerline.motionLevel",
    "wishcraft.welcome.art",
    "wishcraft.welcome.animateLantern",
  ]) assert.ok(getSettingDefinition(path), path);
});

test("parsePowerlineConfig normalizes direct visual customization", () => {
  const parsed = parsePowerlineConfig({
    appearance: {
      tokens: { primary: "#ff0000", motionHot: "accent", bogusRole: "#ffffff" },
      chromeFrame: "square",
      chromeDensity: "compact",
      welcomeLantern: false,
      welcomeAmbient: true,
      welcomeMotionId: "ember-relay",
    },
    accessibility: { contrast: "high", ascii: true, reducedMotion: true },
  }, presetNames);
  assert.equal(parsed.appearance.tokens?.primary, "#ff0000");
  assert.equal(parsed.appearance.tokens?.bogusRole, undefined);
  assert.equal(parsed.appearance.chromeFrame, "square");
  assert.deepEqual(parsed.accessibility, { contrast: "high", ascii: true, reducedMotion: true });
  const resolved = resolveAppearanceMix(parsed.appearance);
  assert.equal(resolved.tokens.primary, "#ff0000");
  assert.equal(resolved.chrome.frame, "square");
  assert.equal(resolved.welcome.lantern, false);
  assert.equal(resolved.welcome.ambient, true);
  assert.equal(resolved.welcome.motionId, "ember-relay");
  assert.equal(resolved.glyphs.mode, "ascii");
});

test("footer density and context meter parse, validate, export, and round-trip", () => {
  assert.ok(getSettingDefinition("powerline.appearance.footerDensity"));
  assert.ok(getSettingDefinition("powerline.segmentOptions.context.meter"));
  const parsed = parsePowerlineConfig({
    appearance: { footerDensity: "compact" },
    segmentOptions: { context: { meter: "ascii" } },
  }, presetNames);
  assert.equal(parsed.appearance.footerDensity, "compact");
  assert.equal(parsed.segmentOptions.context?.meter, "ascii");
  const snippet = buildPowerlineExportSnippet(parsed);
  assert.equal(snippet.appearance?.footerDensity, "compact");
  const reparsed = parsePowerlineConfig(JSON.parse(JSON.stringify(snippet)), presetNames);
  assert.equal(reparsed.appearance.footerDensity, "compact");
  assert.equal(reparsed.segmentOptions.context?.meter, "ascii");
});

test("high contrast is a baseline and explicit tokens still win", () => {
  const resolved = resolveAppearanceMix({
    accessibility: { contrast: "high" },
    tokens: { text: "#123456" },
  });
  assert.equal(resolved.tokens.text, "#123456");
  assert.equal(resolved.tokens.surface, "#020617");
  assert.equal(resolved.tokens.motionHot, "#f8fafc");
});

test("invalid token colors and motion ids explain the accepted domain", () => {
  const token = getSettingDefinition("appearance.token.primary");
  assert.ok(token);
  const badColor = explainSettingValue(token, "not-a-color");
  assert.equal(badColor.ok, false);
  assert.equal(badColor.ok ? null : badColor.kind, "color");
  assert.equal(explainSettingValue(token, "#ff0000").ok, true);
  assert.equal(explainSettingValue(token, "accent").ok, true);

  const motion = getSettingDefinition("appearance.welcomeMotionId");
  assert.ok(motion);
  const badMotion = explainSettingValue(motion, "hyperdrive");
  assert.equal(badMotion.ok, false);
  assert.equal(badMotion.ok ? null : badMotion.kind, "motionId");
  assert.equal(explainSettingValue(motion, "ember-relay").ok, true);
});

test("appearanceAudition describes the exact token change", () => {
  const cfg = parsePowerlineConfig({ preset: "minimal" }, presetNames);
  const lines = appearanceAudition(cfg, "appearance.token.primary", "#ff0000", {
    sceneIndex: 0,
    policy: { level: "full", toggles: {}, noColor: false, lowColor: false, screenReader: false, reducedMotion: false },
    theme: { fg: (_color, text) => text },
    width: 48,
  });
  assert.equal(lines.length, 2);
  assert.match(lines[0]!, /Now/);
  assert.match(lines[1]!, /Try/);
  assert.match(stripAnsi(lines[0]!), /primary · /);
  assert.match(stripAnsi(lines[1]!), /primary · #ff0000/);
  assert.doesNotMatch(stripAnsi(lines[0]!), /#ff0000/);
});

test("appearanceAudition renders chrome geometry rather than a swatch", () => {
  const cfg = parsePowerlineConfig({ preset: "minimal" }, presetNames);
  const lines = appearanceAudition(cfg, "appearance.chromeFrame", "square", {
    sceneIndex: 0,
    policy: { level: "full", toggles: {}, noColor: false, lowColor: false, screenReader: false, reducedMotion: false },
    theme: { fg: (_color, text) => text },
    width: 48,
  });
  assert.ok(lines.some((line) => line.includes("┏") || line.includes("┌")));
});

test("borderless chrome keeps the framed row width", () => {
  const resolved = resolveAppearanceMix({ chromeFrame: "borderless" });
  const theme = { fg: (_color: string, text: string) => text };
  const line = edgeLine(theme, 20, 1, 1, resolved.chrome.corners.tl, resolved.chrome.corners.tr, undefined, resolved.chrome.dividers.horizontal);
  assert.equal(visibleWidth(line), 22);
});

test("the settings editor refuses invalid token colors before writing", () => {
  const token = getSettingDefinition("appearance.token.primary");
  assert.ok(token);
  const bad = coerceConfigValue(token, null, "not-a-color");
  assert.equal(bad.ok, false);
  assert.ok(!bad.ok && bad.reason.includes("#rrggbb"));
  const good = coerceConfigValue(token, null, "#ff0000");
  assert.deepEqual(good, { ok: true, value: "#ff0000" });
});

test("user presets compose token customization and export stays paste-ready", () => {
  const cfg = parsePowerlineConfig({
    preset: "brand",
    presets: {
      brand: {
        left: ["model"],
        right: ["context"],
        tokens: { primary: "#ff0000" },
      },
    },
    appearance: { tokens: { accent: "#00ff00" }, chromeFrame: "square" },
    accessibility: { contrast: "high" },
    deckSky: true,
  }, presetNames);
  assert.equal(cfg.presets.brand?.tokens?.primary, "#ff0000");
  const snippet = buildPowerlineExportSnippet(cfg);
  assert.equal(snippet.appearance?.chromeFrame, "square");
  assert.equal(snippet.accessibility?.contrast, "high");
  assert.equal(snippet.deckSky, true);
  assert.equal(snippet.presets?.brand?.tokens?.primary, "#ff0000");
  const roundTrip = JSON.parse(JSON.stringify(snippet));
  const reparsed = parsePowerlineConfig(roundTrip, presetNames);
  assert.equal(reparsed.appearance.chromeFrame, "square");
  assert.equal(reparsed.accessibility.contrast, "high");
});


test("chrome frame dividers use directional junction glyphs", () => {
  for (const frame of ["rounded", "square", "double"] as const) {
    const resolved = resolveAppearanceMix({ chromeFrame: frame });
    const left = resolved.chrome.dividers.joinLeft ?? edgeJoin(resolved.chrome.dividers.cross, resolved.chrome.dividers.horizontal, "left");
    const right = resolved.chrome.dividers.joinRight ?? edgeJoin(resolved.chrome.dividers.cross, resolved.chrome.dividers.horizontal, "right");
    assert.notEqual(left, resolved.chrome.dividers.cross);
    assert.notEqual(right, resolved.chrome.dividers.cross);
    assert.ok(["├", "┣", "╠"].includes(left));
    assert.ok(["┤", "┫", "╣"].includes(right));
  }
});

test("token surface painting produces real renderer color and stays plain without color", (t) => {
  const previous = process.env.NO_COLOR;
  t.after(() => {
    if (previous === undefined) delete process.env.NO_COLOR;
    else process.env.NO_COLOR = previous;
  });
  delete process.env.NO_COLOR;
  const code = tokenBackgroundCode("surface", { surface: "#123456" });
  assert.match(code, /48;2;18;52;86/);
  assert.match(paintSurfaceLine("deck", code), /deck/);
  assert.equal(tokenBackgroundCode("surface", { surface: "#123456" }).includes("38;2"), false);
});

test("accessibility booleans keep their exact semantics", () => {
  assert.equal(resolveAppearanceMix({ accessibility: { ascii: true } }).glyphs.mode, "ascii");
  assert.notEqual(resolveAppearanceMix({ accessibility: { ascii: false } }).glyphs.mode, "ascii");
  const parsed = parsePowerlineConfig({ accessibility: { ascii: false, reducedMotion: false } }, presetNames);
  assert.equal(parsed.accessibility.ascii, false);
  assert.equal(parsed.accessibility.reducedMotion, false);
});

test("saved reduced motion is applied before the first runtime render", (t) => {
  const previous = config;
  t.after(() => setConfig(previous));
  setConfig(parsePowerlineConfig({ accessibility: { reducedMotion: true } }, presetNames));
  const rt = createRuntimeState({});
  assert.equal(rt.motionPolicy.reducedMotion, true);
  assert.notEqual(rt.motionPolicy.level, "full");
});

test("nested accessibility supplies defaults and root preferences override them", () => {
  const cfg = parsePowerlineConfig({
    appearance: { accessibility: { ascii: true, reducedMotion: true } },
    accessibility: { ascii: false },
  }, presetNames);
  assert.deepEqual(cfg.accessibility, { ascii: false, reducedMotion: true });
  assert.deepEqual(cfg.appearance.accessibility, cfg.accessibility);
  assert.deepEqual(buildPowerlineExportSnippet(cfg).accessibility, { reducedMotion: true });
});

test("welcome audition shows the existing value and the candidate", () => {
  const cfg = parsePowerlineConfig({ preset: "minimal" }, presetNames);
  const lines = appearanceAudition(cfg, "welcome.art", "meteor", {
    sceneIndex: 0,
    policy: { level: "full", toggles: {}, noColor: false, lowColor: false, screenReader: false, reducedMotion: false },
    theme: { fg: (_color, text) => text },
    width: 48,
    currentValue: "normal",
  });
  assert.ok(lines.some((line) => line.includes("Now")));
  assert.ok(lines.some((line) => line.includes("Try")));
  assert.ok(lines.length > 8);
});

test("auditions preview density, structural changes and the selected color role", (t) => {
  const saved = process.env.NO_COLOR;
  delete process.env.NO_COLOR;
  t.after(() => {
    if (saved === undefined) delete process.env.NO_COLOR;
    else process.env.NO_COLOR = saved;
  });
  const cfg = parsePowerlineConfig({ preset: "minimal" }, presetNames);
  const options = { sceneIndex: 0, policy: DEFAULT_MOTION_POLICY, theme: { fg: (_color: string, value: string) => value }, width: 48 };
  const density = appearanceAudition(cfg, "appearance.chromeDensity", "spacious", options);
  const cutoff = density.indexOf("Try");
  assert.equal(density.slice(cutoff + 1).length, density.slice(1, cutoff).length + 1);
  const structural = appearanceAudition(cfg, "appearance.base", "wisp", options);
  const next = structural.indexOf("Try");
  assert.ok(next > 1);
  assert.notDeepEqual(structural.slice(1, next), structural.slice(next + 1));
  const token = appearanceAudition(cfg, "appearance.token.primary", "#123456", options);
  assert.match(token.at(-1)!, /primary · #123456/);
  assert.match(token.at(-1)!, /38;2;18;52;86/);
});

test("a quiet terminal keeps auditions static even when trying full motion", () => {
  const cfg = parsePowerlineConfig({ appearance: { base: "lanternwake", welcomeLantern: true } }, presetNames);
  const options = { sceneIndex: 0, policy: { ...DEFAULT_MOTION_POLICY, level: "off" as const }, theme: { fg: (_color: string, text: string) => text }, width: 48 };
  const motion = appearanceAudition(cfg, "motion.level", "full", options);
  assert.equal(motion[0]!.replace("Now", ""), motion[1]!.replace("Try", ""));
  const ambient = appearanceAudition(cfg, "appearance.welcomeAmbient", "on", options);
  const next = ambient.indexOf("Try");
  assert.deepEqual(ambient.slice(1, next), ambient.slice(next + 1));
});

test("plain auditions do not append the candidate twice", () => {
  const cfg = parsePowerlineConfig({ preset: "minimal" }, presetNames);
  const lines = appearanceAudition(cfg, "appearance.palette", "wisp", {
    sceneIndex: 0,
    policy: { level: "full", toggles: {}, noColor: true, lowColor: false, screenReader: false, reducedMotion: false },
    theme: { fg: (_color, text) => text },
    width: 48,
  });
  const occurrences = lines.join("\n").match(/wisp/g) ?? [];
  assert.equal(occurrences.length, 1);
});

test("export omits empty objects and direct default chrome values", () => {
  const cfg = parsePowerlineConfig({
    appearance: { chromeFrame: "rounded", chromeDensity: "medium", tokens: {}, motion: {} },
    accessibility: {},
  }, presetNames);
  const snippet = buildPowerlineExportSnippet(cfg);
  assert.equal(snippet.appearance, undefined);
  assert.equal(snippet.accessibility, undefined);
});

test("export retains chrome overrides that reset a structural preset to defaults", () => {
  const cfg = parsePowerlineConfig({
    appearance: { chrome: "wisp", chromeFrame: "rounded", chromeDensity: "medium" },
  }, presetNames);
  const snippet = buildPowerlineExportSnippet(cfg);
  assert.deepEqual(snippet.appearance, { chrome: "wisp", chromeFrame: "rounded", chromeDensity: "medium" });
});

test("top-level powerline accessibility is a known diagnostics key", () => {
  assert.ok(knownKeysFor("powerline").includes("accessibility"));
});


test("welcome appearance is live without overriding explicit art migration", () => {
  const appearance = resolveAppearanceMix({ welcomeLantern: false, welcomeAmbient: true });
  const explicit = applyWelcomeSpec({ art: "lantern", animate: false, explicitArt: true }, appearance, true);
  assert.equal(explicit.art, "lantern");
  assert.equal(explicit.animate, true);
  const inherited = applyWelcomeSpec({ art: "lantern", animate: false, explicitArt: false }, appearance, false);
  assert.equal(inherited.art, "normal");
  assert.equal(inherited.animate, false);
});
