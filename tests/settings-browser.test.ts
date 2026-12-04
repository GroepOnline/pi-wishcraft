import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { createRuntimeState } from "../src/extension/core/state.ts";
import { showWishcraftConfig } from "../src/extension/settings/settings-browser.ts";

test("search → inspect → cancel/save → reset only the project override", async t => {
  const root = mkdtempSync(join(tmpdir(), "wishcraft-settings-"));
  const project = join(root, "project");
  mkdirSync(join(project, ".pi"), { recursive: true });
  const globalFile = join(root, "settings.json");
  const projectFile = join(project, ".pi/settings.json");
  writeFileSync(globalFile, JSON.stringify({ powerline: { appearance: { palette: "hexforge" } } }));
  writeFileSync(projectFile, JSON.stringify({ powerline: { preset: "chef" } }));
  const original = readFileSync(projectFile, "utf8");
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = root;
  t.after(() => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    rmSync(root, { force: true, recursive: true });
  });
  type Screen = { handleInput(key: string): void; render(width: number): string[] };
  const notifications: string[] = [];
  const ctx = { cwd: project, ui: { notify(message: string) { notifications.push(message); }, custom(factory: (...args: unknown[]) => Screen) {
    const ui = factory({ requestRender: () => undefined, terminal: { rows: 24 } }, { fg: (_: string, s: string) => s, bold: (s: string) => s }, {}, () => undefined);
    const press = (...keys: string[]) => keys.forEach(key => ui.handleInput(key));
    const draw = (width = 64) => ui.render(width).join("\n");
    press("/", ..."nonexistent", "\r", "\r");
    assert.match(draw(), /No matching settings/);
    press("\x1b", "/", ..."palette", "\r");
    assert.match(draw(), /Color palette.*hexforge/);
    assert.match(draw(), /project settings/);
    assert.ok(ui.render(28).every(line => visibleWidth(line) <= 28));
    press("r"); // inherited: no project value to remove
    assert.match(notifications.at(-1) ?? "", /No override/);
    assert.doesNotMatch(draw(), /Remove the override/);
    press("\r", "\x1b[B");
    assert.match(draw(), /enter save/);
    press("\x1b");
    assert.equal(readFileSync(projectFile, "utf8"), original);
    press("\r", "\x1b[B", "\r");
    const edited = JSON.parse(readFileSync(projectFile, "utf8"));
    assert.equal(edited.powerline.preset, "chef");
    assert.equal(typeof edited.powerline.appearance.palette, "string");
    assert.notEqual(edited.powerline.appearance.palette, "hexforge");
    press("r", "\x1b");
    assert.deepEqual(JSON.parse(readFileSync(projectFile, "utf8")), edited);
    press("r", "\r");
    assert.match(draw(), /Color palette.*hexforge/);
    assert.equal(JSON.parse(readFileSync(projectFile, "utf8")).powerline.appearance.palette, undefined);
    assert.equal(JSON.parse(readFileSync(globalFile, "utf8")).powerline.appearance.palette, "hexforge");
  } } };
  await showWishcraftConfig(createRuntimeState({}), ctx as unknown as ExtensionCommandContext);
});
