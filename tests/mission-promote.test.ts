import test from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";

import type { SelectItem } from "@earendil-works/pi-tui";
import type { PowerlineQueueItem } from "../queue/types.ts";
import { PowerlineQueueStore } from "../queue/store.ts";
import type { RuntimeState } from "../src/extension/core/types.ts";
import {
  extractMissionTitle,
  formatMissionBrief,
  hasPiMissionsDir,
  promoteIdeaToMission,
  sanitizeMissionId,
  slugifyMissionTitle,
} from "../src/extension/queue/mission-promote.ts";
import {
  buildIdeaActionItems,
  openIdeasReview,
} from "../src/extension/queue/idea-review.ts";

function makeIdea(
  overrides: Partial<PowerlineQueueItem> & Pick<PowerlineQueueItem, "id" | "text">,
): PowerlineQueueItem {
  return {
    createdAt: Date.UTC(2026, 11, 9, 4, 0, 0),
    updatedAt: Date.UTC(2026, 11, 9, 4, 0, 0),
    source: { cwd: "/tmp/workspace" },
    target: { kind: "project", cwd: "/tmp/workspace" },
    intent: "idea",
    status: "queued",
    reviewStatus: "idea",
    ...overrides,
  };
}

test("extractMissionTitle and slugifyMissionTitle sanitize multiline and special chars", () => {
  assert.equal(
    extractMissionTitle("\n  # Ship upstream parity audit \nwith details"),
    "Ship upstream parity audit",
  );
  assert.equal(
    slugifyMissionTitle("Fix Café & OAuth2 Token Refresh!"),
    "fix-cafe-oauth2-token-refresh",
  );
  assert.equal(slugifyMissionTitle("!!!"), "mission");
  assert.equal(extractMissionTitle("   \n  "), "Untitled mission");
});

test("sanitizeMissionId strips traversal characters and falls back when empty", () => {
  assert.equal(sanitizeMissionId("ab12_cd-34"), "ab12_cd-34");
  assert.equal(sanitizeMissionId("../../etc/passwd"), "etcpasswd");
  assert.equal(sanitizeMissionId("../../../"), "idea");
  assert.equal(sanitizeMissionId("   "), "idea");
});

test("formatMissionBrief includes frontmatter, metadata, body, and acceptance criteria", () => {
  const item = makeIdea({
    id: "ab12cd34",
    text: "Add pi-missions handoff\nSupport inbox file and prompt fallback.",
    tags: ["feature", "review"],
  });
  const now = Date.UTC(2026, 11, 9, 5, 30, 0);
  const brief = formatMissionBrief(item, now);

  assert.match(brief, /^---\n/);
  assert.match(brief, /title: "Add pi-missions handoff"/);
  assert.match(brief, /status: draft/);
  assert.match(brief, /source_idea_id: ab12cd34/);
  assert.match(brief, /created_at: 2026-12-09T04:00:00\.000Z/);
  assert.match(brief, /promoted_at: 2026-12-09T05:30:00\.000Z/);
  assert.match(brief, /# Add pi-missions handoff/);
  assert.match(brief, /Support inbox file and prompt fallback\./);
  assert.match(brief, /## Acceptance Criteria/);
  assert.match(brief, /- \[ \] Define concrete, verifiable acceptance criteria/);
});

test("promoteIdeaToMission writes inbox markdown when .pi/missions exists", () => {
  const dir = mkdtempSync(join(tmpdir(), "wishcraft-mission-inbox-"));
  try {
    mkdirSync(join(dir, ".pi", "missions"), { recursive: true });
    assert.equal(hasPiMissionsDir(dir), true);

    const item = makeIdea({
      id: "99aa11bb",
      text: "Automate release notes\nInclude PR links.",
      source: { cwd: dir },
      target: { kind: "project", cwd: dir },
    });
    const result = promoteIdeaToMission(item, dir);

    assert.equal(result.mode, "inbox-file");
    assert.ok(result.promotedPath);
    assert.equal(
      result.promotedPath,
      resolve(dir, ".pi", "missions", "inbox", "automate-release-notes-99aa11bb.md"),
    );
    assert.equal(existsSync(result.promotedPath), true);
    const written = readFileSync(result.promotedPath, "utf-8");
    assert.equal(written, result.brief);
    assert.match(result.message, /Promoted idea 99aa11bb/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("promoteIdeaToMission sanitizes traversal IDs and stays inside .pi/missions/inbox", () => {
  const dir = mkdtempSync(join(tmpdir(), "wishcraft-mission-traversal-"));
  try {
    mkdirSync(join(dir, ".pi", "missions"), { recursive: true });
    const inboxDir = resolve(dir, ".pi", "missions", "inbox");

    for (const rawId of ["../../escaped", "../../../", "..\\..\\win-escape"]) {
      const item = makeIdea({
        id: rawId,
        text: "Security hardening",
        source: { cwd: dir },
        target: { kind: "project", cwd: dir },
      });
      const result = promoteIdeaToMission(item, dir);
      assert.equal(result.mode, "inbox-file");
      assert.ok(result.promotedPath);
      const rel = relative(inboxDir, result.promotedPath);
      assert.equal(rel.startsWith(".."), false);
      assert.equal(isAbsolute(rel), false);
      assert.equal(existsSync(result.promotedPath), true);
    }
    assert.equal(existsSync(join(dir, "escaped.md")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("promoteIdeaToMission does not overwrite existing inbox files on re-promote", () => {
  const dir = mkdtempSync(join(tmpdir(), "wishcraft-mission-repromote-"));
  try {
    mkdirSync(join(dir, ".pi", "missions"), { recursive: true });
    const item = makeIdea({
      id: "repromote1",
      text: "Refine mission workflow",
      source: { cwd: dir },
      target: { kind: "project", cwd: dir },
    });

    const first = promoteIdeaToMission(item, dir);
    assert.ok(first.promotedPath);
    writeFileSync(first.promotedPath, "custom user edits\n", "utf-8");

    const second = promoteIdeaToMission(item, dir);
    assert.ok(second.promotedPath);
    assert.notEqual(second.promotedPath, first.promotedPath);
    assert.equal(
      second.promotedPath,
      resolve(dir, ".pi", "missions", "inbox", "refine-mission-workflow-repromote1-2.md"),
    );
    assert.equal(readFileSync(first.promotedPath, "utf-8"), "custom user edits\n");
    assert.equal(readFileSync(second.promotedPath, "utf-8"), second.brief);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("promoteIdeaToMission falls back to prompt-handoff when .pi/missions is absent", () => {
  const dir = mkdtempSync(join(tmpdir(), "wishcraft-mission-fallback-"));
  try {
    assert.equal(hasPiMissionsDir(dir), false);
    const item = makeIdea({
      id: "cafe0123",
      text: "Audit upstream ExtensionAPI parity",
      source: { cwd: dir },
      target: { kind: "project", cwd: dir },
    });
    const result = promoteIdeaToMission(item, dir);

    assert.equal(result.mode, "prompt-handoff");
    assert.equal(result.promotedPath, null);
    assert.equal(result.command, "/mission Audit upstream ExtensionAPI parity");
    assert.equal(existsSync(join(dir, ".pi", "missions")), false);
    assert.match(result.message, /No \.pi\/missions directory found/);
    assert.match(result.message, /\/mission Audit upstream ExtensionAPI parity/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("buildIdeaActionItems exposes Promote to pi-missions when enabled", () => {
  const item = makeIdea({ id: "deadbeef", text: "Test action" });
  const actions = buildIdeaActionItems(item, { includeMissionPromote: true });
  const missionAction = actions.find((entry) => entry.value === "mission");
  assert.ok(missionAction);
  assert.equal(missionAction.label, "Promote to pi-missions");
});

test("openIdeasReview handles Promote to pi-missions in inbox and fallback modes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wishcraft-mission-overlay-"));
  try {
    const store = new PowerlineQueueStore(
      join(dir, "inbox.jsonl"),
      join(dir, "projects.json"),
      join(dir, "inbox.archive.jsonl"),
    );
    const fallbackItem = store.add({
      text: "Investigate startup latency",
      source: { cwd: dir },
      target: { kind: "project", cwd: dir },
      intent: "idea",
    });
    const rt = {
      queueStore: store,
      lastEditorInputAt: 0,
      statusRenderScheduler: {
        schedule() {
          /* noop */
        },
        cancel() {
          /* noop */
        },
      },
    } as unknown as RuntimeState;

    let editorText = "";
    const notices: string[] = [];
    const fallbackScript: SelectItem[] = [
      { value: fallbackItem.id, label: fallbackItem.id },
      { value: "mission", label: "Promote to pi-missions" },
    ];
    await openIdeasReview(
      {} as never,
      rt,
      {
        cwd: dir,
        ui: {
          setEditorText(text: string) {
            editorText = text;
          },
          notify(msg: string) {
            notices.push(msg);
          },
        },
      },
      async () => fallbackScript.shift() ?? null,
    );

    assert.match(editorText, /^\/mission Investigate startup latency\n\n/);
    assert.match(editorText, /# Investigate startup latency/);
    assert.match(notices.at(-1) ?? "", /No \.pi\/missions directory found/);
    const updatedFallback = store.get(fallbackItem.id);
    assert.equal(updatedFallback?.reviewStatus, "in-progress");
    assert.ok(updatedFallback?.tags?.includes("mission"));

    // Now create .pi/missions and promote a second idea to inbox file.
    mkdirSync(join(dir, ".pi", "missions"), { recursive: true });
    const inboxItem = store.add({
      text: "Ship mission inbox handoff",
      source: { cwd: dir },
      target: { kind: "project", cwd: dir },
      intent: "idea",
    });
    const inboxScript: SelectItem[] = [
      { value: inboxItem.id, label: inboxItem.id },
      { value: "mission", label: "Promote to pi-missions" },
    ];
    await openIdeasReview(
      {} as never,
      rt,
      {
        cwd: dir,
        ui: {
          setEditorText() {
            assert.fail("should not overwrite editor when .pi/missions exists");
          },
          notify(msg: string) {
            notices.push(msg);
          },
        },
      },
      async () => inboxScript.shift() ?? null,
    );

    const expectedFile = resolve(
      dir,
      ".pi",
      "missions",
      "inbox",
      `ship-mission-inbox-handoff-${inboxItem.id}.md`,
    );
    assert.equal(existsSync(expectedFile), true);
    assert.match(notices.at(-1) ?? "", /Promoted idea/);
    const updatedInbox = store.get(inboxItem.id);
    assert.equal(updatedInbox?.reviewStatus, "in-progress");
    assert.ok(updatedInbox?.tags?.includes("mission"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("openIdeasReview notifies error instead of throwing when mission write fails", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wishcraft-mission-error-"));
  try {
    mkdirSync(join(dir, ".pi", "missions"), { recursive: true });
    // Block inbox directory creation by placing a regular file at .pi/missions/inbox.
    writeFileSync(join(dir, ".pi", "missions", "inbox"), "not a directory", "utf-8");

    const store = new PowerlineQueueStore(
      join(dir, "inbox.jsonl"),
      join(dir, "projects.json"),
      join(dir, "inbox.archive.jsonl"),
    );
    const item = store.add({
      text: "Trigger filesystem failure cleanly",
      source: { cwd: dir },
      target: { kind: "project", cwd: dir },
      intent: "idea",
    });
    const rt = {
      queueStore: store,
      lastEditorInputAt: 0,
      statusRenderScheduler: {
        schedule() {
          /* noop */
        },
        cancel() {
          /* noop */
        },
      },
    } as unknown as RuntimeState;

    const notices: Array<{ msg: string; level?: string }> = [];
    const script: SelectItem[] = [
      { value: item.id, label: item.id },
      { value: "mission", label: "Promote to pi-missions" },
    ];
    await openIdeasReview(
      {} as never,
      rt,
      {
        cwd: dir,
        ui: {
          setEditorText() {
            assert.fail("should not set editor text when inbox write fails");
          },
          notify(msg: string, level?: string) {
            notices.push({ msg, level });
          },
        },
      },
      async () => script.shift() ?? null,
    );

    assert.equal(notices.length, 1);
    assert.equal(notices[0]?.level, "error");
    assert.match(notices[0]?.msg ?? "", /Could not promote idea/);
    const unchanged = store.get(item.id);
    assert.equal(unchanged?.reviewStatus, "idea");
    assert.equal(unchanged?.tags?.includes("mission") ?? false, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
