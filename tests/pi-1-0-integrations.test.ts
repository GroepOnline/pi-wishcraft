import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CustomEntry, ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { PowerlineQueueStore } from "../queue/store.ts";
import {
  SETTING_DEFAULTS,
  effectiveSettingValue,
  getSettingDefinition,
} from "../src/config/settings-registry.ts";
import {
  IDEAS_TOOL_NAME,
  createIdeasToolDefinition,
  isIdeasToolEnabled,
  registerIdeasTool,
  type IdeasToolResultDetails,
} from "../src/extension/tools/ideas-tool.ts";
import {
  WISHCRAFT_BASH_ENTRY_TYPE,
  WISHCRAFT_IDEA_ENTRY_TYPE,
  WISHCRAFT_REPAIR_ENTRY_TYPE,
  registerEntryRenderers,
  renderBashEntry,
  renderIdeaEntry,
  renderRepairEntry,
} from "../src/extension/ui/entry-renderers.ts";

function makeTempStore(): { store: PowerlineQueueStore; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "wishcraft-pi-1-0-"));
  const store = new PowerlineQueueStore(
    join(dir, "inbox.jsonl"),
    join(dir, "projects.json"),
    join(dir, "inbox.archive.jsonl"),
  );
  return { store, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function makeMockTheme(): Theme {
  return {
    fg: (_color: string, text: string) => text,
    bg: (_color: string, text: string) => text,
    bold: (text: string) => text,
    italic: (text: string) => text,
    underline: (text: string) => text,
  } as unknown as Theme;
}

function makeCustomEntry<T>(customType: string, data?: T): CustomEntry<T> {
  return {
    type: "custom",
    id: "entry-1",
    parentId: null,
    timestamp: "2026-12-09T04:00:00.000Z",
    customType,
    ...(data !== undefined ? { data } : {}),
  };
}

test("settings registry defines wishcraft.ideasToolEnabled with default false", () => {
  assert.equal(SETTING_DEFAULTS["wishcraft.ideasToolEnabled"], false);
  const def = getSettingDefinition("wishcraft.ideasToolEnabled");
  assert.ok(def);
  assert.equal(def.id, "harness.ideasTool");
  assert.equal(def.kind, "toggle");
  assert.equal(effectiveSettingValue(def, undefined), false);
  assert.equal(isIdeasToolEnabled(undefined), false);
  assert.equal(isIdeasToolEnabled({ wishcraft: { ideasToolEnabled: false } }), false);
  assert.equal(isIdeasToolEnabled({ wishcraft: { ideasToolEnabled: true } }), true);
});

test("registerIdeasTool respects opt-in setting and host feature detection", () => {
  const { store, cleanup } = makeTempStore();
  try {
    const rt = {
      queueStore: store,
      statusRenderScheduler: {
        schedule: () => { /* noop */ },
        cancel: () => { /* noop */ },
        isPending: () => false,
      },
    };
    const registered: unknown[] = [];
    const host = { registerTool: (tool: unknown) => registered.push(tool) } as unknown as ExtensionAPI;

    assert.equal(registerIdeasTool(host, rt, {}), false);
    assert.equal(registerIdeasTool(host, rt, { wishcraft: { ideasToolEnabled: false } }), false);
    assert.equal(registered.length, 0);

    // Older host without registerTool never crashes.
    assert.equal(registerIdeasTool({} as unknown as ExtensionAPI, rt, { wishcraft: { ideasToolEnabled: true } }), false);

    assert.equal(registerIdeasTool(host, rt, { wishcraft: { ideasToolEnabled: true } }), true);
    assert.equal(registered.length, 1);
    assert.equal((registered[0] as { name: string }).name, IDEAS_TOOL_NAME);
  } finally {
    cleanup();
  }
});

test("wishcraft_ideas supports add, list, and update_status flows with validation", async () => {
  const { store, cleanup } = makeTempStore();
  let mutateCount = 0;
  try {
    const tool = createIdeasToolDefinition(store, { onMutate: () => { mutateCount += 1; } });
    const ctx = { cwd: "/tmp/project-a", sessionManager: { getSessionId: () => "sess-42" } } as never;

    const emptyRes = await tool.execute("c1", { action: "list" }, undefined, undefined, ctx);
    assert.equal(emptyRes.isError, undefined);
    assert.equal((emptyRes.details as IdeasToolResultDetails).total, 0);
    assert.match((emptyRes.content[0] as { text: string }).text, /No ideas found/);

    const addRes = await tool.execute(
      "c2",
      { action: "add", text: "Support entry renderers", tags: ["pi-1-0", "tui"] },
      undefined,
      undefined,
      ctx,
    );
    assert.equal(addRes.isError, undefined);
    const added = addRes.details as IdeasToolResultDetails;
    assert.equal(added.ok, true);
    assert.ok(added.item);
    assert.equal(added.item.reviewStatus, "idea");
    assert.deepEqual(added.item.tags, ["pi-1-0", "tui"]);
    assert.equal(mutateCount, 1);

    const steerItem = store.add({
      text: "Not an idea",
      source: { cwd: "/tmp/project-a" },
      target: { kind: "project", cwd: "/tmp/project-a" },
      intent: "steer",
    });

    const listRes = await tool.execute("c3", { action: "list" }, undefined, undefined, ctx);
    assert.equal((listRes.details as IdeasToolResultDetails).total, 1);

    const updRes = await tool.execute(
      "c4",
      { action: "update_status", id: added.item.id.slice(0, 4), reviewStatus: "in-progress" },
      undefined,
      undefined,
      ctx,
    );
    assert.equal(updRes.isError, undefined);
    assert.equal((updRes.details as IdeasToolResultDetails).item?.reviewStatus, "in-progress");
    assert.equal(mutateCount, 2);

    const filtered = await tool.execute("c5", { action: "list", reviewStatus: "in-progress" }, undefined, undefined, ctx);
    assert.equal((filtered.details as IdeasToolResultDetails).total, 1);

    assert.equal((await tool.execute("c6", { action: "delete" }, undefined, undefined, ctx)).isError, true);
    assert.equal((await tool.execute("c7", { action: "add", text: "   " }, undefined, undefined, ctx)).isError, true);
    assert.equal(
      (await tool.execute("c8", { action: "update_status", id: added.item.id, reviewStatus: "archived" }, undefined, undefined, ctx)).isError,
      true,
    );
    assert.equal(
      (await tool.execute("c9", { action: "update_status", id: steerItem.id, reviewStatus: "done" }, undefined, undefined, ctx)).isError,
      true,
    );
    assert.equal(
      (await tool.execute("c10", { action: "update_status", id: "deadbeef", reviewStatus: "done" }, undefined, undefined, ctx)).isError,
      true,
    );
  } finally {
    cleanup();
  }
});

test("registerEntryRenderers respects host feature detection and registers all 3 types", () => {
  assert.equal(registerEntryRenderers({}), false);
  assert.equal(registerEntryRenderers(undefined), false);

  const registered = new Map<string, unknown>();
  const host = {
    registerEntryRenderer: (customType: string, renderer: unknown) => {
      registered.set(customType, renderer);
    },
  } as unknown as ExtensionAPI;

  assert.equal(registerEntryRenderers(host), true);
  assert.deepEqual(
    [...registered.keys()].sort(),
    [WISHCRAFT_BASH_ENTRY_TYPE, WISHCRAFT_IDEA_ENTRY_TYPE, WISHCRAFT_REPAIR_ENTRY_TYPE].sort(),
  );
});

test("entry renderers format idea, repair, and bash entries in compact and expanded modes", () => {
  const theme = makeMockTheme();

  const ideaEntry = makeCustomEntry(WISHCRAFT_IDEA_ENTRY_TYPE, {
    id: "abcd1234",
    text: "Add keyboard navigation to deck",
    reviewStatus: "in-progress",
    tags: ["ux", "deck"],
    target: "project",
  });
  const ideaCompact = renderIdeaEntry(ideaEntry, { expanded: false }, theme).render(80);
  assert.equal(ideaCompact.length, 1);
  assert.match(ideaCompact[0]!, /\[idea\] \[in-progress\] #abcd1234 Add keyboard navigation/);
  const ideaExpanded = renderIdeaEntry(ideaEntry, { expanded: true }, theme).render(120);
  assert.equal(ideaExpanded.length, 2);
  assert.match(ideaExpanded[1]!, /#ux, #deck/);
  assert.match(ideaExpanded[1]!, /target: project/);
  assert.ok(
    ideaExpanded[1]!.includes(new Date(ideaEntry.timestamp).toLocaleString()),
    "expanded idea entry should render localized timestamp",
  );

  const repairEntry = makeCustomEntry(WISHCRAFT_REPAIR_ENTRY_TYPE, {
    tool: "read",
    repairs: ["null-for-optional: limit", "path-alias: filePath -> path"],
    detail: "normalized before execution",
  });
  const repairCompact = renderRepairEntry(repairEntry, { expanded: false }, theme).render(80);
  assert.equal(repairCompact.length, 1);
  assert.match(repairCompact[0]!, /\[repair\] read — 2 input repairs applied/);
  const repairExpanded = renderRepairEntry(repairEntry, { expanded: true }, theme).render(80);
  assert.equal(repairExpanded.length, 4);
  assert.match(repairExpanded[1]!, /null-for-optional: limit/);

  const bashEntry = makeCustomEntry(WISHCRAFT_BASH_ENTRY_TYPE, {
    command: "git status --short",
    exitCode: 0,
    durationMs: 42,
    cwd: "/repo/pi-wishcraft",
    outputPreview: "M src/extension/session/activate.ts\n?? tests/pi-1-0-integrations.test.ts",
  });
  const bashCompact = renderBashEntry(bashEntry, { expanded: false }, theme).render(80);
  assert.equal(bashCompact.length, 1);
  assert.match(bashCompact[0]!, /\[bash\] ok 42ms git status --short/);
  const bashExpanded = renderBashEntry(bashEntry, { expanded: true }, theme).render(80);
  assert.equal(bashExpanded.length, 4);
  assert.match(bashExpanded[1]!, /cwd: \/repo\/pi-wishcraft/);

  const narrowLines = renderIdeaEntry(ideaEntry, { expanded: false }, theme).render(20);
  assert.ok(visibleWidth(narrowLines[0]!) <= 20);
  const emptyBash = renderBashEntry(makeCustomEntry(WISHCRAFT_BASH_ENTRY_TYPE, undefined), { expanded: true }, theme).render(40);
  assert.equal(emptyBash.length, 1);
  assert.match(emptyBash[0]!, /\[bash\] \(command\)/);
});

test("entry renderers normalize multiline headers and strip terminal escape sequences", () => {
  const theme = makeMockTheme();

  const multilineIdea = makeCustomEntry(WISHCRAFT_IDEA_ENTRY_TYPE, {
    id: "ef56",
    text: "First line\nSecond line\r\n\tThird line",
    reviewStatus: "idea",
  });
  const ideaLines = renderIdeaEntry(multilineIdea, { expanded: false }, theme).render(120);
  assert.equal(ideaLines.length, 1);
  assert.ok(!/[\r\n]/.test(ideaLines[0]!));
  assert.match(ideaLines[0]!, /First line Second line Third line/);

  const dangerousBash = makeCustomEntry(WISHCRAFT_BASH_ENTRY_TYPE, {
    command: "echo hi &&\n  printf 'done'",
    exitCode: 0,
    outputPreview: "\x1b[31mred\x1b[0m\n\x1b]0;pwned title\x07clean\x07line",
  });
  const bashLines = renderBashEntry(dangerousBash, { expanded: true }, theme).render(120);
  assert.equal(bashLines.length, 3);
  assert.ok(!/[\r\n]/.test(bashLines[0]!));
  assert.match(bashLines[0]!, /echo hi && printf 'done'/);
  assert.equal(bashLines[1], "  red");
  assert.equal(bashLines[2], "  cleanline");
  for (const line of bashLines) {
    assert.ok(!/[\x00-\x1f\x7f-\x9f]/.test(line), "rendered line must not contain control characters");
  }
});
