import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  discoverLoadedCounts,
  getRecentSessions,
  WelcomeComponent,
  WelcomeHeader,
} from "../src/welcome/index.ts";

const indexSource = readFileSync(
  new URL("../src/extension/welcome/welcome-integration.ts", import.meta.url),
  "utf8",
);

test("discoverLoadedCounts ignores dangling skill symlinks", () => {
  const root = mkdtempSync(join(tmpdir(), "powerline-welcome-"));
  const home = join(root, "home");
  const project = join(root, "project");
  const skillsDir = join(home, ".pi", "agent", "skills");
  const originalHome = process.env.HOME;
  const originalAgentDir = process.env.PI_CODING_AGENT_DIR;
  const originalCwd = process.cwd();
  const originalDebug = console.debug;
  const debugCalls: unknown[][] = [];

  mkdirSync(join(skillsDir, "valid-skill"), { recursive: true });
  mkdirSync(project, { recursive: true });
  writeFileSync(join(skillsDir, "valid-skill", "SKILL.md"), "# Valid skill\n");
  symlinkSync(
    join(root, "missing-skill"),
    join(skillsDir, "pi-intercom"),
    "dir",
  );

  console.debug = (...args: unknown[]) => {
    debugCalls.push(args);
  };

  try {
    process.env.HOME = home;
    delete process.env.PI_CODING_AGENT_DIR;
    process.chdir(project);

    assert.equal(discoverLoadedCounts().skills, 1);
    assert.deepEqual(debugCalls, []);
  } finally {
    console.debug = originalDebug;
    process.chdir(originalCwd);
    if (originalHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = originalHome;
    }
    if (originalAgentDir === undefined) {
      delete process.env.PI_CODING_AGENT_DIR;
    } else {
      process.env.PI_CODING_AGENT_DIR = originalAgentDir;
    }
    rmSync(root, { recursive: true, force: true });
  }
});

function withTemporaryHome(run: (home: string) => void): void {
  const home = mkdtempSync(join(tmpdir(), "powerline-welcome-home-"));
  const originalHome = process.env.HOME;
  const originalAgentDir = process.env.PI_CODING_AGENT_DIR;

  try {
    process.env.HOME = home;
    delete process.env.PI_CODING_AGENT_DIR;
    run(home);
  } finally {
    if (originalHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = originalHome;
    }
    if (originalAgentDir === undefined) {
      delete process.env.PI_CODING_AGENT_DIR;
    } else {
      process.env.PI_CODING_AGENT_DIR = originalAgentDir;
    }
    rmSync(home, { recursive: true, force: true });
  }
}

test("welcome renders the initial system prompt token estimate", () => {
  const counts = {
    contextFiles: 1,
    extensions: 1,
    skills: 1,
    promptTemplates: 1,
  };
  const rendered = new WelcomeHeader("Model", "Provider", [], counts, 1900)
    .render(96)
    .join("\n")
    .replace(/\x1b\[[0-9;]*m/g, "");
  const withoutEstimate = [undefined, 0, Number.NaN].map((tokens) =>
    new WelcomeHeader("Model", "Provider", [], counts, tokens)
      .render(96)
      .join("\n")
      .replace(/\x1b\[[0-9;]*m/g, ""),
  );

  assert.match(rendered, /≈ 1\.9k startup tokens/);
  for (const output of withoutEstimate) {
    assert.doesNotMatch(output, /startup tokens/);
  }
  assert.match(
    indexSource,
    /new WelcomeHeader\(\s*modelName,\s*providerName,\s*recentSessions,\s*loadedCounts,\s*initialContextTokens,\s*queueCount,\s*hasStash,\s*whatsNew,\s*nextIdeaText,\s*\)/,
  );

  const overlayStart = indexSource.indexOf("export function setupWelcomeOverlay(");
  const delayStart = indexSource.indexOf("setTimeout(() => {", overlayStart);
  const activityGuardStart = indexSource.indexOf(
    "if (hasActivity) {",
    delayStart,
  );
  const estimateStart = indexSource.indexOf(
    "const initialContextTokens = estimateInitialContextTokens(ctx);",
    overlayStart,
  );
  const componentStart = indexSource.indexOf(
    "new WelcomeComponent(",
    overlayStart,
  );
  assert.ok(overlayStart >= 0);
  assert.ok(delayStart > overlayStart);
  assert.ok(activityGuardStart > delayStart);
  assert.ok(estimateStart > activityGuardStart);
  assert.ok(componentStart > estimateStart);
});

test("getRecentSessions prefers cwd basename from session header", () => {
  withTemporaryHome((home) => {
    const sessionsDir = join(
      home,
      ".pi",
      "agent",
      "sessions",
      "--Users-nico-dev-encoded-name--",
    );
    mkdirSync(sessionsDir, { recursive: true });
    writeFileSync(
      join(sessionsDir, "session.jsonl"),
      JSON.stringify({ cwd: "/Users/nico/dev/my-dashed-project" }) + "\n",
    );

    assert.equal(getRecentSessions(1)[0]?.name, "my-dashed-project");
  });
});

test("getRecentSessions falls back to encoded directory when header cwd is unusable", () => {
  withTemporaryHome((home) => {
    const root = join(home, ".pi", "agent", "sessions");
    const cases = [
      ["invalid-json", "not-json\n"],
      ["missing-cwd", JSON.stringify({ type: "session" }) + "\n"],
      ["non-string-cwd", JSON.stringify({ cwd: 123 }) + "\n"],
    ];

    for (const [name, content] of cases) {
      const sessionsDir = join(root, `--Users-nico-dev-${name}--`);
      mkdirSync(sessionsDir, { recursive: true });
      writeFileSync(join(sessionsDir, "session.jsonl"), content);
    }

    const names = getRecentSessions(10).map((session) => session.name);
    assert.ok(names.includes("json"));
    assert.ok(names.includes("cwd"));
  });
});

test("welcome discovery respects PI_CODING_AGENT_DIR for agent-global files", () => {
  withTemporaryHome((home) => {
    const root = mkdtempSync(join(tmpdir(), "powerline-welcome-agent-dir-"));
    const project = join(root, "project");
    const agentDir = join(root, "agent-dir");
    const originalCwd = process.cwd();

    try {
      process.env.PI_CODING_AGENT_DIR = agentDir;
      mkdirSync(project, { recursive: true });
      mkdirSync(join(agentDir, "extensions", "local-ext"), { recursive: true });
      mkdirSync(join(agentDir, "skills", "skill-a"), { recursive: true });
      mkdirSync(join(agentDir, "commands"), { recursive: true });
      mkdirSync(join(home, ".pi", "agent"), { recursive: true });
      writeFileSync(join(agentDir, "AGENTS.md"), "# Agent instructions\n");
      writeFileSync(
        join(agentDir, "extensions", "local-ext", "index.ts"),
        "export default {};\n",
      );
      writeFileSync(
        join(agentDir, "skills", "skill-a", "SKILL.md"),
        "# Skill\n",
      );
      writeFileSync(join(agentDir, "commands", "hello.md"), "hello\n");
      writeFileSync(
        join(agentDir, "settings.json"),
        JSON.stringify({ packages: ["npm:pkg-one@1.0.0"] }),
      );
      writeFileSync(
        join(home, ".pi", "agent", "AGENTS.md"),
        "# Should not count\n",
      );
      process.chdir(project);

      assert.deepEqual(discoverLoadedCounts(), {
        contextFiles: 1,
        extensions: 2,
        skills: 1,
        promptTemplates: 1,
      });
    } finally {
      process.chdir(originalCwd);
      rmSync(root, { recursive: true, force: true });
    }
  });
});

test("getRecentSessions reads custom agent sessions and existing legacy sessions", () => {
  withTemporaryHome((home) => {
    const root = mkdtempSync(join(tmpdir(), "powerline-welcome-sessions-"));
    const agentDir = join(root, "agent-dir");

    try {
      process.env.PI_CODING_AGENT_DIR = agentDir;
      const customSessionDir = join(agentDir, "sessions", "--custom--");
      const legacySessionDir = join(home, ".pi", "sessions", "--legacy--");
      mkdirSync(customSessionDir, { recursive: true });
      mkdirSync(legacySessionDir, { recursive: true });
      writeFileSync(
        join(customSessionDir, "session.jsonl"),
        JSON.stringify({ cwd: "/tmp/custom-project" }) + "\n",
      );
      writeFileSync(
        join(legacySessionDir, "session.jsonl"),
        JSON.stringify({ cwd: "/tmp/legacy-project" }) + "\n",
      );

      const names = getRecentSessions(10).map((session) => session.name);
      assert.ok(names.includes("custom-project"));
      assert.ok(names.includes("legacy-project"));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

const LONG_ENTRY =
  "Bash paste-while-running (issue #72): a bracketed paste performed while a command runs is forwarded to the child stdin";

function overlayWith(entries: string[]): WelcomeComponent {
  return new WelcomeComponent("model", "provider", [], undefined, null, 0, false, entries);
}

test("welcome overlay: arrows pause the countdown and expand the selected bullet", () => {
  const welcome = overlayWith([LONG_ENTRY, "short"]);
  assert.equal(welcome.isTimerPaused(), false);
  welcome.moveSelection(1);
  assert.equal(welcome.isTimerPaused(), true);
  assert.equal(welcome.getSelectedWhatsNew(), 0);
  const plain = (lines: string[]) => lines.join("\n").replace(/\x1b\[[0-9;]*m/g, "");
  const expanded = plain(welcome.render(96));
  assert.match(expanded, /▸/);
  assert.match(expanded, /stdin/);
  assert.match(expanded, /↑\/↓/);
});

test("welcome overlay: selection wraps in both directions and ignores empty news", () => {
  const welcome = overlayWith(["a", "b", "c"]);
  welcome.moveSelection(-1);
  assert.equal(welcome.getSelectedWhatsNew(), 2);
  welcome.moveSelection(1);
  assert.equal(welcome.getSelectedWhatsNew(), 0);
  const empty = overlayWith([]);
  empty.moveSelection(1);
  assert.equal(empty.isTimerPaused(), false);
  assert.equal(empty.getSelectedWhatsNew(), null);
});

test("welcome overlay: only the animated lantern holds a continuous clock lease", () => {
  assert.match(
    indexSource,
    /const animateArt =\s*artSettings\.art === "lantern"\s*&&\s*artSettings\.animate\s*&&\s*lanternMotion;/,
  );
  assert.match(indexSource, /welcome\.setArt\(artSettings\.art, animateArt\)/);
  assert.match(indexSource, /maxMs: animateArt \? undefined : BOOT_REVEAL_MS/);
});

test("welcome overlay: countdown timers are unref'd and only non-printable keys are intercepted", () => {
  assert.match(indexSource, /interval\.unref\?\.\(\)/);
  assert.match(indexSource, /tui\.select\.up/);
  assert.match(indexSource, /data === "\\t"/);
  assert.doesNotMatch(indexSource, /data === "p"/);
});

test("welcome cockpit: Tab skips empty sections and highlights quick launch rows", () => {
  const plain = (lines: string[]) => lines.join("\n").replace(/\x1b\[[0-9;]*m/g, "");
  const welcome = new WelcomeComponent(
    "model",
    "provider",
    [{ name: "lantern-ops", timeAgo: "2h ago" }],
    undefined,
    null,
    0,
    false,
    [],
  );

  assert.equal(welcome.getFocus(), null);
  welcome.cycleSection(1);
  assert.deepEqual(welcome.getFocus(), { section: "sessions", index: 0 });
  assert.equal(welcome.isTimerPaused(), true);
  assert.match(plain(welcome.render(96)), /▸ lantern-ops/);

  welcome.cycleSection(1);
  assert.deepEqual(welcome.getFocus(), { section: "shortcuts", index: 0 });
  const launched = plain(welcome.render(96));
  assert.match(launched, /enter primes the prompt/);
  assert.match(launched, /▸# <idea>/);
});

test("welcome cockpit: Enter only primes the prompt after navigation paused the countdown", () => {
  const welcome = new WelcomeComponent(
    "model",
    "provider",
    [],
    undefined,
    null,
    0,
    false,
    ["only news"],
  );

  // Fresh overlay: Enter is a plain dismiss, nothing is primed.
  assert.equal(welcome.activate(), null);

  welcome.moveFocus(1);
  assert.deepEqual(welcome.getFocus(), { section: "news", index: 0 });
  // Enter on the news section expands a bullet instead of inserting text.
  assert.equal(welcome.activate(), null);

  welcome.cycleSection(1); // sessions is empty, lands on shortcuts
  assert.deepEqual(welcome.getFocus(), { section: "shortcuts", index: 0 });
  assert.equal(welcome.activate(), "# ");

  welcome.moveFocus(1);
  assert.equal(welcome.activate(), "/wishcraft"); // primes the Deck command without executing it
  welcome.moveFocus(1);
  assert.equal(welcome.activate(), "! ");
});

test("welcome cockpit: arrows clamp inside a section instead of wrapping", () => {
  const welcome = new WelcomeComponent(
    "model",
    "provider",
    [{ name: "a", timeAgo: "1h" }],
    undefined,
    null,
    0,
    false,
    ["x"],
  );
  welcome.cycleSection(1);
  welcome.moveFocus(-1);
  assert.deepEqual(welcome.getFocus(), { section: "sessions", index: 0 });
  welcome.moveFocus(1);
  assert.deepEqual(welcome.getFocus(), { section: "sessions", index: 0 });
});

test("renderWelcomeBox closes the frame whatever the bottom line is", async () => {
  const { renderWelcomeBox } = await import("../src/welcome/renderer.ts");
  const { visibleWidth } = await import("@earendil-works/pi-tui");
  const data = {
    modelName: "GPT-5.6",
    providerName: "openai",
    recentSessions: [{ name: "craft pass", timeAgo: "12m ago" }],
    loadedCounts: { contextFiles: 1, extensions: 1, skills: 2, promptTemplates: 0 },
    initialContextTokens: 900,
    whatsNew: ["Deck: rail tracks the route"],
    art: "normal" as const,
    animateArt: false,
  };

  for (const width of [56, 72, 80, 96]) {
    for (const bottom of ["alt+p deck · # idea", "", "x".repeat(400)]) {
      const lines = renderWelcomeBox(data, width, bottom);
      assert.ok(lines.length > 2, "box renders");
      const widths = new Set(lines.map((line) => visibleWidth(line)));
      assert.deepEqual([...widths], [width], `ragged ${width}-column box for bottom line of ${bottom.length}`);
      const plain = lines.map((line) => line.replace(/\x1b\[[0-9;]*m/g, ""));
      assert.ok(plain.at(-1)?.endsWith("╯"), "bottom-right corner closes");
      assert.ok(plain[0]?.endsWith("╮"), "top-right corner closes");
    }
  }
});

test("narrow Welcome keeps the selected scene and all rendered rows inside the frame", async () => {
  const { renderWelcomeBox } = await import("../src/welcome/renderer.ts");
  const { visibleWidth } = await import("@earendil-works/pi-tui");
  const data = {
    modelName: "Model",
    providerName: "Provider",
    recentSessions: [],
    loadedCounts: { contextFiles: 1, extensions: 1, skills: 2, promptTemplates: 0 },
    initialContextTokens: null,
    art: "meteor" as const,
    animateArt: false,
  };
  for (const width of [44, 56, 75, 76, 95, 96, 120]) {
    const rows = renderWelcomeBox(data, width, "");
    assert.ok(rows.length > 2);
    assert.ok(rows.every((row) => visibleWidth(row) === Math.min(width, 96)));
  }
  assert.match(renderWelcomeBox(data, 56, "").join("\n"), /✦/u);
  assert.match(renderWelcomeBox(data, 56, "", ["custom reveal"]).join("\n"), /custom reveal/);
});

test("ascii welcome frame is complete: ASCII box glyphs, no unicode frame leaks, uniform widths", async () => {
  const { renderWelcomeBox } = await import("../src/welcome/renderer.ts");
  const { visibleWidth } = await import("@earendil-works/pi-tui");
  const data = {
    modelName: "Model",
    providerName: "Provider",
    recentSessions: [],
    loadedCounts: { contextFiles: 1, extensions: 1, skills: 2, promptTemplates: 0 },
    initialContextTokens: null,
    art: "normal" as const,
    animateArt: false,
    ascii: true,
  };
  for (const width of [44, 56, 75, 76, 96, 120]) {
    const rows = renderWelcomeBox(data, width, " hint ");
    assert.ok(rows.length > 2);
    assert.ok(rows.every((row) => visibleWidth(row) === Math.min(width, 96)), `ragged ascii box at ${width}`);
    const plain = rows.join("\n").replace(/\x1b\[[0-9;]*m/g, "");
    assert.doesNotMatch(plain, /[\u2500-\u259f\u2800-\u28ff✦✧]/u, `unicode frame or art leak at ${width}`);
    assert.match(plain.split("\n")[0]!, /^\+-/u, "ascii top frame uses + and -");
  }
});

test("ascii welcome art never emits braille or half-block cells", async () => {
  const { renderWelcomeArt } = await import("../src/welcome/welcome-art.ts");
  for (const theme of ["lantern", "normal", "meteor"] as const) {
    const rows = renderWelcomeArt(theme, 56, { animate: false, ascii: true });
    const plain = rows.join("\n").replace(/\x1b\[[0-9;]*m/g, "");
    assert.doesNotMatch(plain, /[⣿⢸⡇▀▄⠀-⣿]/u, `${theme} leaks pixel glyphs in ascii mode`);
    assert.doesNotMatch(plain, /[✦✧╱·]/u, `${theme} leaks unicode scene glyphs in ascii mode`);
  }
});
