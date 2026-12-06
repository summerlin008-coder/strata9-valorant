import { describe, expect, it } from 'vitest';
import { worldToMinimap } from '../maps/mapGeometry';
import {
  getActiveAbilities,
  interpolateAngle,
  interpolatePlayers,
  normalizeCoord,
  parseGridInput,
  shortestAngleDiff,
} from './gridParser';
import type { MatchSeries, RoundData } from '../types/telemetry';

describe('gridParser — coordinate & angle math', () => {
  it('normalizes raw world coordinates into [0, 1] and clamps out-of-bounds values', () => {
    expect(normalizeCoord(0, -1000, 1000)).toBeCloseTo(0.5, 5);
    expect(normalizeCoord(-1000, -1000, 1000)).toBeCloseTo(0, 5);
    expect(normalizeCoord(1000, -1000, 1000)).toBeCloseTo(1, 5);
    expect(normalizeCoord(-2500, -1000, 1000)).toBe(0);
    expect(normalizeCoord(5000, -1000, 1000)).toBe(1);
    expect(normalizeCoord(0.42, 0, 100, true)).toBeCloseTo(0.42, 5);
  });

  it('computes shortest-arc angular difference across -PI / +PI wraparound', () => {
    const from = Math.PI - 0.1; // ~3.0416
    const to = -Math.PI + 0.1; // ~-3.0416
    const diff = shortestAngleDiff(from, to);
    expect(diff).toBeCloseTo(0.2, 4);

    // Reverse direction
    const diffRev = shortestAngleDiff(to, from);
    expect(diffRev).toBeCloseTo(-0.2, 4);
  });

  it('interpolates aimRad across -PI / +PI boundary without spinning the long way', () => {
    const from = 3.0;
    const to = -3.0;
    const mid = interpolateAngle(from, to, 0.5);
    // Midpoint between 3.0 and -3.0 via PI should be ~PI (or -PI), NOT 0!
    expect(Math.abs(mid)).toBeGreaterThan(3.0);
  });
});

describe('gridParser — JSONL & JSON parsing', () => {
  it('parses a valid GRID JSONL stream with world bounds normalization', () => {
    const jsonl = [
      JSON.stringify({
        type: 'series-started',
        id: 'vct-test-1',
        title: 'Cloud9 vs Rival',
        map: 'ascent',
        c9TeamName: 'Cloud9',
        oppTeamName: 'Rival',
        bounds: { minX: -1000, maxX: 1000, minY: -1000, maxY: 1000 },
      }),
      JSON.stringify({
        type: 'round-started',
        roundNumber: 1,
        c9Side: 'DEF',
        c9Economy: 'pistol',
        oppEconomy: 'pistol',
      }),
      JSON.stringify({
        type: 'player-position',
        t: 0,
        playerId: 'c9-oxy',
        name: 'OXY',
        team: 'C9',
        agent: 'Jett',
        role: 'Duelist',
        x: 0,
        y: -500,
        aimRad: 0,
        hp: 100,
        alive: true,
        weapon: 'Ghost',
        hasSpike: false,
      }),
      JSON.stringify({
        type: 'player-position',
        t: 1,
        playerId: 'c9-oxy',
        name: 'OXY',
        team: 'C9',
        agent: 'Jett',
        role: 'Duelist',
        x: 500,
        y: 500,
        aimRad: 1.0,
        hp: 100,
        alive: true,
        weapon: 'Ghost',
        hasSpike: false,
      }),
      JSON.stringify({
        type: 'player-used-ability',
        t: 8.5,
        duration: 15,
        team: 'OPP',
        agent: 'Omen',
        playerName: 'Valyn',
        abilityType: 'smoke',
        x: -200,
        y: 200,
        radius: 0.06,
        zone: 'A-Main',
      }),
      JSON.stringify({
        type: 'player-killed-player',
        t: 14.2,
        killer: 'OXY',
        killerTeam: 'C9',
        victim: 'JettOpp',
        victimTeam: 'OPP',
        weapon: 'Ghost',
        kx: 500,
        ky: 500,
        vx: 600,
        vy: 600,
        headshot: true,
      }),
      JSON.stringify({
        type: 'spike-planted',
        t: 38.0,
        site: 'A',
        x: 200,
        y: -200,
        playerName: 'OmenOpp',
      }),
      JSON.stringify({
        type: 'round-ended',
        winner: 'C9',
        winReason: 'spike-defused',
        c9ScoreAfter: 1,
        oppScoreAfter: 0,
        durationSec: 52,
      }),
    ].join('\n');

    const res = parseGridInput(jsonl);
    expect(res.skippedLines).toBe(0);
    expect(res.parsedLines).toBe(8);
    expect(res.warnings).toHaveLength(0);
    expect(res.series.map).toBe('ascent');
    expect(res.series.rounds).toHaveLength(1);

    const r1 = res.series.rounds[0];
    expect(r1.c9Economy).toBe('pistol');
    expect(r1.winner).toBe('C9');
    expect(r1.ticks).toHaveLength(2);
    expect(r1.ticks[0].players[0].x).toBeCloseTo(0.5, 4);
    expect(r1.ticks[0].players[0].y).toBeCloseTo(0.25, 4);
    expect(r1.ticks[1].players[0].x).toBeCloseTo(0.75, 4);
    expect(r1.ticks[1].players[0].y).toBeCloseTo(0.75, 4);
    expect(r1.abilities).toHaveLength(1);
    expect(r1.abilities[0].zone).toBe('A-Main');
    expect(r1.kills).toHaveLength(1);
    expect(r1.kills[0].firstBlood).toBe(true);
    expect(r1.spikeEvents).toHaveLength(1);
    expect(r1.spikeEvents[0].site).toBe('A');
  });

  it('skips malformed JSONL lines gracefully without crashing', () => {
    const dirtyJsonl = [
      '{"type":"series-started","id":"s1","title":"Test","map":"haven"}',
      '{broken json line',
      '',
      '{"notAnEvent": true}',
      '{"type":"unknown-event-xyz"}',
      '{"type":"round-started","roundNumber":1,"c9Side":"ATK"}',
      '{"type":"player-position","t":0.5,"playerId":"p1","name":"Xeppaa","team":"C9","x":0.2,"y":0.8,"aimRad":0}',
      '{"type":"round-ended","winner":"C9","c9ScoreAfter":1,"oppScoreAfter":0,"durationSec":30}',
    ].join('\n');

    const res = parseGridInput(dirtyJsonl);
    expect(res.skippedLines).toBe(3);
    expect(res.warnings.length).toBe(3);
    expect(res.series.map).toBe('haven');
    expect(res.series.rounds).toHaveLength(1);
    expect(res.series.rounds[0].ticks[0].players[0].name).toBe('Xeppaa');
  });

  it('parses a normalized MatchSeries JSON document directly', () => {
    const sample: MatchSeries = {
      id: 'norm-1',
      title: 'Normalized Series',
      map: 'ascent',
      c9TeamName: 'Cloud9',
      oppTeamName: 'TestOpp',
      tournament: 'VCT Americas',
      date: '2026-03-01',
      rounds: [],
    };
    const res = parseGridInput(JSON.stringify(sample));
    expect(res.parsedLines).toBe(1);
    expect(res.skippedLines).toBe(0);
    expect(res.series.id).toBe('norm-1');
  });
});

describe('gridParser — interpolatePlayers & getActiveAbilities', () => {
  const round: RoundData = {
    roundNumber: 1,
    durationSec: 30,
    c9Side: 'DEF',
    winner: 'C9',
    winReason: 'elimination',
    c9ScoreAfter: 1,
    oppScoreAfter: 0,
    c9Economy: 'full',
    oppEconomy: 'full',
    c9LoadoutValue: 21000,
    oppLoadoutValue: 20500,
    ticks: [
      {
        t: 0,
        players: [
          {
            id: 'p1',
            name: 'OXY',
            team: 'C9',
            agent: 'Jett',
            role: 'Duelist',
            x: 0.2,
            y: 0.4,
            aimRad: 3.0,
            hp: 100,
            alive: true,
            weapon: 'Vandal',
            hasSpike: false,
          },
          {
            id: 'p2',
            name: 'DeadPlayer',
            team: 'OPP',
            agent: 'Sova',
            role: 'Initiator',
            x: 0.7,
            y: 0.7,
            aimRad: 0,
            hp: 0,
            alive: false,
            weapon: 'Vandal',
            hasSpike: false,
          },
        ],
      },
      {
        t: 2,
        players: [
          {
            id: 'p1',
            name: 'OXY',
            team: 'C9',
            agent: 'Jett',
            role: 'Duelist',
            x: 0.6,
            y: 0.8,
            aimRad: -3.0,
            hp: 100,
            alive: true,
            weapon: 'Vandal',
            hasSpike: false,
          },
          {
            id: 'p2',
            name: 'DeadPlayer',
            team: 'OPP',
            agent: 'Sova',
            role: 'Initiator',
            x: 0.9,
            y: 0.9,
            aimRad: 1.0,
            hp: 0,
            alive: false,
            weapon: 'Vandal',
            hasSpike: false,
          },
        ],
      },
    ],
    abilities: [
      {
        id: 'ab-1',
        t: 5,
        duration: 15,
        team: 'OPP',
        agent: 'Omen',
        playerName: 'SmokeOpp',
        type: 'smoke',
        x: 0.3,
        y: 0.4,
        radius: 0.055,
        zone: 'A-Main',
      },
      {
        id: 'ab-2',
        t: 10,
        duration: 4,
        team: 'C9',
        agent: 'Sova',
        playerName: 'Xeppaa',
        type: 'recon',
        x: 0.5,
        y: 0.5,
        radius: 0.08,
        zone: 'Mid',
      },
    ],
    kills: [],
    spikeEvents: [],
  };

  it('interpolates live player (x, y) and shortest-arc aimRad, while keeping dead players stationary', () => {
    const mid = interpolatePlayers(round, 1.0);
    const p1 = mid.find((p) => p.id === 'p1')!;
    const p2 = mid.find((p) => p.id === 'p2')!;

    expect(p1.x).toBeCloseTo(0.4, 5);
    expect(p1.y).toBeCloseTo(0.6, 5);
    expect(Math.abs(p1.aimRad)).toBeGreaterThan(3.0);

    // Dead player does not slide
    expect(p2.x).toBeCloseTo(0.7, 5);
    expect(p2.y).toBeCloseTo(0.7, 5);
  });

  it('returns active abilities at a given timestamp with accurate remaining & progress', () => {
    expect(getActiveAbilities(round, 4.9)).toHaveLength(0);

    const at11 = getActiveAbilities(round, 11);
    expect(at11).toHaveLength(2);
    expect(at11[0].event.id).toBe('ab-1');
    expect(at11[0].elapsed).toBeCloseTo(6, 5);
    expect(at11[0].remaining).toBeCloseTo(9, 5);
    expect(at11[0].progress).toBeCloseTo(6 / 15, 5);

    expect(at11[1].event.id).toBe('ab-2');
    expect(at11[1].remaining).toBeCloseTo(3, 5);

    const at18 = getActiveAbilities(round, 18);
    expect(at18).toHaveLength(1);
    expect(at18[0].event.id).toBe('ab-1');
  });
});

describe('gridParser — official Riot world-to-minimap transform', () => {
  it('converts official Ascent & Haven world coordinates to exact maps_meta.json (u, v)', () => {
    // Ascent A Site: worldX = 6153.585, worldY = -6626.2114 -> (0.3501, 0.1425)
    const ascentA = worldToMinimap('ascent', 6153.585, -6626.2114);
    expect(ascentA.x).toBeCloseTo(0.3501, 3);
    expect(ascentA.y).toBeCloseTo(0.1425, 3);

    // Haven C Site: worldX = -2378.1328, worldY = -9010.557 -> (0.4177, 0.8211)
    const havenC = worldToMinimap('haven', -2378.1328, -9010.557);
    expect(havenC.x).toBeCloseTo(0.4177, 3);
    expect(havenC.y).toBeCloseTo(0.8211, 3);
  });

  it('automatically applies Riot official transform in parseGridInput when world coords exceed [0, 1] without custom bounds', () => {
    const jsonl = [
      JSON.stringify({ type: 'series-started', id: 'riot-1', title: 'Riot Raw', map: 'ascent' }),
      JSON.stringify({ type: 'round-started', roundNumber: 1, c9Side: 'DEF' }),
      JSON.stringify({
        type: 'player-position',
        t: 0,
        playerId: 'p-def',
        name: 'OXY',
        team: 'C9',
        // Ascent Defender Spawn: worldX = 1995.2354, worldY = -9744.923 -> u ≈ 0.1318, v ≈ 0.4336
        x: 1995.2354,
        y: -9744.923,
        aimRad: 0,
      }),
      JSON.stringify({
        type: 'spike-planted',
        t: 35,
        site: 'B',
        // Ascent B Site: worldX = -2344.065, worldY = -7548.511 -> u ≈ 0.2855, v ≈ 0.7373
        x: -2344.065,
        y: -7548.511,
        playerName: 'Kairo',
      }),
      JSON.stringify({ type: 'round-ended', winner: 'C9', c9ScoreAfter: 1, oppScoreAfter: 0 }),
    ].join('\n');

    const res = parseGridInput(jsonl);
    expect(res.skippedLines).toBe(0);
    const p = res.series.rounds[0].ticks[0].players[0];
    expect(p.x).toBeCloseTo(0.1318, 3);
    expect(p.y).toBeCloseTo(0.4336, 3);

    const spike = res.series.rounds[0].spikeEvents[0];
    expect(spike.x).toBeCloseTo(0.2855, 3);
    expect(spike.y).toBeCloseTo(0.7373, 3);
  });

  it('explicitly stamps dataSource: demo-preview on every exported built-in preview series', async () => {
    const { BUILTIN_SERIES } = await import('./sampleData');
    const entries = Object.values(BUILTIN_SERIES);
    expect(entries.length).toBeGreaterThanOrEqual(2);
    for (const series of entries) {
      expect(series.dataSource).toBe('demo-preview');
    }
  });
});
