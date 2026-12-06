import { describe, expect, it } from 'vitest';
import type { PlayerSample, RoundData } from '../types/telemetry';
import {
  computeDualResourceBudget,
  computePovVisibility,
  derivePovFrameState,
  formatClockMs,
  getPovScopedPlayerTrail,
  hasClearLos,
} from './fogAndResources';
import { buildLiveStoryLine } from './storyNarration';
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
  it('blocks LOS through adjacent close walls (< 0.004) and active smoke spheres', () => {
    const mask = createSplitWallMask(500, 250);
    expect(hasClearLos(mask, 0.499, 0.5, 0.502, 0.5, [])).toBe(false);
    expect(hasClearLos(mask, 0.2, 0.5, 0.4, 0.5, [])).toBe(true);
    expect(
      hasClearLos(mask, 0.2, 0.5, 0.4, 0.5, [{ x: 0.3, y: 0.5, radius: 0.04 }])
    ).toBe(false);
  });

  it('hides unobserved behind-wall casts, emits sound ripples only when audible, and derives LKP strictly from prior visual spots', () => {
    const mask = createSplitWallMask(100, 50);
    const players = [
      p({ id: 'c1', name: 'OXY', team: 'C9', x: 0.42, y: 0.5, aimRad: 0 }),
      p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.46, y: 0.5, aimRad: Math.PI }), // visible
      p({ id: 'o2', name: 'bang', team: 'OPP', x: 0.72, y: 0.5, aimRad: Math.PI, speedMps: 0 }), // behind wall, unspotted cast only
      p({ id: 'o3', name: 'TenZ', team: 'OPP', x: 0.65, y: 0.52, aimRad: Math.PI, speedMps: 0 }), // behind wall, spotted at t=8
      p({ id: 'o4', name: 'Sacy', team: 'OPP', x: 0.52, y: 0.52, aimRad: Math.PI, speedMps: 5.5 }), // behind wall, within hearing range (<= 0.11)
    ];
    const round = {
      roundNumber: 1,
      durationSec: 40,
      ticks: [
        {
          t: 8,
          players: [
            p({ id: 'c1', name: 'OXY', team: 'C9', x: 0.3, y: 0.5, aimRad: 0 }),
            p({ id: 'o3', name: 'TenZ', team: 'OPP', x: 0.4, y: 0.52, aimRad: Math.PI }),
          ],
        },
        {
          t: 14,
          players,
        },
      ],
      abilities: [
        {
          id: 'a1',
          t: 10,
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
        {
          id: 'c-unk',
          t: 11,
          duration: 6,
          team: 'C9',
          agent: 'Fade',
          playerName: 'OXY',
          type: 'molly',
          category: 'unknown',
          revealsLocation: false,
          x: 0.71,
          y: 0.5,
          castX: 0.42,
          castY: 0.5,
          radius: 0.08,
          zone: 'A-Main',
        },
      ],
      kills: [],
      damageEvents: [],
      orbCaptures: [],
    } as unknown as RoundData;

    const vis = computePovVisibility(players, round, 14, 'C9', mask, []);
    expect(vis.enemiesSpotted).toBe(1);
    expect(vis.enemiesInFog).toBe(3);
    expect(vis.byPlayerId.get('o1')?.status).toBe('spotted');
    expect(vis.byPlayerId.get('o2')?.status).toBe('unknown'); // unobserved cast & unknown gadget MUST NOT reveal or seed LKP
    expect(vis.byPlayerId.get('o3')?.status).toBe('lkp');
    expect(vis.byPlayerId.get('o3')?.lkpX).toBeCloseTo(0.4, 2);
    expect(vis.byPlayerId.get('o3')?.lkpAgeSec).toBeCloseTo(6.0, 1);
    // Audible footsteps produce ONLY anonymized spatial soundRings, NEVER linked to enemy player IDs
    expect(vis.byPlayerId.get('o4')?.status).toBe('unknown');
    expect(vis.soundRings).toHaveLength(1);
    expect(vis.soundRings[0].x).toBeCloseTo(0.52, 2);
    // Degraded mask without wall geometry restricts LOS to <= 0.09 AND still honors intervening smoke
    expect(hasClearLos(null, 0.2, 0.5, 0.4, 0.5, [])).toBe(false);
    expect(hasClearLos(null, 0.2, 0.5, 0.25, 0.5, [])).toBe(true);
    expect(hasClearLos(null, 0.2, 0.5, 0.25, 0.5, [{ x: 0.225, y: 0.5, radius: 0.02 }])).toBe(false);
  });

  it('proves strict twin-history Fog invariance when hidden behind-wall state differs (with ALL-POV positive control)', () => {
    const mask = createSplitWallMask(100, 50);
    const makeTwin = (variant: 'A' | 'B'): RoundData => {
      const hiddenX = variant === 'A' ? 0.72 : 0.91;
      const hiddenY = variant === 'A' ? 0.24 : 0.78;
      return {
        roundNumber: 4,
        durationSec: 35,
        c9Side: 'DEF',
        winner: 'C9',
        winReason: 'elimination',
        c9ScoreAfter: 2,
        oppScoreAfter: 2,
        c9Economy: 'full',
        oppEconomy: 'full',
        ticks: [
          {
            t: 2,
            players: [
              p({ id: 'c1', name: 'OXY', team: 'C9', x: 0.35, y: 0.5, aimRad: 0 }),
              p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.41, y: 0.5, aimRad: Math.PI }),
              p({ id: 'o2', name: 'bang', team: 'OPP', x: variant === 'A' ? 0.68 : 0.89, y: 0.3, speedMps: 0 }),
            ],
          },
          {
            t: 12,
            players: [
              p({ id: 'c1', name: 'OXY', team: 'C9', x: 0.35, y: 0.5, aimRad: 0 }),
              p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.42, y: 0.5, aimRad: Math.PI }),
              p({ id: 'o2', name: 'bang', team: 'OPP', x: hiddenX, y: hiddenY, hp: variant === 'A' ? 100 : 35, speedMps: 0 }),
            ],
          },
        ],
        abilities:
          variant === 'A'
            ? [
                {
                  id: 'hidden-smoke-a',
                  t: 9,
                  duration: 14,
                  team: 'OPP',
                  agent: 'Omen',
                  playerName: 'bang',
                  type: 'smoke',
                  category: 'smoke',
                  revealsLocation: false,
                  x: 0.82,
                  y: 0.22,
                  castX: 0.75,
                  castY: 0.25,
                  radius: 0.04,
                  zone: 'B-Back',
                },
              ]
            : [],
        kills: [],
        spikeEvents: [],
        orbCaptures:
          variant === 'B'
            ? [{ t: 10, team: 'OPP', playerName: 'bang', x: 0.88, y: 0.8, zone: 'B-Orb' }]
            : [],
        damageEvents:
          variant === 'A'
            ? [{ t: 11, attacker: 'bang', attackerTeam: 'OPP', victim: 'zekken', victimTeam: 'OPP', damage: 25, weapon: 'Classic' }]
            : [],
      } as unknown as RoundData;
    };

    const roundA = makeTwin('A');
    const roundB = makeTwin('B');

    // Differential twin-history guarantee in C9 POV: identical visible frame, budget & narration
    const povA = derivePovFrameState(roundA, 12, 'C9', mask);
    const povB = derivePovFrameState(roundB, 12, 'C9', mask);
    expect(povA.visiblePlayers).toEqual(povB.visiblePlayers);
    expect(povA.displayAbilities).toEqual(povB.displayAbilities);
    expect(Array.from(povA.observableAbilityIds)).toEqual(Array.from(povB.observableAbilityIds));
    expect(Array.from(povA.observableOrbIndices)).toEqual(Array.from(povB.observableOrbIndices));
    expect(povA.povVis.byPlayerId.get('o2')).toEqual(povB.povVis.byPlayerId.get('o2'));

    const budgetA = computeDualResourceBudget(povA.players, roundA, 12, 'C9', povA.observableAbilityIds);
    const budgetB = computeDualResourceBudget(povB.players, roundB, 12, 'C9', povB.observableAbilityIds);
    expect(budgetA.opp.orbsCaptured).toBeNull();
    expect(budgetB.opp.orbsCaptured).toBeNull();
    expect(budgetA).toEqual(budgetB);

    const storyA = buildLiveStoryLine(roundA, povA.visiblePlayers, 12, 'Cloud9', 'Vortex', 'C9', povA.observableAbilityIds, povA.casterObservedAbilityIds, povA.observableOrbIndices);
    const storyB = buildLiveStoryLine(roundB, povB.visiblePlayers, 12, 'Cloud9', 'Vortex', 'C9', povB.observableAbilityIds, povB.casterObservedAbilityIds, povB.observableOrbIndices);
    expect(storyA.textEn).toBe(storyB.textEn);

    // Positive control: ALL-POV MUST observe the structural difference
    const allA = derivePovFrameState(roundA, 12, 'ALL', mask);
    const allB = derivePovFrameState(roundB, 12, 'ALL', mask);
    expect(allA.players).not.toEqual(allB.players);
    expect(allA.displayAbilities.length).toBe(1);
    expect(allB.displayAbilities.length).toBe(0);
  });

  it('evaluates event-time recon/caster/damage visibility without retroactive expiry leaks and formats clocks safely', () => {
    const mask = createSplitWallMask(100, 50);
    const round = {
      roundNumber: 2,
      durationSec: 40,
      ticks: [
        {
          t: 5,
          players: [
            p({ id: 'c1', name: 'OXY', team: 'C9', x: 0.3, y: 0.5, aimRad: 0 }),
            p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.72, y: 0.5, speedMps: 0 }),
          ],
        },
        {
          t: 15,
          players: [
            p({ id: 'c1', name: 'OXY', team: 'C9', x: 0.3, y: 0.5, aimRad: 0 }),
            p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.78, y: 0.5, speedMps: 0 }),
          ],
        },
      ],
      abilities: [
        {
          id: 'recon-early',
          t: 4,
          duration: 5.5,
          team: 'C9',
          agent: 'Sova',
          playerName: 'OXY',
          type: 'recon',
          category: 'recon',
          revealsLocation: true,
          x: 0.71,
          y: 0.5,
          castX: 0.3,
          castY: 0.5,
          radius: 0.08,
          zone: 'B-Main',
        },
      ],
      kills: [],
      damageEvents: [{ t: 13.5, attacker: 'OXY', attackerTeam: 'C9', victim: 'zekken', victimTeam: 'OPP', damage: 40, weapon: 'Vandal' }],
      orbCaptures: [],
    } as unknown as RoundData;

    // While recon is active (t = 6), enemy at 0.72 is scanned -> LKP is at 0.72
    const duringRecon = derivePovFrameState(round, 6, 'C9', mask);
    expect(duringRecon.povVis.byPlayerId.get('o1')?.status).toBe('spotted');

    // After recon expired (t = 15, after damage at t=13.5 behind wall), live position 0.78 is NOT tracked;
    // LKP remains pinned from last visual/combat instant or recon window
    const afterExpiry = derivePovFrameState(round, 15, 'C9', mask);
    expect(afterExpiry.povVis.byPlayerId.get('o1')?.status).toBe('lkp');
    expect(afterExpiry.povVis.byPlayerId.get('o1')?.lkpX).toBeLessThan(0.775);

    // Clock rollover guard: never emit 0:60.0 or 0:60.000
    expect(formatClockMs(59.999, 1)).toBe('1:00.0');
    expect(formatClockMs(59.999, 3)).toBe('0:59.999');
  });

  it('breaks POV trail segments across Fog and long unobservable gaps', () => {
    const mask = createSplitWallMask(100, 50);
    const baseOpp = p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.4, y: 0.5, speedMps: 0 });
    const round = {
      roundNumber: 1,
      durationSec: 30,
      ticks: [
        { t: 2, players: [p({ id: 'c1', team: 'C9', x: 0.3, y: 0.5, aimRad: 0 }), { ...baseOpp, x: 0.36 }] },
        { t: 2.5, players: [p({ id: 'c1', team: 'C9', x: 0.3, y: 0.5, aimRad: 0 }), { ...baseOpp, x: 0.39 }] },
        { t: 4, players: [p({ id: 'c1', team: 'C9', x: 0.3, y: 0.5, aimRad: 0 }), { ...baseOpp, x: 0.7 }] }, // hidden behind wall at x=0.5
        { t: 5.5, players: [p({ id: 'c1', team: 'C9', x: 0.3, y: 0.5, aimRad: 0 }), { ...baseOpp, x: 0.41 }] },
        { t: 6, players: [p({ id: 'c1', team: 'C9', x: 0.3, y: 0.5, aimRad: 0 }), { ...baseOpp, x: 0.42 }] }, // visible again
      ],
      abilities: [],
      kills: [],
      damageEvents: [],
      orbCaptures: [],
    } as unknown as RoundData;

    const segments = getPovScopedPlayerTrail(round, { ...baseOpp, x: 0.42 }, 6, 6, 'C9', mask, true);
    expect(segments.length).toBe(2);
    expect(segments[0]).toHaveLength(2);
    expect(segments[1]).toHaveLength(2);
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

  it('enforces blind kill/damage LKP negation, degraded smoke blocking, self-smoke probes, quantized sound rings, off-midpoint trail splits, and recon redaction', () => {
    const wallMask = createSplitWallMask(100, 50);

    // 1. Degraded mask (null) still blocks LOS through active smoke
    const degradedSmokeRound = {
      roundNumber: 1,
      durationSec: 40,
      ticks: [
        {
          t: 4,
          players: [
            p({ id: 'c1', name: 'OXY', team: 'C9', x: 0.35, y: 0.5, aimRad: 0 }),
            p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.45, y: 0.5, weapon: 'Operator', hasOperator: true }),
          ],
        },
      ],
      abilities: [
        {
          id: 'smk-mid',
          t: 2,
          duration: 15,
          team: 'OPP',
          agent: 'Omen',
          playerName: 'bang',
          type: 'smoke',
          category: 'smoke',
          x: 0.4,
          y: 0.5,
          castX: 0.72,
          castY: 0.5,
          radius: 0.035,
          zone: 'Mid',
        },
      ],
      kills: [],
      spikeEvents: [{ type: 'planted', t: 3, site: 'B', x: 0.78, y: 0.75, playerName: 'zekken' }],
      damageEvents: [],
      orbCaptures: [],
    } as unknown as RoundData;

    const degradedSmoked = derivePovFrameState(degradedSmokeRound, 4, 'C9', null);
    expect(degradedSmoked.povVis.wallMaskDegraded).toBe(true);
    expect(degradedSmoked.povVis.byPlayerId.get('o1')?.status).toBe('unknown');
    expect(degradedSmoked.plantedPointKnown).toBe(false);

    // 2. Self-smoke perimeter probe visible even when center is behind wall, while caster remains hidden in Fog
    const probeMask = createSplitWallMask(100, 52);
    const selfSmokeRound = {
      roundNumber: 1,
      durationSec: 30,
      ticks: [
        {
          t: 5,
          players: [
            p({ id: 'c1', name: 'OXY', team: 'C9', x: 0.35, y: 0.5, aimRad: 0 }),
            p({ id: 'o1', name: 'bang', team: 'OPP', x: 0.72, y: 0.5, speedMps: 0 }),
          ],
        },
      ],
      abilities: [
        {
          id: 'smk-wall-edge',
          t: 4,
          duration: 15,
          team: 'OPP',
          agent: 'Omen',
          playerName: 'bang',
          type: 'smoke',
          category: 'smoke',
          x: 0.52,
          y: 0.5,
          castX: 0.72,
          castY: 0.5,
          viewX: -1,
          viewY: 0,
          radius: 0.06, // perimeter x - 0.06*0.72 = 0.4768 reaches friendly side of x=0.5 wall
          zone: 'A-Main',
        },
      ],
      kills: [],
      spikeEvents: [],
      damageEvents: [],
      orbCaptures: [],
    } as unknown as RoundData;
    const smokePov = derivePovFrameState(selfSmokeRound, 5, 'C9', probeMask);
    expect(smokePov.observableAbilityIds.has('smk-wall-edge')).toBe(true);
    expect(smokePov.casterObservedAbilityIds.has('smk-wall-edge')).toBe(false);
    const redactedSmoke = smokePov.displayAbilities.find((a) => a.event.id === 'smk-wall-edge')?.event;
    expect(redactedSmoke?.playerName).toBe('Enemy Utility');
    expect(redactedSmoke?.castX).toBeUndefined();
    expect(redactedSmoke?.viewX).toBeUndefined();

    // 3. Blind kill & blind damage across wall must NEVER leak LKP; 0.531 quantizes to 0.520; recon enemy stays inspectable=false
    const blindAndSoundRound = {
      roundNumber: 2,
      durationSec: 40,
      ticks: [
        {
          t: 10,
          players: [
            p({ id: 'c1', name: 'OXY', team: 'C9', x: 0.47, y: 0.5, aimRad: 0 }),
            p({ id: 'c2', name: 'mitch', team: 'C9', x: 0.46, y: 0.5, aimRad: 0 }),
            p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.531, y: 0.529, speedMps: 5.1, weapon: 'Operator', hasOperator: true, hasSpike: true, hp: 62 }),
            p({ id: 'o2', name: 'johnqt', team: 'OPP', x: 0.82, y: 0.25, speedMps: 0, weapon: 'Vandal', hp: 85 }),
          ],
        },
      ],
      abilities: [
        {
          id: 'c9-recon',
          t: 9,
          duration: 5,
          team: 'C9',
          agent: 'Sova',
          playerName: 'mitch',
          type: 'recon',
          category: 'recon',
          revealsLocation: true,
          x: 0.82,
          y: 0.25,
          castX: 0.46,
          castY: 0.5,
          radius: 0.08,
          zone: 'A-Site',
        },
      ],
      kills: [
        // Enemy wallbangs C9 player behind wall without friendly LOS to killer -> NO shooter LKP at (0.82, 0.25)
        {
          t: 8,
          killer: 'johnqt',
          killerTeam: 'OPP',
          victim: 'vanity',
          victimTeam: 'C9',
          weapon: 'Vandal',
          kx: 0.82,
          ky: 0.25,
          vx: 0.46,
          vy: 0.5,
          headshot: false,
          firstBlood: true,
        },
      ],
      spikeEvents: [],
      damageEvents: [
        { t: 9.5, attacker: 'johnqt', attackerTeam: 'OPP', victim: 'vanity', victimTeam: 'C9', damage: 50, weapon: 'Vandal' },
      ],
      orbCaptures: [],
    } as unknown as RoundData;

    const bsPov = derivePovFrameState(blindAndSoundRound, 10, 'C9', wallMask);
    // Sound ripple quantized 0.531 -> 0.520 (step 0.04) and 0.529 -> 0.520, opaque ringId only
    expect(bsPov.povVis.soundRings).toHaveLength(1);
    expect(bsPov.povVis.soundRings[0]).toEqual({ ringId: 'sound-0', x: 0.52, y: 0.52 });
    expect(bsPov.povVis.byPlayerId.get('o1')?.inspectable).toBe(false);
    // Blind killer johnqt got scanned by recon ONLY -> spotted, inspectable=false, strictly redacted display record
    expect(bsPov.povVis.byPlayerId.get('o2')?.status).toBe('spotted');
    expect(bsPov.povVis.byPlayerId.get('o2')?.inspectable).toBe(false);
    expect(bsPov.inspectablePlayerIds.has('o2')).toBe(false);
    const visO2 = bsPov.visiblePlayers.find((pl) => pl.id === 'o2')!;
    expect(visO2.redacted).toBe(true);
    expect(visO2.weapon).toBe('Unknown');
    expect(visO2.hp).toBe(0);
    expect(visO2.money).toBe(0);
    expect(visO2.ultReady).toBe(false);
    expect(visO2.speedMps).toBe(0);
    expect(visO2.velocityCmS).toBeUndefined();

    // Recon-redacted enemy record is byte-identical even when hidden HP/money/ult/speed/velocity change
    const alteredReconRound = {
      ...blindAndSoundRound,
      ticks: blindAndSoundRound.ticks.map((tk) => ({
        ...tk,
        players: tk.players.map((pl) =>
          pl.id === 'o2'
            ? { ...pl, hp: 17, money: 9000, ultReady: true, speedMps: 6.4, velocityCmS: { x: 640, y: 0, z: 0 } }
            : pl
        ),
      })),
    } as unknown as RoundData;
    const altReconO2 = derivePovFrameState(alteredReconRound, 10, 'C9', wallMask).visiblePlayers.find(
      (pl) => pl.id === 'o2'
    )!;
    expect(visO2).toEqual(altReconO2);

    // Non-refreshing stale LKP on blind damage + killer past 0.32 rifle sight cap (0.35 open ground -> blocked!)
    const openMask: WalkabilityMask = {
      width: 100,
      height: 100,
      data: new Uint8Array(100 * 100).fill(1),
    };
    const staleDamageRound = {
      ...blindAndSoundRound,
      abilities: [],
      ticks: [
        {
          t: 4,
          players: [
            p({ id: 'c1', team: 'C9', x: 0.25, y: 0.5, aimRad: 0, weapon: 'Vandal' }),
            p({ id: 'o2', name: 'johnqt', team: 'OPP', x: 0.42, y: 0.5, aimRad: Math.PI, weapon: 'Vandal', speedMps: 0 }),
          ],
        },
        {
          t: 6,
          players: [
            p({ id: 'c1', team: 'C9', x: 0.25, y: 0.5, aimRad: Math.PI, weapon: 'Vandal' }),
            p({ id: 'o2', name: 'johnqt', team: 'OPP', x: 0.6, y: 0.5, aimRad: Math.PI, weapon: 'Vandal', speedMps: 0 }),
          ],
        },
        {
          t: 10,
          players: [
            p({ id: 'c1', team: 'C9', x: 0.25, y: 0.5, aimRad: Math.PI, weapon: 'Vandal' }),
            p({ id: 'o2', name: 'johnqt', team: 'OPP', x: 0.6, y: 0.5, aimRad: Math.PI, weapon: 'Vandal', speedMps: 0 }),
          ],
        },
      ],
      kills: [
        { t: 8, killer: 'johnqt', killerTeam: 'OPP', victim: 'OXY', victimTeam: 'C9', weapon: 'Vandal', kx: 0.6, ky: 0.5, vx: 0.25, vy: 0.5, headshot: false, firstBlood: true },
      ],
      damageEvents: [
        { t: 9.5, attacker: 'johnqt', attackerTeam: 'OPP', victim: 'OXY', victimTeam: 'C9', damage: 40, weapon: 'Vandal' },
      ],
    } as unknown as RoundData;
    const stalePov = derivePovFrameState(staleDamageRound, 10, 'C9', openMask);
    expect(stalePov.povVis.byPlayerId.get('o2')?.status).toBe('lkp');
    expect(stalePov.povVis.byPlayerId.get('o2')?.lkpX).toBeCloseTo(0.42, 2);
    expect(stalePov.povVis.byPlayerId.get('o2')?.lkpAgeSec).toBeCloseTo(6.0, 1);

    // Unspotted detonation must NOT reveal hidden plantedPointKnown coordinates
    const blindDetonateRound = {
      ...blindAndSoundRound,
      abilities: [],
      spikeEvents: [
        { type: 'planted', t: 6, site: 'A', x: 0.85, y: 0.25, playerName: 'johnqt' },
        { type: 'detonated', t: 10, site: 'A', x: 0.85, y: 0.25, playerName: 'Spike' },
      ],
    } as unknown as RoundData;
    expect(derivePovFrameState(blindDetonateRound, 11, 'C9', wallMask).plantedPointKnown).toBe(false);

    // Before ticks[0].t (t = 5) with pre-tick blind damage (t = 3) -> zero causal LKP on blind killer
    const preTickBlind = {
      ...blindAndSoundRound,
      damageEvents: [
        { t: 3, attacker: 'johnqt', attackerTeam: 'OPP', victim: 'vanity', victimTeam: 'C9', damage: 50, weapon: 'Vandal' },
        ...blindAndSoundRound.damageEvents,
      ],
    } as unknown as RoundData;
    const earlyPov = derivePovFrameState(preTickBlind, 5, 'C9', wallMask);
    expect(earlyPov.visiblePlayers).toHaveLength(0);
    expect(earlyPov.povVis.byPlayerId.get('o2')?.status ?? 'unknown').toBe('unknown');

    // Blind kill without recon -> must NOT create LKP on killer
    const noReconBlind = { ...blindAndSoundRound, abilities: [] } as unknown as RoundData;
    const noReconPov = derivePovFrameState(noReconBlind, 10, 'C9', wallMask);
    expect(noReconPov.povVis.byPlayerId.get('o2')?.status).toBe('unknown');

    // 4. Off-midpoint trail leg split (pillar blocks 0.25 sub-step at x=[0.30..0.35] while 0.50 midpoint x=0.40 is clear)
    const pillarMask: WalkabilityMask = {
      width: 100,
      height: 100,
      data: new Uint8Array(100 * 100).fill(1),
    };
    for (let y = 46; y <= 49; y++) {
      for (let x = 30; x <= 35; x++) {
        pillarMask.data[y * 100 + x] = 0;
      }
    }
    const offMidRound = {
      roundNumber: 3,
      durationSec: 20,
      ticks: [
        { t: 1.5, players: [p({ id: 'c1', team: 'C9', x: 0.24, y: 0.44, aimRad: Math.PI / 2 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.24, y: 0.52, speedMps: 0 })] },
        { t: 2.0, players: [p({ id: 'c1', team: 'C9', x: 0.26, y: 0.44, aimRad: Math.PI / 2 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.26, y: 0.52, speedMps: 0 })] },
        { t: 3.5, players: [p({ id: 'c1', team: 'C9', x: 0.54, y: 0.44, aimRad: Math.PI / 2 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.54, y: 0.52, speedMps: 0 })] },
        { t: 4.0, players: [p({ id: 'c1', team: 'C9', x: 0.56, y: 0.44, aimRad: Math.PI / 2 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.56, y: 0.52, speedMps: 0 })] },
      ],
      abilities: [],
      kills: [],
      damageEvents: [],
      orbCaptures: [],
    } as unknown as RoundData;
    const splitTrail = getPovScopedPlayerTrail(offMidRound, p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.56, y: 0.52 }), 4.0, 5, 'C9', pillarMask, true);
    expect(splitTrail.length).toBe(2);
    expect(splitTrail[0]).toHaveLength(2);
    expect(splitTrail[1]).toHaveLength(2);

    // 5. Short mid-leg smoke [1.10..1.20] on dense sub-step / boundary midpoint splits visible enemy trail cleanly
    const shortSmokeRound = {
      roundNumber: 5,
      durationSec: 12,
      ticks: [
        { t: 0.8, players: [p({ id: 'c1', team: 'C9', x: 0.5, y: 0.38, aimRad: Math.PI / 2 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.38, y: 0.52, speedMps: 0 })] },
        { t: 1.0, players: [p({ id: 'c1', team: 'C9', x: 0.5, y: 0.38, aimRad: Math.PI / 2 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.4, y: 0.52, speedMps: 0 })] },
        { t: 1.5, players: [p({ id: 'c1', team: 'C9', x: 0.5, y: 0.38, aimRad: Math.PI / 2 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.6, y: 0.52, speedMps: 0 })] },
        { t: 1.7, players: [p({ id: 'c1', team: 'C9', x: 0.5, y: 0.38, aimRad: Math.PI / 2 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.62, y: 0.52, speedMps: 0 })] },
      ],
      abilities: [
        { id: 'smk-mid', t: 1.1, duration: 0.1, team: 'OPP', playerName: 'zekken', agent: 'Omen', abilityName: 'Dark Cover', type: 'smoke', category: 'smoke', x: 0.45, y: 0.45, radius: 0.055, zone: 'Mid', inferredLanding: false },
      ],
      kills: [],
      damageEvents: [],
      orbCaptures: [],
    } as unknown as RoundData;
    const smokeSplitTrail = getPovScopedPlayerTrail(
      shortSmokeRound,
      p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.62, y: 0.52 }),
      1.7,
      5,
      'C9',
      openMask,
      true
    );
    expect(smokeSplitTrail.length).toBe(2);
    expect(smokeSplitTrail[0]).toHaveLength(2);
    expect(smokeSplitTrail[1]).toHaveLength(2);
  });

  it('keeps chronological abilityFirstObservedAt invariant, redacts unobserved onset timing even when caster known, and requires visual LOS for orb/spike actors', () => {
    const wallMask = createSplitWallMask(100, 50);
    const openMask: WalkabilityMask = {
      width: 100,
      height: 100,
      data: new Uint8Array(100 * 100).fill(1),
    };

    // 1. Chronological abilityFirstObservedAt invariance + unobserved onset redaction even when caster IS in direct LOS
    // Enemy zekken casts smoke behind half-wall (x=0.50, y>=0.35) at t=2s or t=3.5s; C9 peeks through north gap at t=5.5s
    const halfWallMask: WalkabilityMask = {
      width: 100,
      height: 100,
      data: new Uint8Array(100 * 100).fill(1),
    };
    for (let y = 35; y < 100; y++) {
      halfWallMask.data[y * 100 + 50] = 0;
    }
    const makeChronoRound = (castT: number) =>
      ({
        roundNumber: 7,
        c9Side: 'DEF',
        durationSec: 20,
        ticks: [
          { t: 0, players: [p({ id: 'c1', team: 'C9', x: 0.3, y: 0.5, aimRad: 0 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.7, y: 0.5, aimRad: Math.PI })] },
          { t: 5.0, players: [p({ id: 'c1', team: 'C9', x: 0.3, y: 0.5, aimRad: 0 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.62, y: 0.5, aimRad: Math.PI })] },
          { t: 5.5, players: [p({ id: 'c1', team: 'C9', x: 0.55, y: 0.25, aimRad: Math.PI / 2 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.64, y: 0.5, aimRad: -Math.PI / 2 })] },
          { t: 10, players: [p({ id: 'c1', team: 'C9', x: 0.55, y: 0.25, aimRad: Math.PI / 2 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.64, y: 0.5, aimRad: -Math.PI / 2 })] },
        ],
        abilities: [
          { id: 'late-seen-smk', t: castT, duration: 15, team: 'OPP', playerName: 'zekken', agent: 'Omen', abilityName: 'Dark Cover', type: 'smoke', category: 'smoke', x: 0.62, y: 0.5, radius: 0.055, zone: 'Mid', inferredLanding: false },
        ],
        kills: [],
        damageEvents: [],
        orbCaptures: [],
        spikeEvents: [],
      }) as unknown as RoundData;

    const chronoAt6A = derivePovFrameState(makeChronoRound(2.0), 6.0, 'C9', halfWallMask);
    const chronoAt10A = derivePovFrameState(makeChronoRound(2.0), 10.0, 'C9', halfWallMask);
    const chronoAt10B = derivePovFrameState(makeChronoRound(3.5), 10.0, 'C9', halfWallMask);

    // Seeking from t=6 -> t=10 must preserve exact chronological abilityFirstObservedAt (5.5s, never shifted by probe step)
    const obsA6 = chronoAt6A.abilityFirstObservedAt.get('late-seen-smk');
    const obsA10 = chronoAt10A.abilityFirstObservedAt.get('late-seen-smk');
    const obsB10 = chronoAt10B.abilityFirstObservedAt.get('late-seen-smk');
    expect(obsA6).toBe(obsA10);
    expect(obsA10).toBe(obsB10);
    // Onset happened at t=2 / t=3.5 while smoke center (0.62) was behind x=0.5 wall until t=5.5 -> onset unspotted!
    expect(chronoAt10A.onsetObservedAbilityIds.has('late-seen-smk')).toBe(false);
    // When caster was hidden at cast time AND smoke landing stayed behind wall until t=5.5 -> both caster AND onset remain unspotted
    const abA10 = chronoAt10A.displayAbilities[0];
    const abB10 = chronoAt10B.displayAbilities[0];
    expect(chronoAt10A.casterObservedAbilityIds.has('late-seen-smk')).toBe(false);
    expect(abA10.onsetObserved).toBe(false);
    expect(abA10.remaining).toBe(0);
    expect(abA10.progress).toBe(0);
    expect(abA10).toEqual(abB10);

    // When caster WAS directly visible at cast time (x=0.35, y=0.25 -> left of half-wall) yet cast landed behind wall (0.62, 0.50)
    // and smoke is only observed later at t=5.5 -> casterObserved=true YET onsetObserved=false -> remaining/progress MUST still be zero-redacted!
    const makeOpenCasterChronoRound = (castT: number) =>
      ({
        ...makeChronoRound(castT),
        ticks: [
          { t: 0, players: [p({ id: 'c1', team: 'C9', x: 0.25, y: 0.25, aimRad: 0 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.35, y: 0.25, aimRad: 0 })] },
          { t: 5.0, players: [p({ id: 'c1', team: 'C9', x: 0.25, y: 0.25, aimRad: 0 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.65, y: 0.5, aimRad: Math.PI })] },
          { t: 5.5, players: [p({ id: 'c1', team: 'C9', x: 0.55, y: 0.25, aimRad: Math.PI / 2 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.65, y: 0.5, aimRad: -Math.PI / 2 })] },
          { t: 10, players: [p({ id: 'c1', team: 'C9', x: 0.55, y: 0.25, aimRad: Math.PI / 2 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.65, y: 0.5, aimRad: -Math.PI / 2 })] },
        ],
        abilities: [
          { id: 'open-caster-smk', t: castT, duration: 15, team: 'OPP', playerName: 'zekken', agent: 'Omen', abilityName: 'Dark Cover', type: 'smoke', category: 'smoke', x: 0.62, y: 0.5, castX: 0.35, castY: 0.25, radius: 0.055, zone: 'Mid', inferredLanding: false },
        ],
      }) as unknown as RoundData;
    const ocA10 = derivePovFrameState(makeOpenCasterChronoRound(2.0), 10.0, 'C9', halfWallMask);
    const ocB10 = derivePovFrameState(makeOpenCasterChronoRound(3.5), 10.0, 'C9', halfWallMask);
    expect(ocA10.casterObservedAbilityIds.has('open-caster-smk')).toBe(true);
    expect(ocA10.onsetObservedAbilityIds.has('open-caster-smk')).toBe(false);
    expect(ocA10.displayAbilities[0].onsetObserved).toBe(false);
    expect(ocA10.displayAbilities[0].remaining).toBe(0);
    expect(ocA10.displayAbilities[0].progress).toBe(0);
    expect(ocA10.displayAbilities[0]).toEqual(ocB10.displayAbilities[0]);

    // 2. Recon-only (not reason === 'los') MUST NOT expose orbCaptures actor or planted/defused spike actor
    // Smoke at (0.60, 0.49, r=0.05) blocks LOS from c1 (0.42, 0.42) to zekken (0.72, 0.52) while c9-dart scans zekken
    // and open orb location (0.68, 0.34) remains directly visible (dist 0.27 < 0.38).
    const reconOnlyActorRound = {
      roundNumber: 8,
      c9Side: 'DEF',
      durationSec: 30,
      ticks: [
        { t: 5, players: [p({ id: 'c1', team: 'C9', x: 0.42, y: 0.42, aimRad: 0 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.72, y: 0.52, aimRad: Math.PI })] },
        { t: 12, players: [p({ id: 'c1', team: 'C9', x: 0.42, y: 0.42, aimRad: 0 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.72, y: 0.52, aimRad: Math.PI })] },
      ],
      abilities: [
        { id: 'smk-blk-actor', t: 4.0, duration: 15, team: 'C9', playerName: 'P1', agent: 'Omen', abilityName: 'Dark Cover', type: 'smoke', category: 'smoke', x: 0.6, y: 0.49, radius: 0.05, zone: 'B', inferredLanding: false },
        { id: 'c9-dart', t: 4.5, duration: 4, team: 'C9', playerName: 'P1', agent: 'Sova', abilityName: 'Recon Bolt', type: 'recon', category: 'recon', x: 0.7, y: 0.5, radius: 0.14, revealsLocation: true, zone: 'B', inferredLanding: false },
      ],
      kills: [],
      damageEvents: [],
      orbCaptures: [{ t: 6.0, team: 'OPP', playerName: 'zekken', x: 0.68, y: 0.34, zone: 'B' }],
      spikeEvents: [
        { type: 'planted', t: 6.5, site: 'B', x: 0.72, y: 0.52, playerName: 'zekken' },
        { type: 'detonated', t: 10.0, site: 'B', x: 0.72, y: 0.52, playerName: 'Spike' },
      ],
    } as unknown as RoundData;

    const reconOrbPov = derivePovFrameState(reconOnlyActorRound, 7.0, 'C9', openMask);
    expect(reconOrbPov.povVis.byPlayerId.get('o1')?.status).toBe('spotted');
    expect(reconOrbPov.povVis.byPlayerId.get('o1')?.inspectable).toBe(false);
    expect(reconOrbPov.observableOrbIndices.has(0)).toBe(true);
    expect(reconOrbPov.casterObservedOrbIndices.has(0)).toBe(false);
    expect(reconOrbPov.plantedActorObserved).toBe(false);

    // 3. detonated spike ceiling stops late plant lookup beyond round end/detonation
    const lateDetonatedCheck = derivePovFrameState(
      {
        ...reconOnlyActorRound,
        abilities: [],
        ticks: [
          { t: 0, players: [p({ id: 'c1', team: 'C9', x: 0.2, y: 0.5 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.85, y: 0.5 })] },
          { t: 15, players: [p({ id: 'c1', team: 'C9', x: 0.75, y: 0.5, aimRad: 0 }), p({ id: 'o1', name: 'zekken', team: 'OPP', x: 0.85, y: 0.5 })] },
        ],
        spikeEvents: [
          { type: 'planted', t: 6, site: 'B', x: 0.85, y: 0.5, playerName: 'zekken' },
          { type: 'detonated', t: 10, site: 'B', x: 0.85, y: 0.5, playerName: 'Spike' },
        ],
      } as unknown as RoundData,
      15,
      'C9',
      wallMask
    );
    expect(lateDetonatedCheck.plantedPointKnown).toBe(false);
  });
});
