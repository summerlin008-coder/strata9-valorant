# Strata9 — Research & Product Requirements (v0.1)

## The Real Bottleneck in Pro VALORANT Prep

Tier-1 VALORANT coaching staffs — including Cloud9's prep staff and VCT analysts — do not suffer from a shortage of data. They suffer from compression loss.

After a single BO3, an analyst can pull dozens of habits out of VODs and stat portals: an Omen lurking smoke at 0:42, an occasional eco push mid, a late-round fake on B. None of that survives intact inside a player's head on stage. A head coach's real job during pre-match prep is boiling 15 hours of VOD review down to **three actionable rules per map**: what the opponent reliably does under a specific condition, and the lowest-comms counter to break it.

Today, that workflow is split across three disconnected tools:

| Benchmark Tool | Where It Wins | Where Coaches Lose Time |
| :--- | :--- | :--- |
| **RIB.gg** | Best-in-class 2D spatial replay (200ms ticks) synced with official VCT VODs | **Read-only.** When a coach spots a tell, they screenshot it and jump to another app to sketch a counter; ingesting raw custom GRID telemetry isn't native. |
| **ValoPlant** | Best tactical whiteboard, execute drawing, and lineup sharing | **Blind to live match telemetry.** Boards start empty; analysts still tag rounds by hand in Notion or Excel before redrawing them. |
| **VLR.gg** | Fast macro lookup for rosters, map pools, and match history | **Zero spatial layer.** Box scores cannot show where an opponent takes first-30s map control or when key utility drops. |

RIB.gg shows what happened. ValoPlant lets you draw what to do next. The bridge between the two — turning raw GRID telemetry into high-confidence **If / Then** anti-strats and sketching the counter directly over the proof frame — is still manual grunt work.

**Strata9** closes that gap inside one browser workspace: **GRID 2D spatial replay + automated If/Then scouting rules + an interactive coach whiteboard on the exact same canvas.**

---

## Coach & Staff Personas

1. **Head Coach**
   - *When:* 48 hours pre-match and quick tactical refreshers between maps.
   - *Need:* Strip away noise. Surface only high-sample tendencies with clear context (economy, side, timing), and let the coach pause any proof round to draw a counter-setup right over the live frame.
2. **Tactical Analyst**
   - *When:* Immediately after pulling GRID JSONL match telemetry.
   - *Need:* Drop in a JSONL file and get site-hit splits, first-30s default footprints, utility cast histograms, and economy win rates without manual spreadsheet tagging.
3. **In-Game Leader (IGL)**
   - *When:* Final 10-minute match-day walkthrough.
   - *Need:* One clean 3-rule brief per map — clear trigger, concise callout, zero cognitive overload.

---

## Core Capabilities (Delivered Iteratively)

### 1. GRID JSONL Telemetry Parser & Realistic Pro Match Dataset
- Parses official GRID-style VALORANT JSONL streams (`position`, `aim` view angles, `ability`/`cast`, kills, spike plant/defuse, round economy).
- Ships with realistic, multi-round **Ascent** and **Haven** pro series telemetry (Cloud9 vs. Opponent across pistol, eco, force, and full-buy rounds) so judges can evaluate every workflow in one click.

### 2. 60fps 2D Tactical Minimap Replay + Live Whiteboard Overlay
- **Fluid playback:** Smooth frame interpolation of player positions, directional **aim cones** from GRID aim telemetry, movement trails, timed ability zones (smokes, flashes, mollies), kill vectors, and spike states.
- **Scrubbable event timeline:** Markers for first blood, utility clusters, plant, and clutch moments — zero-jank scrubbing and instant click-to-seek.
- **Same-frame Coach Whiteboard:** Pause any timestamp, toggle Whiteboard Mode, sketch counter-arrows, smoke rings, and danger zones directly over the telemetry frame, and pin the snapshot to a Counter-Strat Card.

### 3. Signal-First "Top 3 Rules" If/Then Anti-Strat Engine
- Automatically mines GRID rounds into crisp, player-digestible rules ranked by confidence and round impact:
  - **IF (Trigger):** e.g., *Opponent ATK full-buy drops Smoke + Recon at A-Main within 0:00–0:14.*
  - **Evidence:** Exact frequency (`5 / 6 rounds`, `83%`), map & economy context.
  - **THEN (Counter Call):** One-line tactical response for the IGL.
  - **Jump to Proof:** Single click seeks the 2D replay straight to the exact proof round and timestamp.

### 4. Spatial Heatmap Overlays & Economy / Utility Telemetry
- One-click map overlays: **Opening Duel Hotspots**, **First-30s Default Footprint**, and **Utility Cast Clusters**.
- Compact side panel: A/B/C site hit rates, Pistol/Eco/Force/Full-Buy win rates, and utility timing histogram (`0:00–1:40`).

### 5. Match-Day 3-Rule Brief & Guided Demo Mode
- Clean single-screen briefing view combining pinned whiteboard snapshots and Top 3 rules for match-day handoff.
- Dedicated optional guided demo walkthrough in later iterations for effortless judge evaluation.

---

## Design & Fluency Bar

- **Visual language:** Tactical dark slate inspired by VCT broadcast HUDs and Linear's clean density — Cloud9 Sky Blue (`#00AEEF`) for friendly telemetry, VALORANT Coral (`#FF4655`) for opponent threats, Emerald for confirmed counter-calls.
- **Single-viewport ergonomics:** 2D tactical stage + scrubber left/center, tabbed scouting/analytics/briefing rail on the right — zero awkward empty columns or forced scrolling on desktop.
- **Hard performance bar:** 60fps Canvas playback, flicker-free scrubbing, continuous Bresenham whiteboard strokes, zero console errors.

---

## Versioned Iteration Plan

- **`v0.1` (Current):** Pro coach research, competitor tear-down, bilingual PRD & Tech Spec archived.
- **`v0.2`:** Project scaffold, GRID JSONL parser, Ascent/Haven pro telemetry generator, 60fps 2D Canvas replay engine, unit test suite.
- **`v0.3`:** Same-frame Coach Whiteboard, automated Top 3 If/Then engine, spatial heatmaps, Match-Day Brief, first live visual audit & UI polish pass.
- **`v0.4`:** Interaction fluency refinement, edge-case hardening, responsive check, dedicated guided demo walkthrough.
- **`v1.0`:** GitHub Pages deployment, live walkthrough demo video, Devpost submission for Cloud9 × JetBrains.
