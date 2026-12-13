import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  bump,
  chooseBump,
  existingTagAction,
  extractChangelogNotes,
  extractUnreleasedNotes,
  parseLatestVersionTag,
  parseReleaseCandidateBranch,
  resolveReleaseVersion,
  rewriteUnreleasedHeading,
  shouldSkipRelease,
  validateReleaseCandidateMetadata,
} from "../scripts/release.mjs";

const root = join(import.meta.dirname, "..");
const pkgVersion = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
).version as string;

// A stub `npm` that never touches the network. Behavior is driven by env
// vars so a single stub script works for every scenario below:
//   STUB_NPM_VIEW_EXIT    - exit code for `npm view` (0 = "already published")
//   STUB_NPM_PUBLISH_EXIT - exit code for `npm publish`
//   STUB_NPM_PUBLISH_MARKER - file path touched when `npm publish` runs
const STUB_NPM = `#!/bin/sh
case "$1" in
  view)
    if [ "\${STUB_NPM_VIEW_EXIT:-0}" -eq 0 ]; then
      echo "1.2.3"
      exit 0
    fi
    if [ "\${STUB_NPM_VIEW_KIND:-404}" = "404" ]; then
      echo "npm error code E404" >&2
      echo "npm error 404 Not Found - GET https://registry.npmjs.org/missing" >&2
      exit 1
    fi
    echo "npm error code E500" >&2
    echo "network timeout" >&2
    exit 1
    ;;
  publish)
    if [ -n "\${STUB_NPM_PUBLISH_MARKER:-}" ]; then
      : > "$STUB_NPM_PUBLISH_MARKER"
    fi
    if [ -n "\${STUB_NPM_PUBLISH_ERR:-}" ]; then
      printf '%s\n' "$STUB_NPM_PUBLISH_ERR" >&2
    fi
    exit "\${STUB_NPM_PUBLISH_EXIT:-0}"
    ;;
  whoami)
    exit 1
    ;;
  dist-tag)
    exit 1
    ;;
  *)
    exit 1
    ;;
esac
`;

function withStubNpmProject(pkgVersion: string) {
  const projectDir = mkdtempSync(join(tmpdir(), "pi-wishcraft-npm-publish-"));
  const binDir = mkdtempSync(join(tmpdir(), "pi-wishcraft-npm-publish-bin-"));
  writeFileSync(
    join(projectDir, "package.json"),
    JSON.stringify({
      name: "@groeponline/pi-wishcraft",
      version: pkgVersion,
    }),
  );
  const npmStubPath = join(binDir, "npm");
  writeFileSync(npmStubPath, STUB_NPM);
  chmodSync(npmStubPath, 0o755);
  return {
    projectDir,
    binDir,
    cleanup() {
      rmSync(projectDir, { recursive: true, force: true });
      rmSync(binDir, { recursive: true, force: true });
    },
  };
}

function runNpmPublishScript(
  projectDir: string,
  binDir: string,
  extraEnv: Record<string, string | undefined> = {},
) {
  return spawnSync("sh", [join(root, "scripts/npm-publish.sh")], {
    cwd: projectDir,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${binDir}:${process.env.PATH}`,
      ...extraEnv,
    },
  });
}

test("bump handles patch, minor, major, and explicit versions", () => {
  assert.equal(bump("0.18.0", "patch"), "0.18.1");
  assert.equal(bump("0.18.0", "minor"), "0.19.0");
  assert.equal(bump("0.18.0", "major"), "1.0.0");
  assert.equal(bump("0.18.0", "0.19.0"), "0.19.0");
});

test("release candidate metadata binds version, parent and release-only files", () => {
  const parentSha = "0123456789abcdef0123456789abcdef01234567";
  assert.deepEqual(
    parseReleaseCandidateBranch("release-candidate/v1.3.1-0123456789ab"),
    { version: "1.3.1", parentPrefix: "0123456789ab" },
  );
  assert.equal(
    validateReleaseCandidateMetadata({
      branch: "release-candidate/v1.3.1-0123456789ab",
      subject: "chore: release 1.3.1",
      packageVersion: "1.3.1",
      changedFiles: ["package.json", "CHANGELOG.md"],
      changelog: "# Changelog\n\n## [Unreleased]\n\n## [1.3.1] - 2026-08-25\n",
      parentSha,
    }),
    "1.3.1",
  );
  assert.throws(() =>
    validateReleaseCandidateMetadata({
      branch: "release-candidate/v1.3.1-0123456789ab",
      subject: "chore: release 1.3.1",
      packageVersion: "1.3.1",
      changedFiles: ["package.json", "src/index.ts", "CHANGELOG.md"],
      changelog: "## [1.3.1] - 2026-08-25",
      parentSha,
    }),
  /Unexpected release candidate files/);
});

test("chooseBump ships +0.1 minor for any user-visible change", () => {
  assert.equal(chooseBump(["docs: roadmap", "fix: hooks timeout"]), "minor");
  // Small fixes and additions alike burn a minor per org policy;
  // explicit breaking still promotes to major.
  assert.equal(
    chooseBump(["docs: catalog", "feat: wishcraft 0.19 — skills manager v2"]),
    "minor",
  );
  assert.equal(chooseBump(["feat(config): labels", "fix: debris"]), "minor");
  assert.equal(chooseBump(["feat!: drop old settings shape"]), "major");
  assert.equal(chooseBump(["fix: foo", "breaking change: new schema"]), "major");
  assert.equal(chooseBump(["fix: foo", "chore: release 0.18.0"]), "minor");
  assert.equal(chooseBump(["chore: release 0.18.0"]), "patch");
});

test("shouldSkipRelease guards release commits and opt-out", () => {
  assert.equal(shouldSkipRelease("chore: release 0.19.0"), true);
  assert.equal(shouldSkipRelease("docs: roadmap [skip release]"), true);
  assert.equal(shouldSkipRelease("feat: lantern welcome"), false);
});

test("resolveReleaseVersion maps auto from subjects onto the current version", () => {
  // Org policy: feat and fix both ship +0.1 minor.
  assert.deepEqual(
    resolveReleaseVersion("0.18.0", "auto", [
      "feat: wishcraft 0.19 — skills manager v2",
      "docs: drop leftover merge conflict marker from ROADMAP",
    ]),
    { kind: "minor", next: "0.19.0" },
  );
  assert.deepEqual(resolveReleaseVersion("0.19.0", "auto", ["docs: typo"]), {
    kind: "minor",
    next: "0.20.0",
  });
});

test("existingTagAction fails closed on a colliding next tag unless this tree is already that release", () => {
  assert.equal(existingTagAction("0.19.0", "0.19.1", false), "cut");
  assert.equal(existingTagAction("0.19.1", "0.19.1", true), "already-cut");
  assert.equal(existingTagAction("0.19.0", "0.19.1", true), "collision");
});

test("rewriteUnreleasedHeading keeps an empty Unreleased section above the new version", () => {
  const rolled = rewriteUnreleasedHeading(
    "# Changelog\n\n## [Unreleased]\n\n### Added\n- Tab complete\n",
    "0.19.2",
    "2026-08-20",
  );
  assert.equal(rolled.rewritten, true);
  assert.equal(
    rolled.changelog,
    "# Changelog\n\n## [Unreleased]\n\n## [0.19.2] - 2026-08-20\n\n### Added\n- Tab complete\n",
  );
  const missing = rewriteUnreleasedHeading("# Changelog\n", "0.19.2", "2026-08-20");
  assert.equal(missing.rewritten, false);
  assert.equal(missing.changelog, "# Changelog\n");
  const prose = rewriteUnreleasedHeading(
    "# Changelog\n\nSee ## [Unreleased] in the docs.\n\n### [Unreleased]\n",
    "0.19.2",
    "2026-08-20",
  );
  assert.equal(prose.rewritten, false);
});

test("parseLatestVersionTag picks the highest vX.Y.Z tag", () => {
  assert.equal(parseLatestVersionTag([]), null);
  assert.equal(parseLatestVersionTag(["v0.9.0", "v0.18.0", "v0.10.0"]), "v0.18.0");
  assert.equal(parseLatestVersionTag(["upstream-v1", "v0.18.0"]), "v0.18.0");
});

test("npm-publish.sh skips publish and prints the skip message when the version is already on npm", () => {
  const { projectDir, binDir, cleanup } = withStubNpmProject("1.2.3");
  try {
    const marker = join(binDir, "publish-called");
    const result = runNpmPublishScript(projectDir, binDir, {
      STUB_NPM_VIEW_EXIT: "0",
      STUB_NPM_PUBLISH_MARKER: marker,
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /1\.2\.3 is already on npm; skip publish/);
    assert.equal(existsSync(marker), false, "npm publish should not run");
  } finally {
    cleanup();
  }
});

test("npm-publish.sh publishes when the version is not yet on npm", () => {
  const { projectDir, binDir, cleanup } = withStubNpmProject("4.5.6");
  try {
    const marker = join(binDir, "publish-called");
    const result = runNpmPublishScript(projectDir, binDir, {
      STUB_NPM_VIEW_EXIT: "1",
      STUB_NPM_PUBLISH_MARKER: marker,
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.doesNotMatch(result.stdout, /already on npm/);
    assert.equal(existsSync(marker), true, "npm publish should run");
  } finally {
    cleanup();
  }
});

test("npm-publish.sh echoes the Pi catalog URLs after a successful skip or publish", () => {
  const { projectDir, binDir, cleanup } = withStubNpmProject("7.0.0");
  try {
    const result = runNpmPublishScript(projectDir, binDir, {
      STUB_NPM_VIEW_EXIT: "0",
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /npm: https:\/\/www\.npmjs\.com\/package\/@groeponline\/pi-wishcraft/);
    assert.match(result.stdout, /pi\.dev: https:\/\/pi\.dev\/packages\/@groeponline\/pi-wishcraft/);
    assert.match(result.stdout, /search: https:\/\/pi\.dev\/packages\?name=wishcraft/);
    assert.match(result.stdout, /groeponline: https:\/\/pi\.dev\/packages\?name=groeponline/);
  } finally {
    cleanup();
  }
});

test("npm-publish.sh fails closed when npm view errors for any reason other than not-found", () => {
  const { projectDir, binDir, cleanup } = withStubNpmProject("9.9.9");
  try {
    const marker = join(binDir, "publish-called");
    const result = runNpmPublishScript(projectDir, binDir, {
      STUB_NPM_VIEW_EXIT: "1",
      STUB_NPM_VIEW_KIND: "error",
      STUB_NPM_PUBLISH_MARKER: marker,
    });
    assert.notEqual(result.status, 0);
    assert.match(`${result.stdout}${result.stderr}`, /not publishing/);
    assert.equal(existsSync(marker), false, "npm publish should not run");
  } finally {
    cleanup();
  }
});

test("npm-publish.sh treats cannot-publish-over-existing as a successful skip", () => {
  const { projectDir, binDir, cleanup } = withStubNpmProject("3.3.3");
  try {
    const result = runNpmPublishScript(projectDir, binDir, {
      STUB_NPM_VIEW_EXIT: "1",
      STUB_NPM_PUBLISH_EXIT: "1",
      STUB_NPM_PUBLISH_ERR:
        "You cannot publish over the previously published versions",
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /3\.3\.3 is already on npm; skip publish/);
    assert.match(result.stdout, /npm: https:\/\/www\.npmjs\.com\/package\/@groeponline\/pi-wishcraft/);
  } finally {
    cleanup();
  }
});

test("npm-publish.sh publishes with the default dist-tag and no marker-tag dance", () => {
  // Trusted publishing (OIDC) covers `npm publish` only: `npm dist-tag add`
  // needs npm >= 11.21 plus an explicit permission on the trusted publisher.
  // Versions only increase here, so plain `npm publish` sets `latest` itself.
  const script = readFileSync(join(root, "scripts/npm-publish.sh"), "utf8");
  assert.match(script, /^\s+npm publish --access public/m);
  assert.doesNotMatch(script, /^\s+npm dist-tag add/m);
  assert.doesNotMatch(script, /--tag "release-\$\{VERSION\}"/);
});

test("npm-publish.sh fails and skips the catalog URLs when npm publish fails", () => {
  const { projectDir, binDir, cleanup } = withStubNpmProject("8.0.0");
  try {
    const result = runNpmPublishScript(projectDir, binDir, {
      STUB_NPM_VIEW_EXIT: "1",
      STUB_NPM_PUBLISH_EXIT: "1",
      STUB_NPM_PUBLISH_ERR: "EPERM forbidden",
    });
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /npm: https:\/\/www\.npmjs\.com/);
  } finally {
    cleanup();
  }
});

test("npm-publish.sh explains a rejected publish as a trusted-publisher problem", () => {
  // The shape that broke 1.18.0 and 1.19.0: npm answers 404 (not 403) on the PUT
  // when the caller may not publish. Under OIDC that means the trusted-publisher
  // relationship is missing or points at another workflow file.
  const { projectDir, binDir, cleanup } = withStubNpmProject("1.2.3");
  try {
    const result = runNpmPublishScript(projectDir, binDir, {
      STUB_NPM_VIEW_EXIT: "1",
      STUB_NPM_VIEW_KIND: "404",
      STUB_NPM_PUBLISH_EXIT: "1",
      STUB_NPM_PUBLISH_ERR:
        "npm error code E404\nnpm error 404 Not Found - PUT https://registry.npmjs.org/@groeponline%2fpi-wishcraft",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /rejected the publish as unauthenticated/);
    assert.match(result.stderr, /trusted publisher/);
    assert.match(result.stderr, /workflow release\.yml/);
  } finally {
    cleanup();
  }
});

test("npm-publish.sh names the 2FA problem instead of the payload problem", () => {
  // v1.23.0's publish: the org token authenticated (npm whoami worked) but the
  // account demands an OTP for writes, which a runner can never answer. Retrying
  // the same token only burns another run.
  const { projectDir, binDir, cleanup } = withStubNpmProject("1.2.3");
  try {
    const result = runNpmPublishScript(projectDir, binDir, {
      STUB_NPM_VIEW_EXIT: "1",
      STUB_NPM_VIEW_KIND: "404",
      STUB_NPM_PUBLISH_EXIT: "1",
      STUB_NPM_PUBLISH_ERR:
        "npm error code EOTP\nnpm error This operation requires a one-time password.",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /one-time password/);
    assert.match(result.stderr, /'Bypass 2FA'/);
    assert.doesNotMatch(result.stderr, /not a missing package/);
  } finally {
    cleanup();
  }
});

test("npm-publish.sh reads the package name from package.json", () => {
  const { projectDir, binDir, cleanup } = withStubNpmProject("1.0.0");
  try {
    writeFileSync(
      join(projectDir, "package.json"),
      JSON.stringify({ name: "@tmp/widget", version: "1.0.0" }),
    );
    const result = runNpmPublishScript(projectDir, binDir, {
      STUB_NPM_VIEW_EXIT: "0",
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /npm: https:\/\/www\.npmjs\.com\/package\/@tmp\/widget/);
    assert.doesNotMatch(result.stdout, /@groeponline\/pi-wishcraft/);
  } finally {
    cleanup();
  }
});

test("release --dry-run auto does not write package.json", () => {
  const result = spawnSync(
    process.execPath,
    ["scripts/release.mjs", "auto", "--dry-run"],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /Would release \d+\.\d+\.\d+ \((patch|minor|major)\)/);
});

test(".github/workflows/release.yml publishes only from a verified tag", () => {
  const workflow = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");
  const publishSteps = workflow.match(/run: sh scripts\/npm-publish\.sh/g) ?? [];
  assert.equal(publishSteps.length, 1, "candidate preparation must never publish");
  assert.match(workflow, /id-token: write/);
  assert.doesNotMatch(workflow, /node scripts\/release\.mjs auto --push/);
  // Bot-created tags never emit an `on: push` tag event (anti-recursion), so a
  // workflow_dispatch on the tag ref is the publish path Promote must drive.
  assert.match(workflow, /workflow_dispatch:/);
});

test("release candidate preparation dispatches Verify on an immutable candidate ref", () => {
  const workflow = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");
  assert.match(workflow, /actions: write/);
  assert.match(workflow, /VERSION="\$\(bun scripts\/release\.mjs next auto\)"/);
  assert.match(workflow, /release-candidate\/v\$\{VERSION\}-\$\{BASE_SHORT\}/);
  assert.match(workflow, /candidate-check "\$BRANCH" "\$CANDIDATE_SHA" "\$GITHUB_SHA"/);
  assert.match(workflow, /actions\/workflows\/test\.yml\/dispatches/);
});

test("release promotion is checkout-free and validates GitHub metadata at the privileged boundary", () => {
  const promote = readFileSync(
    join(root, ".github/workflows/promote-release-candidate.yml"),
    "utf8",
  );
  // workflow_run is suppressed when the completed workflow was dispatched via
  // GITHUB_TOKEN (anti-recursion), so promotion must be an explicit
  // workflow_dispatch; the gate lives in Verify's dispatch step and the full
  // validation lives in Promotion's metadata-only step.
  assert.match(promote, /workflow_dispatch:/);
  assert.match(promote, /inputs:/);
  assert.match(promote, /branch:/);
  assert.match(promote, /sha:/);
  assert.doesNotMatch(promote, /actions\/checkout/);
  assert.match(promote, /repos\/\$GITHUB_REPOSITORY\/commits\/\$CANDIDATE_SHA/);
  assert.match(promote, /EXPECTED_FILES=.*CHANGELOG\.md package\.json/);
  assert.match(promote, /git\/refs\/heads\/main/);
  assert.match(promote, /git\/refs.*refs\/tags\/\$TAG/);
  // gh api prints the error body to stdout on non-2xx, so ref and tag
  // existence must be gated on the exit code, never on an empty capture.
  assert.match(promote, /never on an empty capture/);
  assert.match(promote, /gh workflow run release\.yml --ref "\$TAG"/);
  assert.doesNotMatch(promote, /REMOTE_SHA="\$\(gh api[^)]*\) \|\| true/);
  assert.doesNotMatch(promote, /TAG_JSON="\$\(gh api[^)]*\) \|\| true/);
  // The CHANGELOG heading check must not use `grep -q`: it exits on the first
  // match, closing the pipe on printf while the large CHANGELOG is still being
  // written, and the EPIPE fails the pipeline under pipefail even though the
  // heading matched (1.4.16 promotion failure).
  assert.doesNotMatch(promote, /grep -Fqx/);
  assert.match(promote, /grep -Fix "## \[\$VERSION\] - \$\(date -u \+%F\)" > \/dev\/null/);

  // Verify may dispatch promotion only for bot-verified release candidates.
  const verify = readFileSync(join(root, ".github/workflows/test.yml"), "utf8");
  assert.match(verify, /gh workflow run promote-release-candidate\.yml --ref main/);
  assert.match(verify, /github\.actor == 'github-actions\[bot\]'/);
  assert.match(verify, /startsWith\(github\.ref_name, 'release-candidate\/v'\)/);
  // The aggregator has no checkout, so gh cannot infer the repository from a
  // git remote: it needs GH_REPO or the dispatch dies with "failed to run git:
  // fatal: not a git repository" and no candidate is ever promoted.
  assert.match(verify, /GH_REPO: \$\{\{ github\.repository \}\}/);
});

test("the publish job carries exactly one npm credential, and only that job", () => {
  // Measured 2026-11-08: NPM_TOKEN (org secret) authenticates as chefgroeponline,
  // id-token IS granted, but npm's OIDC token exchange for this package answers
  // 401 — no trusted publisher exists on npmjs.com, so an OIDC-only publish dies
  // with ENEEDAUTH (v1.18.0–v1.22.0 never reached the registry that way). The
  // job therefore publishes with the org token and keeps `id-token: write` so
  // trusted publishing can take over the day the publisher is configured.
  const workflow = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");
  const publishJob = workflow.slice(
    workflow.indexOf("name: test + publish"),
    workflow.indexOf("name: Backfill GitHub Release evidence"),
  );
  assert.match(publishJob, /id-token: write/);
  assert.match(publishJob, /NODE_AUTH_TOKEN: \$\{\{ secrets\.NPM_TOKEN \}\}/);
  assert.match(publishJob, /registry-url: "https:\/\/registry\.npmjs\.org"/);
  assert.match(publishJob, /run: sh scripts\/npm-publish\.sh/);
  assert.equal(
    (workflow.match(/secrets\.NPM_TOKEN/g) ?? []).length,
    1,
    "the credential may exist in the tag publisher only",
  );
  assert.equal(
    (workflow.match(/^\s+id-token: write/gm) ?? []).length,
    1,
    "only the tag publisher may request an OIDC identity",
  );
  assert.match(workflow, /group: npm-publish-pi-wishcraft/);
  for (const file of ["test.yml", "preview.yml"]) {
    assert.doesNotMatch(
      readFileSync(join(root, ".github/workflows", file), "utf8"),
      /id-token|NPM_TOKEN|NODE_AUTH_TOKEN/,
      `${file} must not carry publishing credentials`,
    );
  }
});

test("the publish job installs bun before it calls bun", () => {
  // The bun migration (#128) rewrote `node scripts/...` to `bun scripts/...` in
  // the publish job but left the bun-setup step below it, so the first publish
  // after the migration died with `bun: command not found` (v1.20.0).
  const workflow = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");
  const publishJob = workflow.slice(
    workflow.indexOf("name: test + publish"),
    workflow.indexOf("name: Backfill GitHub Release evidence"),
  );
  const setup = publishJob.indexOf("uses: ./.github/actions/bun-setup");
  const firstBunCall = publishJob.indexOf("bun scripts/verify-release-tag.mjs");
  assert.ok(setup > 0, "the publish job must set bun up");
  assert.ok(
    setup < firstBunCall,
    "bun-setup must run before the first bun call in the publish job",
  );
});

test("CHANGELOG.md keeps a well-formed Unreleased section for release.mjs to rewrite", () => {
  const changelog = readFileSync(join(root, "CHANGELOG.md"), "utf8");
  assert.match(changelog, /^# Changelog\n\n## \[Unreleased\]\n/);
});

test("extractChangelogNotes returns the section under ## [version]", () => {
  const changelog = `# Changelog

## [Unreleased]

## [1.2.3] - 2026-08-20

### Fixed
- First.

## [1.2.2] - 2026-08-19

### Added
- Older.
`;
  assert.equal(
    extractChangelogNotes(changelog, "1.2.3"),
    "### Fixed\n- First.",
  );
  assert.equal(
    extractChangelogNotes(changelog, "1.2.2"),
    "### Added\n- Older.",
  );
  assert.equal(extractChangelogNotes(changelog, "9.9.9"), "");
  assert.throws(() => extractChangelogNotes(changelog, "v1.2.3"), /Invalid version/);
});

test("release.mjs notes prints the CHANGELOG section for a shipped version", () => {
  const result = spawnSync(
    process.execPath,
    ["scripts/release.mjs", "notes", "0.22.2"],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /Queue archive cutoff/);
  assert.doesNotMatch(result.stdout, /## \[0\.22\.1\]/);
});

test("extractUnreleasedNotes returns the notes-driven release signal", () => {
  const changelog = `# Changelog

## [Unreleased]

### Fixed
- Release pipeline no longer cuts empty releases.

## [1.2.3] - 2026-08-20

### Added
- Shipped.
`;
  assert.equal(
    extractUnreleasedNotes(changelog),
    "### Fixed\n- Release pipeline no longer cuts empty releases.",
  );
  assert.equal(extractUnreleasedNotes("# Changelog\n\n## [Unreleased]\n\n## [1.2.3]\n"), "");
  assert.equal(extractUnreleasedNotes("# Changelog\n\n## [Unreleased]\n   \n\n## [1.2.3]\n"), "");
  assert.equal(extractUnreleasedNotes("# Changelog\n\n## [1.2.3]\n"), "");
  assert.match(extractUnreleasedNotes("# Changelog\n\n## [Unreleased]\n\n- Only tail.\n"), /Only tail\./);
});

test("release.mjs unreleased-notes prints the current Unreleased notes", () => {
  const changelog = readFileSync(join(root, "CHANGELOG.md"), "utf8");
  const result = spawnSync(
    process.execPath,
    ["scripts/release.mjs", "unreleased-notes"],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const notes = extractUnreleasedNotes(changelog);
  assert.equal(result.stdout, notes ? `${notes}\n` : "");
});

test("release.mjs refuses to cut a release without Unreleased notes unless forced", () => {
  const workflow = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");
  // The CI prepare step must gate candidate creation on real notes, and the
  // Verify dispatch must honor the skip so an empty release can never ship.
  assert.match(workflow, /NOTES="\$\(bun scripts\/release\.mjs unreleased-notes\)"/);
  assert.match(workflow, /elif \[ -z "\$NOTES" \]/);
  assert.match(workflow, /No \[Unreleased\] notes on main; nothing to release/);
  assert.match(workflow, /steps\.candidate\.outputs\.skip != 'true'/);
  // The local script carries the same gate behind an explicit escape hatch.
  const script = readFileSync(join(root, "scripts/release.mjs"), "utf8");
  assert.match(script, /No \[Unreleased\] notes in CHANGELOG\.md; nothing to release\./);
  assert.match(script, /!flags\.has\("--force"\)/);
});

test("github-release.sh fails closed without GITHUB_TOKEN", () => {
  const env = { ...process.env };
  delete env.GITHUB_TOKEN;
  delete env.GH_TOKEN;
  const result = spawnSync("sh", ["scripts/github-release.sh"], {
    cwd: root,
    env,
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.match(`${result.stdout}${result.stderr}`, /GITHUB_TOKEN is missing/);
});

const STUB_CURL = `#!/bin/sh
out=""
method="GET"
data_file=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift 2 ;;
    -w) shift 2 ;;
    -X) method="$2"; shift 2 ;;
    -H) shift 2 ;;
    -d|--data|--data-binary) data_file="$2"; shift 2 ;;
    -sS|-s|-S) shift ;;
    -*) shift ;;
    *) url="$1"; shift ;;
  esac
done
if echo "$url" | grep -q '/releases/tags/'; then
  [ -n "$out" ] && printf '%s\\n' "{\\"message\\":\\"Not Found\\"}" > "$out"
  echo "\${STUB_VIEW_HTTP:-404}"
  exit 0
fi
if echo "$url" | grep -q '/releases$'; then
  if [ -n "\${STUB_CREATE_MARKER:-}" ]; then
    printf '%s\\n' "$method $url" > "$STUB_CREATE_MARKER"
    payload_path=""
    case "$data_file" in
      @*) payload_path="\${data_file#@}" ;;
      *) payload_path="\${data_file}" ;;
    esac
    if [ -n "$payload_path" ] && [ -f "$payload_path" ]; then
      cat "$payload_path" >> "$STUB_CREATE_MARKER"
      printf '\\n' >> "$STUB_CREATE_MARKER"
    fi
  fi
  if [ "\${STUB_CREATE_HTTP:-201}" = "422" ]; then
    [ -n "$out" ] && printf '%s\\n' '{"errors":[{"code":"already_exists"}]}' > "$out"
  else
    [ -n "$out" ] && printf '%s\\n' '{"html_url":"https://example.test/release"}' > "$out"
  fi
  echo "\${STUB_CREATE_HTTP:-201}"
  exit 0
fi
echo 500
exit 0
`;

function withStubCurl() {
  const binDir = mkdtempSync(join(tmpdir(), "pi-wishcraft-gh-release-bin-"));
  const curlPath = join(binDir, "curl");
  writeFileSync(curlPath, STUB_CURL);
  chmodSync(curlPath, 0o755);
  return {
    binDir,
    cleanup() {
      rmSync(binDir, { recursive: true, force: true });
    },
  };
}

function runGithubReleaseScript(
  binDir: string,
  extraEnv: Record<string, string | undefined> = {},
) {
  return spawnSync("sh", [join(root, "scripts/github-release.sh"), pkgVersion], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${binDir}:${process.env.PATH}`,
      GITHUB_TOKEN: "fake-token-for-tests",
      GITHUB_REPOSITORY: "GroepOnline/pi-wishcraft",
      ...extraEnv,
    },
  });
}

test("github-release.sh skips create when the tag already has a Release", () => {
  const { binDir, cleanup } = withStubCurl();
  try {
    const marker = join(binDir, "create-called");
    const result = runGithubReleaseScript(binDir, {
      STUB_VIEW_HTTP: "200",
      STUB_CREATE_MARKER: marker,
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /already exists; skip/);
    assert.equal(existsSync(marker), false, "create should not run");
  } finally {
    cleanup();
  }
});

test("github-release.sh creates a Release when the tag has none", () => {
  const { binDir, cleanup } = withStubCurl();
  try {
    const marker = join(binDir, "create-called");
    const result = runGithubReleaseScript(binDir, {
      STUB_VIEW_HTTP: "404",
      STUB_CREATE_HTTP: "201",
      STUB_CREATE_MARKER: marker,
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(
      result.stdout,
      new RegExp(`Created GitHub release v${pkgVersion.replaceAll(".", "\\.")}`),
    );
    assert.equal(existsSync(marker), true, "create should run");
    const payload = readFileSync(marker, "utf8");
    assert.match(payload, /POST /);
    assert.match(payload, /"draft":false/);
  } finally {
    cleanup();
  }
});

test("github-release.sh creates a draft when the immutable-safe flow asks for one", () => {
  const { binDir, cleanup } = withStubCurl();
  try {
    const marker = join(binDir, "create-called");
    const result = runGithubReleaseScript(binDir, {
      STUB_VIEW_HTTP: "404",
      STUB_CREATE_HTTP: "201",
      STUB_CREATE_MARKER: marker,
      DRAFT: "true",
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /Created draft GitHub release/);
    assert.match(readFileSync(marker, "utf8"), /"draft":true/);
  } finally {
    cleanup();
  }
});

test("github-release.sh treats 422 already_exists as a successful skip", () => {
  const { binDir, cleanup } = withStubCurl();
  try {
    const result = runGithubReleaseScript(binDir, {
      STUB_VIEW_HTTP: "404",
      STUB_CREATE_HTTP: "422",
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /already exists; skip/);
  } finally {
    cleanup();
  }
});

test("github-release.sh fails when the requested version does not match package.json", () => {
  const { binDir, cleanup } = withStubCurl();
  try {
    const result = spawnSync(
      "sh",
      [join(root, "scripts/github-release.sh"), "9.9.9"],
      {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH}`,
          GITHUB_TOKEN: "fake-token-for-tests",
          GITHUB_REPOSITORY: "GroepOnline/pi-wishcraft",
        },
      },
    );
    assert.notEqual(result.status, 0);
    assert.match(`${result.stdout}${result.stderr}`, /does not match package.json/);
  } finally {
    cleanup();
  }
});

test(".github/workflows/release.yml creates a draft release only after tag publication", () => {
  const workflow = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");
  const releaseSteps = workflow.match(/run: DRAFT=true sh scripts\/github-release\.sh/g) ?? [];
  assert.equal(releaseSteps.length, 1, "candidate preparation must not create a GitHub Release");
  assert.match(workflow, /GITHUB_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/);
  const publishJob = workflow.slice(workflow.indexOf("name: test + publish"));
  assert.match(publishJob, /contents:\s*write/);
  assert.match(
    publishJob,
    /run: DRAFT=true sh scripts\/github-release\.sh "\$\{GITHUB_REF_NAME\}"/,
  );
  const npmIndex = workflow.indexOf("run: sh scripts/npm-publish.sh");
  const packIndex = workflow.indexOf("npm pack --ignore-scripts");
  const ghIndex = workflow.indexOf("run: DRAFT=true sh scripts/github-release.sh");
  const uploadIndex = workflow.indexOf("gh release upload");
  const verifyIndex = workflow.indexOf("node scripts/verify-release-assets.mjs");
  const publishIndex = workflow.indexOf("gh release edit");
  assert.ok(packIndex > npmIndex, "npm artifact pack must come after npm publish");
  assert.ok(ghIndex > packIndex, "draft GitHub Release step must come after artifact pack");
  assert.ok(uploadIndex > ghIndex, "assets upload must come after draft creation");
  assert.ok(verifyIndex > uploadIndex, "asset digest verification must come after upload");
  assert.ok(publishIndex > verifyIndex, "publication must come after asset verification");
});
