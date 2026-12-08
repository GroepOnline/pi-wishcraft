import test from "node:test";
import assert from "node:assert/strict";
import type { SelectItem } from "@earendil-works/pi-tui";

import {
  applyOverlayFilter,
  applyOverlayQueryKey,
  isOverlayPrintable,
} from "../src/extension/ui/overlay-chrome.ts";

const items: SelectItem[] = [
  { label: "Change preset", value: "Change preset", description: "switch chef/default" },
  { label: "Set TPS value", value: "tps", description: "POWERLINE_TPS override" },
  { label: "Toggle UDP", value: "udp" },
];

test("applyOverlayFilter matches substring on label, value, and description", () => {
  assert.deepEqual(
    applyOverlayFilter(items, "chef").map((i) => i.value),
    ["Change preset"],
  );
  assert.deepEqual(
    applyOverlayFilter(items, "tps").map((i) => i.value),
    ["tps"],
  );
  assert.deepEqual(
    applyOverlayFilter(items, "UDP").map((i) => i.value),
    ["udp"],
  );
  assert.equal(applyOverlayFilter(items, "nope").length, 0);
  assert.equal(applyOverlayFilter(items, "  ").length, 3);
});

test("applyOverlayQueryKey types, backspaces, and clears with ctrl+u", () => {
  assert.equal(applyOverlayQueryKey("", "p"), "p");
  assert.equal(applyOverlayQueryKey("pre", "\x15"), "");
  assert.equal(applyOverlayQueryKey("pre", "\x7f"), "pr");
  assert.equal(applyOverlayQueryKey("pre", "\x1b"), null);
  assert.equal(applyOverlayQueryKey("caf", "é"), "café");
  assert.equal(applyOverlayQueryKey("caf", "😀"), "caf😀");
  assert.equal(applyOverlayQueryKey("caf😀", "\x7f"), "caf");
  assert.equal(applyOverlayQueryKey("caf", "\u0007"), null);
});

test("overlay text accepts composed input and erases one visible character at a time", () => {
  assert.equal(applyOverlayQueryKey("caf", "e\u0301"), "cafe\u0301");
  assert.equal(applyOverlayQueryKey("team 👩‍💻", "\x7f"), "team ");
  assert.equal(applyOverlayQueryKey("", "東京の設定"), "東京の設定");
  assert.equal(applyOverlayQueryKey("safe", "text\n"), null);
  assert.equal(applyOverlayFilter([{ value: "one", label: "café" }], "cafe\u0301").length, 1);
});

test("overlay input strips format characters from pasted text instead of dropping it", () => {
  assert.equal(applyOverlayQueryKey("q", "ab\u200bc\u00add"), "qabcd");
  assert.equal(applyOverlayQueryKey("q", "ab\u202ecd"), "qabcd");
  assert.equal(applyOverlayQueryKey("q", "ab\u2060cd"), "qabcd");
  assert.equal(applyOverlayQueryKey("", "👩‍💻"), "👩‍💻");
  assert.equal(applyOverlayQueryKey("q", "\u200b\u00ad\u2060"), null);
  assert.equal(applyOverlayQueryKey("q", "\u200d"), null);
  assert.equal(applyOverlayQueryKey("q", "ab\u0007cd"), null);
  assert.equal(isOverlayPrintable("\u200b"), false);
});
