import test from "node:test";
import assert from "node:assert/strict";
import { coalesceSgr, visibleText } from "../src/render/sgr.ts";

/**
 * The status bar re-sends its whole painted string to the host every tick, and a
 * per-cell rail writes the same colour twenty times in a row. Coalescing is a
 * pure byte-level optimisation, so the only thing that must hold is: **the
 * terminal draws exactly the same thing**.
 */

const SGR = (code: string) => `\x1b[${code}m`;
const RESET = SGR("0");

test("visibleText drops escape sequences", () => {
  assert.equal(visibleText(`${SGR("31")}red${RESET} plain`), "red plain");
});

test("a repeated colour is emitted once", () => {
  const input = Array.from({ length: 20 }, () => `${SGR("38;5;33")}─`).join("") + RESET;
  const output = coalesceSgr(input);
  assert.ok(output.length < input.length / 4, `${input.length} -> ${output.length}`);
  assert.equal(visibleText(output), visibleText(input));
  assert.equal(output.split(SGR("38;5;33")).length - 1, 1, "the colour appears once");
});

test("back-to-back identical sequences collapse", () => {
  const output = coalesceSgr(`${SGR("1")}${SGR("1")}bold${SGR("22")}plain`);
  assert.equal(output, `${SGR("1")}bold${SGR("22")}plain`);
});

test("truecolor is tracked exactly, not approximately", () => {
  const input = `${SGR("38;2;10;20;30")}a${SGR("38;2;10;20;30")}b${SGR("38;2;10;21;30")}c${RESET}`;
  const output = coalesceSgr(input);
  assert.equal(visibleText(output), "abc");
  // Same colour twice → once; a different colour is a different sequence.
  assert.equal(output.split("38;2;10;20;30").length - 1, 1);
  assert.ok(output.includes("38;2;10;21;30"));
});

test("a row that ends in a reset still ends in one after coalescing", () => {
  const output = coalesceSgr(`${SGR("31")}${SGR("31")}red${RESET}`);
  assert.ok(output.endsWith(RESET), JSON.stringify(output));
});

test("coalescing never removes the terminator, and adds one when state is left open", () => {
  // Redundant statements dropped while a colour was active at the end: the
  // output must not leave the host painted red.
  const output = coalesceSgr(`${SGR("1")}${SGR("1")}${SGR("31")}red`);
  assert.ok(output.endsWith(RESET), JSON.stringify(output));
});

test("a string with nothing to drop is returned byte-identical", () => {
  const input = `${SGR("31")}red`;
  assert.equal(coalesceSgr(input), input);
});

test("an unknown sequence is preserved and clears the tracked state", () => {
  const input = `${SGR("32")}ok${SGR("2J")}tail${SGR("32")}again`;
  const output = coalesceSgr(input);
  assert.ok(output.includes(SGR("2J")), "a non-SGR sequence must survive");
  // After the unknown sequence the coalescer stops trusting its state, so the
  // second green is kept rather than assumed already active.
  assert.equal(output.split(SGR("32")).length - 1, 2);
});

test("an unmodelled SGR attribute is passed through and resets the state", () => {
  const output = coalesceSgr(`${SGR("53")}x${SGR("53")}y`);
  assert.equal(output.split(SGR("53")).length - 1, 2);
});

test("nothing to gain returns the identical string", () => {
  const input = "plain text";
  assert.equal(coalesceSgr(input), input);
});

test("a coloured row round-trips through the paint path unchanged visually", () => {
  const row = [SGR("40"), SGR("37"), "model", RESET, " | ", SGR("36"), "42%", RESET].join("");
  const output = coalesceSgr(row);
  assert.equal(visibleText(output), "model | 42%");
  assert.ok(output.includes(SGR("36")), "the context colour survives");
});
