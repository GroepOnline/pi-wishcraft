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

The Deck has exactly the fourteen routes in `DECK_ROUTES`
(`src/extension/ui/deck/types.ts`); the jump key is what `g <key>` matches.

| Route | Jump | Deep Link | Purpose & Main Components |
| :--- | :--- | :--- | :--- |
| **`Home`** | `h` | `/wishcraft` / `Alt+P` | Session, context bar, right-now state, next intent, quick keys. |
| **`Hearth`** | `f` | `/wishcraft hearth` | Braille lantern burning with the session's throughput, sparks and edge aurora. |
| **`Signal`** | `s` | `/wishcraft signal` | Lane identity, active layout, base + motion, where to change them. |
| **`Skills`** | `k` | `/wishcraft skills` | Skill catalog with health, run counts, insert action, `n` create, `w` wizard. |
| **`Ideas`** | `i` | `/wishcraft ideas` | Idea queue with review status, `enter` cycles it, `/` filters. |
| **`Guardrails`** | `r` | `/wishcraft guardrails` | Policy state, summary, and the declarative rules by verdict. |
| **`Shell`** | `l` | `/wishcraft shell` | Sticky-bash state: running, shell, cwd, and the two entry keys. |
| **`Ports`** | `p` | `/wishcraft ports` | Listening sockets from the shared probe cache; `r` re-probes. |
| **`Usage`** | `u` | `/wishcraft usage` | Context pressure plus in / out / cache / cost for the session. |
| **`Appearance`** | `a` | `/wishcraft appearance` | Structural bases with a live Signal preview before applying. |
| **`Motion`** | `m` | `/wishcraft motion` | Motion gallery, event assignment, composer, live strip. |
| **`Cinema`** | `v` | `/wishcraft cinema` | Braille replay of the session's recorded beats; `↑↓` scrubs, `t` returns to the live edge. |
| **`Shortcuts`** | `c` | `/wishcraft shortcuts` | Every powerline binding plus the operator keys. |
| **`Diagnostics`** | `d` | `/wishcraft diagnostics` | Config provenance: which settings win, conflicts, unknown keys. |

`/skills doctor` is a command, not a route: it prints the deep skill validation
that the Skills route summarises as health. Terminal capability and encoding
checks live in `/signal doctor`, not in the Diagnostics route.

---

## Navigation Ergonomics

Wishcraft combines **Posting-style jump shortcuts** with a fast **fuzzy command palette**:

1. **Global Jump Keys** — `g` then the route's jump key: `g h` Home,
   `g s` Signal, `g k` Skills, `g i` Ideas, `g r` Guardrails, `g l` Shell,
   `g f` Hearth, `g p` Ports, `g u` Usage, `g a` Appearance, `g m` Motion,
   `g v` Cinema, `g c` Shortcuts, `g d` Diagnostics.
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
