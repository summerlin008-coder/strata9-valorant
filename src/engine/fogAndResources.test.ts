import { describe, expect, it } from 'vitest';
import type { PlayerSample, RoundData } from '../types/telemetry';
import {
  computeDualResourceBudget,
  computePovVisibility,
  hasClearLos,
} from './fogAndResources';
import type { WalkabilityMask } from './losEngine';

function createSplitWallMask(size = 100, wallX = 50): WalkabilityMask {
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      data[y * size + x] = x === wallX ? 0 : 1;
    }
  }
  return { width: size, height: size, data };
}

function p(overrides: Partial<PlayerSample>): PlayerSample {
  return {
    id: 'p1',
    name: 'P1',
    team: 'C9',
    agent: 'Omen',
    role: 'Controller',
    x: 0.3,
    y: 0.5,
    aimRad: 0,
    hp: 100,
    alive: true,
    weapon: 'Vandal',
    hasSpike: false,
    ...overrides,
  };
}

describe('fogAndResources — Coach Fog-of-War POV, LKP Ghosts & Utility Budget', () => {
  it('blocks LOS through a solid wall or active smoke sphere', () => {
    const mask = createSplitWallMask(100, 50);
    expect(hasClearLos(mask, 0.3, 0.5, 0.7, 0.5, [])).toBe(false);
    expect(hasClearLos(mask, 0.2, 0.5, 0.4, 0.5, [])).toBe(true);
    expect(
      hasClearLos(mask, 0.2, 0.5, 0.4, 0.5, [{ x: 0.3, y: 0.5, radius: 0.04 }])
    ).toBe(false);
  });

  it('hides enemies behind walls in team POV and falls back to LKP ghost when prior cast exists', () => {
    const mask = createSplitWallMask(100, 50);
    const players = [
      p({ id: 'c1', name: 'OXY', team: 'C9', x: 0.3, y: 0.5, aimRad: 0 }),
      p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.42, y: 0.5, aimRad: Math.PI }), // visible
      p({ id: 'o2', name: 'bang', team: 'OPP', x: 0.72, y: 0.5, aimRad: Math.PI }), // behind wall
    ];
    const round = {
      abilities: [
        {
          id: 'a1',
          t: 8,
          duration: 14,
          team: 'OPP',
          agent: 'Omen',
          playerName: 'bang',
          type: 'smoke',
          x: 0.65,
          y: 0.45,
          castX: 0.7,
          castY: 0.48,
          radius: 0.04,
          zone: 'A-Main',
        },
      ],
      kills: [],
      damageEvents: [],
      orbCaptures: [],
    } as unknown as RoundData;

    const vis = computePovVisibility(players, round, 14, 'C9', mask, []);
    expect(vis.enemiesSpotted).toBe(1);
    expect(vis.enemiesInFog).toBe(1);
    expect(vis.byPlayerId.get('o1')?.status).toBe('spotted');
    expect(vis.byPlayerId.get('o2')?.status).toBe('lkp');
    expect(vis.byPlayerId.get('o2')?.lkpAgeSec).toBeCloseTo(6.0, 1);
  });

  it('tracks dual-team utility depletion, smokes, orbs, and live heavy weapons', () => {
    const players = [
      p({ id: 'c1', team: 'C9', hasOperator: false }),
      p({ id: 'o1', team: 'OPP', hasOperator: true, weapon: 'Operator' }),
    ];
    const round = {
      abilities: [
        { id: '1', t: 2, team: 'C9', type: 'smoke', category: 'smoke' },
        { id: '2', t: 5, team: 'C9', type: 'recon', category: 'recon' },
        { id: '3', t: 10, team: 'OPP', type: 'wall', category: 'placeable' },
        { id: '4', t: 25, team: 'OPP', type: 'smoke', category: 'smoke' },
      ],
      orbCaptures: [{ t: 9, team: 'C9', playerName: 'neT', x: 0.4, y: 0.2, zone: 'A-Main' }],
    } as unknown as RoundData;

    const budget = computeDualResourceBudget(players, round, 15);
    expect(budget.c9.utilSpent).toBe(2);
    expect(budget.c9.smokesUsed).toBe(1);
    expect(budget.c9.orbsCaptured).toBe(1);
    expect(budget.opp.utilSpent).toBe(1);
    expect(budget.opp.placeablesUsed).toBe(1);
    expect(budget.opp.heavyWeaponsAlive).toBe(1);
  });
});
