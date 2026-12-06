import { describe, expect, it } from 'vitest';
import { interpolatePlayers } from './gridParser';
import { BUILTIN_SERIES } from './sampleData';
import { buildLiveStoryLine } from './storyNarration';

describe('storyNarration — Plain-Language Play-by-Play Caption Engine', () => {
  it('narrates First Blood elimination and Fake Defuse in both EN and ZH', () => {
    const r1 = BUILTIN_SERIES.ascent.rounds[0];
    const fb = r1.kills.find((k) => k.firstBlood)!;
    const fbPlayers = interpolatePlayers(r1, fb.t + 0.5);
    const fbLine = buildLiveStoryLine(r1, fbPlayers, fb.t + 0.5, 'Cloud9', 'Vortex');
    expect(fbLine.mood).toBe('duel');
    expect(fbLine.badgeEn).toBe('FIRST BLOOD');
    expect(fbLine.textEn).toContain(fb.killer);
    expect(fbLine.textZh).toContain(fb.victim);

    const fake = (r1.defuseAttempts ?? []).find((d) => d.type === 'stop')!;
    const fakePlayers = interpolatePlayers(r1, fake.t + 0.5);
    const fakeLine = buildLiveStoryLine(r1, fakePlayers, fake.t + 0.5, 'Cloud9', 'Vortex');
    expect(fakeLine.mood).toBe('fake');
    expect(fakeLine.badgeZh).toBe('假拆骗枪');
  });

  it('narrates Operator watch on full-buy opening frames', () => {
    const r3 = BUILTIN_SERIES.ascent.rounds[2];
    const openPlayers = interpolatePlayers(r3, 2.0);
    const openLine = buildLiveStoryLine(r3, openPlayers, 2.0, 'Cloud9', 'Vortex');
    expect(openLine.mood).toBe('opening');
    expect(openLine.badgeEn).toBe('OP WATCH');
    expect(openLine.textEn).toContain('Operator');
  });

  it('narrates post-plant countdown cleanly when Spike is down', () => {
    const r3 = BUILTIN_SERIES.ascent.rounds[2];
    const plant = r3.spikeEvents.find((s) => s.type === 'planted')!;
    const postPlayers = interpolatePlayers(r3, plant.t + 4);
    const postLine = buildLiveStoryLine(r3, postPlayers, plant.t + 4, 'Cloud9', 'Vortex');
    expect(postLine.mood).toBe('plant');
    expect(postLine.badgeEn).toContain(`SITE ${plant.site}`);
  });

  it('masks hidden enemy fake defuse, unobserved utility, and unspotted Op identity in Fog POV', () => {
    const r1 = BUILTIN_SERIES.ascent.rounds[0];
    const fake = (r1.defuseAttempts ?? []).find((d) => d.type === 'stop')!;
    const povHiddenTeam = fake.team === 'C9' ? 'OPP' : 'C9';
    const fakePlayers = interpolatePlayers(r1, fake.t + 0.5).filter((p) => p.team === povHiddenTeam);
    const maskedLine = buildLiveStoryLine(
      r1,
      fakePlayers,
      fake.t + 0.5,
      'Cloud9',
      'Vortex',
      povHiddenTeam,
      new Set()
    );
    expect(maskedLine.mood).not.toBe('fake');

    const r3 = BUILTIN_SERIES.ascent.rounds[2];
    const allOpen = interpolatePlayers(r3, 2.0);
    const hiddenOpHolder = allOpen.find((p) => p.alive && (p.hasOperator || p.weapon === 'Operator'))!;
    const povSide = hiddenOpHolder.team === 'C9' ? 'OPP' : 'C9';
    const onlyPovTeam = allOpen.filter((p) => p.team === povSide);
    const oppPovOpen = buildLiveStoryLine(r3, onlyPovTeam, 2.0, 'Cloud9', 'Vortex', povSide, new Set());
    expect(oppPovOpen.textEn).not.toContain(hiddenOpHolder.name);
  });

  it('uses initial roster size rather than hardcoded 5, keeps settled post-explosion rounds settled, and masks enemy casters/orbs', () => {
    const customRound = {
      roundNumber: 7,
      durationSec: 45,
      c9Side: 'ATK',
      winner: 'C9',
      winReason: 'spike-detonated',
      c9ScoreAfter: 4,
      oppScoreAfter: 3,
      c9Economy: 'full',
      oppEconomy: 'full',
      ticks: [
        {
          t: 0,
          players: [
            { id: 'c1', name: 'OXY', team: 'C9', agent: 'Jett', role: 'Duelist', x: 0.2, y: 0.5, aimRad: 0, hp: 100, alive: true, weapon: 'Vandal', hasSpike: true },
            { id: 'c2', name: 'mitch', team: 'C9', agent: 'Sova', role: 'Initiator', x: 0.22, y: 0.5, aimRad: 0, hp: 100, alive: true, weapon: 'Phantom', hasSpike: false },
            { id: 'c3', name: 'Xeppaa', team: 'C9', agent: 'Skye', role: 'Initiator', x: 0.24, y: 0.5, aimRad: 0, hp: 100, alive: true, weapon: 'Vandal', hasSpike: false },
            { id: 'c4', name: 'penny', team: 'C9', agent: 'Chamber', role: 'Sentinel', x: 0.26, y: 0.5, aimRad: 0, hp: 100, alive: true, weapon: 'Vandal', hasSpike: false },
            { id: 'o1', name: 'E1', team: 'OPP', agent: 'Omen', role: 'Controller', x: 0.7, y: 0.5, aimRad: 3, hp: 100, alive: true, weapon: 'Vandal', hasSpike: false },
            { id: 'o2', name: 'E2', team: 'OPP', agent: 'Raze', role: 'Duelist', x: 0.72, y: 0.5, aimRad: 3, hp: 100, alive: true, weapon: 'Vandal', hasSpike: false },
            { id: 'o3', name: 'E3', team: 'OPP', agent: 'Cypher', role: 'Sentinel', x: 0.74, y: 0.5, aimRad: 3, hp: 100, alive: true, weapon: 'Vandal', hasSpike: false },
            { id: 'o4', name: 'E4', team: 'OPP', agent: 'Fade', role: 'Initiator', x: 0.76, y: 0.5, aimRad: 3, hp: 100, alive: true, weapon: 'Vandal', hasSpike: false },
          ],
        },
      ],
      abilities: [
        { id: 'ab-c9-1', t: 8, duration: 15, team: 'C9', agent: 'Skye', playerName: 'Xeppaa', type: 'flash', x: 0.5, y: 0.5, radius: 0.03, zone: 'A-Main' },
      ],
      kills: [],
      orbCaptures: [{ t: 5, team: 'C9', playerName: 'OXY', x: 0.3, y: 0.4, zone: 'A-Orb' }],
      spikeEvents: [
        { type: 'planted', t: 18, site: 'A', x: 0.3, y: 0.2, playerName: 'OXY' },
        { type: 'detonated', t: 35, site: 'A', x: 0.3, y: 0.2, playerName: 'Spike' },
      ],
    } as any;

    const fourRosterOpen = buildLiveStoryLine(customRound, customRound.ticks[0].players, 2.0, 'Cloud9', 'Enemy', 'ALL');
    expect(fourRosterOpen.textEn).not.toContain('All 5');

    // Settled Spike stays settled past detonation + 5s (t = 42s)
    const afterDetonation = buildLiveStoryLine(customRound, customRound.ticks[0].players, 42.0, 'Cloud9', 'Enemy', 'ALL');
    expect(afterDetonation.badgeEn).toBe('DETONATED');

    // In OPP POV with zone-visible C9 ability but unobserved caster, never leak caster name; name C9 team cleanly
    const maskedUtil = buildLiveStoryLine(
      customRound,
      customRound.ticks[0].players.filter((p: any) => p.team === 'OPP'),
      8.5,
      'Cloud9',
      'Enemy',
      'OPP',
      new Set(['ab-c9-1']),
      new Set(),
      new Set(),
      new Set(['o1', 'o2']),
      false,
      new Map([['ab-c9-1', 8.0]]),
      new Set(['ab-c9-1'])
    );
    expect(maskedUtil.textEn).toContain('Cloud9');
    expect(maskedUtil.textEn).not.toContain('Xeppaa');
    expect(maskedUtil.textEn).not.toContain('OXY');
  });

  it('tracks causal alive counts across Sage revive, gates OP WATCH via inspectablePlayerIds, masks hidden defuser, and honors 2.5s window', () => {
    const round = {
      roundNumber: 4,
      durationSec: 50,
      c9Side: 'ATK',
      winner: 'C9',
      winReason: 'spike-defused',
      c9ScoreAfter: 2,
      oppScoreAfter: 2,
      c9Economy: 'full',
      oppEconomy: 'full',
      ticks: [
        {
          t: 0,
          players: [
            { id: 'c1', name: 'OXY', team: 'C9', agent: 'Jett', role: 'Duelist', x: 0.2, y: 0.5, aimRad: 0, hp: 100, alive: true, weapon: 'Vandal', hasSpike: true },
            { id: 'c2', name: 'vanity', team: 'C9', agent: 'Sage', role: 'Sentinel', x: 0.22, y: 0.5, aimRad: 0, hp: 100, alive: true, weapon: 'Phantom', hasSpike: false },
            { id: 'o1', name: 'OpHolder', team: 'OPP', agent: 'Chamber', role: 'Sentinel', x: 0.8, y: 0.5, aimRad: 3, hp: 100, alive: true, weapon: 'Operator', hasOperator: true, hasSpike: false },
            { id: 'o2', name: 'DefuserGuy', team: 'OPP', agent: 'Omen', role: 'Controller', x: 0.78, y: 0.25, aimRad: 3, hp: 100, alive: true, weapon: 'Phantom', hasSpike: false },
          ],
        },
        {
          t: 10,
          players: [
            { id: 'c1', name: 'OXY', team: 'C9', agent: 'Jett', role: 'Duelist', x: 0.5, y: 0.5, aimRad: 0, hp: 100, alive: true, weapon: 'Vandal', hasSpike: true },
            { id: 'c2', name: 'vanity', team: 'C9', agent: 'Sage', role: 'Sentinel', x: 0.45, y: 0.5, aimRad: 0, hp: 100, alive: true, weapon: 'Phantom', hasSpike: false },
            { id: 'o1', name: 'OpHolder', team: 'OPP', agent: 'Chamber', role: 'Sentinel', x: 0.8, y: 0.5, aimRad: 3, hp: 100, alive: true, weapon: 'Operator', hasOperator: true, hasSpike: false },
            { id: 'o2', name: 'DefuserGuy', team: 'OPP', agent: 'Omen', role: 'Controller', x: 0.78, y: 0.25, aimRad: 3, hp: 100, alive: true, weapon: 'Phantom', hasSpike: false },
          ],
        },
      ],
      abilities: [],
      kills: [
        { t: 5, killer: 'OpHolder', killerTeam: 'OPP', victim: 'OXY', victimTeam: 'C9', weapon: 'Operator', kx: 0.8, ky: 0.5, vx: 0.5, vy: 0.5, headshot: false, firstBlood: true },
      ],
      spikeEvents: [{ type: 'planted', t: 15, site: 'A', x: 0.75, y: 0.25, playerName: 'OXY' }],
      defuseAttempts: [{ t: 22, type: 'stop', playerName: 'DefuserGuy', team: 'OPP' }],
      orbCaptures: [],
    } as any;

    // 1. Causal alive counts: 2v2 before kill (t=2), 1v2 right after kill at t=6 (latestTickT=0), then 2v2 again after revive tick at t=10!
    const preKill = buildLiveStoryLine(
      round,
      round.ticks[0].players,
      2.0,
      'CloudNine',
      'Sentinels',
      'ALL'
    );
    expect(preKill.textEn).toContain('2v2');
    const postKillPreRevive = buildLiveStoryLine(
      round,
      round.ticks[0].players,
      6.0,
      'CloudNine',
      'Sentinels',
      'ALL'
    );
    expect(postKillPreRevive.textEn).toContain('1v2');
    const postRevive = buildLiveStoryLine(
      round,
      round.ticks[1].players,
      11.0,
      'CloudNine',
      'Sentinels',
      'ALL'
    );
    expect(postRevive.textEn).toContain('2v2');

    // Even when o1 has Operator, OP WATCH is blocked unless o1 is inspectable in Fog
    const revivedOp = buildLiveStoryLine(
      round,
      round.ticks[1].players,
      2.0,
      'CloudNine',
      'Sentinels',
      'C9',
      new Set(),
      new Set(),
      new Set(),
      new Set(['c1', 'c2']) // o1 NOT inspectable (e.g. recon only)
    );
    expect(revivedOp.badgeEn).not.toBe('OP WATCH');
    expect(revivedOp.textEn).not.toContain('OpHolder');

    // When o1 IS directly inspectable (LOS), OP WATCH appears with exact team name
    const inspectableOp = buildLiveStoryLine(
      round,
      round.ticks[1].players,
      2.0,
      'CloudNine',
      'Sentinels',
      'C9',
      new Set(),
      new Set(),
      new Set(),
      new Set(['c1', 'c2', 'o1'])
    );
    expect(inspectableOp.badgeEn).toBe('OP WATCH');
    expect(inspectableOp.textEn).toContain('OpHolder');
    expect(inspectableOp.textEn).toContain('2v2');

    // 2. Hidden enemy fake-defuse in Fog masks defuser name and falls back cleanly after 2.6s window
    const hiddenFake = buildLiveStoryLine(
      round,
      round.ticks[1].players.filter((pl: any) => pl.team === 'C9'),
      23.0,
      'CloudNine',
      'Sentinels',
      'C9',
      new Set(),
      new Set(),
      new Set(),
      new Set(['c1', 'c2'])
    );
    expect(hiddenFake.textEn).not.toContain('DefuserGuy');

    // Observable enemy orb honors exact 2.5s window + uses oppName (`Sentinels`) when no Spike is planted
    const orbRound = {
      ...round,
      spikeEvents: [],
      orbCaptures: [{ t: 26, team: 'OPP', playerName: 'DefuserGuy', x: 0.4, y: 0.5, zone: 'A-Main' }],
    };
    const inOrbWindow = buildLiveStoryLine(
      orbRound,
      round.ticks[1].players,
      28.5,
      'CloudNine',
      'Sentinels',
      'C9',
      new Set(),
      new Set(),
      new Set([0]),
      new Set(['c1', 'c2'])
    );
    expect(inOrbWindow.badgeEn).toBe('ULT ORB +1');
    expect(inOrbWindow.textEn).toContain('Sentinels');
    expect(inOrbWindow.textEn).not.toContain('DefuserGuy');

    const pastOrbWindow = buildLiveStoryLine(
      orbRound,
      round.ticks[1].players,
      28.6,
      'CloudNine',
      'Sentinels',
      'C9',
      new Set(),
      new Set(),
      new Set([0]),
      new Set(['c1', 'c2'])
    );
    expect(pastOrbWindow.badgeEn).not.toBe('ULT ORB +1');

    // Retroactive visibility of DefuserGuy at t=31 must NOT leak DEFUSED attribution when defusedActorObserved is false!
    const hiddenDefuseRound = {
      ...round,
      spikeEvents: [
        { type: 'planted', t: 15, site: 'A', x: 0.75, y: 0.25, playerName: 'OXY' },
        { type: 'defused', t: 30, site: 'A', x: 0.75, y: 0.25, playerName: 'DefuserGuy' },
      ],
    };
    const maskedDefuse = buildLiveStoryLine(
      hiddenDefuseRound,
      round.ticks[1].players, // DefuserGuy IS visible now, yet was unseen at defuse!
      31.0,
      'CloudNine',
      'Sentinels',
      'C9',
      new Set(),
      new Set(),
      new Set(),
      new Set(['c1', 'c2', 'o2']),
      false
    );
    expect(maskedDefuse.badgeEn).toBe('DEFUSED');
    expect(maskedDefuse.textEn).toContain('Sentinels Defender');
    expect(maskedDefuse.textEn).not.toContain('DefuserGuy');

    // At t=25 (3.0s elapsed > 2.6s fake-defuse window), ALL-mode enters post-plant with causal 2v2 alive count
    const postWindowAll = buildLiveStoryLine(
      round,
      round.ticks[1].players,
      25.0,
      'CloudNine',
      'Sentinels',
      'ALL'
    );
    expect(postWindowAll.mood).toBe('plant');
    expect(postWindowAll.textEn).toContain('A-Site');
    expect(postWindowAll.textEn).toContain('2v2');

    // 3. freshUtil uses passive observation phrasing when !onsetObserved vs active cast phrasing when onsetObserved=true
    const blindUtilRound = {
      ...round,
      kills: [],
      spikeEvents: [],
      defuseAttempts: [],
      orbCaptures: [],
      abilities: [
        {
          id: 'enemy-smk-1',
          t: 2.0,
          duration: 15,
          team: 'OPP',
          playerName: 'OpHolder',
          agent: 'Omen',
          abilityName: 'Dark Cover',
          type: 'smoke',
          category: 'smoke',
          x: 0.45,
          y: 0.5,
          radius: 0.055,
          zone: 'A-Main',
        },
      ],
    };
    const passiveLine = buildLiveStoryLine(
      blindUtilRound,
      round.ticks[1].players,
      8.5,
      'CloudNine',
      'Sentinels',
      'C9',
      new Set(['enemy-smk-1']),
      new Set(),
      new Set(),
      new Set(['c1', 'c2']),
      false,
      new Map([['enemy-smk-1', 8.0]]),
      new Set()
    );
    expect(passiveLine.badgeEn).toBe('UTILITY');
    expect(passiveLine.textEn).toContain('Observed Sentinels Dark Cover active in A-Main');
    expect(passiveLine.textEn).not.toContain('casts');

    const activeLine = buildLiveStoryLine(
      blindUtilRound,
      round.ticks[1].players,
      2.5,
      'CloudNine',
      'Sentinels',
      'C9',
      new Set(['enemy-smk-1']),
      new Set(['enemy-smk-1']),
      new Set(),
      new Set(['c1', 'c2', 'o1']),
      false,
      new Map([['enemy-smk-1', 2.0]]),
      new Set(['enemy-smk-1'])
    );
    expect(activeLine.badgeEn).toBe('UTILITY');
    expect(activeLine.textEn).toContain('OpHolder (Omen) casts Dark Cover');
  });
});
