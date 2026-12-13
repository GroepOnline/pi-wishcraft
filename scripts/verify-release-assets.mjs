#!/usr/bin/env node
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";

function parseArgs(argv) {
  const args = {
    sums: "SHA256SUMS",
    assetsJson: undefined,
    tag: undefined,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--sums") args.sums = argv[++index];
    else if (arg === "--assets-json") args.assetsJson = argv[++index];
    else if (arg === "--tag") args.tag = argv[++index];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!args.sums || !args.assetsJson) {
    throw new Error("Usage: node scripts/verify-release-assets.mjs --assets-json <file> [--sums SHA256SUMS] [--tag vX.Y.Z]");
  }
  return args;
}

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function parseSums(path) {
  const lines = readFileSync(path, "utf8")
    .split("\n")
    .map((line) => line.trimEnd())
    .filter(Boolean);
  assert.equal(lines.length, 1, `${path} must contain exactly one tarball checksum`);
  const match = lines[0].match(/^([a-f0-9]{64})\s+\.\/(.+)$/);
  assert.ok(match, `${path} must use the sha256sum './artifact' form`);
  return { hash: match[1], file: match[2] };
}

function readAssets(path) {
  const parsed = JSON.parse(readFileSync(path, "utf8"));
  const assets = Array.isArray(parsed) ? parsed : parsed.assets;
  assert.ok(Array.isArray(assets), `${path} does not contain a release assets array`);
  return assets;
}

function verify() {
  const args = parseArgs(process.argv.slice(2));
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const artifact = parseSums(args.sums);
  const expectedName = `${pkg.name.replace(/^@/, "").replaceAll("/", "-")}-${pkg.version}.tgz`;
  assert.equal(artifact.file, expectedName, `SHA256SUMS names ${artifact.file}, expected ${expectedName}`);
  if (args.tag) {
    assert.match(args.tag, /^v\d+\.\d+\.\d+$/, `--tag must be vX.Y.Z, got ${args.tag}`);
    assert.equal(args.tag.slice(1), pkg.version, `${args.tag} does not match package.json ${pkg.version}`);
  }

  const localTarballHash = sha256File(artifact.file);
  assert.equal(localTarballHash, artifact.hash, `${artifact.file} does not match ${args.sums}`);
  const expected = new Map([
    [artifact.file, { digest: `sha256:${artifact.hash}`, size: statSync(artifact.file).size }],
    ["SHA256SUMS", { digest: `sha256:${sha256File(args.sums)}`, size: statSync(args.sums).size }],
  ]);

  const assets = readAssets(args.assetsJson);
  assert.deepEqual(
    assets.map((asset) => asset.name).sort(),
    [...expected.keys()].sort(),
    "the uploaded release assets must be exactly the tarball and SHA256SUMS",
  );
  for (const asset of assets) {
    const want = expected.get(asset.name);
    assert.equal(asset.state, "uploaded", `${asset.name} is not fully uploaded`);
    assert.equal(asset.digest, want.digest, `${asset.name} digest mismatch`);
    assert.equal(asset.size, want.size, `${asset.name} size mismatch`);
  }
  console.log(`Release asset contract OK: ${artifact.file} ${artifact.hash}`);
}

try {
  verify();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
