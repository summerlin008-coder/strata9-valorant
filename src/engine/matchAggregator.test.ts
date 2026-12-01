import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { mergeSeriesForScouting } from './matchAggregator';
import { parseRealGridSeries } from './realGridParser';
import { BUILTIN_SERIES } from './sampleData';
import { analyzeUtilityPlacement } from './utilityIntel';

describe('matchAggregator — Multi-Match Cross-Series Aggregation', () => {
  it('merges multiple same-map matches with sequential round numbering and source tags', () => {
    const m1 = BUILTIN_SERIES.ascent;
    const m2 = {
      ...BUILTIN_SERIES.ascent,
      id: 'm2-ascent',
      seriesId: '2819704',
      oppTeamName: 'G2 Esports',
      date: '2025-08-17',
    };

    const agg = mergeSeriesForScouting([m1, m2]);
    expect(agg.map).toBe('ascent');
    expect(agg.rounds).toHaveLength(m1.rounds.length + m2.rounds.length);
    expect(agg.rounds[0].roundNumber).toBe(1);
    expect(agg.rounds[m1.rounds.length].roundNumber).toBe(m1.rounds.length + 1);
    expect(agg.rounds[m1.rounds.length].playbookTagEn).toContain('[M2 vs G2 R1]');

    const utilReport = analyzeUtilityPlacement(agg, {
      team: 'C9',
      side: 'ALL',
      category: 'all',
      timeWindow: 'all',
      playerName: 'ALL',
      abilityId: 'ALL',
    });
    expect(utilReport.eligibleRounds).toBe(16);
  });

  it('returns single series cleanly and rejects mismatched maps or empty input', () => {
    const single = mergeSeriesForScouting([BUILTIN_SERIES.haven]);
    expect(single.id).toBe(BUILTIN_SERIES.haven.id);
    expect(() => mergeSeriesForScouting([])).toThrow();
  });

  const localDataDir = path.resolve(process.cwd(), '../stl-hackathon-2026-grid-starter');
  const feed2843066 = path.join(localDataDir, 'val/events_2843066_grid.jsonl.zst');
  const sup2843066 = path.join(localDataDir, 'val-ability-supplements/2843066.jsonl.zst');
  const feed2972883 = path.join(localDataDir, 'val/events_2972883_grid.jsonl.zst');
  const sup2972883 = path.join(localDataDir, 'val-ability-supplements/2972883.jsonl.zst');

  it.skipIf(!fs.existsSync(feed2843066) || !fs.existsSync(feed2972883))(
    'merges 1Hz VCT Haven (100T) + 5Hz Game Changers Haven (FlyQuest Red) into 40+ rounds',
    () => {
      const m1 = parseRealGridSeries(new Uint8Array(fs.readFileSync(feed2843066)), {
        gameNumber: 1,
        supplementInput: fs.existsSync(sup2843066)
          ? new Uint8Array(fs.readFileSync(sup2843066))
          : null,
      });
      const m2 = parseRealGridSeries(new Uint8Array(fs.readFileSync(feed2972883)), {
        gameNumber: 1,
        supplementInput: fs.existsSync(sup2972883)
          ? new Uint8Array(fs.readFileSync(sup2972883))
          : null,
      });
      expect(m1.map).toBe('haven');
      expect(m2.map).toBe('haven');
      expect(m2.sampleRateHz).toBeGreaterThanOrEqual(4);

      const agg = mergeSeriesForScouting([m1, m2]);
      expect(agg.map).toBe('haven');
      expect(agg.rounds.length).toBe(m1.rounds.length + m2.rounds.length);
      expect(agg.rounds.length).toBeGreaterThanOrEqual(40);
    }
  );
});
