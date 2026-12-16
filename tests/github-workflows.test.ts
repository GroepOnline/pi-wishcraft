import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");

function testWorkflow() {
  return readFileSync(join(root, ".github/workflows/test.yml"), "utf8");
}

function prStateScript() {
  const workflow = testWorkflow();
  const verify = workflow.indexOf("  verify:\n");
  const marker = "          script: |\n";
  const start = workflow.indexOf(marker, verify);
  assert.notEqual(verify, -1, "test.yml must keep the required verify aggregator");
  assert.notEqual(start, -1, "verify must resolve live PR state before trusting lane evidence");
  const lines = workflow.slice(start + marker.length).split("\n");
  const script = [];
  for (const line of lines) {
    if (!line.startsWith("            ")) break;
    script.push(line.slice(12));
  }
  return script.join("\n");
}

async function runPrStateScript({
  state,
  liveHead,
  triggeredHead,
  eventName = "pull_request",
}) {
  const outputs = {};
  const warnings = [];
  const core = {
    setOutput(name, value) {
      outputs[name] = value;
    },
    warning(message) {
      warnings.push(message);
    },
  };
  const github = {
    rest: {
      pulls: {
        async get() {
          return { data: { state, head: { sha: liveHead } } };
        },
      },
    },
  };
  const context = {
    eventName,
    payload: { pull_request: { number: 1, head: { sha: triggeredHead } } },
    repo: { owner: "owner", repo: "repo" },
  };
  const AsyncFunction = Object.getPrototypeOf(async function asyncNoop() {
    // Intentionally empty prototype probe.
  }).constructor;
  await new AsyncFunction("github", "core", "context", prStateScript())(github, core, context);
  return { outputs, warnings };
}

test(".github/workflows/test.yml limits GITHUB_TOKEN to contents: read", () => {
  const workflow = testWorkflow();
  assert.match(workflow, /^permissions:\n  contents: read\n/m);
  assert.doesNotMatch(workflow, /id-token:\s*write/);
});

test("verify aggregator orders live-head admission before lane evidence", () => {
  const workflow = testWorkflow();
  const resolve = workflow.indexOf("name: Resolve live PR state");
  const reject = workflow.indexOf("name: Reject inactive or superseded PR heads before lane evidence");
  const require = workflow.indexOf("name: Require every lane green");
  assert.notEqual(resolve, -1);
  assert.notEqual(reject, -1);
  assert.notEqual(require, -1);
  assert.ok(resolve < reject && reject < require);
  assert.match(workflow, /pull-requests: read\s+# exact live-head admission/);
  assert.match(workflow, /name: Require every lane green\n        if: steps\.pr_state\.outputs\.admission == 'true'/);
});

test("verify aggregator admits only exact live open PR heads", async () => {
  const head = "a".repeat(40);
  const cases = [
    ["closed", head, head, "inactive"],
    ["open", head, head, "true"],
    ["", head, head, "error"],
    ["unknown", head, head, "error"],
    ["open", "b".repeat(40), head, "superseded"],
    ["open", "", head, "error"],
  ];
  for (const [state, liveHead, triggeredHead, expected] of cases) {
    const { outputs, warnings } = await runPrStateScript({ state, liveHead, triggeredHead });
    assert.equal(outputs.admission, expected, `${state}/${liveHead}/${triggeredHead}`);
    assert.deepEqual(warnings, []);
  }
});

test("non-pull-request verify runs remain admitted without a PR lookup", async () => {
  const head = "a".repeat(40);
  const { outputs } = await runPrStateScript({
    state: "open",
    liveHead: head,
    triggeredHead: head,
    eventName: "workflow_dispatch",
  });
  assert.equal(outputs.admission, "true");
});
