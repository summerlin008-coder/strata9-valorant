import { describe, expect, it } from 'vitest';
import {
  classifyRoundTags,
  countRoundFilters,
  matchesRoundFilter,
} from './roundFilter';
import { BUILTIN_SERIES } from './sampleData';

describe('roundFilter — Smart Round Filtering for Full & Aggregated Matches', () => {
  it('classifies heavy-weapon (Operator/Odin), full-buy, clutch, and C9-win rounds accurately', () => {
    const counts = countRoundFilters(BUILTIN_SERIES.ascent.rounds);
    expect(counts.all).toBe(8);
    expect(counts.heavy).toBeGreaterThanOrEqual(4);
    expect(counts.full).toBeGreaterThanOrEqual(4);
    expect(counts.c9win).toBe(5);
    expect(counts.clutch).toBeGreaterThanOrEqual(1);
  });

  it('filters individual rounds cleanly by each RoundFilterKind', () => {
    const r3 = BUILTIN_SERIES.ascent.rounds[2]; // full-buy Operator round
    const tags = classifyRoundTags(r3);
    expect(tags.hasHeavyWeapon).toBe(true);
    expect(tags.isFullBuy).toBe(true);
    expect(matchesRoundFilter(tags, 'heavy')).toBe(true);
    expect(matchesRoundFilter(tags, 'full')).toBe(true);
    expect(matchesRoundFilter(tags, 'all')).toBe(true);
  });
});
