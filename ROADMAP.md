# Roadmap — pi-wishcraft

Baseline: **v1.40.0** (`origin/main` @ `c6892a48`, npm `1.40.0`). The Extension Contract v1.4 series, Pi 1.0+ integrations and upstream parity audit, the zero-grandfathered file-size state, and the Cinema/accessibility visual-proof hardening are shipped on `main`. Historical vNext PR0–8 detail is archived in `CHANGELOG.md` and `docs/design/vnext-overview.md`; this file is the current contract.

## Release line

| Release | Theme | State | Done means | Pin |
| --- | --- | --- | --- | --- |
| **1.2** | Operator Layer | shipped | Deck, Signal 3-lane, 10 bases, gallery/composer, workbench, a11y | tag `v1.2.0` `65e62fd` |
| **1.3** | Hardening | shipped | Verify contract, 0 FPS idle, token SSOT, renderer/lifecycle, regression | `v1.3.0` → `v1.3.1` (`e79737f`) |
| **1.4** | Extension Contract | shipped | Settings registry, contribution API (Deck/Signal/appearance/motions/recipes/actions), docgen, bespoke architecture SVG | `0cdb4d8` (PR #206), `fa8911f` (PR #207) |
| **1.5** | Craft Ecosystem | **current** | `pi-missions` handoff from `/ideas`, upstream Pi parity audit, Pi-native skill install + curated recipes | active on `main` through `v1.40.0` |
| **2.0** | Stable Platform | target | Compat/deprecation policy, migrations, perf budgets, stable contribution contracts, provenance | after 1.5 ecosystem milestones |

## 1.4 — Extension Contract (shipped)

- **Settings registry & docgen (PR #206):** `src/config/settings-registry.ts` (typed defs, `SETTING_DEFAULTS`, O(1) lookup/validation), `src/contrib/registry.ts` (`contributeSettings()`), and `src/contrib/docgen.ts` (registry contract docgen).
- **Contribution API & Signal/Deck wiring (PR #206):** `src/extension/contrib/` provides fault-isolated `registerDeckRoute`, `registerSignalSource`, `registerAppearanceContribution`, `registerMotion`, and `registerRecipeOrAction` (`id` validation, deduplication, never-throw isolation).
- **Architecture & visual foundation (PRs #201–#205, #207):** Enterprise visual surfaces, customization, footer powerline polish, and the bespoke operator cockpit architecture SVG (`docs/diagrams/`).

## 1.5 — Craft Ecosystem (current)

- **Zero-dependency `pi-missions` handoff:** `Promote to pi-missions` in `/ideas` writes `.pi/missions/inbox/<slug>-<id>.md` when `.pi/missions` is present, or hands off a ready-to-run `/mission` command and Markdown brief into the editor when `pi-missions` is not installed.
- **Upstream Pi parity tracking:** `docs/upstream-parity.md` and `scripts/upstream-audit.mjs` continuously audit `@earendil-works/pi-coding-agent` (`^1.5.0`) `ExtensionAPI`, custom editor, theme, and settings surfaces.
- **Next slices:** Skill install from Pi-native dist (no parallel marketplace) and curated operator recipes built on the v1.4 contribution contract.

## 2.0 — Stable Platform (target)

- Formal compat/deprecation policy for contributed Deck routes, Signal sources, motions, and recipes.
- Config schema migrations with round-trip tests and documented performance budgets (paint hot-path, width/color matrix).
- Release provenance via required `Verify` gates (`tsc --noEmit`, `oxlint --deny-warnings`, `madge --circular`, `check-file-size`, `verify-pi-package-contract`), with docs generated from canonical contracts and no duplicate SSOTs.

## Always-on

English UI, no sync discovery in paint, no background animation when idle (0 FPS, ambient 8 FPS max vivid), no silent Pi core rewrites, policies/hooks disableable, fail closed, Verify before npm, operator-layer boundary.
