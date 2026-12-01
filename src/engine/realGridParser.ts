import { decompress } from 'fzstd';
import {
  nearestCallout,
  nearestSite,
  normalizeMapId,
  worldDistanceMeters,
  worldToMinimap,
  worldViewToMinimapAngle,
} from '../maps/mapGeometry';
import type {
  AbilityCategory,
  AbilityEvent,
  AbilityType,
  AgentRole,
  DamageEvent,
  DefuseAttemptEvent,
  EconomyType,
  KillEvent,
  MapId,
  MatchSeries,
  OrbCaptureEvent,
  PlayerSample,
  RoundData,
  SpikeEvent,
  StaminaMode,
  SupplementQuality,
  TacticalPhase,
  TeamId,
  TelemetryTick,
} from '../types/telemetry';

export interface ParseRealGridOptions {
  /** 1-based game number within the series (defaults to 1) */
  gameNumber?: number;
  /** Optional raw .jsonl.zst or .jsonl text for val-ability-supplements/{seriesId} */
  supplementInput?: Uint8Array | string | null;
  /** Optional override for tournament / stage / date / patch metadata */
  tournament?: string;
  stage?: string;
  date?: string;
  patch?: string;
  /** Team substring to bind as 'C9' focus team (defaults to 'cloud9') */
  focusTeamQuery?: string;
}

interface SupplementFrame {
  offset_ms: number;
  position?: { x: number; y: number; z?: number };
  view?: { x: number; y: number; z?: number };
  velocity?: { x: number; y: number; z?: number };
}

interface SupplementRecord {
  series_id: string;
  game_id: string;
  grid_event_id: string | null;
  in_grid: boolean;
  occurred_at: string;
  player_id: string;
  ability: string | null;
  slot?: 'ABILITY_1' | 'ABILITY_2' | 'GRENADE' | 'ULTIMATE';
  charges_consumed?: number;
  frame_before?: SupplementFrame | null;
  frame_after?: SupplementFrame | null;
  interpolated?: {
    weight?: number | null;
    position?: { x: number; y: number; z?: number };
    view?: { x: number; y: number; z?: number };
    velocity?: { x: number; y: number; z?: number };
  } | null;
  quality?: SupplementQuality;
}

const AGENT_ROLE_MAP: Record<string, AgentRole> = {
  jett: 'Duelist',
  raze: 'Duelist',
  reyna: 'Duelist',
  phoenix: 'Duelist',
  yoru: 'Duelist',
  neon: 'Duelist',
  iso: 'Duelist',
  waylay: 'Duelist',
  sova: 'Initiator',
  breach: 'Initiator',
  skye: 'Initiator',
  kayo: 'Initiator',
  'kay/o': 'Initiator',
  fade: 'Initiator',
  gekko: 'Initiator',
  tejo: 'Initiator',
  omen: 'Controller',
  brimstone: 'Controller',
  viper: 'Controller',
  astra: 'Controller',
  harbor: 'Controller',
  clove: 'Controller',
  killjoy: 'Sentinel',
  cypher: 'Sentinel',
  sage: 'Sentinel',
  chamber: 'Sentinel',
  deadlock: 'Sentinel',
  vyse: 'Sentinel',
};

const WEAPON_PRIORITY: Record<string, number> = {
  operator: 100,
  odin: 95,
  vandal: 90,
  phantom: 90,
  outlaw: 82,
  guardian: 78,
  bulldog: 74,
  ares: 70,
  judge: 68,
  marshal: 65,
  spectre: 60,
  bucky: 55,
  stinger: 50,
  sheriff: 42,
  ghost: 32,
  frenzy: 28,
  shorty: 22,
  classic: 15,
  'golden-gun': 85,
  'headhunter': 48,
  'tour-de-force': 100,
  'blade-storm': 88,
};

function isZstd(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x28 &&
    bytes[1] === 0xb5 &&
    bytes[2] === 0x2f &&
    bytes[3] === 0xfd
  );
}

export function decodeFeedText(input: Uint8Array | string): string {
  if (typeof input === 'string') return input;
  const raw = isZstd(input) ? decompress(input) : input;
  return new TextDecoder('utf-8').decode(raw);
}

function titleCase(str: string): string {
  if (!str) return 'Unknown';
  const low = str.toLowerCase();
  if (low === 'kayo' || low === 'kay/o') return 'KAY/O';
  return str
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function getAgentRole(agentRaw: string): AgentRole {
  const key = (agentRaw ?? '').toLowerCase().replace(/[^a-z/]/g, '');
  return AGENT_ROLE_MAP[key] ?? 'Initiator';
}

interface AbilityMeta {
  type: AbilityType;
  category: AbilityCategory;
  duration: number;
  radius: number;
  /** Nominal forward throw/placement projection in meters when using supplement view vector */
  projMeters: number;
}

const PLACEABLE_IDS = new Set([
  'shear',
  'arc-rose',
  'razorvine',
  'trapwire',
  'spycam',
  'alarmbot',
  'turret',
  'nanoswarm',
  'lockdown',
  'barrier-mesh',
  'sonic-sensor',
  'trademark',
  'rendezvous',
  'barrier-orb',
  'cyber-cage',
  'poison-cloud',
]);

const RECON_IDS = new Set([
  'recon-bolt',
  'owl-drone',
  'zero/point',
  'zero-point',
  'haunt',
  'prowler',
  'trailblazer',
  'stealth-drone',
  'seekers',
  'dizzy',
  'wingman',
  'neural-theft',
]);

const SMOKE_IDS = new Set([
  'dark-cover',
  'sky-smoke',
  'cloudburst',
  'toxic-screen',
  'vipers-pit',
  'nebula',
  'high-tide',
  'cove',
  'cascade',
  'ruse',
  'fast-lane',
  'blaze',
  'meddle',
]);

const FLASH_IDS = new Set([
  'paranoia',
  'flash/drive',
  'flash-drive',
  'blindside',
  'guiding-light',
  'curveball',
  'leer',
  'arc-rose',
  'dizzy',
]);

const STALL_IDS = new Set([
  'guided-salvo',
  'frag/ment',
  'frag-ment',
  'shock-bolt',
  'snake-bite',
  'paint-shells',
  'incendiary',
  'hot-hands',
  'slow-orb',
  'mosh-pit',
  'gravnet',
  'seize',
  'aftershock',
  'fault-line',
  'special-delivery',
  'razorvine',
  'nanoswarm',
  'orbital-strike',
  'armageddon',
  'hunters-fury',
  'showstopper',
  'nightfall',
  'rolling-thunder',
]);

const WALL_IDS = new Set(['shear', 'barrier-mesh', 'barrier-orb', 'toxic-screen', 'high-tide', 'blaze', 'fast-lane']);

const MOVEMENT_IDS = new Set([
  'tailwind',
  'updraft',
  'shrouded-step',
  'gatecrash',
  'fakeout',
  'blast-pack',
  'high-gear',
  'dismiss',
  'devour',
  'pick-me-up',
  'contingency',
  'double-tap',
  'refract',
  'saturate',
  'lightspeed',
]);

export function classifyGridAbility(
  abilityIdRaw: string,
  slot?: string
): AbilityMeta {
  const id = (abilityIdRaw || '').toLowerCase().trim();
  const isUlt = slot === 'ULTIMATE';

  if (PLACEABLE_IDS.has(id)) {
    const isWall = WALL_IDS.has(id);
    return {
      type: isWall ? 'wall' : id === 'cyber-cage' || id === 'poison-cloud' ? 'smoke' : 'molly',
      category: 'placeable',
      duration: isWall ? 16 : 12,
      radius: isWall ? 0.042 : 0.032,
      projMeters: id === 'shear' || id === 'trapwire' || id === 'alarmbot' || id === 'turret' || id === 'sonic-sensor' ? 4.5 : 8.5,
    };
  }
  if (RECON_IDS.has(id)) {
    return {
      type: 'recon',
      category: isUlt ? 'ultimate' : 'recon',
      duration: 5.5,
      radius: 0.055,
      projMeters: 16,
    };
  }
  if (SMOKE_IDS.has(id)) {
    return {
      type: WALL_IDS.has(id) ? 'wall' : 'smoke',
      category: isUlt ? 'ultimate' : 'smoke',
      duration: 15,
      radius: 0.052,
      projMeters: id === 'cloudburst' ? 10 : 18,
    };
  }
  if (FLASH_IDS.has(id)) {
    return {
      type: 'flash',
      category: 'flash',
      duration: 2.2,
      radius: 0.034,
      projMeters: 12,
    };
  }
  if (STALL_IDS.has(id)) {
    return {
      type: 'molly',
      category: isUlt ? 'ultimate' : 'stall',
      duration: 5.0,
      radius: 0.044,
      projMeters: 15,
    };
  }
  if (MOVEMENT_IDS.has(id)) {
    return {
      type: 'flash',
      category: isUlt ? 'ultimate' : 'movement',
      duration: 1.8,
      radius: 0.024,
      projMeters: 3.5,
    };
  }
  return {
    type: isUlt ? 'molly' : 'recon',
    category: isUlt ? 'ultimate' : 'stall',
    duration: isUlt ? 7.0 : 4.0,
    radius: isUlt ? 0.05 : 0.036,
    projMeters: 10,
  };
}

function classifyEconomy(roundNumber: number, loadoutValue: number): EconomyType {
  if (roundNumber === 1 || roundNumber === 13) return 'pistol';
  if (loadoutValue >= 18500) return 'full';
  if (loadoutValue >= 10500) return 'force';
  return 'eco';
}

function pickPrimaryWeapon(items: Array<{ id?: string; name?: string }> | undefined): {
  weapon: string;
  hasOperator: boolean;
  hasOdin: boolean;
  hasSpike: boolean;
} {
  let bestName = 'Classic';
  let bestPrio = 0;
  let hasOperator = false;
  let hasOdin = false;
  let hasSpike = false;

  for (const it of items ?? []) {
    const id = (it.id ?? it.name ?? '').toLowerCase();
    if (!id || id === 'melee') continue;
    if (id === 'spike' || id === 'bomb') {
      hasSpike = true;
      continue;
    }
    if (id === 'operator') hasOperator = true;
    if (id === 'odin') hasOdin = true;
    const prio = WEAPON_PRIORITY[id] ?? 10;
    if (prio > bestPrio) {
      bestPrio = prio;
      bestName = it.name || titleCase(id);
    }
  }
  return { weapon: bestName, hasOperator, hasOdin, hasSpike };
}

function classifyStamina(speedMps: number): StaminaMode {
  if (speedMps < 0.6) return 'still';
  if (speedMps <= 3.75) return 'walk';
  if (speedMps <= 5.9) return 'run';
  return 'knife';
}

interface ParsedSupplementIndex {
  byEventId: Map<string, SupplementRecord>;
  byPlayerTime: Map<string, SupplementRecord[]>;
  sampleRateHz: number;
}

function parseSupplementIndex(input?: Uint8Array | string | null): ParsedSupplementIndex {
  const byEventId = new Map<string, SupplementRecord>();
  const byPlayerTime = new Map<string, SupplementRecord[]>();
  const gaps: number[] = [];

  if (!input) {
    return { byEventId, byPlayerTime, sampleRateHz: 1 };
  }

  const text = decodeFeedText(input);
  let start = 0;
  while (start < text.length) {
    let end = text.indexOf('\n', start);
    if (end === -1) end = text.length;
    const line = text.slice(start, end).trim();
    start = end + 1;
    if (!line) continue;
    try {
      const rec = JSON.parse(line) as SupplementRecord;
      if (rec.grid_event_id) {
        byEventId.set(rec.grid_event_id, rec);
      }
      const key = `${rec.game_id}:${rec.player_id}`;
      let arr = byPlayerTime.get(key);
      if (!arr) {
        arr = [];
        byPlayerTime.set(key, arr);
      }
      arr.push(rec);
      if (
        gaps.length < 200 &&
        rec.frame_before &&
        rec.frame_after &&
        typeof rec.frame_before.offset_ms === 'number' &&
        typeof rec.frame_after.offset_ms === 'number'
      ) {
        const dt = rec.frame_after.offset_ms - rec.frame_before.offset_ms;
        if (dt > 50 && dt < 2500) gaps.push(dt);
      }
    } catch {
      // skip malformed line
    }
  }

  let sampleRateHz = 1;
  if (gaps.length > 0) {
    gaps.sort((a, b) => a - b);
    const medianMs = gaps[Math.floor(gaps.length / 2)];
    sampleRateHz = medianMs <= 350 ? 5 : 1;
  }

  return { byEventId, byPlayerTime, sampleRateHz };
}

function extractSupplementPose(rec: SupplementRecord): {
  pos?: { x: number; y: number; z?: number };
  view?: { x: number; y: number; z?: number };
  velocity?: { x: number; y: number; z?: number };
  quality: SupplementQuality;
} {
  const quality: SupplementQuality = rec.quality ?? 'ok';
  // Honor official AGENTS.md / supplement README rule:
  // when quality === 'gap_exceeded', do NOT use interpolated; pick closest frame instead.
  if (quality === 'gap_exceeded') {
    const fb = rec.frame_before;
    const fa = rec.frame_after;
    const chosen =
      fb && fa
        ? Math.abs(fb.offset_ms) <= Math.abs(fa.offset_ms)
          ? fb
          : fa
        : fb ?? fa ?? null;
    return {
      pos: chosen?.position,
      view: chosen?.view,
      velocity: chosen?.velocity,
      quality,
    };
  }
  const interp = rec.interpolated;
  if (interp?.position) {
    return {
      pos: interp.position,
      view: interp.view,
      velocity: interp.velocity,
      quality,
    };
  }
  const fallback = rec.frame_before ?? rec.frame_after;
  return {
    pos: fallback?.position,
    view: fallback?.view,
    velocity: fallback?.velocity,
    quality,
  };
}

interface TrackedPlayer {
  id: string;
  name: string;
  teamId: string;
  team: TeamId;
  agent: string;
  role: AgentRole;
  worldX: number;
  worldY: number;
  u: number;
  v: number;
  aimRad: number;
  hp: number;
  alive: boolean;
  weapon: string;
  hasSpike: boolean;
  hasOperator: boolean;
  hasOdin: boolean;
  money: number;
  loadoutValue: number;
  netWorth: number;
  ultReady: boolean;
  abilityCharges: number;
  lastMoveT: number;
}

interface RoundBuilder {
  roundNumber: number;
  startEpochMs: number;
  freezeEndEpochMs: number | null;
  endEpochMs: number;
  c9Side: 'ATK' | 'DEF';
  winner: TeamId;
  winReason: RoundData['winReason'];
  c9ScoreAfter: number;
  oppScoreAfter: number;
  c9LoadoutValue: number;
  oppLoadoutValue: number;
  ticks: TelemetryTick[];
  abilities: AbilityEvent[];
  kills: KillEvent[];
  spikeEvents: SpikeEvent[];
  orbCaptures: OrbCaptureEvent[];
  defuseAttempts: DefuseAttemptEvent[];
  damageEvents: DamageEvent[];
  targetSite?: 'A' | 'B' | 'C';
  lastHitHeadByVictim: Map<string, { t: number; headshot: boolean }>;
}

function buildPhasesForRealRound(r: RoundBuilder): TacticalPhase[] {
  const dur = Math.max(10, (r.endEpochMs - (r.freezeEndEpochMs ?? r.startEpochMs)) / 1000);
  const plant = r.spikeEvents.find((s) => s.type === 'planted');
  const firstKill = r.kills[0];
  const phases: TacticalPhase[] = [];

  if (plant) {
    const tDefaultEnd = Math.min(plant.t * 0.55, Math.max(12, (firstKill?.t ?? 20) - 2));
    const tExecStart = Math.max(tDefaultEnd + 2, plant.t - 12);
    phases.push({
      startSec: 0,
      endSec: tDefaultEnd,
      code: 'DEFAULT',
      labelEn: 'Default & Info Gathering',
      labelZh: '默认控图与信息探测',
    });
    if (tExecStart > tDefaultEnd + 1) {
      phases.push({
        startSec: tDefaultEnd,
        endSec: tExecStart,
        code: 'CONTROL',
        labelEn: 'Map Control & Pressure',
        labelZh: '中路/边路控图拉扯',
      });
    }
    phases.push({
      startSec: tExecStart,
      endSec: plant.t,
      code: 'EXECUTE',
      labelEn: `${plant.site}-Site Execute`,
      labelZh: `${plant.site} 点战术进攻`,
    });
    const retakeStart = Math.min(dur - 2, plant.t + 12);
    phases.push({
      startSec: plant.t,
      endSec: retakeStart,
      code: 'POST_PLANT',
      labelEn: `${plant.site}-Site Post-Plant`,
      labelZh: `${plant.site} 点守包博弈`,
    });
    if (dur > retakeStart + 1) {
      phases.push({
        startSec: retakeStart,
        endSec: dur,
        code: 'RETAKE',
        labelEn: 'Retake & Defuse Clash',
        labelZh: '回防清点与拆包博弈',
      });
    }
  } else {
    const tContact = Math.min(dur * 0.45, Math.max(10, firstKill?.t ?? 18));
    phases.push({
      startSec: 0,
      endSec: tContact,
      code: 'DEFAULT',
      labelEn: 'Default & Early Setup',
      labelZh: '默认阵型与前期架枪',
    });
    phases.push({
      startSec: tContact,
      endSec: dur,
      code: 'EXECUTE',
      labelEn: 'Mid-Round Skirmish',
      labelZh: '中期交火与转点博弈',
    });
  }
  return phases;
}

function buildPlaybookTag(r: RoundBuilder, mapId: MapId): { en: string; zh: string } {
  const plant = r.spikeEvents.find((s) => s.type === 'planted');
  const firstKill = r.kills[0];
  const hasFakeDefuse = (r.defuseAttempts?.filter((d) => d.type === 'stop').length ?? 0) > 0;
  const hasOp = r.ticks.some((tk) => tk.players.some((p) => p.hasOperator));

  if (plant) {
    const site = plant.site;
    if (hasFakeDefuse) {
      return {
        en: `${site}-Site Plant · Fake Defuse Mindgame`,
        zh: `${site} 点下包 · 假拆心理博弈`,
      };
    }
    if (plant.t < 26) {
      return {
        en: `Fast ${site}-Site Hit (${plant.t.toFixed(0)}s Plant)`,
        zh: `${site} 点提速快攻（${plant.t.toFixed(0)}s 下包）`,
      };
    }
    if (plant.t > 58) {
      return {
        en: `Late-Clock ${site} Execute (${plant.t.toFixed(0)}s)`,
        zh: `极限时间 ${site} 点进攻（${plant.t.toFixed(0)}s）`,
      };
    }
    return {
      en: `Default → ${site}-Site Execute${hasOp ? ' · Op in Play' : ''}`,
      zh: `默认控图 → ${site} 点进攻${hasOp ? ' · 含冥驹架点' : ''}`,
    };
  }
  if (firstKill) {
    const zone = nearestCallout(mapId, firstKill.vx, firstKill.vy);
    return {
      en: `${zone} Pick → Elimination Round`,
      zh: `${zone} 首杀突破 · 歼灭回合`,
    };
  }
  return {
    en: 'Tactical Skirmish',
    zh: '战术拉扯回合',
  };
}

/**
 * Parses an official Cloud9 × JetBrains GRID VALORANT `.jsonl.zst` (or `.jsonl`)
 * series event feed + optional `val-ability-supplements/{seriesId}.jsonl.zst`
 * into a full Strata9 MatchSeries with exact world-to-minimap coordinates,
 * economy, weapons (Operator/Odin), abilities, kills, orbs, and defuses.
 */
export function parseRealGridSeries(
  feedInput: Uint8Array | string,
  options: ParseRealGridOptions = {}
): MatchSeries {
  const targetGameNumber = options.gameNumber ?? 1;
  const focusQuery = (options.focusTeamQuery ?? 'cloud9').toLowerCase();
  const text = decodeFeedText(feedInput);
  const supplement = parseSupplementIndex(options.supplementInput);

  // Stateful tracking across the feed session
  let seriesId = 'unknown';
  let targetGameId: string | null = null;
  let targetGameFinished = false;
  let mapId: MapId = 'ascent';
  let c9TeamId: string | null = null;
  let oppTeamId: string | null = null;
  let c9TeamName = 'Cloud9';
  let oppTeamName = 'Opponent';

  const playersById = new Map<string, TrackedPlayer>();
  const teamSideById = new Map<string, 'ATK' | 'DEF'>();
  const teamScoreById = new Map<string, number>();

  const rounds: RoundBuilder[] = [];
  let activeRound: RoundBuilder | null = null;
  let lastTickEpochMs = 0;

  const ensureTeamBinding = (teams: Array<{ id?: string; name?: string; side?: string; score?: number }>) => {
    if (!teams || teams.length < 2) return;
    if (!c9TeamId) {
      const c9Match = teams.find((t) => (t.name ?? '').toLowerCase().includes(focusQuery));
      const tA = c9Match ?? teams[0];
      const tB = teams.find((t) => t.id !== tA.id) ?? teams[1];
      c9TeamId = String(tA.id);
      oppTeamId = String(tB.id);
      c9TeamName = tA.name || 'Cloud9';
      oppTeamName = tB.name || 'Opponent';
    }
    for (const t of teams) {
      const tid = String(t.id);
      if (t.side) {
        teamSideById.set(tid, t.side.toLowerCase().startsWith('att') ? 'ATK' : 'DEF');
      }
      if (typeof t.score === 'number') {
        teamScoreById.set(tid, t.score);
      }
    }
  };

  const mapTeamId = (tid: string | undefined): TeamId => {
    if (!tid) return 'OPP';
    return String(tid) === c9TeamId ? 'C9' : 'OPP';
  };

  const syncPlayersFromGame = (game: any, epochMs: number) => {
    if (!game?.teams) return;
    ensureTeamBinding(game.teams);

    for (const t of game.teams) {
      const tid = String(t.id);
      const mappedTeam = mapTeamId(tid);
      for (const p of t.players ?? []) {
        const pid = String(p.id);
        let existing = playersById.get(pid);
        const agentName = titleCase(p.character?.name || p.character?.id || existing?.agent || 'Omen');
        const hasPos = p.position && typeof p.position.x === 'number' && typeof p.position.y === 'number';
        const wx = hasPos ? p.position.x : existing?.worldX ?? 0;
        const wy = hasPos ? p.position.y : existing?.worldY ?? 0;
        const uv = hasPos ? worldToMinimap(mapId, wx, wy) : { x: existing?.u ?? 0.5, y: existing?.v ?? 0.5 };

        let aimRad = existing?.aimRad ?? 0;
        if (existing && hasPos) {
          const dWorldMeters = Math.hypot(wx - existing.worldX, wy - existing.worldY) / 100;
          const dtSec = Math.max(0.05, (epochMs - existing.lastMoveT) / 1000);
          if (dWorldMeters > 0.35 && dtSec < 6) {
            const du = uv.x - existing.u;
            const dv = uv.y - existing.v;
            if (Math.hypot(du, dv) > 0.002) {
              aimRad = Math.atan2(dv, du);
            }
          }
        }

        const inv = p.inventory?.items ? pickPrimaryWeapon(p.inventory.items) : null;
        const charges = Array.isArray(p.abilities)
          ? p.abilities.reduce((acc: number, ab: any) => acc + (typeof ab.charges === 'number' ? Math.max(0, ab.charges) : 0), 0)
          : existing?.abilityCharges ?? 0;
        const ultReady = Array.isArray(p.abilities)
          ? p.abilities.some((ab: any) => ab.ready === true && (ab.id?.includes('ult') || ab.charges === 1))
          : existing?.ultReady ?? false;

        const updated: TrackedPlayer = {
          id: pid,
          name: p.name || existing?.name || `Player-${pid}`,
          teamId: tid,
          team: mappedTeam,
          agent: agentName,
          role: getAgentRole(agentName),
          worldX: wx,
          worldY: wy,
          u: uv.x,
          v: uv.y,
          aimRad,
          hp: typeof p.currentHealth === 'number' ? p.currentHealth : existing?.hp ?? 100,
          alive: typeof p.alive === 'boolean' ? p.alive : existing?.alive ?? true,
          weapon: inv ? inv.weapon : existing?.weapon ?? 'Classic',
          hasSpike: inv ? inv.hasSpike : existing?.hasSpike ?? false,
          hasOperator: inv ? inv.hasOperator : existing?.hasOperator ?? false,
          hasOdin: inv ? inv.hasOdin : existing?.hasOdin ?? false,
          money: typeof p.money === 'number' ? p.money : existing?.money ?? 0,
          loadoutValue: typeof p.loadoutValue === 'number' ? p.loadoutValue : existing?.loadoutValue ?? 0,
          netWorth: typeof p.netWorth === 'number' ? p.netWorth : existing?.netWorth ?? 0,
          ultReady,
          abilityCharges: charges,
          lastMoveT: hasPos ? epochMs : existing?.lastMoveT ?? epochMs,
        };
        playersById.set(pid, updated);
      }
    }
  };

  const captureTick = (round: RoundBuilder, epochMs: number, force = false) => {
    if (playersById.size === 0) return;
    const baseMs = round.freezeEndEpochMs ?? round.startEpochMs;
    const relSec = Math.max(0, (epochMs - baseMs) / 1000);
    if (!force && round.ticks.length > 0 && epochMs - lastTickEpochMs < 220) {
      return;
    }
    lastTickEpochMs = epochMs;

    const prevTick = round.ticks[round.ticks.length - 1];
    const dt = prevTick ? Math.max(0.05, relSec - prevTick.t) : 0;

    const players: PlayerSample[] = [];
    for (const p of playersById.values()) {
      let speedMps = 0;
      if (prevTick && dt > 0 && dt < 10 && p.alive) {
        const prevP = prevTick.players.find((x) => x.id === p.id);
        if (prevP && prevP.alive && prevP.worldX !== undefined && prevP.worldY !== undefined) {
          const distM = Math.hypot(p.worldX - prevP.worldX, p.worldY - prevP.worldY) / 100;
          speedMps = Math.min(14, +(distM / dt).toFixed(2));
        }
      }
      players.push({
        id: p.id,
        name: p.name,
        team: p.team,
        agent: p.agent,
        role: p.role,
        x: +p.u.toFixed(5),
        y: +p.v.toFixed(5),
        aimRad: +p.aimRad.toFixed(4),
        hp: p.alive ? Math.max(0, p.hp) : 0,
        alive: p.alive,
        weapon: p.weapon,
        hasSpike: p.hasSpike,
        worldX: +p.worldX.toFixed(1),
        worldY: +p.worldY.toFixed(1),
        speedMps,
        staminaMode: p.alive ? classifyStamina(speedMps) : 'still',
        money: p.money,
        loadoutValue: p.loadoutValue,
        netWorth: p.netWorth,
        hasOperator: p.hasOperator,
        hasOdin: p.hasOdin,
        ultReady: p.ultReady,
        abilityCharges: p.abilityCharges,
      });
    }

    if (prevTick && Math.abs(prevTick.t - relSec) < 0.03) {
      round.ticks[round.ticks.length - 1] = { t: +relSec.toFixed(2), players };
    } else {
      round.ticks.push({ t: +relSec.toFixed(2), players });
    }
  };

  // Stream line by line
  let startIdx = 0;
  while (startIdx < text.length) {
    let endIdx = text.indexOf('\n', startIdx);
    if (endIdx === -1) endIdx = text.length;
    const line = text.slice(startIdx, endIdx).trim();
    startIdx = endIdx + 1;
    if (!line) continue;

    let env: any;
    try {
      env = JSON.parse(line);
    } catch {
      continue;
    }

    if (env.seriesId) seriesId = String(env.seriesId);
    const epochMs = Date.parse(env.occurredAt || '');
    if (Number.isNaN(epochMs)) continue;

    for (const ev of env.events ?? []) {
      const evType: string = ev.type ?? '';

      // Handle feed restart (multi-session files per AGENTS.md)
      if (evType === 'grid-started-feed' && rounds.length > 0) {
        rounds.length = 0;
        activeRound = null;
        targetGameId = null;
        targetGameFinished = false;
        playersById.clear();
        c9TeamId = null;
        oppTeamId = null;
        continue;
      }

      if (targetGameFinished) continue;

      // Skip rolled-back / undo events ('!' prefix in action)
      if (typeof ev.action === 'string' && ev.action.startsWith('!')) {
        if (evType === 'series-!started-game' && targetGameId && ev.target?.id === targetGameId) {
          rounds.length = 0;
          activeRound = null;
          targetGameId = null;
          targetGameFinished = false;
        }
        continue;
      }

      const games: any[] = ev.seriesState?.games ?? [];
      let game: any = null;
      if (targetGameId) {
        // When Game 2+ runs, full snapshots still carry Game 1 in seriesState.games.
        // Only treat this event as belonging to targetGameId if delta touches it or it is currently unfinished.
        const deltaGames: any[] = ev.seriesStateDelta?.games ?? [];
        if (deltaGames.length > 0 && !deltaGames.some((g) => String(g.id) === targetGameId)) {
          continue;
        }
        game = games.find((g) => String(g.id) === targetGameId) ?? null;
        if (evType === 'series-ended-game' && String(ev.target?.id ?? '') === targetGameId) {
          targetGameFinished = true;
          continue;
        }
        if (game?.finished === true && evType !== 'team-won-round' && evType !== 'game-ended-round') {
          targetGameFinished = true;
          continue;
        }
      } else {
        // Match requested gameNumber (1-based sequenceNumber or array index)
        game =
          games.find((g) => g.sequenceNumber === targetGameNumber) ??
          (games.length >= targetGameNumber ? games[targetGameNumber - 1] : null);
        if (game && game.id) {
          targetGameId = String(game.id);
          if (game.map?.name) {
            mapId = normalizeMapId(game.map.name);
          }
        }
      }

      if (!game) continue;
      if (game.map?.name) {
        mapId = normalizeMapId(game.map.name);
      }

      syncPlayersFromGame(game, epochMs);

      if (evType === 'game-started-round') {
        const segSeq =
          game.segments?.[game.segments.length - 1]?.sequenceNumber ?? rounds.length + 1;
        // Reset player alive/hp cleanly for new round
        for (const p of playersById.values()) {
          p.alive = true;
          p.hp = 100;
          p.hasSpike = false;
        }
        const c9Side: 'ATK' | 'DEF' = (c9TeamId && teamSideById.get(c9TeamId)) || 'DEF';
        activeRound = {
          roundNumber: Number(segSeq) || rounds.length + 1,
          startEpochMs: epochMs,
          freezeEndEpochMs: null,
          endEpochMs: epochMs + 45000,
          c9Side,
          winner: 'C9',
          winReason: 'elimination',
          c9ScoreAfter: (c9TeamId && teamScoreById.get(c9TeamId)) || 0,
          oppScoreAfter: (oppTeamId && teamScoreById.get(oppTeamId)) || 0,
          c9LoadoutValue: 0,
          oppLoadoutValue: 0,
          ticks: [],
          abilities: [],
          kills: [],
          spikeEvents: [],
          orbCaptures: [],
          defuseAttempts: [],
          damageEvents: [],
          lastHitHeadByVictim: new Map(),
        };
        rounds.push(activeRound);
        continue;
      }

      if (!activeRound) continue;

      if (evType === 'round-ended-freezetime') {
        activeRound.freezeEndEpochMs = epochMs;
        // Snapshot team loadout values right as the buy phase closes
        let c9Val = 0;
        let oppVal = 0;
        for (const p of playersById.values()) {
          if (p.team === 'C9') c9Val += p.loadoutValue || p.netWorth || 800;
          else oppVal += p.loadoutValue || p.netWorth || 800;
        }
        activeRound.c9LoadoutValue = c9Val;
        activeRound.oppLoadoutValue = oppVal;
        // Shift any buy-phase placeable setup abilities to t = 0.0
        for (const ab of activeRound.abilities) {
          ab.t = 0;
          ab.preRoundSetup = true;
        }
        captureTick(activeRound, epochMs, true);
        continue;
      }

      const relSec = Math.max(
        0,
        (epochMs - (activeRound.freezeEndEpochMs ?? activeRound.startEpochMs)) / 1000
      );

      if (evType === 'player-used-ability') {
        const pid = String(ev.actor?.id ?? '');
        const player = playersById.get(pid);
        const abilityRaw: string =
          ev.target?.id ||
          ev.actor?.stateDelta?.game?.abilities?.[0]?.id ||
          ev.actor?.state?.game?.abilities?.[0]?.id ||
          'ability';

        const supRec = supplement.byEventId.get(String(ev.id ?? ''));
        const supPose = supRec ? extractSupplementPose(supRec) : null;

        let castWx = player?.worldX ?? ev.actor?.state?.game?.position?.x ?? 0;
        let castWy = player?.worldY ?? ev.actor?.state?.game?.position?.y ?? 0;
        let viewX: number | undefined;
        let viewY: number | undefined;
        let viewZ: number | undefined;
        let velocityCmS: number | undefined;

        if (supPose?.pos) {
          castWx = supPose.pos.x;
          castWy = supPose.pos.y;
        }
        if (supPose?.view) {
          viewX = supPose.view.x;
          viewY = supPose.view.y;
          viewZ = supPose.view.z;
        }
        if (supPose?.velocity) {
          velocityCmS = Math.hypot(supPose.velocity.x, supPose.velocity.y);
        }

        const castUV = worldToMinimap(mapId, castWx, castWy);
        if (player) {
          player.worldX = castWx;
          player.worldY = castWy;
          player.u = castUV.x;
          player.v = castUV.y;
          if (viewX !== undefined && viewY !== undefined) {
            player.aimRad = worldViewToMinimapAngle(mapId, viewX, viewY);
          }
        }

        const meta = classifyGridAbility(abilityRaw, supRec?.slot);

        // Project inferred landing point along 3D aim vector when supplement view is available
        let landU = castUV.x;
        let landV = castUV.y;
        let inferredLanding = false;
        if (viewX !== undefined && viewY !== undefined && meta.projMeters > 0) {
          const flatLen = Math.hypot(viewX, viewY);
          if (flatLen > 0.08) {
            // Scale throw distance gently by pitch (looking up throws slightly farther, down lands close)
            const pitchFactor = viewZ !== undefined ? Math.max(0.35, Math.min(1.25, 1 + viewZ * 0.45)) : 1;
            const projCm = meta.projMeters * 100 * pitchFactor;
            const landWx = castWx + (viewX / flatLen) * projCm;
            const landWy = castWy + (viewY / flatLen) * projCm;
            const landUV = worldToMinimap(mapId, landWx, landWy);
            landU = landUV.x;
            landV = landUV.y;
            inferredLanding = true;
          }
        }

        const preRound = activeRound.freezeEndEpochMs === null;
        const zone = nearestCallout(mapId, landU, landV);

        activeRound.abilities.push({
          id: String(ev.id || `ab-${activeRound.roundNumber}-${activeRound.abilities.length}`),
          t: preRound ? 0 : +relSec.toFixed(2),
          duration: meta.duration,
          team: player?.team ?? mapTeamId(ev.actor?.state?.teamId),
          agent: player?.agent ?? 'Unknown',
          playerName: player?.name ?? ev.actor?.state?.name ?? 'Unknown',
          type: meta.type,
          x: +landU.toFixed(5),
          y: +landV.toFixed(5),
          radius: meta.radius,
          zone,
          abilityId: abilityRaw,
          abilityName: titleCase(abilityRaw),
          slot: supRec?.slot,
          category: meta.category,
          castX: +castUV.x.toFixed(5),
          castY: +castUV.y.toFixed(5),
          viewX,
          viewY,
          viewZ,
          velocityCmS: velocityCmS !== undefined ? +velocityCmS.toFixed(1) : undefined,
          supplementQuality: supPose?.quality ?? 'grid_only',
          inferredLanding,
          preRoundSetup: preRound,
        });

        if (!preRound) captureTick(activeRound, epochMs);
        continue;
      }

      if (evType === 'player-damaged-player') {
        const aid = String(ev.actor?.id ?? '');
        const vid = String(ev.target?.id ?? '');
        const attacker = playersById.get(aid);
        const victim = playersById.get(vid);
        const dmg = Math.abs(Number(ev.actor?.stateDelta?.round?.damageDealt ?? ev.target?.stateDelta?.round?.damageTaken ?? 0));
        const srcName = ev.actor?.stateDelta?.round?.damageDealtSources?.[0]?.source?.name || attacker?.weapon || 'rifle';
        const hitHead = Boolean(
          (ev.actor?.stateDelta?.round?.damageDealtTargets ?? []).some(
            (t: any) => String(t?.target?.name ?? '').toLowerCase() === 'head'
          )
        );
        if (victim) {
          activeRound.lastHitHeadByVictim.set(vid, { t: relSec, headshot: hitHead });
        }
        // Update attacker aim angle toward victim on live gunfire
        if (attacker && victim) {
          attacker.aimRad = Math.atan2(victim.v - attacker.v, victim.u - attacker.u);
        }
        if (dmg > 0) {
          activeRound.damageEvents.push({
            t: +relSec.toFixed(2),
            attacker: attacker?.name ?? ev.actor?.state?.name ?? 'Unknown',
            attackerTeam: attacker?.team ?? mapTeamId(ev.actor?.state?.teamId),
            victim: victim?.name ?? ev.target?.state?.name ?? 'Unknown',
            victimTeam: victim?.team ?? mapTeamId(ev.target?.state?.teamId),
            damage: dmg,
            weapon: titleCase(srcName),
          });
        }
        captureTick(activeRound, epochMs);
        continue;
      }

      if (evType === 'player-killed-player') {
        const kid = String(ev.actor?.id ?? '');
        const vid = String(ev.target?.id ?? '');
        const killer = playersById.get(kid);
        const victim = playersById.get(vid);

        const kPos = ev.actor?.state?.game?.position;
        const vPos = ev.target?.state?.game?.position;
        const kUV = kPos
          ? worldToMinimap(mapId, kPos.x, kPos.y)
          : { x: killer?.u ?? 0.5, y: killer?.v ?? 0.5 };
        const vUV = vPos
          ? worldToMinimap(mapId, vPos.x, vPos.y)
          : { x: victim?.u ?? 0.5, y: victim?.v ?? 0.5 };

        if (killer) {
          killer.u = kUV.x;
          killer.v = kUV.y;
          killer.aimRad = Math.atan2(vUV.y - kUV.y, vUV.x - kUV.x);
        }
        if (victim) {
          victim.u = vUV.x;
          victim.v = vUV.y;
          victim.alive = false;
          victim.hp = 0;
        }

        const wk = ev.actor?.stateDelta?.round?.weaponKills;
        const weaponKey = wk && typeof wk === 'object' ? Object.keys(wk)[0] : undefined;
        const weapon = titleCase(weaponKey || killer?.weapon || 'Vandal');
        const headCheck = activeRound.lastHitHeadByVictim.get(vid);
        const headshot = Boolean(headCheck && Math.abs(relSec - headCheck.t) < 0.8 && headCheck.headshot);
        const distM = +worldDistanceMeters(mapId, kUV.x, kUV.y, vUV.x, vUV.y).toFixed(1);

        activeRound.kills.push({
          t: +relSec.toFixed(2),
          killer: killer?.name ?? ev.actor?.state?.name ?? 'Unknown',
          killerTeam: killer?.team ?? mapTeamId(ev.actor?.state?.teamId),
          victim: victim?.name ?? ev.target?.state?.name ?? 'Unknown',
          victimTeam: victim?.team ?? mapTeamId(ev.target?.state?.teamId),
          weapon,
          kx: +kUV.x.toFixed(5),
          ky: +kUV.y.toFixed(5),
          vx: +vUV.x.toFixed(5),
          vy: +vUV.y.toFixed(5),
          headshot,
          firstBlood: activeRound.kills.length === 0,
          distanceMeters: distM,
        });
        captureTick(activeRound, epochMs, true);
        continue;
      }

      if (evType === 'player-completed-plantBomb') {
        const pid = String(ev.actor?.id ?? '');
        const planter = playersById.get(pid);
        const pos = ev.actor?.state?.game?.position;
        const uv = pos
          ? worldToMinimap(mapId, pos.x, pos.y)
          : { x: planter?.u ?? 0.5, y: planter?.v ?? 0.5 };
        const site = nearestSite(mapId, uv.x, uv.y);
        activeRound.targetSite = site;
        activeRound.spikeEvents.push({
          type: 'planted',
          t: +relSec.toFixed(2),
          site,
          x: +uv.x.toFixed(5),
          y: +uv.y.toFixed(5),
          playerName: planter?.name ?? ev.actor?.state?.name ?? 'Planter',
        });
        captureTick(activeRound, epochMs, true);
        continue;
      }

      if (evType === 'player-completed-defuseBomb') {
        const pid = String(ev.actor?.id ?? '');
        const defuser = playersById.get(pid);
        const plant = activeRound.spikeEvents.find((s) => s.type === 'planted');
        const site = plant?.site ?? activeRound.targetSite ?? 'A';
        activeRound.spikeEvents.push({
          type: 'defused',
          t: +relSec.toFixed(2),
          site,
          x: plant?.x ?? defuser?.u ?? 0.5,
          y: plant?.y ?? defuser?.v ?? 0.5,
          playerName: defuser?.name ?? ev.actor?.state?.name ?? 'Defuser',
        });
        activeRound.defuseAttempts.push({
          t: +relSec.toFixed(2),
          type: 'complete',
          playerName: defuser?.name ?? 'Defuser',
          team: defuser?.team ?? mapTeamId(ev.actor?.state?.teamId),
        });
        captureTick(activeRound, epochMs, true);
        continue;
      }

      if (evType === 'player-completed-explodeBomb') {
        const plant = activeRound.spikeEvents.find((s) => s.type === 'planted');
        activeRound.spikeEvents.push({
          type: 'detonated',
          t: +relSec.toFixed(2),
          site: plant?.site ?? activeRound.targetSite ?? 'A',
          x: plant?.x ?? 0.5,
          y: plant?.y ?? 0.5,
          playerName: 'Spike',
        });
        continue;
      }

      if (
        evType === 'player-completed-beginDefuseBomb' ||
        evType === 'player-completed-stopDefuseBomb' ||
        evType === 'player-completed-reachDefuseBombCheckpoint'
      ) {
        const pid = String(ev.actor?.id ?? '');
        const player = playersById.get(pid);
        const kind =
          evType === 'player-completed-beginDefuseBomb'
            ? 'begin'
            : evType === 'player-completed-stopDefuseBomb'
            ? 'stop'
            : 'half';
        activeRound.defuseAttempts.push({
          t: +relSec.toFixed(2),
          type: kind,
          playerName: player?.name ?? ev.actor?.state?.name ?? 'Defuser',
          team: player?.team ?? mapTeamId(ev.actor?.state?.teamId),
        });
        captureTick(activeRound, epochMs);
        continue;
      }

      if (evType === 'player-completed-captureUltimateOrb') {
        const pid = String(ev.actor?.id ?? '');
        const player = playersById.get(pid);
        const pos = ev.actor?.state?.game?.position;
        const uv = pos
          ? worldToMinimap(mapId, pos.x, pos.y)
          : { x: player?.u ?? 0.5, y: player?.v ?? 0.5 };
        activeRound.orbCaptures.push({
          t: +relSec.toFixed(2),
          team: player?.team ?? mapTeamId(ev.actor?.state?.teamId),
          playerName: player?.name ?? ev.actor?.state?.name ?? 'Player',
          x: +uv.x.toFixed(5),
          y: +uv.y.toFixed(5),
          zone: nearestCallout(mapId, uv.x, uv.y),
        });
        captureTick(activeRound, epochMs);
        continue;
      }

      if (evType === 'team-won-round') {
        const winnerTid = String(ev.actor?.id ?? '');
        activeRound.winner = mapTeamId(winnerTid);
        const winTypeRaw = String(ev.actor?.stateDelta?.round?.winType ?? '').toLowerCase();
        if (winTypeRaw.includes('defus')) activeRound.winReason = 'spike-defused';
        else if (winTypeRaw.includes('deton') || winTypeRaw.includes('explod')) activeRound.winReason = 'spike-detonated';
        else if (winTypeRaw.includes('time')) activeRound.winReason = 'time';
        else activeRound.winReason = 'elimination';
        activeRound.endEpochMs = epochMs;
        if (c9TeamId) activeRound.c9ScoreAfter = teamScoreById.get(c9TeamId) ?? activeRound.c9ScoreAfter;
        if (oppTeamId) activeRound.oppScoreAfter = teamScoreById.get(oppTeamId) ?? activeRound.oppScoreAfter;
        captureTick(activeRound, epochMs, true);
        continue;
      }

      if (evType === 'game-ended-round') {
        if (epochMs > activeRound.endEpochMs) {
          activeRound.endEpochMs = epochMs;
        }
        if (c9TeamId) activeRound.c9ScoreAfter = teamScoreById.get(c9TeamId) ?? activeRound.c9ScoreAfter;
        if (oppTeamId) activeRound.oppScoreAfter = teamScoreById.get(oppTeamId) ?? activeRound.oppScoreAfter;
        continue;
      }

      // Periodically capture movement samples on clock / item events
      if (
        activeRound.freezeEndEpochMs !== null &&
        (evType === 'game-set-gameClock' ||
          evType === 'player-pickedUp-item' ||
          evType === 'player-dropped-item')
      ) {
        captureTick(activeRound, epochMs);
      }
    }
  }

  // Finalize rounds into clean RoundData[]
  let runningC9 = 0;
  let runningOpp = 0;
  const finalizedRounds: RoundData[] = rounds
    .filter((r) => r.ticks.length > 0)
    .map((r, idx) => {
      if (r.winner === 'C9') runningC9++;
      else runningOpp++;
      const lastTickT = r.ticks[r.ticks.length - 1]?.t ?? 30;
      const dur = Math.max(
        10,
        +Math.max(lastTickT, (r.endEpochMs - (r.freezeEndEpochMs ?? r.startEpochMs)) / 1000).toFixed(1)
      );
      const tag = buildPlaybookTag(r, mapId);
      return {
        roundNumber: r.roundNumber || idx + 1,
        durationSec: dur,
        c9Side: r.c9Side,
        winner: r.winner,
        winReason: r.winReason,
        c9ScoreAfter: r.c9ScoreAfter || runningC9,
        oppScoreAfter: r.oppScoreAfter || runningOpp,
        c9Economy: classifyEconomy(r.roundNumber || idx + 1, r.c9LoadoutValue),
        oppEconomy: classifyEconomy(r.roundNumber || idx + 1, r.oppLoadoutValue),
        c9LoadoutValue: r.c9LoadoutValue || 4000,
        oppLoadoutValue: r.oppLoadoutValue || 4000,
        ticks: r.ticks,
        abilities: r.abilities.sort((a, b) => a.t - b.t),
        kills: r.kills.sort((a, b) => a.t - b.t),
        spikeEvents: r.spikeEvents.sort((a, b) => a.t - b.t),
        orbCaptures: r.orbCaptures.sort((a, b) => a.t - b.t),
        defuseAttempts: r.defuseAttempts.sort((a, b) => a.t - b.t),
        damageEvents: r.damageEvents.sort((a, b) => a.t - b.t),
        targetSite: r.targetSite,
        phases: buildPhasesForRealRound(r),
        playbookTagEn: tag.en,
        playbookTagZh: tag.zh,
        sampleRateHz: supplement.sampleRateHz,
        dataSource: 'grid-real',
      };
    });

  const finalRound = finalizedRounds[finalizedRounds.length - 1];
  const scoreStr = finalRound ? `${finalRound.c9ScoreAfter}–${finalRound.oppScoreAfter}` : '';

  // Infer actual feed sample rate from tick spacing when supplement isn't supplied (e.g. 5Hz GC/Masters)
  let detectedHz = supplement.sampleRateHz;
  if (detectedHz <= 1) {
    const tickDeltas: number[] = [];
    for (const r of finalizedRounds) {
      for (let i = 1; i < r.ticks.length && tickDeltas.length < 300; i++) {
        const dt = r.ticks[i].t - r.ticks[i - 1].t;
        if (dt > 0.05 && dt < 2.5) tickDeltas.push(dt);
      }
      if (tickDeltas.length >= 300) break;
    }
    if (tickDeltas.length > 0) {
      tickDeltas.sort((a, b) => a - b);
      const medianSec = tickDeltas[Math.floor(tickDeltas.length / 2)];
      if (medianSec <= 0.35) {
        detectedHz = 5;
        for (const r of finalizedRounds) {
          r.sampleRateHz = 5;
        }
      }
    }
  }

  return {
    id: `grid-${seriesId}-g${targetGameNumber}`,
    seriesId,
    gameNumber: targetGameNumber,
    title: `${c9TeamName} vs ${oppTeamName} · ${titleCase(mapId)} (${scoreStr})`,
    map: mapId,
    c9TeamName,
    oppTeamName,
    tournament: options.tournament || 'VCT Official GRID Telemetry',
    stage: options.stage,
    patch: options.patch,
    date: options.date || '2025',
    rounds: finalizedRounds,
    dataSource: 'grid-real',
    hasAbilitySupplement: supplement.byEventId.size > 0,
    sampleRateHz: detectedHz,
  };
}
