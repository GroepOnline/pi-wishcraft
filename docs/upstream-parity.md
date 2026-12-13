# Upstream Parity — `@earendil-works/pi-coding-agent`

`@groeponline/pi-wishcraft` tracks upstream `@earendil-works/pi-coding-agent` (currently **v1.5.0** in `devDependencies`, with `peerDependencies` kept at `"*"` so host Pi upgrades do not fail installation).

## Version & Dependency Policy

- **`peerDependencies`:** `@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`, and `@earendil-works/pi-ai` are declared as `"*"` so any compatible Pi host runtime can load Wishcraft without peer conflicts.
- **`devDependencies`:** Declared as `^1.5.0` and resolved to `1.5.0` in `bun.lock` for deterministic TypeScript type-checking (`tsc --noEmit`) and local parity audits.
- **No silent Pi core rewrites:** Wishcraft only integrates through documented `ExtensionAPI`, `ExtensionContext.ui`, and settings surfaces.

## Covered Upstream Surfaces

| Surface | Upstream API | Status | Wishcraft Entry Points |
| --- | --- | --- | --- |
| Lifecycle & hooks | `ExtensionAPI.on(...)` | Adopted | `src/extension/session/activate.ts`, `src/extension/hooks/index.ts`, `src/extension/hooks/policy-engine.ts`, `src/extension/hooks/policy-config.ts` |
| Slash commands | `ExtensionAPI.registerCommand` | Adopted | `src/extension/commands/commands.ts`, `queue-commands.ts`, `vibe-command.ts` |
| Keyboard shortcuts | `ExtensionAPI.registerShortcut` | Adopted | `src/extension/commands/commands.ts` (`menu`, `info`, configurable bindings) |
| Prompt delivery | `ExtensionAPI.sendUserMessage` | Adopted | `src/extension/queue/queue-integration.ts` |
| LLM tools | `ExtensionAPI.registerTool` | Tracked | Deferred to opt-in recipes; Wishcraft currently operates at the TUI/operator layer |
| Transcript entry renderers | `ExtensionAPI.registerEntryRenderer` / `registerMessageRenderer` | Tracked | Monitored for custom status/mission cards in v1.5+ |
| Custom editors | `ctx.ui.setEditorComponent` | Adopted | `src/extension/ui/custom-editor.ts`, `bash-mode/editor.ts` |
| Themes & colors | `ctx.ui.theme` / Pi `Theme` tokens | Adopted | `src/theme/`, `src/config/structural-presets.ts`, `src/extension/contrib/appearance.ts` |
| Settings | Wishcraft settings JSON and registry | Adopted | `src/extension/settings/settings-io.ts`, `src/config/settings-registry.ts` |

## Parity Audit Workflow

Run the automated audit script anytime `devDependencies` are bumped or before cutting a release:

```bash
bun scripts/upstream-audit.mjs
```

For strict verification (exits non-zero if `node_modules` types are missing, a critical `ExtensionAPI` method is absent from upstream types, or any `ExtensionAPI` method or event used by `src/` is absent from upstream types). Strict mode is currently a manual/pre-release audit rather than a separate CI lane:

```bash
bun scripts/upstream-audit.mjs --strict
```

### What `scripts/upstream-audit.mjs` checks

1. Reads declared versions in `package.json` and installed versions in `node_modules/@earendil-works/pi-coding-agent/package.json`.
2. Parses `export interface ExtensionAPI` from `node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts` (gracefully reporting a warning and exiting `0` if `node_modules` is absent unless `--strict` is set).
3. Scans `src/` and `index.ts` for `pi.<method>(` calls, `pi.on("<event>"` subscriptions, and key UI/theme/settings surfaces (`setEditorComponent`, `theme`, `settings`).
4. Prints a concise summary of adopted vs. available upstream `ExtensionAPI` methods and events and flags any critical API or event drift.

### Upstream Upgrade Checklist

1. Bump `@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent`, and `@earendil-works/pi-tui` in `package.json` and refresh `bun.lock`.
2. Run `bun scripts/upstream-audit.mjs --strict` to review newly added or changed `ExtensionAPI` methods and events.
3. Run `bun run typecheck && bun run lint && bun run test && bun run circular && bun run file-size && bun run boundaries && bun run i18n && bun run audit && bun run verify:package`.
4. Update the surface table above if newly adopted APIs (such as `registerTool` or `registerEntryRenderer`) enter `src/`.
