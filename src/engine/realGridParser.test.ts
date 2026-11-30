import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyGridAbility, parseRealGridSeries } from './realGridParser';

describe('realGridParser — GRID JSONL & Ability Supplement engine', () => {
  it('classifies Category 1 priority placeables, smokes, recon, flashes, and stall accurately', () => {
    expect(classifyGridAbility('shear').category).toBe('placeable');
    expect(classifyGridAbility('trapwire').category).toBe('placeable');
    expect(classifyGridAbility('alarmbot').category).toBe('placeable');
    expect(classifyGridAbility('recon-bolt').category).toBe('recon');
    expect(classifyGridAbility('dark-cover').category).toBe('smoke');
    expect(classifyGridAbility('paranoia').category).toBe('flash');
    expect(classifyGridAbility('guided-salvo').category).toBe('stall');
    expect(classifyGridAbility('lockdown', 'ULTIMATE').category).toBe('placeable');
  });

  it('parses synthetic GRID envelopes with partial state merges, ! undo skip, and supplement quality rules', () => {
    const t0 = '2025-04-24T23:14:50.000Z';
    const tFreeze = '2025-04-24T23:15:00.000Z';
    const tAbil = '2025-04-24T23:15:10.000Z';
    const tKill = '2025-04-24T23:15:18.000Z';
    const tWin = '2025-04-24T23:15:22.000Z';

    const fullGame = {
      id: 'g-1',
      sequenceNumber: 1,
      map: { name: 'ascent' },
      segments: [{ sequenceNumber: 1 }],
      teams: [
        {
          id: '79',
          name: 'Cloud9',
          side: 'attacker',
          score: 0,
          players: [
            {
              id: '101',
              name: 'OXY',
              character: { id: 'yoru', name: 'yoru' },
              alive: true,
              currentHealth: 100,
              money: 200,
              loadoutValue: 4100,
              position: { x: 4000, y: -5000 },
              inventory: { items: [{ id: 'vandal', name: 'Vandal' }] },
            },
          ],
        },
        {
          id: '1079',
          name: 'Sentinels',
          side: 'defender',
          score: 0,
          players: [
            {
              id: '201',
              name: 'zekken',
              character: { id: 'jett', name: 'jett' },
              alive: true,
              currentHealth: 100,
              money: 300,
              loadoutValue: 5700,
              position: { x: 5500, y: -7600 },
              inventory: { items: [{ id: 'operator', name: 'Operator' }] },
            },
          ],
        },
      ],
    };

    const feedLines = [
      JSON.stringify({
        occurredAt: t0,
        seriesId: '999999',
        events: [
          { id: 'e0', type: 'game-started-round', action: 'started', seriesState: { games: [fullGame] }, includesFullState: true },
        ],
      }),
      JSON.stringify({
        occurredAt: tFreeze,
        seriesId: '999999',
        events: [
          { id: 'e1', type: 'round-ended-freezetime', action: 'ended', seriesState: { games: [fullGame] }, includesFullState: true },
          // Undo event must be ignored cleanly
          { id: 'e1b', type: 'player-!purchased-item', action: '!purchased', seriesState: { games: [fullGame] }, includesFullState: false },
        ],
      }),
      JSON.stringify({
        occurredAt: tAbil,
        seriesId: '999999',
        events: [
          {
            id: 'ev-abil-1',
            type: 'player-used-ability',
            action: 'used',
            actor: { id: '201', state: { name: 'zekken', teamId: '1079', game: { position: { x: 5500, y: -7600 } } } },
            target: { id: 'cloudburst' },
            seriesState: { games: [{ id: 'g-1', teams: fullGame.teams }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: tKill,
        seriesId: '999999',
        events: [
          {
            id: 'ev-kill-1',
            type: 'player-killed-player',
            action: 'killed',
            actor: {
              id: '201',
              state: { name: 'zekken', teamId: '1079', game: { position: { x: 5500, y: -7600 } } },
              stateDelta: { round: { weaponKills: { operator: 1 } } },
            },
            target: {
              id: '101',
              state: { name: 'OXY', teamId: '79', game: { position: { x: 4200, y: -5100 } } },
            },
            seriesState: { games: [{ id: 'g-1', teams: fullGame.teams }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: tWin,
        seriesId: '999999',
        events: [
          {
            id: 'ev-win-1',
            type: 'team-won-round',
            action: 'won',
            actor: { id: '1079', stateDelta: { round: { winType: 'opponentEliminated' } } },
            seriesState: {
              games: [
                {
                  id: 'g-1',
                  teams: [
                    { id: '79', score: 0 },
                    { id: '1079', score: 1 },
                  ],
                },
              ],
            },
          },
        ],
      }),
    ].join('\n');

    // Supplement with gap_exceeded so parser MUST pick closest frame (frame_before) over interpolated
    const supLine = JSON.stringify({
      series_id: '999999',
      game_id: 'g-1',
      grid_event_id: 'ev-abil-1',
      in_grid: true,
      occurred_at: tAbil,
      player_id: '201',
      ability: 'cloudburst',
      slot: 'ABILITY_1',
      frame_before: { offset_ms: -40, position: { x: 5400, y: -7500, z: 200 }, view: { x: 0, y: 1, z: 0 }, velocity: { x: 0, y: 0, z: 0 } },
      frame_after: { offset_ms: 2500, position: { x: 0, y: 0, z: 0 }, view: { x: 1, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 } },
      interpolated: { position: { x: 0, y: 0, z: 0 }, view: { x: 1, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 } },
      quality: 'gap_exceeded',
    });

    const match = parseRealGridSeries(feedLines, { supplementInput: supLine });
    expect(match.map).toBe('ascent');
    expect(match.c9TeamName).toBe('Cloud9');
    expect(match.oppTeamName).toBe('Sentinels');
    expect(match.rounds).toHaveLength(1);
    expect(match.rounds[0].winner).toBe('OPP');
    expect(match.rounds[0].kills[0].weapon).toBe('Operator');
    expect(match.rounds[0].kills[0].distanceMeters).toBeGreaterThan(20);
    expect(match.rounds[0].abilities[0].supplementQuality).toBe('gap_exceeded');
    expect(match.rounds[0].abilities[0].inferredLanding).toBe(true);
    // zekken held Operator on tick 0
    const zekken = match.rounds[0].ticks[0].players.find((p) => p.name === 'zekken');
    expect(zekken?.hasOperator).toBe(true);
  });

  const localDataDir = path.resolve(process.cwd(), '../stl-hackathon-2026-grid-starter');
  const feed2775984 = path.join(localDataDir, 'val/events_2775984_grid.jsonl.zst');
  const sup2775984 = path.join(localDataDir, 'val-ability-supplements/2775984.jsonl.zst');
  const feed2972883 = path.join(localDataDir, 'val/events_2972883_grid.jsonl.zst');
  const sup2972883 = path.join(localDataDir, 'val-ability-supplements/2972883.jsonl.zst');

  it.skipIf(!fs.existsSync(feed2775984))(
    'parses real official Sentinels vs Cloud9 (2775984 Game 1 Ascent 13-9) end-to-end',
    () => {
      const feedBytes = new Uint8Array(fs.readFileSync(feed2775984));
      const supBytes = fs.existsSync(sup2775984) ? new Uint8Array(fs.readFileSync(sup2775984)) : null;

      const match = parseRealGridSeries(feedBytes, {
        gameNumber: 1,
        supplementInput: supBytes,
        tournament: 'VCT Americas - Stage 1 2025',
        stage: 'Playoffs',
        date: '2025-04-25',
      });

      expect(match.map).toBe('ascent');
      expect(match.c9TeamName).toBe('Cloud9');
      expect(match.oppTeamName).toBe('Sentinels');
      expect(match.rounds).toHaveLength(22);
      expect(match.hasAbilitySupplement).toBe(true);

      const last = match.rounds[match.rounds.length - 1];
      expect(last.c9ScoreAfter).toBe(9);
      expect(last.oppScoreAfter).toBe(13);

      // Verify real Operator rounds (Sentinels zekken holds Op in multiple rounds)
      const opRounds = match.rounds.filter((r) =>
        r.ticks.some((tk) => tk.players.some((p) => p.hasOperator))
      );
      expect(opRounds.length).toBeGreaterThanOrEqual(6);

      // Verify real ability casts + supplement join
      const totalAbilities = match.rounds.reduce((acc, r) => acc + r.abilities.length, 0);
      expect(totalAbilities).toBeGreaterThan(500);
      const joinedSup = match.rounds.reduce(
        (acc, r) => acc + r.abilities.filter((a) => a.supplementQuality !== 'grid_only').length,
        0
      );
      expect(joinedSup).toBeGreaterThan(400);
    }
  );

  it.skipIf(!fs.existsSync(feed2972883))(
    'parses real official 5Hz Cloud9 GC vs FlyQuest Red (2972883 Game 1 Haven 9-13)',
    () => {
      const feedBytes = new Uint8Array(fs.readFileSync(feed2972883));
      const supBytes = fs.existsSync(sup2972883) ? new Uint8Array(fs.readFileSync(sup2972883)) : null;

      const match = parseRealGridSeries(feedBytes, {
        gameNumber: 1,
        supplementInput: supBytes,
        tournament: 'Game Changers NA - Split 2 2026',
        stage: 'Swiss',
        date: '2026-07-20',
      });

      expect(match.map).toBe('haven');
      expect(match.c9TeamName).toBe('Cloud9 GC');
      expect(match.oppTeamName).toBe('FlyQuest Red');
      expect(match.sampleRateHz).toBe(5);
      expect(match.rounds).toHaveLength(22);
    }
  );
});
