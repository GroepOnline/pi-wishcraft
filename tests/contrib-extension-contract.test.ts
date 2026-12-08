import assert from "node:assert/strict";
import test from "node:test";
import {
  clearContributions,
  contributeSettings,
  generateSettingsContractMarkdown,
  getContributedMotion,
  getContributedMotions,
  getContributedRecipesOrActions,
  getContributedSetting,
  getContributedSettings,
  invokeContributedAction,
  registerMotion,
  registerRecipeOrAction,
  registerSignalSource,
  renderContributedSignal,
} from "../src/extension/contrib/registry.ts";
import { getAllMotions, getMotion } from "../src/motion/catalog.ts";
import {
  SETTING_DEFINITIONS,
  explainSettingValue,
  getSettingDefinition,
} from "../src/config/settings-registry.ts";
import type { MotionDef } from "../src/motion/types.ts";

function sampleFrameMotion(id: string): MotionDef {
  return {
    id,
    name: "Custom Pulse",
    category: "custom",
    kind: "frames",
    channels: ["signal", "workingGlyph"],
    colorRole: "motionHot",
    fallbackGlyph: "*",
    loop: "while-active",
    frames: [".", "o", "O", "o"],
    description: "Plugin-contributed pulse motion.",
  };
}

test("registerMotion validates, deduplicates, and integrates with getMotion and settings validation", () => {
  clearContributions();
  const baseCount = getAllMotions().length;

  assert.equal(registerMotion(sampleFrameMotion("plugin-pulse")), true);
  assert.equal(registerMotion(sampleFrameMotion("plugin-pulse")), false, "duplicate rejected");
  assert.equal(registerMotion(sampleFrameMotion("Bad ID")), false, "invalid id rejected");
  assert.equal(
    registerMotion({ ...sampleFrameMotion("empty-frames"), frames: [] }),
    false,
    "empty frames rejected",
  );
  assert.equal(
    registerMotion({
      ...sampleFrameMotion("bad-gen"),
      kind: "generator",
      frames: undefined,
      generator: { geometry: "wave", intervalMs: 0, ease: "pulse" },
    }),
    false,
    "non-positive generator interval rejected",
  );

  assert.equal(getContributedMotions().length, 1);
  assert.equal(getContributedMotion("plugin-pulse")?.name, "Custom Pulse");
  assert.equal(getMotion("plugin-pulse")?.id, "plugin-pulse");
  assert.equal(getAllMotions().length, baseCount + 1);

  const motionSetting = getSettingDefinition("appearance.welcomeMotionId");
  assert.ok(motionSetting, "welcomeMotionId setting exists");
  assert.deepEqual(explainSettingValue(motionSetting, "plugin-pulse"), { ok: true });

  clearContributions();
  assert.equal(getMotion("plugin-pulse"), undefined);
});

test("registerRecipeOrAction validates, filters by kind, and isolates sync/async faults", async () => {
  clearContributions();

  assert.equal(
    registerRecipeOrAction({
      id: "recipe-clean",
      kind: "recipe",
      label: "Clean Workspace",
      run: () => "cleaned",
    }),
    true,
  );
  assert.equal(
    registerRecipeOrAction({
      id: "action-sync-throw",
      kind: "action",
      label: "Broken Sync",
      run: () => {
        throw new Error("boom sync");
      },
    }),
    true,
  );
  assert.equal(
    registerRecipeOrAction({
      id: "action-async-reject",
      kind: "action",
      label: "Broken Async",
      run: async () => {
        throw new Error("boom async");
      },
    }),
    true,
  );
  assert.equal(
    registerRecipeOrAction({
      id: "recipe-clean",
      kind: "recipe",
      label: "Duplicate",
      run: () => undefined,
    }),
    false,
  );

  assert.equal(getContributedRecipesOrActions().length, 3);
  assert.equal(getContributedRecipesOrActions("recipe").length, 1);
  assert.equal(getContributedRecipesOrActions("action").length, 2);

  assert.deepEqual(await invokeContributedAction("recipe-clean"), { ok: true, value: "cleaned" });
  assert.deepEqual(await invokeContributedAction("action-sync-throw"), {
    ok: false,
    error: "boom sync",
  });
  assert.deepEqual(await invokeContributedAction("action-async-reject"), {
    ok: false,
    error: "boom async",
  });
  assert.deepEqual(await invokeContributedAction("missing-action"), {
    ok: false,
    error: "Unknown contributed action: missing-action",
  });

  clearContributions();
});

test("renderContributedSignal isolates throwing signal sources", () => {
  clearContributions();
  assert.equal(
    registerSignalSource({
      id: "ok-signal",
      label: "OK Signal",
      render: () => "live",
    }),
    true,
  );
  assert.equal(
    registerSignalSource({
      id: "throw-signal",
      label: "Throw Signal",
      render: () => {
        throw new Error("signal crash");
      },
    }),
    true,
  );

  assert.deepEqual(renderContributedSignal("ok-signal"), { ok: true, value: "live" });
  assert.deepEqual(renderContributedSignal("throw-signal"), { ok: false, error: "signal crash" });
  assert.deepEqual(renderContributedSignal("unknown"), {
    ok: false,
    error: "Unknown signal source: unknown",
  });
  clearContributions();
});

test("contributeSettings validates all setting kinds and feeds deterministic docgen", () => {
  clearContributions();
  const accepted = contributeSettings([
    {
      key: "contrib.acme.enabled",
      label: "Acme Enabled",
      kind: "toggle",
      defaultValue: true,
    },
    {
      key: "contrib.acme.mode",
      label: "Acme Mode",
      kind: "select",
      choices: ["fast", "strict"],
      defaultValue: "strict",
    },
    {
      key: "contrib.acme.timeout",
      label: "Acme Timeout",
      kind: "number",
      defaultValue: 30,
      min: 5,
      max: 120,
    },
    {
      key: "no-namespace",
      label: "Bad Key",
      kind: "toggle",
      defaultValue: false,
    },
    {
      key: "contrib.acme.bad-select",
      label: "Bad Select",
      kind: "select",
      choices: ["a", "b"],
      defaultValue: "c",
    },
    {
      key: "contrib.acme.out-of-range",
      label: "Out of Range",
      kind: "number",
      defaultValue: 999,
      min: 1,
      max: 100,
    },
  ]);

  assert.equal(accepted, 3);
  assert.equal(getContributedSettings().length, 3);
  assert.equal(getContributedSetting("contrib.acme.mode")?.defaultValue, "strict");

  const md = generateSettingsContractMarkdown(SETTING_DEFINITIONS, getContributedSettings());
  assert.match(md, /# Wishcraft Settings Contract/);
  assert.match(md, /## Contributed Settings/);
  assert.match(md, /`contrib\.acme\.enabled`/);
  assert.match(md, /`contrib\.acme\.mode`/);
  assert.match(md, /5\.\.120/);

  clearContributions();
});
