# AGENTS.md — pi-wishcraft

Global prefs & safety: `~/AGENTS.md` (`~/.agents/PLAYBOOK.md` for orchestration).
Full architecture, module index, code conventions, and QA details: `docs/agents-reference.md`.

## Project Overview

`@groeponline/pi-wishcraft` is an operator cockpit extension for the **Pi** coding agent (`@earendil-works/pi-coding-agent`), rooted at `./index.ts` (re-exporting `powerlineFooter` from `src/extension/session/activate.ts`).

## Hard Architecture Invariants

- **Central mutable hub:** `src/extension/core/state.ts` (`RuntimeState`) owns config, schedulers, and derived caches. Leaf modules consume/extend it via callbacks and never import sibling leaves directly.
- **Acyclic rendering chain:** `SegmentContext` (`src/extension/core/segment-context.ts`) -> fault-isolated `src/segments/registry.ts` -> `src/render/v2-entry.ts` + `src/render/motion-rail.ts` -> `src/render/paint.ts` / `src/render/v2-adapter.ts`.
- **Standalone package boundary:** Standalone packages must never import `src/` (enforced by `scripts/check-boundaries.mjs` and `tests/standalone-boundary-parity.test.ts`).
- **Module-size gate:** New files must stay `<= 450` lines; grandfathered files may not grow `> 10%` (`bun run file-size`).
- **Circular imports:** Zero circular imports allowed (`bun run circular`).

## Key Commands & Gates

```bash
bun install --frozen-lockfile         # install deps (frozen lockfile)
bun run typecheck                    # strict TypeScript check (no emit)
bun run lint                         # oxlint (warnings are errors)
bun run test                         # node:test suite with coverage thresholds
bun run check                        # typecheck + lint + tests
bun run circular                     # madge --circular src index.ts bash-mode queue
bun run file-size                    # module-size gate
bun run boundaries                   # leaf-edge boundary ratchet
bun run verify:package               # full npm package contract verification
```

## Runtime & Visual Preview

- Local preview server (Deck/Signal/welcome surfaces, truecolor, `?base=<preset>`): `bun run preview` (see `docs/agents-reference.md` for release flow, Docker parallel testing, and Pi/studio file index).
