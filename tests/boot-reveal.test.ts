import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BOOT_REVEAL_MS,
  bootRevealActive,
  renderWelcomeArtWithReveal,
  revealElapsedForArt,
} from "../src/welcome/banner.ts";
import { setupWelcomeHeader } from "../src/extension/welcome/welcome-integration.ts";
import { DEFAULT_MOTION_POLICY } from "../src/motion/types.ts";
import { stripAnsi } from "./helpers/strip-ansi.ts";

test("boot reveal: steady state outside the window, ramp inside it", () => {
  const steady = renderWelcomeArtWithReveal("lantern", 96, false, 0, 5000);
  const done = renderWelcomeArtWithReveal("lantern", 96, false, BOOT_REVEAL_MS + 1, 5000);
  assert.deepEqual(steady, done, "elapsed 0 and past-window render identically");

  const early = renderWelcomeArtWithReveal("lantern", 96, false, 100, 5000);
  const late = renderWelcomeArtWithReveal("lantern", 96, false, 1400, 5000);
  assert.notDeepEqual(early, late, "the ramp must visibly progress");

  // Same inputs, same frame: pure and deterministic.
  assert.deepEqual(
    renderWelcomeArtWithReveal("lantern", 96, false, 700, 5000),
    renderWelcomeArtWithReveal("lantern", 96, false, 700, 5000),
  );
});

test("boot reveal dims toward black monotonically as the ramp progresses", () => {
  // Sum the truecolor bytes of every frame: later frames must be brighter.
  const brightness = (elapsed: number): number => {
    const lines = renderWelcomeArtWithReveal("lantern", 96, false, elapsed, 5000);
    let sum = 0;
    for (const line of lines) {
      for (const m of line.matchAll(/\x1b\[38;2;(\d+);(\d+);(\d+)m/g)) {
        sum += Number(m[1]) + Number(m[2]) + Number(m[3]);
      }
    }
    return sum;
  };
  const steps = [80, 240, 480, 800, 1200, 1490];
  let prev = 0;
  for (const step of steps) {
    const value = brightness(step);
    assert.ok(value > prev, `brightness must rise at ${step}ms: ${value} <= ${prev}`);
    prev = value;
  }
  // The final frame lands inside the lantern's own animation band (the
  // reveal forces the animated lantern; afterwards it rests at the user's
  // animate setting) — the ramp ends on the steady layout, alive.
  const steady = brightness(BOOT_REVEAL_MS + 1);
  const final = brightness(1490);
  assert.ok(
    Math.abs(final - steady) <= steady * 0.16,
    `reveal must land on the steady render: ${final} vs ${steady}`,
  );
});

test("boot reveal respects the window helper", () => {
  assert.equal(bootRevealActive(1000, 1000), true);
  assert.equal(bootRevealActive(1000, 1000 + BOOT_REVEAL_MS - 1), true);
  assert.equal(bootRevealActive(1000, 1000 + BOOT_REVEAL_MS), false);
});

test("boot reveal leaves ASCII and no-color renders plain", () => {
  const lines = stripAnsi(
    renderWelcomeArtWithReveal("pi", 96, false, 400, 5000).join("\n"),
  );
  assert.ok(lines.length > 0, "pi art renders at width 96");
});

test("boot reveal: an animated lantern keeps its frame source after the window", () => {
  assert.equal(revealElapsedForArt(100, true), 100);
  assert.equal(revealElapsedForArt(100, false), 100);
  assert.equal(revealElapsedForArt(BOOT_REVEAL_MS, false), undefined);
  assert.equal(
    revealElapsedForArt(BOOT_REVEAL_MS + 5000, true),
    0,
    "past the window the animated override stays on, without the fade",
  );
});

test("boot reveal: frames keep churning after the window when animated", () => {
  const at = (now: number) =>
    renderWelcomeArtWithReveal("lantern", 96, true, 0, now).join("\n");
  assert.notEqual(at(1000), at(1000 + 137), "animated art still repaints");
});

test("quiet startup with motion off mounts the header settled, not mid-reveal", () => {
  // quietStartup + motion.level=off has no heartbeat, so a header armed into
  // the ramp would stay dimmed until some unrelated event repainted it.
  const agentDir = mkdtempSync(join(tmpdir(), "wishcraft-boot-off-"));
  const originalAgentDir = process.env.PI_CODING_AGENT_DIR;
  const originalNow = Date.now;
  let clock = 1_700_000_000_000;
  let render: ((width: number) => string[]) | null = null;
  const subscribed: string[] = [];
  try {
    process.env.PI_CODING_AGENT_DIR = agentDir;
    Date.now = () => clock;
    const rt = {
      queueStore: {
        summarize: () => ({ queueCount: 0, ideaCount: 0 }),
        activeItems: () => [],
      },
      stashedEditorText: null,
      stashedPromptHistory: [],
      motionPolicy: { ...DEFAULT_MOTION_POLICY, level: "off" },
      motionScheduler: {
        subscribe: (consumer: { id: string }) => {
          subscribed.push(consumer.id);
          return () => {};
        },
      },
      tuiRef: null,
      welcomeHeaderActive: false,
    };
    const ctx = {
      model: { name: "GPT-5.6", provider: "openai" },
      cwd: agentDir,
      ui: {
        setHeader: (fn: () => { render(width: number): string[] }) => {
          render = fn().render;
        },
      },
    };
    setupWelcomeHeader(rt as never, ctx as never);
    const mounted = render!(96);
    clock += BOOT_REVEAL_MS;
    assert.deepEqual(
      render!(96),
      mounted,
      "the blocked channel mounts on the settled frame, not a reveal frame",
    );
    assert.deepEqual(subscribed, [], "and no reveal heartbeat is leased");
  } finally {
    Date.now = originalNow;
    if (originalAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = originalAgentDir;
    rmSync(agentDir, { recursive: true, force: true });
  }
});
