import assert from "node:assert/strict";
import test from "node:test";
import { ansiToHtml } from "../scripts/preview-ansi.mjs";

test("preview inverse uses a terminal background block and restores default colors", () => {
  assert.equal(
    ansiToHtml("\x1b[7m<&>\x1b[27mplain"),
    '<span style="color:var(--screen-bg);background:var(--screen-fg)">&lt;&amp;&gt;</span>plain',
  );
});

test("preview inverse swaps explicit colors and follows foreground resets", () => {
  const html = ansiToHtml("\x1b[38;2;1;2;3;48;2;4;5;6;7mfirst\x1b[39msecond\x1b[27mthird");
  assert.match(html, /color:rgb\(4,5,6\);background:rgb\(1,2,3\)">first/);
  assert.match(html, /color:rgb\(4,5,6\);background:var\(--screen-fg\)">second/);
  assert.match(html, /<span style="background:rgb\(4,5,6\)">third<\/span>$/);
});
