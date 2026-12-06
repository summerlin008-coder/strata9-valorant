# Strata9 Design System (`DESIGN.md`)

> Calibrated against dark-mode operational & telemetry interfaces cataloged on **Mobbin**, **Linear**, **Raycast**, and **Better Stack**.

---

## 1. Color Tokens

| Token | Hex / Value | Role |
| --- | --- | --- |
| `--bg-root` | `#070B13` | Deep obsidian canvas background |
| `--bg-panel` | `#0E1523` | Primary panel & card surface (`1px` hairline top specular) |
| `--bg-elevated` | `#152034` | Interactive controls, segment wells & hover surfaces |
| `--border-subtle` | `rgba(148, 163, 184, 0.14)` | Crisp 1px structural hairline borders |
| `--c9-blue` | `#00AEEF` | Primary CTA, active selection & Cloud9 team accent |
| `--opp-coral` | `#FF4655` | Opponent team & threat/elimination semantic color |
| `--emerald` | `#10B981` | Positive confidence, Placeables & defuse state |
| `--amber` | `#F59E0B` | Spike timer, Operator/Odin reticles & contested territory |

---

## 2. Typography & Numeric Discipline

- **UI Sans:** `Inter, -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif`
- **Tabular Monospace:** `'SF Mono', ui-monospace, SFMono-Regular, Menlo, monospace`
- **Mandatory Numeric Alignment:** All round clocks, percentages (`WP%`, `n/N`), distances (`m`), speeds (`m/s`), HP, loadout values (`$`), and scores MUST enforce `font-variant-numeric: tabular-nums`.

---

## 3. Spatial Layout & Responsive Breakpoints

### Desktop (`>= 961px` · Target `1280×720` & `1440×900`)
- Single-row top broadcast bar (`<= 52px` height, `32×32px` locked logo via `flex: 0 0 32px`, zero wrapping).
- Workspace grid: `grid-template-columns: minmax(0, 1fr) 340px` with `min-width: 0; overflow: hidden` on `.replay-column` and `.scrubber-panel`.
- **Focal Map Priority (`1280×720`):** Keep `.tactical-canvas-wrap` `>= 405px` tall at `720px` viewport height by compacting timeline controls & pairing `WP%` sparkline + `KEY SWINGS` tightly.

### Mobile (`<= 960px` · Target `390×844`)
- Vertical document stack: `.app-shell { height: auto; min-height: 100vh; overflow-y: auto; overflow-x: hidden; }` and `.workspace-grid { grid-template-columns: minmax(0, 1fr); }`.
- Responsive 2-row top bar: crisp `<640px` brand wrapping (orphan `series-sep` hidden on wrap) and tightened vertical rhythm keeping `.timeline-track` + primary controls reachable above `y = 844` with zero horizontal clipping (`scrollWidth <= innerWidth`).
- Square tactical map viewport: `width: 100%; aspect-ratio: 1 / 1; min-height: 340px`, followed by full-width scrubber and full-width 6-tab right-rail workbench.

---

## 4. Annotation & Anti-Slop Guardrails

- **No Map Occlusion:** `.canvas-top-left-stack` uses compact framing (`max-width: 225px` on wide desktop gutters), `.canvas-top-right-stack .kill-broadcast-banner` maintains crisp padding without border clip, `.tour-narrator-pill` docks cleanly outside the bottom scale bar / bombsite zone, and `Util`/`Op` cluster callout pills de-conflict against player tokens and focus/heavy pips.
- **Anti-Template Restraint:** No decorative purple/cyan card walls, no `→` suffixes on action buttons, no ALL-CAPS eyebrow clutter above every heading, and zero ungrounded placeholder or dummy Latin filler text.
- **Verified Screen Captures (`docs/screenshots/`):**
  - Desktop `1280×720`: [Scout Rules](docs/screenshots/v5_desktop_scout.png) · [Utility 3D Rays](docs/screenshots/v5_desktop_util.png) · [Operator Profiler](docs/screenshots/v5_desktop_op.png) · [Fog-of-War POV](docs/screenshots/v5_desktop_fog_pov.png)
  - Mobile `390×844`: [Header & Map Stage](docs/screenshots/v5_mobile_top.png) · [Utility Workbench](docs/screenshots/v5_mobile_util.png)
