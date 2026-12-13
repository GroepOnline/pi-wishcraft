import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  BUILD_SHA_ENV,
  readProductIdentity,
} from "../src/product-identity.ts";
import {
  expectedTag,
  sourcesAgree,
  verifyTagEqualsVersion,
} from "../scripts/verify-release-tag.mjs";

const root = path.resolve(import.meta.dirname, "..");
const workflow = readFileSync(path.join(root, ".github/workflows/release.yml"), "utf8");

test("workflow verifies tag equals version and attaches SHA256SUMS without changing npm publish", () => {
  assert.match(workflow, /tags:\s*\n\s+-\s*["']v\*/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /tag:/);
  assert.match(workflow, /verify-release-tag\.mjs --tag/);
  assert.match(workflow, /origin\/main/);
  assert.match(workflow, /npm pack --ignore-scripts/);
  assert.match(workflow, /sha256sum .* > SHA256SUMS/);
  assert.match(workflow, /SHA256SUMS/);
  assert.match(workflow, /gh release upload/);
  assert.match(workflow, /DRAFT=true sh scripts\/github-release\.sh/);
  assert.match(workflow, /verify-release-assets\.mjs/);
  assert.match(workflow, /--draft=false/);
  assert.match(workflow, /PI_WISHCRAFT_BUILD_SHA/);
  assert.match(workflow, /run: sh scripts\/npm-publish\.sh/);
  assert.match(workflow, /id-token: write/);
  const publishStart = workflow.indexOf("name: test + publish");
  const backfillStart = workflow.indexOf("name: Backfill GitHub Release evidence");
  const publishJob = workflow.slice(publishStart, backfillStart);
  const backfillJob = workflow.slice(backfillStart);
  assert.match(publishJob, /run: sh scripts\/npm-publish\.sh/);
  assert.match(publishJob, /inputs\.tag != ''/);
  assert.match(publishJob, /runs-on: ubuntu-latest/);
  assert.doesNotMatch(backfillJob, /npm-publish\.sh|NODE_AUTH_TOKEN|id-token/);
  assert.doesNotMatch(backfillJob, /TAG="\$\{\{ inputs\.tag \}\}"/);
  assert.match(backfillJob, /INPUT_TAG: \$\{\{ inputs\.tag \}\}/);
  assert.match(backfillJob, /runs-on: ubuntu-latest/);
});

test("backfill preserves the verifier from the workflow revision before checking out the historical tag", () => {
  const backfillJob = workflow.slice(workflow.indexOf("name: Backfill GitHub Release evidence"));
  const revisionCheckout = backfillJob.indexOf("path: .workflow-revision");
  const preserve = backfillJob.indexOf('cp .workflow-revision/scripts/verify-release-assets.mjs "$RUNNER_TEMP/verify-release-assets.mjs"');
  const cleanup = backfillJob.indexOf("rm -rf .workflow-revision");
  const tagCheckout = backfillJob.indexOf("ref: ${{ steps.rel.outputs.tag }}");
  const invoke = backfillJob.indexOf('node "$RUNNER_TEMP/verify-release-assets.mjs"');

  assert.ok(revisionCheckout >= 0, "workflow revision must be checked out separately");
  assert.ok(preserve > revisionCheckout, "verifier must be copied after the workflow-revision checkout");
  assert.ok(cleanup > preserve, "temporary workflow-revision checkout must be removed before the tag checkout");
  assert.ok(tagCheckout > cleanup, "historical tag checkout must happen after verifier preservation");
  assert.ok(invoke > tagCheckout, "preserved verifier must run inside the historical tag workspace");
  assert.doesNotMatch(backfillJob, /node scripts\/verify-release-assets\.mjs/);
});

test("package.json version is stable X.Y.Z and maps to vX.Y.Z", () => {
  const version = sourcesAgree();
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(expectedTag(version), `v${version}`);
  assert.deepEqual(verifyTagEqualsVersion(`v${version}`), { tag: `v${version}`, version });
  assert.throws(() => verifyTagEqualsVersion("v0.0.0"), /does not equal version source/);
});

test("product-identity --version reads the manifest and omits an unknown SHA", () => {
  const env = { ...process.env };
  delete env[BUILD_SHA_ENV];
  const result = spawnSync(
    process.execPath,
    ["--experimental-strip-types", "src/product-identity.ts", "--version"],
    { cwd: root, encoding: "utf8", env },
  );
  assert.equal(result.status, 0, result.stderr);
  const identity = JSON.parse(result.stdout);
  assert.equal(identity.version, sourcesAgree());
  assert.equal(identity.source_sha, null);
});

test("product identity accepts a release SHA and rejects an invented default", () => {
  const sha = "0123456789abcdef0123456789abcdef01234567";
  const identity = readProductIdentity({ [BUILD_SHA_ENV]: sha });
  assert.equal(identity.version, sourcesAgree());
  assert.equal(identity.source_sha, sha);
  assert.throws(() => readProductIdentity({ [BUILD_SHA_ENV]: "unknown" }), /40-character/);
});

function sha256Text(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function releaseAssetFixture({ corruptTarballDigest = false } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "pi-wishcraft-release-assets-"));
  copyFileSync(path.join(root, "package.json"), path.join(dir, "package.json"));
  const version = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")).version as string;
  const artifactName = `groeponline-pi-wishcraft-${version}.tgz`;
  writeFileSync(path.join(dir, artifactName), "packed tarball bytes");
  const artifactHash = sha256Text("packed tarball bytes");
  const sums = `${artifactHash}  ./${artifactName}\n`;
  writeFileSync(path.join(dir, "SHA256SUMS"), sums);
  const sumsHash = sha256Text(sums);
  const tarballDigest = corruptTarballDigest
    ? `sha256:${"0".repeat(64)}`
    : `sha256:${artifactHash}`;
  const assets = [
    {
      name: artifactName,
      state: "uploaded",
      digest: tarballDigest,
      size: statSync(path.join(dir, artifactName)).size,
    },
    {
      name: "SHA256SUMS",
      state: "uploaded",
      digest: `sha256:${sumsHash}`,
      size: statSync(path.join(dir, "SHA256SUMS")).size,
    },
  ];
  const assetsJson = path.join(dir, "assets.json");
  writeFileSync(assetsJson, JSON.stringify({ assets }));
  return {
    dir,
    version,
    assetsJson,
    cleanup() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function runReleaseAssetVerification(fixture: ReturnType<typeof releaseAssetFixture>) {
  return spawnSync(
    process.execPath,
    [
      path.join(root, "scripts/verify-release-assets.mjs"),
      "--tag",
      `v${fixture.version}`,
      "--assets-json",
      fixture.assetsJson,
    ],
    { cwd: fixture.dir, encoding: "utf8" },
  );
}

test("verify-release-assets accepts exact uploaded tarball and checksum digests", () => {
  const fixture = releaseAssetFixture();
  try {
    const result = runReleaseAssetVerification(fixture);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /Release asset contract OK/);
  } finally {
    fixture.cleanup();
  }
});

test("verify-release-assets fails before publication on a digest mismatch", () => {
  const fixture = releaseAssetFixture({ corruptTarballDigest: true });
  try {
    const result = runReleaseAssetVerification(fixture);
    assert.notEqual(result.status, 0);
    assert.match(`${result.stdout}${result.stderr}`, /digest mismatch/);
  } finally {
    fixture.cleanup();
  }
});
