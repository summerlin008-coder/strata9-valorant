# Strata9 Changelog

## v0.1 — Coach Research, Competitor Tear-Down & Bilingual Spec Archive
- Mapped Tier-1 VALORANT coaching workflows (Cloud9 / VCT pre-match prep) and isolated the core bottleneck: compressing raw telemetry into 3 high-signal rules per map without manual tagging fatigue.
- Benchmarked RIB.gg, ValoPlant, and VLR.gg to anchor Strata9's wedge: **GRID 2D spatial replay + deterministic If/Then scouting + same-frame coach whiteboard**.
- Archived bilingual PRD & Technical Specification under `docs/zh/` and `docs/en/`.
- **Next iteration (`v0.2`) focus:** Scaffold Vite + React + TypeScript + Vitest, ship fault-tolerant GRID JSONL parser, realistic Ascent & Haven pro series telemetry, structured vector map geometry, and a silky 60fps interpolated 2D replay canvas.

## v0.2 — GRID Parser, Vector Map Geometry & 60fps 2D Replay (Audited & Archived)
- Shipped fault-tolerant GRID JSONL/JSON parser and linear + shortest-arc angular interpolation (`gridParser.test.ts`: 8/8 PASS).
- Added built-in Ascent (8 rounds) and Haven (6 rounds) pro series telemetry with realistic early A-Main utility patterns and B-Main eco rushes.
- Passed `1280×800` live browser audit with zero console errors, smooth scrubbing, map switching, and click-to-seek event log.
- **Self-audit findings carried into `v0.3`:**
  1. Replace bright white default scrollbar in the Killfeed with sleek dark custom scrollbars.
  2. Prevent label collisions when players cluster or smokes overlap; raise map callout & aim-cone contrast; label remaining structural blocks.
  3. Fix half-clipped top row when Killfeed auto-scrolls.
- **Next iteration (`v0.3`) focus:** Resolve all 4 audit findings and deliver Strata9's flagship wedge — **Same-Frame Coach Whiteboard (arrows, smoke rings, threat zones, composite PNG snapshots), Top 3 If/Then Scouting Engine (with 1-click Jump to Proof), Spatial Heatmaps, and Match-Day Brief**.

## v0.3 — Same-Frame Coach Whiteboard, Top-3 If/Then Engine, Heatmaps & Bilingual UI (Audited & Archived)
- Resolved all 4 visual issues from `v0.2` (dark slim scrollbars, full structural map labels, higher-contrast aim cones, anti-collision player/smoke labels, Killfeed scroll padding).
- Shipped flagship features (`13/13` Vitest PASS, `0` build errors):
  - Deterministic **Top-3 If/Then Scouting Engine** (`src/engine/scouting.ts`) with 1-click **Jump to Proof** (seeks round & timestamp with golden proof-zone ring);
  - **Same-Frame Coach Whiteboard** (Arrow, Pen, Smoke, Zone, 4 colors, Undo/Clear, composite dual-canvas **Pin to Brief** PNG);
  - Spatial Heatmaps (`Duels`, `30s Default`, `Utility`), 4-tab right rail (`Scout | Live | Analytics | Brief`), and top-bar `EN / 中文` toggle.
- **Self-audit findings carried into `v0.4`:**
  1. Fix ~23% horizontal X-axis offset on Whiteboard pointer-to-map coordinate mapping so strokes land pixel-exact under the cursor.
  2. Dock the Map & Whiteboard controls into a clean single-row bar above the canvas so it never wraps over `DEF SPAWN`.
- **Next iteration (`v0.4`) focus:** Pixel-exact Whiteboard pointer calibration, single-row docked toolbar, optional 1-click **Auto Tour** guided demo walkthrough, MIT License, and GitHub Pages workflow.

## v0.4 & v1.0 — Pixel-Exact Whiteboard, Docked Single-Row Bar, Auto Tour & Release (Final Audit Passed)
- Extracted shared viewport projection helpers (`src/maps/mapViewport.ts`) with 4 round-trip unit tests (`17/17` total PASS); verified pixel-exact arrow drawing from `MID TOP` to `A SITE` with zero horizontal drift.
- Docked Heatmap & Whiteboard controls into a single-row bar above the canvas, keeping `DEF SPAWN` 100% unobstructed.
- Added bilingual **`▶ Auto Tour`** 5-step guided walkthrough (60fps playback → Rule #1 Proof Jump + Utility heatmap → Counter-arrow & counter-smoke → Composite Brief snapshot → Analytics tab) with zero console errors.
- Added `README.md`, `LICENSE` (MIT), and `.github/workflows/deploy.yml` for GitHub Pages; archived as `v0.4` and released as `v1.0`.

## v1.1 — Official Riot High-Res Minimaps & Coordinate Transform (Audited & Archived)
- Integrated official Riot `ascent.png` (22 callouts) and `haven.png` (21 callouts) high-res minimaps, replacing schematic boxes.
- Implemented exact Riot `worldToMinimap` transform (`gridParser.test.ts` + `scouting.test.ts` + `mapViewport.test.ts`: 19/19 PASS).
- **Self-audit findings carried into `v1.2`:** Legacy player waypoints clipped walls on Ascent A-Main and spawned out-of-bounds on Haven.
- **Next iteration (`v1.2`) focus:** Route every player path strictly through walkable corridors verified against the PNG alpha mask (0% wall-clipping unit test!), rebuild Ascent (8 rounds) & Haven (6 rounds) with authentic VCT pro roles (1-3-1 Default, A-Split, Mid-to-B, Fakes, Retakes), and add a live Tactical Phase HUD.

## v1.2 — Zero-Wall-Clip Corridor Routing & Authentic VCT Pro Playbooks
- Rebuilt all 8 Ascent rounds and 6 Haven rounds using A* corridor routing over the real Riot PNG alpha walkability mask: authentic **1-3-1 Defaults, flank lurkers, A-Splits, Mid-to-B splits, A-Main utility fakes, Eco surges, and 3v3 Retakes**.
- Added `src/engine/walkability.test.ts` decoding `public/maps/ascent.png` and `public/maps/haven.png` to mathematically enforce **0 wall-clips, 0 midpoint wall-clips, and >=0.025 spawn separation** across all 14 rounds (**21/21 Vitest PASS**).

## v1.3 — Broadcast-Grade Clarity Layer & Live Release
- Added **Live Tactical Phase Banner** (dynamic playbook tag + color-coded `DEFAULT / CONTROL / EXECUTE / POST_PLANT / RETAKE` phase pill, bilingual `EN / 中文`).
- Docked a slim **24px Tactical Legend Strip** below the canvas (`C9`, `OPP`, `Aim Cone`, `Smoke`, `Flash`, `Recon`, `Molly`, `Spike`).
- Added **Canvas Player Hover Tooltip** showing agent, role, HP, weapon, and Spike status on hover.
- Fixed `tsconfig.json` test exclusions (`tsc -b && vite build`: **0 errors**), tagged `v1.3`, and deployed to GitHub Pages.

## v1.4 — Final Diamond Polish (Token Separation, Active Proof Link, Copy Sync & Auto Tour)
- Added render-only alive token separation (`computeAliveTokenOffsets`, 2 passes, max `12px` offset) so paired teammates in tight lanes (e.g. `Vex` & `Lynx` in Mid Top) remain 100% legible without stacking.
- Linked **Jump to Proof ↗** to an active golden highlight border on the corresponding right-rail rule card, visually pairing the card with the golden proof ring on the map.
- Synchronized Opening Duel Aggression `IF` threshold copy strictly with its earliest qualifying proof round timestamp.
- Repositioned `.tour-narrator-pill` cleanly above the round buttons (`bottom: 108px`) and prevented duplicate Brief snapshots on repeat Auto Tour runs.
- Verified **21/21 Vitest PASS**, **0 build errors**, tagged `v1.4`, and deployed to GitHub Pages.


## v1.5 — Official GRID `.jsonl.zst` Streaming Engine, 3D Ability Supplements & 12-Map Match Library (Audited & Archived)
- Aligned directly with the official Devpost Category 1 rubric (`VALORANT Tactical Scouting, Utility Placement & Operator Profiler`) and `cloud9esports/stl-hackathon-2026-grid-starter` contract:
  - Built browser/Node-shared `src/engine/realGridParser.ts` powered by `fzstd` to decode official `.jsonl.zst` series feeds and `val-ability-supplements/{seriesId}.jsonl.zst` (3D position, aim vector, velocity), honoring partial `seriesState` merges, `!` rollback events, `gap_exceeded` frame fallback, and pre-round Sentinel setups.
  - Expanded official Riot map assets & transforms to all **12 competitive maps** (`Ascent`, `Haven`, `Pearl`, `Lotus`, `Icebox`, `Corrode`, `Sunset`, `Bind`, `Split`, `Abyss`, `Fracture`, `Breeze`); verified 100.0% of real Sentinels vs Cloud9 world coordinates project onto walkable pixels.
- Added local read-only Vite middleware (`/api/grid/catalog`, `/api/grid/match`) reading sibling `STL_DATA_DIR`, backed by strict `.gitignore` rules and `npm run verify:license` (**0 raw GRID files tracked in git**). Shipped `MatchLibraryModal` supporting 1-click loading of real VCT Americas & 5Hz Game Changers matches plus zero-backend client-side `.jsonl.zst` import.
- Caught and fixed CSS Grid horizontal blowout on 22-round real matches (`minmax(0, 1fr)` + `min-width: 0`), lifted `.tour-narrator-pill` (`bottom: 144px`) above the legend strip, and styled custom bilingual file pickers.
- Verified **25/25 Vitest PASS** (including real Sentinels vs Cloud9 22R & 5Hz Cloud9 GC end-to-end integration tests), **0 build errors**, `verify:license` PASS, and clean `1280×800` live audit (**0 console errors**).
- **Next iteration (`v1.6`) focus:** True VALORANT physics & movement tiers (`Shift-Walk 3.38 m/s`, `Rifle 5.4 m/s`, `Knife 6.75 m/s` + footstep sound rings), **Wall-Occluded 2D Line-of-Sight (LOS) Raycasting** clipped against actual Riot walls and active smokes, and an interactive **Map Distance & Rotate-Time Ruler**.


## v1.6 — Real VALORANT Physics, Wall/Smoke-Occluded LOS Cones & Rotate-Time Ruler (Audited & Archived)
- Added `src/engine/losEngine.ts` and `src/engine/losEngine.test.ts` (**29/29 Vitest PASS**):
  - Extracts a `256×256` walkability mask directly from the loaded Riot minimap PNG alpha channel and performs **2D Wall- & Smoke-Occluded Line-of-Sight (LOS) Raycasting** per alive player so sightlines stop cleanly at real walls, doorways, and active smoke spheres.
  - Upgraded **Operator** holders with extended sniper LOS range and a golden dashed laser sightline stopped cleanly at the held angle.
  - Implemented real VALORANT physics tiers (`Knife 6.75 m/s`, `Rifle 5.40 m/s`, `Shift-Walk 3.38 m/s`) with subtle audible footstep rings when running (`>= 4.0 m/s`) and live speed/stance telemetry in the player hover tooltip.
- Added a permanent architectural **20m Scale Bar** (`20m · Knife 3.0s · Rifle 3.7s`) and an interactive **`Ruler`** drag tool in the docked toolbar measuring real meters and exact Knife/Rifle/Walk rotate times between any two map callouts (live-verified `A-Site → B-Site · 86m · Knife 12.7s · Rifle 15.9s · Walk 25.5s`).
- Verified **29/29 Vitest PASS**, **0 build errors**, `verify:license` PASS, and clean `1280×800` live audit (**0 console errors**).
- **Next iteration (`v1.7`) focus:** Category 1 Core #1 — **Utility Placement & Placeable Ability Intelligence Engine**, prioritizing Placeables (`Vyse Shear/Arc Rose/Razorvine`, `Cypher Trapwire`, `Killjoy Alarmbot/Turret`, `Deadlock Barrier/Sonic Sensor`) with cast-to-inferred-landing 3D aim rays, spatial clusters, and hard `n/N` round ratios.


## v1.7 — Category 1 Core #1: Utility Placement & Placeable Ability Intelligence Engine (Audited & Archived)
- Implemented `src/engine/utilityIntel.ts`, `src/engine/utilityIntel.test.ts`, and the dedicated **`Util`** right-rail intelligence workbench aligned directly with the Devpost Category 1 rubric:
  - **Official Priority Taxonomy**: Prioritizes **Placeables** (`Vyse Shear/Arc Rose/Razorvine`, `Cypher Trapwire`, `Killjoy Alarmbot/Turret`, `Deadlock Barrier/Sonic Sensor`) followed by Recon, Smokes, Stall, and Flashes.
  - **3D Cast-to-Inferred-Landing Spatial Overlay**: Visualizes exact cast rings, dashed 3D aim projection rays, inferred landing diamonds, category density glow, and anti-collision cluster badges directly on the Riot minimap.
  - **Dynamic Multi-Axis Filtering & Cloud9 Self-Scouting**: Filter by Opponent vs **Self-Scout Cloud9**, Side (`ALL / DEF / ATK`), Time Window (`0–20s / 20–40s / 40s+`), Category, Player, and Specific Ability. Live-verified on Sentinels vs Cloud9 (`Zellsis (Vyse) · Razorvine @ B-Main · 8/12R (67%) · 100% 3D AIM`) and Cloud9 Self-Scout (`Xeppaa (Vyse) · Shear @ Mid-Market · 9/10R (90%)`), with actionable `COUNTER` / `SELF-FIX` recommendations and 1-click `Jump Proof ↗`.
- Verified **31/31 Vitest PASS**, **0 build errors**, `verify:license` PASS, and clean `1280×800` live audit (**0 console errors**).
- **Next iteration (`v1.8`) focus:** Category 1 Core #2 — **Operator & Odin Tendency Profiler** tracking buy/possession rates, holder shifts, **aggressive forward angles vs passive holds**, and **`0–20s / 20–40s / 40s+`** time-window splits with sniper sightline map overlays.


## v1.8 — Category 1 Core #2: Operator & Odin Tendency Profiler (Audited & Archived)
- Shipped `src/engine/operatorProfiler.ts`, `src/engine/operatorProfiler.test.ts`, and the dedicated **`Op`** right-rail profiler (`Scout | Util | Op | Live | Data | Brief`) matching the official Devpost Category 1 rubric:
  - **Heavy Weapon Economy & Holder Tracking**: Tracks Operator & Odin round possession rates, primary holders, kills, first bloods, and mid-half possession shifts (live-verified on Sentinels vs Cloud9: `zekken (Jett) · OP · 4R · 4K`, `Zellsis (Vyse) · ODIN · 1R · 0K`, plus Cloud9 Self-Scout 2nd-half Operator rounds).
  - **Time-Window Aggression Split (`0–20s / 20–40s / 40s+`)**: Classifies aggressive forward angles vs passive site/pixel holds and renders a live aggression bar chart (`0–20s: 69% → 20–40s: 25% → 40s+: 34%`) alongside judge-grade summary callouts and `ANTI-OP` counter recommendations.
  - **Map Sniper Reticles & Wall-Occluded Beams**: Clicking any angle card or `Jump Proof ↗` isolates the exact crosshair reticles, wall-occluded sniper sightlines, and time-window pill directly on the Riot minimap.
- Verified **33/33 Vitest PASS**, **0 build errors**, `verify:license` PASS, and clean `1280×800` live audit (**0 console errors**).
- **Next iteration (`v1.9`) focus:** **Turning Points, Climax Detection & Live Win-Probability Scrubber** — real-time `WP%` sparkline above the timeline, automatic detection of pivotal round swings (`First Blood`, `Trade/Untraded`, `Spike Plant`, `Fake Defuse`, `Clutch Swing`), and 1-click peak-moment jumps.


## v1.9 — Turning Points, Climax Detection & Live Win-Probability Scrubber (Audited & Archived)
- Shipped `src/engine/turningPoints.ts` and `src/engine/turningPoints.test.ts` (**36/36 Vitest PASS**):
  - **Live Win-Probability Sparkline (`WP%`)**: Logistic win-probability curve driven by alive differential, live HP pool, active loadout value, and post-plant spike timer pressure, rendered directly above the scrubber with click-to-seek support.
  - **Automatic Climax & Turning-Point Detection (`KEY SWINGS`)**: Surfaces the top 3–5 pivotal swings per round (`FB`, `TRADE/SWING`, `PLANT`, `FAKE` defuse mindgames, `1vX` clutches) with exact timestamps and WP delta; clicking any pill jumps 0.6s pre-roll, pauses, and highlights the turning-point zone (live-verified on Sentinels vs Cloud9 R1: `FB 0:28.4 → PLANT A 0:38.4 → 1v2 1:13.2 → 1v1 1:17.7 → FAKE 1:17.7`).
  - **Dual-Team Live Field Metrics**: Added live alive count, remaining HP pool, alive loadout `$`, and amber Spike detonation countdown (`◆ A 6.3s`) directly in the match banner.
- Verified **36/36 Vitest PASS**, **0 build errors**, `verify:license` PASS, and clean `1280×800` live audit (**0 console errors, 0 overflow**).
- **Next iteration (`v2.0`) focus:** **Tactical Structure & Battle Analysis Layer** — Crossfire pair arcs (intersecting LOS cones), live site split & lurk-pinning readout, kill distance + trade-chain overlay, and subtle label polish around A-Site Spike badges.


## v2.0 — Tactical Structure & Battle Analysis Layer (Audited & Archived · Round 1/10)
- Shipped `src/engine/tacticalStructure.ts` and `src/engine/tacticalStructure.test.ts` (**39/39 Vitest PASS**) to surface real VALORANT macro/micro tactics directly on the 2D board:
  - **Geometric Crossfire Pairs**: Computes wall- & smoke-occluded sightline intersections (`32°–148°`) between teammates and renders translucent crossfire killbox triangles with exact focal angle badges.
  - **Trade-Pair Spacing & Kill Trade Chains**: Connects refrag-ready duos (`<= 12.5m`) and annotates active kill sightlines with exact duel meters plus `TRADED +Xs` / `UNTRADED` refrag discipline pills (live-verified `35.7m · TRADED +0.8s`).
  - **Lurk Pinning & Solo Anchor Halos**: Highlights isolated flank lurkers (`LURK`) and solo site anchors (`ANCHOR`, `>= 25m` separation) with non-overlapping top-anchored badges.
  - **Live Tactical Reasoning Ribbon**: Docked strip showing real-time lane formations (`ATK 0-2-2 · DEF 1-2-2`), active crossfires, local overloads with exact Knife rotate ETA, and lurk-split distance, plus fixed `SPIKE A` badge placement near top-edge plants.
- Verified **39/39 Vitest PASS**, **0 build errors**, `verify:license` PASS, and clean `1280×800` live audit (**0 console errors**).
- **Next iteration (`v2.1` · Round 2/10) focus:** **Coach Fog-of-War POV (`ALL / C9 POV / OPP POV`)** with ghostly Last-Known-Position (`LKP ?`) ghosts for unspotted enemies, plus **Live Team Utility Resource Budget & Per-Player Utility Pips**.


## v2.1 — Coach Fog-of-War POV (`ALL / C9 POV / OPP POV`), LKP Ghosts & Team Utility Budget (Audited & Archived · Round 2/10)
- Shipped `src/engine/fogAndResources.ts` and `src/engine/fogAndResources.test.ts` (**42/42 Vitest PASS**) introducing true information asymmetry and utility resource constraints:
  - **Coach Fog-of-War POV (`ALL | C9 POV | OPP POV`)**: Computes live enemy spotting strictly through wall- & smoke-occluded teammate LOS, friendly Recon pings, recent gunfire/damage, and close sprint footsteps. Unspotted enemies disappear into Fog of War or render as dashed `? LKP (Xs)` ghosts at their last known position, with zero tactical-ring fog leakage (live-verified `OPP POV · 2/5 Spotted · 3 In Fog`).
  - **Team Utility & Resource Budget Strip**: Tracks real-time remaining vs total utility charges and captured Ultimate Orbs for both teams above `LIVE ROSTER` (live-verified R8 `0:18.0`: `Cloud9 7/21` vs `Sentinels 12/18`).
- Resolved audit nits immediately: widened team column to prevent `Sentinels` truncation, eliminated unspotted `LURK` halo leakage in team POV, and clamped top-edge `ANCHOR` pills safely inside canvas bounds.
- Verified **42/42 Vitest PASS**, **0 build errors**, `verify:license` PASS, and clean `1280×800` live audit (**0 console errors**).
- **Next iteration (`v2.2` · Round 3/10) focus:** **Live Territory Control & Chokepoint Ownership Wash** — real-time walkable-corridor space ownership (`C9 %` vs `Contested %` vs `OPP %`) rendered directly inside the official Riot map geometry.


## v2.2 — Live Walkable-Corridor Territory Control & Contested Frontlines (Audited & Archived · Round 3/10)
- Shipped `src/engine/territoryEngine.ts` and `src/engine/territoryEngine.test.ts` (**44/44 Vitest PASS**):
  - Computes real-time spatial ownership across a `64×64` corridor-masked grid combining player proximity, forward aim-vector bonus, and active denial utility into **C9 Cyan**, **OPP Coral**, and **Contested Amber** frontlines with zero wall-bleed.
  - Added the **`Territory`** toggle in the docked toolbar and live **`C9 XX% / OPP YY%`** ownership pill in the Tactical Reasoning Ribbon (live-verified R8 `0:15.0`: `C9 44% / OPP 40%` with Market & B-Main choke glowing amber contested).
- Verified **44/44 Vitest PASS**, **0 build errors**, `verify:license` PASS, and clean `1280×800` live audit (**0 console errors**).
- **Next iteration (`v2.3` · Round 4/10) focus:** **Broadcast War-Room Map Visual Redesign & Label De-Clutter Pass** — crisp architectural wall-edge contour glow, hatched Site Plant boundaries, live Ultimate Orb resource markers (showing contested vs captured state), `Contested` legend swatch, and sharper nameplate anti-collision.


## v2.3 — Broadcast War-Room Map Blueprint Redesign & Ultimate Orb Resources (Audited & Archived · Round 4/10)
- Added `buildWallContourCanvas` (`src/engine/losEngine.ts`) to extract a crisp `256×256` luminous architectural wall-edge contour layer directly from official Riot minimap masks over a high-contrast dark tactical base.
- Added dashed Site Plant perimeter rings around bombsites and live **Ultimate Orb resource markers** (pulsing uncaptured diamond → foreground `◆ +1 ULT · Player` capture badge + `ORB` event log entry), plus expanded the single-row Legend Strip with `Contested` and `Ult Orb` swatches.
- Immediately resolved visual audit findings by rendering `+1 ULT` capture pings in the foreground above player tokens and matching swatch dimensions.
- Verified **44/44 Vitest PASS**, **0 build errors**, `verify:license` PASS, and clean `1280×800` live audit (**0 console errors**).
- **Next iteration (`v2.4` · Round 5/10) focus:** **Head-Coach Live Review Film Room** — instant interrupt-and-bookmark (`B` hotkey / toolbar button), tactical tags (`Over-Rotation`, `Crossfire Broken`, `Lurk Value`, `Op Punish`, `Spacing Error`, `Post-Plant`), auto-attached frame snapshot, 1-click seek-back, and Markdown Coaching Dossier export.


## v2.4 — Head-Coach Interrupt Bookmarks, Film-Room Reel & Markdown Dossier Export (Audited & Archived · Round 5/10)
- Completed the live Head-Coach Film-Room review loop: press **`B`** or click **`+ Mark (B)`** at any millisecond to pause playback, open the inline Bookmark Composer with 6 tactical tags (`Over-Rotation`, `Crossfire`, `Lurk Value`, `Op Punish`, `Spacing / Trade`, `Post-Plant`), and save a timestamped coaching note with an auto-captured composite frame thumbnail.
- Upgraded `BriefPanel.tsx` into **`COACH BRIEF & FILM REEL`** featuring 1-click **`Jump Frame ↗`** bookmark playback and **`Export .md`** full Match Dossier download; fixed `Export .md` right-edge padding inside the 340px sidebar and live-verified `v2.3`'s foreground `◆ +1 ULT · neT` capture badge.
- Verified **44/44 Vitest PASS**, **0 build errors**, `verify:license` PASS, and clean `1280×800` live audit (**0 console errors**).
- **Next iteration (`v2.5` · Round 6/10) focus:** **Multi-Match Cross-Series Aggregation & 5Hz Game Changers Suite** — combine multiple official GRID games on the same map/team into a unified multi-series sample (`e.g. 43–44 rounds across 2 series`) so `Scout`, `Util`, and `Op` deliver true pro-grade sample sizes.


## v2.5 — Multi-Match Cross-Series Aggregation & 5Hz Game Changers Suite (Audited & Archived · Round 6/10)
- Shipped `src/engine/matchAggregator.ts` and `src/engine/matchAggregator.test.ts` (**45/45 Vitest PASS**), added local read-only `/api/grid/aggregate` endpoint in `vite.config.ts`, and added 1-click **`Multi-Series Aggregation`** quick-launch chips to `MatchLibraryModal.tsx` (`⚡ ASCENT 2 matches · 43R`, `⚡ HAVEN 2 matches · 44R`, `⚡ PEARL`, `⚡ ICEBOX`, `⚡ LOTUS`).
- Sequentially renumbers rounds across series on the same map while aligning Cloud9 perspective and preserving 3D ability supplements: live-verified 43-round aggregated Ascent (`Sentinels + G2 Esports`) surfaces cross-series **`Op` Profiler** (`OPERATOR 12/43R (28%)` across `BABYBAY / zekken / Zellsis`) and **`Util` Intel** (`21R · 97 casts · 100% 3D AIM`).
- Fixed `.top-bar` header wrapping on long multi-series titles by adding clean `min-width: 0` ellipsis truncation on `.series-title` / `.series-meta` and locking `.top-controls` to a single row.
- Verified **45/45 Vitest PASS**, **0 build errors**, `verify:license` PASS, and clean `1280×800` live audit (**0 console errors**).
- **Next iteration (`v2.6` · Round 7/10) focus:** Upgrade license-clean built-in static demo payloads (`sampleData.ts`) with full 3D aim rays, Operator/Odin profiles, Ultimate Orbs, and Fake Defuse events so public GitHub Pages visitors see 100% of `v2.x` intelligence without local GRID files, plus modernize the 6-step bilingual **`▶ Auto Tour`**.


## v2.6 — Commercial Static-Demo Parity & 6-Step Panoramic Auto Tour (Audited & Archived · Round 7/10)
- Upgraded the built-in license-clean preview series (`src/engine/sampleData.ts`, zero GRID files) so public GitHub Pages visitors experience 100% of Strata9 `v2.x` intelligence out of the box:
  - Enriched all 14 Ascent & Haven rounds with **3D cast-to-landing aim rays** (`castX/castY`, `inferredLanding: true`), **pre-round Sentinel Placeables** (Killjoy `Turret`/`Nanoswarm`, Cypher `Trapwire`), **Operator & Odin full-buy loadouts**, **real velocity tiers** (`still/walk/run/knife`), **Ultimate Orb captures**, and **Fake Defuse → Stick sequences**.
- Modernized **`▶ Auto Tour`** into a **6-step bilingual commercial walkthrough** operating directly on the active match (Live Territory & Crossfires → `OPP POV` Fog of War → Category 1 Utility 3D Aim Rays → Category 1 Operator/Odin Profiler → Same-Frame Whiteboard Counter + Brief Pin → Match Analytics).
- Caught and fixed `.brand-group > div` stretching the `S9` logo pill during the `1280×800` live visual audit, and defaulted `Util` side filter to `ALL` so single-half previews populate immediately.
- Verified **45/45 Vitest PASS**, **0 build errors**, `verify:license` PASS, and clean `1280×800` live audit (**0 console errors**).
- **Next iteration (`v2.7` · Round 8/10) focus:** **Complete Film-Room Keyboard Shortcuts Modal (`?`)** (`Space / ← → / Shift+← → / [ ] / B / F / T / G / R / W / ?`) and a **100% Bilingual (`中文`) Completeness Audit** eliminating every remaining untranslated label across all panels and canvas HUDs.


## v2.7 — Complete Film-Room Hotkeys Overlay & 100% Bilingual Completeness (Audited & Archived · Round 8/10)
- Shipped `src/components/ShortcutsModal.tsx` with a top-bar **`?`** trigger and wired all 12 film-room hotkeys cleanly (auto-ignoring input/textarea focus):
  - **Playback & Rounds**: `Space` (Play/Pause), `← / →` (±1.0s), `Shift + ←/→` (±5.0s), `[ / ]` (Prev/Next Round);
  - **War-Room Layers**: `B` (Coach Bookmark + Snapshot), `F` (Cycle Fog-of-War POV), `G` (Territory Control), `T` (Tactical Layer), `R` (Distance & Rotate Ruler), `W` (Whiteboard), `?` (Shortcuts Modal), `Esc` (Dismiss).
- Completed a full **100% `中文` localization audit** across the header, match score banner (`进攻/防守`, `手枪/经济/强起/长枪`), POV toolbar & badges, canvas 20m scale bar (`持刀 3.0s · 步枪 3.7s`), player hover tooltip, reasoning ribbon, resource budget, and round pills.
- Live-verified `32×32px` `S9` logo restoration, `54px` single-row `.top-bar`, `F`-key POV cycling, and centered `?` shortcuts modal at `1280×800` with **0 console errors**.
- Verified **45/45 Vitest PASS**, **0 build errors**, `verify:license` PASS.
- **Next iteration (`v2.8` · Round 9/10) focus:** **JetBrains WebStorm Project Config (`.idea/`)**, concrete Anti-AI-Slop **`AI_SHOWCASE.md`** (targeting the \$1,000 `Best AI-Powered Workflow Story` bonus prize), and full bilingual documentation rewrite (`README.md`, `docs/zh/`, `docs/en/`) aligned with the finished `v2.x` system.


## v2.8 — JetBrains WebStorm Integration (`.idea/`), `AI_SHOWCASE.md` & Bilingual Docs Rewrite (Archived · Round 9/10)
- Committed clean, secret-free JetBrains WebStorm project metadata and shared run configurations under `.idea/` (`strata9-valorant.iml`, `modules.xml`, `vcs.xml`, `runConfigurations/Dev_Server.xml`, `Vitest_Suite.xml`, `Verify_License.xml`) while ignoring `.idea/workspace.xml`.
- Authored **`AI_SHOWCASE.md`** for the \$1,000 `Best AI-Powered Workflow Story` bonus track, documenting the 4-step iterative engineering loop across 18 tagged releases and 6 concrete bugs caught and locked down with unit tests or DOM checks.
- Rewrote `README.md`, `docs/zh/01_RESEARCH_AND_PRD.md`, `docs/zh/02_TECH_SPEC.md`, `docs/en/01_RESEARCH_AND_PRD.md`, and `docs/en/02_TECH_SPEC.md` in crisp, grounded prose matching the full `v2.x` architecture and strict GRID zero-redistribution compliance.
- Verified **45/45 Vitest PASS**, **0 build errors**, `verify:license` PASS.
- **Next iteration (`v2.9` · Round 10/10 · Commercial Release Candidate) focus:** Full **multi-viewport (`1280×800` & `1440×900`) end-to-end visual audit** across real VCT Ascent, `5Hz` Cloud9 GC Haven, `OPP POV`, `Util`, `Op`, `Data`, `Brief` export, `中文` mode, and `▶ Auto Tour`; expand unit coverage to `48+` tests; tag **`v2.9`** and verify GitHub Pages deployment.


## v2.9 — Commercial Release Candidate: Multi-Viewport E2E Audit, 49/49 Vitest & Per-Match Film Reels (Round 10/10 Complete)
- Added tick-delta fallback sample-rate inference in `realGridParser.ts` and expanded unit coverage by 4 E2E tests (including real `1Hz` VCT Haven + `5Hz` Cloud9 Game Changers Haven 44-round merge, static-demo Fake Defuse detection, and 3-site Haven Spike countdowns) — reaching **13 test suites / 49/49 Vitest PASS**.
- Passed full **`1280×800` & `1440×900`** live E2E audit across real Sentinels vs Cloud9 Ascent (`Util`, `Op`, `Data`, `Brief` bookmark + unclipped `Export .md`) and **`5Hz` Cloud9 GC vs FlyQuest Red Haven** (**0 console errors**, **0 layout overflow**, `54px` header, `32×32px` logo).
- Fixed the final RC audit finding immediately: scoped **Coach Bookmarks & Pinned Snapshots per `series.id`** so switching between matches never leaks notes across maps while preserving each match's film reel on return.
- Verified **49/49 Vitest PASS**, **0 TypeScript/Vite build errors**, `verify:license` PASS (zero licensed GRID data in git), tagged **`v2.9`**, and pushed to GitHub & GitHub Pages.


## v3.0 — VCT Broadcast Drama FX, Role Identity Badges & Click-to-Spotlight Player Focus (Audited & Archived)
- **Instant Role Identity on Map & Roster**: Added color-coded Role micro-badges (`⚡ Duelist`, `◎ Initiator`, `☁ Controller`, `⛨ Sentinel`) to every alive map token, `LIVE ROSTER` row, and the single-row Legend strip, plus clean bottom-left `OP / OD` heavy-weapon pips.
- **Click-to-Spotlight Player Focus**: Clicking any player on the 2D canvas or in `LIVE ROSTER` spotlights that player with a golden halo, an extended **15-second golden movement trail**, dimmed background tokens, and a bottom-right **Player Spotlight HUD card** showing role, agent, HP, weapon, and round kills/utility.
- **Broadcast Gunfight Tracer & Kill Banner**: Fresh eliminations (`0–1.4s`) now fire glowing white-cored muzzle tracer bolts and expanding shockwave rings (double gold burst on First Blood / Headshot / Operator kills), paired with a crisp top-center **`FIRST BLOOD · Killer [Weapon · HS] ✕ Victim`** broadcast banner.
- **Full-Match Scope Pill & `★ Top Drama` Jump**: Added explicit **`FULL MATCH · 22R`** / **`MULTI-MATCH · 43R`** indicators and a 1-click **`★ Top Drama R#`** button jumping directly to the highest-action full-buy/clutch round.
- Verified **49/49 Vitest PASS**, **0 build errors**, `verify:license` PASS, and clean `1440×900` live visual audit (**0 console errors**).


## v3.1 — Commercial Declutter: Clean-First Default, `Clean / Tactical` Presets & Progressive `Layers ▾` Menu (Audited & Archived)
- Replaced the 11-button stage toolbar with a calm **3-zone commercial layout**: Fog-of-War POV (`ALL | C9 POV | OPP POV`) · Quick View Presets (`Clean | Tactical`) + progressive **`Layers ▾`** dropdown popover (with active-layer counter & 1-click Reset) · Coach Tools (`Ruler | Whiteboard | + Mark (B)`).
- Switched initial default to **`Clean`** mode (Territory wash and Tactical overlays off until toggled) so first-time coaches and judges immediately read an uncluttered blueprint map with role badges and broadcast kill FX.
- Moved `OP / OD` heavy-weapon pips cleanly to bottom-left opposite the top-right `⚡` Role micro-badge.
- Verified **49/49 Vitest PASS**, **0 build errors**, `verify:license` PASS, and clean `1280×800` live audit (**0 console errors**).


## v3.2 — Plain-Language Live Play-by-Play Story Bar & 3-Step Coach Quick-Start Guide (Archived)
- Shipped `src/engine/storyNarration.ts` and `src/engine/storyNarration.test.ts` (**14 suites / 52/52 Vitest PASS**): renders a calm, zero-layout-jump single-line play-by-play narrative in **`Clean`** mode automatically tracking Defuses, Fake Defuses, First Bloods, `1vX` Clutches, Post-Plant countdowns, Ultimate Orb captures, Utility bursts, and Operator watches (bilingual `EN / 中文`).
- Upgraded the `?` overlay into **Quick-Start Guide & Film-Room Shortcuts** featuring a 3-step visual workflow (`01 Read Round & Roles → 02 Scout Util & Operator → 03 Sketch & Export Dossier`) above all 12 hotkeys.
- Verified **52/52 Vitest PASS**, **0 build errors**, `verify:license` PASS.


## v3.3 — Smart Round Filters (`ALL | OP | FULL | 1vX | C9 W`) & Active-Pill Auto-Scroll (Archived)
- Shipped `src/engine/roundFilter.ts` and `src/engine/roundFilter.test.ts` (**15 suites / 54/54 Vitest PASS**), embedding zero-vertical-overhead smart round filter chips (`ALL / OP / FULL / 1vX / C9 W` with live counts) directly beside the round selector strip.
- Added golden Operator/Odin micro-dots, rich bilingual tooltips, and smooth `scrollIntoView` centering whenever `★ Top Drama` or `Jump to Proof` switches rounds across 22R–44R matches.
- Verified **54/54 Vitest PASS**, **0 build errors**, `verify:license` PASS.


## v3.4 — Choreographed Broadcast Director Tour with Interactive `Next ⏭` Pacing (Archived)
- Re-choreographed **`▶ Auto Tour`** into a 6-beat broadcast showcase highlighting the full `v3.0–v3.3` suite:
  - `1/6` Clean Film on `★ Top Drama` round firing live `FIRST BLOOD` FX → `2/6` Player Spotlight on the active Operator/Duelist with 15s golden trail → `3/6` `Tactical` War Room + `OPP POV` Fog-of-War contrast → `4/6` Category 1 Placeables & 3D Aim Rays → `5/6` Category 1 Operator/Odin Profiler → `6/6` Same-Frame Whiteboard Counter pinned into `Brief`.
- Added interactive **`Next ⏭` / `Finish ✓`** and `✕` controls inside the narrator pill so presenters and screen recorders can advance beats in lockstep with live voiceover.
- Verified **54/54 Vitest PASS**, **0 build errors**, `verify:license` PASS.


## v3.5 — Commercial Polish Milestone, Full E2E Visual Audit & Docs Sync (Final Release)
- Synchronized `README.md` and `AI_SHOWCASE.md` across all 25 tagged releases (`v0.1` → `v3.5`), documenting the Clean-first UX, Role Badges, Player Spotlight, VCT Kill FX, Live Story Narration, Smart Round Filters, and Broadcast Director Tour.
- Passed final `1440×900` E2E live browser audit verifying Clean default + Live Story bar, Smart Round filters (`OP / ALL`), 3-Step Quick-Start Guide (`?`), and Choreographed 6-beat Director Tour + `Next ⏭` pacing (**0 console errors, 0 layout overflow**).
- Verified **15 suites / 54/54 Vitest PASS**, **0 TypeScript/Vite build errors**, and **0 licensed GRID files across the entire git history**; tagged **`v3.5`** and deployed to GitHub & GitHub Pages.


## v4.0 — Mobbin-Craft Visual & Progress Indicator System Redesign (Final Polish)
- Elevated Strata9's visual hierarchy and progress telemetry inspired by top dark-mode SaaS patterns cataloged on Mobbin (Better Stack, OpenSea, FLORA, Okta, and Krea AI):
  - **Segmented Tactical Phase Timeline & Scrub Preview**: Upgraded the round scrubber into a color-coded tactical phase track (Default / Control / Execute / Post-Plant / Retake) with 20s tick anchors, luminous cyan fill, floating glassy hover scrub preview (`0:42.4 · A-Site Post-Plant`), and a 14px circular match-progress ring inside `FULL MATCH · 22R`.
  - **SVG Radial Progress Ring System (`src/components/RadialRing.tsx`)**: Replaced flat percentage strings with crisp animated radial gauges across `Scout` rule confidence (`30px`), `Util` `100% 3D AIM` coverage (`14px`) + cluster hit rates (`28px`), and `Op` `OPERATOR` / `ODIN` KPI cards (`38px`).
  - **OpenSea-Style Clickable Micro-Pill Tour Stepper**: Upgraded `▶ Auto Tour` with an interactive 6-dot pill stepper (emerald done dots, elongated glowing cyan active pill, muted upcoming dots) positioned cleanly above the live narration bar.
  - **Better Stack Dark-Mode Elevation & 4px Micro Bars**: Deepened root obsidian surface (`#070B13`), added subtle `1px` top specular hairline highlights on cards/panels, refined Krea-style `4px` gradient progress tracks, and smoothed hover/arc micro-transitions.
- Passed `1440×900` live visual QA across every tab (`0` console errors, `0` layout overflow), **15 suites / 54/54 Vitest PASS**, **0 build errors**, `verify:license` PASS; tagged **`v4.0`**, deployed to GitHub Pages, and re-rendered the synced `Strata9_VCT_Demo_2026.mp4` showcase video.