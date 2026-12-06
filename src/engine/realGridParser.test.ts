import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  classifyGridAbility,
  classifyJsonlFeedBytes,
  FeedLimitError,
  parseRealGridSeries,
  peekGridMapId,
  validateDecodedLineBounds,
} from './realGridParser';
import { analyzeUtilityPlacement } from './utilityIntel';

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

    // Audited 19 real GRID supplement IDs + apostrophe aliases + explicit unknown fallback
    const expectedCases: Array<[string, string | undefined, string]> = [
      ['stars', 'ABILITY_1', 'placeable'],
      ["viper's-pit", 'ULTIMATE', 'smoke'],
      ["hunter's-fury", 'ULTIMATE', 'ultimate'],
      ['nebula-dissipate', 'ABILITY_2', 'smoke'],
      ['nova-pulse', 'ABILITY_1', 'stall'],
      ['gravity-well', 'ABILITY_2', 'stall'],
      ['boom-bot', 'ABILITY_1', 'recon'],
      ['relay-bolt', 'ABILITY_1', 'stall'],
      ['undercut', 'ABILITY_1', 'stall'],
      ['headhunter', 'ABILITY_1', 'movement'],
      ['regrowth', 'ABILITY_1', 'stall'],
      ['healing-orb', 'ABILITY_2', 'stall'],
      ['steel-garden', 'ULTIMATE', 'ultimate'],
      ['annihilation', 'ULTIMATE', 'ultimate'],
      ['dimensional-drift', 'ULTIMATE', 'ultimate'],
      ['from-the-shadows', 'ULTIMATE', 'ultimate'],
      ['null-cmd', 'ULTIMATE', 'ultimate'],
      ['kill-contract', 'ULTIMATE', 'ultimate'],
      ['resurrection', 'ULTIMATE', 'ultimate'],
      ['unrecognized-future-gadget', 'ABILITY_1', 'unknown'],
      ['unmapped-future-ult', 'ULTIMATE', 'unknown'],
    ];
    for (const [id, slot, cat] of expectedCases) {
      expect(classifyGridAbility(id, slot).category).toBe(cat);
    }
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
      expect(match.isPartialMatch).toBe(false);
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
      expect(match.isPartialMatch).toBe(false);
    }
  );

  it('drops incomplete truncated rounds, preserves 0 scores, keeps 200ms 5Hz ticks, and wall-occludes direct placeables', () => {
    const baseGame = {
      id: 'g-trunc',
      sequenceNumber: 1,
      map: { name: 'ascent' },
      segments: [{ sequenceNumber: 1 }],
      teams: [
        {
          id: '1079',
          name: 'Sentinels',
          side: 'defender',
          score: 0,
          players: [
            {
              id: '201',
              name: 'Zellsis',
              character: { id: 'vyse', name: 'vyse' },
              alive: true,
              currentHealth: 100,
              position: { x: 2000, y: -5000 },
            },
          ],
        },
        {
          id: '79',
          name: 'Cloud9',
          side: 'attacker',
          score: 0,
          players: [
            {
              id: '101',
              name: 'OXY',
              character: { id: 'jett', name: 'jett' },
              alive: true,
              currentHealth: 100,
              position: { x: 4000, y: -5000 },
            },
          ],
        },
      ],
    };

    const lines = [
      // Round 1: completes normally with Cloud9 at 0 score and Sentinels winning
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:00.000Z',
        seriesId: '888888',
        events: [{ id: 'r1-s', type: 'game-started-round', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:10.000Z',
        seriesId: '888888',
        events: [{ id: 'r1-f', type: 'round-ended-freezetime', seriesState: { games: [baseGame] } }],
      }),
      // Regular 200ms 5Hz clock samples (must NOT be thinned to 2.5Hz)
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:10.200Z',
        seriesId: '888888',
        events: [{ id: 'r1-t1', type: 'game-set-gameClock', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:10.400Z',
        seriesId: '888888',
        events: [{ id: 'r1-t2', type: 'game-set-gameClock', seriesState: { games: [baseGame] } }],
      }),
      // Direct placeable near wall + supplement with NO view on second ability
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:11.000Z',
        seriesId: '888888',
        events: [
          {
            id: 'ab-wall',
            type: 'player-used-ability',
            actor: { id: '201', state: { name: 'Zellsis', teamId: '1079' } },
            target: { id: 'shear' },
            seriesState: { games: [{ id: 'g-trunc', teams: baseGame.teams }] },
          },
          {
            id: 'ab-noview',
            type: 'player-used-ability',
            actor: { id: '201', state: { name: 'Zellsis', teamId: '1079' } },
            target: { id: 'razorvine' },
            seriesState: { games: [{ id: 'g-trunc', teams: baseGame.teams }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:15.000Z',
        seriesId: '888888',
        events: [
          {
            id: 'r1-win',
            type: 'team-won-round',
            actor: { id: '1079', stateDelta: { round: { winType: 'opponentEliminated' } } },
            seriesState: {
              games: [
                {
                  id: 'g-trunc',
                  teams: [
                    { id: '1079', score: 1 },
                    { id: '79', score: 0 },
                  ],
                },
              ],
            },
          },
        ],
      }),
      // Round 2: truncated after freezetime (must be excluded, never fabricated as C9 win)
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:30.000Z',
        seriesId: '888888',
        events: [{ id: 'r2-s', type: 'game-started-round', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:40.000Z',
        seriesId: '888888',
        events: [{ id: 'r2-f', type: 'round-ended-freezetime', seriesState: { games: [baseGame] } }],
      }),
    ].join('\n');

    const supLines = [
      JSON.stringify({
        series_id: '888888',
        game_id: 'g-trunc',
        grid_event_id: 'ab-wall',
        in_grid: true,
        occurred_at: '2025-05-01T10:00:11.000Z',
        player_id: '201',
        ability: 'shear',
        slot: 'ABILITY_1',
        interpolated: { position: { x: 2000, y: -5000, z: 0 }, view: { x: 0, y: 1, z: 0 } },
        quality: 'ok',
      }),
      JSON.stringify({
        series_id: '888888',
        game_id: 'g-trunc',
        grid_event_id: 'ab-noview',
        in_grid: true,
        occurred_at: '2025-05-01T10:00:11.000Z',
        player_id: '201',
        ability: 'razorvine',
        slot: 'ABILITY_2',
        frame_before: { offset_ms: -20, position: { x: 2000, y: -5000, z: 0 } },
        quality: 'missing_after',
      }),
    ].join('\n');

    // Walkability mask with solid wall just ahead of Zellsis along +u (+viewY)
    const size = 100;
    const data = new Uint8Array(size * size).fill(1);
    for (let y = 0; y < size; y++) {
      for (let x = 49; x < size; x++) data[y * size + x] = 0;
    }

    const match = parseRealGridSeries(lines, {
      supplementInput: supLines,
      getWalkMask: () => ({ width: size, height: size, data }),
    });

    expect(match.rounds).toHaveLength(1);
    expect(match.rounds[0].winner).toBe('OPP');
    expect(match.rounds[0].c9ScoreAfter).toBe(0);
    expect(match.rounds[0].oppScoreAfter).toBe(1);
    expect(match.sampleRateHz).toBe(5);
    expect(match.rounds[0].ticks.some((t) => Math.abs(t.t - 0.2) < 0.05)).toBe(true);
    expect(match.rounds[0].ticks.some((t) => Math.abs(t.t - 0.4) < 0.05)).toBe(true);

    const wallAb = match.rounds[0].abilities.find((a) => a.abilityId === 'shear');
    expect(wallAb?.positionPrecision).toBe('wall-occluded');
    expect(wallAb?.x).toBeLessThanOrEqual(0.49);

    const noViewAb = match.rounds[0].abilities.find((a) => a.abilityId === 'razorvine');
    expect(noViewAb?.inferredLanding).toBe(false);
    expect(noViewAb?.positionPrecision).toBe('cast-only');
    expect(match.isPartialMatch).toBe(true);
  });

  it('rejects unknown winner IDs as unresolved, separates XY-only views from 3D aim, and respects unobstructed mask checks', () => {
    const baseGame = {
      id: 'g-edge',
      sequenceNumber: 1,
      map: { name: 'ascent' },
      segments: [{ sequenceNumber: 1 }],
      teams: [
        {
          id: '79',
          name: 'Cloud9',
          side: 'defender',
          score: 0,
          players: [
            { id: '101', name: 'OXY', character: { id: 'jett' }, alive: true, position: { x: 2000, y: -5000 } },
          ],
        },
        {
          id: '1079',
          name: 'Sentinels',
          side: 'attacker',
          score: 0,
          players: [
            { id: '201', name: 'zekken', character: { id: 'jett' }, alive: true, position: { x: 4000, y: -5000 } },
          ],
        },
      ],
    };

    const lines = [
      // Round 1: clear floor mask check (must label 'projected', NOT 'wall-occluded') + XY-only view (has3DView: false)
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:00.000Z',
        seriesId: '777777',
        events: [{ id: 'e0', type: 'game-started-round', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:10.000Z',
        seriesId: '777777',
        events: [{ id: 'e1', type: 'round-ended-freezetime', seriesState: { games: [baseGame] } }],
      }),
      // Unforced damage tick at 150ms + forced kill at 150ms MUST NOT suppress 200ms gameClock sample
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:10.150Z',
        seriesId: '777777',
        events: [
          {
            id: 'd1',
            type: 'player-damaged-player',
            actor: { id: '101', state: { name: 'OXY', teamId: '79' }, stateDelta: { round: { damageDealt: 40 } } },
            target: { id: '201', state: { name: 'zekken', teamId: '1079' } },
            seriesState: { games: [baseGame] },
          },
          {
            id: 'k1',
            type: 'player-killed-player',
            actor: { id: '101', state: { name: 'OXY', teamId: '79' } },
            target: { id: '201', state: { name: 'zekken', teamId: '1079' } },
            seriesState: { games: [baseGame] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:10.200Z',
        seriesId: '777777',
        events: [{ id: 'clk200', type: 'game-set-gameClock', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:10.400Z',
        seriesId: '777777',
        events: [{ id: 'clk400', type: 'game-set-gameClock', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:11.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'ab-clear',
            type: 'player-used-ability',
            actor: { id: '101', state: { name: 'OXY', teamId: '79' } },
            target: { id: 'shear' },
            seriesState: { games: [{ id: 'g-edge', teams: baseGame.teams }] },
          },
          {
            id: 'ab-xyonly',
            type: 'player-used-ability',
            actor: { id: '101', state: { name: 'OXY', teamId: '79' } },
            target: { id: 'cloudburst' },
            seriesState: { games: [{ id: 'g-edge', teams: baseGame.teams }] },
          },
          {
            id: 'ab-nullz',
            type: 'player-used-ability',
            actor: { id: '101', state: { name: 'OXY', teamId: '79' } },
            target: { id: 'paranoia' },
            seriesState: { games: [{ id: 'g-edge', teams: baseGame.teams }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:15.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'w1',
            type: 'team-won-round',
            actor: { id: '79', stateDelta: { round: { winType: 'opponentEliminated' } } },
            // Omit scores on win snapshot: must NOT fall back to cached round-start 0-0!
            seriesState: { games: [{ id: 'g-edge', teams: [{ id: '79' }, { id: '1079' }] }] },
          },
        ],
      }),
      // Round 2: unknown winner ID ('mystery-team-999') WITH target game context must NOT fabricate OPP win
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:25.000Z',
        seriesId: '777777',
        events: [{ id: 'r2s', type: 'game-started-round', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:35.000Z',
        seriesId: '777777',
        events: [{ id: 'r2f', type: 'round-ended-freezetime', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:40.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'r2w',
            type: 'team-won-round',
            actor: { id: 'mystery-team-999' },
            seriesState: { games: [baseGame] },
          },
        ],
      }),
    ].join('\n');

    const supLines = [
      JSON.stringify({
        series_id: '777777',
        game_id: 'g-edge',
        grid_event_id: 'ab-clear',
        in_grid: true,
        occurred_at: '2025-05-01T10:00:11.000Z',
        player_id: '101',
        ability: 'shear',
        interpolated: { position: { x: 2000, y: -5000, z: 0 }, view: { x: 0, y: 1, z: 0.1 } },
        quality: 'ok',
      }),
      JSON.stringify({
        series_id: '777777',
        game_id: 'g-edge',
        grid_event_id: 'ab-xyonly',
        in_grid: true,
        occurred_at: '2025-05-01T10:00:11.000Z',
        player_id: '101',
        ability: 'cloudburst',
        interpolated: { position: { x: 2000, y: -5000, z: 0 }, view: { x: 0, y: 1 } },
        quality: 'ok',
      }),
      JSON.stringify({
        series_id: '777777',
        game_id: 'g-edge',
        grid_event_id: 'ab-nullz',
        in_grid: true,
        occurred_at: '2025-05-01T10:00:11.000Z',
        player_id: '101',
        ability: 'paranoia',
        interpolated: { position: { x: 2000, y: -5000, z: 0 }, view: { x: 0, y: 1, z: null } },
        quality: 'ok',
      }),
    ].join('\n');

    const openMask = { width: 100, height: 100, data: new Uint8Array(10000).fill(1) };
    const match = parseRealGridSeries(lines, {
      supplementInput: supLines,
      getWalkMask: () => openMask,
    });

    // Only Round 1 resolved cleanly; Round 2 with unknown winner ID is dropped & match flagged partial
    expect(match.rounds).toHaveLength(1);
    expect(match.rounds[0].kills).toHaveLength(1);
    expect(match.rounds[0].c9ScoreAfter).toBe(1);
    expect(match.rounds[0].oppScoreAfter).toBe(0);
    expect(match.isPartialMatch).toBe(true);
    expect(match.sampleRateHz).toBe(5);
    expect(match.rounds[0].ticks.some((t) => Math.abs(t.t - 0.15) < 0.02)).toBe(true);
    expect(match.rounds[0].ticks.some((t) => Math.abs(t.t - 0.2) < 0.02)).toBe(true);

    const clearAb = match.rounds[0].abilities.find((a) => a.abilityId === 'shear');
    expect(clearAb?.positionPrecision).toBe('projected');
    expect(clearAb?.has3DView).toBe(true);

    const xyAb = match.rounds[0].abilities.find((a) => a.abilityId === 'cloudburst');
    expect(xyAb?.inferredLanding).toBe(true);
    expect(xyAb?.has3DView).toBe(false);

    const nullZAb = match.rounds[0].abilities.find((a) => a.abilityId === 'paranoia');
    expect(nullZAb?.inferredLanding).toBe(true);
    expect(nullZAb?.has3DView).toBe(false);

    // Between-round truncation without explicit game-end must flag partial, whereas series-ended-game clears it
    const truncatedCleanRound = [
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:00.000Z',
        seriesId: '777777',
        events: [{ id: 's0', type: 'game-started-round', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:10.000Z',
        seriesId: '777777',
        events: [{ id: 's1', type: 'round-ended-freezetime', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:20.000Z',
        seriesId: '777777',
        events: [
          {
            id: 's2',
            type: 'team-won-round',
            actor: { id: '79', stateDelta: { round: { winType: 'opponentEliminated' } } },
            seriesState: { games: [{ id: 'g-edge', teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] },
          },
        ],
      }),
    ];
    expect(parseRealGridSeries(truncatedCleanRound.join('\n')).isPartialMatch).toBe(true);
    // Finished series with un-updated 0-0 stub scoreboard remains partial & omits finalScoreLabel
    const zeroStubFinished = [
      ...truncatedCleanRound,
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:21.000Z',
        seriesId: '777777',
        events: [
          {
            id: 's3-zero',
            type: 'series-ended-game',
            target: { id: 'g-edge' },
            seriesState: { games: [{ id: 'g-edge', finished: true, teams: baseGame.teams }] },
          },
        ],
      }),
    ].join('\n');
    const zeroStubRes = parseRealGridSeries(zeroStubFinished);
    expect(zeroStubRes.isPartialMatch).toBe(true);
    expect(zeroStubRes.isCompleteCoverage).toBe(false);
    expect(zeroStubRes.finalScoreLabel).toBeUndefined();

    // Finished series with verified 1-0 board scoreboard achieves full completion
    const finishedSeries = [
      ...truncatedCleanRound,
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:21.000Z',
        seriesId: '777777',
        events: [
          {
            id: 's3',
            type: 'series-ended-game',
            target: { id: 'g-edge' },
            seriesState: {
              games: [
                {
                  id: 'g-edge',
                  finished: true,
                  teams: [
                    { id: '79', score: 1 },
                    { id: '1079', score: 0 },
                  ],
                },
              ],
            },
          },
        ],
      }),
    ].join('\n');
    const fullRes = parseRealGridSeries(finishedSeries);
    expect(fullRes.isPartialMatch).toBe(false);
    expect(fullRes.isCompleteCoverage).toBe(true);
    expect(fullRes.finalScoreLabel).toBe('1–0');

    // Unscoped supplement (missing series_id/game_id) MUST NOT wildcard-match or shadow scoped records
    const unscopedFirstSup = [
      JSON.stringify({
        grid_event_id: 'ab-clear',
        in_grid: true,
        occurred_at: '2025-05-01T10:00:11.000Z',
        player_id: '101',
        ability: 'shear',
        interpolated: { position: { x: 0, y: 0, z: 0 }, view: { x: 1, y: 0 } }, // intentionally bad XY-only
        quality: 'ok',
      }),
      JSON.stringify({
        series_id: '777777',
        game_id: 'g-edge',
        grid_event_id: 'ab-clear',
        in_grid: true,
        occurred_at: '2025-05-01T10:00:11.000Z',
        player_id: '101',
        ability: 'shear',
        interpolated: { position: { x: 2000, y: -5000, z: 0 }, view: { x: 0, y: 1, z: 0.1 } },
        quality: 'ok',
      }),
    ].join('\n');
    const scopedMatch = parseRealGridSeries(lines, { supplementInput: unscopedFirstSup });
    expect(scopedMatch.hasAbilitySupplement).toBe(true);
    expect(scopedMatch.rounds[0].abilities.find((a) => a.abilityId === 'shear')?.has3DView).toBe(true);

    const unscopedOnlySup = JSON.stringify({
      grid_event_id: 'ab-clear',
      in_grid: true,
      occurred_at: '2025-05-01T10:00:11.000Z',
      player_id: '101',
      ability: 'shear',
      interpolated: { position: { x: 2000, y: -5000, z: 0 }, view: { x: 0, y: 1, z: 0.1 } },
      quality: 'ok',
    });
    expect(parseRealGridSeries(lines, { supplementInput: unscopedOnlySup }).hasAbilitySupplement).toBe(false);

    // Forced kill at 210ms after 200ms clock must preserve exact 0.2s clock timestamp alongside 0.21s kill tick
    const clockProtectedLines = [
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:00.000Z',
        seriesId: '777777',
        events: [{ id: 'c0', type: 'game-started-round', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:10.000Z',
        seriesId: '777777',
        events: [{ id: 'c1', type: 'round-ended-freezetime', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:10.200Z',
        seriesId: '777777',
        events: [{ id: 'c2', type: 'game-set-gameClock', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:10.210Z',
        seriesId: '777777',
        events: [
          {
            id: 'c3',
            type: 'player-killed-player',
            actor: { id: '101', state: { name: 'OXY', teamId: '79' } },
            target: { id: '201', state: { name: 'zekken', teamId: '1079' } },
            seriesState: { games: [baseGame] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:15.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'c4',
            type: 'team-won-round',
            actor: { id: '79' },
            seriesState: { games: [{ id: 'g-edge', teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] },
          },
        ],
      }),
    ].join('\n');
    const clockProtectedMatch = parseRealGridSeries(clockProtectedLines);
    const tickTimes = clockProtectedMatch.rounds[0].ticks.map((t) => t.t);
    expect(tickTimes).toContain(0.2);
    expect(tickTimes).toContain(0.21);

    // Missing prefix rounds (starting at Round 8) + authoritative 5-3 seeding subsequent omitted score -> 5-4
    const prefixedGame = {
      ...baseGame,
      segments: [{ sequenceNumber: 8 }],
    };
    const gapAndSeedLines = [
      JSON.stringify({
        occurredAt: '2025-05-01T10:10:00.000Z',
        seriesId: '777777',
        events: [{ id: 'g8s', type: 'game-started-round', seriesState: { games: [prefixedGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:10:10.000Z',
        seriesId: '777777',
        events: [{ id: 'g8f', type: 'round-ended-freezetime', seriesState: { games: [prefixedGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:10:20.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'g8w',
            type: 'team-won-round',
            actor: { id: '79' },
            seriesState: { games: [{ id: 'g-edge', teams: [{ id: '79', score: 5 }, { id: '1079', score: 3 }] }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:10:30.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'g9s',
            type: 'game-started-round',
            seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 9 }] }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:10:40.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'g9f',
            type: 'round-ended-freezetime',
            seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 9 }] }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:10:50.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'g9w',
            type: 'team-won-round',
            actor: { id: '1079' },
            seriesState: { games: [{ id: 'g-edge', finished: true, teams: [{ id: '79' }, { id: '1079' }] }] },
          },
        ],
      }),
    ].join('\n');
    const gapSeedMatch = parseRealGridSeries(gapAndSeedLines);
    expect(gapSeedMatch.isPartialMatch).toBe(true);
    expect(gapSeedMatch.rounds).toHaveLength(2);
    expect(gapSeedMatch.rounds[1].c9ScoreAfter).toBe(5);
    expect(gapSeedMatch.rounds[1].oppScoreAfter).toBe(4);

    // Enforce cumulative decoded-byte budget across feed + supplement AND per-line byte cap
    const makeZstdRaw = (str: string) => {
      const payload = Buffer.from(str, 'utf8');
      const n = payload.length;
      const bh = [n << 3 | 1].map((v) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff])[0];
      return Uint8Array.from([0x28, 0xb5, 0x2f, 0xfd, 0x00, 0x00, ...bh, ...payload]);
    };
    const zstdRaw = makeZstdRaw(`${finishedSeries}\n${finishedSeries}\n`);
    expect(() => parseRealGridSeries(zstdRaw, { maxDecodedBytes: 512 })).toThrow(/limit/i);

    const smallFeedBytes = Buffer.byteLength(finishedSeries, 'utf8');
    const smallSupBytes = Buffer.byteLength(supLines, 'utf8');
    expect(() =>
      parseRealGridSeries(makeZstdRaw(finishedSeries), {
        supplementInput: makeZstdRaw(supLines),
        maxDecodedBytes: Math.max(smallFeedBytes, smallSupBytes) + 64,
      })
    ).toThrow(/cumulative limit/i);

    const hugeLineZstd = makeZstdRaw('{"raw":"' + 'x'.repeat(600) + '"}');
    expect(() => parseRealGridSeries(hugeLineZstd, { maxLineBytes: 256 })).toThrow(/line exceeds/i);

    // 1) Sub-5ms clock sample (200ms) followed by forced kill (202ms) keeps BOTH timestamps & alive->dead states
    const sub5MsLines = [
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:00.000Z',
        seriesId: '777777',
        events: [{ id: 'm0', type: 'game-started-round', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:10.000Z',
        seriesId: '777777',
        events: [{ id: 'm1', type: 'round-ended-freezetime', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:10.200Z',
        seriesId: '777777',
        events: [{ id: 'm2', type: 'game-set-gameClock', seriesState: { games: [baseGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:10.202Z',
        seriesId: '777777',
        events: [
          {
            id: 'm3',
            type: 'player-killed-player',
            actor: { id: '101', state: { name: 'OXY', teamId: '79' } },
            target: { id: '201', state: { name: 'zekken', teamId: '1079' } },
            seriesState: { games: [baseGame] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:15.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'm4',
            type: 'team-won-round',
            actor: { id: '79' },
            seriesState: { games: [{ id: 'g-edge', finished: true, teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] },
          },
        ],
      }),
    ].join('\n');
    const sub5Match = parseRealGridSeries(sub5MsLines);
    const clkTick = sub5Match.rounds[0].ticks.find((t) => t.t === 0.2);
    const killTick = sub5Match.rounds[0].ticks.find((t) => t.t === 0.202);
    expect(clkTick?.players.find((p) => p.name === 'zekken')?.alive).toBe(true);
    expect(killTick?.players.find((p) => p.name === 'zekken')?.alive).toBe(false);
    expect(sub5Match.rounds[0].kills[0]?.t).toBe(0.202);

    // 2) Delimiter tuple collision test: ('777777','g|x','ab-clear') MUST NOT match ('777777','g-edge','ab-clear')
    const delimSup = JSON.stringify({
      series_id: '777777',
      game_id: 'g-edge|x',
      grid_event_id: 'ab-clear',
      in_grid: true,
      occurred_at: '2025-05-01T10:00:11.000Z',
      player_id: '101',
      ability: 'shear',
      interpolated: { position: { x: 2000, y: -5000, z: 0 }, view: { x: 0, y: 1, z: 0.1 } },
      quality: 'ok',
    });
    expect(parseRealGridSeries(lines, { supplementInput: delimSup }).hasAbilitySupplement).toBe(false);

    // 3) Stale 5-3 scoreboard snapshot on Round 9 OPP win is rejected -> fallback 5-4 -> Round 10 C9 win 6-4
    const staleScoreLines = [
      ...gapAndSeedLines.split('\n').slice(0, 3),
      JSON.stringify({
        occurredAt: '2025-05-01T10:10:30.000Z',
        seriesId: '777777',
        events: [
          {
            id: 's9s',
            type: 'game-started-round',
            seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 9 }] }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:10:40.000Z',
        seriesId: '777777',
        events: [
          {
            id: 's9f',
            type: 'round-ended-freezetime',
            seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 9 }] }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:10:50.000Z',
        seriesId: '777777',
        events: [
          {
            id: 's9w',
            type: 'team-won-round',
            actor: { id: '1079' },
            // Stale 5-3 pre-win snapshot even though OPP ('1079') just won!
            seriesState: { games: [{ id: 'g-edge', teams: [{ id: '79', score: 5 }, { id: '1079', score: 3 }] }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:11:00.000Z',
        seriesId: '777777',
        events: [
          {
            id: 's10s',
            type: 'game-started-round',
            seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 10 }] }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:11:10.000Z',
        seriesId: '777777',
        events: [
          {
            id: 's10f',
            type: 'round-ended-freezetime',
            seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 10 }] }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:11:20.000Z',
        seriesId: '777777',
        events: [
          {
            id: 's10w',
            type: 'team-won-round',
            actor: { id: '79' },
            seriesState: { games: [{ id: 'g-edge', finished: true, teams: [{ id: '79' }, { id: '1079' }] }] },
          },
        ],
      }),
    ].join('\n');
    const staleMatch = parseRealGridSeries(staleScoreLines);
    expect(staleMatch.rounds[1].c9ScoreAfter).toBe(5);
    expect(staleMatch.rounds[1].oppScoreAfter).toBe(4);
    expect(staleMatch.rounds[2].c9ScoreAfter).toBe(6);
    expect(staleMatch.rounds[2].oppScoreAfter).toBe(4);

    // 4) Structural JSONL classification with >20 KiB padding BEFORE "events" key, plus limit propagation
    const paddedOfficialLine = JSON.stringify({
      metadataPadding: 'p'.repeat(22000),
      seriesId: '777777',
      events: [{ id: 'pad-1', type: 'game-set-gameClock' }],
    });
    expect(classifyJsonlFeedBytes(new TextEncoder().encode(paddedOfficialLine))).toBe('official');
    expect(() =>
      classifyJsonlFeedBytes(new TextEncoder().encode(paddedOfficialLine), 4096)
    ).toThrow(FeedLimitError);

    // Compact-classified payload with second oversized line is still rejected by line bounds check
    const compactThenOversized = new TextEncoder().encode(
      `{"type":"series-started","id":"compact-1"}\n{"type":"tick","pad":"${'z'.repeat(700)}"}\n`
    );
    expect(() =>
      validateDecodedLineBounds(compactThenOversized, {
        usedBytes: 0,
        maxBytes: 1024 * 1024,
        maxLineBytes: 256,
      })
    ).toThrow(FeedLimitError);

    // 5) Stale win candidate on Round 8 + valid end-round candidate recovers real score;
    // internal sequence gap (R8 -> skip R9 -> R10) validates across skipped OPP win; series-!started-game resets cleanly
    const gapRecoveryLines = [
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:00.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'r8s',
            type: 'game-started-round',
            seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 8 }] }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:10.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'r8f',
            type: 'round-ended-freezetime',
            seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 8 }] }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:25.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'r8w',
            type: 'team-won-round',
            actor: { id: '79' },
            // Stale 7-round total (5-2 = 7 != 8) must be rejected so valid end snapshot (5-3 = 8) rescues R8
            seriesState: { games: [{ id: 'g-edge', teams: [{ id: '79', score: 5 }, { id: '1079', score: 2 }] }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:27.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'r8e',
            type: 'game-ended-round',
            seriesState: { games: [{ id: 'g-edge', teams: [{ id: '79', score: 5 }, { id: '1079', score: 3 }] }] },
          },
        ],
      }),
      // Internal gap: Round 9 missing (won by OPP -> 5-4), Round 10 won by C9 -> 6-4
      JSON.stringify({
        occurredAt: '2025-05-01T10:02:00.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'r10s',
            type: 'game-started-round',
            seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 10 }] }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:02:10.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'r10f',
            type: 'round-ended-freezetime',
            seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 10 }] }] },
          },
        ],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:02:30.000Z',
        seriesId: '777777',
        events: [
          {
            id: 'r10w',
            type: 'team-won-round',
            actor: { id: '79' },
            seriesState: { games: [{ id: 'g-edge', finished: true, teams: [{ id: '79', score: 6 }, { id: '1079', score: 4 }] }] },
          },
        ],
      }),
    ].join('\n');
    const gapRecovered = parseRealGridSeries(gapRecoveryLines);
    expect(gapRecovered.rounds).toHaveLength(2);
    expect(gapRecovered.rounds[0].roundNumber).toBe(8);
    expect(gapRecovered.rounds[0].c9ScoreAfter).toBe(5);
    expect(gapRecovered.rounds[0].oppScoreAfter).toBe(3);
    expect(gapRecovered.rounds[1].roundNumber).toBe(10);
    expect(gapRecovered.rounds[1].c9ScoreAfter).toBe(6);
    expect(gapRecovered.rounds[1].oppScoreAfter).toBe(4);

    // 6) Unknown ability fallback must NEVER become 'recon' or set revealsLocation=true
    const unknownMeta = classifyGridAbility('unmapped-future-gadget');
    expect(unknownMeta.category).toBe('unknown');
    expect(unknownMeta.type).not.toBe('recon');
    expect(unknownMeta.revealsLocation).toBe(false);

    // 7) Observed OPP R9 win constrains R10 against stale 7-3 snapshot -> inferred 6-4 (or observed 6-4 when valid)
    const anchorMonotonicLines = (r10Score: [number, number]) =>
      [
        JSON.stringify({
          occurredAt: '2025-05-01T10:00:00.000Z',
          seriesId: '777777',
          events: [{ id: 'a8s', type: 'game-started-round', seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 8 }] }] } }],
        }),
        JSON.stringify({
          occurredAt: '2025-05-01T10:00:10.000Z',
          seriesId: '777777',
          events: [{ id: 'a8f', type: 'round-ended-freezetime', seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 8 }] }] } }],
        }),
        JSON.stringify({
          occurredAt: '2025-05-01T10:00:25.000Z',
          seriesId: '777777',
          events: [{ id: 'a8w', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ id: 'g-edge', teams: [{ id: '79', score: 5 }, { id: '1079', score: 3 }] }] } }],
        }),
        JSON.stringify({
          occurredAt: '2025-05-01T10:01:00.000Z',
          seriesId: '777777',
          events: [{ id: 'a9s', type: 'game-started-round', seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 9 }] }] } }],
        }),
        JSON.stringify({
          occurredAt: '2025-05-01T10:01:10.000Z',
          seriesId: '777777',
          events: [{ id: 'a9f', type: 'round-ended-freezetime', seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 9 }] }] } }],
        }),
        JSON.stringify({
          occurredAt: '2025-05-01T10:01:25.000Z',
          seriesId: '777777',
          events: [{ id: 'a9w', type: 'team-won-round', actor: { id: '1079' }, seriesState: { games: [{ id: 'g-edge', teams: [{ id: '79' }, { id: '1079' }] }] } }],
        }),
        JSON.stringify({
          occurredAt: '2025-05-01T10:02:00.000Z',
          seriesId: '777777',
          events: [{ id: 'a10s', type: 'game-started-round', seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 10 }] }] } }],
        }),
        JSON.stringify({
          occurredAt: '2025-05-01T10:02:10.000Z',
          seriesId: '777777',
          events: [{ id: 'a10f', type: 'round-ended-freezetime', seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 10 }] }] } }],
        }),
        JSON.stringify({
          occurredAt: '2025-05-01T10:02:25.000Z',
          seriesId: '777777',
          events: [{ id: 'a10w', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ id: 'g-edge', finished: true, teams: [{ id: '79', score: r10Score[0] }, { id: '1079', score: r10Score[1] }] }] } }],
        }),
      ].join('\n');

    const badCandMatch = parseRealGridSeries(anchorMonotonicLines([7, 3]));
    expect(badCandMatch.rounds[1].c9ScoreAfter).toBe(5);
    expect(badCandMatch.rounds[1].oppScoreAfter).toBe(4);
    expect(badCandMatch.rounds[1].scoreSource).toBe('inferred');
    expect(badCandMatch.rounds[2].c9ScoreAfter).toBe(6);
    expect(badCandMatch.rounds[2].oppScoreAfter).toBe(4);
    expect(badCandMatch.rounds[2].scoreSource).toBe('inferred');

    const goodCandMatch = parseRealGridSeries(anchorMonotonicLines([6, 4]));
    expect(goodCandMatch.rounds[2].c9ScoreAfter).toBe(6);
    expect(goodCandMatch.rounds[2].oppScoreAfter).toBe(4);
    expect(goodCandMatch.rounds[2].scoreSource).toBe('observed');

    // 8) Dual-kill 2ms apart + force -> 2ms incidental -> same-ms clock never drops or overwrites forced kills
    const twoKillGame = {
      id: 'g-force',
      sequenceNumber: 1,
      map: { name: 'Ascent' },
      teams: [
        {
          id: '79',
          name: 'Cloud9',
          side: 'attacking',
          players: [{ id: '101', name: 'OXY', character: { name: 'Jett' }, alive: true, position: { x: 1000, y: 1000 } }],
        },
        {
          id: '1079',
          name: 'SENTINELS',
          side: 'defending',
          players: [
            { id: '201', name: 'zekken', character: { name: 'Raze' }, alive: true, position: { x: 1500, y: 1000 } },
            { id: '202', name: 'johnqt', character: { name: 'Cypher' }, alive: true, position: { x: 1600, y: 1000 } },
          ],
        },
      ],
      segments: [{ sequenceNumber: 1 }],
    };
    const forceProtectLines = [
      JSON.stringify({ occurredAt: '2025-05-01T10:00:00.000Z', seriesId: '777777', events: [{ id: 'f0', type: 'game-started-round', seriesState: { games: [twoKillGame] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:10.000Z', seriesId: '777777', events: [{ id: 'f1', type: 'round-ended-freezetime', seriesState: { games: [twoKillGame] } }] }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:11.000Z',
        seriesId: '777777',
        events: [{ id: 'f2', type: 'player-killed-player', actor: { id: '101', state: { name: 'OXY', teamId: '79' } }, target: { id: '201', state: { name: 'zekken', teamId: '1079' } }, seriesState: { games: [twoKillGame] } }],
      }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:11.002Z',
        seriesId: '777777',
        events: [{ id: 'f3', type: 'player-killed-player', actor: { id: '101', state: { name: 'OXY', teamId: '79' } }, target: { id: '202', state: { name: 'johnqt', teamId: '1079' } }, seriesState: { games: [twoKillGame] } }],
      }),
      // Same-ms clock and 2ms incidental pickup must NOT overwrite forced ticks
      JSON.stringify({ occurredAt: '2025-05-01T10:00:11.002Z', seriesId: '777777', events: [{ id: 'f4', type: 'game-set-gameClock', seriesState: { games: [twoKillGame] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:11.004Z', seriesId: '777777', events: [{ id: 'f5', type: 'player-pickedUp-item', seriesState: { games: [twoKillGame] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:15.000Z', seriesId: '777777', events: [{ id: 'f6', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ id: 'g-force', finished: true, teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] } }] }),
    ].join('\n');
    const forceMatch = parseRealGridSeries(forceProtectLines);
    const forcedTimes = forceMatch.rounds[0].ticks.map((t) => t.t);
    expect(forcedTimes).toContain(1.0);
    expect(forcedTimes).toContain(1.002);
    expect(forceMatch.rounds[0].kills.map((k) => k.victim)).toEqual(['zekken', 'johnqt']);

    // 9) Post-finish restart (grid-started-feed) changing map matches peekGridMapId
    const restartMapLines = [
      JSON.stringify({ occurredAt: '2025-05-01T10:00:00.000Z', seriesId: '111', events: [{ id: 'r1a', type: 'game-started-round', seriesState: { games: [{ ...baseGame, id: 'old-g', map: { name: 'Abyss' } }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:10.000Z', seriesId: '111', events: [{ id: 'r1b', type: 'round-ended-freezetime', seriesState: { games: [{ ...baseGame, id: 'old-g', map: { name: 'Abyss' } }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:20.000Z', seriesId: '111', events: [{ id: 'r1c', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ id: 'old-g', finished: true, map: { name: 'Abyss' }, teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:05:00.000Z', seriesId: '222', events: [{ id: 'r20', type: 'grid-started-feed' }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:05:01.000Z', seriesId: '222', events: [{ id: 'r2a', type: 'game-started-round', seriesState: { games: [{ ...baseGame, id: 'new-g', map: { name: 'Haven' } }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:05:10.000Z', seriesId: '222', events: [{ id: 'r2b', type: 'round-ended-freezetime', seriesState: { games: [{ ...baseGame, id: 'new-g', map: { name: 'Haven' } }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:05:25.000Z', seriesId: '222', events: [{ id: 'r2c', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ id: 'new-g', finished: true, map: { name: 'Haven' }, teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] } }] }),
    ].join('\n');
    expect(peekGridMapId(restartMapLines)).toBe('haven');
    const restartedMatch = parseRealGridSeries(restartMapLines);
    expect(restartedMatch.map).toBe('haven');
    expect(restartedMatch.seriesId).toBe('222');

    // 10) Roster cap & player sample limit raise FeedLimitError cleanly
    expect(() => parseRealGridSeries(forceProtectLines, { maxRosterPlayers: 2 })).toThrow(FeedLimitError);
    expect(() => parseRealGridSeries(forceProtectLines, { maxTotalPlayerSamples: 3 })).toThrow(FeedLimitError);

    // 11) Terminal finished scoreboard disagreeing with final parsed round number flags partial coverage
    const terminalMismatchLines = [
      ...truncatedCleanRound,
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:21.000Z',
        seriesId: '777777',
        events: [
          {
            id: 's3-mismatch',
            type: 'series-ended-game',
            target: { id: 'g-edge' },
            seriesState: { games: [{ id: 'g-edge', finished: true, teams: [{ id: '79', score: 13 }, { id: '1079', score: 9 }] }] },
          },
        ],
      }),
    ].join('\n');
    const mismatchMatch = parseRealGridSeries(terminalMismatchLines);
    expect(mismatchMatch.isPartialMatch).toBe(true);
    expect(mismatchMatch.isCompleteCoverage).toBe(false);

    // 12) Same-sum swapped scoreboard (0-1 vs 1-0, or 13-9 vs 9-13) flags per-team terminal mismatch
    const swappedTerminalLines = [
      JSON.stringify({ occurredAt: '2025-05-01T10:00:00.000Z', seriesId: '801', events: [{ id: 'sw1', type: 'game-started-round', seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 1 }] }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:10.000Z', seriesId: '801', events: [{ id: 'sw2', type: 'round-ended-freezetime', seriesState: { games: [{ ...baseGame, segments: [{ sequenceNumber: 1 }] }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:20.000Z', seriesId: '801', events: [{ id: 'sw3', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ id: 'g-edge', finished: true, teams: [{ id: '79', score: 0 }, { id: '1079', score: 1 }] }] } }] }),
    ].join('\n');
    const swappedRes = parseRealGridSeries(swappedTerminalLines);
    expect(swappedRes.rounds[0].c9ScoreAfter).toBe(1);
    expect(swappedRes.isPartialMatch).toBe(true);

    // 13) Same-envelope grid-started-feed preserves seriesId + series-!started-game resets peek & parser
    const sameEnvRestart = [
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:00.000Z',
        seriesId: '991',
        events: [
          { id: 'se1', type: 'grid-started-feed' },
          { id: 'se2', type: 'game-started-round', seriesState: { games: [{ ...baseGame, id: 'g-same', map: { name: 'Bind' } }] } },
        ],
      }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:10.000Z', seriesId: '991', events: [{ id: 'se3', type: 'round-ended-freezetime', seriesState: { games: [{ ...baseGame, id: 'g-same', map: { name: 'Bind' } }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:22.000Z', seriesId: '991', events: [{ id: 'se4', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ id: 'g-same', finished: true, map: { name: 'Bind' }, teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] } }] }),
    ].join('\n');
    const sameEnvRes = parseRealGridSeries(sameEnvRestart);
    expect(sameEnvRes.seriesId).toBe('991');
    expect(sameEnvRes.map).toBe('bind');
    expect(sameEnvRes.rounds[0].winObservedAtSec).toBe(12);

    // series-!started-game rollback clears stale map/rounds across peek and parse
    const rollbackLines = [
      JSON.stringify({ occurredAt: '2025-05-01T10:00:00.000Z', seriesId: '992', events: [{ id: 'rb1', type: 'game-started-round', seriesState: { games: [{ ...baseGame, id: 'g-rb', map: { name: 'Abyss' } }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:10.000Z', seriesId: '992', events: [{ id: 'rb2', type: 'round-ended-freezetime', seriesState: { games: [{ ...baseGame, id: 'g-rb', map: { name: 'Abyss' } }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:20.000Z', seriesId: '992', events: [{ id: 'rb3', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ id: 'g-rb', map: { name: 'Abyss' }, teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:01:00.000Z', seriesId: '992', events: [{ id: 'rb4', type: 'series-!started-game', action: '!started', target: { id: 'g-rb' } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:02:00.000Z', seriesId: '992', events: [{ id: 'rb5', type: 'game-started-round', seriesState: { games: [{ ...baseGame, id: 'g-rb2', map: { name: 'Haven' } }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:02:10.000Z', seriesId: '992', events: [{ id: 'rb6', type: 'round-ended-freezetime', seriesState: { games: [{ ...baseGame, id: 'g-rb2', map: { name: 'Haven' } }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:02:20.000Z', seriesId: '992', events: [{ id: 'rb7', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ id: 'g-rb2', finished: true, map: { name: 'Haven' }, teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] } }] }),
    ].join('\n');
    expect(peekGridMapId(rollbackLines)).toBe('haven');
    const rbParsed = parseRealGridSeries(rollbackLines);
    expect(rbParsed.map).toBe('haven');
    expect(rbParsed.rounds).toHaveLength(1);

    // 14) Vertical view vector (0,0,1) counts as 3D view with inferredLanding=false + neutral DEFAULT label + clamped >600s coherence
    const vertSup = [
      JSON.stringify({
        series_id: '993',
        game_id: 'g-vert',
        grid_event_id: 'v-ab1',
        in_grid: true,
        occurred_at: '2025-05-01T10:00:12.000Z',
        player_id: '101',
        ability: 'dark-cover',
        interpolated: { position: { x: 4000, y: -5000, z: 0 }, view: { x: 0, y: 0, z: 1 } },
      }),
    ].join('\n');
    const vertFeed = [
      JSON.stringify({ occurredAt: '2025-05-01T10:00:00.000Z', seriesId: '993', events: [{ id: 'v0', type: 'game-started-round', seriesState: { games: [{ ...baseGame, id: 'g-vert' }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:10.000Z', seriesId: '993', events: [{ id: 'v1', type: 'round-ended-freezetime', seriesState: { games: [{ ...baseGame, id: 'g-vert' }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:12.000Z', seriesId: '993', events: [{ id: 'v-ab1', type: 'player-used-ability', actor: { id: '101', state: { name: 'OXY', teamId: '79' } }, target: { id: 'dark-cover' }, seriesState: { games: [{ ...baseGame, id: 'g-vert' }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:35.000Z', seriesId: '993', events: [{ id: 'v-p1', type: 'player-completed-plantBomb', actor: { id: '101', state: { name: 'OXY', position: { x: 4200, y: -5100 } } }, seriesState: { games: [{ ...baseGame, id: 'g-vert' }] } }] }),
      // 710s elapsed to test MAX_ROUND_DURATION_SEC clamp & omission of stale winObservedAtSec past 600s
      JSON.stringify({ occurredAt: '2025-05-01T10:12:00.000Z', seriesId: '993', events: [{ id: 'v-w1', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ id: 'g-vert', finished: true, teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] } }] }),
    ].join('\n');
    const vertRes = parseRealGridSeries(vertFeed, { supplementInput: vertSup });
    expect(vertRes.rounds[0].abilities[0].has3DView).toBe(true);
    expect(vertRes.rounds[0].abilities[0].inferredLanding).toBe(false);
    expect(vertRes.rounds[0].durationSec).toBe(600);
    expect(vertRes.rounds[0].durationClamped).toBe(true);
    expect(vertRes.rounds[0].winObservedAtSec).toBeUndefined();
    expect(vertRes.isCompleteCoverage).toBe(false);
    expect(vertRes.isPartialMatch).toBe(true);
    expect(vertRes.finalScoreLabel).toBeUndefined();
    expect(vertRes.rounds[0].ticks.every((tk) => tk.t <= 600)).toBe(true);
    const defaultWithPlant = vertRes.rounds[0].phases.find((p) => p.code === 'DEFAULT');
    expect(defaultWithPlant?.labelEn).toBe('Default & Setup');
    const execPhase = vertRes.rounds[0].phases.find((p) => p.code === 'EXECUTE');
    expect(execPhase?.labelEn).toBe('Site Execute & Entry');

    // maxRounds and maxEventsPerRound raise FeedLimitError cleanly
    expect(() => parseRealGridSeries(gapAndSeedLines, { maxRounds: 1 })).toThrow(FeedLimitError);
    expect(() => parseRealGridSeries(vertFeed, { maxEventsPerRound: 2 })).toThrow(FeedLimitError);

    // 15) Exact byte 262,144 multi-byte emoji 🚀 straddling + CRLF + decoded budget boundary N vs N-1
    const chunkPrefix = '{"occurredAt":"2025-05-01T10:00:00.000Z","seriesId":"994","pad":"';
    const prefixBytes = Buffer.byteLength(chunkPrefix, 'utf8');
    const padExact = 'a'.repeat(262144 - prefixBytes - 2); // puts 4-byte 🚀 at bytes [262142..262145] across CHUNK=262144
    const chunkLine1 = `${chunkPrefix}${padExact}🚀","events":[{"id":"cb1","type":"game-started-round","seriesState":{"games":${JSON.stringify([{ ...baseGame, id: 'g-cb' }])}}}]}`;
    const line2Obj = JSON.stringify({ occurredAt: '2025-05-01T10:00:10.000Z', seriesId: '994', events: [{ id: 'cb2', type: 'round-ended-freezetime', seriesState: { games: [{ ...baseGame, id: 'g-cb' }] } }] });
    const line3Obj = JSON.stringify({ occurredAt: '2025-05-01T10:00:20.000Z', seriesId: '994', events: [{ id: 'cb3', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ id: 'g-cb', finished: true, teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] } }] });
    const chunkBoundaryBytes = Buffer.from(`${chunkLine1}\r\n${line2Obj}\r\n${line3Obj}\r\n`, 'utf8');
    const cbParsed = parseRealGridSeries(chunkBoundaryBytes, { maxDecodedBytes: chunkBoundaryBytes.byteLength });
    expect(cbParsed.rounds).toHaveLength(1);
    expect(cbParsed.seriesId).toBe('994');
    expect(() =>
      parseRealGridSeries(chunkBoundaryBytes, { maxDecodedBytes: chunkBoundaryBytes.byteLength - 1 })
    ).toThrow(FeedLimitError);

    // 16) Parity peekGridMapId vs parseRealGridSeries (invalid occurredAt, finished without "map", duplicate freezetime, missingFreezetime, partial score hiding, dual-kill alive/hp, same-env !started-game)
    const parityLines = [
      JSON.stringify({ occurredAt: 'bad-date', seriesId: '995', events: [{ id: 'x0', type: 'game-started-round', seriesState: { games: [{ id: 'g-par', map: { name: 'Split' }, teams: baseGame.teams, segments: [{ sequenceNumber: 1 }] }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:00.000Z', seriesId: '995', events: [{ id: 'p0', type: 'series-!started-game', action: '!started' }, { id: 'p1', type: 'game-started-round', seriesState: { games: [{ ...baseGame, id: 'g-par', map: { name: 'Lotus' } }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:04.000Z', seriesId: '995', events: [{ id: 'p-ab0', type: 'player-used-ability', actor: { id: '101', state: { name: 'OXY', teamId: '79' } }, target: { id: 'cloudburst' }, seriesState: { games: [{ ...baseGame, id: 'g-par', map: { name: 'Lotus' } }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:10.000Z', seriesId: '995', events: [{ id: 'p2', type: 'round-ended-freezetime', seriesState: { games: [{ ...baseGame, id: 'g-par', map: { name: 'Lotus' } }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:25.000Z', seriesId: '995', events: [{ id: 'p2-dup', type: 'round-ended-freezetime', seriesState: { games: [{ ...baseGame, id: 'g-par', map: { name: 'Lotus' } }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:18.000Z', seriesId: '995', events: [{ id: 'p-k', type: 'player-killed-player', actor: { id: '101', state: { name: 'OXY', teamId: '79', game: { position: { x: 4100, y: -5000 } } } }, target: { id: '201', state: { name: 'zekken', teamId: '1079', game: { position: { x: 5200, y: -7100 } } } }, seriesState: { games: [{ ...baseGame, id: 'g-par', map: { name: 'Lotus' } }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:20.000Z', seriesId: '995', events: [{ id: 'p3', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ id: 'g-par', finished: true, teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] } }] }),
      // Trailing finished noise with a different map MUST be ignored by both peekGridMapId & parser
      JSON.stringify({ occurredAt: '2025-05-01T10:01:00.000Z', seriesId: '995', events: [{ id: 'p4', type: 'game-started-round', seriesState: { games: [{ ...baseGame, id: 'g-par', map: { name: 'Pearl' } }] } }] }),
    ].join('\n');
    expect(peekGridMapId(parityLines)).toBe('lotus');
    const parityParsed = parseRealGridSeries(parityLines);
    expect(parityParsed.seriesId).toBe('995');
    expect(parityParsed.map).toBe('lotus');
    expect(parityParsed.rounds[0].missingFreezetime).toBeUndefined();
    expect(parityParsed.rounds[0].abilities[0].t).toBe(0);
    expect(parityParsed.rounds[0].abilities[0].preRoundSetup).toBe(true);
    expect(parityParsed.rounds[0].kills[0].t).toBe(8);
    expect(parityParsed.rounds[0].winObservedAtSec).toBe(10);
    expect(parityParsed.rounds[0].phases.find((p) => p.code === 'DEFAULT')?.labelEn).toBe('Default & Setup');
    const afterKillTick = parityParsed.rounds[0].ticks.find((tk) => tk.t >= 8)!;
    const deadZek = afterKillTick.players.find((pl) => pl.id === '201')!;
    expect(deadZek.alive).toBe(false);
    expect(deadZek.hp).toBe(0);

    // Partial match omits finalScoreLabel & marks missingFreezetime when round-ended-freezetime is absent
    const noFreezePartial = [
      JSON.stringify({ occurredAt: '2025-05-01T10:00:00.000Z', seriesId: '996', events: [{ id: 'nf1', type: 'game-started-round', seriesState: { games: [{ ...baseGame, id: 'g-nf', segments: [{ sequenceNumber: 1 }] }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:15.000Z', seriesId: '996', events: [{ id: 'nf2', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ id: 'g-nf', teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] } }] }),
    ].join('\n');
    const nfRes = parseRealGridSeries(noFreezePartial);
    expect(nfRes.rounds[0].missingFreezetime).toBe(true);
    expect(nfRes.isPartialMatch).toBe(true);
    expect(nfRes.finalScoreLabel).toBeUndefined();

    // 17) Late clamped >600s plant does NOT leak into targetSite, settled round stays false when clamped without winObservedAtSec,
    //     UTF-16 string decoding, maxSupplementEntries limit, and peek+parse sharedBudget exhaustion
    const clampedPlantFeed = [
      JSON.stringify({ occurredAt: '2025-05-01T10:00:00.000Z', seriesId: '997', events: [{ id: 'cp1', type: 'game-started-round', seriesState: { games: [{ ...baseGame, id: 'g-cp' }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:10.000Z', seriesId: '997', events: [{ id: 'cp2', type: 'round-ended-freezetime', seriesState: { games: [{ ...baseGame, id: 'g-cp' }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:11:00.000Z', seriesId: '997', events: [{ id: 'cp3', type: 'player-completed-plantBomb', actor: { id: '101', state: { name: 'OXY', position: { x: 4200, y: -5100 } } }, seriesState: { games: [{ ...baseGame, id: 'g-cp' }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:11:30.000Z', seriesId: '997', events: [{ id: 'cp4', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ id: 'g-cp', finished: true, teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] } }] }),
    ].join('\n');
    const clampedRes = parseRealGridSeries(clampedPlantFeed);
    expect(clampedRes.rounds[0].spikeEvents).toHaveLength(0);
    expect(clampedRes.rounds[0].targetSite).toBeUndefined();
    expect(clampedRes.rounds[0].durationClamped).toBe(true);
    expect(clampedRes.rounds[0].winObservedAtSec).toBeUndefined();
    expect(clampedRes.isCompleteCoverage).toBe(false);

    // Pre-barrier movement preserved when freezetime event is missing, and UTF-16 string surrogates decode accurately
    const noFreezeSpeedFeed = [
      JSON.stringify({ occurredAt: '2025-05-01T10:00:00.000Z', seriesId: '998', events: [{ id: 'nf-s1', type: 'game-started-round', note: '🚀', seriesState: { games: [{ ...baseGame, id: 'g-nfs' }] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:03.000Z', seriesId: '998', events: [{ id: 'nf-s1b', type: 'game-set-gameClock', seriesState: { games: [{ ...baseGame, id: 'g-nfs' }] } }] }),
      JSON.stringify({
        occurredAt: '2025-05-01T10:00:05.000Z',
        seriesId: '998',
        events: [{
          id: 'nf-s2',
          type: 'game-set-gameClock',
          seriesState: {
            games: [{
              ...baseGame,
              id: 'g-nfs',
              teams: [
                { id: '79', name: 'Cloud9', side: 'defender', score: 0, players: [{ id: '101', name: 'OXY', character: { id: 'jett' }, alive: true, position: { x: 2800, y: -5000 }, currentHealth: 100 }] },
                baseGame.teams[1],
              ],
            }],
          },
        }],
      }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:10.000Z', seriesId: '998', events: [{ id: 'nf-s3', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ id: 'g-nfs', finished: true, teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] } }] }),
    ].join('\n');
    const nfsRes = parseRealGridSeries(noFreezeSpeedFeed);
    expect(nfsRes.rounds[0].ticks.length).toBe(3);
    expect(nfsRes.rounds[0].ticks[1].players[0].speedMps).toBeCloseTo(4, 1);

    // maxSupplementEntries limit enforcement
    const twoSup = [
      JSON.stringify({ series_id: '998', game_id: 'g-nfs', grid_event_id: 's1', in_grid: true, occurred_at: '2025-05-01T10:00:05.000Z', player_id: '101', ability: 'cloudburst', interpolated: { position: { x: 2500, y: -5000, z: 0 }, view: { x: 1, y: 0, z: 0 } } }),
      JSON.stringify({ series_id: '998', game_id: 'g-nfs', grid_event_id: 's2', in_grid: true, occurred_at: '2025-05-01T10:00:06.000Z', player_id: '101', ability: 'tailwind', interpolated: { position: { x: 2500, y: -5000, z: 0 }, view: { x: 1, y: 0, z: 0 } } }),
    ].join('\n');
    expect(() =>
      parseRealGridSeries(noFreezeSpeedFeed, { supplementInput: twoSup, maxSupplementEntries: 1 })
    ).toThrow(FeedLimitError);

    // Shared budget across peekGridMapId + parseRealGridSeries catches combined budget exhaustion
    const sharedBudget = {
      usedBytes: 0,
      maxBytes: Buffer.byteLength(noFreezeSpeedFeed, 'utf8') + 100,
      maxLineBytes: 1024 * 1024,
    };
    expect(peekGridMapId(noFreezeSpeedFeed, 1, sharedBudget.maxBytes, sharedBudget)).toBe('ascent');
    expect(() =>
      parseRealGridSeries(noFreezeSpeedFeed, { sharedBudget })
    ).toThrow(FeedLimitError);
  });

  it('enforces 2-game first-bind deltas, late terminal reconciliation, unlocated metadata, gameplayClosed cutoff, and >64KiB official classification', () => {
    const g1 = {
      id: 'g-one',
      sequenceNumber: 1,
      map: { name: 'haven' },
      segments: [{ sequenceNumber: 1 }],
      teams: [
        { id: '79', name: 'Cloud9', side: 'defender', score: 0, players: [{ id: '101', name: 'OXY', character: { id: 'jett' }, alive: true, position: { x: 2000, y: -5000 }, currentHealth: 100 }] },
        { id: '1079', name: 'Sentinels', side: 'attacker', score: 0, players: [{ id: '201', name: 'zekken', character: { id: 'omen' }, alive: true, position: { x: -3500, y: 3500 }, currentHealth: 100 }] },
      ],
    };
    const g2 = {
      ...g1,
      id: 'g-two',
      sequenceNumber: 2,
      map: { name: 'ascent' },
    };

    // Game 1 plays, ends, then Game 2 starts; events after game-ended-round on Game 2 are ignored while late series-ended-game still updates metadata
    const twoGameFeed = [
      // Large >68 KiB leading envelope verifies classifyJsonlFeedBytes does NOT falsely truncate at 64 KiB!
      JSON.stringify({
        occurredAt: '2025-05-01T09:59:00.000Z',
        seriesId: '888',
        pad: 'x'.repeat(70 * 1024),
        events: [{ id: 'g1-start', type: 'series-started-game', seriesState: { tournament: { name: 'Initial Event' }, games: [g1] } }],
      }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:00.000Z', seriesId: '888', events: [{ id: 'g1-r1', type: 'game-started-round', seriesState: { games: [g1] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:10.000Z', seriesId: '888', events: [{ id: 'g1-f1', type: 'round-ended-freezetime', seriesState: { games: [g1] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:00:20.000Z', seriesId: '888', events: [{ id: 'g1-w1', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [{ ...g1, finished: true, teams: [{ id: '79', score: 1 }, { id: '1079', score: 0 }] }] } }] }),
      // Game 2 first bind (with deltaGames scoping & two-game gameNumber: 2)
      JSON.stringify({
        occurredAt: '2025-05-01T10:05:00.000Z',
        seriesId: '888',
        events: [{
          id: 'g2-start',
          type: 'series-started-game',
          seriesState: { games: [g1, g2] },
          seriesStateDelta: { games: [g2] },
        }],
      }),
      JSON.stringify({ occurredAt: '2025-05-01T10:05:05.000Z', seriesId: '888', events: [{ id: 'g2-r1', type: 'game-started-round', seriesState: { games: [g1, g2] }, seriesStateDelta: { games: [g2] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:05:15.000Z', seriesId: '888', events: [{ id: 'g2-f1', type: 'round-ended-freezetime', seriesState: { games: [g1, g2] }, seriesStateDelta: { games: [g2] } }] }),
      // Unlocated ability cast: actor has NO position anywhere -> unlocated: true, zone: 'Unknown', revealsLocation: false
      JSON.stringify({
        occurredAt: '2025-05-01T10:05:18.000Z',
        seriesId: '888',
        events: [{
          id: 'g2-ab-nopos',
          type: 'player-used-ability',
          actor: { id: '301', state: { name: 'johnqt', teamId: '1079', character: { id: 'cypher' } } },
          target: { id: 'trapwire' },
          seriesState: {
            games: [
              g1,
              {
                ...g2,
                teams: [
                  g2.teams[0],
                  { id: '1079', name: 'Sentinels', side: 'attacker', score: 0, players: [{ id: '201', name: 'zekken', character: { id: 'omen' }, alive: true, position: { x: -3500, y: 3500 } }] },
                ],
              },
            ],
          },
          seriesStateDelta: { games: [g2] },
        }],
      }),
      JSON.stringify({ occurredAt: '2025-05-01T10:05:25.000Z', seriesId: '888', events: [{ id: 'g2-w1', type: 'team-won-round', actor: { id: '79' }, seriesState: { games: [g1, { ...g2, finished: true, teams: [{ id: '79' }, { id: '1079' }] }] }, seriesStateDelta: { games: [g2] } }] }),
      JSON.stringify({ occurredAt: '2025-05-01T10:05:26.000Z', seriesId: '888', events: [{ id: 'g2-endr', type: 'game-ended-round', seriesState: { games: [g1, { ...g2, finished: true, teams: [{ id: '79' }, { id: '1079' }] }] }, seriesStateDelta: { games: [g2] } }] }),
      // Post-game-ended-round clock & spurious ability MUST be blocked by gameplayClosed
      JSON.stringify({
        occurredAt: '2025-05-01T10:05:40.000Z',
        seriesId: '888',
        events: [{ id: 'g2-post-ab', type: 'player-used-ability', actor: { id: '101', state: { name: 'OXY', teamId: '79', game: { position: { x: 2000, y: -5000 } } } }, target: { id: 'cloudburst' }, seriesState: { games: [g1, g2] }, seriesStateDelta: { games: [g2] } }],
      }),
      // Late series-ended-game carrying authoritative terminal board scores MUST reconcile even after finished=true
      JSON.stringify({
        occurredAt: '2025-05-01T10:05:45.000Z',
        seriesId: '888',
        events: [{
          id: 'g2-series-end',
          type: 'series-ended-game',
          target: { id: 'g-two' },
          seriesState: { games: [g1, { ...g2, finished: true, teams: [{ id: '79', name: 'Cloud9', score: 1, won: true }, { id: '1079', name: 'Sentinels', score: 0 }] }] },
          seriesStateDelta: { games: [g2] },
        }],
      }),
    ].join('\n');

    const rawBytes = Buffer.from(twoGameFeed, 'utf8');
    expect(classifyJsonlFeedBytes(rawBytes)).toBe('official');
    expect(peekGridMapId(rawBytes, 2)).toBe('ascent');

    const g2Series = parseRealGridSeries(rawBytes, { gameNumber: 2 });
    expect(g2Series.map).toBe('ascent');
    expect(g2Series.isCompleteCoverage).toBe(true);
    expect(g2Series.finalScoreLabel).toBe('1–0');
    expect(g2Series.sampleRateMeasured).toBe(false);
    expect(g2Series.rounds).toHaveLength(1);
    expect(g2Series.rounds[0].durationSec).toBe(11); // gameplayClosed ignored post-game-ended-round +14s clock advance
    expect(g2Series.rounds[0].abilities).toHaveLength(1);
    const ab = g2Series.rounds[0].abilities[0];
    expect(ab.unlocated).toBe(true);
    expect(ab.zone).toBe('Unknown');
    expect(ab.revealsLocation).toBe(false);

    // Unlocated cast increments category count in utilityIntel without polluting map scatter points/clusters
    const intel = analyzeUtilityPlacement(g2Series, {
      team: 'OPP',
      side: 'ALL',
      category: 'all',
      timeWindow: 'all',
      playerName: 'ALL',
      abilityId: 'ALL',
    });
    expect(intel.allCategoryTotal).toBe(1);
    expect(intel.categoryCounts.placeable).toBe(1);
    expect(intel.totalCasts).toBe(0);
    expect(intel.points).toHaveLength(0);
    expect(intel.clusters).toHaveLength(0);
  });
});
