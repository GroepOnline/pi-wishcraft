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

test("preview maps basic and bright SGR colors onto the 16-color palette", () => {
  assert.match(ansiToHtml("\x1b[31mred"), /color:rgb\(205,0,0\)">red/);
  assert.match(ansiToHtml("\x1b[91mbright"), /color:rgb\(255,0,0\)">bright/);
  assert.match(ansiToHtml("\x1b[44mblue bg"), /background:rgb\(0,0,238\)">blue bg/);
  assert.match(ansiToHtml("\x1b[102mbright bg"), /background:rgb\(0,255,0\)">bright bg/);
  assert.match(ansiToHtml("\x1b[31mred\x1b[39mplain"), /<\/span>plain$/);
});

test("indexed ANSI colors 0..15 match the xterm palette and their basic/bright equivalents", () => {
  const expected = [
    [0, 0, 0], [205, 0, 0], [0, 205, 0], [205, 205, 0],
    [0, 0, 238], [205, 0, 205], [0, 205, 205], [229, 229, 229],
    [127, 127, 127], [255, 0, 0], [0, 255, 0], [255, 255, 0],
    [92, 92, 255], [255, 0, 255], [0, 255, 255], [255, 255, 255],
  ];
  for (let index = 0; index < 16; index++) {
    const fg = index < 8 ? 30 + index : 90 + index - 8;
    const bg = index < 8 ? 40 + index : 100 + index - 8;
    const indexedFg = ansiToHtml("\x1b[38;5;" + index + "mink");
    const indexedBg = ansiToHtml("\x1b[48;5;" + index + "mink");
    assert.equal(indexedFg, ansiToHtml("\x1b[" + fg + "mink"));
    assert.equal(indexedBg, ansiToHtml("\x1b[" + bg + "mink"));
    assert.match(indexedFg, new RegExp("color:rgb\\(" + expected[index].join(",") + "\\)"));
    assert.match(indexedBg, new RegExp("background:rgb\\(" + expected[index].join(",") + "\\)"));
  }
});

test("SGR color parameters equal to reset codes remain color parameters", () => {
  assert.match(ansiToHtml("\x1b[1;38;2;39;0;22;48;2;27;49;0mink"), /color:rgb\(39,0,22\);background:rgb\(27,49,0\);font-weight:600">ink/);
});
