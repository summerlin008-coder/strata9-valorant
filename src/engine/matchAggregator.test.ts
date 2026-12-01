import { describe, expect, it } from 'vitest';
import { mergeSeriesForScouting } from './matchAggregator';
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
});
