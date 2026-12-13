# Automated Regression Testing & TUI Quality Strategy

## Overview

A polished terminal application requires strict regression testing across layout math, animation timelines, token calculations, and ANSI output correctness.

Wishcraft establishes a multi-tiered test strategy that verifies behavior without unstable end-to-end terminal dependencies.

---

## Testing Tiers

```
┌────────────────────────────────────────────────────────┐
│ 1. Pure Unit Tests (Fast, 100% Deterministic)         │
│    - Token color mappings                              │
│    - Preset resolution & overrides                     │
│    - Motion frame calculations                         │
│    - Event router dispatch matrices                    │
└───────────────────────────┬────────────────────────────┘
                            │
┌───────────────────────────▼────────────────────────────┐
│ 2. Layout & String Geometry Tests                      │
│    - Grapheme cluster width calculation                │
│    - Responsive breakpoint truncation                  │
│    - Box-drawing alignment & corner connections        │
└───────────────────────────┬────────────────────────────┘
                            │
┌───────────────────────────▼────────────────────────────┐
│ 3. Snapshot & Golden Master Tests                      │
│    - ANSI escape sequence validation                   │
│    - Executable render/motion golden assertions        │
│    - NO_COLOR and ASCII fallback exports               │
└────────────────────────────────────────────────────────┘
```

---

## Test Automation Invariants

1. **No Headless TUI Requirement**: Core algorithms must never instantiate `ctx.ui` or direct terminal stdout in tests. Renderers emit plain string buffers or token trees.
2. **Deterministic Time Control**: The `MotionScheduler` accepts an injected virtual clock or step function for precise, millisecond-accurate timeline assertions.
3. **Circular Dependency Prevention**: Verified automatically on every build via `bun run circular` (`madge --circular src index.ts bash-mode queue`).
4. **Strict TypeScript Checking**: `tsc --noEmit` runs under strict mode with zero implicit `any`.

---

## Golden Test Fixtures

Visual evidence is pinned in executable tests rather than loose `.snap` files:
- `tests/signal-golden.test.ts` pins the post-cutover v2 render baseline.
- `tests/motion-smoothness.test.ts` pins gallery previews and rail motion output.
- `tests/enterprise-surfaces.test.ts` runs `scripts/visual-proof.mjs` twice and requires byte-identical output. It checks Deck and Cinema headings at 56/72/80/100/120 columns, but their frame and caption assertions can match later sections. Hearth and Motion Gallery variants are checked within their own sections at each width.
- `tests/fixtures/skill-template-golden.ts` is the remaining file-backed golden fixture for built-in skill templates.
