import test from "node:test";
import assert from "node:assert/strict";
import {
  createOperatorSurface,
  createRpcSurface,
  createTuiSurface,
  DEFAULT_RPC_WIDTH,
  type SelectSpec,
  type SurfaceContext,
} from "../src/surfaces/operator-surface.ts";

/**
 * The operator surface is the answer to "every overlay branches on ctx.mode
 * itself". These tests pin the contract per host, and in particular that an RPC
 * host never silently loses a command: `custom` degrades to a fallback or to the
 * same item list, and `select` reaches the host dialog with the labels intact.
 */

function dialogs(overrides: Partial<NonNullable<SurfaceContext["ui"]>> = {}) {
  const calls: { notify: string[]; select: string[][]; confirm: number; input: number } = {
    notify: [],
    select: [],
    confirm: 0,
    input: 0,
  };
  const ui: NonNullable<SurfaceContext["ui"]> = {
    notify: (message) => calls.notify.push(message),
    select: async (_title, options) => {
      calls.select.push(options);
      return options[0];
    },
    confirm: async () => {
      calls.confirm += 1;
      return true;
    },
    input: async () => {
      calls.input += 1;
      return "typed";
    },
    ...overrides,
  };
  return { ui, calls };
}

const FRUIT: SelectSpec<string> = {
  title: "Pick a fruit",
  hint: "enter picks",
  options: [
    { value: "apple", label: "Apple" },
    { value: "pear", label: "Pear", description: "green" },
  ],
};

test("a TUI context gets the TUI adapter, an rpc context the RPC adapter", () => {
  assert.equal(createOperatorSurface({ mode: "tui" }).mode, "tui");
  assert.equal(createOperatorSurface({ mode: "rpc" }).mode, "rpc");
  // An unknown/absent mode is a TUI: the TUI adapter degrades to host dialogs.
  assert.equal(createOperatorSurface({}).mode, "tui");
});

test("select maps the picked label back to its value", async () => {
  const seen: string[][] = [];
  const surface = createRpcSurface({
    mode: "rpc",
    ui: {
      select: async (_title, options) => {
        seen.push(options);
        return options[1];
      },
    },
  });
  assert.equal(await surface.select(FRUIT), "pear");
  assert.deepEqual(seen, [["Apple", "Pear"]]);
});

test("select returns null when the host dialog is cancelled or absent", async () => {
  const cancelled = createRpcSurface({
    mode: "rpc",
    ui: { select: async () => undefined },
  });
  assert.equal(await cancelled.select(FRUIT), null);

  const absent = createRpcSurface({ mode: "rpc", ui: {} });
  assert.equal(await absent.select(FRUIT), null);
});

test("a TUI surface prefers the rich overlay and falls back to the host dialog", async () => {
  const overlayCalls: SelectSpec<string>[] = [];
  const withOverlay = createTuiSurface(
    { mode: "tui", ui: dialogs().ui },
    {
      tuiSelect: async (spec) => {
        overlayCalls.push(spec);
        return spec.options[0]?.value ?? null;
      },
    },
  );
  assert.equal(await withOverlay.select(FRUIT), "apple");
  assert.equal(overlayCalls.length, 1);

  const { ui, calls } = dialogs();
  const withoutOverlay = createTuiSurface({ mode: "tui", ui });
  assert.equal(await withoutOverlay.select(FRUIT), "apple");
  assert.deepEqual(calls.select, [["Apple", "Pear"]]);
});

test("custom in RPC mode runs the caller's fallback instead of drawing", async () => {
  let drawn = false;
  const surface = createRpcSurface({ mode: "rpc", ui: dialogs().ui });
  const result = await surface.custom(
    () => {
      drawn = true;
      return {};
    },
    { fallback: async () => "fallback-value" },
  );
  assert.equal(result, "fallback-value");
  assert.equal(drawn, false, "an RPC host must never run a component factory");
});

test("custom in RPC mode degrades to select over the same items when there is no fallback", async () => {
  const { ui } = dialogs({ select: async (_title, options) => options[1] });
  const surface = createRpcSurface({ mode: "rpc", ui });
  const result = await surface.custom<string>(() => ({}), { select: FRUIT });
  assert.equal(result, "pear");
});

test("custom with neither fallback nor select returns null rather than throwing", async () => {
  const surface = createRpcSurface({ mode: "rpc", ui: dialogs().ui });
  assert.equal(await surface.custom(() => ({})), null);
});

test("custom in TUI mode draws through the host", async () => {
  let drawn = 0;
  const surface = createTuiSurface(
    { mode: "tui", ui: dialogs().ui },
    {
      tuiCustom: async () => {
        drawn += 1;
        return "drawn";
      },
    },
  );
  assert.equal(await surface.custom(() => ({})), "drawn");
  assert.equal(drawn, 1);
});

test("confirm and input delegate to the host dialog primitives", async () => {
  const { ui, calls } = dialogs();
  const surface = createRpcSurface({ mode: "rpc", ui });
  assert.equal(await surface.confirm({ title: "Sure?", message: "delete it" }), true);
  assert.equal(await surface.input({ title: "Name", placeholder: "skill" }), "typed");
  assert.equal(calls.confirm, 1);
  assert.equal(calls.input, 1);

  const bare = createRpcSurface({ mode: "rpc", ui: {} });
  assert.equal(await bare.confirm({ title: "Sure?", message: "x" }), false);
  assert.equal(await bare.input({ title: "Name" }), null);
});

test("width comes from powerline.rpcWidth and is clamped to something drawable", () => {
  assert.equal(createRpcSurface({ mode: "rpc" }).width(), DEFAULT_RPC_WIDTH);
  assert.equal(createRpcSurface({ mode: "rpc" }, { rpcWidth: 120 }).width(), 120);
  assert.equal(createRpcSurface({ mode: "rpc" }, { rpcWidth: 5 }).width(), 20);
  assert.equal(createRpcSurface({ mode: "rpc" }, { rpcWidth: 9000 }).width(), 400);
  assert.equal(createRpcSurface({ mode: "rpc" }, { rpcWidth: Number.NaN }).width(), DEFAULT_RPC_WIDTH);
});

test("notify reaches the host in both modes", () => {
  const tui = dialogs();
  createTuiSurface({ mode: "tui", ui: tui.ui }).notify("hello", "warning");
  const rpc = dialogs();
  createRpcSurface({ mode: "rpc", ui: rpc.ui }).notify("hello", "error");
  assert.deepEqual(tui.calls.notify, ["hello"]);
  assert.deepEqual(rpc.calls.notify, ["hello"]);
});

test("select clamps maxVisible to the number of options", async () => {
  const seen: Array<number | undefined> = [];
  const surface = createTuiSurface(
    { mode: "tui", ui: dialogs().ui },
    {
      tuiSelect: async (spec) => {
        seen.push(spec.maxVisible);
        return null;
      },
    },
  );
  await surface.select({ ...FRUIT, maxVisible: 40 });
  await surface.select({ ...FRUIT, maxVisible: 0 });
  await surface.select(FRUIT);
  assert.deepEqual(seen, [2, 1, 2]);
});
