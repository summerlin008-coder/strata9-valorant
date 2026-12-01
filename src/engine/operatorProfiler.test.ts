import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeOperatorProfile } from './operatorProfiler';
import { parseRealGridSeries } from './realGridParser';
import { BUILTIN_SERIES } from './sampleData';

describe('operatorProfiler — Category 1 Operator & Odin Tendency Profiler', () => {
  it('profiles Operator rounds cleanly on built-in Ascent preview (Self-Scout Cloud9)', () => {
    const report = analyzeOperatorProfile(BUILTIN_SERIES.ascent, {
      team: 'C9',
      side: 'ALL',
      weapon: 'operator',
      timeWindow: 'all',
    });

    expect(report.teamName).toBe('Cloud9');
    expect(report.opRounds).toBeGreaterThanOrEqual(3);
    expect(report.holders.some((h) => h.playerName === 'OXY' && h.weapon === 'Operator')).toBe(true);
    expect(report.clusters.length).toBeGreaterThan(0);

    // Built-in static demo parity: both Operator and Odin + Placeables + Orbs + Fake Defuse
    const bothReport = analyzeOperatorProfile(BUILTIN_SERIES.ascent, {
      team: 'C9',
      side: 'ALL',
      weapon: 'all',
      timeWindow: 'all',
    });
    expect(bothReport.odinRounds).toBeGreaterThanOrEqual(2);
    expect(BUILTIN_SERIES.ascent.hasAbilitySupplement).toBe(true);
    expect(BUILTIN_SERIES.ascent.rounds[0].abilities.some((a) => a.category === 'placeable')).toBe(true);
    expect((BUILTIN_SERIES.ascent.rounds[0].orbCaptures ?? []).length).toBeGreaterThanOrEqual(1);
    expect((BUILTIN_SERIES.ascent.rounds[0].defuseAttempts ?? []).some((d) => d.type === 'stop')).toBe(true);
  });

  const localDataDir = path.resolve(process.cwd(), '../stl-hackathon-2026-grid-starter');
  const feed2775984 = path.join(localDataDir, 'val/events_2775984_grid.jsonl.zst');
  const sup2775984 = path.join(localDataDir, 'val-ability-supplements/2775984.jsonl.zst');

  it.skipIf(!fs.existsSync(feed2775984))(
    'profiles real Sentinels zekken Operator & Zellsis Odin across 0-20s / 20-40s windows',
    () => {
      const series = parseRealGridSeries(new Uint8Array(fs.readFileSync(feed2775984)), {
        gameNumber: 1,
        supplementInput: fs.existsSync(sup2775984)
          ? new Uint8Array(fs.readFileSync(sup2775984))
          : null,
      });

      const report = analyzeOperatorProfile(series, {
        team: 'OPP',
        side: 'ALL',
        weapon: 'all',
        timeWindow: 'all',
      });

      expect(report.teamName).toBe('Sentinels');
      expect(report.opRounds).toBeGreaterThanOrEqual(4);
      expect(report.odinRounds).toBeGreaterThanOrEqual(1);
      expect(report.holders.some((h) => h.playerName === 'zekken' && h.weapon === 'Operator')).toBe(true);
      expect(report.holders.some((h) => h.playerName === 'Zellsis' && h.weapon === 'Odin')).toBe(true);
      expect(report.clusters.length).toBeGreaterThan(0);

      // Cloud9 Self-Scout also captures Cloud9's own Operator rounds on 2nd-half Defense
      const c9Report = analyzeOperatorProfile(series, {
        team: 'C9',
        side: 'ALL',
        weapon: 'all',
        timeWindow: 'all',
      });
      expect(c9Report.teamName).toBe('Cloud9');
      expect(c9Report.opRounds).toBeGreaterThanOrEqual(2);
    }
  );
});
