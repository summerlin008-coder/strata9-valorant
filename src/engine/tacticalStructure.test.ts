import { describe, expect, it } from 'vitest';
import type { PlayerSample, RoundData } from '../types/telemetry';
import { analyzeTacticalFrame, annotateKillChains } from './tacticalStructure';

function makePlayer(overrides: Partial<PlayerSample>): PlayerSample {
  return {
    id: 'p1',
    name: 'P1',
    team: 'C9',
    agent: 'Omen',
    role: 'Controller',
    x: 0.3,
    y: 0.3,
    aimRad: 0,
    hp: 100,
    alive: true,
    weapon: 'Vandal',
    hasSpike: false,
    ...overrides,
  };
}

describe('tacticalStructure — Crossfires, Trade Pairs, Lurks & Local Overload', () => {
  it('detects a true ~90° geometric crossfire pair locking a choke', () => {
    const pA = makePlayer({ id: 'a', name: 'Zellsis', team: 'OPP', x: 0.27, y: 0.84, aimRad: -Math.PI / 2 });
    const pB = makePlayer({ id: 'b', name: 'zekken', team: 'OPP', x: 0.39, y: 0.72, aimRad: Math.PI });
    const round = { c9Side: 'ATK', kills: [], ticks: [], abilities: [], spikeEvents: [] } as unknown as RoundData;

    const analysis = analyzeTacticalFrame([pA, pB], round, 'ascent', null, []);
    expect(analysis.crossfires.length).toBe(1);
    expect(analysis.crossfires[0].angleDeg).toBeGreaterThanOrEqual(75);
    expect(analysis.crossfires[0].angleDeg).toBeLessThanOrEqual(105);
  });

  it('detects isolated lurker pinning + 4v1 local overload with rotate ETA', () => {
    // 4 C9 attackers hitting B-Site/B-Main + 1 lurker far up A-Main
    const players: PlayerSample[] = [
      makePlayer({ id: 'c1', name: 'OXY', team: 'C9', x: 0.36, y: 0.72 }),
      makePlayer({ id: 'c2', name: 'v1c', team: 'C9', x: 0.38, y: 0.74 }),
      makePlayer({ id: 'c3', name: 'Xeppaa', team: 'C9', x: 0.35, y: 0.75 }),
      makePlayer({ id: 'c4', name: 'neT', team: 'C9', x: 0.39, y: 0.71 }),
      makePlayer({ id: 'c5', name: 'mitch', team: 'C9', x: 0.49, y: 0.2 }), // Lurking A-Main (~75m away!)
      // 1 DEF on B, 2 DEF still at A-Site (far rotate!)
      makePlayer({ id: 'o1', name: 'Zellsis', team: 'OPP', x: 0.28, y: 0.74 }),
      makePlayer({ id: 'o2', name: 'bang', team: 'OPP', x: 0.35, y: 0.15 }),
      makePlayer({ id: 'o3', name: 'N4RRATE', team: 'OPP', x: 0.25, y: 0.16 }),
    ];
    const round = { c9Side: 'ATK', kills: [], ticks: [], abilities: [], spikeEvents: [] } as unknown as RoundData;

    const analysis = analyzeTacticalFrame(players, round, 'ascent', null, []);
    expect(analysis.isolatedUnits.some((u) => u.playerName === 'mitch' && u.roleKind === 'lurk')).toBe(true);
    expect(analysis.overload).not.toBeNull();
    expect(analysis.overload?.atkCount).toBe(4);
    expect(analysis.overload?.defCount).toBe(1);
    expect(analysis.overload?.rotateEtaSec).toBeGreaterThan(8);
    expect(analysis.tradePairs.length).toBeGreaterThan(0);
  });

  it('annotates traded vs untraded kill chains within the 4.0s refrag window', () => {
    const round = {
      kills: [
        { t: 20, killer: 'OXY', killerTeam: 'C9', victim: 'zekken', victimTeam: 'OPP', weapon: 'Vandal', kx: 0.3, ky: 0.3, vx: 0.4, vy: 0.3, headshot: true, firstBlood: true },
        { t: 22.1, killer: 'Zellsis', killerTeam: 'OPP', victim: 'OXY', victimTeam: 'C9', weapon: 'Phantom', kx: 0.42, ky: 0.35, vx: 0.3, vy: 0.3, headshot: false, firstBlood: false },
        { t: 35, killer: 'v1c', killerTeam: 'C9', victim: 'bang', victimTeam: 'OPP', weapon: 'Vandal', kx: 0.3, ky: 0.7, vx: 0.28, vy: 0.75, headshot: true, firstBlood: false },
      ],
    } as unknown as RoundData;

    const chains = annotateKillChains(round);
    expect(chains[0].tradeStatus).toBe('traded');
    expect(chains[0].tradedInSec).toBeCloseTo(2.1, 1);
    expect(chains[0].traderName).toBe('Zellsis');
    expect(chains[2].tradeStatus).toBe('untraded');
  });
});
