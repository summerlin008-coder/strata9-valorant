# Strata9 — Product Research & Requirements (v2.x)

## 1. The Actual Problem in Tier-1 VALORANT Prep

Talk to VCT analysts or assistant coaches between match days and the bottleneck is never "we need more charts." It is compression.

With 24 to 48 hours before a Bo3, a staff can pull gigabytes of GRID telemetry, yet five players on stage can reliably retain at most **3 tactical rules per map**, backed by two specific spatial reads:
- Where does the opponent's Sentinel (Vyse, Cypher, Killjoy) repeatedly anchor defensive **Placeables**, and where do their mid-round projectiles actually land?
- When the opponent buys an **Operator or Odin**, do they post aggressively in `0–20s`, hold mid-round timings in `20–40s`, or lock post-plants after `40s`?

Existing workflows force coaches to juggle three disconnected tools:
- **Stats portals (VLR.gg / RIB.gg)** show percentages without wall geometry, sightlines, or crossfire structure.
- **Basic 2D replay viewers** animate ten dots without fog of war, trade spacing, territory fronts, or utility budgets — making tactical defaults look like ten players mob-brawling.
- **Static tactical boards (ValoPlant)** let coaches draw counter-strats, but have zero link back to real match timestamps or proof rounds.

Strata9 fuses all three into a single film room: **Real GRID `.jsonl.zst` telemetry + Category 1 Utility & Operator scouting + War-Room clarity layers + Same-Frame Coach Whiteboard & Bookmarks.**

---

## 2. Category 1 Alignment & Core Capabilities

Built for **Cloud9 × JetBrains: Sky's The Limit Hackathon 2026** — Category 1 (`VALORANT Tactical Scouting, Utility Placement & Operator Profiler`) and the \$1,000 bonus track (`Best AI-Powered Workflow Story`).

### 2.1 Official GRID Telemetry & Multi-Series Aggregation
- Streams official `.jsonl.zst` feeds plus 3D Ability Supplements (`val-ability-supplements/*.jsonl.zst`) for both `1Hz` VCT Americas and `5Hz` Game Changers / Masters series.
- Supports all 12 official Riot top-down minimaps using Riot's coordinate transform (`283/283` positions verified walkable on real Sentinels vs Cloud9 Ascent telemetry).
- **Multi-Series Cross-Match Aggregation**: Merges multiple official games on the same map (e.g., Sentinels + G2 Esports Ascent = 43 rounds; 100T + FlyQuest Red Haven = 44 rounds) so `Util`, `Op`, and `Scout` reflect pro-grade sample sizes.
- **Zero-Redistribution Compliance**: Reads local data strictly from a sibling `stl-hackathon-2026-grid-starter` checkout via Vite's read-only bridge, or via browser-local `.jsonl.zst` drag-and-drop. Zero licensed files exist in git.

### 2.2 Category 1 Pillar A — Utility Placement & 3D Aim-Ray Intelligence (`Util`)
- **Placeables-First Priority**: Surfaces Vyse (`Shear`, `Arc Rose`), Cypher (`Trapwire`, `Spycam`), Killjoy (`Turret`, `Alarmbot`, `Nanoswarm`), Chamber, and Deadlock setups first, alongside Recon, Smoke, Stall, and Flash casts.
- **3D Cast → Landing Projection**: Uses supplement cast coordinates and 3D aim vectors (with `gap_exceeded` fallback) to project landing zones inside wall geometry.
- **Opponent Scout ↔ Cloud9 Self-Scout**: Reports exact `n/N` round frequencies, emits `COUNTER` / `SELF-FIX` callouts, and links every cluster to 1-click **Jump to Proof**.

### 2.3 Category 1 Pillar B — Operator & Odin Tendency Profiler (`Op`)
- Tracks heavy-weapon round presence (`Operator` and `Odin`) and holder shifts across rounds (e.g., Sentinels' `zekken` Operator + `Zellsis` Odin split).
- Breaks down aggressive vs. passive angle frequency across **`0–20s / 20–40s / 40s+`** windows and projects wall-occluded sniper sightline beams onto the minimap.

### 2.4 Tactical Clarity Over "10 Dots Brawling"
Five deterministic analysis layers run live on every frame:
1. **Wall- & Smoke-Occluded 2D LOS + Rotate-Time Ruler**: Extracts a `256×256` walkable mask and blueprint wall contours from official Riot PNGs; drag between any two callouts to measure real meters and Knife (`6.75 m/s`), Rifle (`5.40 m/s`), and Walk (`3.38 m/s`) rotate times.
2. **Tactical Structure (`Tactics`)**: Detects geometric **Crossfire Pairs (`32°–148°`)**, **Trade-Pair Spacing (`≤12.5m`)**, **Solo Anchor / Lurker Halos (`≥25m`)**, **Kill Trade Chains (`TRADED +Xs / UNTRADED`)**, and live formation overload + rotate ETA reasoning.
3. **Coach Fog-of-War POV (`ALL | C9 POV | OPP POV`) & Utility Budget**: Masks unspotted enemies behind walls/smokes or degrades stale intel to dashed `? LKP (Xs)` ghosts with zero fog leakage; displays dual-team remaining utility charges and live Ultimate Orb captures.
4. **Live Territory Control Wash (`Territory`)**: Real-time `64×64` corridor-masked space control (`C9 Cyan` vs `OPP Coral` vs `Contested Amber` frontlines).
5. **Live Win-Probability Sparkline & `KEY SWINGS`**: Auto-tags First Bloods, Trade Swings, Plants, Fake Defuses, and `1vX` Clutches for instant jumping.

### 2.5 Head-Coach Film Room, Same-Frame Whiteboard & Export
- Press **`B`** at any millisecond to pause, drop a tagged **Coach Bookmark** (`Over-Rotation`, `Crossfire`, `Lurk Value`, `Op Punish`, `Spacing / Trade`, `Post-Plant`) with an auto-captured PNG frame thumbnail, jump back in one click, and download a full **Markdown Coaching Dossier (`.md`)**.
- Draw pixel-calibrated arrows, smokes, and threat zones directly on top of the paused replay frame and pin composite PNG snapshots to the `Brief` tab.
- Full **`EN / 中文`** toggle, 12 film-room hotkeys (`?` overlay), and a 6-step **`▶ Auto Tour`** walkthrough.
