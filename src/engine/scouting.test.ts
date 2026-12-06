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

  it('tracks per-round attacker site win rates across halves and excludes unlocated abilities from utility heatmaps', () => {
    const mixedHalfSeries: MatchSeries = {
      id: 'mixed-halves',
      title: 'Mixed Halves Test',
      map: 'ascent',
      c9TeamName: 'Cloud9',
      oppTeamName: 'Opponent',
      tournament: 'Scrim',
      date: '2026-01-01',
      rounds: [
        {
          roundNumber: 1,
          c9Side: 'ATK',
          winner: 'C9',
          winReason: 'spike-detonated',
          c9ScoreAfter: 1,
          oppScoreAfter: 0,
          c9Economy: 'full',
          oppEconomy: 'full',
          durationSec: 40,
          targetSite: 'A',
          ticks: [],
          abilities: [
            {
              id: 'located-1',
              t: 5,
              duration: 12,
              team: 'C9',
              playerName: 'OXY',
              agent: 'Jett',
              abilityName: 'Cloudburst',
              type: 'smoke',
              category: 'smoke',
              x: 0.35,
              y: 0.25,
              radius: 0.05,
              zone: 'A-Main',
            },
            {
              id: 'unlocated-1',
              t: 7,
              duration: 12,
              team: 'OPP',
              playerName: 'johnqt',
              agent: 'Cypher',
              abilityName: 'Trapwire',
              type: 'trap',
              category: 'placeable',
              x: 0.5,
              y: 0.5,
              radius: 0.04,
              zone: 'Unknown',
              unlocated: true,
            },
          ],
          kills: [],
          spikeEvents: [{ t: 25, type: 'planted', site: 'A', x: 0.32, y: 0.22, playerName: 'OXY' }],
          orbCaptures: [],
          defuseAttempts: [],
          damageEvents: [],
          phases: [],
        },
        {
          roundNumber: 13,
          c9Side: 'DEF',
          winner: 'OPP',
          winReason: 'spike-detonated',
          c9ScoreAfter: 6,
          oppScoreAfter: 7,
          c9Economy: 'full',
          oppEconomy: 'full',
          durationSec: 40,
          targetSite: 'A',
          ticks: [],
          abilities: [],
          kills: [],
          spikeEvents: [{ t: 25, type: 'planted', site: 'A', x: 0.32, y: 0.22, playerName: 'zekken' }],
          orbCaptures: [],
          defuseAttempts: [],
          damageEvents: [],
          phases: [],
        },
      ],
    };

    const report = analyzeMatchScouting(mixedHalfSeries);
    const siteA = report.siteSplits.find((s) => s.site === 'A');
    expect(siteA).toBeDefined();
    expect(siteA?.attempts).toBe(2);
    expect(siteA?.wins).toBe(2);
    expect(siteA?.winRatePct).toBe(100);
    expect(report.heatmaps.utilityCasts).toHaveLength(1);
    expect(report.heatmaps.utilityCasts[0].label).toBe('A-Main');
  });
});
