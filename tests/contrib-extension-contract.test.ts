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
import { filterMotions, getAllMotions, getMotion } from "../src/motion/index.ts";
import {
  SETTINGS_REGISTRY,
  explainSettingValue,
  getSettingDefinition,
} from "../src/config/settings-registry.ts";
import type { ContributedSetting } from "../src/contrib/types.ts";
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

test("registerMotion validates, rejects built-in collisions & malformed metadata, and integrates with gallery", () => {
  clearContributions();
  const baseCount = getAllMotions().length;

  assert.equal(registerMotion(sampleFrameMotion("plugin-pulse")), true);
  assert.equal(registerMotion(sampleFrameMotion("plugin-pulse")), false, "duplicate rejected");
  assert.equal(registerMotion(sampleFrameMotion("wisp")), false, "built-in motion id rejected");
  assert.equal(registerMotion(sampleFrameMotion("Bad ID")), false, "invalid id rejected");
  assert.equal(
    registerMotion({ ...sampleFrameMotion("empty-frames"), frames: [] }),
    false,
    "empty frames rejected",
  );
  assert.equal(
    registerMotion({
      ...sampleFrameMotion("non-string-frame"),
      frames: [123 as unknown as string],
    }),
    false,
    "non-string frame rejected",
  );
  assert.equal(
    registerMotion({
      ...sampleFrameMotion("bad-category"),
      category: "invalid" as MotionDef["category"],
    }),
    false,
    "invalid category rejected",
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
  assert.ok(
    filterMotions("plugin-pulse").some((motion) => motion.id === "plugin-pulse"),
    "contributed motion visible in default gallery search",
  );

  const motionSetting = getSettingDefinition("appearance.welcomeMotionId");
  assert.ok(motionSetting, "welcomeMotionId setting exists");
  assert.deepEqual(explainSettingValue(motionSetting, "plugin-pulse"), { ok: true });

  clearContributions();
  assert.equal(getMotion("plugin-pulse"), undefined);
});

test("registerRecipeOrAction validates optional metadata, filters by kind, and isolates sync/async faults", async () => {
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
      id: "bad-meta",
      kind: "action",
      label: "Bad Meta",
      description: 42 as unknown as string,
      run: () => undefined,
    }),
    false,
    "non-string optional description rejected without throwing",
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

test("renderContributedSignal isolates throwing, null-proto throws, and rejecting Promises", async () => {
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
  assert.equal(
    registerSignalSource({
      id: "null-proto-throw",
      label: "Null Proto Throw",
      render: () => {
        throw Object.create(null);
      },
    }),
    true,
  );
  assert.equal(
    registerSignalSource({
      id: "async-reject-signal",
      label: "Async Reject Signal",
      render: (() => Promise.reject(new Error("async boom"))) as unknown as () => string | null,
    }),
    true,
  );

  assert.deepEqual(renderContributedSignal("ok-signal"), { ok: true, value: "live" });
  assert.deepEqual(renderContributedSignal("throw-signal"), { ok: false, error: "signal crash" });
  assert.deepEqual(renderContributedSignal("null-proto-throw"), {
    ok: false,
    error: "Unknown error",
  });
  assert.deepEqual(renderContributedSignal("async-reject-signal"), {
    ok: false,
    error: "Signal source render must be synchronous",
  });
  // Flush microtasks so an uncaught rejection would surface if unhandled.
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.deepEqual(renderContributedSignal("unknown"), {
    ok: false,
    error: "Unknown signal source: unknown",
  });
  clearContributions();
});

test("contributeSettings validates all setting kinds, rejects collisions/bad metadata, and feeds deterministic docgen", () => {
  clearContributions();
  const validInputs: ContributedSetting[] = [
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
      choices: ["fast", "strict", "a`b"],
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
      key: "contrib.acme.template",
      label: "Acme Template",
      kind: "text",
      defaultValue: "line1\n`tick`|pipe",
    },
  ];

  const accepted = contributeSettings([
    ...validInputs,
    // Duplicate key
    {
      key: "contrib.acme.enabled",
      label: "Duplicate Enabled",
      kind: "toggle",
      defaultValue: false,
    },
    // Core namespace collision
    {
      key: "powerline.preset",
      label: "Core Collision",
      kind: "text",
      defaultValue: "evil",
    },
    // Missing namespace
    {
      key: "no-namespace",
      label: "Bad Key",
      kind: "toggle",
      defaultValue: false,
    },
    // Invalid select default
    {
      key: "contrib.acme.bad-select",
      label: "Bad Select",
      kind: "select",
      choices: ["a", "b"],
      defaultValue: "c",
    },
    // Non-finite number bounds
    {
      key: "contrib.acme.bad-bounds",
      label: "Bad Bounds",
      kind: "number",
      defaultValue: 10,
      min: Number.NaN,
    },
    // Non-string optional description
    {
      key: "contrib.acme.bad-desc",
      label: "Bad Desc",
      description: 123 as unknown as string,
      kind: "text",
      defaultValue: "ok",
    },
    // Non-iterable choices on non-select
    {
      key: "contrib.acme.bad-choices",
      label: "Bad Choices",
      kind: "toggle",
      defaultValue: true,
      choices: 99 as unknown as string[],
    } as unknown as ContributedSetting,
  ]);

  assert.equal(accepted, 4);
  assert.equal(getContributedSettings().length, 4);
  assert.equal(getContributedSetting("contrib.acme.mode")?.defaultValue, "strict");
  assert.equal(getContributedSetting("contrib.acme.template")?.defaultValue, "line1\n`tick`|pipe");

  const md = generateSettingsContractMarkdown(SETTINGS_REGISTRY, getContributedSettings());
  const mdReversed = generateSettingsContractMarkdown(
    SETTINGS_REGISTRY,
    [...getContributedSettings()].reverse(),
  );
  assert.equal(md, mdReversed, "docgen output must be deterministic regardless of input order");
  assert.match(md, /# Wishcraft Settings Contract/);
  assert.match(md, /## Contributed Settings/);
  assert.match(md, /`contrib\.acme\.enabled`/);
  assert.match(md, /`contrib\.acme\.mode`/);
  assert.match(md, /`contrib\.acme\.template`/);
  assert.match(md, /``a`b``/);
  assert.match(md, /``line1\\n`tick`\\\|pipe``/);
  assert.match(md, /5\.\.120/);
  assert.doesNotMatch(md, /contrib\.acme\.bad-select/);
  assert.doesNotMatch(md, /contrib\.acme\.bad-bounds/);

  clearContributions();
});
