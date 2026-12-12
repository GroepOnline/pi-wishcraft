import assert from "node:assert/strict";
import { test } from "node:test";
import { detectEnvironment, motionLevelFromEnv } from "../src/theme/detect.ts";
import {
  describeMotionLevel,
  describePolicy,
  idleFps,
  isMotionLevel,
  policyFromEnvironment,
  screenReaderStatus,
} from "../src/motion/accessibility.ts";
import {
  allowedChannels,
  channelAllowed,
  effectiveLevel,
  motionPaintAllowed,
  targetFps,
} from "../src/motion/policy.ts";

const REDUCED_MOTION_ENV_KEYS = [
  "WISHCRAFT_REDUCED_MOTION",
  "PREFER_REDUCED_MOTION",
  "MOZ_PREFER_REDUCED_MOTION",
] as const;
const TRUTHY_REDUCED_MOTION_VALUES = ["1", "true", "on", "yes", "reduce", "unknown"] as const;
const FALSY_REDUCED_MOTION_VALUES = ["0", "false", "off", "no", "no-preference", ""] as const;

test("detectEnvironment honors NO_COLOR, dumb TERM, and screen-reader flags", () => {
  const env = detectEnvironment({
    NO_COLOR: "1",
    TERM: "dumb",
    WISHCRAFT_SCREEN_READER: "1",
    WISHCRAFT_REDUCED_MOTION: "1",
  });
  assert.equal(env.noColor, true);
  assert.equal(env.dumb, true);
  assert.equal(env.screenReader, true);
  assert.equal(env.reducedMotion, true);
});

test("policyFromEnvironment forces off for screen readers and 0 FPS idle", () => {
  const policy = policyFromEnvironment(
    { WISHCRAFT_SCREEN_READER: "1", WISHCRAFT_MOTION: "full" },
    "full",
  );
  assert.equal(policy.screenReader, true);
  assert.equal(policy.level, "off");
  assert.equal(idleFps(policy), 0);
  assert.deepEqual(allowedChannels("streaming", policy), []);
});

test("WISHCRAFT_MOTION overrides a persisted full level", () => {
  const policy = policyFromEnvironment({ WISHCRAFT_MOTION: "functional" }, "full");
  assert.equal(policy.level, "functional");
  assert.equal(effectiveLevel(policy), "functional");
  assert.ok(isMotionLevel("reduced"));
  assert.equal(motionLevelFromEnv({ WISHCRAFT_MOTION: "off" }), "off");
});

test("reduced motion drops continuous signal sweeps", () => {
  const policy = policyFromEnvironment({ PREFER_REDUCED_MOTION: "1" }, "full");
  assert.equal(policy.reducedMotion, true);
  assert.equal(effectiveLevel(policy), "reduced");
  assert.ok(!allowedChannels("streaming", policy).includes("signal"));
  assert.equal(targetFps(policy, ["workingGlyph"], ["workingGlyph"]), 3);
  assert.match(describePolicy(policy), /reduced/);
});

test("reduced-motion env matrix drives detection, runtime policy, and powerline paint identically", () => {
  const paintSettings = { enabled: true, keywords: true };
  const fullPaintPolicy = policyFromEnvironment({}, "full");

  const checkValue = (
    key: (typeof REDUCED_MOTION_ENV_KEYS)[number],
    value: string,
    expected: boolean,
  ) => {
    const env = { [key]: value } as NodeJS.ProcessEnv;
    const label = `${key}=${JSON.stringify(value)}`;
    assert.equal(detectEnvironment(env).reducedMotion, expected, `${label} detection`);
    assert.equal(policyFromEnvironment(env, "full").reducedMotion, expected, `${label} runtime policy`);
    assert.equal(
      motionPaintAllowed(paintSettings, env, true, fullPaintPolicy),
      !expected,
      `${label} powerline paint`,
    );
  };

  for (const key of REDUCED_MOTION_ENV_KEYS) {
    for (const value of TRUTHY_REDUCED_MOTION_VALUES) {
      checkValue(key, value, true);
    }
    for (const value of FALSY_REDUCED_MOTION_VALUES) {
      checkValue(key, value, false);
    }
  }
});

test("screen reader status is a stable sentence and levels are described", () => {
  assert.equal(
    screenReaderStatus({
      model: "gpt",
      git: "main (clean)",
      event: "thinking",
      contextPercent: 12,
    }),
    "Model: gpt | Git: main (clean) | State: thinking | Context: 12%",
  );
  assert.match(describeMotionLevel("off"), /zero animated frames/i);
  assert.match(describeMotionLevel("full"), /sweeps/i);
});

test("channelAllowed mirrors the per-channel a11y filter and toggles", () => {
  const full = policyFromEnvironment({}, "full");
  assert.equal(channelAllowed("panelIndicator", full), true);
  assert.equal(channelAllowed("signal", full), true);

  // The welcome overlay checks this directly: a panel indicator must not
  // animate under a screen reader or an explicit off.
  const screenReader = policyFromEnvironment({ WISHCRAFT_SCREEN_READER: "1" }, "full");
  assert.equal(channelAllowed("panelIndicator", screenReader), false);
  const off = policyFromEnvironment({ WISHCRAFT_MOTION: "off" }, "full");
  assert.equal(channelAllowed("panelIndicator", off), false);

  const functional = policyFromEnvironment({ WISHCRAFT_MOTION: "functional" }, "full");
  assert.equal(channelAllowed("panelIndicator", functional), true);
  assert.equal(channelAllowed("deckTransient", functional), false);

  const reduced = policyFromEnvironment({ PREFER_REDUCED_MOTION: "1" }, "full");
  assert.equal(channelAllowed("signal", reduced), false);
  assert.equal(channelAllowed("panelIndicator", reduced), true);

  // A user toggle still wins: with the state toggle off, panelIndicator is
  // excluded by the per-channel check and by the event filter alike.
  const toggledOff = { ...full, toggles: { ...full.toggles, state: false } };
  assert.equal(channelAllowed("panelIndicator", toggledOff), false);
  for (const event of ["streaming", "idle", "thinking"] as const) {
    assert.ok(!allowedChannels(event, toggledOff).includes("panelIndicator"));
  }
});
