import test from "node:test";
import assert from "node:assert/strict";
import { showSelectOverlay } from "../src/extension/ui/overlay-chrome.ts";
import { SETTING_DEFAULTS } from "../src/config/settings-registry.ts";

/**
 * `showSelectOverlay` has 21 call sites, and every one of them used to end in
 * `ctx.ui.custom(...)` — which an RPC host ignores. The command then did nothing
 * visible. It now goes through `OperatorSurface`, so the TUI keeps the filterable
 * overlay and an RPC host gets its own dialog over the same labels.
 */

const ITEMS = [
  { value: "a", label: "Alpha", description: "first" },
  { value: "b", label: "Beta" },
];

test("an RPC host gets the host dialog with the same labels", async () => {
  const seen: { title: string; options: string[] }[] = [];
  const ctx = {
    mode: "rpc",
    ui: {
      select: async (title: string, options: string[]) => {
        seen.push({ title, options });
        return "Beta";
      },
      custom: () => {
        throw new Error("an RPC host must not be asked to draw a component");
      },
    },
  };

  const picked = await showSelectOverlay(ctx, "Pick", "enter picks", ITEMS, 10);

  assert.equal(picked?.value, "b");
  assert.deepEqual(seen, [{ title: "Pick", options: ["Alpha", "Beta"] }]);
});

test("an RPC host that cancels yields null instead of throwing", async () => {
  const ctx = { mode: "rpc", ui: { select: async () => undefined } };
  assert.equal(await showSelectOverlay(ctx, "Pick", "", ITEMS, 10), null);
});

test("a TUI host still uses the component factory", async () => {
  let drew = false;
  const ctx = {
    mode: "tui",
    ui: {
      custom: async (factory: unknown) => {
        drew = true;
        // The factory is a real component builder; the host resolves it with a
        // result. Asserting the call happened is enough here.
        assert.equal(typeof factory, "function");
        return ITEMS[0];
      },
    },
  };
  const picked = await showSelectOverlay(ctx, "Pick", "hint", ITEMS, 10);
  assert.equal(drew, true);
  assert.equal(picked?.value, "a");
});

test("powerline.rpcWidth is a registered setting with a sane default", () => {
  assert.equal(SETTING_DEFAULTS["powerline.rpcWidth"], 80);
});
