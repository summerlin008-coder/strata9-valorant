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
