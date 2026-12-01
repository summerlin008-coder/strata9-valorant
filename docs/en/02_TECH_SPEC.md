# Strata9 — Technical Specification (v2.x)

## 1. Stack & Core Engineering Choices

- **Runtime:** React 18, strict TypeScript, Vite 5, dual-layer HTML5 Canvas 2D (60fps telemetry & spatial overlays underneath a pixel-calibrated whiteboard & ruler overlay).
- **Compression:** `fzstd` pure TypeScript Zstandard decoder — shared identically between browser drag-and-drop uploads, Vite's local read-only bridge, and Vitest test suites. No external backend database required.
- **Verification:** Vitest (13 suites, `45+` deterministic assertions) testing GRID streaming, Riot minimap walkability masks, wall-occluded LOS raycasting, Category 1 Utility/Operator analytics, Fog-of-War visibility, territory fields, and cross-series aggregation.
- **JetBrains Integration:** Secret-free `.idea/` project metadata (`strata9-valorant.iml`, `modules.xml`, `vcs.xml`, plus shared run configurations for `Dev_Server`, `Vitest_Suite`, and `Verify_License`).

---

## 2. Data Pipeline & License Isolation

```text
[Sibling checkout: stl-hackathon-2026-grid-starter] (NEVER committed)
        │  Local read-only Vite bridge (/api/grid/catalog, /match, /aggregate)
        ▼
[realGridParser.ts] ── fzstd decode + partial seriesState merge + '!' rollback handling
        │                 + 3D Ability Supplement join (with gap_exceeded fallback)
        ▼
[matchAggregator.ts] ── Optional multi-series same-map merge & C9 perspective alignment
        │
        ▼
  Unified MatchSeries
   ├── scouting.ts          → Top-3 deterministic If/Then rules + Jump to Proof
   ├── utilityIntel.ts      → Placeables-first clusters + 3D aim rays + COUNTER/SELF-FIX
   ├── operatorProfiler.ts  → Operator/Odin presence + 0-20s / 20-40s / 40s+ profiles
   ├── turningPoints.ts     → Win-probability curve + KEY SWINGS detector
   ├── losEngine.ts         → 256×256 PNG alpha mask, wall contours, LOS rays & ruler
   ├── tacticalStructure.ts → Crossfires, trade spacing, lurks, local overload & rotate ETA
   ├── fogAndResources.ts   → POV spotting, LKP ghosts, utility charges & orb tracking
   └── territoryEngine.ts   → 64×64 corridor-masked live territory control wash
```

### 2.1 Zero GRID Redistribution Safeguards
- `.gitignore` blocks `*.zst`, `*.jsonl`, `*.parquet`, `*.sqlite`, `*.duckdb`, and `stl-hackathon-2026-grid-starter/`.
- `npm run verify:license` inspects `git ls-files` and exits non-zero if any licensed data file is tracked.
- On static hosting (GitHub Pages), Strata9 automatically falls back to `src/engine/sampleData.ts` (100% synthetic, zero-wall-clip verified against Riot's PNG masks, enriched with 3D aim rays, Sentinel Placeables, Operator/Odin rounds, Ultimate Orbs, and Fake Defuse sequences) while still allowing any user to drop local `.jsonl.zst` files directly in the browser.

---

## 3. Key Algorithms & Invariants

### 3.1 Official Riot Minimap Projection & Walkability Masks
World coordinates in Riot Unreal Units (`100 UU = 1m`) project into `[0, 1]` minimap UV space via:
- `u = worldY * xMultiplier + xScalarToAdd`
- `v = worldX * yMultiplier + yScalarToAdd`

When `public/maps/<mapId>.png` loads, `buildWalkabilityMaskFromImage` builds a `256×256` boolean walkability grid (`alpha > 20`), and `buildWallContourCanvas` extracts crisp architectural wall-edge contours rendered above the darkened minimap.

### 3.2 Wall- & Smoke-Occluded Raycasting (`losEngine.ts`)
`castLosCone` and `castSingleLosRay` march along the `256×256` walkability mask while testing active smoke circles (`SmokeOccluder`). This powers:
1. Realistic aim cones clipped cleanly at walls and smokes.
2. Coach Fog-of-War (`C9 POV` / `OPP POV`) spotting using occluded teammate sightlines, Recon scans, recent gunfire, and close sprint noise — filtering tactical halos strictly to visible units to prevent fog leaks.
3. Wall-clipped Operator sightline beams showing exact sniper corridor reach.

### 3.3 Cross-Series Aggregation (`matchAggregator.ts`)
Given multiple `MatchSeries` on the same map, `mergeSeriesForScouting` aligns team orientation to Cloud9, sequentially renumbers rounds `1..N`, accumulates series totals, and retains 3D supplement metadata so every downstream panel (`Util`, `Op`, `Scout`, `Data`) works identically on single or multi-series datasets.

### 3.4 Shared Pixel-Exact Viewport (`mapViewport.ts`)
Both the 60fps replay canvas and the interactive whiteboard/ruler canvas share `computeMapViewport(cssW, cssH)`, guaranteeing `< 1px` alignment between pointer coordinates, drawn shapes, and exported composite PNG snapshots at any aspect ratio.

---

## 4. Known Boundaries & Future Scope

- **1Hz vs. 5Hz Telemetry Fidelity:** VCT Americas 2025 feeds sample at `1Hz` while Game Changers (`2972883`) and Masters Toronto sample at `5Hz`. Linear + shortest-arc angular interpolation yields smooth 60fps playback across both, though sub-second jiggle peeks remain bounded by raw feed frequency on `1Hz` series.
- **Cross-Map Player Profiles:** Multi-match aggregation currently merges same-map games so spatial coordinates align cleanly; a future release can add a map-agnostic player economy and Operator summary view.
- **Multi-Coach Live Sync:** Bookmarks and whiteboard snapshots currently persist in session memory and export to Markdown; plugging in lightweight room sync would allow head and assistant coaches to annotate simultaneously.
