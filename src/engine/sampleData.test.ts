import { describe, expect, it } from 'vitest';
import { BUILTIN_SERIES } from './sampleData';

describe('BUILTIN_SERIES runtime provenance & geometry validation', () => {
  it('tags all built-in preview series as demo-preview with complete bounded coordinates', () => {
    const entries = Object.entries(BUILTIN_SERIES);
    expect(entries.length).toBeGreaterThanOrEqual(2);

    for (const [mapKey, series] of entries) {
      expect(series.map).toBe(mapKey);
      expect(series.dataSource).toBe('demo-preview');
      expect(series.isCompleteCoverage).toBe(true);
      expect(series.isPartialMatch).not.toBe(true);
      expect(series.sampleRateHz ?? 0).toBeGreaterThan(0);
      expect(series.rounds.length).toBeGreaterThan(0);

      for (const r of series.rounds) {
        expect(r.dataSource).toBe('demo-preview');
        expect(r.durationSec).toBeGreaterThan(0);
        expect(r.ticks.length).toBeGreaterThan(0);
        for (const tk of r.ticks) {
          for (const pl of tk.players) {
            expect(pl.x).toBeGreaterThanOrEqual(0);
            expect(pl.x).toBeLessThanOrEqual(1);
            expect(pl.y).toBeGreaterThanOrEqual(0);
            expect(pl.y).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });
});
