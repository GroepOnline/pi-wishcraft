# Semantic Motion Engine & Scheduler

## Architectural Invariants

1. **Centralized Dispatch**: Components never launch ad-hoc `setInterval()` loops. All rendering cadences are driven by a single `MotionScheduler`.
2. **0 FPS Idle Guarantee**: When no animations or active consumers exist, timers are torn down completely. CPU usage is strictly 0%. Ambient breathing is bounded: it leases the clock for 45s after the last activity, then releases it.
3. **Semantic Event Driven**: Animations are triggered by semantic agent lifecycle events (`streaming`, `tool.start`, `policy.deny`), not arbitrary frame tickers.
4. **Pure Function Calculations**: Motion algorithms, frame interpolations, and physics math are pure, unit-testable functions independent of the TUI renderer.

---

## Semantic Motion Events

```typescript
export type MotionEvent =
  | "idle"           // System at rest
  | "thinking"       // Agent formulating response
  | "streaming"      // Token output active
  | "tool.start"     // Invoking external tool
  | "tool.end"       // Tool execution resolved
  | "idea.capture"   // Intent/Idea logged to deck
  | "skill.insert"   // Skill inserted into editor
  | "policy.deny"    // Action blocked by guardrail
  | "repair"         // Healing or recovering from error
  | "compact"        // Context window compaction
  | "success"        // Task completed successfully
  | "warning"        // Approaching threshold/warning
  | "error";         // Exception or fatal failure
```

---

## Output Channels & Event Routing Matrix

There are six independent visual output channels:
- **`workingGlyph`**: Spinner or working status glyph in the prompt / header.
- **`signal`**: Animated track in the powerline.
- **`deckTransient`**: Ephemeral banner or toast inside the Deck overlay.
- **`panelIndicator`**: Localized progress indicator in active sub-panels.
- **`borderEmphasis`**: Transient glow or color pulse along outer frame borders.
- **`ambient`**: Subtle low-frequency breath when explicitly enabled.

```
┌───────────────┬──────────────┬──────────────┬───────────────┬─────────────────┬─────────────────┬───────────┐
│ EVENT         │ WORKING GLYPH│ SIGNAL ANIM  │ DECK TRANSIENT│ PANEL INDICATOR │ BORDER EMPHASIS │ AMBIENT   │
├───────────────┼──────────────┼──────────────┼───────────────┼─────────────────┼─────────────────┼───────────┤
│ idle          │ —            │ —            │ —             │ —               │ —               │ ● (Opt)   │
│ thinking      │ ● Pulse      │ ● Dim Sweep  │ —             │ —               │ —               │ —         │
│ streaming     │ ● Active     │ ● Hot Sweep  │ —             │ ● Token Flow    │ —               │ —         │
│ tool.start    │ ● Working    │ ● Segment Run│ —             │ ● Tool Status   │ —               │ —         │
│ tool.end      │ —            │ ● Settle     │ —             │ ● Checkmark     │ —               │ —         │
│ idea.capture  │ —            │ —            │ ● "+1 Idea"   │ —               │ —               │ —         │
│ skill.insert  │ —            │ ● Edge Jump  │ ● Toast       │ —               │ —               │ —         │
│ policy.deny   │ —            │ —            │ ● Blocked Card│ —               │ ● Error Flash   │ —         │
│ repair        │ ● Spinner    │ —            │ ● Recovery    │ ● Diagnostic    │ —               │ —         │
│ compact       │ ● Compress   │ ● Shrink Bar │ ● Compact Msg │ ● Context Bar   │ —               │ —         │
│ success       │ —            │ ● Bloom (Fin)│ ● Done Banner │ —               │ ● Success Flash │ —         │
│ warning       │ —            │ —            │ ● Warning Card│ —               │ ● Warn Flash    │ —         │
│ error         │ —            │ —            │ ● Error Modal │ —               │ ● Error Flash   │ —         │
└───────────────┴──────────────┴──────────────┴───────────────┴─────────────────┴─────────────────┴───────────┘
```

---

## Channel Cadences & Scheduler Design

Different visual elements operate at distinct frame rates to optimize visual clarity while conserving system resources:

| Channel | Target Cadence | Lifecycle |
| :--- | :--- | :--- |
| **`workingGlyph`** | authored `55–85ms`, painted at `33ms` | Active while agent processes |
| **`signal` Sweep** | `33ms` per painted frame (authored tick 55–85ms) | Active during stream / tool execution |
| **`panelIndicator`** | `120ms – 250ms` per frame | Active while sub-view is busy |
| **`borderEmphasis`** | `200ms – 400ms` total burst | Finite (1 to 3 frames) |
| **`deckTransient`** | `250ms – 500ms` total display | Finite auto-dismissing |
| **`ambient` Idle** | `250ms – 750ms` per frame | Runs only when explicitly opted-in |

### State Transition Diagram

```mermaid
stateDiagram-v2
  [*] --> Idle: Initialize
  Idle --> ActiveMotion: MotionEvent Received (streaming, tool.start)
  ActiveMotion --> ActiveMotion: Tick registered consumers (80-120ms)
  ActiveMotion --> FiniteBurst: Success / Error Event
  FiniteBurst --> Idle: Burst Complete (no consumers)
  Idle --> [*]: Dispose Scheduler (0 FPS)
```

---

## Motion Definition Schema (`MotionDef`)

Motions are defined declaratively as pure data structures:

```typescript
export interface MotionDef {
  id: string;
  name: string;
  category: "wishcraft" | "matrix" | "procedural" | "classic" | "custom";
  kind: "frames" | "generator";
  loop: "while-active" | "finite" | "ambient";
  colorRole: keyof WishcraftTokens;
  fallbackGlyph: string;

  // Discrete Frame Sequences
  frames?: string[];

  // Procedural Generator Specification
  generator?: {
    geometry: "linear" | "orbit" | "wave" | "bloom" | "liquid";
    interval: number;
    trailLength?: number;
    radius?: number;
    direction?: "forward" | "reverse" | "pingpong";
    easing?: "linear" | "sinusoidal" | "exponential";
  };
}
```

---

## Motion core: two cadences, one vocabulary

The first motion engine animated on a frame counter: every repaint advanced the
phase by one authored tick, and a 12 FPS sweep over a 22-cell rail could only
step a cell at a time. That is the difference between "there is an animation"
and "the interface moves". The current engine separates the two ideas.

### Authored tick vs paint frame

| Idea | Field | Meaning |
| --- | --- | --- |
| Authored tick | `intervalMs` | The tempo a motion was designed at. `maxTicks` counts these, so a gesture keeps its authored duration. |
| Paint frame | `frameMs` | How often the surface is redrawn. May be shorter than the tick. |
| Tick anchor | `lastTickAt` | The **ideal** wall-clock boundary of the last tick — never the (possibly late) frame time. |

The scheduler (`src/motion/scheduler.ts`) keeps authored ticks on absolute
wall-clock deadlines and schedules each paint relative to the frame that just
ran.
`onTick(tick, now, frame)` delivers the current authored tick plus the anchor;
renderers interpolate `(now − frame.lastTickAt) / frame.intervalMs`, so a 62ms
motion painted at 30 FPS moves continuously instead of stepping a whole tick.
A frame advances at most one authored tick. A stall longer than one interval is
not dropped: its overdue ticks are processed on the following paints, at most one
tick per paint, so a burst of catch-up frames is impossible by construction. The
one exception is a paint cadence deliberately slower than the tick
(`WISHCRAFT_MOTION_FPS` below the channel's authored fps): there every boundary
the paint crossed counts, because otherwise an authored 240ms sweep would
silently take twice as long.

## Signature surfaces

Four things in this system exist to be remembered rather than read. The dot
matrix, the lantern and the ember field share one primitive; the Deck frame
draws on a separate colour field.

**A dot matrix, not a character grid.** `src/render/braille-canvas.ts` exposes a
`cols x rows` cell region as an `(2*cols) x (4*rows)` bitmap: `dot()`,
`segment()` (Bresenham), a per-cell `heat` in 0..1, and `lines()`. Dots carry no
colour; cells do. That is what lets a monochrome matrix produce a gradient —
the renderer cools a whole cell by its hottest dot.

**The lantern** (`src/render/lantern3d.ts`) is a wire frame — eight ribs, a cap
ring, a handle, a base plate — rotated around its vertical axis and projected
with perspective into that matrix. Depth drives brightness (the far side of the
rotation is dimmer, which is the entire trick behind it reading as an object),
the rib that would project onto the centre line is skipped so it cannot cut
through the flame, and the flame is a wavering teardrop whose height is the
fire level. It turns a full revolution every 26 seconds.

**The fire is data.** `src/render/embers.ts` is a particle field: sparks are
born in the flame, rise with buoyancy and a curl, cool over their life, and the
spawn rate is the session's real throughput (`2/s` idle to `44/s` at full
drive). The field is deterministic in its seed and stepped on the shared clock,
so a recorded reel and a live session show the same fire, and rendering the
same instant twice gives the same pixels.

**The session becomes a film.** The Cinema route (`v` inside the Deck,
`src/extension/ui/deck/cinema-body.ts`) replays what the session actually did.
`src/session/cinema.ts` is the reel: a 600-beat ring of `{ at, kind, label,
intensity }`, kept in wall-clock order so a late beat (a tool result resolving
after the next turn started) takes its own place instead of appending at the
end. `src/signal/cinema.ts` is the only module that knows what a motion event is
worth — a `tool.start` is the brightest tool beat on the tape (`error` is the
brightest overall), a turn boundary is structural, an idle settle is the
baseline. The buffer has no clock and no IO:
the caller supplies `at`, so the same event sequence always records the same
reel.

`src/render/cinema-band.ts` projects that reel into the same braille matrix the
lantern uses: one cell column per time bucket, density spread across the band's
full dot height (its default three-row band has 24 vertical steps, not 8), and
a playhead column filled edge to edge so it reads as a solid bar in a
monochrome host. Beats in one bucket add up rather than taking the maximum —
three quick tool calls are busier than one. The band is pure in (beats, window,
width, height, playhead) and deterministic; rendering the same instant twice
gives the same pixels.

The Deck wires that matrix as an intensity layer, not as a replacement for the
causal letter row. Letters still name turn/stream/tool/idle/event and priority
states such as blocked or complete; the two-row braille band beneath the caption
carries density in 16 vertical steps while fitting the fixed body without
dropping the legend or a reel entry. Both rows share `cinemaTimeColumn`, so a
semantic marker, its density bucket, and the playhead cannot drift a cell
apart. ASCII hosts omit the braille matrix and keep the letters, caption,
legend, and reel. Reduced or static rendering needs no special fallback beyond
that: nothing in Cinema leases the clock, and the same reel renders the same
pixels.

The Deck parks the playhead on the live edge when the route opens, `↑↓` walks
the recorded beats, and `t` jumps back to the newest one. Scrubbing writes only
`state.selectedCinema`, so it cannot touch the live session or the buffer. An
empty session says so instead of drawing an empty tape. The route is static by
design: it leases no frames and costs nothing at rest, unlike the Hearth, whose
fire needs the clock.

**The frame breathes.** `src/render/aurora.ts` samples a drifting field for
every border cell of the Deck, so the window's edge carries a continuous colour
ramp (roughly 50 distinct tones along a 90-column border) that travels instead
of flashing, and pulls toward the hot end as throughput rises. It is the one
surface always in peripheral vision, which is why the frame moves with the
session and not only the rail.

The Hearth route (`f` inside the Deck, `src/extension/ui/deck/hearth-body.ts`)
is where all three meet: lantern, sparks, and a readout that says what the fire
means. It is registered as a live route, so it leases frames only while it is
open and ambient motion is allowed. Reduced, functional, or ambient-disabled policies keep a static lantern and the throughput readout without a decorative clock lease.

Cost: one screen, no timers of its own. A hearth frame is a braille grid, one
particle step per ~42ms of elapsed time, and one ANSI run per lit cell.

`targetFps` reports the design: **30** active, **8** ambient idle, **3** reduced,
**0** off. Idle ambient leases the clock for `DURATION_MS.idleSettle` (45s)
after the last activity and then releases it, so the 0 FPS resting guarantee is
true again. `WISHCRAFT_MOTION_FPS` overrides the active cadence.

### Design tokens (`src/motion/design.ts`)

| Token | Values |
| --- | --- |
| `FRAME_MS` | active 33 · calm 50 · idle 125 · reduced 333 · gallery 16 · reveal 40 |
| `DURATION_MS` | instant 90 · quick 160 · base 240 · slow 400 · settle 900 · idleSettle 45000 |
| `ease(kind, t)` | linear · sine · cubicOut · cubicInOut · quartOut · expoOut · spring |
| geometry | `phaseAt`, `triangleAt`, `pingPongAt`, `smoothstep`, `bellAt`, `wave01` |
| wake | `wakeAmplitude`, `trailForSpeed`, `headHalo`, `decayEnvelope` |

All pure in their arguments, so goldens can pin curves without a clock.

### The wake (`src/render/rail-wake.ts`, `rail-palette.ts`, `rail-gestures.ts`)

One row, one glyph per cell — so the only way to move smoothly is to use the
glyph's own resolution:

- **two sub-columns per cell** from the braille 2×4 matrix, sampled a quarter
  cell apart, so a fractional head position renders;
- **four density levels per sub-column**, so the tail is an amplitude curve
  rather than four flat tiers;
- **a continuous colour** per cell, cooling along the Oklab ramp with a
  whitened core at the head, so neighbouring cells differ by bytes, not tiers.

The head keeps the motion's own frame glyph (identity); the wake carries the
physics. The ASCII rail intentionally keeps its glyph tiers: a monochrome rail
has no gradient to carry the falloff.

### Deck motion (`src/extension/ui/deck/anim.ts`, `frames.ts`, `frame.ts`)

A modal dashboard must not hold the clock open. The Deck leases frames for a
timed gesture (entrance 400ms, route sweep 240ms, key pulse 160ms) and releases
them; only the Motion, Appearance and Hearth routes keep a slow 50ms consumer alive,
because their preview strips and fire are live animations by definition. Hearth requires ambient motion permission as well as the panel channel.

Rendering: the outer edge draws from the centre outward (spring-eased), a route
change paints one travelling accent segment across the top edge, a keypress
inverts the active route marker for one beat, and the nav → body → rail reveal
is staggered so the three panes read as one motion. The body height is constant
across every route.

### Judging motion

`bun run preview` serves the motion lab: time-indexed reels from the real
renderers on a virtual clock (Signal beats, Deck transitions, the catalog
gallery, every route), with scrub and step controls. What the lab shows is what
the terminal paints — the same `renderActivity`, `renderStatusLineV2` and
`renderDeckFrame` paths.
