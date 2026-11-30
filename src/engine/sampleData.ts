import type {
  AbilityEvent,
  AgentRole,
  EconomyType,
  KillEvent,
  MatchSeries,
  PlayerSample,
  RoundData,
  SpikeEvent,
  TeamId,
  TelemetryTick,
} from '../types/telemetry';

interface PlayerMeta {
  id: string;
  name: string;
  team: TeamId;
  agent: string;
  role: AgentRole;
}

interface Waypoint {
  t: number;
  x: number;
  y: number;
  aimRad?: number;
}

interface PlayerScript {
  meta: PlayerMeta;
  weapon: string;
  hasSpike?: boolean;
  waypoints: Waypoint[];
  deathTime?: number;
}

function sampleWaypoints(waypoints: Waypoint[], t: number): { x: number; y: number; aimRad: number } {
  if (waypoints.length === 0) return { x: 0.5, y: 0.5, aimRad: 0 };
  if (t <= waypoints[0].t) {
    const next = waypoints[1] ?? waypoints[0];
    const aim =
      waypoints[0].aimRad ?? Math.atan2(next.y - waypoints[0].y, next.x - waypoints[0].x);
    return { x: waypoints[0].x, y: waypoints[0].y, aimRad: aim };
  }
  const last = waypoints[waypoints.length - 1];
  if (t >= last.t) {
    const prev = waypoints[waypoints.length - 2] ?? last;
    const aim = last.aimRad ?? Math.atan2(last.y - prev.y, last.x - prev.x);
    return { x: last.x, y: last.y, aimRad: aim };
  }

  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    if (t >= a.t && t <= b.t) {
      const span = b.t - a.t;
      const alpha = span > 0 ? (t - a.t) / span : 0;
      const x = a.x + (b.x - a.x) * alpha;
      const y = a.y + (b.y - a.y) * alpha;
      const moveAim = Math.atan2(b.y - a.y, b.x - a.x);
      const aimRad = a.aimRad !== undefined && alpha < 0.25 ? a.aimRad : moveAim;
      return { x, y, aimRad };
    }
  }

  return { x: last.x, y: last.y, aimRad: last.aimRad ?? 0 };
}

function buildRound(params: {
  roundNumber: number;
  durationSec: number;
  c9Side: 'ATK' | 'DEF';
  winner: TeamId;
  winReason: RoundData['winReason'];
  c9ScoreAfter: number;
  oppScoreAfter: number;
  c9Economy: EconomyType;
  oppEconomy: EconomyType;
  c9LoadoutValue: number;
  oppLoadoutValue: number;
  targetSite: 'A' | 'B' | 'C';
  scripts: PlayerScript[];
  abilities: AbilityEvent[];
  kills: KillEvent[];
  spikeEvents: SpikeEvent[];
}): RoundData {
  const ticks: TelemetryTick[] = [];
  const step = 0.5;
  const plantTime = params.spikeEvents.find((s) => s.type === 'planted')?.t ?? Infinity;

  // Align v1.0 schematic coordinates (DEF=top, ATK=bottom, A=left, B/C=right)
  // to official Riot minimap orientation (DEF=left, ATK=right, A=top, B/C=bottom).
  const alignedScripts: PlayerScript[] = params.scripts.map((s) => ({
    ...s,
    waypoints: s.waypoints.map((w) => ({
      ...w,
      x: w.y,
      y: w.x,
      aimRad: w.aimRad !== undefined ? Math.PI / 2 - w.aimRad : undefined,
    })),
  }));

  const alignedAbilities: AbilityEvent[] = params.abilities.map((ab) => ({
    ...ab,
    x: ab.y,
    y: ab.x,
    endX: ab.endY,
    endY: ab.endX,
  }));

  const alignedKills: KillEvent[] = params.kills.map((k) => ({
    ...k,
    kx: k.ky,
    ky: k.kx,
    vx: k.vy,
    vy: k.vx,
  }));

  const alignedSpikeEvents: SpikeEvent[] = params.spikeEvents.map((sp) => ({
    ...sp,
    x: sp.y,
    y: sp.x,
  }));

  // Freeze final death positions for eliminated players
  const deathPos = new Map<string, { x: number; y: number; aimRad: number }>();
  for (const s of alignedScripts) {
    if (s.deathTime !== undefined) {
      deathPos.set(s.meta.name, sampleWaypoints(s.waypoints, s.deathTime));
    }
  }

  for (let t = 0; t <= params.durationSec; t = Math.round((t + step) * 100) / 100) {
    const players: PlayerSample[] = alignedScripts.map((s) => {
      const isDead = s.deathTime !== undefined && t >= s.deathTime;
      const pos = isDead
        ? deathPos.get(s.meta.name)!
        : sampleWaypoints(s.waypoints, t);

      // Simple realistic HP decay when near death
      let hp = 100;
      if (isDead) {
        hp = 0;
      } else if (s.deathTime !== undefined && s.deathTime - t < 2.5) {
        hp = 42;
      }

      return {
        id: s.meta.id,
        name: s.meta.name,
        team: s.meta.team,
        agent: s.meta.agent,
        role: s.meta.role,
        x: pos.x,
        y: pos.y,
        aimRad: pos.aimRad,
        hp,
        alive: !isDead,
        weapon: s.weapon,
        hasSpike: Boolean(s.hasSpike && !isDead && t < plantTime),
      };
    });

    ticks.push({ t, players });
  }

  return {
    roundNumber: params.roundNumber,
    durationSec: params.durationSec,
    c9Side: params.c9Side,
    winner: params.winner,
    winReason: params.winReason,
    c9ScoreAfter: params.c9ScoreAfter,
    oppScoreAfter: params.oppScoreAfter,
    c9Economy: params.c9Economy,
    oppEconomy: params.oppEconomy,
    c9LoadoutValue: params.c9LoadoutValue,
    oppLoadoutValue: params.oppLoadoutValue,
    targetSite: params.targetSite,
    ticks,
    abilities: [...alignedAbilities].sort((a, b) => a.t - b.t),
    kills: [...alignedKills].sort((a, b) => a.t - b.t),
    spikeEvents: [...alignedSpikeEvents].sort((a, b) => a.t - b.t),
  };
}

// ============================================================================
// ASCENT ROSTERS (Cloud9 DEF vs Vortex Esports ATK)
// ============================================================================
const C9_ASCENT: Record<string, PlayerMeta> = {
  OXY: { id: 'c9-oxy', name: 'OXY', team: 'C9', agent: 'Jett', role: 'Duelist' },
  Xeppaa: { id: 'c9-xeppaa', name: 'Xeppaa', team: 'C9', agent: 'Sova', role: 'Initiator' },
  moose: { id: 'c9-moose', name: 'moose', team: 'C9', agent: 'Killjoy', role: 'Sentinel' },
  v1c: { id: 'c9-v1c', name: 'v1c', team: 'C9', agent: 'Omen', role: 'Controller' },
  mitch: { id: 'c9-mitch', name: 'mitch', team: 'C9', agent: 'KAY/O', role: 'Initiator' },
};

const VORTEX_ASCENT: Record<string, PlayerMeta> = {
  Kairo: { id: 'opp-kairo', name: 'Kairo', team: 'OPP', agent: 'Jett', role: 'Duelist' },
  Nox: { id: 'opp-nox', name: 'Nox', team: 'OPP', agent: 'Sova', role: 'Initiator' },
  Vex: { id: 'opp-vex', name: 'Vex', team: 'OPP', agent: 'Omen', role: 'Controller' },
  Zed: { id: 'opp-zed', name: 'Zed', team: 'OPP', agent: 'Killjoy', role: 'Sentinel' },
  Lynx: { id: 'opp-lynx', name: 'Lynx', team: 'OPP', agent: 'KAY/O', role: 'Initiator' },
};

function makeAscentRound(cfg: {
  roundNumber: number;
  winner: TeamId;
  winReason: RoundData['winReason'];
  c9ScoreAfter: number;
  oppScoreAfter: number;
  c9Economy: EconomyType;
  oppEconomy: EconomyType;
  pattern: 'A_EXEC' | 'B_ECO_RUSH' | 'A_SPLIT_CAT' | 'B_MID_LATE';
}): RoundData {
  const isPistol = cfg.c9Economy === 'pistol';
  const c9Gun = isPistol ? 'Ghost' : cfg.c9Economy === 'eco' ? 'Classic' : 'Vandal';
  const oppGun = isPistol
    ? 'Ghost'
    : cfg.oppEconomy === 'eco'
      ? 'Sheriff'
      : cfg.oppEconomy === 'force'
        ? 'Spectre'
        : 'Vandal';

  const c9Loadout =
    cfg.c9Economy === 'pistol'
      ? 4200
      : cfg.c9Economy === 'eco'
        ? 5100
        : cfg.c9Economy === 'force'
          ? 12400
          : 21500;
  const oppLoadout =
    cfg.oppEconomy === 'pistol'
      ? 4100
      : cfg.oppEconomy === 'eco'
        ? 4800
        : cfg.oppEconomy === 'force'
          ? 11900
          : 20900;

  if (cfg.pattern === 'B_ECO_RUSH') {
    const scripts: PlayerScript[] = [
      {
        meta: C9_ASCENT.OXY,
        weapon: c9Gun,
        deathTime: 16.5,
        waypoints: [
          { t: 0, x: 0.25, y: 0.18, aimRad: 1.5 },
          { t: 5, x: 0.21, y: 0.31 },
          { t: 11, x: 0.48, y: 0.14 },
          { t: 16.5, x: 0.72, y: 0.26, aimRad: 1.1 },
        ],
      },
      {
        meta: C9_ASCENT.Xeppaa,
        weapon: c9Gun,
        waypoints: [
          { t: 0, x: 0.56, y: 0.14, aimRad: 1.6 },
          { t: 4, x: 0.65, y: 0.39 },
          { t: 12, x: 0.76, y: 0.34, aimRad: 1.5 },
          { t: 24, x: 0.80, y: 0.38 },
        ],
      },
      {
        meta: C9_ASCENT.moose,
        weapon: c9Gun,
        waypoints: [
          { t: 0, x: 0.75, y: 0.20, aimRad: 1.5 },
          { t: 4, x: 0.82, y: 0.31 },
          { t: 14, x: 0.79, y: 0.35, aimRad: 1.6 },
          { t: 26, x: 0.81, y: 0.42 },
        ],
      },
      {
        meta: C9_ASCENT.v1c,
        weapon: c9Gun,
        waypoints: [
          { t: 0, x: 0.52, y: 0.15, aimRad: 1.5 },
          { t: 6, x: 0.62, y: 0.38 },
          { t: 16, x: 0.73, y: 0.36, aimRad: 0.4 },
          { t: 26, x: 0.78, y: 0.44 },
        ],
      },
      {
        meta: C9_ASCENT.mitch,
        weapon: c9Gun,
        waypoints: [
          { t: 0, x: 0.38, y: 0.28, aimRad: 1.6 },
          { t: 7, x: 0.44, y: 0.42 },
          { t: 15, x: 0.64, y: 0.41 },
          { t: 25, x: 0.75, y: 0.32 },
        ],
      },
      // Vortex 5-man B-Main Eco Rush
      {
        meta: VORTEX_ASCENT.Kairo,
        weapon: oppGun,
        deathTime: 13.0,
        waypoints: [
          { t: 0, x: 0.62, y: 0.84, aimRad: -1.4 },
          { t: 4, x: 0.76, y: 0.68 },
          { t: 8, x: 0.81, y: 0.51 },
          { t: 13, x: 0.79, y: 0.39, aimRad: -1.5 },
        ],
      },
      {
        meta: VORTEX_ASCENT.Nox,
        weapon: oppGun,
        deathTime: 18.0,
        waypoints: [
          { t: 0, x: 0.59, y: 0.85, aimRad: -1.4 },
          { t: 5, x: 0.78, y: 0.66 },
          { t: 10, x: 0.82, y: 0.49 },
          { t: 18, x: 0.83, y: 0.38 },
        ],
      },
      {
        meta: VORTEX_ASCENT.Vex,
        weapon: oppGun,
        hasSpike: true,
        deathTime: 21.5,
        waypoints: [
          { t: 0, x: 0.55, y: 0.86, aimRad: -1.3 },
          { t: 6, x: 0.75, y: 0.66 },
          { t: 12, x: 0.80, y: 0.47 },
          { t: 21.5, x: 0.82, y: 0.41 },
        ],
      },
      {
        meta: VORTEX_ASCENT.Zed,
        weapon: oppGun,
        deathTime: 24.0,
        waypoints: [
          { t: 0, x: 0.64, y: 0.87, aimRad: -1.5 },
          { t: 7, x: 0.79, y: 0.67 },
          { t: 14, x: 0.81, y: 0.53 },
          { t: 24, x: 0.80, y: 0.47 },
        ],
      },
      {
        meta: VORTEX_ASCENT.Lynx,
        weapon: oppGun,
        deathTime: 26.5,
        waypoints: [
          { t: 0, x: 0.52, y: 0.85, aimRad: -1.2 },
          { t: 7, x: 0.73, y: 0.69 },
          { t: 15, x: 0.79, y: 0.54 },
          { t: 26.5, x: 0.78, y: 0.49 },
        ],
      },
    ];

    return buildRound({
      roundNumber: cfg.roundNumber,
      durationSec: 28,
      c9Side: 'DEF',
      winner: cfg.winner,
      winReason: cfg.winReason,
      c9ScoreAfter: cfg.c9ScoreAfter,
      oppScoreAfter: cfg.oppScoreAfter,
      c9Economy: cfg.c9Economy,
      oppEconomy: cfg.oppEconomy,
      c9LoadoutValue: c9Loadout,
      oppLoadoutValue: oppLoadout,
      targetSite: 'B',
      scripts,
      abilities: [
        {
          id: `r${cfg.roundNumber}-ab1`,
          t: 6.5,
          duration: 2.2,
          team: 'OPP',
          agent: 'KAY/O',
          playerName: 'Lynx',
          type: 'flash',
          x: 0.80,
          y: 0.45,
          radius: 0.045,
          zone: 'B-Main',
        },
        {
          id: `r${cfg.roundNumber}-ab2`,
          t: 8.5,
          duration: 14,
          team: 'C9',
          agent: 'Omen',
          playerName: 'v1c',
          type: 'smoke',
          x: 0.80,
          y: 0.47,
          radius: 0.055,
          zone: 'B-Main',
        },
        {
          id: `r${cfg.roundNumber}-ab3`,
          t: 11.0,
          duration: 5.0,
          team: 'C9',
          agent: 'Killjoy',
          playerName: 'moose',
          type: 'molly',
          x: 0.81,
          y: 0.43,
          radius: 0.045,
          zone: 'B-Main',
        },
      ],
      kills: [
        {
          t: 13.0,
          killer: 'moose',
          killerTeam: 'C9',
          victim: 'Kairo',
          victimTeam: 'OPP',
          weapon: c9Gun,
          kx: 0.79,
          ky: 0.35,
          vx: 0.79,
          vy: 0.39,
          headshot: true,
          firstBlood: true,
        },
        {
          t: 16.5,
          killer: 'Nox',
          killerTeam: 'OPP',
          victim: 'OXY',
          victimTeam: 'C9',
          weapon: oppGun,
          kx: 0.82,
          ky: 0.39,
          vx: 0.72,
          vy: 0.26,
          headshot: true,
          firstBlood: false,
        },
        {
          t: 18.0,
          killer: 'Xeppaa',
          killerTeam: 'C9',
          victim: 'Nox',
          victimTeam: 'OPP',
          weapon: c9Gun,
          kx: 0.76,
          ky: 0.34,
          vx: 0.83,
          vy: 0.38,
          headshot: false,
          firstBlood: false,
        },
        {
          t: 21.5,
          killer: 'v1c',
          killerTeam: 'C9',
          victim: 'Vex',
          victimTeam: 'OPP',
          weapon: c9Gun,
          kx: 0.73,
          ky: 0.36,
          vx: 0.82,
          vy: 0.41,
          headshot: true,
          firstBlood: false,
        },
        {
          t: 24.0,
          killer: 'moose',
          killerTeam: 'C9',
          victim: 'Zed',
          victimTeam: 'OPP',
          weapon: c9Gun,
          kx: 0.80,
          ky: 0.40,
          vx: 0.80,
          vy: 0.47,
          headshot: false,
          firstBlood: false,
        },
        {
          t: 26.5,
          killer: 'Xeppaa',
          killerTeam: 'C9',
          victim: 'Lynx',
          victimTeam: 'OPP',
          weapon: c9Gun,
          kx: 0.80,
          ky: 0.38,
          vx: 0.78,
          vy: 0.49,
          headshot: true,
          firstBlood: false,
        },
      ],
      spikeEvents: [],
    });
  }

  // Default A_EXEC / A_SPLIT_CAT / B_MID_LATE — all share the signature early A-Main Smoke + Recon tell!
  const isBHit = cfg.pattern === 'B_MID_LATE';
  const duration = isBHit ? 48 : 44;
  const c9Wins = cfg.winner === 'C9';

  const scripts: PlayerScript[] = [
    {
      meta: C9_ASCENT.OXY,
      weapon: c9Gun,
      deathTime: c9Wins ? undefined : 24.5,
      waypoints: [
        { t: 0, x: 0.24, y: 0.17, aimRad: 1.6 },
        { t: 5, x: 0.22, y: 0.29 },
        { t: 14, x: 0.17, y: 0.34, aimRad: 1.5 },
        { t: 24, x: isBHit ? 0.45 : 0.20, y: isBHit ? 0.15 : 0.31 },
        { t: 38, x: isBHit ? 0.75 : 0.23, y: isBHit ? 0.28 : 0.34 },
      ],
    },
    {
      meta: C9_ASCENT.Xeppaa,
      weapon: c9Gun,
      deathTime: c9Wins ? 32.0 : 21.0,
      waypoints: [
        { t: 0, x: 0.38, y: 0.14, aimRad: 1.6 },
        { t: 6, x: 0.36, y: 0.30 },
        { t: 15, x: 0.37, y: 0.35, aimRad: 2.4 },
        { t: 26, x: isBHit ? 0.58 : 0.28, y: isBHit ? 0.32 : 0.29 },
        { t: 38, x: isBHit ? 0.71 : 0.22, y: isBHit ? 0.36 : 0.31 },
      ],
    },
    {
      meta: C9_ASCENT.moose,
      weapon: c9Gun,
      deathTime: c9Wins ? undefined : 34.0,
      waypoints: [
        { t: 0, x: 0.72, y: 0.18, aimRad: 1.5 },
        { t: 6, x: 0.78, y: 0.31 },
        { t: 18, x: isBHit ? 0.80 : 0.62, y: isBHit ? 0.35 : 0.22 },
        { t: 34, x: isBHit ? 0.79 : 0.26, y: isBHit ? 0.34 : 0.20 },
      ],
    },
    {
      meta: C9_ASCENT.v1c,
      weapon: c9Gun,
      deathTime: c9Wins ? 27.0 : 29.0,
      waypoints: [
        { t: 0, x: 0.50, y: 0.14, aimRad: 1.6 },
        { t: 6, x: 0.58, y: 0.36 },
        { t: 16, x: 0.45, y: 0.40, aimRad: 2.0 },
        { t: 28, x: isBHit ? 0.66 : 0.33, y: isBHit ? 0.41 : 0.28 },
      ],
    },
    {
      meta: C9_ASCENT.mitch,
      weapon: c9Gun,
      deathTime: 19.5,
      waypoints: [
        { t: 0, x: 0.42, y: 0.20, aimRad: 1.6 },
        { t: 5, x: 0.46, y: 0.42 },
        { t: 12, x: 0.39, y: 0.37, aimRad: 1.5 },
        { t: 19.5, x: 0.34, y: 0.33 },
      ],
    },
    // Vortex Esports ATK
    {
      meta: VORTEX_ASCENT.Kairo,
      weapon: oppGun,
      deathTime: c9Wins ? 23.0 : undefined,
      waypoints: [
        { t: 0, x: 0.34, y: 0.84, aimRad: -1.6 },
        { t: 5, x: 0.23, y: 0.68 },
        { t: 11, x: 0.19, y: 0.49 },
        { t: 20, x: isBHit ? 0.48 : 0.21, y: isBHit ? 0.54 : 0.36 },
        { t: 34, x: isBHit ? 0.78 : 0.22, y: isBHit ? 0.36 : 0.31 },
      ],
    },
    {
      meta: VORTEX_ASCENT.Nox,
      weapon: oppGun,
      deathTime: c9Wins ? 29.5 : 36.0,
      waypoints: [
        { t: 0, x: 0.39, y: 0.85, aimRad: -1.6 },
        { t: 6, x: 0.25, y: 0.67 },
        { t: 12, x: 0.21, y: 0.53 },
        { t: 24, x: isBHit ? 0.52 : 0.20, y: isBHit ? 0.52 : 0.40 },
        { t: 36, x: isBHit ? 0.76 : 0.20, y: isBHit ? 0.40 : 0.34 },
      ],
    },
    {
      meta: VORTEX_ASCENT.Vex,
      weapon: oppGun,
      hasSpike: true,
      deathTime: c9Wins ? 35.0 : undefined,
      waypoints: [
        { t: 0, x: 0.43, y: 0.86, aimRad: -1.6 },
        { t: 6, x: 0.28, y: 0.69 },
        { t: 13, x: 0.22, y: 0.56 },
        { t: 25, x: isBHit ? 0.65 : 0.21, y: isBHit ? 0.58 : 0.34 },
        { t: 34, x: isBHit ? 0.80 : 0.22, y: isBHit ? 0.35 : 0.33 },
      ],
    },
    {
      meta: VORTEX_ASCENT.Zed,
      weapon: oppGun,
      deathTime: c9Wins ? 39.0 : 31.0,
      waypoints: [
        { t: 0, x: 0.56, y: 0.84, aimRad: -1.6 },
        { t: 6, x: 0.50, y: 0.64 },
        { t: 14, x: 0.47, y: 0.46 },
        { t: 24, x: isBHit ? 0.64 : 0.37, y: isBHit ? 0.42 : 0.34 },
        { t: 36, x: isBHit ? 0.77 : 0.29, y: isBHit ? 0.37 : 0.30 },
      ],
    },
    {
      meta: VORTEX_ASCENT.Lynx,
      weapon: oppGun,
      deathTime: c9Wins ? 41.0 : undefined,
      waypoints: [
        { t: 0, x: 0.48, y: 0.85, aimRad: -1.6 },
        { t: 6, x: 0.45, y: 0.66 },
        { t: 14, x: 0.42, y: 0.44 },
        { t: 25, x: isBHit ? 0.62 : 0.35, y: isBHit ? 0.44 : 0.33 },
        { t: 36, x: isBHit ? 0.74 : 0.26, y: isBHit ? 0.39 : 0.32 },
      ],
    },
  ];

  const abilities: AbilityEvent[] = [
    // Signature OPP tell: Omen Smoke + Sova Recon at A-Main in 0:08–0:12
    {
      id: `r${cfg.roundNumber}-ab-omen`,
      t: 8.5 + (cfg.roundNumber % 2) * 0.8,
      duration: 15,
      team: 'OPP',
      agent: 'Omen',
      playerName: 'Vex',
      type: 'smoke',
      x: 0.19,
      y: 0.43,
      radius: 0.055,
      zone: 'A-Main',
    },
    {
      id: `r${cfg.roundNumber}-ab-sova`,
      t: 10.2 + (cfg.roundNumber % 2) * 0.6,
      duration: 4.5,
      team: 'OPP',
      agent: 'Sova',
      playerName: 'Nox',
      type: 'recon',
      x: 0.21,
      y: 0.35,
      radius: 0.085,
      zone: 'A-Main',
    },
    {
      id: `r${cfg.roundNumber}-ab-c9smoke`,
      t: 13.0,
      duration: 15,
      team: 'C9',
      agent: 'Omen',
      playerName: 'v1c',
      type: 'smoke',
      x: isBHit ? 0.65 : 0.19,
      y: isBHit ? 0.44 : 0.40,
      radius: 0.055,
      zone: isBHit ? 'Market' : 'A-Main',
    },
    {
      id: `r${cfg.roundNumber}-ab-flash`,
      t: 17.5,
      duration: 2.0,
      team: 'OPP',
      agent: 'KAY/O',
      playerName: 'Lynx',
      type: 'flash',
      x: isBHit ? 0.64 : 0.24,
      y: isBHit ? 0.40 : 0.34,
      radius: 0.045,
      zone: isBHit ? 'Market' : 'A-Site',
    },
    {
      id: `r${cfg.roundNumber}-ab-molly`,
      t: 22.0,
      duration: 5.5,
      team: 'C9',
      agent: 'Killjoy',
      playerName: 'moose',
      type: 'molly',
      x: isBHit ? 0.79 : 0.21,
      y: isBHit ? 0.35 : 0.33,
      radius: 0.045,
      zone: isBHit ? 'B-Site' : 'A-Site',
    },
  ];

  const kills: KillEvent[] = [
    {
      t: 19.5,
      killer: 'Zed',
      killerTeam: 'OPP',
      victim: 'mitch',
      victimTeam: 'C9',
      weapon: oppGun,
      kx: 0.42,
      ky: 0.39,
      vx: 0.34,
      vy: 0.33,
      headshot: true,
      firstBlood: true,
    },
    {
      t: 23.0,
      killer: 'OXY',
      killerTeam: 'C9',
      victim: 'Kairo',
      victimTeam: 'OPP',
      weapon: c9Gun,
      kx: 0.20,
      ky: 0.31,
      vx: 0.21,
      vy: 0.36,
      headshot: true,
      firstBlood: false,
    },
    {
      t: 27.0,
      killer: 'Lynx',
      killerTeam: 'OPP',
      victim: 'v1c',
      victimTeam: 'C9',
      weapon: oppGun,
      kx: 0.35,
      ky: 0.33,
      vx: 0.33,
      vy: 0.28,
      headshot: false,
      firstBlood: false,
    },
    {
      t: 32.0,
      killer: 'Vex',
      killerTeam: 'OPP',
      victim: 'Xeppaa',
      victimTeam: 'C9',
      weapon: oppGun,
      kx: 0.22,
      ky: 0.33,
      vx: 0.26,
      vy: 0.30,
      headshot: true,
      firstBlood: false,
    },
  ];

  if (c9Wins) {
    kills.push(
      {
        t: 35.0,
        killer: 'OXY',
        killerTeam: 'C9',
        victim: 'Vex',
        victimTeam: 'OPP',
        weapon: c9Gun,
        kx: 0.23,
        ky: 0.34,
        vx: 0.22,
        vy: 0.33,
        headshot: true,
        firstBlood: false,
      },
      {
        t: 39.0,
        killer: 'moose',
        killerTeam: 'C9',
        victim: 'Zed',
        victimTeam: 'OPP',
        weapon: c9Gun,
        kx: 0.26,
        ky: 0.22,
        vx: 0.29,
        vy: 0.30,
        headshot: false,
        firstBlood: false,
      },
      {
        t: 41.0,
        killer: 'OXY',
        killerTeam: 'C9',
        victim: 'Lynx',
        victimTeam: 'OPP',
        weapon: c9Gun,
        kx: 0.23,
        ky: 0.34,
        vx: 0.26,
        vy: 0.32,
        headshot: true,
        firstBlood: false,
      }
    );
  } else {
    kills.push({
      t: 34.0,
      killer: 'Lynx',
      killerTeam: 'OPP',
      victim: 'moose',
      victimTeam: 'C9',
      weapon: oppGun,
      kx: 0.26,
      ky: 0.32,
      vx: 0.26,
      vy: 0.20,
      headshot: true,
      firstBlood: false,
    });
  }

  const spikeEvents: SpikeEvent[] = [
    {
      type: 'planted',
      t: 30.5,
      site: isBHit ? 'B' : 'A',
      x: isBHit ? 0.80 : 0.22,
      y: isBHit ? 0.35 : 0.33,
      playerName: 'Vex',
    },
  ];

  if (cfg.winReason === 'spike-defused') {
    spikeEvents.push({
      type: 'defused',
      t: 43.0,
      site: isBHit ? 'B' : 'A',
      x: isBHit ? 0.80 : 0.22,
      y: isBHit ? 0.35 : 0.33,
      playerName: 'OXY',
    });
  } else if (cfg.winReason === 'spike-detonated') {
    spikeEvents.push({
      type: 'detonated',
      t: duration - 1,
      site: isBHit ? 'B' : 'A',
      x: isBHit ? 0.80 : 0.22,
      y: isBHit ? 0.35 : 0.33,
      playerName: 'Vex',
    });
  }

  return buildRound({
    roundNumber: cfg.roundNumber,
    durationSec: duration,
    c9Side: 'DEF',
    winner: cfg.winner,
    winReason: cfg.winReason,
    c9ScoreAfter: cfg.c9ScoreAfter,
    oppScoreAfter: cfg.oppScoreAfter,
    c9Economy: cfg.c9Economy,
    oppEconomy: cfg.oppEconomy,
    c9LoadoutValue: c9Loadout,
    oppLoadoutValue: oppLoadout,
    targetSite: isBHit ? 'B' : 'A',
    scripts,
    abilities,
    kills,
    spikeEvents,
  });
}

export const ASCENT_SERIES: MatchSeries = {
  id: 'c9-vortex-ascent-2026',
  title: 'Cloud9 vs Vortex Esports',
  map: 'ascent',
  c9TeamName: 'Cloud9',
  oppTeamName: 'Vortex Esports',
  tournament: 'VCT Americas — Week 3',
  date: '2026-03-14',
  rounds: [
    makeAscentRound({
      roundNumber: 1,
      winner: 'C9',
      winReason: 'spike-defused',
      c9ScoreAfter: 1,
      oppScoreAfter: 0,
      c9Economy: 'pistol',
      oppEconomy: 'pistol',
      pattern: 'A_EXEC',
    }),
    makeAscentRound({
      roundNumber: 2,
      winner: 'C9',
      winReason: 'elimination',
      c9ScoreAfter: 2,
      oppScoreAfter: 0,
      c9Economy: 'full',
      oppEconomy: 'eco',
      pattern: 'B_ECO_RUSH',
    }),
    makeAscentRound({
      roundNumber: 3,
      winner: 'OPP',
      winReason: 'spike-detonated',
      c9ScoreAfter: 2,
      oppScoreAfter: 1,
      c9Economy: 'full',
      oppEconomy: 'full',
      pattern: 'A_SPLIT_CAT',
    }),
    makeAscentRound({
      roundNumber: 4,
      winner: 'C9',
      winReason: 'elimination',
      c9ScoreAfter: 3,
      oppScoreAfter: 1,
      c9Economy: 'force',
      oppEconomy: 'full',
      pattern: 'A_EXEC',
    }),
    makeAscentRound({
      roundNumber: 5,
      winner: 'OPP',
      winReason: 'elimination',
      c9ScoreAfter: 3,
      oppScoreAfter: 2,
      c9Economy: 'full',
      oppEconomy: 'full',
      pattern: 'B_MID_LATE',
    }),
    makeAscentRound({
      roundNumber: 6,
      winner: 'C9',
      winReason: 'elimination',
      c9ScoreAfter: 4,
      oppScoreAfter: 2,
      c9Economy: 'full',
      oppEconomy: 'eco',
      pattern: 'B_ECO_RUSH',
    }),
    makeAscentRound({
      roundNumber: 7,
      winner: 'C9',
      winReason: 'spike-defused',
      c9ScoreAfter: 5,
      oppScoreAfter: 2,
      c9Economy: 'full',
      oppEconomy: 'full',
      pattern: 'A_SPLIT_CAT',
    }),
    makeAscentRound({
      roundNumber: 8,
      winner: 'OPP',
      winReason: 'spike-detonated',
      c9ScoreAfter: 5,
      oppScoreAfter: 3,
      c9Economy: 'full',
      oppEconomy: 'full',
      pattern: 'A_EXEC',
    }),
  ],
};

// ============================================================================
// HAVEN ROSTERS (Cloud9 ATK vs Sentinel Protocol DEF)
// ============================================================================
const C9_HAVEN: Record<string, PlayerMeta> = {
  OXY: { id: 'c9-oxy', name: 'OXY', team: 'C9', agent: 'Neon', role: 'Duelist' },
  Xeppaa: { id: 'c9-xeppaa', name: 'Xeppaa', team: 'C9', agent: 'Breach', role: 'Initiator' },
  moose: { id: 'c9-moose', name: 'moose', team: 'C9', agent: 'Cypher', role: 'Sentinel' },
  v1c: { id: 'c9-v1c', name: 'v1c', team: 'C9', agent: 'Omen', role: 'Controller' },
  mitch: { id: 'c9-mitch', name: 'mitch', team: 'C9', agent: 'Sova', role: 'Initiator' },
};

const SENTINEL_HAVEN: Record<string, PlayerMeta> = {
  Vexel: { id: 'opp-vexel', name: 'Vexel', team: 'OPP', agent: 'Jett', role: 'Duelist' },
  Razeen: { id: 'opp-razeen', name: 'Razeen', team: 'OPP', agent: 'Sova', role: 'Initiator' },
  Kova: { id: 'opp-kova', name: 'Kova', team: 'OPP', agent: 'Omen', role: 'Controller' },
  Bram: { id: 'opp-bram', name: 'Bram', team: 'OPP', agent: 'Killjoy', role: 'Sentinel' },
  Tali: { id: 'opp-tali', name: 'Tali', team: 'OPP', agent: 'Breach', role: 'Initiator' },
};

function makeHavenRound(cfg: {
  roundNumber: number;
  winner: TeamId;
  winReason: RoundData['winReason'];
  c9ScoreAfter: number;
  oppScoreAfter: number;
  c9Economy: EconomyType;
  oppEconomy: EconomyType;
  targetSite: 'A' | 'B' | 'C';
}): RoundData {
  const c9Gun = cfg.c9Economy === 'pistol' ? 'Ghost' : cfg.c9Economy === 'eco' ? 'Classic' : 'Vandal';
  const oppGun = cfg.oppEconomy === 'pistol' ? 'Ghost' : cfg.oppEconomy === 'eco' ? 'Sheriff' : 'Vandal';
  const c9Wins = cfg.winner === 'C9';
  const isA = cfg.targetSite === 'A';
  const isC = cfg.targetSite === 'C';

  const siteX = isA ? 0.18 : isC ? 0.81 : 0.50;
  const siteY = isA ? 0.29 : isC ? 0.33 : 0.32;

  const scripts: PlayerScript[] = [
    {
      meta: C9_HAVEN.OXY,
      weapon: c9Gun,
      deathTime: c9Wins ? undefined : 22.0,
      waypoints: [
        { t: 0, x: 0.45, y: 0.85, aimRad: -1.6 },
        { t: 6, x: isA ? 0.13 : isC ? 0.85 : 0.46, y: isA ? 0.60 : isC ? 0.62 : 0.62 },
        { t: 16, x: isA ? 0.13 : isC ? 0.84 : 0.49, y: isA ? 0.42 : isC ? 0.45 : 0.46 },
        { t: 28, x: siteX, y: siteY },
      ],
    },
    {
      meta: C9_HAVEN.Xeppaa,
      weapon: c9Gun,
      hasSpike: true,
      deathTime: c9Wins ? 34.0 : 30.0,
      waypoints: [
        { t: 0, x: 0.48, y: 0.86, aimRad: -1.6 },
        { t: 7, x: isA ? 0.27 : isC ? 0.66 : 0.50, y: isA ? 0.56 : isC ? 0.56 : 0.60 },
        { t: 18, x: isA ? 0.25 : isC ? 0.68 : 0.50, y: isA ? 0.40 : isC ? 0.38 : 0.42 },
        { t: 30, x: siteX, y: siteY + 0.02 },
      ],
    },
    {
      meta: C9_HAVEN.v1c,
      weapon: c9Gun,
      deathTime: c9Wins ? undefined : 33.0,
      waypoints: [
        { t: 0, x: 0.52, y: 0.85, aimRad: -1.6 },
        { t: 8, x: isA ? 0.28 : isC ? 0.82 : 0.47, y: isA ? 0.54 : isC ? 0.58 : 0.58 },
        { t: 20, x: siteX - 0.02, y: siteY + 0.05 },
      ],
    },
    {
      meta: C9_HAVEN.mitch,
      weapon: c9Gun,
      deathTime: 25.0,
      waypoints: [
        { t: 0, x: 0.40, y: 0.84, aimRad: -1.6 },
        { t: 7, x: 0.44, y: 0.62 },
        { t: 18, x: isC ? 0.66 : 0.48, y: isC ? 0.44 : 0.46 },
      ],
    },
    {
      meta: C9_HAVEN.moose,
      weapon: c9Gun,
      waypoints: [
        { t: 0, x: 0.60, y: 0.85, aimRad: -1.6 },
        { t: 8, x: 0.66, y: 0.66 },
        { t: 22, x: 0.52, y: 0.52 },
        { t: 36, x: siteX + 0.02, y: siteY + 0.03 },
      ],
    },
    // Sentinel Protocol DEF
    {
      meta: SENTINEL_HAVEN.Vexel,
      weapon: oppGun,
      deathTime: c9Wins ? 19.0 : undefined,
      waypoints: [
        { t: 0, x: 0.38, y: 0.12, aimRad: 1.5 },
        { t: 6, x: 0.19, y: 0.27 },
        { t: 16, x: isA ? 0.16 : 0.45, y: isA ? 0.33 : 0.28 },
        { t: 30, x: siteX, y: siteY - 0.03 },
      ],
    },
    {
      meta: SENTINEL_HAVEN.Razeen,
      weapon: oppGun,
      deathTime: c9Wins ? 27.0 : 31.0,
      waypoints: [
        { t: 0, x: 0.50, y: 0.13, aimRad: 1.5 },
        { t: 6, x: 0.50, y: 0.30 },
        { t: 18, x: isC ? 0.72 : 0.48, y: isC ? 0.32 : 0.33 },
      ],
    },
    {
      meta: SENTINEL_HAVEN.Kova,
      weapon: oppGun,
      deathTime: c9Wins ? 32.0 : undefined,
      waypoints: [
        { t: 0, x: 0.62, y: 0.12, aimRad: 1.5 },
        { t: 7, x: 0.66, y: 0.42 },
        { t: 22, x: siteX - 0.03, y: siteY - 0.04 },
      ],
    },
    {
      meta: SENTINEL_HAVEN.Bram,
      weapon: oppGun,
      deathTime: c9Wins ? 36.0 : 24.0,
      waypoints: [
        { t: 0, x: 0.66, y: 0.15, aimRad: 1.5 },
        { t: 6, x: 0.81, y: 0.31 },
        { t: 20, x: isC ? 0.82 : 0.58, y: isC ? 0.33 : 0.20 },
      ],
    },
    {
      meta: SENTINEL_HAVEN.Tali,
      weapon: oppGun,
      deathTime: c9Wins ? 38.0 : undefined,
      waypoints: [
        { t: 0, x: 0.44, y: 0.13, aimRad: 1.5 },
        { t: 6, x: 0.29, y: 0.20 },
        { t: 22, x: siteX + 0.04, y: siteY - 0.02 },
      ],
    },
  ];

  const abilities: AbilityEvent[] = [
    {
      id: `h-r${cfg.roundNumber}-ab1`,
      t: 7.5,
      duration: 4.5,
      team: 'OPP',
      agent: 'Sova',
      playerName: 'Razeen',
      type: 'recon',
      x: 0.66,
      y: 0.45,
      radius: 0.08,
      zone: 'Garage',
    },
    {
      id: `h-r${cfg.roundNumber}-ab2`,
      t: 11.0,
      duration: 15,
      team: 'C9',
      agent: 'Omen',
      playerName: 'v1c',
      type: 'smoke',
      x: isA ? 0.27 : isC ? 0.72 : 0.48,
      y: isA ? 0.21 : isC ? 0.24 : 0.24,
      radius: 0.055,
      zone: isA ? 'A-Heaven' : isC ? 'C-Spawn' : 'B-Back',
    },
    {
      id: `h-r${cfg.roundNumber}-ab3`,
      t: 15.0,
      duration: 2.2,
      team: 'C9',
      agent: 'Breach',
      playerName: 'Xeppaa',
      type: 'flash',
      x: siteX,
      y: siteY,
      radius: 0.045,
      zone: `${cfg.targetSite}-Site`,
    },
  ];

  const kills: KillEvent[] = [
    {
      t: 19.0,
      killer: 'OXY',
      killerTeam: 'C9',
      victim: 'Vexel',
      victimTeam: 'OPP',
      weapon: c9Gun,
      kx: siteX,
      ky: siteY + 0.05,
      vx: siteX,
      vy: siteY - 0.03,
      headshot: true,
      firstBlood: true,
    },
    {
      t: 25.0,
      killer: 'Kova',
      killerTeam: 'OPP',
      victim: 'mitch',
      victimTeam: 'C9',
      weapon: oppGun,
      kx: 0.66,
      ky: 0.42,
      vx: 0.48,
      vy: 0.46,
      headshot: false,
      firstBlood: false,
    },
  ];

  const spikeEvents: SpikeEvent[] = [
    {
      type: 'planted',
      t: 27.5,
      site: cfg.targetSite,
      x: siteX,
      y: siteY,
      playerName: 'Xeppaa',
    },
  ];

  return buildRound({
    roundNumber: cfg.roundNumber,
    durationSec: 40,
    c9Side: 'ATK',
    winner: cfg.winner,
    winReason: cfg.winReason,
    c9ScoreAfter: cfg.c9ScoreAfter,
    oppScoreAfter: cfg.oppScoreAfter,
    c9Economy: cfg.c9Economy,
    oppEconomy: cfg.oppEconomy,
    c9LoadoutValue: cfg.c9Economy === 'pistol' ? 4200 : 21200,
    oppLoadoutValue: cfg.oppEconomy === 'pistol' ? 4100 : 20400,
    targetSite: cfg.targetSite,
    scripts,
    abilities,
    kills,
    spikeEvents,
  });
}

export const HAVEN_SERIES: MatchSeries = {
  id: 'c9-sentinel-haven-2026',
  title: 'Cloud9 vs Sentinel Protocol',
  map: 'haven',
  c9TeamName: 'Cloud9',
  oppTeamName: 'Sentinel Protocol',
  tournament: 'VCT Americas — Upper Semis',
  date: '2026-03-18',
  rounds: [
    makeHavenRound({
      roundNumber: 1,
      winner: 'C9',
      winReason: 'spike-detonated',
      c9ScoreAfter: 1,
      oppScoreAfter: 0,
      c9Economy: 'pistol',
      oppEconomy: 'pistol',
      targetSite: 'A',
    }),
    makeHavenRound({
      roundNumber: 2,
      winner: 'C9',
      winReason: 'elimination',
      c9ScoreAfter: 2,
      oppScoreAfter: 0,
      c9Economy: 'full',
      oppEconomy: 'eco',
      targetSite: 'C',
    }),
    makeHavenRound({
      roundNumber: 3,
      winner: 'OPP',
      winReason: 'elimination',
      c9ScoreAfter: 2,
      oppScoreAfter: 1,
      c9Economy: 'full',
      oppEconomy: 'full',
      targetSite: 'B',
    }),
    makeHavenRound({
      roundNumber: 4,
      winner: 'C9',
      winReason: 'spike-detonated',
      c9ScoreAfter: 3,
      oppScoreAfter: 1,
      c9Economy: 'full',
      oppEconomy: 'force',
      targetSite: 'C',
    }),
    makeHavenRound({
      roundNumber: 5,
      winner: 'OPP',
      winReason: 'spike-defused',
      c9ScoreAfter: 3,
      oppScoreAfter: 2,
      c9Economy: 'full',
      oppEconomy: 'full',
      targetSite: 'A',
    }),
    makeHavenRound({
      roundNumber: 6,
      winner: 'C9',
      winReason: 'elimination',
      c9ScoreAfter: 4,
      oppScoreAfter: 2,
      c9Economy: 'full',
      oppEconomy: 'eco',
      targetSite: 'C',
    }),
  ],
};

export const BUILTIN_SERIES = {
  ascent: ASCENT_SERIES,
  haven: HAVEN_SERIES,
};
