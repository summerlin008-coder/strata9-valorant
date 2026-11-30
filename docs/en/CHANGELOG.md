# Strata9 Changelog

## v0.1 — Coach Research, Competitor Tear-Down & Bilingual Spec Archive
- Mapped Tier-1 VALORANT coaching workflows (Cloud9 / VCT pre-match prep) and isolated the core bottleneck: compressing raw telemetry into 3 high-signal rules per map without manual tagging fatigue.
- Benchmarked RIB.gg, ValoPlant, and VLR.gg to anchor Strata9's wedge: **GRID 2D spatial replay + deterministic If/Then scouting + same-frame coach whiteboard**.
- Archived bilingual PRD & Technical Specification under `docs/zh/` and `docs/en/`.
- **Next iteration (`v0.2`) focus:** Scaffold Vite + React + TypeScript + Vitest, ship fault-tolerant GRID JSONL parser, realistic Ascent & Haven pro series telemetry, structured vector map geometry, and a silky 60fps interpolated 2D replay canvas.
