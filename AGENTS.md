# AGENTS.md — pi-wishcraft

Global prefs & safety: `~/AGENTS.md` (`~/.agents/PLAYBOOK.md` for orchestration).
Full architecture, module index, code conventions, and QA details: `docs/agents-reference.md`.

## Project Overview

`@groeponline/pi-wishcraft` is an operator cockpit extension for the **Pi** coding agent (`@earendil-works/pi-coding-agent`), rooted at `./index.ts` (re-exporting `powerlineFooter` from `src/extension/session/activate.ts`).

## Hard Architecture Invariants

- **Central mutable hub:** `src/extension/core/state.ts` (`RuntimeState`) owns config, schedulers, and derived caches. Leaf modules consume/extend it via callbacks and never import sibling leaves directly.
- **Acyclic rendering chain:** `SegmentContext` (`src/extension/core/segment-context.ts`) -> fault-isolated `src/segments/registry.ts` -> `src/render/v2-entry.ts` + `src/render/motion-rail.ts` -> `src/render/paint.ts` / `src/render/v2-adapter.ts`.
- **Standalone package boundary:** Standalone packages must never import `src/` (enforced by `scripts/check-boundaries.mjs` and `tests/standalone-boundary-parity.test.ts`).
- **Module-size gate:** New files must stay `<= 450` lines; grandfathered files may not grow `> 10%` (`npm run check:size`).
- **Circular imports:** Zero circular imports allowed (`npm run check:circular`).

## Key Commands & Gates

```bash
npm ci                               # install deps (frozen lockfile)
npm run typecheck                    # strict TypeScript check (no emit)
npm run lint                         # oxlint (warnings are errors)
npm test                             # node:test suite with coverage thresholds
npm run check                        # typecheck + lint + tests
npm run check:circular               # madge --circular src index.ts bash-mode queue
npm run check:size                   # module-size gate
npm run check:boundaries             # leaf-edge boundary audit
npm run verify:package               # full npm package contract verification
```

## Runtime & Visual Preview

- Local preview server (Deck/Signal/welcome surfaces, truecolor, `?base=<preset>`): `npm run preview` (see `docs/agents-reference.md` for release flow, Docker parallel testing, and Pi/studio file index).
