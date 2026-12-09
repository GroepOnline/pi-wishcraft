import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { SelectItem } from "@earendil-works/pi-tui";
import type { PowerlineQueueItem } from "../queue/types.ts";
import { PowerlineQueueStore } from "../queue/store.ts";
import type { RuntimeState } from "../src/extension/core/types.ts";
import {
  extractMissionTitle,
  formatMissionBrief,
  hasPiMissionsDir,
  promoteIdeaToMission,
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
      join(dir, ".pi", "missions", "inbox", "automate-release-notes-99aa11bb.md"),
    );
    assert.equal(existsSync(result.promotedPath), true);
    const written = readFileSync(result.promotedPath, "utf-8");
    assert.equal(written, result.brief);
    assert.match(result.message, /Promoted idea 99aa11bb/);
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
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("buildIdeaActionItems exposes [m] Promote to pi-missions when enabled", () => {
  const item = makeIdea({ id: "deadbeef", text: "Test action" });
  const actions = buildIdeaActionItems(item, { includeMissionPromote: true });
  const missionAction = actions.find((entry) => entry.value === "mission");
  assert.ok(missionAction);
  assert.equal(missionAction.label, "[m] Promote to pi-missions");
});

test("openIdeasReview handles [m] Promote to pi-missions in inbox and fallback modes", async () => {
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
      statusRenderScheduler: { schedule() {}, cancel() {} },
    } as unknown as RuntimeState;

    let editorText = "";
    const notices: string[] = [];
    const fallbackScript: SelectItem[] = [
      { value: fallbackItem.id, label: fallbackItem.id },
      { value: "mission", label: "[m] Promote to pi-missions" },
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
      { value: "mission", label: "[m] Promote to pi-missions" },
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

    const expectedFile = join(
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
