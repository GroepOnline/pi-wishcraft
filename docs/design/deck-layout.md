# Deck Layout & Interactive Route Architecture

## Overview

The **Wishcraft Deck** (`Alt+P` / `/wishcraft`) is the central control surface for the agent operator. It replaces fragmented menus with a cohesive, keyboard-first modal overlay built inside `ctx.ui.custom`.

---

## The Continuous Surface Design

Unlike cheap TUIs that stack boxes inside boxes with conflicting borders, the Deck utilizes a **single continuous outer frame** partitioned into an ambient header, the active route viewport, and a contextual footer.

```
╭──────────────────────────────────────────────────────────────────────────────────────────────────╮
│ ◈ GPT-5.6 · main · context 47% · STREAMING                                                       │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│○ NAVIGATION      ◉ ACTIVE ROUTE: HOME                                   ACTIVITY ──────────────  │
│◉ Home                                                                   ◆ read_file              │
│◇ Signal          CURRENT SESSION ────────────────────────────────────── · grep_pattern           │
│◇ Skills 27       context   47% ████████░░░░░░░░ 94k / 200k                                       │
│◇ Ideas 3         base      Lanternwake · ember-relay · full             SKILLS ────────────────  │
│◇ Guardrails                                                             ✓ 25 healthy             │
│◇ Shell           RIGHT NOW ──────────────────────────────────────────── ! 2 warnings             │
│◇ Ports           ideas     3 · queue 1                                                           │
│◇ Usage           bash      off · policy on (3)                          GUARDRAILS ────────────  │
│                  shell     bash                                         policy on · 3 rules      │
│◇ Appearance                                                                                      │
│◇ Motion          NEXT INTENT ──────────────────────────────────────────                          │
│◇ Shortcuts       Improve Signal motion engine                                                    │
│◇ Diagnostics                                                                                     │
│                  QUICK KEYS ───────────────────────────────────────────                          │
│                  alt+p     deck · # idea · alt+i info                                            │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│/ Search · g h Home · g s Signal · g i Ideas · ? Help · Esc Close                                 │
╰──────────────────────────────────────────────────────────────────────────────────────────────────╯
```

---

## Route Catalog & Deep Links

| Route | Deep Link Command | Purpose & Main Components |
| :--- | :--- | :--- |
| **`Home`** | `/wishcraft` / `Alt+P` | Live session overview, intent card, context bar, recent activity stream. |
| **`Signal`** | `/signal` | Visual powerline editor, lane assignments, separator picker. |
| **`Skills`** | `/skills` | Skill catalog, inline creation wizard, health diagnostics. |
| **`Skills Doctor`**| `/skills doctor` | Deep validation of skill frontmatter, descriptions, and triggers. |
| **`Ideas`** | `/ideas` | Rapid capture and organization of intent notes and future tasks. |
| **`Guardrails`** | `/guardrails` | Safety policies, denial logs, execution boundaries. |
| **`Shell`** | `/shell` | Execution environment inspect, tool binary availability. |
| **`Usage`** | `/usage` | Detailed token statistics and context window metrics. |
| **`Appearance`**| `/appearance` | Preset picker, semantic token overrides, layout density. |
| **`Motion`** | `/motion` | Motion Gallery, Composer, accessibility sensitivity sliders. |
| **`Shortcuts`** | `/shortcuts` | Keyboard navigation and jump-mode cheat sheet. |
| **`Diagnostics`**| `/diagnostics` | Terminal capabilities, color support, and encoding checks. |

---

## Navigation Ergonomics

Wishcraft combines **Posting-style jump shortcuts** with a fast **fuzzy command palette**:

1. **Global Jump Keys**:
   - `g h` $\rightarrow$ Jump to Home
   - `g s` $\rightarrow$ Jump to Skills
   - `g i` $\rightarrow$ Jump to Ideas
   - `g a` $\rightarrow$ Jump to Appearance
   - `g m` $\rightarrow$ Jump to Motion
2. **Fuzzy Search Palette (`/`)**:
   - Typing `/` anywhere in the Deck opens the instant search bar.
   - Matches routes, config keys, actions, and skills with real-time highlighted filtering.
3. **Key Hints**:
   - The footer always renders context-relevant shortcuts, eliminating the need to memorize keybindings.

---

## Craft Contract

Every route paints from the same small vocabulary in `src/extension/ui/deck/chrome.ts`,
so a new route inherits the frame's rhythm instead of inventing its own:

| Primitive | Shape | Rule |
| :--- | :--- | :--- |
| `headerLine` | `◈ model · branch · context N% · STATE` | Identity in accent, branch muted, context coloured by pressure (70/90 thresholds), live state bold accent, idle muted. |
| `sectionRule` | `LABEL ─────────` | Uppercase accent label, `borderMuted` hairline to the column edge. One per block, never a bare heading. |
| `field` | `key      value` | Muted key padded to a fixed column, value carries the tone. Alignment is what makes a column of facts readable. |
| `bar` | `████░░░░` | Fill and track share the context tone; never a rainbow. |
| `clipBody` | `… n more — ↑↓ to scroll` | Only when a body genuinely exceeds the frame; the tail is dim. |

### Column behaviour

- **Rail reserved, not racy.** The right rail is a fixed stack: ACTIVITY, ATTENTION
  (only when earned), SKILLS, GUARDRAILS, then one route-specific CONTEXT block.
  Facts already in the center (queue counts, bash state, context %) are not repeated.
- **Narrow terminals drop the rail.** Below 76 inner columns the Deck renders
  nav + body only instead of letting three columns collide.
- **Windowed lists.** Appearance, Motion, Skills and Ideas window around the cursor
  and print `… n above/below`, so the frame height never depends on data size.
- **No mid-word ellipsis where a shorter form exists.** Status badges are single
  glyphs, category columns collapse when they repeat, descriptions wrap.

### Colour roles

`accent` = identity and cursor · `text` = the value you came for · `muted` = keys and
secondary labels · `dim` = chrome · `success` / `warning` / `error` = state only.
A route that paints everything accent has no hierarchy left to spend.
