import test from "node:test";
import assert from "node:assert/strict";

import { migratePowerlineVisualConfig, migrateVisualSettings } from "../src/config/visual-migration.ts";
import { parsePowerlineConfig } from "../src/config/parse.ts";
import { isStructuralGlyph, resolveGlyphSet } from "../src/render/glyph-contract.ts";
import { composeHeroArt } from "../src/render/hero-art.ts";
import { WIDTH_PROOF_COLUMNS, widthBudget, widthTier } from "../src/render/width-tiers.ts";
import { tokenGradientRgb, tokenRgb } from "../src/theme/token-palette.ts";
import { renderWelcomeArt } from "../src/welcome/welcome-art.ts";

test("visual migration is non-destructive for unknown legacy config", () => {
  const legacy = { unknownFutureKnob: { nested: true }, motionEnabled: false };
  const migrated = migratePowerlineVisualConfig(legacy);
  const unknownKnob = migrated.value.unknownFutureKnob as Record<string, unknown>;
  assert.equal(unknownKnob.nested, true);
  // `motionEnabled` never shipped in any release, so it is an unknown key:
  // it passes through untouched and must not silently disable motion.
  assert.equal(migrated.value.motionEnabled, false);
  assert.equal(migrated.value.motionLevel, undefined);
  assert.equal(migrated.notes.filter(({ path }) => path !== "schemaVersion").length, 0);
});

test("parsePowerlineConfig accepts unversioned config without breaking", () => {
  const parsed = parsePowerlineConfig({ motionEnabled: false, visual: {} }, ["default"]);
  // Never-shipped keys are inert: they pass through without changing behavior.
  assert.equal(parsed.motionLevel, "full");
  assert.ok(parsed.migrations && parsed.migrations.length > 0);
});

test("retired balloon welcome art migrates to lantern in settings", () => {
  const migrated = migrateVisualSettings({ wishcraft: { welcome: { art: "balloon", motion: true } } });
  const wishcraft = migrated.value.wishcraft as Record<string, unknown>;
  const welcome = wishcraft.welcome as Record<string, unknown>;
  assert.equal(welcome.art, "lantern");
  // `wishcraft.welcome.motion` never shipped, so it is an unknown key and
  // passes through untouched rather than being rewritten.
  assert.equal(welcome.motion, true);
  assert.equal(welcome.animateLantern, undefined);
  assert.equal(migrated.notes.find(({ path }) => path === "wishcraft.welcome.art")?.to, "lantern");
});

test("glyph contract has full ascii fallback and no emoji structure", () => {
  const ascii = resolveGlyphSet(true);
  assert.equal(ascii.alphabet, "ascii");
  for (const { frame, marks, braille } of [ascii, resolveGlyphSet()]) {
    for (const glyph of [...Object.values(frame), ...Object.values(marks), ...Object.values(braille)]) {
      assert.ok(isStructuralGlyph(glyph), `${glyph} should be structural`);
    }
  }
  assert.equal(isStructuralGlyph("🪄"), false);
});

test("hero art composes at every canonical proof width", () => {
  for (const width of WIDTH_PROOF_COLUMNS) {
    const art = composeHeroArt(width);
    assert.ok(art.lines.length > 0);
    assert.ok(art.lines.every((line) => line.length === width));
  }
  assert.equal(widthTier(56), "minimal");
  assert.equal(widthTier(72), "compact");
  assert.equal(widthTier(80), "standard");
  assert.equal(widthTier(100), "wide");
  assert.equal(widthTier(120), "cinema");
});

test("width budgets stay inside the terminal at proof widths and edge cases", () => {
  for (const width of [...WIDTH_PROOF_COLUMNS, 1, 55, 56.5, 71, 72.5, 99, 119, Number.NaN]) {
    const budget = widthBudget(width);
    assert.equal(widthTier(width), budget.tier);
    assert.ok(budget.content <= budget.width);
    assert.ok(budget.hero >= 1);
    assert.ok(budget.hero <= budget.content);
    assert.ok(budget.gutter >= 2);
  }
});

test("semantic token palette resolves anchors, named roles, fallbacks, and ramps", () => {
  assert.deepEqual(tokenRgb("primary").length, 3);
  assert.deepEqual(tokenRgb("primary", { primary: "#ff0000" }), [255, 0, 0]);
  assert.deepEqual(tokenRgb("primary", { primary: "accent" }), [254, 188, 56]);
  assert.equal(tokenGradientRgb("primary", "secondary", 1).length, 1);
  assert.equal(tokenGradientRgb("primary", "secondary", 4).length, 4);
});

test("migration preserves current schema and welcome settings without notes for modern shape", () => {
  const modern = migratePowerlineVisualConfig({ schemaVersion: 2, motionLevel: "reduced" });
  assert.equal(modern.value.schemaVersion, 2);
  assert.equal(migrateVisualSettings({ wishcraft: {} }).notes.length, 0);
  const aliased = migratePowerlineVisualConfig({ visual: { base: "vellum" }, motionEnabled: true });
  // `visual` and `motionEnabled` never shipped: preserved verbatim, never rewritten.
  assert.deepEqual(aliased.value.visual, { base: "vellum" });
  assert.equal(aliased.value.motionEnabled, true);
  assert.equal(aliased.value.appearance, undefined);
  assert.equal(aliased.value.motionLevel, undefined);
});

test("welcome renderer produces real output within every proof width", () => {
  const strip = (value: string) => value.replace(/\x1b\[[0-9;]*m/g, "");
  for (const width of WIDTH_PROOF_COLUMNS) {
    const lines = renderWelcomeArt("normal", width, { animate: false }).map(strip);
    assert.ok(lines.length > 0);
    assert.ok(lines.every((line) => line.length === width));
  }
});

test("ascii hero composition uses the complete ascii fallback", () => {
  const art = composeHeroArt(80, true);
  assert.equal(art.ascii, true);
  assert.ok(art.lines.join("\n").includes("+"));
  assert.ok(!art.lines.join("\n").includes("╭"));
});

test("welcome art gradients honor caller-supplied semantic tokens", (t) => {
  const original = process.env.NO_COLOR;
  delete process.env.NO_COLOR;
  t.after(() => {
    if (original === undefined) delete process.env.NO_COLOR;
    else process.env.NO_COLOR = original;
  });
  const tokens = { primary: "#ff0000", secondary: "#0000ff" } as const;
  const mark = renderWelcomeArt("normal", 80, { tokens }).join("");
  const meteor = renderWelcomeArt("meteor", 80, { tokens }).join("");
  assert.ok(mark.includes("38;2;255;0;0"), "mark starts on the primary token");
  assert.ok(meteor.includes("38;2;255;0;0"), "meteor starts on the primary token");
});
