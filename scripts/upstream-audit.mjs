#!/usr/bin/env node
/**
 * Upstream parity audit against `@earendil-works/pi-coding-agent`.
 *
 * Compares the `ExtensionAPI` surface declared in the installed upstream
 * `types.d.ts` against actual usage in `src/` and `index.ts`.
 * Exits 0 by default (even if `node_modules` is absent); pass `--strict`
 * to fail if upstream types are missing, a critical API is unavailable, or
 * `src/` calls a method or subscribes to an event absent upstream.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const strict = process.argv.includes("--strict");

const CRITICAL_APIS = ["on", "registerCommand", "registerShortcut", "sendUserMessage"];
const TRACKED_SURFACES = [
  { name: "registerTool", pattern: /\bpi\.registerTool\s*\(/ },
  { name: "registerEntryRenderer", pattern: /\bpi\.registerEntryRenderer\s*\(/ },
  { name: "setEditorComponent", pattern: /\bsetEditorComponent\s*\(/ },
  { name: "theme", pattern: /\btheme\b/ },
  { name: "settings", pattern: /\b(getSettings|getSettingsPath|readSettingsFile)\s*\(/ },
];

function readJson(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function collectSourceFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(full, out);
    } else if (entry.isFile() && extname(entry.name) === ".ts") {
      out.push(full);
    }
  }
  return out;
}

function parseExtensionApiSurface(dtsContent) {
  const startIdx = dtsContent.indexOf("export interface ExtensionAPI {");
  if (startIdx === -1) return { methods: [], events: [] };

  let depth = 0;
  let endIdx = -1;
  for (let i = startIdx; i < dtsContent.length; i += 1) {
    const ch = dtsContent[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        endIdx = i;
        break;
      }
    }
  }
  if (endIdx === -1) return { methods: [], events: [] };

  const block = dtsContent.slice(startIdx, endIdx + 1);
  const methods = new Set();
  const events = new Set();

  for (const line of block.split("\n")) {
    const eventMatch = line.match(/^\s+on\(event:\s*"([^"]+)"/);
    if (eventMatch) {
      methods.add("on");
      events.add(eventMatch[1]);
      continue;
    }
    const memberMatch = line.match(/^\s{4}([a-zA-Z0-9_]+)\s*(?:<|\(|:)/);
    if (memberMatch) {
      methods.add(memberMatch[1]);
    }
  }
  return { methods: [...methods].sort(), events: [...events].sort() };
}

function scanLocalUsage() {
  const files = collectSourceFiles(join(root, "src"));
  const rootIndex = join(root, "index.ts");
  if (existsSync(rootIndex)) files.push(rootIndex);

  const usedMethods = new Map();
  const usedEvents = new Set();
  const surfaceHits = new Map(TRACKED_SURFACES.map((surface) => [surface.name, 0]));

  for (const file of files) {
    const content = readFileSync(file, "utf8");
    for (const match of content.matchAll(/\bpi\.([a-zA-Z0-9_]+)\s*\(/g)) {
      const name = match[1];
      usedMethods.set(name, (usedMethods.get(name) ?? 0) + 1);
    }
    for (const match of content.matchAll(/\bpi\.on\(\s*["']([^"']+)["']/g)) {
      usedEvents.add(match[1]);
    }
    for (const surface of TRACKED_SURFACES) {
      if (surface.pattern.test(content)) {
        surfaceHits.set(surface.name, (surfaceHits.get(surface.name) ?? 0) + 1);
      }
    }
  }

  return { fileCount: files.length, usedMethods, usedEvents: [...usedEvents].sort(), surfaceHits };
}

function main() {
  const pkg = readJson(join(root, "package.json"));
  const upstreamPkgPath = join(
    root,
    "node_modules",
    "@earendil-works",
    "pi-coding-agent",
    "package.json",
  );
  const typesPath = join(
    root,
    "node_modules",
    "@earendil-works",
    "pi-coding-agent",
    "dist",
    "core",
    "extensions",
    "types.d.ts",
  );

  const declared = pkg?.devDependencies?.["@earendil-works/pi-coding-agent"] ?? "(undeclared)";
  const installed = readJson(upstreamPkgPath)?.version ?? "(not installed)";
  const usage = scanLocalUsage();

  console.log("Upstream Parity Audit (@earendil-works/pi-coding-agent)");
  console.log(`  package: ${pkg?.name ?? "unknown"}@${pkg?.version ?? "unknown"}`);
  console.log(`  upstream declared: ${declared} | installed: ${installed}`);
  console.log(`  scanned files: ${usage.fileCount}`);

  if (!existsSync(typesPath)) {
    console.log(
      "  status: skipped upstream ExtensionAPI diff (node_modules types.d.ts not present)",
    );
    if (strict) {
      console.error("Strict mode failed: upstream types.d.ts not found.");
      process.exit(1);
    }
    return;
  }

  const surface = parseExtensionApiSurface(readFileSync(typesPath, "utf8"));
  const upstreamMethodSet = new Set(surface.methods);
  const upstreamEventSet = new Set(surface.events);
  const usedMethodNames = [...usage.usedMethods.keys()].sort();
  const missingCritical = CRITICAL_APIS.filter((api) => !upstreamMethodSet.has(api));
  const unknownUsed = usedMethodNames.filter((api) => !upstreamMethodSet.has(api));
  const unknownEvents = usage.usedEvents.filter((event) => !upstreamEventSet.has(event));
  const unusedMethods = surface.methods.filter((api) => !usage.usedMethods.has(api));

  console.log(
    `  ExtensionAPI methods: ${usedMethodNames.length} used / ${surface.methods.length} available`,
  );
  console.log(`  used methods: ${usedMethodNames.join(", ") || "(none)"}`);
  console.log(
    `  events: ${usage.usedEvents.length} used / ${surface.events.length} available`,
  );
  console.log(
    `  tracked surfaces: ${[...usage.surfaceHits.entries()]
      .map(([name, count]) => `${name}=${count}`)
      .join(", ")}`,
  );
  console.log(`  unused ExtensionAPI methods (${unusedMethods.length}): ${unusedMethods.join(", ")}`);

  if (missingCritical.length > 0 || unknownUsed.length > 0 || unknownEvents.length > 0) {
    if (missingCritical.length > 0) {
      console.error(`  missing critical upstream APIs: ${missingCritical.join(", ")}`);
    }
    if (unknownUsed.length > 0) {
      console.error(`  src calls absent from upstream ExtensionAPI: ${unknownUsed.join(", ")}`);
    }
    if (unknownEvents.length > 0) {
      console.error(`  src events absent from upstream ExtensionAPI: ${unknownEvents.join(", ")}`);
    }
    if (strict) {
      process.exit(1);
    }
  } else {
    console.log(
      "  parity status: OK (all critical and used ExtensionAPI methods and events present)",
    );
  }
}

main();
