import { describe, expect, it } from 'vitest';
import type { PlayerSample } from '../types/telemetry';
import type { WalkabilityMask } from './losEngine';
import { computeTerritoryField } from './territoryEngine';

function p(overrides: Partial<PlayerSample>): PlayerSample {
  return {
    id: 'p1',
    name: 'P1',
    team: 'C9',
    agent: 'Omen',
    role: 'Controller',
    x: 0.2,
    y: 0.5,
    aimRad: 0,
    hp: 100,
    alive: true,
    weapon: 'Vandal',
    hasSpike: false,
    ...overrides,
  };
}

describe('territoryEngine — Live Walkable Corridor Territory Ownership', () => {
  it('assigns balanced territory control and contested frontlines cleanly inside walkable mask', () => {
    const mask: WalkabilityMask = {
      width: 64,
      height: 64,
      data: new Uint8Array(64 * 64).fill(1),
    };
    const players = [
      p({ id: 'c1', team: 'C9', x: 0.25, y: 0.5, aimRad: 0 }),
      p({ id: 'c2', team: 'C9', x: 0.3, y: 0.4, aimRad: 0 }),
      p({ id: 'o1', team: 'OPP', x: 0.75, y: 0.5, aimRad: Math.PI }),
      p({ id: 'o2', team: 'OPP', x: 0.7, y: 0.6, aimRad: Math.PI }),
    ];

    const field = computeTerritoryField(players, [], mask, 48);
    expect(field.c9Pct).toBeGreaterThan(35);
    expect(field.oppPct).toBeGreaterThan(35);
    expect(field.c9Pct + field.oppPct + field.contestedPct).toBe(100);
  });

  it('respects wall mask by leaving non-walkable wall cells strictly 0', () => {
    const data = new Uint8Array(32 * 32);
    // Only right half is walkable
    for (let y = 0; y < 32; y++) {
      for (let x = 16; x < 32; x++) {
        data[y * 32 + x] = 1;
      }
    }
    const mask: WalkabilityMask = { width: 32, height: 32, data };
    const field = computeTerritoryField([p({ id: 'c1', team: 'C9', x: 0.75, y: 0.5 })], [], mask, 32);
    // Left half must remain 0
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 16; x++) {
        expect(field.cells[y * 32 + x]).toBe(0);
      }
    }
    expect(field.c9Pct).toBe(100);
  });
});
