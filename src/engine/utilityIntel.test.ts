import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseRealGridSeries } from './realGridParser';
import { BUILTIN_SERIES } from './sampleData';
import { analyzeUtilityPlacement } from './utilityIntel';

describe('utilityIntel — Category 1 Utility Placement & Placeable Intelligence', () => {
  it('computes opponent and self-scout utility clusters with exact n/N round ratios', () => {
    const report = analyzeUtilityPlacement(BUILTIN_SERIES.ascent, {
      team: 'OPP',
      side: 'ALL',
      category: 'all',
      timeWindow: 'all',
      playerName: 'ALL',
      abilityId: 'ALL',
    });

    expect(report.eligibleRounds).toBe(8);
    expect(report.totalCasts).toBeGreaterThan(10);
    expect(report.clusters.length).toBeGreaterThan(0);
    for (const cl of report.clusters) {
      expect(cl.roundsHit).toBeLessThanOrEqual(cl.eligibleRounds);
      expect(cl.roundRatePct).toBe(Math.round((cl.roundsHit / cl.eligibleRounds) * 100));
    }

    const selfReport = analyzeUtilityPlacement(BUILTIN_SERIES.ascent, {
      team: 'C9',
      side: 'DEF',
      category: 'all',
      timeWindow: '0-20',
      playerName: 'ALL',
      abilityId: 'ALL',
    });
    expect(selfReport.teamName).toBe('Cloud9');
    expect(selfReport.eligibleRounds).toBe(8);

    // Category chip counts must reflect non-category filters (timeWindow) and All must equal their sum
    const placeableOnly = analyzeUtilityPlacement(BUILTIN_SERIES.ascent, {
      team: 'OPP',
      side: 'ALL',
      category: 'placeable',
      timeWindow: 'all',
      playerName: 'ALL',
      abilityId: 'ALL',
    });
    const sumCategories = Object.values(placeableOnly.categoryCounts).reduce((a, b) => a + b, 0);
    expect(placeableOnly.allCategoryTotal).toBe(sumCategories);
    expect(placeableOnly.allCategoryTotal).toBeGreaterThan(placeableOnly.totalCasts);

    const earlyOnly = analyzeUtilityPlacement(BUILTIN_SERIES.ascent, {
      team: 'OPP',
      side: 'ALL',
      category: 'placeable',
      timeWindow: '0-20',
      playerName: 'ALL',
      abilityId: 'ALL',
    });
    expect(earlyOnly.allCategoryTotal).toBeLessThan(placeableOnly.allCategoryTotal);

    // has3DAim must require inferredLanding (valid 3D view), not merely a supplement match
    const noViewSeries = {
      ...BUILTIN_SERIES.ascent,
      rounds: BUILTIN_SERIES.ascent.rounds.slice(0, 1).map((r) => ({
        ...r,
        abilities: r.abilities.map((ab) => ({ ...ab, inferredLanding: false, viewX: undefined, viewY: undefined })),
      })),
    };
    const noViewReport = analyzeUtilityPlacement(noViewSeries, {
      team: 'OPP',
      side: 'ALL',
      category: 'all',
      timeWindow: 'all',
      playerName: 'ALL',
      abilityId: 'ALL',
    });
    expect(noViewReport.clusters.every((c) => c.has3DAim === false)).toBe(true);
    expect(noViewReport.supplementCoveragePct).toBe(0);

    // XY-only or missing has3DView flag must NOT claim 3D AIM even when inferredLanding is true
    const xyOnlySeries = {
      ...BUILTIN_SERIES.ascent,
      rounds: BUILTIN_SERIES.ascent.rounds.slice(0, 1).map((r) => ({
        ...r,
        abilities: r.abilities.map((ab, idx) => ({
          ...ab,
          inferredLanding: true,
          has3DView: idx === 0 ? false : undefined,
          viewZ: undefined,
        })),
      })),
    };
    const xyOnlyReport = analyzeUtilityPlacement(xyOnlySeries, {
      team: 'OPP',
      side: 'ALL',
      category: 'all',
      timeWindow: 'all',
      playerName: 'ALL',
      abilityId: 'ALL',
    });
    expect(xyOnlyReport.clusters.every((c) => c.has3DAim === false)).toBe(true);
    expect(xyOnlyReport.supplementCoveragePct).toBe(0);
  });

  const localDataDir = path.resolve(process.cwd(), '../stl-hackathon-2026-grid-starter');
  const feed2775984 = path.join(localDataDir, 'val/events_2775984_grid.jsonl.zst');
  const sup2775984 = path.join(localDataDir, 'val-ability-supplements/2775984.jsonl.zst');

  it.skipIf(!fs.existsSync(feed2775984))(
    'extracts real Sentinels DEF Placeable utility clusters (Zellsis Vyse) with 3D aim rays',
    () => {
      const series = parseRealGridSeries(new Uint8Array(fs.readFileSync(feed2775984)), {
        gameNumber: 1,
        supplementInput: fs.existsSync(sup2775984)
          ? new Uint8Array(fs.readFileSync(sup2775984))
          : null,
      });

      const report = analyzeUtilityPlacement(series, {
        team: 'OPP',
        side: 'DEF',
        category: 'placeable',
        timeWindow: 'all',
        playerName: 'ALL',
        abilityId: 'ALL',
      });

      expect(report.teamName).toBe('Sentinels');
      expect(report.eligibleRounds).toBe(12);
      expect(report.totalCasts).toBeGreaterThan(15);
      expect(report.supplementCoveragePct).toBeGreaterThan(70);
      expect(report.clusters.some((c) => c.playerName === 'Zellsis')).toBe(true);
    }
  );
});
