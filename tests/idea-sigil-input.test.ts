import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerSessionLifecycle } from "../src/extension/session/session-lifecycle.ts";
import { createRuntimeState } from "../src/extension/core/state.ts";
import { setConfig } from "../src/extension/core/state.ts";
import { parsePowerlineConfig } from "../src/config/powerline-config.ts";
import { PRESET_NAMES } from "../src/extension/core/state.ts";

/**
 * `# note` is documented as a capture, not a prompt. It used to be captured by
 * the custom editor — a TUI-only component — so an RPC host sent the same text to
 * the model and paid for a turn. The `input` event runs in every host and can
 * answer `handled`, which is the "consumed, do not start a run" signal.
 */

function fakePi() {
  const handlers = new Map<string, Array<(event: any, ctx: any) => unknown>>();
  return {
    handlers,
    on(event: string, handler: (event: any, ctx: any) => unknown) {
      handlers.set(event, [...(handlers.get(event) ?? []), handler]);
    },
  };
}

function withAgentDir(run: (dir: string) => Promise<void>): () => Promise<void> {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), "wishcraft-sigil-"));
    const previous = process.env.PI_CODING_AGENT_DIR;
    process.env.PI_CODING_AGENT_DIR = dir;
    try {
      await run(dir);
    } finally {
      if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

test(
  "a # line is captured and the run is not started",
  withAgentDir(async () => {
    setConfig(parsePowerlineConfig({}, PRESET_NAMES));
    const pi = fakePi();
    const rt = createRuntimeState({});
    rt.enabled = false;
    registerSessionLifecycle(pi as never, rt);
    const input = pi.handlers.get("input")?.[0];
    assert.ok(input, "the extension must register an input handler");

    const notices: string[] = [];
    const ctx = { cwd: process.cwd(), hasUI: false, ui: { notify: (m: string) => notices.push(m) } };
    const result = (await input({ text: "# benchmark the new provider path", source: "rpc" }, ctx)) as {
      action: string;
    };

    assert.equal(result.action, "handled");
    const queued = rt.queueStore.activeItems({ cwd: process.cwd() });
    assert.equal(queued.length >= 1, true, "the idea must land in the queue");
    assert.ok(
      notices.some((notice) => notice.includes("Idea saved")),
      `expected an idea notice, got ${notices.join(", ")}`,
    );
  }),
);

test(
  "ordinary text is left for the model",
  withAgentDir(async () => {
    const pi = fakePi();
    const rt = createRuntimeState({});
    rt.enabled = false;
    registerSessionLifecycle(pi as never, rt);
    const input = pi.handlers.get("input")?.[0];
    assert.ok(input);
    const ctx = { cwd: process.cwd(), hasUI: false, ui: { notify: () => {} } };

    const result = (await input({ text: "refactor the parser", source: "rpc" }, ctx)) as { action: string };
    assert.equal(result.action, "continue");
  }),
);

test(
  "extension-injected text is never swallowed as a capture",
  withAgentDir(async () => {
    const pi = fakePi();
    const rt = createRuntimeState({});
    rt.enabled = false;
    registerSessionLifecycle(pi as never, rt);
    const input = pi.handlers.get("input")?.[0];
    assert.ok(input);
    const ctx = { cwd: process.cwd(), hasUI: false, ui: { notify: () => {} } };

    // Queue delivery starts with `[powerline idea …]`; a repairs summary could
    // legitimately start with the sigil, and swallowing it would lose the text.
    const result = (await input({ text: "# delivered by the queue", source: "extension" }, ctx)) as {
      action: string;
    };
    assert.equal(result.action, "continue");
  }),
);

test(
  "a sigil with no text is not a capture",
  withAgentDir(async () => {
    const pi = fakePi();
    const rt = createRuntimeState({});
    rt.enabled = false;
    registerSessionLifecycle(pi as never, rt);
    const input = pi.handlers.get("input")?.[0];
    assert.ok(input);
    const ctx = { cwd: process.cwd(), hasUI: false, ui: { notify: () => {} } };

    assert.deepEqual(await input({ text: "#", source: "rpc" }, ctx), { action: "continue" });
    assert.deepEqual(await input({ text: "#nospace", source: "rpc" }, ctx), { action: "continue" });
  }),
);
