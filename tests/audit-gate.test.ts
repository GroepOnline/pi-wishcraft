import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * The dependency audit gate.
 *
 * `npm audit --audit-level=high` used to sit in CI behind
 * `continue-on-error: true`, labelled "informational". It exits 1 today (the
 * peer-shrinkwrapped `brace-expansion`), so it could never be made blocking
 * without also failing every release forever. Being permanently ignorable, it
 * ignored new findings too — the same failure shape as the coverage gate that
 * printed thresholds while collecting no coverage.
 *
 * `scripts/audit-gate.mjs` replaces it: new high/critical advisories fail, the
 * one justified inherited advisory is tolerated, and a baseline entry that
 * stops reporting fails so it cannot become a permanent blanket exemption.
 *
 * These tests drive the script against synthetic baselines rather than against
 * the live registry, so they assert the decision logic offline. The one test
 * that shells out to `npm audit` is the live end-to-end check.
 */

const root = join(import.meta.dirname, "..");
const script = join(root, "scripts", "audit-gate.mjs");

/**
 * Run the gate. With `auditJson` given, a stubbed `bun` on PATH answers
 * `bun audit --json` (and `bun pm ls --all`) with it instead of the live
 * registry, so the decision logic is testable offline.
 */
function runGate(
  baseline: unknown,
  auditJson?: unknown,
  installedListing: string = "",
) {
  const dir = mkdtempSync(join(tmpdir(), "audit-gate-"));
  try {
    const file = join(dir, "baseline.json");
    writeFileSync(file, JSON.stringify(baseline, null, 2));
    const env = { ...process.env };
    if (auditJson) {
      const audit = join(dir, "audit.json");
      const listing = join(dir, "listing.txt");
      writeFileSync(audit, JSON.stringify(auditJson));
      writeFileSync(listing, installedListing);
      const stub = join(dir, "bun");
      writeFileSync(
        stub,
        `#!/bin/sh\ncase "$1" in\n  audit) cat '${audit}' ;;\n  pm) cat '${listing}' ;;\n  *) exit 9 ;;\nesac\n`,
      );
      chmodSync(stub, 0o755);
      env.PATH = `${dir}:${process.env.PATH}`;
    }
    const result = spawnSync(process.execPath, [script, file], {
      cwd: root,
      encoding: "utf8",
      env,
    });
    return {
      status: result.status,
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The real baseline, so the synthetic cases stay anchored to reality. */
function realBaseline() {
  return JSON.parse(readFileSync(join(root, "audit-baseline.json"), "utf8"));
}

/**
 * A baseline shaped like the one the inherited advisories lived under before
 * pi-coding-agent 1.5.0 dropped its npm-shrinkwrap.json and cleared them. The
 * synthetic cases below exercise exemption logic, so they need entries to
 * exempt against -- the committed baseline is legitimately empty now.
 */
function baselineWithAccepted() {
  return {
    accepted: [
      {
        name: "brace-expansion",
        id: "GHSA-qhr7-859c-m2p7",
        range: ">=4.0.0 <5.0.11",
        versions: ["5.0.9"],
        reason:
          "synthetic fixture: inherited pin via the peer's npm-shrinkwrap.json",
      },
      {
        name: "brace-expansion",
        id: "GHSA-6j4f-fj2g-mc7p",
        range: ">=4.0.0 <5.0.10",
        versions: ["5.0.9"],
        reason: "synthetic fixture: same inherited shrinkwrap pin",
      },
      {
        name: "undici",
        id: "GHSA-xjj6-f33q-929c",
        range: ">=8.0.0 <8.12.2",
        versions: ["8.12.1"],
        reason:
          "synthetic fixture: shrinkwrap-pinned undici serving as fetch dispatcher",
      },
    ],
  };
}

test("the committed baseline is valid and every entry is justified", () => {
  const baseline = realBaseline();
  assert.ok(Array.isArray(baseline.accepted), "baseline.accepted must be an array");
  for (const entry of baseline.accepted) {
    assert.ok(entry.name, "every accepted advisory needs a name");
    assert.match(
      entry.id,
      /^GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}$/i,
      `${entry.name}: every accepted entry needs its advisory id, so a new advisory on the same package cannot ride in under the old entry`,
    );
    assert.ok(
      typeof entry.range === "string" && entry.range.length > 0,
      `${entry.name}: every accepted entry needs the vulnerable range it was accepted for, so a moved range cannot inherit the exemption`,
    );
    assert.ok(
      Array.isArray(entry.versions) && entry.versions.length > 0,
      `${entry.name}: every accepted entry needs the installed version(s) it covers, so a second vulnerable copy of the same package cannot inherit the exemption`,
    );
    for (const version of entry.versions) {
      assert.match(
        version,
        /^\d+\.\d+\.\d+/,
        `${entry.name}: an approved version must be a version, got ${version}`,
      );
    }
    assert.ok(
      typeof entry.reason === "string" && entry.reason.trim().length > 40,
      `${entry.name} needs a real justification; "inherited" on its own is what this baseline exists to prevent`,
    );
    // A reason has to say *why* it is unreachable, or it is just an assertion.
    assert.match(
      entry.reason,
      /shrinkwrap|overrides|not reachable|upstream/i,
      `${entry.name}: the reason should state the mechanism that makes it unreachable`,
    );
  }
});

/** A report the way `bun audit --json` reports it: package name -> advisories. */
function auditWith(
  advisories: Array<Record<string, unknown>>,
  packageName = "brace-expansion",
) {
  return { [packageName]: advisories };
}

function advisory(id: string, severity = "high", range = ">=4.0.0 <5.0.11") {
  return {
    id: 1,
    title: `synthetic advisory ${id}`,
    url: `https://github.com/advisories/${id}`,
    severity,
    vulnerable_versions: range,
    cwe: [],
    cvss: { score: 0, vectorString: null },
  };
}

/** `bun pm ls --all` output for one installed version of a package. */
function listing(packageName: string, versions: string[]) {
  return versions
    .map((version) => `\u2514\u2500\u2500 ${packageName}@${version}`)
    .join("\n");
}

test("the gate exits 2 when the baseline is missing", () => {
  const result = spawnSync(process.execPath, [script, join(root, "no-such-baseline.json")], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /baseline not found/);
});

test("the gate exits 2 when the baseline is unparseable", () => {
  const dir = mkdtempSync(join(tmpdir(), "audit-gate-"));
  try {
    const file = join(dir, "baseline.json");
    writeFileSync(file, "{ not json");
    const result = spawnSync(process.execPath, [script, file], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /cannot parse/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the gate fails a baseline entry with no written reason", () => {
  const baseline = realBaseline();
  baseline.accepted = [{ name: "brace-expansion", reason: "" }];
  const result = runGate(baseline);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /needs a written reason/);
});

test("the gate fails when a baselined advisory no longer reports", () => {
  // A stale entry is a permanent blanket exemption, so it must be removed.
  const baseline = realBaseline();
  baseline.accepted.push({
    name: "definitely-not-installed-xyz",
    id: "GHSA-0000-0000-0000",
    range: ">=1.0.0 <1.0.1",
    versions: ["1.0.0"],
    reason: "left over from an older tree",
  });
  const result = runGate(baseline);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no longer reports/);
});

test("the gate exits 2 when bun audit fails to produce a report", () => {
  // An audit that failed to run (registry down, config error) must never be
  // read as "zero findings": with a trimmed baseline that would be a green
  // gate over an audit that never executed.
  const dir = mkdtempSync(join(tmpdir(), "audit-gate-"));
  try {
    const file = join(dir, "baseline.json");
    writeFileSync(file, JSON.stringify(realBaseline(), null, 2));
    const stub = join(dir, "bun");
    writeFileSync(
      stub,
      `#!/bin/sh\necho "error: registry unreachable" >&2\nexit 2\n`,
    );
    chmodSync(stub, 0o755);
    const result = spawnSync(process.execPath, [script, file], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /bun audit failed to run/);
    assert.match(result.stderr, /registry unreachable/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a new high advisory on an already-accepted package fails the gate", () => {
  // The baseline tolerates two specific advisories by id. A third one for the
  // same package must be named as new, not swallowed by the package match.
  const result = runGate(
    baselineWithAccepted(),
    auditWith([
      advisory("GHSA-qhr7-859c-m2p7", "high", ">=4.0.0 <5.0.11"),
      advisory("GHSA-6j4f-fj2g-mc7p", "high", ">=4.0.0 <5.0.10"),
      advisory("GHSA-zzzz-zzzz-zzzz", "high", ">=5.0.0 <5.0.99"),
    ]),
  );
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.match(result.stderr, /new high advisory/);
  assert.match(result.stderr, /GHSA-zzzz-zzzz-zzzz/);
});

test("a second vulnerable copy of an accepted package fails the gate", () => {
  // bun reports advisories per package name, so the exemption is bound to the
  // version(s) the baseline names. Our own extra copy (5.0.12) is a different
  // installed version, and that must fail the gate.
  const result = runGate(
    baselineWithAccepted(),
    auditWith([
      advisory("GHSA-qhr7-859c-m2p7", "high", ">=4.0.0 <5.0.11"),
      advisory("GHSA-6j4f-fj2g-mc7p", "high", ">=4.0.0 <5.0.10"),
    ]),
    listing("brace-expansion", ["5.0.9", "5.0.12"]),
  );
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.match(result.stderr, /unapproved version/);
  assert.match(result.stderr, /5\.0\.12/);
});

test("a moved vulnerable range on an accepted advisory fails the gate", () => {
  // Same advisory id, wider range: the recorded exemption no longer describes
  // what is installed, so a human has to re-check it.
  const result = runGate(
    baselineWithAccepted(),
    auditWith([
      advisory("GHSA-qhr7-859c-m2p7", "high", ">=4.0.0 <5.0.99"),
      advisory("GHSA-6j4f-fj2g-mc7p", "high", ">=4.0.0 <5.0.10"),
    ]),
    listing("brace-expansion", ["5.0.9"]),
  );
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.match(result.stderr, /now reports range/);
});

test("an accepted advisory that stops being high/critical is reported as stale", () => {
  // Severity downgrades are silent: the advisory keeps reporting, so a
  // reported-ids check would keep the exemption alive. Only blocking
  // advisories count, so the entry has to come off the baseline.
  const result = runGate(
    baselineWithAccepted(),
    auditWith([
      advisory("GHSA-qhr7-859c-m2p7", "moderate", ">=4.0.0 <5.0.11"),
      advisory("GHSA-6j4f-fj2g-mc7p", "high", ">=4.0.0 <5.0.10"),
    ]),
  );
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.match(
    result.stderr,
    /GHSA-qhr7-859c-m2p7 \(brace-expansion\) no longer reports as high\/critical/,
  );
});

test("the accepted advisories pass by id even when the package is rejected by name", () => {
  // Sanity for the matching direction: exactly the baselined ids, nothing
  // else, is a clean pass through the advisory-level path.
  const baseline = baselineWithAccepted();
  baseline.accepted = baseline.accepted.filter(
    (e: { name: string }) => e.name === "brace-expansion",
  );
  const result = runGate(
    baseline,
    auditWith([
      advisory("GHSA-qhr7-859c-m2p7", "high", ">=4.0.0 <5.0.11"),
      advisory("GHSA-6j4f-fj2g-mc7p", "high", ">=4.0.0 <5.0.10"),
    ]),
    listing("brace-expansion", ["5.0.9"]),
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /audit gate OK/);
});

test("a moderate advisory inside a blocking aggregate is not itself blocking", () => {
  // The pre-1.5.0 live tree was exactly this shape: two highs plus
  // GHSA-q2hr-2g5m-vwhr (moderate, fixed at 5.0.12) riding inside the
  // aggregate, and the shrinkwrap-pinned undici beside them. The gate blocks
  // on high/critical advisories only.
  const audit = auditWith([
    advisory("GHSA-qhr7-859c-m2p7", "high", ">=4.0.0 <5.0.11"),
    advisory("GHSA-6j4f-fj2g-mc7p", "high", ">=4.0.0 <5.0.10"),
    advisory("GHSA-q2hr-2g5m-vwhr", "moderate", ">=4.0.0 <5.0.12"),
  ]) as Record<string, unknown[]>;
  audit.undici = [advisory("GHSA-xjj6-f33q-929c", "high", ">=8.0.0 <8.12.2")];
  const result = runGate(
    baselineWithAccepted(),
    audit,
    [listing("brace-expansion", ["5.0.9"]), listing("undici", ["8.12.1"])].join("\n"),
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test("the live gate passes against the real tree", () => {
  // End-to-end: the only blocking finding is the baselined inherited one.
  const result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /audit gate OK/);
});

test("CI runs the audit gate instead of ignoring the audit", () => {
  const workflow = readFileSync(join(root, ".github/workflows/test.yml"), "utf8");

  // Find the audit step itself rather than grepping the whole file, so a
  // `continue-on-error` on some *other* step cannot be mistaken for this one.
  const lines = workflow.split("\n");
  const stepStart = lines.findIndex((l) => /^\s*-\s*name:.*audit/i.test(l));
  assert.notEqual(stepStart, -1, "test.yml must have an audit step");

  const nextStep = lines.findIndex(
    (l, i) => i > stepStart && /^\s*-\s*(name|uses|run):/.test(l),
  );
  const step = lines.slice(stepStart, nextStep === -1 ? undefined : nextStep).join("\n");

  assert.match(
    step,
    /run:\s*bun run audit/,
    "the audit step must invoke the gate, not a raw audit command",
  );
  // The exact shape that made this gate decorative: an audit that can never
  // fail the run also cannot fail on anything new.
  assert.doesNotMatch(
    step,
    /continue-on-error:\s*true/,
    "the audit step is marked continue-on-error, so a new advisory would pass CI",
  );
});

test("package.json exposes the audit script", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.equal(pkg.scripts.audit, "bun scripts/audit-gate.mjs");
  assert.equal(pkg.packageManager, "bun@1.4.2", "bun is the pinned package manager");
});

test("the baseline is a repo-only artifact and stays out of the tarball", () => {
  // `files` contains a `*.json` glob, so adding a root-level JSON file silently
  // ships it. The reason strings describe our dependency posture, which is not
  // something every consumer should receive -- and a stale copy in a published
  // tarball is a second source of truth nobody updates.
  assert.ok(existsSync(join(root, "audit-baseline.json")), "baseline must exist");

  const coverageDir = mkdtempSync(join(tmpdir(), "npm-pack-coverage-"));
  let result;
  try {
    result = spawnSync("npm", ["pack", "--dry-run", "--ignore-scripts", "--json"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NODE_V8_COVERAGE: coverageDir },
    });
  } finally {
    rmSync(coverageDir, { recursive: true, force: true });
  }
  assert.equal(result.status, 0, result.stderr);
  const packedOutput = JSON.parse(result.stdout) as
    | Array<{ files: Array<{ path: string }> }>
    | Record<string, { files: Array<{ path: string }> }>;
  const packed = Array.isArray(packedOutput)
    ? packedOutput[0]
    : Object.values(packedOutput)[0];
  assert.ok(packed, "npm pack --json returned no package entry");
  const leaked = packed.files
    .map((f) => f.path)
    .filter((p) => p === "audit-baseline.json" || p.endsWith("/audit-baseline.json"));
  assert.deepEqual(
    leaked,
    [],
    "audit-baseline.json must not be published -- exclude it in package.json files[]",
  );
});