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
  let c9SoloSec = 0;
  let oppSoloSec = 0;
  let c9WonClutch = false;
  let oppWonClutch = false;

  for (let i = 0; i < round.ticks.length; i++) {
    const tk = round.ticks[i];
    const dt = i > 0 ? Math.max(0, tk.t - round.ticks[i - 1].t) : 0;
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
    if (c9Alive === 1 && oppAlive >= 1) {
      c9SoloSec += dt;
      if (round.winner === 'C9') c9WonClutch = true;
    }
    if (oppAlive === 1 && c9Alive >= 1) {
      oppSoloSec += dt;
      if (round.winner === 'OPP') oppWonClutch = true;
    }
  }

  const isClutch = c9WonClutch || oppWonClutch || c9SoloSec >= 6.0 || oppSoloSec >= 6.0;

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
