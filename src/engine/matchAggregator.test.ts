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
    expect(agg.rounds[0].sourceRoundNumber).toBe(1);
    expect(agg.rounds[0].sourceGameNumber).toBe(1);
    expect(agg.rounds[m1.rounds.length].roundNumber).toBe(m1.rounds.length + 1);
    expect(agg.rounds[m1.rounds.length].playbookTagEn).toContain('[M2 vs G2 R1]');
    expect(agg.id).toContain('-g1');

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

  it('returns single series cleanly and rejects mismatched maps, duplicates, or incompatible teams', () => {
    const single = mergeSeriesForScouting([BUILTIN_SERIES.haven]);
    expect(single.id).toBe(BUILTIN_SERIES.haven.id);
    expect(() => mergeSeriesForScouting([])).toThrow();
    expect(() => mergeSeriesForScouting([BUILTIN_SERIES.ascent, BUILTIN_SERIES.haven])).toThrow();
    expect(() => mergeSeriesForScouting([BUILTIN_SERIES.ascent, BUILTIN_SERIES.ascent])).toThrow();
    expect(() =>
      mergeSeriesForScouting([
        BUILTIN_SERIES.ascent,
        {
          ...BUILTIN_SERIES.ascent,
          id: 'other-team-ascent',
          seriesId: '9999',
          c9TeamName: 'LOUD',
          oppTeamName: 'NRG',
        },
      ])
    ).toThrow();
    expect(() =>
      mergeSeriesForScouting([
        BUILTIN_SERIES.ascent,
        {
          ...BUILTIN_SERIES.ascent,
          id: 'empty-ascent',
          seriesId: '7777',
          rounds: [],
        },
      ])
    ).toThrow();
  });

  const localDataDir = path.resolve(process.cwd(), '../stl-hackathon-2026-grid-starter');
  const feed2843066 = path.join(localDataDir, 'val/events_2843066_grid.jsonl.zst');
  const sup2843066 = path.join(localDataDir, 'val-ability-supplements/2843066.jsonl.zst');
  const feed2972883 = path.join(localDataDir, 'val/events_2972883_grid.jsonl.zst');
  const sup2972883 = path.join(localDataDir, 'val-ability-supplements/2972883.jsonl.zst');

  it.skipIf(!fs.existsSync(feed2843066) || !fs.existsSync(feed2972883))(
    'merges VCT Haven (2843066 5Hz) + Game Changers Haven (2972883 5Hz) into 40+ rounds',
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
      expect(m1.sampleRateHz).toBe(5);
      expect(m2.sampleRateHz).toBeGreaterThanOrEqual(4);

      const agg = mergeSeriesForScouting([m1, m2]);
      expect(agg.map).toBe('haven');
      expect(agg.rounds.length).toBe(m1.rounds.length + m2.rounds.length);
      expect(agg.rounds.length).toBeGreaterThanOrEqual(40);
      expect(agg.sampleRateHzMin).toBe(5);
      expect(agg.sampleRateHz).toBe(5);
      expect(agg.rounds[0].sampleRateHz).toBe(5);
      expect(agg.rounds[agg.rounds.length - 1].sampleRateHz).toBe(5);
    }
  );

  it('propagates partial-match status through multi-match aggregation and preserves 1-5Hz range', () => {
    const partialAscent = {
      ...BUILTIN_SERIES.ascent,
      id: 'partial-a',
      seriesId: '8888',
      sampleRateHz: 5,
      isPartialMatch: true,
    };
    const fullAscent = {
      ...BUILTIN_SERIES.ascent,
      id: 'full-a',
      seriesId: '8889',
      sampleRateHz: 1,
      isPartialMatch: false,
    };
    const agg = mergeSeriesForScouting([fullAscent, partialAscent]);
    expect(agg.isPartialMatch).toBe(true);
    expect(agg.sampleRateHzMin).toBe(1);
    expect(agg.sampleRateHz).toBe(5);
    expect(agg.rounds[0].sampleRateHz).toBe(1);
    expect(agg.rounds[fullAscent.rounds.length].sampleRateHz).toBe(5);
  });
});
