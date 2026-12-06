# AI Workflow Showcase — How Strata9 Was Built

> **Submission Track:** Cloud9 × JetBrains: Sky's The Limit Hackathon 2026 — Category 1 (`VALORANT Tactical Scouting, Utility Placement & Operator Profiler`) + Bonus Prize (`Best AI-Powered Workflow Story`).

Most hackathon projects write code first and patch bugs on the last night. Strata9 took the opposite route: **`v0.1` → `v5.0.0`**, where every single iteration ran through a tight four-step loop — design hypothesis → TypeScript implementation → Vitest mathematical verification (**17 suites / 72 assertions**) → live Chromium visual & DOM regression across **`1280×720`** and **`390×844`** (`npm run test:browser`) + cross-model adversarial review (`docs/CROSS_MODEL_REVIEW.md`, **`97/100 PASS`**) — before tagging any release.

This document records how AI-assisted engineering and JetBrains WebStorm project tooling were used together, what broke along the way, and which real bugs the workflow caught before they ever reached a judge's screen.

---

## 1. The Iterative Loop That Kept Architecture Honest

Every version followed the same discipline:

1. **Critique from a Head Coach's Seat, Not a Developer's Seat.** Early builds (`v0.2`–`v1.0`) rendered smooth 2D dots, yet looked wrong to anyone who watches Tier-1 VALORANT: players bunched into one lane without crossfires, wall occlusion, or fog of war. Instead of polishing cosmetic buttons, we tore down the replay assumptions and rebuilt around real GRID `.jsonl.zst` telemetry, Riot's 12 official minimap alpha masks, wall-occluded raycasting, and information asymmetry (`ALL | C9 POV | OPP POV`).
2. **Enforce Geometry With Math Before Eye-Balling Pixels.** Rather than eyeballing whether a player clipped a wall or whether a whiteboard arrow landed where the cursor clicked, we wrote Vitest assertions against actual decoded Riot minimap PNG pixels (`src/engine/walkability.test.ts`, `src/engine/losEngine.test.ts`, `src/maps/mapViewport.test.ts`).
3. **Audit Every Release Live in a Real Browser at `1280×800`.** Unit tests pass even when CSS overflows or a badge covers a player nameplate. Every version from `v0.2` through `v2.8` was opened in a live headless browser at `1280×800`, inspected via DOM geometry measurements and screenshots, and fixed before tagging.
4. **Zero Licensed Data Leakage via Automated Guard.** Because Sky's The Limit GRID telemetry (`cloud9esports/stl-hackathon-2026-grid-starter`) is strictly licensed and may never be redistributed, we wired `npm run verify:license` (plus a shared JetBrains run configuration in `.idea/runConfigurations/Verify_License.xml`) and ran it on every commit.

---

## 2. Six Real Bugs Caught by This Workflow

None of these were hypothetical. Each one broke a real build and left a permanent test or invariant behind:

### Bug 1 — Game 2 State Bleed Parsed 44 Rounds Instead of 22 (`v1.5`)
When streaming official GRID `.jsonl.zst` series `2775984` (Sentinels vs Cloud9, Bo3: Ascent + Pearl), our initial parser emitted 44 rounds for Game 1. The cause: GRID full-state snapshots emitted during Game 2 still carry Game 1's finished round objects inside `seriesState.games`.
- **Fix:** Updated `src/engine/realGridParser.ts` to inspect `seriesStateDelta.games` and `series-ended-game` / `game.finished` boundaries so each map isolates cleanly to its exact round count (`22` rounds on Ascent, `20` on Pearl).
- **Guardrail:** `src/engine/realGridParser.test.ts` asserts exact round counts and 100% walkable projection (`283/283` positions inside Ascent's official walkable corridors).

### Bug 2 — 23% Horizontal Whiteboard Drift (`v0.3` → `v0.4`)
Drawing an arrow on the Same-Frame Whiteboard landed ~23% left of the mouse cursor because pointer events normalized against the full canvas width instead of the centered square map viewport.
- **Fix:** Extracted `src/maps/mapViewport.ts` (`computeMapViewport`, `clientToNormalized`, `normalizedToCanvas`) so both the replay canvas and whiteboard canvas share one coordinate transform.
- **Guardrail:** `src/maps/mapViewport.test.ts` runs 4 round-trip coordinate precision tests.

### Bug 3 — 22-Round Scrubber Blew Out `.replay-column` to `2537px` (`v1.5`)
Built-in previews had 6–8 rounds, so CSS Grid silently hid a width overflow bug. The moment a real 22-round GRID Ascent match loaded, the horizontal round-pill strip expanded the `1fr` CSS Grid track to `2537px`, pushing the right coaching rail off-screen.
- **Fix:** Switched `.workspace-grid` to `grid-template-columns: minmax(0, 1fr) 340px` and set `min-width: 0; overflow: hidden` on `.replay-column` and `.scrubber-panel`.

### Bug 4 — Fog-of-War Information Leakage in `OPP POV` (`v2.1`)
After building Coach Fog-of-War POV (`ALL | C9 POV | OPP POV`), a live visual audit caught that while unspotted enemy player tokens vanished cleanly, their dashed `LURK` tactical ring still rendered through the fog — leaking exact flank positions.
- **Fix:** Filtered `analyzeTacticalFrame` input in team POV mode strictly to `visibleAlivePlayers` (`src/components/TacticalMapCanvas.tsx`).

### Bug 5 — Foreground Occlusion of Ultimate Orb Captures (`v2.3`)
On real Sentinels vs Cloud9 Ascent R1 (`0:09.7`), `neT` captured the A-Main Ultimate Orb while four players stacked in the choke; the `+1 ULT` callout rendered behind player icons and became unreadable.
- **Fix:** Split Orb rendering into two layers — uncaptured pulsing diamonds under players, and captured `◆ +1 ULT · Player` dark-backed pills on top of players — plus mirrored every capture as an `ORB` row in the clickable event log.

### Bug 6 — `.brand-group > div` Stretched the `S9` Logo Across the Header (`v2.6`)
While fixing long aggregated match titles (`Cloud9 vs Sentinels + G2 Esports · Ascent (2 Matches · 43R)`) that wrapped `.top-bar` to `78px`, adding `.brand-group > div { flex: 1 }` accidentally matched `.brand-logo` (which is itself a `<div>`), turning the `32×32px` logo into a wide blue banner.
- **Fix:** Narrowed the selector to `.brand-group > div:not(.brand-logo)` and pinned `.brand-logo { flex: 0 0 32px }`. Live DOM measurement confirmed `32px` logo width and `54px` single-row `.top-bar` height.

---

## 3. JetBrains WebStorm & TypeScript Tooling Setup

Strata9 is structured as a strict TypeScript + Vite + Vitest workspace with shared, secret-free JetBrains run configurations committed under `.idea/`:

- `.idea/strata9-valorant.iml` & `.idea/modules.xml` — excludes `dist/` and `node_modules/` for fast indexing and refactoring across `src/engine/` and `src/components/`.
- `.idea/runConfigurations/Dev_Server.xml` — launches Vite with the local read-only `/api/grid/*` bridge (`STL_DATA_DIR` auto-discovery).
- `.idea/runConfigurations/Vitest_Suite.xml` — runs all 13 test suites (`45+` assertions) covering GRID decompression, Riot minimap coordinate projection, LOS raycasting, Category 1 Utility/Operator analytics, Fog-of-War visibility, territory fields, and cross-series aggregation.
- `.idea/runConfigurations/Verify_License.xml` — runs the zero-GRID-redistribution check directly inside the IDE before any push.

---

## 4. What AI Was Good At — and Where Human/Coach Judgment Stayed Essential

- **High leverage:** Rapidly scaffolding pure, deterministic TypeScript engines (`losEngine.ts`, `utilityIntel.ts`, `operatorProfiler.ts`, `tacticalStructure.ts`, `fogAndResources.ts`, `territoryEngine.ts`, `matchAggregator.ts`), decoding Zstandard-compressed GRID JSONL streams with `fzstd`, and turning visual audit findings into targeted single-commit patches.
- **Required tight steering:** Editorial restraint and coaching realism. Without strict guardrails, automated systems over-clutter canvases with noisy labels, hide real tactical nuance (like crossfire geometry, lurk pinning, and rotate timing) under generic charts, or slip into verbose marketing prose. Keeping every feature tied to one question — *"Would a VCT assistant coach actually click this between scrim blocks?"* — is what shaped Strata9 into a focused film room rather than a wall of dashboards.

---

## 5. `v5.0.0` Cross-Model Adversarial Hardening & Twin-History Proofs

Prior to `v5.0.0`, Strata9 underwent 12 structured adversarial audit rounds documented in [docs/CROSS_MODEL_REVIEW.md](docs/CROSS_MODEL_REVIEW.md) (**Round 11 GPT-6.2 Astra: `92/100 HOLD`** → **Round 12 Independent Clean-Context Gemini Audit: `97/100 PASS`**, plus post-audit closure of all remaining P2 items):
- **Unified `abilityFirstObservedAt` & `onsetObservedAbilityIds`**: Eliminated cast-timestamp leaks across timeline pins, narration, canvas countdowns (`blindAge`), and event logs; proved via live Playwright **Simultaneous-First-Observation Multi-Ability Twin Testing** (`SHA-256` identical Fog DOM & canvas pixels across staggered blind casts).
- **Strict Visual Actor Attribution**: Required direct `reason === 'los'` (never recon pings) before revealing Ultimate Orb captors, Spike planters, or defusers in Team POV, and froze corpse coordinates at chronological latest death.
- **Multi-Game Bridge & Parser Resilience**: Added `deltaGames` first-bind game isolation, `gameplayClosed` cutoff after `game-ended-round`, unlocated-ability accounting (`utilityIntel` counts without spatial fabrication), loopback `Host`/`Origin`/`Sec-Fetch-Site` bridge guards, and CSV premature-EOF rejection.
