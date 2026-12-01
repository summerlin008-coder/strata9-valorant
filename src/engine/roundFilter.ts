import type { RoundData } from '../types/telemetry';

export type RoundFilterKind = 'all' | 'heavy' | 'full' | 'clutch' | 'c9win';

export interface RoundTags {
  hasHeavyWeapon: boolean;
  isFullBuy: boolean;
  isClutch: boolean;
  isC9Win: boolean;
}

export function classifyRoundTags(round: RoundData): RoundTags {
  let hasHeavyWeapon = false;
  let isClutch = false;

  for (const tk of round.ticks) {
    let c9Alive = 0;
    let oppAlive = 0;
    for (const p of tk.players) {
      if (p.alive) {
        if (p.team === 'C9') c9Alive++;
        else oppAlive++;
        if (
          !hasHeavyWeapon &&
          (p.hasOperator || p.weapon === 'Operator' || p.hasOdin || p.weapon === 'Odin')
        ) {
          hasHeavyWeapon = true;
        }
      }
    }
    if ((c9Alive === 1 && oppAlive >= 1) || (oppAlive === 1 && c9Alive >= 1)) {
      isClutch = true;
    }
  }

  return {
    hasHeavyWeapon,
    isFullBuy: round.c9Economy === 'full' && round.oppEconomy === 'full',
    isClutch,
    isC9Win: round.winner === 'C9',
  };
}

export function matchesRoundFilter(tags: RoundTags, filter: RoundFilterKind): boolean {
  if (filter === 'all') return true;
  if (filter === 'heavy') return tags.hasHeavyWeapon;
  if (filter === 'full') return tags.isFullBuy;
  if (filter === 'clutch') return tags.isClutch;
  return tags.isC9Win;
}

export function countRoundFilters(rounds: RoundData[]): Record<RoundFilterKind, number> {
  const counts: Record<RoundFilterKind, number> = {
    all: rounds.length,
    heavy: 0,
    full: 0,
    clutch: 0,
    c9win: 0,
  };
  for (const r of rounds) {
    const t = classifyRoundTags(r);
    if (t.hasHeavyWeapon) counts.heavy++;
    if (t.isFullBuy) counts.full++;
    if (t.isClutch) counts.clutch++;
    if (t.isC9Win) counts.c9win++;
  }
  return counts;
}
