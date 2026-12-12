# Strata9 — VALORANT Tactical Scouting, Utility Placement & Operator Profiler

> **Cloud9 × JetBrains: Sky's The Limit Hackathon 2026** — Category 1 (`VALORANT Tactical Scouting, Utility Placement & Operator Profiler`) + Bonus Track (`Best AI-Powered Workflow Story`)

**Live Static Demo (Zero Setup):** https://summerlin008-coder.github.io/strata9-valorant/  
**Demo Walkthrough (`91s` · `1280×720` · `30 fps`):** [Watch on YouTube](https://youtu.be/6PHxzvSoRfU) · [Local MP4](demo/Strata9_VCT_Demo_2026.mp4) ([Cover Thumbnail](demo/Strata9_VCT_Demo_2026_thumbnail.png))  
**Audit & Design:** [`docs/CROSS_MODEL_REVIEW.md`](docs/CROSS_MODEL_REVIEW.md) (`97/100 PASS`) · [`DESIGN.md`](DESIGN.md) · [`docs/screenshots/`](docs/screenshots/)  
**Bilingual Docs:** [English PRD & Architecture](docs/en/01_RESEARCH_AND_PRD.md) · [中文产品与架构文档](docs/zh/01_RESEARCH_AND_PRD.md) · [AI Workflow Story](AI_SHOWCASE.md) · [Changelog (EN)](docs/en/CHANGELOG.md) / [迭代日志 (中文)](docs/zh/CHANGELOG.md)

---

## Why Strata9 Exists

Between VCT matches, coaching staffs don't suffer from a shortage of numbers. They suffer from a compression problem: turning gigabytes of raw GRID event streams into **3 concrete match-day rules**, exact **Sentinel/utility counter-setups**, and **Operator punish windows** that five players can execute under LAN pressure.

Existing workflows split that work across three separate tools — a stats dashboard for numbers, a 2D replay viewer for VOD checks, and a static tactical board for drawing counter-strats. Strata9 puts the entire coaching film room into one screen:

1. **Real Official GRID `.jsonl.zst` + 3D Ability Supplement Engine** — Streams official VCT Americas (`1Hz`) and Game Changers / Masters (`5Hz`) matches directly from a local sibling `stl-hackathon-2026-grid-starter` directory (zero licensed data committed to git) or via drag-and-drop `.jsonl.zst` upload in the browser, with full 12-map Riot minimap projection (`ascent`, `haven`, `pearl`, `lotus`, `icebox`, `sunset`, `bind`, `split`, `abyss`, `corrode`, `fracture`, `breeze`).
2. **Category 1 — Utility Placement & 3D Aim-Ray Intelligence (`Util` tab)** — Prioritizes defensive **Placeables** (Vyse `Shear`/`Arc Rose`, Cypher `Trapwire`/`Spycam`, Killjoy `Turret`/`Alarmbot`, Chamber, Deadlock) alongside Recons, Smokes, Stalls, and Flashes. Projects `Cast Position → 3D Aim Vector → Wall-Occluded Inferred Landing`, calculates exact `n/N` round ratios, supports **Opponent Scout ↔ Cloud9 Self-Scout**, and emits actionable `COUNTER` / `SELF-FIX` callouts with 1-click **Jump to Proof**.
3. **Category 1 — Operator & Odin Tendency Profiler (`Op` tab)** — Tracks possession rate across rounds, holder transitions (e.g., `zekken` Operator + `Zellsis` Odin on Sentinels Ascent), time-window aggressive vs. passive angle splits (`0–20s / 20–40s / 40s+`), and renders wall-occluded sniper sightline beams directly on the minimap.
4. **Multi-Match Cross-Series Aggregation** — Combines multiple official GRID games on the same map into one unified sample (e.g., merging Sentinels + G2 Esports Ascent into a 43-round dataset, or 100 Thieves + FlyQuest Red Haven into 44 rounds) so scouting statistics carry real sample size.
5. **Broadcast-Grade Clarity & Clean-First Commercial UX (Never "10 Dots Brawling")** —
   - **Clean-First Default + Progressive `Layers ▾` Menu**: Opens in a calm, uncluttered **`Clean`** view with four color-coded **Role Identity Badges** (`⚡ Duelist`, `◎ Initiator`, `☁ Controller`, `⛨ Sentinel`), bottom-left `OP / OD` heavy-weapon pips, a **Plain-Language Live Play-by-Play Story Bar**, and glowing **VCT Broadcast Kill FX** (white-cored muzzle tracer bolts, elimination shockwave rings, and top-center `FIRST BLOOD` banners). Switch to **`Tactical`** or open **`Layers ▾`** on demand.
   - **Click-to-Spotlight Player Focus**: Click any player on the map or in `LIVE ROSTER` to dim background noise, trace their extended **15-second golden breadcrumb path**, and open a dedicated Role Telemetry Card.
   - **Wall- & Smoke-Occluded 2D LOS Raycasting** built from Riot's `256×256` walkable alpha masks, plus architectural blueprint wall-edge contours and an interactive **Distance & Rotate-Time Ruler** (`Knife 6.75 m/s`, `Rifle 5.40 m/s`, `Walk 3.38 m/s`).
   - **Live Tactical Structure Layer**: geometric Crossfire pairs (`32°–148°` overlapping angles), Trade-Pair spacing tethers (`≤12.5m`), Solo Anchor / Lurker halos (`≥25m`), Kill trade-chain annotations (`TRADED +1.4s / UNTRADED`), and live local-overload + rotate-ETA reasoning.
   - **Coach Fog-of-War POV (`ALL | C9 POV | OPP POV`)**: hides unspotted enemies behind walls/smokes and degrades stale intel into dashed `? LKP (Xs)` ghosts, paired with a dual-team **Utility & Resource Budget** strip and live **Ultimate Orb** tracking.
   - **Live Territory Control Wash**: real-time `64×64` corridor-masked space ownership (`C9 Cyan` vs `OPP Coral` vs `Contested Amber` frontlines).
   - **Smart Round Filters, `★ Top Drama` Jump & `KEY SWINGS` Win-Probability Scrubber**: Filter 22–44 round matches by `ALL | OP | FULL | 1vX | C9 W`, jump straight to the highest-drama full-buy round, or click auto-detected First Bloods, Trade Swings, Spike Plants, Fake Defuses, and `1vX` Clutches.
6. **Head-Coach Film Room (`B` Hotkey, Same-Frame Whiteboard & Markdown Export)** — Pause at any millisecond, draw counter-arrows/smokes directly on the live frame, drop per-match tagged **Coach Bookmarks** (`Over-Rotation`, `Crossfire`, `Lurk Value`, `Op Punish`, `Spacing / Trade`, `Post-Plant`) with auto-captured PNG snapshots, jump back with one click, and download a complete **Markdown Coaching Dossier (`.md`)**.
7. **Full Bilingual Support (`EN / 中文`), 3-Step Quick Guide (`?`) & Choreographed Broadcast Director Tour** — Instant UI toggle between English and Chinese, 12 film-room hotkeys, and an interactive 6-beat **`▶ Auto Tour`** with manual `Next ⏭` pacing.

---

## Quick Start

### 1. Run Locally (Zero-Config Static Mode)
```bash
npm install
npm run dev
```
Open `http://localhost:5173`. Even without local GRID files, Strata9 ships with license-clean built-in Ascent (8R) and Haven (6R) previews featuring full 3D aim rays, Sentinel Placeables, Operator/Odin loadouts, Ultimate Orbs, and Fake Defuse events — or drop any official `.jsonl.zst` feed + supplement directly inside **Match Library**.

### 2. Connect Official Sky's The Limit GRID Data (Recommended for Judges)
Clone the official hackathon data repo as a sibling directory (never inside `strata9-valorant`):
```bash
# Alongside strata9-valorant/
git clone --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git
cd stl-hackathon-2026-grid-starter
git sparse-checkout set meta val/series.csv \
  val/events_2775984_grid.jsonl.zst val-ability-supplements/2775984.jsonl.zst \
  val/events_2819704_grid.jsonl.zst val-ability-supplements/2819704.jsonl.zst \
  val/events_2972883_grid.jsonl.zst val-ability-supplements/2972883.jsonl.zst
```
Then run `npm run dev` in `strata9-valorant` (or set `STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter`). Vite's local read-only bridge (`/api/grid/catalog`, `/api/grid/match`, `/api/grid/aggregate`) auto-discovers every `.jsonl.zst` series and 3D ability supplement on disk — including `5Hz` Cloud9 Game Changers matches and 1-click **Multi-Series Aggregation**.

### 3. Tests, Production Build & Truth/License Guards
```bash
npm test                                    # 17 Vitest suites, 72 assertions
npm run verify:license                      # Verifies zero GRID .zst/.jsonl data files exist in git
npm run build                               # TypeScript strict check (tsc -b) + Vite bundle
node scripts/verify_truth.mjs --require-dist # Provenance, secret, worker bundle & dist audit
npm run test:browser                        # Headless Chromium regression across 1280x720 & 390x844
```

---

## Film-Room Keyboard Shortcuts (`?`)

| Key | Action |
| --- | --- |
| `Space` | Play / Pause replay |
| `←` / `→` | Step ±1.0s (`Shift + ←/→` jumps ±5.0s) |
| `[` / `]` | Previous / Next round |
| `B` | Interrupt & drop Coach Bookmark with frame snapshot |
| `F` | Cycle Fog-of-War POV (`ALL → C9 POV → OPP POV`) |
| `G` | Toggle Live Territory Control wash |
| `T` | Toggle Tactical Layer (Crossfires, Trade Pairs, Lurks) |
| `R` | Toggle Distance & Rotate-Time Ruler |
| `W` | Toggle Same-Frame Coach Whiteboard |
| `?` | Open Keyboard Shortcuts modal (`Esc` to close) |

---

## Architecture Overview

```text
strata9-valorant/
├── .idea/                         # Shared JetBrains WebStorm project & run configs
├── public/maps/*.png              # 12 official Riot top-down minimaps (alpha walkability masks)
├── src/
│   ├── engine/
│   │   ├── realGridParser.ts      # Streaming fzstd .jsonl.zst + 3D Ability Supplement parser
│   │   ├── matchAggregator.ts     # Multi-series cross-match aggregation engine
│   │   ├── utilityIntel.ts        # Category 1: Placeables-first utility & 3D landing clusters
│   │   ├── operatorProfiler.ts    # Category 1: Operator/Odin 0-20s / 20-40s / 40s+ profiler
│   │   ├── scouting.ts            # Deterministic Top-3 If/Then match-day rule engine
│   │   ├── losEngine.ts           # 256×256 PNG alpha-mask wall/smoke LOS raycaster & contours
│   │   ├── tacticalStructure.ts   # Crossfires, trade spacing, lurks, overload & rotate ETA
│   │   ├── fogAndResources.ts     # Fog-of-War POV spotting, LKP ghosts & utility budget
│   │   ├── territoryEngine.ts     # 64×64 corridor-masked live space ownership field
│   │   ├── turningPoints.ts       # Win-probability curve & KEY SWINGS detector
│   │   └── sampleData.ts          # License-clean built-in Ascent & Haven previews
│   ├── components/
│   │   ├── TacticalMapCanvas.tsx  # Dual-layer 60fps replay + pixel-exact coach whiteboard
│   │   ├── TimelineScrubber.tsx   # Win-prob sparkline, KEY SWINGS pills & round selector
│   │   ├── UtilityIntelPanel.tsx  # Category 1 Utility Placement workbench
│   │   ├── OperatorProfilerPanel.tsx # Category 1 Operator/Odin workbench
│   │   ├── ScoutingPanel.tsx      # Top-3 If/Then rules with Jump to Proof
│   │   ├── BriefPanel.tsx         # Coach Film-Room Bookmarks + Markdown (.md) export
│   │   ├── AnalyticsPanel.tsx     # Site splits, economy win rates & utility timing
│   │   ├── MatchLibraryModal.tsx  # Local GRID catalog, multi-series merge & .zst upload
│   │   └── ShortcutsModal.tsx     # Bilingual film-room hotkey reference
│   └── maps/
│       ├── riotMapsMeta.ts        # Official Riot 12-map coordinate multipliers
│       └── mapViewport.ts         # Shared pixel-exact canvas/whiteboard projection math
├── AI_SHOWCASE.md                 # Iterative workflow story & real bugs caught
├── docs/en/                       # English PRD, Tech Spec & Changelog
└── docs/zh/                       # Chinese PRD, Tech Spec & Changelog
```

---

## GRID Data License Compliance

This repository contains **zero licensed GRID match files** (`.zst`, `.jsonl`, `series.csv`, or `meta/`). `.gitignore` blocks all telemetry formats, `npm run verify:license` checks `git ls-files` before every commit, and official data is read strictly from a user-supplied sibling directory or browser-local file picker.

## License

MIT — see [LICENSE](LICENSE).
