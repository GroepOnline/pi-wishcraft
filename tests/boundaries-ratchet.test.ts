import test from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import {
  auditBoundaries,
  buildBaseline,
  compareToBaseline,
  edgeKey,
} from "../scripts/check-boundaries.mjs";

/**
 * The boundary ratchet.
 *
 * `bun run boundaries` used to print the violation classes and exit 0: the
 * inventory was useful, but nothing stopped a new leaf-to-leaf import from
 * landing. Gating on the absolute count would fail today, so the gate compares
 * against `scripts/boundaries-baseline.json` — a new edge fails, and so does an
 * edge the tree no longer has (a stale baseline silently stops describing
 * reality, which is how the same edge comes back unnoticed).
 *
 * These tests drive the comparison against synthetic corpora, so the decision
 * logic is asserted without depending on today's tree.
 */

function corpus(files: Record<string, string>): Map<string, string> {
  return new Map(Object.entries(files));
}

test("a leaf importing a sibling leaf is a violation; importing the hub is not", () => {
  const classes = auditBoundaries(
    corpus({
      "src/extension/queue/a.ts": 'import { b } from "../skills/b.ts";\n',
      "src/extension/queue/c.ts": 'import { hub } from "../core/hub.ts";\n',
    }),
  );
  const leafToLeaf = classes.get("leaf-to-leaf") ?? [];
  assert.equal(leafToLeaf.length, 1);
  assert.equal(leafToLeaf[0]?.importer, "src/extension/queue/a.ts");
  assert.equal(leafToLeaf[0]?.target, "src/extension/skills/b.ts");
});

test("baseline keys ignore line numbers so moving code does not churn the file", () => {
  const before = auditBoundaries(
    corpus({ "src/extension/queue/a.ts": 'import { b } from "../skills/b.ts";\n' }),
  );
  const after = auditBoundaries(
    corpus({
      "src/extension/queue/a.ts":
        'import { other } from "../history/other.ts";\n\n\nimport { b } from "../skills/b.ts";\n',
    }),
  );
  const key = "src/extension/queue/a.ts -> src/extension/skills/b.ts";
  assert.ok((before.get("leaf-to-leaf") ?? []).map(edgeKey).includes(key));
  assert.ok((after.get("leaf-to-leaf") ?? []).map(edgeKey).includes(key));
});

test("a matching baseline is green", () => {
  const classes = auditBoundaries(
    corpus({ "src/extension/queue/a.ts": 'import { b } from "../skills/b.ts";\n' }),
  );
  const drift = compareToBaseline(classes, buildBaseline(classes));
  assert.equal(drift.ok, true);
  assert.deepEqual(drift.added, []);
  assert.deepEqual(drift.removed, []);
});

test("a new edge fails the gate", () => {
  const baseline = buildBaseline(
    auditBoundaries(corpus({ "src/extension/queue/a.ts": 'import { b } from "../skills/b.ts";\n' })),
  );
  const classes = auditBoundaries(
    corpus({
      "src/extension/queue/a.ts":
        'import { b } from "../skills/b.ts";\nimport { c } from "../ui/c.ts";\n',
    }),
  );
  const drift = compareToBaseline(classes, baseline);
  assert.equal(drift.ok, false);
  assert.deepEqual(drift.added, [
    { classId: "leaf-to-leaf", key: "src/extension/queue/a.ts -> src/extension/ui/c.ts" },
  ]);
  assert.deepEqual(drift.removed, []);
});

test("a paid-down edge fails the gate until the baseline is lowered", () => {
  const baseline = buildBaseline(
    auditBoundaries(
      corpus({
        "src/extension/queue/a.ts":
          'import { b } from "../skills/b.ts";\nimport { c } from "../ui/c.ts";\n',
      }),
    ),
  );
  const classes = auditBoundaries(
    corpus({ "src/extension/queue/a.ts": 'import { b } from "../skills/b.ts";\n' }),
  );
  const drift = compareToBaseline(classes, baseline);
  assert.equal(drift.ok, false);
  assert.deepEqual(drift.added, []);
  assert.deepEqual(drift.removed, [
    { classId: "leaf-to-leaf", key: "src/extension/queue/a.ts -> src/extension/ui/c.ts" },
  ]);
});

test("a class that reached zero must clear its baseline entry", () => {
  const baseline = buildBaseline(
    auditBoundaries(
      corpus({ "queue/store.ts": 'import { paths } from "../src/paths/agent-dirs.ts";\n' }),
    ),
  );
  assert.equal(baseline.classes["standalone-to-src"].length, 1);

  const classes = auditBoundaries(
    corpus({ "queue/store.ts": 'import { join } from "node:path";\n' }),
  );
  const drift = compareToBaseline(classes, baseline);
  assert.equal(drift.ok, false);
  assert.deepEqual(drift.removed, [
    { classId: "standalone-to-src", key: "queue/store.ts -> src/paths/agent-dirs.ts" },
  ]);
});

test("the shipped baseline matches this tree", () => {
  // A ratchet whose baseline is already wrong teaches everyone to run --update.
  const root = fileURLToPath(new URL("..", import.meta.url));
  const output = execFileSync(process.execPath, ["scripts/check-boundaries.mjs"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.match(output, /Boundary ratchet OK: \d+ tolerated edge\(s\)/);
});
