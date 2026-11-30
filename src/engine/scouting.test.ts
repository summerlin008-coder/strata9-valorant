import { describe, expect, it } from 'vitest';
import { ASCENT_SERIES, HAVEN_SERIES } from './sampleData';
import { analyzeMatchScouting } from './scouting';
import type { MatchSeries } from '../types/telemetry';

describe('scouting — analyzeMatchScouting', () => {
  it('ranks Top-3 Primary Match-Day Rules in descending score order with bilingual fields', () => {
    const report = analyzeMatchScouting(ASCENT_SERIES);
    expect(report.rules.length).toBeGreaterThanOrEqual(3);

    for (let i = 1; i < report.rules.length; i++) {
      expect(report.rules[i - 1].score).toBeGreaterThanOrEqual(report.rules[i].score);
    }

    const top3 = report.rules.slice(0, 3);
    for (const rule of top3) {
      expect(rule.id).toBeTruthy();
      expect(rule.title).toBeTruthy();
      expect(rule.ifCondition).toBeTruthy();
      expect(rule.thenCounter).toBeTruthy();
      expect(rule.summaryZh).toBeTruthy();
      expect(rule.ifZh).toBeTruthy();
      expect(rule.thenZh).toBeTruthy();
      expect(rule.confidencePct).toBeGreaterThan(0);
      expect(rule.proofRoundNumber).toBeGreaterThanOrEqual(1);
    }
  });

  it('detects Ascent A-Main early utility tell with accurate hit/total counts', () => {
    const report = analyzeMatchScouting(ASCENT_SERIES);
    const aTell = report.rules.find((r) => r.id === 'early-a-util-tell');
    expect(aTell).toBeDefined();
    expect(aTell?.category).toBe('utility');
    expect(aTell?.hits).toBe(5);
    expect(aTell?.total).toBe(6);
    expect(aTell?.confidencePct).toBe(83);
    expect(aTell?.proofZone).toBe('A-Main');
  });

  it('detects B-Main eco rush tendency on opponent eco rounds', () => {
    const report = analyzeMatchScouting(ASCENT_SERIES);
    const ecoRush = report.rules.find((r) => r.id === 'opp-eco-b-rush');
    expect(ecoRush).toBeDefined();
    expect(ecoRush?.category).toBe('economy');
    expect(ecoRush?.hits).toBe(2);
    expect(ecoRush?.total).toBe(2);
    expect(ecoRush?.confidencePct).toBe(100);
    expect(ecoRush?.proofRoundNumber).toBe(2);
  });

  it('computes accurate A/B/C site splits and 10-second utility histogram buckets', () => {
    const ascentReport = analyzeMatchScouting(ASCENT_SERIES);
    expect(ascentReport.siteSplits).toHaveLength(2);
    const totalShare = ascentReport.siteSplits.reduce((acc, s) => acc + s.sharePct, 0);
    expect(totalShare).toBe(100);

    const havenReport = analyzeMatchScouting(HAVEN_SERIES);
    expect(havenReport.siteSplits).toHaveLength(3);
    expect(havenReport.siteSplits.map((s) => s.site)).toEqual(['A', 'B', 'C']);

    expect(ascentReport.utilityHistogram).toHaveLength(10);
    expect(ascentReport.utilityHistogram[0].bucketLabel).toBe('0-10s');
    expect(ascentReport.utilityHistogram[9].bucketLabel).toBe('90-100s');
    const totalCasts = ascentReport.utilityHistogram.reduce(
      (acc, b) => acc + b.c9Count + b.oppCount,
      0
    );
    expect(totalCasts).toBeGreaterThan(0);
  });

  it('handles an empty MatchSeries safely without throwing', () => {
    const emptySeries: MatchSeries = {
      id: 'empty',
      title: 'Empty Scrim',
      map: 'ascent',
      c9TeamName: 'Cloud9',
      oppTeamName: 'Opponent',
      tournament: 'Scrim',
      date: '2026-01-01',
      rounds: [],
    };

    const report = analyzeMatchScouting(emptySeries);
    expect(report.rules).toEqual([]);
    expect(report.siteSplits.every((s) => s.attempts === 0 && s.sharePct === 0)).toBe(true);
    expect(report.economySplits.every((e) => e.c9Rounds === 0 && e.oppRounds === 0)).toBe(true);
    expect(report.utilityHistogram).toHaveLength(10);
    expect(report.heatmaps.openingDuels).toEqual([]);
    expect(report.heatmaps.defaultFootprint).toEqual([]);
    expect(report.heatmaps.utilityCasts).toEqual([]);
  });
});
