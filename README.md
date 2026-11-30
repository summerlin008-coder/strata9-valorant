# Strata9

Tactical 2D replay, automated opponent scouting, and live whiteboard counter-stratting for **VALORANT** coaching staffs (built around Cloud9's match-prep workflow).

## Why Strata9 Exists

Coaches preparing for an opponent currently bounce between three disconnected tools:

- **2D Replay & Telemetry (RIB.gg-style):** Great for watching movement, opening duels, and utility timing, but you cannot draw counter-setups directly on top of a live round frame and pin them into a match brief.
- **Tactical Strat Boards (ValoPlant-style):** Good for drawing arrows and smokes on static map images, but disconnected from real match telemetry, economy splits, and round timestamps.
- **Spreadsheets & VOD Scrubbing:** Finding an opponent's early-round tell (e.g., *Omen smoke + Sova recon in A-Main before 0:15*) means manually scrubbing dozens of rounds.

Strata9 merges 60fps 2D match replay, deterministic rule-based scouting with 1-click **Jump to Proof**, heatmaps, and an aligned tactical whiteboard into a single browser workspace.

## Key Capabilities

- **60fps 2D Tactical Replay:** Interpolated player positions, movement trails, directional aim cones, killfeed/utility log, and spike events across **Ascent** and **Haven**.
- **GRID JSONL Ingestion:** Drop in `.jsonl` / `.json` match telemetry via **Import GRID JSONL** (`src/engine/gridParser.ts`).
- **Rule-Based Scouting Engine:** Automatically surfaces opponent tells (e.g., early A-Main utility commitments, eco tendencies, first-blood conversion) with **Jump to Proof** seeking straight to the exact round, timestamp, and map zone (`src/engine/scouting.ts`).
- **Aligned Tactical Whiteboard & Heatmaps:** Toggle **Duels**, **30s Default**, and **Utility** heatmaps, draw arrows/pen/smokes/zones using shared normalized viewport math (`src/maps/mapViewport.ts`), and **Pin to Brief** as composite PNG snapshots.
- **Analytics & Match Brief:** Site splits, economy win rates, utility timing histogram, and printable/exportable brief.
- **1-Click Auto Tour & Bilingual UI (`EN / 中文`):** Built-in 5-step guided walkthrough (`▶ Auto Tour`) and instant `EN / 中文` toggle.

## Architecture

```text
src/
├── components/
│   ├── TacticalMapCanvas.tsx   # Dual-canvas 60fps replay + normalized whiteboard + docked stage bar
│   ├── TimelineScrubber.tsx    # Round selector, play/pause, speed, and scrub bar
│   ├── ScoutingPanel.tsx       # Automated scouting rules + Jump to Proof
│   ├── AnalyticsPanel.tsx      # Site splits, economy win rates, utility timing histogram
│   └── BriefPanel.tsx          # Pinned composite PNG snapshots & match prep summary
├── engine/
│   ├── gridParser.ts           # GRID JSONL parser & 60fps player/ability interpolation
│   ├── scouting.ts             # Opponent pattern detection & heatmap aggregation
│   └── sampleData.ts           # Built-in Ascent & Haven match series
├── maps/
│   ├── mapGeometry.ts          # Normalized [0..1] floor, obstacle, site, and callout geometry
│   └── mapViewport.ts          # Pure shared css <-> normalized <-> canvas viewport transform
├── types/
│   └── telemetry.ts            # Core match, round, player, ability, and spike types
└── App.tsx                     # Workspace layout, 4-tab right rail, Auto Tour orchestrator
```

## Local Development & Testing

```bash
npm install
npm run dev      # Start Vite dev server
npm test         # Run Vitest unit tests
npm run build    # Type-check (tsc -b) and build production bundle to ./dist
```

## JetBrains IDE Usage (WebStorm / IntelliJ IDEA)

1. Open the repository root in WebStorm or IntelliJ IDEA.
2. Ensure Node.js and TypeScript (`node_modules/typescript`) are detected in **Settings → Languages & Frameworks → TypeScript**.
3. Use the built-in **npm** tool window (or `package.json` gutter play icons) to run `dev`, `test`, or `build`, or attach a **Vitest** run configuration directly to `src/**/*.test.ts`.

## Documentation

- English:
  - [Research & PRD](docs/en/01_RESEARCH_AND_PRD.md)
  - [Technical Specification](docs/en/02_TECH_SPEC.md)
  - [Changelog](docs/en/CHANGELOG.md)
- 中文:
  - [调研与产品需求文档 (PRD)](docs/zh/01_RESEARCH_AND_PRD.md)
  - [技术架构文档](docs/zh/02_TECH_SPEC.md)
  - [更新日志](docs/zh/CHANGELOG.md)

## License

[MIT](LICENSE) © 2026 Summer Lin
