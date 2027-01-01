"""Offline contract for the published npm package preview build context."""

import json
from pathlib import Path
import shlex
import unittest


ROOT = Path(__file__).resolve().parents[1]
IGNORE = ROOT / "preview/Dockerfile.dockerignore"
DOCKERFILE = ROOT / "preview/Dockerfile"
LOCAL_DENY = [
    "**/.git",
    "**/.env",
    "**/.env.*",
    "**/.ssh",
    "**/*.pem",
    "**/*.key",
    "**/*.p12",
    "**/*.pfx",
    "**/credentials.json",
    "**/secrets.json",
    "**/auth.json",
    "**/tokens.json",
    "**/node_modules",
    "**/.venv",
    "**/__pycache__",
    "**/.ruff_cache",
    "**/.pytest_cache",
    "**/.cache",
    "**/*.log",
    "**/*.tgz",
]


def expected_rules(manifest):
    rules = ["**", "!.gitignore", "!LICENSE", "!bun.lock"]
    parents = set()
    negatives = []
    for path in manifest["files"]:
        if path.startswith("!"):
            negatives.append(path[1:])
            continue
        if "/" in path:
            parent = path.split("/", 1)[0]
            if parent not in parents:
                rules.extend([f"!{parent}", f"{parent}/**"])
                parents.add(parent)
        rules.append(f"!{path}")
    return rules + ["!preview", "preview/**", "!preview/smoke.sh"] + negatives + LOCAL_DENY


def context_contract(manifest, dockerfile, ignore):
    if any(key in manifest["scripts"] for key in ("prepare", "prepack", "postpack")):
        raise ValueError("review context for newly introduced npm pack lifecycle inputs")
    local_copy = []
    for line in dockerfile.splitlines():
        words = line.split(maxsplit=1)
        if words and words[0].lower() in ("copy", "add"):
            parts = shlex.split(line)
            if not any(p.startswith("--from=") for p in parts):
                local_copy.append(parts[1:])
    if local_copy != [
        ["package.json", "bun.lock", "./"], [".", "."],
        ["preview/smoke.sh", "./smoke.sh"],
    ]:
        raise ValueError("review context for changed local build inputs")
    rules = [line.strip() for line in ignore.splitlines()
             if line.strip() and not line.startswith("#")]
    if rules != expected_rules(manifest):
        raise ValueError("context must match package files and packaging inputs")


class PreviewContextTests(unittest.TestCase):
    def setUp(self):
        self.manifest = json.loads((ROOT / "package.json").read_text())
        self.dockerfile = DOCKERFILE.read_text()
        self.ignore = IGNORE.read_text() if IGNORE.exists() else ""

    def test_exact_repository_contract(self):
        context_contract(self.manifest, self.dockerfile, self.ignore)

    def test_missing_lock_or_package_rule_fails(self):
        for line in ("!bun.lock", "!src/**/*.ts"):
            with self.subTest(line=line), self.assertRaises(ValueError):
                context_contract(self.manifest, self.dockerfile,
                                 self.ignore.replace(f"{line}\n", ""))

    def test_parent_reopen_without_deny_fails(self):
        with self.assertRaises(ValueError):
            context_contract(self.manifest, self.dockerfile,
                             self.ignore.replace("docs/**\n", ""))

    def test_rejects_secret_reinclude_and_new_copy(self):
        with self.assertRaises(ValueError):
            context_contract(self.manifest, self.dockerfile,
                             self.ignore + "!src/.env\n")
        with self.assertRaises(ValueError):
            context_contract(self.manifest, self.dockerfile + "\nCOPY tests/ ./tests/\n",
                             self.ignore)

    def test_copy_and_add_use_dockerfile_whitespace(self):
        for instruction in ("COPY\ttests/ ./tests/", "add\ttests/ ./tests/"):
            with self.subTest(instruction=instruction), self.assertRaises(ValueError):
                context_contract(self.manifest, f"{self.dockerfile}\n{instruction}\n",
                                 self.ignore)
        context_contract(self.manifest, self.dockerfile.replace("COPY ", "COPY\t"),
                         self.ignore)

    def test_new_prepare_requires_review(self):
        self.manifest["scripts"]["prepare"] = "node scripts/prepare.mjs"
        with self.assertRaises(ValueError):
            context_contract(self.manifest, self.dockerfile, self.ignore)


if __name__ == "__main__":
    unittest.main()
