# Cross-Model Adversarial Audit & Verification Ledger (`v4.0` → `v5.0.0`)

> Independent multi-round adversarial code, Fog-of-War causality, security, and live-UI audits conducted against `strata9-valorant` prior to `v5.0.0` release.

---

## Summary Trajectory

| Milestone | Auditor Engine | Mode & Evidence Scope | Total Score | Verdict | Key Deltas |
|---|---|---|---:|---|---|
| **Round 11** (`11A–11I`) | GPT-6.2 Astra (`gpt-6.2-astra`) | Unclipped `<77 KB` linearly chained source audit across parser, Fog POV, local bridge, UI/canvas, and truth scripts | **92 / 100** | **HOLD** (`< 93`) | Identified ability first-observed timeline parity, `blindAge` flash/recon timing masking, parser first-bind `deltaGames` scoping, unlocated casts, CSV EOF check, and loopback CSRF/Host guards. |
| **Round 12** | Independent Clean-Context Gemini Auditor | Unclipped `<53 KB` source slices across 14 files + 6 live Chromium screenshots (`1280×720` & `390×844`) + Vitest & Playwright outputs *(GPT-6.2 Astra paused at HTTP 429 `api_key_spend_limit_exceeded`; transitioned with user approval)* | **97 / 100** | **PASS** (`>= 93`) | Verified all Round 11 HOLD closures + Simultaneous-First-Observation Multi-Ability Twin test (`SHA-256` identical in Fog POV); flagged 4 remaining P2 polish items. |
| **Round 12 Post-Audit Closure** | Local Verification Gates | Patch closure of all 4 P2 findings + new `scouting.test.ts` multi-half / unlocated unit test | Verified | **PASS** | `tsc -b`, 17 Vitest suites (`72` tests), `verify:license`, `verify:truth --require-dist`, and `test:browser` all pass with zero errors. |

---

## Pillar Breakdown (Round 11 HOLD → Round 12 PASS)

| Pillar | Max | Round 11 (Astra) | Round 12 (Gemini) | Post-Fix Summary |
|---|---:|---:|---:|---|
| 1. Parser & GRID Fidelity | 25 | 23 | **24** | Closed `deltaGames` first-bind lock, pre-skip `series-ended-game` score reconciliation, full-line `classifyJsonlFeedBytes` (`>64 KiB`), `gameplayClosed` cutoff after `game-ended-round`, and `TrackedPlayer.hasValidPos` / `unlocated: true` separation. Post-audit P2 closure fixed multi-half attacker win rates and `unlocated` heatmap exclusion in `src/engine/scouting.ts`. |
| 2. Fog-of-War POV Isolation & Causality | 20 | 16 | **19** | Closed chronological `abilityFirstObservedAt` & `onsetObservedAbilityIds` across engine, narration, scrubber, canvas, and event log (zero `?? ab.t` fallback), zero-redacted unobserved onset timing even when caster is spotted, `reason === 'los'` for orb/spike actors, `settledSpikeT` ceiling on `detonated`, dead enemy `maskedDead` freeze, and `slicePrefixRoundAt(k.t)` on kill endpoint checks. |
| 3. Local Bridge Security & Resource Guards | 20 | 20 | **20** | Enforced loopback `Host`, `Sec-Fetch-Site: cross-site`, and `Origin` `403` checks before `/api/grid/*` dispatch; `/api/grid/aggregate` fail-fast `404` canceling sibling child workers; `realpath` + `O_NOFOLLOW` + `(dev, ino)` + CSV premature EOF (`totalRead !== st.size`) rejection. |
| 4. UI, Canvas & Visual Craft (`1280×720` & `390×844`) | 17 | 16 | **16** | Closed atomic `wbDesiredSeqRef` / `wbPaintedSeqRef` dataset reset wipe, unified focus/heavy pip label padding, mobile `<640px` header wrap & scrubber fit (`overflowX: false`), `FIRST BLOOD` pill overflow, and gated `desiredRenderSeqRef` / `wbDesiredSeqRef` increments strictly to callback identity changes. |
| 5. Verification, Truth Guard & Regression Tests | 18 | 17 | **18** | Hardened `scripts/verify_truth.mjs` with `dist/` symlink rejection, normalized containment, and entry-JS `gridParse.worker-*.js` reference validation; expanded Vitest (`17` files / `72` assertions) and Playwright twin tests (`test:browser`). |
| **Total** | **100** | **92** | **97** | **PASS (`>= 93`)** |

---

## Audit Chain Evidence & IDs

- **Round 11 OpenAI `gpt-6.2-astra` Responses Chain (`11A`–`11I`):**
  - `11A`: `resp_0078dbd997f19766006b154e60b34087d1b74f1ebb9c727ee1`
  - `11B`: `resp_0078dbd997f19766006b154e97267087d19889b0a2777cb4ff`
  - `11C`: `resp_0078dbd997f19766006b154ecb30fc87d193cbd06809e351e3`
  - `11D`: `resp_0078dbd997f19766006b154efe5ec087d19cb0ae6f16781e9c`
  - `11E`: `resp_0078dbd997f19766006b154f23803887d1bd265e67dbc668cb`
  - `11F`: `resp_0078dbd997f19766006b154f48813487d1a24ea5ed864f5f72`
  - `11G`: `resp_0078dbd997f19766006b154f64edd087d1b9722d0b6e266ac9`
  - `11H`: `resp_0078dbd997f19766006b154fa2b21087d184d78546af447ee0`
  - `11I`: `resp_0078dbd997f19766006b154fc4255c87d18c51164c52a0441d` → **`92/100 HOLD`**
- **Round 12 Transition Note:** OpenAI Batch `12A` returned `HTTP 429: api_key_spend_limit_exceeded` (`key_DltYvonYRmgX6uyX`). With explicit user approval, Round 12 unclipped verification continued via an independent clean-context Gemini auditor (`97/100 PASS`).

---

## Round 11 → Round 12 Closures & Post-Audit Polish

1. **Unified Causal Observation Ledger (`fogAndResources.ts`, `storyNarration.ts`, `TimelineScrubber.tsx`, `TacticalMapCanvas.tsx`, `App.tsx`)**:
   - Eliminated all `?? ab.t` timestamp fallbacks in event logs and scrubber pins; enemy abilities appear only once `obsT <= currentTime` and sort deterministically by `(obsT, id)`.
   - Zero-redacted unobserved onset timing (`duration: 0`, `elapsed: 0`, `remaining: 0`, `progress: 0`) even if caster identity becomes visible mid-round; `TacticalMapCanvas` freezes smoke/flash/recon progress arcs on `blindAge`.
   - Required strict visual `reason === 'los'` (never recon) for orb captor, spike planter, and spike defuser attribution; bounded `plantedPointKnown` at `settledSpikeT`; froze killed enemy coordinates at chronologically latest death position (`maskedDead`).
   - Updated `fogAndResources.ts` kill endpoint lookup to use `slicePrefixRoundAt(k.t)` consistently.
2. **Official GRID Parser Hardening (`realGridParser.ts`, `gridParse.worker.ts`, `scouting.ts`, `utilityIntel.ts`, `matchAggregator.ts`)**:
   - Scoped first-bind `targetGameId` selection against `seriesStateDelta.games` on multi-game feeds; reconciled terminal board scores on late `series-ended-game`; enforced `gameplayClosed` cutoff after `game-ended-round`.
   - Added `TrackedPlayer.hasValidPos` and marked positionless casts `unlocated: true` (`zone: 'Unknown'`, `revealsLocation: false`), counted in `utilityIntel.ts` category tallies while excluded from spatial scatter, Fog raycasting, and `scouting.ts` heatmaps.
   - Passed full decoded bytes (removing any 64 KiB prefix chop) into `classifyJsonlFeedBytes`; fixed `scouting.ts` `buildSiteSplits` to evaluate attacker side per round across half swaps.
3. **Bridge, Truth Guard & Canvas Stability (`vite.config.ts`, `gridBridgeHelpers.ts`, `verify_truth.mjs`, `TacticalMapCanvas.tsx`)**:
   - Rejected disallowed `Host`, cross-origin `Origin`, and `Sec-Fetch-Site: cross-site` requests with HTTP `403`; enforced `Unexpected EOF` rejection when `totalRead !== st.size`; verified `dist/` is non-symlinked and entry JS explicitly references an emitted `gridParse.worker-*.js` bundle.
   - Fixed whiteboard dataset-reset clear sequencing and gated `desiredRenderSeqRef` / `wbDesiredSeqRef` increments strictly on callback identity changes.

---

## Explicit Honest Boundaries

1. **Filesystem TOCTOU Boundary (`gridBridgeHelpers.ts` / `gridBridgeWorker.ts`):** Path validation (`realpath`, `lstat`/`fstat`, `O_NOFOLLOW`, `(dev, ino)` match, size/EOF verification) assumes a stationary local `STL_DATA_DIR` tree; Node.js does not expose Linux `openat2(RESOLVE_NO_SYMLINKS)` against hostile concurrent directory swaps between `realpath` and `open`.
2. **LRU Cache Accounting (`vite.config.ts`):** `MAX_CACHE_SERIALIZED_BYTES` (`192 MiB`) bounds cached UTF-8 JSON payload size rather than full V8 heap overhead of transient parsed objects during decoding.
3. **Degraded LOS Fallback (`losEngine.ts` / `fogAndResources.ts`):** When a map walkability PNG mask is not yet loaded (`walkMask === null`), visibility degrades safely to proximity radius (`<= 0.09`) plus active smoke occlusion rather than full wall raycasting.
4. **Non-Worker Fallback Cap (`App.tsx`):** Environments without Web Worker support are limited to 4 MiB raw / 8 MiB decoded uncompressed feeds and reject `.zst` decompression.
5. **2D Minimap Projection & Feed Fidelity (`realGridParser.ts`):** Vertical aim (`view.z`) is projected onto bounded 2D landing distance along walkable corridors rather than full 3D mesh raymarching; streams without ability supplements remain `cast-only` (`inferredLanding`) or `unlocated`.
