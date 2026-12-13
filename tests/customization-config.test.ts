import test from "node:test";
import assert from "node:assert/strict";
import { parsePowerlineConfig } from "../src/config/powerline-config.ts";
import {
  registerCustomSegments,
  renderSegment,
  countListeningPorts,
} from "../src/segments/index.ts";
import {
  invalidatePortsCache,
  probeListeningPorts,
} from "../src/segments/ports.ts";
import { tpsSamples } from "../src/usage/tps-ring.ts";
import { getMotion } from "../src/motion/catalog.ts";
import { composerPreview, draftFromMotion, nudgeComposer } from "../src/motion/composer.ts";
import { previewStrip } from "../src/motion/gallery.ts";

const PRESETS_FOR_TEST = ["default", "chef"] as const;

test("parsePowerlineConfig parses custom command/env/static segments", () => {
  const config = parsePowerlineConfig(
    {
      preset: "chef",
      segments: {
        ports: {
          type: "command",
          command: "echo 7",
          prefix: "p:",
          color: "muted",
          cacheMs: 1000,
        },
        who: { type: "env", env: "USER", prefix: "u:" },
        tag: { type: "static", text: "CHEF", color: "accent" },
        bad: { type: "command" }, // missing command -> dropped
      },
    },
    PRESETS_FOR_TEST as unknown as readonly string[],
  );

  assert.deepEqual(Object.keys(config.segments).sort(), [
    "ports",
    "tag",
    "who",
  ]);
  assert.equal(config.segments.ports.type, "command");
  assert.equal(config.segments.ports.cacheMs, 1000);
  assert.equal(config.segments.who.type, "env");
  assert.equal(config.segments.tag.type, "static");
});

test("parsePowerlineConfig parses custom presets referencing built-in and custom segments", () => {
  const config = parsePowerlineConfig(
    {
      preset: "mine",
      segments: { ports: { type: "command", command: "echo 1" } },
      presets: {
        mine: {
          left: ["hostname", "custom:ports"],
          right: ["time"],
          separator: "slash",
          colors: { model: "text" },
        },
      },
    },
    PRESETS_FOR_TEST as unknown as readonly string[],
  );

  assert.equal(config.preset, "mine");
  assert.deepEqual(Object.keys(config.presets), ["mine"]);
  assert.deepEqual(config.presets.mine.left, ["hostname", "custom:ports"]);
  assert.equal(config.presets.mine.separator, "slash");
});

test("custom computed segments render via renderSegment", () => {
  const originalUser = process.env.USER;
  process.env.USER = "testuser";
  try {
    const config = parsePowerlineConfig(
      {
        preset: "chef",
        segments: {
          who: { type: "env", env: "USER", prefix: "u:" },
          missing: { type: "env", env: "NOPE_XYZ" },
          missingFallback: { type: "env", env: "NOPE_XYZ", fallback: "n/a" },
        },
      },
      PRESETS_FOR_TEST as unknown as readonly string[],
    );
    registerCustomSegments(config.segments);

    const ctx: any = {
      theme: { fg: (_c: string, t: string) => t },
      colors: {},
      extensionStatuses: new Map(),
      customItemsById: new Map(),
      options: {},
    };
    const who = renderSegment("custom:who" as any, ctx);
    assert.equal(who.visible, true);
    assert.match(who.content, /^u: · testuser/);

    const missing = renderSegment("custom:missing" as any, ctx);
    assert.equal(missing.visible, false);

    const fallback = renderSegment("custom:missingFallback" as any, ctx);
    assert.equal(fallback.visible, true);
    assert.equal(fallback.content, "n/a");
  } finally {
    if (originalUser === undefined) {
      delete process.env.USER;
    } else {
      process.env.USER = originalUser;
    }
  }
});

test("tps starts as unavailable (no fake session-average after reload)", () => {
  tpsSamples.length = 0;
  const theme: any = { fg: (_c: string, t: string) => t };
  const ctx: any = {
    theme,
    colors: {},
    options: {},
    usageStats: {
      input: 0,
      output: 50000,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
      subagentCost: 0,
    },
    customItemsById: new Map(),
    extensionStatuses: new Map(),
  };
  const r = renderSegment("tps" as any, ctx);
  const text = r.content.replace(/\x1b\[[0-9;]*m/g, "").trim();
  // No two-point sample exists yet, so show unavailable rather than a fake
  // zero rate or the raw cumulative token value.
  assert.match(text, /--$/);
  assert.ok(!/50000/.test(text), `must not echo raw output: ${text}`);
});

test("countListeningPorts reports unknown before the first probe, then a unique count", async () => {
  invalidatePortsCache();
  // Render-path safety: with a cold cache the reader reports unknown (-1)
  // instead of spawning `ss` synchronously from the paint.
  assert.equal(countListeningPorts(), -1);

  await probeListeningPorts();
  const n = countListeningPorts();
  assert.equal(typeof n, "number");
  assert.ok(n >= 0 && Number.isInteger(n), `expected integer >= 0, got ${n}`);
});

test("segmentLabels override tps/open_ports text", async () => {
  // The open_ports segment reads the async probe cache; warm it so the
  // rendered text is a real count rather than the cold-cache `?` marker.
  await probeListeningPorts();
  const theme: any = { fg: (_c: string, t: string) => t };
  const base: any = {
    theme,
    colors: {},
    options: {},
    segmentLabels: new Map(),
    usageStats: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
      subagentCost: 0,
    },
    customItemsById: new Map(),
    extensionStatuses: new Map(),
  };
  // no label -> just the icon + value
  const noLabel = renderSegment("open_ports" as any, base);
  const stripped = noLabel.content.replace(/\x1b\[[0-9;]*m/g, "").trim();
  assert.ok(/\d+ tcp$/.test(stripped), `expected a TCP port count, got ${stripped}`);
  // with label -> icon + "ports <count>"
  const labeled = renderSegment("open_ports" as any, {
    ...base,
    segmentLabels: new Map([["open_ports", "ports"]]),
  });
  const s2 = labeled.content.replace(/\x1b\[[0-9;]*m/g, "").trim();
  assert.match(s2, /ports \d+ tcp$/);
});

test("parsePowerlineConfig parses segmentLabels", () => {
  const cfg = parsePowerlineConfig(
    {
      preset: "chef",
      segmentLabels: { tps: "speed", open_ports: "ports", bad: "  " },
    },
    ["default", "chef"] as unknown as readonly string[],
  );
  assert.deepEqual(cfg.segmentLabels, { tps: "speed", open_ports: "ports" });
});

test("segmentLabels apply to any segment (label between icon and value)", () => {
  const theme: any = { fg: (_c: string, t: string) => t };
  const ctx: any = {
    theme,
    colors: {},
    options: {},
    segmentLabels: new Map([["time", "clock"]]),
    usageStats: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
      subagentCost: 0,
    },
    sessionStartTime: Date.now(),
    customItemsById: new Map(),
    extensionStatuses: new Map(),
  };
  const rendered = renderSegment("time" as any, ctx);
  const stripped = rendered.content.replace(/\x1b\[[0-9;]*m/g, "").trim();
  assert.match(stripped, /clock \d{1,2}:\d{2}/);
});

test("segment template replaces {value} and combines with a label", () => {
  const theme: any = { fg: (_c: string, t: string) => t };
  const base: any = {
    theme,
    colors: {},
    options: {},
    segmentLabels: new Map(),
    usageStats: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
      subagentCost: 0,
    },
    customItemsById: new Map(),
    extensionStatuses: new Map(),
  };

  const templated = renderSegment("tps" as any, {
    ...base,
    options: { tps: { template: "{value} tok/s" } },
  });
  const s1 = templated.content.replace(/\x1b\[[0-9;]*m/g, "").trim();
  assert.match(s1, /-- tok\/s$/);
  assert.ok(!/tok\/s tok\/s/.test(s1), `template applied twice: ${s1}`);

  const labeled = renderSegment("tps" as any, {
    ...base,
    options: { tps: { template: "{value} tok/s" } },
    segmentLabels: new Map([["tps", "speed"]]),
  });
  const s2 = labeled.content.replace(/\x1b\[[0-9;]*m/g, "").trim();
  assert.match(s2, /speed -- tok\/s$/);
});

test("parsePowerlineConfig parses tps windowMs and per-segment templates", () => {
  const cfg = parsePowerlineConfig(
    {
      preset: "chef",
      tps: { windowMs: 2000, mode: "out", template: "{value} tok/s" },
      time: { template: "{value} ⏱" },
    },
    ["default", "chef"] as unknown as readonly string[],
  );
  assert.equal(cfg.segmentOptions.tps?.windowMs, 2000);
  assert.equal(cfg.segmentOptions.tps?.mode, "out");
  assert.equal(cfg.segmentOptions.tps?.template, "{value} tok/s");
  assert.equal(cfg.segmentOptions.time?.template, "{value} ⏱");
  assert.equal(cfg.segmentOptions.path?.template, undefined);

  const clamped = parsePowerlineConfig(
    {
      preset: "chef",
      tps: { windowMs: 50, template: "   " },
    },
    ["default", "chef"] as unknown as readonly string[],
  );
  assert.equal(clamped.segmentOptions.tps?.windowMs, 500);
  assert.equal(clamped.segmentOptions.tps?.template, undefined);

  const capped = parsePowerlineConfig(
    { preset: "chef", tps: { windowMs: 99999 } },
    ["default", "chef"] as unknown as readonly string[],
  );
  assert.equal(capped.segmentOptions.tps?.windowMs, 5000);

  const invalidMode = parsePowerlineConfig(
    { preset: "chef", tps: { mode: "sideways" } },
    ["default", "chef"] as unknown as readonly string[],
  );
  assert.equal(invalidMode.segmentOptions.tps?.mode, undefined);
});

test("parsePowerlineConfig reloads a persisted composer motion exactly as previewed", () => {
  const source = getMotion("ember-relay");
  assert.ok(source);
  let draft = draftFromMotion(source, "streaming");
  for (const field of ["intervalMs", "trail", "direction", "ease", "geometry"] as const) {
    draft = nudgeComposer(draft, field, 1);
  }
  assert.notEqual(draft.id, source.id);

  const definition = {
    name: draft.name,
    geometry: draft.geometry,
    intervalMs: draft.intervalMs,
    trail: draft.trail,
    direction: draft.direction,
    ease: draft.ease,
    fallbackGlyph: draft.fallbackGlyph,
    colorRole: draft.colorRole,
    channels: draft.channels,
    loop: "while-active",
    description: "Composer round-trip fixture.",
  };
  const parsed = parsePowerlineConfig(
    {
      appearance: {
        motion: { streaming: draft.id },
        customMotions: {
          [draft.id]: definition,
          // A settings entry may not overwrite the builtin it was derived from.
          "ember-relay": definition,
        },
      },
    },
    PRESETS_FOR_TEST as unknown as readonly string[],
  );

  assert.equal(parsed.appearance.customMotions?.[draft.id]?.intervalMs, draft.intervalMs);
  assert.equal(parsed.appearance.customMotions?.["ember-relay"], undefined);
  const reloaded = getMotion(draft.id);
  assert.ok(reloaded);
  assert.equal(reloaded.category, "custom");
  assert.deepEqual(reloaded.generator, {
    geometry: draft.geometry,
    intervalMs: draft.intervalMs,
    trail: draft.trail,
    direction: draft.direction,
    ease: draft.ease,
  });
  assert.equal(previewStrip(reloaded, 5, 18), composerPreview(draft, 5, 18));

  parsePowerlineConfig({}, PRESETS_FOR_TEST as unknown as readonly string[]);
  assert.equal(getMotion(draft.id), undefined);
});
