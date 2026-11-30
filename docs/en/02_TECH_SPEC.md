# Strata9 — Technical Specification (v0.1)

## Architectural Choice: Zero-Backend TypeScript + Dual-Layer Canvas 2D

Two things make or break a tactical replay tool: **scrubbing responsiveness** and **zero-friction first load**. Routing replay ticks through a remote backend adds latency and hosting fragility with zero benefit for single-series scouting.

Strata9 runs 100% client-side using **Vite + React + TypeScript + native HTML5 Canvas 2D**, deploying cleanly as a static bundle to GitHub Pages while maintaining clean JetBrains IDE compatibility. Parsing a full 12–24 round GRID series finishes in **<20ms** in-memory, keeping playback locked at **60fps**.

---

## Module Architecture

```text
strata9-valorant/
├── docs/
│   ├── zh/                   # Chinese review docs (research, PRD, tech spec, changelogs)
│   └── en/                   # English submission docs
├── src/
│   ├── types/telemetry.ts    # Normalized GRID schema (Series, Round, Frame, PlayerSample, AbilityEvent, KillEvent)
│   ├── engine/
│   │   ├── gridParser.ts     # Fault-tolerant GRID VALORANT JSONL / JSON parser (+ unit tests)
│   │   ├── scouting.ts       # Deterministic If/Then rule miner, site splits, eco stats, heatmaps (+ unit tests)
│   │   └── sampleData.ts     # High-fidelity Ascent & Haven pro series telemetry (Cloud9 vs. Rival)
│   ├── maps/
│   │   └── mapGeometry.ts    # Structured VALORANT vector callout geometry (Ascent & Haven walls, A/B/C sites, Mid)
│   ├── components/
│   │   ├── TacticalMapCanvas.tsx  # 60fps interpolated replay + aim cones + heatmaps + same-frame whiteboard layer
│   │   ├── TimelineScrubber.tsx   # Play/pause, speed (0.5x/1x/2x), clickable event markers
│   │   ├── ScoutingPanel.tsx      # Top 3 If/Then anti-strat cards + 1-click Jump to Proof
│   │   ├── AnalyticsPanel.tsx     # Site hit rates, economy splits, utility timing histogram
│   │   └── BriefModal.tsx         # Match-Day 3-Rule Brief with composite whiteboard snapshots
│   └── App.tsx
```

---

## Core Engineering Details

### 1. Fault-Tolerant GRID JSONL Parser (`src/engine/gridParser.ts`)
- Streams line-by-line JSONL supporting standard GRID VALORANT telemetry events (`series-started`, `round-started`, `player-position`, `player-used-ability`, `player-killed-player`, `spike-planted`, `spike-defused`, `round-ended`) as well as normalized JSON replay packs.
- Normalizes world coordinates into `[0, 1] × [0, 1]` tactical map space per map bounds; gracefully skips malformed lines with a structured parse summary instead of crashing.

### 2. 60fps Interpolation & Dual-Layer Canvas (`TacticalMapCanvas.tsx`)
- **Bottom Replay Canvas:** Uses `requestAnimationFrame` to interpolate player `(x, y)` linearly between adjacent telemetry ticks (e.g., 200ms) and shortest-arc angular interpolation for aim cones (handling `-π/+π` wraparound cleanly without spinning artifacts).
- **Top Whiteboard Canvas:** Independent transparent Canvas stacked directly over the replay canvas. Freehand arrows, smoke rings, and threat zones use continuous stroke interpolation with zero re-mount flicker; pinning a snapshot composites both layers into one crisp PNG.

### 3. Deterministic If/Then Rule Miner (`src/engine/scouting.ts`)
Zero external LLM keys, zero hallucinated stats:
- **Opening Control Tendencies:** Aggregates attacker footprint in the first 25s across A/Mid/B lanes and flags high-frequency defaults (≥65%) with exact proof round IDs.
- **Early Utility Tells:** Detects recurring ability clusters inside `0:00–0:15` in the same callout zone, reporting mean cast timestamp and sample ratio (`n/N`).
- **Economy Discipline Buckets:** Splits rounds into `Pistol`, `Eco`, `Force`, and `Full Buy` to surface eco-push and force-buy habits.
- **Signal Ranking:** Scores findings by `confidence × sampleWeight × tacticalImpact`, surfacing the **Top 3 Rules** by default while keeping secondary patterns collapsible.

### 4. Testing & Iteration Verification Gate
- **Unit Tests (Vitest):** Covers `gridParser` (valid JSONL, partial/malformed lines), `scouting` (If/Then precision, site splits, eco buckets, empty input), and shortest-arc aim interpolation.
- **Live Browser Audit:** After every iteration, run `npm test` + `npm run build` + live desktop verification (`1280×800`) inspecting map clarity, smooth scrubbing, Jump-to-Proof accuracy, whiteboard stroke continuity, and zero console errors before tagging the release in Git.
