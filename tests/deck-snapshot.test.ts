import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildDeckStaticSnapshot } from "../src/extension/ui/deck/session-snapshot.ts";
import {
  invalidateSkillCache,
  loadSkillCatalog,
} from "../src/extension/skills/skill-registry.ts";

const originalAgentDir = process.env.PI_CODING_AGENT_DIR;

test("deck health counts both loose files that share one skill name", () => {
  // `.pi/prompts/foo.md` and `.pi/prompts/foo.txt` are two catalog entries
  // named `foo`; the doctor raises rows for both. Counting the flagged set by
  // name alone dropped one of them and the rail read "✓ 1 healthy".
  const agentDir = mkdtempSync(join(tmpdir(), "wishcraft-deck-agent-"));
  const cwd = mkdtempSync(join(tmpdir(), "wishcraft-deck-cwd-"));
  mkdirSync(join(cwd, ".pi", "prompts"), { recursive: true });
  writeFileSync(join(cwd, ".pi", "prompts", "foo.md"), "eerste losse prompt\n");
  writeFileSync(join(cwd, ".pi", "prompts", "foo.txt"), "tweede losse prompt\n");
  process.env.PI_CODING_AGENT_DIR = agentDir;
  try {
    invalidateSkillCache();
    const fooEntries = loadSkillCatalog(cwd).filter((entry) => entry.name === "foo");
    assert.equal(fooEntries.length, 2, "the catalog keeps both loose files");

    const snapshot = buildDeckStaticSnapshot({ cwd });
    assert.equal(snapshot.skillsTotal, fooEntries.length);
    assert.equal(snapshot.skillsFlagged, 2, "both failing entries are counted");
    assert.equal(
      snapshot.skillsTotal - snapshot.skillsFlagged,
      0,
      "nothing is healthy while both are missing a description",
    );
  } finally {
    if (originalAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = originalAgentDir;
    invalidateSkillCache();
    rmSync(agentDir, { recursive: true, force: true });
    rmSync(cwd, { recursive: true, force: true });
  }
});
