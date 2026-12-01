import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseRealGridSeries } from './realGridParser';
import { BUILTIN_SERIES } from './sampleData';
import {
  computeLiveDualMetrics,
  computeRoundWinProbCurve,
  detectTurningPoints,
} from './turningPoints';

describe('turningPoints — Win Probability Curve & Climax Turning-Point Engine', () => {
  it('computes bounded [0,1] Win Probability curve ending on the winning side', () => {
    const r1 = BUILTIN_SERIES.ascent.rounds[0];
    const curve = computeRoundWinProbCurve(r1);
    expect(curve.length).toBeGreaterThan(8);
    for (const pt of curve) {
      expect(pt.c9Wp).toBeGreaterThanOrEqual(0);
      expect(pt.c9Wp).toBeLessThanOrEqual(1);
    }
    const last = curve[curve.length - 1];
    if (r1.winner === 'C9') {
      expect(last.c9Wp).toBeGreaterThan(0.9);
    } else {
      expect(last.c9Wp).toBeLessThan(0.1);
    }
  });

  it('detects First Blood & Spike Plant turning points and live dual-team metrics', () => {
    const r1 = BUILTIN_SERIES.ascent.rounds[0];
    const tps = detectTurningPoints(r1, 'ascent', 'Cloud9', 'Vortex');
    expect(tps.some((t) => t.kind === 'first-blood')).toBe(true);
    expect(tps.some((t) => t.kind === 'spike-plant')).toBe(true);

    const metrics = computeLiveDualMetrics(r1, 5);
    expect(metrics.c9Alive).toBe(5);
    expect(metrics.oppAlive).toBe(5);
    expect(metrics.c9WpPct + metrics.oppWpPct).toBe(100);
  });

  it('detects Fake Defuse & live post-plant Spike countdown on upgraded static demo', () => {
    const r1 = BUILTIN_SERIES.ascent.rounds[0];
    const tps = detectTurningPoints(r1, 'ascent', 'Cloud9', 'Vortex');
    expect(tps.some((t) => t.kind === 'fake-defuse')).toBe(true);

    const postPlant = computeLiveDualMetrics(r1, 40);
    expect(postPlant.spikePlantedSite).toBe('A');
    expect(postPlant.spikeRemainingSec).not.toBeNull();
    expect(postPlant.spikeRemainingSec!).toBeGreaterThan(30);
    expect(postPlant.spikeRemainingSec!).toBeLessThanOrEqual(45);
  });

  it('tracks Haven 3-site Spike countdown cleanly on C-Site plant', () => {
    const r4 = BUILTIN_SERIES.haven.rounds[3];
    const postPlant = computeLiveDualMetrics(r4, 36);
    expect(postPlant.spikePlantedSite).toBe('C');
    expect(postPlant.spikeRemainingSec).not.toBeNull();
  });

  const feed2775984 = path.resolve(
    process.cwd(),
    '../stl-hackathon-2026-grid-starter/val/events_2775984_grid.jsonl.zst'
  );
  it.skipIf(!fs.existsSync(feed2775984))(
    'detects real First Blood, Spike Plant & Fake Defuse climax in Sentinels vs Cloud9 R1',
    () => {
      const series = parseRealGridSeries(new Uint8Array(fs.readFileSync(feed2775984)), {
        gameNumber: 1,
      });
      const r1 = series.rounds[0];
      const tps = detectTurningPoints(r1, series.map, series.c9TeamName, series.oppTeamName);
      expect(tps.some((t) => t.kind === 'first-blood')).toBe(true);
      expect(tps.some((t) => t.kind === 'spike-plant')).toBe(true);
      expect(tps.some((t) => t.kind === 'fake-defuse')).toBe(true);
    }
  );
});
