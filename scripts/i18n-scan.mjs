#!/usr/bin/env node
// i18n coverage scanner.
//
// `tr("key", "English")` carries the English literal at the call site, so the
// Dutch catalog only needs the keys that differ — and nothing in the type system
// notices when a key is renamed at the call site (the old catalog entry becomes
// dead and silently stops translating), or when a new key ships without a Dutch
// value, or when a translation drops a `{placeholder}` and the interpolated text
// prints a hole.
//
// This scanner answers all three from the source:
//
//   1. COVERAGE   every key the code can emit must exist in the catalog;
//   2. DEAD KEYS  every catalog key must be reachable from a call site;
//   3. PLACEHOLDERS  a catalog value must carry exactly the `{vars}` its English
//                     literal carries (a dropped var prints `{count}` lost or
//                     nothing at all).
//
// Keys reach the catalog two ways: statically, and through a template literal
// that interpolates an id from a registry (`setting.${id}.label`,
// `deck.${id}.label`). Rewriting those call sites to be static would be worse
// code, so the scanner expands them from the registries themselves — the same
// objects the runtime uses, imported here rather than pattern-matched out of the
// source text.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Directories under which `tr()` call sites are collected. */
export const SCAN_DIRS = ["src"];
const I18N_DIR = path.join("src", "i18n");

/**
 * Template-literal call sites whose id comes from a registry.
 *
 * Each entry names the id list and the key shape it feeds. Adding a dynamic key
 * site means adding a row here — deliberate: a scanner that guessed would either
 * miss a dead key or invent one.
 */
export const DYNAMIC_KEY_SOURCES = [
  // Each shape names the id set it interpolates. Expanding every shape over
  // every id would invent keys that no call site can emit (a group id is not a
  // setting id), and the gate would report 260 phantom misses.
  { prefix: "setting.", suffix: ".label", ids: "settings" },
  // Only settings that declare a hint can emit one (`settingHint` returns
  // undefined otherwise), so expanding every id here would invent 14 misses.
  { prefix: "setting.", suffix: ".hint", ids: "settingsWithHint" },
  { prefix: "group.", suffix: "", ids: "groups" },
  { prefix: "deck.", suffix: ".label", ids: "deck" },
  { prefix: "deck.", suffix: ".desc", ids: "deck" },
];

/** `{name}` tokens in a template, in source order. */
export function placeholders(template) {
  return [...template.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      walk(full, out);
    } else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Static `tr(key, english)` pairs in one file.
 *
 * The codebase writes the key as a double-quoted string (`tr("a", "A")`), as a
 * backtick literal with no interpolation (`tr(\`validation.number\`, '…')`), and
 * the English literal in either quote style. All of those are read here: a
 * scanner that only knows one shape reports every other call site's key as dead,
 * which is worse than not scanning at all.
 */
export function extractStaticCalls(source) {
  const literal = String.raw`(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|\x60([^\x60$]*)\x60)`;
  const pattern = new RegExp(
    String.raw`\btr\(\s*` + literal + String.raw`\s*,\s*` + literal,
    "g",
  );
  const calls = [];
  for (const match of source.matchAll(pattern)) {
    const key = match[1] ?? match[2] ?? match[3];
    const english = match[4] ?? match[5] ?? match[6];
    if (key === undefined || english === undefined) continue;
    calls.push({ key, english });
  }
  return calls;
}

/**
 * `tr(cond ? "a" : "b", english)` — a key chosen between two literals.
 *
 * The scanner reads it as two static keys sharing one English template. Without
 * this the keys look dead and the gate would be satisfied by deleting live
 * translations (config diagnostics picks its key this way).
 */
export function extractTernaryCalls(source) {
  const literal = String.raw`"((?:[^"\\]|\\.)*)"`;
  const pattern = new RegExp(
    String.raw`\btr\(\s*[^,?;()]*\?\s*` + literal + String.raw`\s*:\s*` + literal +
      String.raw`\s*,\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|[^,?;]*\?\s*"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)")`,
    "g",
  );
  const calls = [];
  for (const match of source.matchAll(pattern)) {
    // Both sides of the key ternary are real keys; the English may itself be a
    // ternary (`global`/`project`), in which case each key pairs with its own.
    const englishPlain = match[3] ?? match[4];
    const englishA = match[5];
    const englishB = match[6];
    if (englishA !== undefined && englishB !== undefined) {
      calls.push({ key: match[1], english: englishA });
      calls.push({ key: match[2], english: englishB });
      continue;
    }
    if (englishPlain === undefined) continue;
    calls.push({ key: match[1], english: englishPlain });
    calls.push({ key: match[2], english: englishPlain });
  }
  return calls;
}

/** `tr(\`prefix.${x}.suffix\`)` call sites, as prefix/suffix pairs. */
export function extractDynamicCalls(source) {
  const calls = [];
  const pattern = /\btr\(\s*`([^`$]*)\$\{[^}]*\}([^`$]*)`/g;
  for (const match of source.matchAll(pattern)) {
    calls.push({ prefix: match[1], suffix: match[2] });
  }
  return calls;
}

/** Every reachable key: static calls plus the dynamic shapes' expansions. */
export function collectReachableKeys({ files, ids }) {
  const staticKeys = new Map();
  const dynamic = new Set();
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const call of [...extractStaticCalls(source), ...extractTernaryCalls(source)]) {
      const seen = staticKeys.get(call.key) ?? { english: [], file };
      if (!seen.english.includes(call.english)) seen.english.push(call.english);
      staticKeys.set(call.key, seen);
    }
    for (const call of extractDynamicCalls(source)) {
      dynamic.add(`${call.prefix}\u0000${call.suffix}`);
    }
  }

  const dynamicKeys = new Set();
  for (const shape of dynamic) {
    const [prefix, suffix] = shape.split("\u0000");
    const source = DYNAMIC_KEY_SOURCES.find(
      (known) => known.prefix === prefix && known.suffix === suffix,
    );
    if (!source) {
      // An unknown shape would make every key it can emit invisible.
      dynamicKeys.add(`\u0000unmatched:${prefix}${suffix}`);
      continue;
    }
    for (const id of ids[source.ids] ?? []) dynamicKeys.add(`${prefix}${id}${suffix}`);
  }
  return { staticKeys, dynamicKeys };
}

/**
 * Compare the catalog with the reachable keys.
 *
 * `NL` is passed in rather than imported, so the scanner is testable against a
 * synthetic catalog and the real run stays a one-liner.
 */
export function auditCatalog({ staticKeys, dynamicKeys, catalog }) {
  const reachable = new Set([...staticKeys.keys(), ...[...dynamicKeys].filter((k) => !k.startsWith("\u0000"))]);
  const missing = [...reachable].filter((key) => !(key in catalog));
  const dead = Object.keys(catalog).filter((key) => !reachable.has(key));

  // A key may carry several English templates only while they all interpolate
  // the same variables: then one translation is valid for each. Differing
  // variable sets mean the catalog value is right for at most one template and
  // the others print raw `{braces}` — which is how `validation.number` shipped
  // with `{bounds}` for the bounds-less call site.
  const multipleTemplates = [];
  const placeholderMismatch = [];
  for (const [key, { english }] of staticKeys) {
    const shapes = new Set(english.map((template) => placeholders(template).sort().join(",")));
    if (english.length > 1 && shapes.size > 1) multipleTemplates.push({ key, templates: english });
    const translated = catalog[key];
    if (translated === undefined) continue;
    const actual = placeholders(translated).sort();
    for (const template of english) {
      const expected = placeholders(template).sort();
      if (expected.join(",") !== actual.join(",")) {
        placeholderMismatch.push({ key, template, expected, actual });
      }
    }
  }

  const empty = Object.entries(catalog)
    .filter(([, value]) => typeof value !== "string" || value.trim() === "")
    .map(([key]) => key);

  const unmatchedShapes = [...dynamicKeys]
    .filter((key) => key.startsWith("\u0000unmatched:"))
    .map((key) => key.slice("\u0000unmatched:".length));

  return {
    missing,
    dead,
    multipleTemplates,
    placeholderMismatch,
    empty,
    unmatchedShapes,
    ok:
      missing.length === 0 &&
      dead.length === 0 &&
      multipleTemplates.length === 0 &&
      placeholderMismatch.length === 0 &&
      empty.length === 0 &&
      unmatchedShapes.length === 0,
    reachableCount: reachable.size,
    catalogCount: Object.keys(catalog).length,
  };
}

/** Ids the dynamic key shapes interpolate, taken from the live registries. */
export async function loadDynamicIds(rootDir = root) {
  const { SETTINGS_REGISTRY, SETTING_GROUPS } = await import(
    path.join(rootDir, "src", "config", "settings-registry.ts")
  );
  const { getAllDeckRouteDefs } = await import(
    path.join(rootDir, "src", "extension", "ui", "deck", "routes.ts")
  );
  return {
    settings: SETTINGS_REGISTRY.map((entry) => entry.id),
    settingsWithHint: SETTINGS_REGISTRY.filter((entry) => entry.hint !== undefined).map(
      (entry) => entry.id,
    ),
    groups: SETTING_GROUPS.map((group) => group.id),
    deck: getAllDeckRouteDefs().map((def) => def.id),
  };
}

export function scanFiles(rootDir = root) {
  return SCAN_DIRS.flatMap((dir) => walk(path.join(rootDir, dir))).filter(
    (file) => !file.includes(`${path.sep}${I18N_DIR}${path.sep}`),
  );
}

export async function runScan(rootDir = root) {
  const files = scanFiles(rootDir);
  const ids = await loadDynamicIds(rootDir);
  const { staticKeys, dynamicKeys } = collectReachableKeys({ files, ids });
  const { NL } = await import(path.join(rootDir, "src", "i18n", "nl.ts"));
  return { report: auditCatalog({ staticKeys, dynamicKeys, catalog: NL }), staticKeys, dynamicKeys };
}

function isDirectEntrypoint() {
  if (!process.argv[1]) return false;
  return fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
}

if (isDirectEntrypoint()) {
  const { report } = await runScan();
  if (report.ok) {
    console.log(
      `i18n catalog OK: ${report.catalogCount} Dutch message(s), all reachable from ${report.reachableCount} call-site key(s).`,
    );
  } else {
    console.error("i18n catalog FAILED");
    const section = (label, list) => {
      if (list.length === 0) return;
      console.error(`${label} (${list.length}):`);
      for (const item of list) console.error(`  ${typeof item === "string" ? item : JSON.stringify(item)}`);
    };
    section("missing Dutch message for a reachable key", report.missing);
    section("dead catalog key (no call site can emit it)", report.dead);
    section("one key carries several English templates", report.multipleTemplates);
    section("placeholder set differs from the English literal", report.placeholderMismatch);
    section("empty translation", report.empty);
    section("tr() template shape the scanner does not know", report.unmatchedShapes);
    process.exitCode = 1;
  }
}
