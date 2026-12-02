import test from "node:test";
import assert from "node:assert/strict";
import {
  createSecretEchoGuard,
  promptsForSecret,
  redactCommand,
  redactSecrets,
} from "../bash-mode/redact.ts";
import { BashTranscriptStore } from "../bash-mode/transcript.ts";
import { DEFAULT_BASH_MODE_SETTINGS } from "../src/extension/core/constants.ts";

/**
 * Privacy by default for shell output and history.
 *
 * The transcript is a file that outlives the session and gets pasted into
 * issues, so the bytes it keeps must already be safe. Two mechanisms:
 * shape-based masking (a GitHub token is a token wherever it appears) and the
 * echo guard (after a secret prompt, the next line *is* the secret).
 *
 * Over-redaction is the accepted direction; the guard stops at one line because
 * masking everything after a `sudo` prompt destroys legitimate output and a
 * guard that hides too much gets switched off.
 */

function store(): BashTranscriptStore {
  return new BashTranscriptStore(DEFAULT_BASH_MODE_SETTINGS);
}

test("known credential shapes are masked, keeping their label", () => {
  const cases: Array<[string, string]> = [
    ["export GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789", "export GITHUB_TOKEN=***"],
    ['curl -H "Authorization: Bearer abcdef1234567890" https://x', 'curl -H "Authorization: Bearer ***" https://x'],
    ["postgres://joep:hunter2@localhost/db", "postgres://joep:***@localhost/db"],
    ["docker login --password=hunter2", "docker login --password=***"],
    ['DB_PASSWORD="hunter2"', 'DB_PASSWORD="***"'],
    ["pushing with sk-proj-abcdefghijklmnopqrst", "pushing with sk-***"],
    ["aws key AKIAIOSFODNN7EXAMPLE leaked", "aws key AKIA*** leaked"],
    ["nothing secret here", "nothing secret here"],
  ];
  for (const [input, expected] of cases) {
    assert.equal(redactSecrets(input), expected, input);
  }
});

test("a private key block keeps its delimiters and loses its body", () => {
  const block = ["-----BEGIN RSA PRIVATE KEY-----", "MIIEowIBAAKCAQEA1234", "-----END RSA PRIVATE KEY-----"].join("\n");
  assert.equal(redactSecrets(block), "-----BEGIN RSA PRIVATE KEY-----\n***\n-----END RSA PRIVATE KEY-----");
});

test("redaction is idempotent", () => {
  const once = redactSecrets("token=ghp_abcdefghijklmnopqrstuvwxyz0123456789");
  assert.equal(redactSecrets(once), once);
});

test("secret prompts are recognised without flagging prose about passwords", () => {
  for (const prompt of ["Password: ", "[sudo] password for joep:", "Enter passphrase:", "API key: "]) {
    assert.equal(promptsForSecret(prompt), true, prompt);
  }
  for (const prose of ["the password policy is documented", "Reading package lists..."]) {
    assert.equal(promptsForSecret(prose), false, prose);
  }
});

test("the echo guard masks exactly the line after a secret prompt", () => {
  const guard = createSecretEchoGuard();
  assert.equal(guard.transform("$ sudo apt install foo"), "$ sudo apt install foo");
  assert.equal(guard.active, false);
  assert.equal(guard.transform("[sudo] password for joep:"), "[sudo] password for joep:");
  assert.equal(guard.active, true, "the prompt arms the guard");
  assert.equal(guard.transform("hunter2"), "[redacted]");
  assert.equal(guard.active, false, "one echo line, then back to normal");
  assert.equal(guard.transform("Reading package lists..."), "Reading package lists...");
});

test("a blank line after a prompt does not consume the echo window", () => {
  const guard = createSecretEchoGuard();
  guard.transform("Password:");
  assert.equal(guard.transform(""), "");
  assert.equal(guard.active, true);
  assert.equal(guard.transform("hunter2"), "[redacted]");
});

test("the transcript store never keeps a secret echo", () => {
  const transcript = store();
  const command = transcript.startCommand("cmd-1", "sudo cat /etc/shadow", "/tmp");
  void command;
  transcript.appendOutput("cmd-1", "Password:\n");
  transcript.appendOutput("cmd-1", "hunter2\n");
  transcript.appendOutput("cmd-1", "root:x:0:0\n");

  const snapshot = transcript.getSnapshot();
  const lines = snapshot.commands.flatMap((entry) => entry.output);
  assert.ok(!lines.some((line) => line.includes("hunter2")), lines.join(" | "));
  assert.ok(lines.some((line) => line.includes("[redacted]")), lines.join(" | "));
  assert.ok(lines.some((line) => line.includes("root:x:0:0")), "legitimate output survives");
});

test("the transcript store masks credentials in ordinary output", () => {
  const transcript = store();
  transcript.startCommand("cmd-1", "env", "/tmp");
  transcript.appendOutput("cmd-1", "GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789\n");
  const lines = transcript.getSnapshot().commands.flatMap((entry) => entry.output);
  assert.ok(!lines.some((line) => line.includes("ghp_abcdefghijklmnopqrstuvwxyz0123456789")), lines.join(" | "));
});

test("a new command gets a clean echo window", () => {
  const transcript = store();
  transcript.startCommand("cmd-1", "sudo true", "/tmp");
  transcript.appendOutput("cmd-1", "Password:\n");
  transcript.finishCommand("cmd-1", 1);
  transcript.startCommand("cmd-2", "echo hi", "/tmp");
  transcript.appendOutput("cmd-2", "hi\n");
  const lines =
    transcript.getSnapshot().commands.find((entry) => entry.id === "cmd-2")?.output ?? [];
  // compactLines keeps a trailing empty line for a chunk that ends with a
  // newline; the assertion is about the content, not the framing.
  assert.deepEqual(lines.filter((line) => line !== ""), ["hi"], "the previous prompt must not mask this command");
});

test("a typed command is redacted before it reaches history", () => {
  assert.equal(
    redactCommand("psql postgres://joep:hunter2@db/prod"),
    "psql postgres://joep:***@db/prod",
  );
});
