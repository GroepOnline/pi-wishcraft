import assert from "node:assert/strict";
import test from "node:test";
import { appearanceAudition } from "../src/extension/settings/appearance-audition.ts";
import { parsePowerlineConfig } from "../src/config/parse.ts";
import { DEFAULT_MOTION_POLICY } from "../src/motion/types.ts";

const theme = {
  fg: (_color: string, text: string) => text,
  bold: (text: string) => text,
};

test("signal-layout audition uses the live event motion, not the layout signature", () => {
  const lines = appearanceAudition(
    parsePowerlineConfig({ preset: "lanternwake", appearance: { base: "lanternwake" }, indicator: "rail" }, ["lanternwake"]),
    "appearance.signalLayout",
    "threadbound",
    {
      sceneIndex: 0,
      policy: { ...DEFAULT_MOTION_POLICY, noColor: true },
      theme: theme as never,
      width: 80,
    },
  );
  assert.match(lines[1] ?? "", /woven · ember-relay · edit/);
  assert.doesNotMatch(lines[1] ?? "", /stitch-travel/);
});
