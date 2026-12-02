import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  auditCatalog,
  extractStaticCalls,
  extractTernaryCalls,
  placeholders,
} from "../scripts/i18n-scan.mjs";

/**
 * The i18n gate.
 *
 * `tr("key", "English")` carries the English literal at the call site, so the
 * Dutch catalog only needs the keys that differ — and nothing in the type system
 * notices when a key is renamed at the call site (the old entry goes dead and
 * silently stops translating), when a key ships with no Dutch value, or when a
 * translation drops or invents a `{placeholder}`.
 *
 * The scanner is driven against synthetic catalogs here and against the real
 * tree once, so a broken gate cannot pass by accident.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function audit(staticPairs: Array<[string, string]>, catalog: Record<string, string>) {
  const staticKeys = new Map<string, { english: string[]; file: string }>();
  for (const [key, english] of staticPairs) {
    const seen = staticKeys.get(key) ?? { english: [], file: "synthetic" };
    if (!seen.english.includes(english)) seen.english.push(english);
    staticKeys.set(key, seen);
  }
  return auditCatalog({ staticKeys, dynamicKeys: new Set(), catalog });
}

test("placeholders reads `{name}` tokens in source order", () => {
  assert.deepEqual(placeholders("a {one} b {two}"), ["one", "two"]);
  assert.deepEqual(placeholders("no vars"), []);
});

test("extractStaticCalls reads double quotes, single quotes and bare backticks", () => {
  const source = [
    'const a = tr("k.one", "One");',
    "const b = tr(`k.two`, 'Two');",
    'const c = tr("k.three", "Three", { x: 1 });',
    "const d = tr(`k.${dynamic}`, 'skip');",
  ].join("\n");
  assert.deepEqual(
    extractStaticCalls(source).map((call) => call.key),
    ["k.one", "k.two", "k.three"],
  );
});

test("extractTernaryCalls reads a key chosen between two literals", () => {
  const source = 'tr(file.scope === "global" ? "diag.global" : "diag.project", file.scope === "global" ? "global" : "project")';
  assert.deepEqual(extractTernaryCalls(source), [
    { key: "diag.global", english: "global" },
    { key: "diag.project", english: "project" },
  ]);
});

test("a complete catalog is green", () => {
  const report = audit(
    [
      ["a.one", "One"],
      ["a.two", "{count} left"],
    ],
    { "a.one": "Een", "a.two": "{count} over" },
  );
  assert.equal(report.ok, true, JSON.stringify(report));
  assert.equal(report.catalogCount, 2);
});

test("a reachable key with no Dutch value fails", () => {
  const report = audit([["a.one", "One"]], {});
  assert.equal(report.ok, false);
  assert.deepEqual(report.missing, ["a.one"]);
});

test("a catalog key no call site can emit fails", () => {
  const report = audit([["a.one", "One"]], { "a.one": "Een", "a.gone": "Weg" });
  assert.equal(report.ok, false);
  assert.deepEqual(report.dead, ["a.gone"]);
});

test("a dropped placeholder fails", () => {
  const report = audit([["a.count", "{n} items"]], { "a.count": "items" });
  assert.equal(report.ok, false);
  assert.deepEqual(report.placeholderMismatch, [
    { key: "a.count", template: "{n} items", expected: ["n"], actual: [] },
  ]);
});

test("an invented placeholder fails", () => {
  const report = audit([["a.word", "ideas"]], { "a.word": "ideeën {n}" });
  assert.equal(report.ok, false);
  assert.deepEqual(report.placeholderMismatch, [
    { key: "a.word", template: "ideas", expected: [], actual: ["n"] },
  ]);
});

test("one key with two variable shapes fails, one key with two wordings does not", () => {
  const conflicting = audit(
    [
      ["a.num", "{n} left"],
      ["a.num", "none left"],
    ],
    { "a.num": "{n} over" },
  );
  assert.equal(conflicting.ok, false);
  assert.equal(conflicting.multipleTemplates.length, 1);

  const benign = audit(
    [
      ["a.on", "on"],
      ["a.on", "ENABLED"],
    ],
    { "a.on": "aan" },
  );
  assert.equal(benign.ok, true, JSON.stringify(benign));
});

test("an empty translation fails", () => {
  const report = audit([["a.one", "One"]], { "a.one": "  " });
  assert.equal(report.ok, false);
  assert.deepEqual(report.empty, ["a.one"]);
});

test("a tr() template shape the scanner does not know is reported, not ignored", () => {
  const report = auditCatalog({
    staticKeys: new Map(),
    dynamicKeys: new Set(["\u0000unmatched:weird."]),
    catalog: {},
  });
  assert.equal(report.ok, false);
  assert.deepEqual(report.unmatchedShapes, ["weird."]);
});

test("the shipped catalog matches this tree", () => {
  // The gate that matters: a ratchet whose baseline is already wrong teaches
  // everyone to ignore it.
  const output = execFileSync(process.execPath, ["scripts/i18n-scan.mjs"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.match(output, /i18n catalog OK: \d+ Dutch message/);
});

test("dynamic shapes expand only over the ids that can emit them", async () => {
  const { DYNAMIC_KEY_SOURCES } = await import("../scripts/i18n-scan.mjs");
  const shapeOf = (prefix: string, suffix: string) =>
    DYNAMIC_KEY_SOURCES.find((entry) => entry.prefix === prefix && entry.suffix === suffix);
  // A group id is not a setting id: expanding `setting.${id}.label` over the
  // group list invents keys no call site can emit (and 260 phantom misses).
  assert.equal(shapeOf("setting.", ".label")?.ids, "settings");
  assert.equal(shapeOf("setting.", ".hint")?.ids, "settingsWithHint");
  assert.equal(shapeOf("group.", "")?.ids, "groups");
  assert.equal(shapeOf("deck.", ".desc")?.ids, "deck");
});
