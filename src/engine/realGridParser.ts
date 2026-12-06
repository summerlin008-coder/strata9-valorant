import { Decompress } from 'fzstd';
import {
  mapSpanMeters,
  nearestCallout,
  nearestSite,
  normalizeMapId,
  worldDistanceMeters,
  worldToMinimap,
  worldViewToMinimapAngle,
} from '../maps/mapGeometry';
import {
  projectDirectAbilityLanding,
  type WalkabilityMask,
} from './losEngine';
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
  PositionPrecision,
  RoundData,
  SpikeEvent,
  StaminaMode,
  SupplementQuality,
  TacticalPhase,
  TeamId,
  TelemetryTick,
} from '../types/telemetry';

export const DEFAULT_MAX_DECODED_BYTES = 320 * 1024 * 1024;
export const DEFAULT_MAX_LINE_BYTES = 16 * 1024 * 1024;
export const DEFAULT_MAX_ROSTER_PLAYERS = 32;
export const DEFAULT_MAX_PLAYER_SAMPLES = 250_000;
export const DEFAULT_MAX_SUPPLEMENT_ENTRIES = 100_000;
export const DEFAULT_MAX_ROUNDS = 64;
export const DEFAULT_MAX_EVENTS_PER_ROUND = 25_000;
export const MAX_ROUND_DURATION_SEC = 600;

export interface DecodeBudget {
  usedBytes: number;
  maxBytes: number;
  maxLineBytes?: number;
}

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
  /** Optional map walkability mask lookup for wall-occluded direct-LOS utility landing */
  getWalkMask?: (mapId: MapId) => WalkabilityMask | null;
  /** Cumulative maximum decoded byte budget across feed + supplement (defaults to 320 MB) */
  maxDecodedBytes?: number;
  /** Maximum UTF-8 bytes allowed for a single uncompressed JSONL line (defaults to 16 MB) */
  maxLineBytes?: number;
  /** Maximum distinct players permitted in a parsed game roster (defaults to 32) */
  maxRosterPlayers?: number;
  /** Maximum total player telemetry samples across a parsed game (defaults to 250,000) */
  maxTotalPlayerSamples?: number;
  /** Maximum supplement index entries retained per parse (defaults to 100,000) */
  maxSupplementEntries?: number;
  /** Maximum rounds permitted per parsed game (defaults to 64) */
  maxRounds?: number;
  /** Maximum events permitted per individual round (defaults to 25,000) */
  maxEventsPerRound?: number;
  /** Optional caller-managed decoded-byte budget shared across peek + parse */
  sharedBudget?: DecodeBudget;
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

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export class FeedLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FeedLimitError';
  }
}

export function validateDecodedLineBounds(
  input: Uint8Array | string,
  budget: DecodeBudget = {
    usedBytes: 0,
    maxBytes: DEFAULT_MAX_DECODED_BYTES,
    maxLineBytes: DEFAULT_MAX_LINE_BYTES,
  }
): void {
  scanDecodedLinesInternal(input, budget, true, () => true);
}

function utf8ByteLengthSlice(str: string, start: number, end: number): number {
  let bytes = 0;
  for (let i = start; i < end; i++) {
    const code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < end) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
        continue;
      }
      bytes += 3;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function scanDecodedLinesInternal(
  input: Uint8Array | string,
  budget: DecodeBudget,
  boundsOnly: boolean,
  onLine: (line: string) => boolean | void
): void {
  const maxLineBytes = budget.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES;
  const decoder = boundsOnly ? null : new TextDecoder('utf-8');

  if (typeof input === 'string') {
    const STRING_CHUNK = 256 * 1024;
    let chunkStart = 0;
    let currentLineBytes = 0;
    let pendingStrChunks: string[] = [];
    let stopped = false;

    const addBudgetBytes = (b: number) => {
      budget.usedBytes += b;
      if (budget.usedBytes > budget.maxBytes) {
        throw new FeedLimitError(`Decoded telemetry exceeds ${budget.maxBytes} byte cumulative limit`);
      }
    };

    const emitStringLine = (tail: string) => {
      if (boundsOnly) return;
      const full = pendingStrChunks.length === 0 ? tail : pendingStrChunks.join('') + tail;
      pendingStrChunks = [];
      const trimmed = full.trim();
      if (trimmed && onLine(trimmed) === false) {
        stopped = true;
      }
    };

    while (chunkStart < input.length && !stopped) {
      let chunkEnd = Math.min(input.length, chunkStart + STRING_CHUNK);
      if (chunkEnd < input.length && chunkEnd - chunkStart > 1) {
        const prev = input.charCodeAt(chunkEnd - 1);
        if (prev >= 0xd800 && prev <= 0xdbff) {
          chunkEnd--;
        }
      }
      const chunkStr = input.slice(chunkStart, chunkEnd);
      let pos = 0;
      while (pos < chunkStr.length && !stopped) {
        const nl = chunkStr.indexOf('\n', pos);
        if (nl === -1) {
          const segBytes = utf8ByteLengthSlice(chunkStr, pos, chunkStr.length);
          addBudgetBytes(segBytes);
          currentLineBytes += segBytes;
          if (currentLineBytes > maxLineBytes) {
            throw new FeedLimitError(`Single JSONL line exceeds ${maxLineBytes} UTF-8 byte limit`);
          }
          if (!boundsOnly && pos < chunkStr.length) {
            pendingStrChunks.push(pos === 0 ? chunkStr : chunkStr.slice(pos));
          }
          pos = chunkStr.length;
        } else {
          const segBytes = utf8ByteLengthSlice(chunkStr, pos, nl);
          addBudgetBytes(segBytes + 1);
          currentLineBytes += segBytes;
          if (currentLineBytes > maxLineBytes) {
            throw new FeedLimitError(`Single JSONL line exceeds ${maxLineBytes} UTF-8 byte limit`);
          }
          emitStringLine(boundsOnly ? '' : chunkStr.slice(pos, nl));
          currentLineBytes = 0;
          pendingStrChunks = [];
          pos = nl + 1;
        }
      }
      chunkStart = chunkEnd;
    }

    if (!stopped && currentLineBytes > 0 && !boundsOnly) {
      emitStringLine('');
    }
    return;
  }

  let pendingChunks: Uint8Array[] = [];
  let pendingBytes = 0;
  let stopped = false;

  const emitPendingSegment = (tailSeg: Uint8Array) => {
    const totalLen = pendingBytes + tailSeg.byteLength;
    if (totalLen > maxLineBytes) {
      throw new FeedLimitError(`Single JSONL line exceeds ${maxLineBytes} UTF-8 byte limit`);
    }
    if (boundsOnly || totalLen === 0) {
      pendingChunks = [];
      pendingBytes = 0;
      return;
    }
    let decodedLine: string;
    if (pendingChunks.length === 0) {
      decodedLine = decoder!.decode(tailSeg).trim();
    } else {
      const merged = new Uint8Array(totalLen);
      let off = 0;
      for (const c of pendingChunks) {
        merged.set(c, off);
        off += c.byteLength;
      }
      if (tailSeg.byteLength > 0) merged.set(tailSeg, off);
      pendingChunks = [];
      pendingBytes = 0;
      decodedLine = decoder!.decode(merged).trim();
    }
    if (decodedLine && onLine(decodedLine) === false) {
      stopped = true;
    }
  };

  // Single linear O(n) pass per incoming chunk using byte 0x0A scan (safe for UTF-8)
  const consumeChunk = (blk: Uint8Array, isFinal: boolean) => {
    if (stopped) return;
    let pos = 0;
    while (pos < blk.byteLength && !stopped) {
      const nl = blk.indexOf(0x0a, pos);
      if (nl === -1) {
        const rem = blk.subarray(pos);
        if (pendingBytes + rem.byteLength > maxLineBytes) {
          throw new FeedLimitError(`Single JSONL line exceeds ${maxLineBytes} UTF-8 byte limit`);
        }
        if (rem.byteLength > 0) {
          if (!boundsOnly) pendingChunks.push(rem.slice());
          pendingBytes += rem.byteLength;
        }
        break;
      }
      emitPendingSegment(blk.subarray(pos, nl));
      pos = nl + 1;
    }
    if (isFinal && !stopped && pendingBytes > 0) {
      emitPendingSegment(new Uint8Array(0));
    }
  };

  const CHUNK = 256 * 1024;
  if (!isZstd(input)) {
    for (let offset = 0; offset < input.byteLength && !stopped; offset += CHUNK) {
      const end = Math.min(input.byteLength, offset + CHUNK);
      const slice = input.subarray(offset, end);
      budget.usedBytes += slice.byteLength;
      if (budget.usedBytes > budget.maxBytes) {
        throw new FeedLimitError(`Decoded telemetry exceeds ${budget.maxBytes} byte cumulative limit`);
      }
      consumeChunk(slice, end === input.byteLength);
    }
    return;
  }

  const dec = new Decompress((blk, final) => {
    if (stopped) return;
    budget.usedBytes += blk.byteLength;
    if (budget.usedBytes > budget.maxBytes) {
      throw new FeedLimitError(`Decoded telemetry exceeds ${budget.maxBytes} byte cumulative limit`);
    }
    consumeChunk(blk, Boolean(final));
  });

  if (input.byteLength === 0) {
    dec.push(input, true);
  } else {
    for (let offset = 0; offset < input.byteLength && !stopped; offset += CHUNK) {
      const end = Math.min(input.byteLength, offset + CHUNK);
      dec.push(input.subarray(offset, end), end === input.byteLength);
    }
  }
  if (!stopped && pendingBytes > 0) {
    emitPendingSegment(new Uint8Array(0));
  }
}

export function forEachDecodedLine(
  input: Uint8Array | string,
  budget: DecodeBudget,
  onLine: (line: string) => boolean | void
): void {
  scanDecodedLinesInternal(input, budget, false, onLine);
}

interface GridGameSessionState {
  targetGameId: string | null;
  targetGameFinished: boolean;
  sawGameFinishedFlag: boolean;
}

type GridSessionStep =
  | { action: 'reset'; game: null }
  | { action: 'skip'; game: null }
  | { action: 'ended'; game: any }
  | { action: 'process'; game: any };

function advanceGridGameSession(
  session: GridGameSessionState,
  ev: any,
  targetGameNumber: number,
  allowPostFinishEvents: boolean
): GridSessionStep {
  const evType: string = ev?.type ?? '';

  if (evType === 'grid-started-feed') {
    session.targetGameId = null;
    session.targetGameFinished = false;
    session.sawGameFinishedFlag = false;
    return { action: 'reset', game: null };
  }

  if (typeof ev?.action === 'string' && ev.action.startsWith('!')) {
    if (evType === 'series-!started-game' && (!session.targetGameId || String(ev.target?.id ?? '') === session.targetGameId)) {
      session.targetGameId = null;
      session.targetGameFinished = false;
      session.sawGameFinishedFlag = false;
      return { action: 'reset', game: null };
    }
    return { action: 'skip', game: null };
  }

  const games: any[] = Array.isArray(ev?.seriesState?.games) ? ev.seriesState.games : [];
  if (evType === 'series-ended-game' && session.targetGameId && String(ev.target?.id ?? '') === session.targetGameId) {
    session.targetGameFinished = true;
    session.sawGameFinishedFlag = true;
    const endedGame = games.find((x) => String(x?.id ?? '') === session.targetGameId) ?? null;
    return { action: 'ended', game: endedGame };
  }

  if (session.targetGameFinished) {
    return { action: 'skip', game: null };
  }

  const deltaGames: any[] = Array.isArray(ev?.seriesStateDelta?.games) ? ev.seriesStateDelta.games : [];
  let game: any = null;
  if (session.targetGameId) {
    if (deltaGames.length > 0 && !deltaGames.some((dg) => String(dg?.id ?? '') === session.targetGameId)) {
      return { action: 'skip', game: null };
    }
    game = games.find((x) => String(x?.id ?? '') === session.targetGameId) ?? null;
  } else {
    const hasExplicitSeq = games.some(
      (x) => x && x.sequenceNumber !== undefined && x.sequenceNumber !== null
    );
    const candidate =
      games.find((x) => x && x.sequenceNumber === targetGameNumber) ??
      (!hasExplicitSeq && games.length >= targetGameNumber ? games[targetGameNumber - 1] : null);
    if (
      candidate?.id &&
      deltaGames.length > 0 &&
      !deltaGames.some((dg) => String(dg?.id ?? '') === String(candidate.id))
    ) {
      return { action: 'skip', game: null };
    }
    game = candidate;
    if (game?.id) session.targetGameId = String(game.id);
  }

  if (game?.finished === true || session.sawGameFinishedFlag) {
    session.sawGameFinishedFlag = true;
    if (!allowPostFinishEvents || (evType !== 'team-won-round' && evType !== 'game-ended-round')) {
      session.targetGameFinished = true;
      return { action: 'ended', game };
    }
  }

  return { action: 'process', game };
}

function iterateValidGridEnvelopes(
  input: Uint8Array | string,
  budget: DecodeBudget,
  onEnvelope: (env: Record<string, any>, epochMs: number) => boolean | void
): void {
  forEachDecodedLine(input, budget, (line) => {
    let env: any;
    try {
      env = JSON.parse(line);
    } catch {
      return;
    }
    if (!env || typeof env !== 'object' || Array.isArray(env)) return;
    const epochMs = Date.parse(typeof env.occurredAt === 'string' ? env.occurredAt : '');
    if (Number.isNaN(epochMs)) return;
    if (env.events !== undefined && !Array.isArray(env.events)) return;
    for (const ev of env.events ?? []) {
      if (ev && typeof ev === 'object') {
        if (ev.seriesState?.games !== undefined && !Array.isArray(ev.seriesState.games)) return;
        if (ev.seriesStateDelta?.games !== undefined && !Array.isArray(ev.seriesStateDelta.games)) return;
        for (const g of ev.seriesState?.games ?? []) {
          if (g && typeof g === 'object') {
            if (g.teams !== undefined && !Array.isArray(g.teams)) return;
            for (const t of g.teams ?? []) {
              if (t && typeof t === 'object' && t.players !== undefined && !Array.isArray(t.players)) {
                return;
              }
            }
          }
        }
      }
    }
    return onEnvelope(env, epochMs);
  });
}

export function peekGridMapId(
  input: Uint8Array | string,
  gameNumber = 1,
  maxPeekBytes = DEFAULT_MAX_DECODED_BYTES,
  sharedBudget?: DecodeBudget
): MapId | null {
  let detected: MapId | null = null;
  const session: GridGameSessionState = {
    targetGameId: null,
    targetGameFinished: false,
    sawGameFinishedFlag: false,
  };
  const budget: DecodeBudget = sharedBudget ?? {
    usedBytes: 0,
    maxBytes: maxPeekBytes,
    maxLineBytes: DEFAULT_MAX_LINE_BYTES,
  };
  try {
    iterateValidGridEnvelopes(input, budget, (env) => {
      for (const ev of env.events ?? []) {
        const step = advanceGridGameSession(session, ev, gameNumber, true);
        if (step.action === 'reset') {
          detected = null;
          continue;
        }
        if (step.action === 'skip' || step.action === 'ended') continue;
        if (step.game?.map?.name) {
          detected = normalizeMapId(step.game.map.name);
        }
      }
      return true;
    });
  } catch (err) {
    if (err instanceof FeedLimitError) throw err;
    return detected;
  }
  return detected;
}

export function classifyJsonlFeedBytes(
  input: Uint8Array,
  maxScanBytes = DEFAULT_MAX_DECODED_BYTES,
  sharedBudget?: DecodeBudget
): 'official' | 'compact' {
  let detected: 'official' | 'compact' = 'compact';
  const budget: DecodeBudget = sharedBudget ?? {
    usedBytes: 0,
    maxBytes: maxScanBytes,
    maxLineBytes: DEFAULT_MAX_LINE_BYTES,
  };
  try {
    forEachDecodedLine(
      input,
      budget,
      (line) => {
        try {
          const parsed = JSON.parse(line);
          if (parsed && typeof parsed === 'object') {
            if (
              Array.isArray(parsed.events) ||
              (typeof parsed.occurredAt === 'string' && ('seriesState' in parsed || 'seriesStateDelta' in parsed))
            ) {
              detected = 'official';
              return false;
            }
            if ('rounds' in parsed || 'type' in parsed) {
              detected = 'compact';
              return false;
            }
          }
        } catch {
          // Keep scanning past malformed lines just like parseGridInput
        }
        return true;
      }
    );
  } catch (err) {
    if (err instanceof FeedLimitError) throw err;
    return detected;
  }
  return detected;
}

export function decodeFeedText(
  input: Uint8Array | string,
  maxDecodedBytes = DEFAULT_MAX_DECODED_BYTES
): string {
  if (typeof input === 'string') {
    const rawLen = utf8ByteLengthSlice(input, 0, input.length);
    if (rawLen > maxDecodedBytes) {
      throw new FeedLimitError(`Decoded telemetry exceeds ${maxDecodedBytes} byte limit`);
    }
    return input;
  }
  if (!isZstd(input)) {
    if (input.byteLength > maxDecodedBytes) {
      throw new FeedLimitError(`Decoded telemetry exceeds ${maxDecodedBytes} byte limit`);
    }
    return new TextDecoder('utf-8').decode(input);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  const dec = new Decompress((blk) => {
    total += blk.byteLength;
    if (total > maxDecodedBytes) {
      throw new FeedLimitError(`Decoded telemetry exceeds ${maxDecodedBytes} byte limit`);
    }
    if (blk.byteLength > 0) chunks.push(blk.slice());
  });
  const CHUNK = 256 * 1024;
  for (let offset = 0; offset < input.byteLength; offset += CHUNK) {
    const end = Math.min(input.byteLength, offset + CHUNK);
    dec.push(input.subarray(offset, end), end === input.byteLength);
  }
  const decoder = new TextDecoder('utf-8');
  let out = '';
  for (let i = 0; i < chunks.length; i++) {
    out += decoder.decode(chunks[i], { stream: i < chunks.length - 1 });
    chunks[i] = new Uint8Array(0);
  }
  out += decoder.decode();
  return out;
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
  /** True when ability travels straight along LOS and stops at solid walls */
  directLos: boolean;
  /** Explicit boolean marking info/recon casts permitted to reveal opponent locations in Team POV */
  revealsLocation: boolean;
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
  'stars',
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
  'boom-bot',
]);

const SMOKE_IDS = new Set([
  'dark-cover',
  'sky-smoke',
  'cloudburst',
  'toxic-screen',
  'vipers-pit',
  'nebula',
  'nebula-dissipate',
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
  'nova-pulse',
  'gravity-well',
  'relay-bolt',
  'undercut',
  'regrowth',
  'healing-orb',
]);

const ULTIMATE_IDS = new Set([
  'orbital-strike',
  'armageddon',
  'hunters-fury',
  'showstopper',
  'nightfall',
  'rolling-thunder',
  'steel-garden',
  'annihilation',
  'dimensional-drift',
  'from-the-shadows',
  'null-cmd',
  'kill-contract',
  'resurrection',
  'cosmic-divide',
]);

const WALL_IDS = new Set(['shear', 'barrier-mesh', 'barrier-orb', 'toxic-screen', 'high-tide', 'blaze', 'fast-lane']);

const DIRECT_LOS_IDS = new Set([
  'shear',
  'trapwire',
  'spycam',
  'alarmbot',
  'turret',
  'sonic-sensor',
  'trademark',
  'barrier-mesh',
  'barrier-orb',
  'recon-bolt',
  'zero/point',
  'zero-point',
  'paranoia',
  'flash/drive',
  'flash-drive',
  'blindside',
  'curveball',
  'guiding-light',
]);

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
  'headhunter',
]);

export function canonicalizeAbilityId(abilityIdRaw: string): string {
  return (abilityIdRaw || '')
    .toLowerCase()
    .trim()
    .replace(/['’]/g, '')
    .replace(/\//g, '-')
    .replace(/\s+/g, '-');
}

export function classifyGridAbility(
  abilityIdRaw: string,
  slot?: string
): AbilityMeta {
  const id = canonicalizeAbilityId(abilityIdRaw);
  const isUlt = slot === 'ULTIMATE';
  const directLos = DIRECT_LOS_IDS.has(id);

  if (PLACEABLE_IDS.has(id)) {
    const isWall = WALL_IDS.has(id);
    return {
      type: isWall ? 'wall' : id === 'cyber-cage' || id === 'poison-cloud' || id === 'stars' ? 'smoke' : 'molly',
      category: 'placeable',
      duration: isWall ? 16 : 12,
      radius: isWall ? 0.042 : 0.032,
      projMeters: id === 'shear' || id === 'trapwire' || id === 'alarmbot' || id === 'turret' || id === 'sonic-sensor' ? 4.5 : 8.5,
      directLos,
      revealsLocation: false,
    };
  }
  if (RECON_IDS.has(id)) {
    return {
      type: 'recon',
      category: isUlt ? 'ultimate' : 'recon',
      duration: 5.5,
      radius: 0.055,
      projMeters: 16,
      directLos,
      revealsLocation: true,
    };
  }
  if (SMOKE_IDS.has(id)) {
    return {
      type: WALL_IDS.has(id) ? 'wall' : 'smoke',
      category: id === 'vipers-pit' ? 'smoke' : isUlt ? 'ultimate' : 'smoke',
      duration: 15,
      radius: 0.052,
      projMeters: id === 'cloudburst' ? 10 : 18,
      directLos: false,
      revealsLocation: false,
    };
  }
  if (FLASH_IDS.has(id)) {
    return {
      type: 'flash',
      category: 'flash',
      duration: 2.2,
      radius: 0.034,
      projMeters: 12,
      directLos,
      revealsLocation: false,
    };
  }
  if (STALL_IDS.has(id)) {
    return {
      type: 'molly',
      category: isUlt ? 'ultimate' : 'stall',
      duration: 5.0,
      radius: 0.044,
      projMeters: 15,
      directLos: false,
      revealsLocation: false,
    };
  }
  if (ULTIMATE_IDS.has(id)) {
    return {
      type: 'molly',
      category: 'ultimate',
      duration: 7.0,
      radius: 0.05,
      projMeters: 12,
      directLos: false,
      revealsLocation: false,
    };
  }
  if (MOVEMENT_IDS.has(id)) {
    return {
      type: 'flash',
      category: isUlt ? 'ultimate' : 'movement',
      duration: 1.8,
      radius: 0.024,
      projMeters: 3.5,
      directLos: false,
      revealsLocation: false,
    };
  }
  return {
    type: 'molly',
    category: 'unknown',
    duration: isUlt ? 6.0 : 4.0,
    radius: 0.036,
    projMeters: 10,
    directLos: false,
    revealsLocation: false,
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
  byTuple: Map<string, Map<string, Map<string, SupplementRecord>>>;
}

function lookupSupplement(
  index: ParsedSupplementIndex,
  seriesId: string,
  gameId: string,
  eventId: string
): SupplementRecord | undefined {
  return index.byTuple.get(seriesId)?.get(gameId)?.get(eventId);
}

function parseSupplementIndex(
  input: Uint8Array | string | null | undefined,
  budget: DecodeBudget,
  maxEntries = DEFAULT_MAX_SUPPLEMENT_ENTRIES
): ParsedSupplementIndex {
  const byTuple = new Map<string, Map<string, Map<string, SupplementRecord>>>();
  let entryCount = 0;

  if (!input) {
    return { byTuple };
  }

  forEachDecodedLine(input, budget, (line) => {
    try {
      const rec = JSON.parse(line) as SupplementRecord;
      const sid = rec.series_id !== undefined && rec.series_id !== null ? String(rec.series_id).trim() : '';
      const gid = rec.game_id !== undefined && rec.game_id !== null ? String(rec.game_id).trim() : '';
      const eid = rec.grid_event_id !== undefined && rec.grid_event_id !== null ? String(rec.grid_event_id).trim() : '';
      if (sid && gid && eid) {
        let byGame = byTuple.get(sid);
        if (!byGame) {
          byGame = new Map();
          byTuple.set(sid, byGame);
        }
        let byEv = byGame.get(gid);
        if (!byEv) {
          byEv = new Map();
          byGame.set(gid, byEv);
        }
        if (!byEv.has(eid)) {
          entryCount++;
          if (entryCount > maxEntries) {
            throw new FeedLimitError(`Supplement index exceeds ${maxEntries} entry limit`);
          }
        }
        byEv.set(eid, rec);
      }
    } catch (err) {
      if (err instanceof FeedLimitError) throw err;
      // skip malformed line
    }
  });

  return { byTuple };
}

function extractSupplementPose(rec: SupplementRecord): {
  pos?: { x: number; y: number; z?: number };
  view?: { x: number; y: number; z?: number };
  velocity?: { x: number; y: number; z?: number };
  quality: SupplementQuality;
} {
  const quality: SupplementQuality = rec.quality ?? 'ok';
  const sanitizeFrame = (frame?: {
    position?: { x?: unknown; y?: unknown; z?: unknown };
    view?: { x?: unknown; y?: unknown; z?: unknown };
    velocity?: { x?: unknown; y?: unknown; z?: unknown };
  } | null) => {
    if (!frame) return { pos: undefined, view: undefined, velocity: undefined };
    const pos =
      frame.position && isFiniteNum(frame.position.x) && isFiniteNum(frame.position.y)
        ? {
            x: frame.position.x,
            y: frame.position.y,
            z: isFiniteNum(frame.position.z) ? frame.position.z : undefined,
          }
        : undefined;
    const view =
      frame.view && isFiniteNum(frame.view.x) && isFiniteNum(frame.view.y)
        ? {
            x: frame.view.x,
            y: frame.view.y,
            z: isFiniteNum(frame.view.z) ? frame.view.z : undefined,
          }
        : undefined;
    const velocity =
      frame.velocity && isFiniteNum(frame.velocity.x) && isFiniteNum(frame.velocity.y)
        ? {
            x: frame.velocity.x,
            y: frame.velocity.y,
            z: isFiniteNum(frame.velocity.z) ? frame.velocity.z : undefined,
          }
        : undefined;
    return { pos, view, velocity };
  };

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
      ...sanitizeFrame(chosen),
      quality,
    };
  }
  const interpSanitized = sanitizeFrame(rec.interpolated);
  const fb = rec.frame_before;
  const fa = rec.frame_after;
  const closest =
    fb && fa
      ? Math.abs(fb.offset_ms) <= Math.abs(fa.offset_ms)
        ? fb
        : fa
      : fb ?? fa ?? null;
  const alt = closest === fb ? fa : fb;
  const fallbackPrimary = sanitizeFrame(closest);
  const fallbackSecondary = sanitizeFrame(alt);
  return {
    pos: interpSanitized.pos ?? fallbackPrimary.pos ?? fallbackSecondary.pos,
    view: interpSanitized.view ?? fallbackPrimary.view ?? fallbackSecondary.view,
    velocity: interpSanitized.velocity ?? fallbackPrimary.velocity ?? fallbackSecondary.velocity,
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
  hasValidPos: boolean;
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

interface ScorePair {
  c9: number;
  opp: number;
}

type TickCaptureMode = 'clock' | 'event' | 'force';

interface BufferedTick {
  epochMs: number;
  mode: TickCaptureMode;
  preBarrier: boolean;
  players: PlayerSample[];
}

interface BufferedRoundItem<T> {
  epochMs: number;
  data: T;
  supMatch?: boolean;
  supPose?: boolean;
  sup3D?: boolean;
  supGapMs?: number;
}

interface RoundBuilder {
  roundNumber: number;
  startEpochMs: number;
  freezeEndEpochMs: number | null;
  endEpochMs: number;
  winObservedEpochMs: number | null;
  lastEventEpochMs: number;
  eventCount: number;
  c9Side: 'ATK' | 'DEF';
  winner: TeamId | null;
  completed: boolean;
  winReason: RoundData['winReason'];
  winScoreCandidate: ScorePair | null;
  endScoreCandidate: ScorePair | null;
  c9LoadoutValue: number;
  oppLoadoutValue: number;
  bufferedTicks: BufferedTick[];
  bufferedAbilities: Array<BufferedRoundItem<AbilityEvent>>;
  bufferedKills: Array<BufferedRoundItem<KillEvent>>;
  bufferedSpikeEvents: Array<BufferedRoundItem<SpikeEvent>>;
  bufferedOrbCaptures: Array<BufferedRoundItem<OrbCaptureEvent>>;
  bufferedDefuseAttempts: Array<BufferedRoundItem<DefuseAttemptEvent>>;
  bufferedDamageEvents: Array<BufferedRoundItem<DamageEvent>>;
  targetSite?: 'A' | 'B' | 'C';
  lastHitHeadByVictim: Map<string, { epochMs: number; headshot: boolean }>;
  gameplayClosed?: boolean;
  clockDeltasMs: number[];
}

interface NormalizedRoundSummary {
  durationSec: number;
  ticks: TelemetryTick[];
  kills: KillEvent[];
  spikeEvents: SpikeEvent[];
  defuseAttempts: DefuseAttemptEvent[];
}

function buildPhasesForRealRound(r: NormalizedRoundSummary): TacticalPhase[] {
  const dur = Math.max(10, r.durationSec);
  const plant = r.spikeEvents.find((s) => s.type === 'planted');
  const firstKill = r.kills[0];
  const phases: TacticalPhase[] = [];

  if (plant) {
    const tDefaultEnd = Math.max(
      0,
      Math.min(plant.t, Math.min(plant.t * 0.55, Math.max(12, (firstKill?.t ?? 20) - 2)))
    );
    const tExecStart = Math.max(tDefaultEnd, Math.min(plant.t, plant.t - 12));
    if (tDefaultEnd > 0.05) {
      phases.push({
        startSec: 0,
        endSec: tDefaultEnd,
        code: 'DEFAULT',
        labelEn: 'Default & Setup',
        labelZh: '默认阵型与部署',
        retrospective: true,
      });
    }
    if (tExecStart > tDefaultEnd + 1) {
      phases.push({
        startSec: tDefaultEnd,
        endSec: tExecStart,
        code: 'CONTROL',
        labelEn: 'Map Control & Pressure',
        labelZh: '中路/边路控图拉扯',
        retrospective: true,
      });
    }
    if (plant.t > tExecStart + 0.05) {
      phases.push({
        startSec: tExecStart,
        endSec: plant.t,
        code: 'EXECUTE',
        labelEn: 'Site Execute & Entry',
        labelZh: '进攻部署与进点',
        retrospective: true,
      });
    }
    const retakeStart = Math.max(plant.t, Math.min(dur, plant.t + 12));
    if (retakeStart > plant.t + 0.05) {
      phases.push({
        startSec: plant.t,
        endSec: retakeStart,
        code: 'POST_PLANT',
        labelEn: `${plant.site}-Site Post-Plant`,
        labelZh: `${plant.site} 点守包博弈`,
        retrospective: true,
      });
    }
    if (dur > retakeStart + 1) {
      phases.push({
        startSec: retakeStart,
        endSec: dur,
        code: 'RETAKE',
        labelEn: 'Retake & Defuse Clash',
        labelZh: '回防清点与拆包博弈',
        retrospective: true,
      });
    }
  } else {
    const tContact = Math.max(0, Math.min(dur, Math.min(dur * 0.45, Math.max(10, firstKill?.t ?? 18))));
    if (tContact > 0.05) {
      phases.push({
        startSec: 0,
        endSec: tContact,
        code: 'DEFAULT',
        labelEn: 'Default & Setup',
        labelZh: '默认阵型与部署',
        retrospective: true,
      });
    }
    if (dur > tContact + 0.05) {
      phases.push({
        startSec: tContact,
        endSec: dur,
        code: 'EXECUTE',
        labelEn: 'Mid-Round Skirmish',
        labelZh: '中期交火与转点博弈',
        retrospective: true,
      });
    }
  }
  return phases;
}

function buildPlaybookTag(r: NormalizedRoundSummary, mapId: MapId): { en: string; zh: string } {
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
  const maxRosterPlayers = options.maxRosterPlayers ?? DEFAULT_MAX_ROSTER_PLAYERS;
  const maxTotalPlayerSamples = options.maxTotalPlayerSamples ?? DEFAULT_MAX_PLAYER_SAMPLES;
  const maxSupplementEntries = options.maxSupplementEntries ?? DEFAULT_MAX_SUPPLEMENT_ENTRIES;
  const maxRounds = options.maxRounds ?? DEFAULT_MAX_ROUNDS;
  const maxEventsPerRound = options.maxEventsPerRound ?? DEFAULT_MAX_EVENTS_PER_ROUND;
  const budget: DecodeBudget = options.sharedBudget ?? {
    usedBytes: 0,
    maxBytes: options.maxDecodedBytes ?? DEFAULT_MAX_DECODED_BYTES,
    maxLineBytes: options.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES,
  };
  const supplement = parseSupplementIndex(options.supplementInput, budget, maxSupplementEntries);

  // Stateful tracking across the feed session
  let seriesId = 'unknown';
  const session: GridGameSessionState = {
    targetGameId: null,
    targetGameFinished: false,
    sawGameFinishedFlag: false,
  };
  let mapId: MapId = 'ascent';
  let c9TeamId: string | null = null;
  let oppTeamId: string | null = null;
  let c9TeamName = 'Cloud9';
  let oppTeamName = 'Opponent';
  let terminalBoardScore = null as ScorePair | null;
  let totalPlayerSamples = 0;

  const playersById = new Map<string, TrackedPlayer>();
  const teamSideById = new Map<string, 'ATK' | 'DEF'>();

  const rounds: RoundBuilder[] = [];
  let activeRound: RoundBuilder | null = null;
  let lastClockTickEpochMs = 0;
  let lastAnyUnforcedTickEpochMs = 0;
  let lastSourceSampleMs = 0;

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
    }
  };

  const freshTeamScore = (g: any, tid: string | null): number | null => {
    if (!g?.teams || !tid) return null;
    const entry = g.teams.find((t: any) => String(t.id) === tid);
    return isFiniteNum(entry?.score) ? entry.score : null;
  };

  const tryMapKnownTeamId = (tid: string | undefined): TeamId | null => {
    if (!tid) return null;
    const s = String(tid);
    if (c9TeamId && s === c9TeamId) return 'C9';
    if (oppTeamId && s === oppTeamId) return 'OPP';
    return null;
  };

  const mapTeamId = (tid: string | undefined): TeamId => {
    return tryMapKnownTeamId(tid) ?? 'OPP';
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
        if (!existing && playersById.size >= maxRosterPlayers) {
          throw new FeedLimitError(`Roster player count exceeds ${maxRosterPlayers} player limit`);
        }
        const agentName = titleCase(p.character?.name || p.character?.id || existing?.agent || 'Omen');
        const hasPos = Boolean(p.position && isFiniteNum(p.position.x) && isFiniteNum(p.position.y));
        const wx = hasPos ? p.position.x : existing?.worldX ?? 0;
        const wy = hasPos ? p.position.y : existing?.worldY ?? 0;
        const uv = hasPos ? worldToMinimap(mapId, wx, wy) : { x: existing?.u ?? 0.5, y: existing?.v ?? 0.5 };

        let aimRad = existing?.aimRad ?? 0;
        if (existing?.hasValidPos && hasPos) {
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
          hasValidPos: Boolean(existing?.hasValidPos || hasPos),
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

  const captureTick = (round: RoundBuilder, epochMs: number, mode: TickCaptureMode = 'event') => {
    if (playersById.size === 0) return;
    const preBarrier = round.freezeEndEpochMs === null && mode !== 'force';
    // Preserve regular 200ms (5Hz) clock samples regardless of earlier incidental event/damage ticks.
    if (mode === 'clock') {
      if (round.bufferedTicks.length > 0 && lastClockTickEpochMs > 0 && epochMs - lastClockTickEpochMs < 140) {
        return;
      }
      lastClockTickEpochMs = epochMs;
      lastAnyUnforcedTickEpochMs = epochMs;
    } else if (mode === 'event') {
      if (
        round.bufferedTicks.length > 0 &&
        lastAnyUnforcedTickEpochMs > 0 &&
        epochMs - lastAnyUnforcedTickEpochMs < 140
      ) {
        return;
      }
      lastAnyUnforcedTickEpochMs = epochMs;
    }

    totalPlayerSamples += playersById.size;
    if (totalPlayerSamples > maxTotalPlayerSamples) {
      throw new FeedLimitError(`Parsed telemetry exceeds ${maxTotalPlayerSamples} player-sample limit`);
    }

    const players: PlayerSample[] = [];
    for (const p of playersById.values()) {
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
        speedMps: 0,
        staminaMode: 'still',
        money: p.money,
        loadoutValue: p.loadoutValue,
        netWorth: p.netWorth,
        hasOperator: p.hasOperator,
        hasOdin: p.hasOdin,
        ultReady: p.ultReady,
        abilityCharges: p.abilityCharges,
      });
    }

    if (epochMs > round.lastEventEpochMs) round.lastEventEpochMs = epochMs;
    const prevBuf = round.bufferedTicks[round.bufferedTicks.length - 1];
    const tickEntry: BufferedTick = { epochMs, mode, preBarrier, players };

    // Protect all forced transitions & distinct timestamps; only coalesce tight incidental events or same-ms unforced clock upgrades
    const canCoalesce =
      Boolean(prevBuf) &&
      prevBuf.preBarrier === preBarrier &&
      prevBuf.mode !== 'force' &&
      mode !== 'force' &&
      ((prevBuf.mode === 'event' && mode === 'event' && Math.abs(prevBuf.epochMs - epochMs) < 5) ||
        (mode === 'clock' && prevBuf.epochMs === epochMs));

    if (prevBuf && canCoalesce) {
      round.bufferedTicks[round.bufferedTicks.length - 1] = tickEntry;
    } else {
      round.bufferedTicks.push(tickEntry);
    }
  };

  const resetParserState = (preserveSeriesId?: string) => {
    rounds.length = 0;
    activeRound = null;
    seriesId = preserveSeriesId || 'unknown';
    session.targetGameId = null;
    session.targetGameFinished = false;
    session.sawGameFinishedFlag = false;
    mapId = 'ascent';
    c9TeamId = null;
    oppTeamId = null;
    c9TeamName = 'Cloud9';
    oppTeamName = 'Opponent';
    terminalBoardScore = null;
    lastClockTickEpochMs = 0;
    lastAnyUnforcedTickEpochMs = 0;
    lastSourceSampleMs = 0;
    totalPlayerSamples = 0;
    playersById.clear();
    teamSideById.clear();
  };

  const maybeRecordTerminalBoardScore = (gameObj: any) => {
    if (!gameObj) return;
    const c9S = freshTeamScore(gameObj, c9TeamId);
    const oppS = freshTeamScore(gameObj, oppTeamId);
    if (
      c9S !== null &&
      oppS !== null &&
      Number.isInteger(c9S) &&
      Number.isInteger(oppS) &&
      c9S >= 0 &&
      oppS >= 0 &&
      c9S + oppS > 0
    ) {
      terminalBoardScore = { c9: c9S, opp: oppS };
    }
  };

  // Stream line by line within cumulative decoded-byte budget
  iterateValidGridEnvelopes(feedInput, budget, (env, epochMs) => {
    const envSeriesId = env.seriesId ? String(env.seriesId) : undefined;
    if (envSeriesId) seriesId = envSeriesId;

    for (const ev of env.events ?? []) {
      if (!ev || typeof ev !== 'object') continue;
      const evType: string = ev.type ?? '';
      const step = advanceGridGameSession(session, ev, targetGameNumber, true);
      if (step.action === 'reset') {
        resetParserState(
          envSeriesId ??
            (evType === 'series-!started-game' && seriesId !== 'unknown' ? seriesId : undefined)
        );
        continue;
      }
      if (step.action === 'skip') continue;
      if (step.action === 'ended') {
        maybeRecordTerminalBoardScore(step.game);
        continue;
      }

      const game = step.game;
      if (session.sawGameFinishedFlag) {
        maybeRecordTerminalBoardScore(game);
      }

      if (!game) continue;
      if (game.map?.name) {
        mapId = normalizeMapId(game.map.name);
      }

      syncPlayersFromGame(game, epochMs);

      if (evType === 'game-started-round') {
        if (rounds.length >= maxRounds) {
          throw new FeedLimitError(`Parsed round count exceeds ${maxRounds} round limit`);
        }
        lastClockTickEpochMs = 0;
        lastAnyUnforcedTickEpochMs = 0;
        lastSourceSampleMs = 0;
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
          winObservedEpochMs: null,
          lastEventEpochMs: epochMs,
          eventCount: 0,
          c9Side,
          winner: null,
          completed: false,
          winReason: 'elimination',
          winScoreCandidate: null,
          endScoreCandidate: null,
          c9LoadoutValue: 0,
          oppLoadoutValue: 0,
          bufferedTicks: [],
          bufferedAbilities: [],
          bufferedKills: [],
          bufferedSpikeEvents: [],
          bufferedOrbCaptures: [],
          bufferedDefuseAttempts: [],
          bufferedDamageEvents: [],
          lastHitHeadByVictim: new Map(),
          gameplayClosed: false,
          clockDeltasMs: [],
        };
        rounds.push(activeRound);
        continue;
      }

      if (!activeRound) continue;
      if (
        activeRound.gameplayClosed &&
        evType !== 'team-won-round' &&
        evType !== 'game-ended-round' &&
        evType !== 'series-ended-game'
      ) {
        continue;
      }
      activeRound.eventCount++;
      if (activeRound.eventCount > maxEventsPerRound) {
        throw new FeedLimitError(`Round event count exceeds ${maxEventsPerRound} limit`);
      }

      if (evType === 'round-ended-freezetime') {
        if (activeRound.freezeEndEpochMs !== null) {
          continue;
        }
        activeRound.freezeEndEpochMs = epochMs;
        // Discard buy-phase clock/incidental samples now that barrier drop establishes exact live origin
        activeRound.bufferedTicks = activeRound.bufferedTicks.filter(
          (bt) => !bt.preBarrier || bt.mode === 'force'
        );
        lastClockTickEpochMs = 0;
        lastAnyUnforcedTickEpochMs = 0;
        if (epochMs > activeRound.lastEventEpochMs) activeRound.lastEventEpochMs = epochMs;
        // Snapshot team loadout values right as the buy phase closes
        let c9Val = 0;
        let oppVal = 0;
        for (const p of playersById.values()) {
          if (p.team === 'C9') c9Val += p.loadoutValue || p.netWorth || 800;
          else oppVal += p.loadoutValue || p.netWorth || 800;
        }
        activeRound.c9LoadoutValue = c9Val;
        activeRound.oppLoadoutValue = oppVal;
        captureTick(activeRound, epochMs, 'force');
        continue;
      }

      if (evType === 'player-used-ability') {
        const pid = String(ev.actor?.id ?? '');
        const player = playersById.get(pid);
        const evIdStr = ev.id !== undefined && ev.id !== null ? String(ev.id).trim() : '';
        const supRec =
          seriesId !== 'unknown' && session.targetGameId && evIdStr
            ? lookupSupplement(supplement, seriesId, session.targetGameId, evIdStr)
            : undefined;
        let supGapMs: number | undefined;
        if (
          supRec &&
          supRec.frame_before &&
          supRec.frame_after &&
          isFiniteNum(supRec.frame_before.offset_ms) &&
          isFiniteNum(supRec.frame_after.offset_ms)
        ) {
          const dt = supRec.frame_after.offset_ms - supRec.frame_before.offset_ms;
          if (dt > 50 && dt < 2500) supGapMs = dt;
        }
        const supPose = supRec ? extractSupplementPose(supRec) : null;
        const abilityRaw: string =
          ev.target?.id ||
          supRec?.ability ||
          ev.actor?.stateDelta?.game?.abilities?.[0]?.id ||
          ev.actor?.state?.game?.abilities?.[0]?.id ||
          'ability';
        const canonicalAbilityId = canonicalizeAbilityId(abilityRaw);

        const evPos = ev.actor?.state?.game?.position;
        const hasValidEvPos = Boolean(evPos && isFiniteNum(evPos.x) && isFiniteNum(evPos.y));
        const hasCastCoords = Boolean(supPose?.pos || hasValidEvPos || player?.hasValidPos);
        const castWx = supPose?.pos?.x ?? (hasValidEvPos ? evPos.x : player?.hasValidPos ? player.worldX : 0);
        const castWy = supPose?.pos?.y ?? (hasValidEvPos ? evPos.y : player?.hasValidPos ? player.worldY : 0);
        let viewX: number | undefined;
        let viewY: number | undefined;
        let viewZ: number | undefined;
        let velocityCmS: number | undefined;

        const hasSupPose = Boolean(supPose?.pos || supPose?.view || supPose?.velocity);
        if (supPose?.view) {
          viewX = supPose.view.x;
          viewY = supPose.view.y;
          viewZ = supPose.view.z;
        }
        if (supPose?.velocity) {
          velocityCmS = Math.hypot(supPose.velocity.x, supPose.velocity.y);
        }

        const hasFlatView = isFiniteNum(viewX) && isFiniteNum(viewY) && Math.hypot(viewX, viewY) > 1e-6;
        const castUV = hasCastCoords ? worldToMinimap(mapId, castWx, castWy) : { x: 0.5, y: 0.5 };
        if (player) {
          if (supPose?.pos || hasValidEvPos) {
            player.worldX = castWx;
            player.worldY = castWy;
            player.u = castUV.x;
            player.v = castUV.y;
            player.hasValidPos = true;
          }
          if (hasFlatView) {
            player.aimRad = worldViewToMinimapAngle(mapId, viewX!, viewY!);
          }
        }

        const meta = classifyGridAbility(canonicalAbilityId, supRec?.slot);
        const has3DView =
          isFiniteNum(viewX) &&
          isFiniteNum(viewY) &&
          isFiniteNum(viewZ) &&
          Math.hypot(viewX, viewY, viewZ) > 1e-6;

        // Project inferred landing point along 3D aim vector ONLY when cast coords & supplement view exist
        let landU = castUV.x;
        let landV = castUV.y;
        let inferredLanding = false;
        let positionPrecision: PositionPrecision = 'cast-only';
        if (hasCastCoords && hasFlatView && meta.projMeters > 0) {
          const flatLen = Math.hypot(viewX!, viewY!);
          if (flatLen > 0.08) {
            // Scale throw distance gently by pitch (looking up throws slightly farther, down lands close)
            const pitchFactor = viewZ !== undefined ? Math.max(0.35, Math.min(1.25, 1 + viewZ * 0.45)) : 1;
            const walkMask = options.getWalkMask ? options.getWalkMask(mapId) : null;
            if (meta.directLos) {
              const aimRad = worldViewToMinimapAngle(mapId, viewX!, viewY!);
              const projNorm = (meta.projMeters * pitchFactor) / Math.max(1, mapSpanMeters(mapId));
              const projected = projectDirectAbilityLanding(walkMask, castUV.x, castUV.y, aimRad, projNorm);
              landU = projected.x;
              landV = projected.y;
              positionPrecision = projected.stopReason === 'wall' ? 'wall-occluded' : 'projected';
            } else {
              const projCm = meta.projMeters * 100 * pitchFactor;
              const landWx = castWx + (viewX! / flatLen) * projCm;
              const landWy = castWy + (viewY! / flatLen) * projCm;
              const landUV = worldToMinimap(mapId, landWx, landWy);
              landU = landUV.x;
              landV = landUV.y;
              positionPrecision = 'projected';
            }
            inferredLanding = true;
          }
        }

        const inFreeze = activeRound.freezeEndEpochMs === null;
        if (!inFreeze && epochMs > activeRound.lastEventEpochMs) {
          activeRound.lastEventEpochMs = epochMs;
        }
        const zone = hasCastCoords ? nearestCallout(mapId, landU, landV) : 'Unknown';

        activeRound.bufferedAbilities.push({
          epochMs,
          supMatch: Boolean(supRec),
          supPose: hasSupPose,
          sup3D: has3DView,
          supGapMs,
          data: {
            id: String(ev.id || `ab-${activeRound.roundNumber}-${activeRound.bufferedAbilities.length}`),
            t: 0,
            duration: meta.duration,
            team: player?.team ?? mapTeamId(ev.actor?.state?.teamId),
            agent: player?.agent ?? 'Unknown',
            playerName: player?.name ?? ev.actor?.state?.name ?? 'Unknown',
            type: meta.type,
            revealsLocation: hasCastCoords && meta.revealsLocation === true,
            x: +landU.toFixed(5),
            y: +landV.toFixed(5),
            radius: hasCastCoords ? meta.radius : 0,
            unlocated: !hasCastCoords || undefined,
            zone,
            abilityId: canonicalAbilityId,
            abilityName: titleCase(abilityRaw),
            slot: supRec?.slot,
            category: meta.category,
            castX: hasCastCoords ? +castUV.x.toFixed(5) : undefined,
            castY: hasCastCoords ? +castUV.y.toFixed(5) : undefined,
            viewX,
            viewY,
            viewZ,
            velocityCmS: velocityCmS !== undefined ? +velocityCmS.toFixed(1) : undefined,
            supplementQuality: supPose?.quality ?? 'grid_only',
            inferredLanding,
            has3DView,
            positionPrecision,
            preRoundSetup: false,
          },
        });

        captureTick(activeRound, epochMs);
        continue;
      }

      if (evType === 'player-damaged-player') {
        if (epochMs > activeRound.lastEventEpochMs) activeRound.lastEventEpochMs = epochMs;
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
        if (attacker && victim) {
          const hitKey = `${aid}\0${vid}`;
          const prevHead = activeRound.lastHitHeadByVictim.get(hitKey);
          if (!prevHead || (epochMs >= prevHead.epochMs)) {
            activeRound.lastHitHeadByVictim.set(hitKey, { epochMs, headshot: hitHead });
          }
          attacker.aimRad = Math.atan2(victim.v - attacker.v, victim.u - attacker.u);
        }
        if (dmg > 0) {
          activeRound.bufferedDamageEvents.push({
            epochMs,
            data: {
              t: 0,
              attacker: attacker?.name ?? ev.actor?.state?.name ?? 'Unknown',
              attackerTeam: attacker?.team ?? mapTeamId(ev.actor?.state?.teamId),
              victim: victim?.name ?? ev.target?.state?.name ?? 'Unknown',
              victimTeam: victim?.team ?? mapTeamId(ev.target?.state?.teamId),
              damage: dmg,
              weapon: titleCase(srcName),
            },
          });
        }
        captureTick(activeRound, epochMs);
        continue;
      }

      if (evType === 'player-killed-player') {
        if (epochMs > activeRound.lastEventEpochMs) activeRound.lastEventEpochMs = epochMs;
        const kid = String(ev.actor?.id ?? '');
        const vid = String(ev.target?.id ?? '');
        const killer = playersById.get(kid);
        const victim = playersById.get(vid);

        const kPos = ev.actor?.state?.game?.position;
        const vPos = ev.target?.state?.game?.position;
        const hasValidKPos = Boolean(kPos && isFiniteNum(kPos.x) && isFiniteNum(kPos.y));
        const hasValidVPos = Boolean(vPos && isFiniteNum(vPos.x) && isFiniteNum(vPos.y));
        const kUV = hasValidKPos
          ? worldToMinimap(mapId, kPos.x, kPos.y)
          : { x: killer?.u ?? 0.5, y: killer?.v ?? 0.5 };
        const vUV = hasValidVPos
          ? worldToMinimap(mapId, vPos.x, vPos.y)
          : { x: victim?.u ?? 0.5, y: victim?.v ?? 0.5 };

        if (killer) {
          if (hasValidKPos) {
            killer.worldX = kPos.x;
            killer.worldY = kPos.y;
            killer.hasValidPos = true;
          }
          killer.u = kUV.x;
          killer.v = kUV.y;
          killer.aimRad = Math.atan2(vUV.y - kUV.y, vUV.x - kUV.x);
        }
        if (victim) {
          if (hasValidVPos) {
            victim.worldX = vPos.x;
            victim.worldY = vPos.y;
            victim.hasValidPos = true;
          }
          victim.u = vUV.x;
          victim.v = vUV.y;
          victim.alive = false;
          victim.hp = 0;
        }

        const wk = ev.actor?.stateDelta?.round?.weaponKills;
        const weaponKey = wk && typeof wk === 'object' ? Object.keys(wk)[0] : undefined;
        const weapon = titleCase(weaponKey || killer?.weapon || 'Vandal');
        const headCheck = activeRound.lastHitHeadByVictim.get(`${kid}\0${vid}`);
        const headshot = Boolean(
          headCheck && headCheck.epochMs <= epochMs && epochMs - headCheck.epochMs < 800 && headCheck.headshot
        );
        const distM = +worldDistanceMeters(mapId, kUV.x, kUV.y, vUV.x, vUV.y).toFixed(1);

        activeRound.bufferedKills.push({
          epochMs,
          data: {
            t: 0,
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
            firstBlood: activeRound.bufferedKills.length === 0,
            distanceMeters: distM,
          },
        });
        captureTick(activeRound, epochMs, 'force');
        continue;
      }

      if (evType === 'player-completed-plantBomb') {
        if (epochMs > activeRound.lastEventEpochMs) activeRound.lastEventEpochMs = epochMs;
        const pid = String(ev.actor?.id ?? '');
        const planter = playersById.get(pid);
        const pos = ev.actor?.state?.game?.position;
        const hasValidPlantPos = Boolean(pos && isFiniteNum(pos.x) && isFiniteNum(pos.y));
        if (hasValidPlantPos && planter) {
          const pUV = worldToMinimap(mapId, pos.x, pos.y);
          planter.worldX = pos.x;
          planter.worldY = pos.y;
          planter.u = pUV.x;
          planter.v = pUV.y;
          planter.hasValidPos = true;
        }
        const uv = hasValidPlantPos
          ? worldToMinimap(mapId, pos.x, pos.y)
          : planter?.hasValidPos
            ? { x: planter.u, y: planter.v }
            : { x: 0.5, y: 0.5 };
        const site = hasValidPlantPos || planter?.hasValidPos ? nearestSite(mapId, uv.x, uv.y) : 'A';
        activeRound.targetSite = site;
        activeRound.bufferedSpikeEvents.push({
          epochMs,
          data: {
            type: 'planted',
            t: 0,
            site,
            x: +uv.x.toFixed(5),
            y: +uv.y.toFixed(5),
            playerName: planter?.name ?? ev.actor?.state?.name ?? 'Planter',
          },
        });
        captureTick(activeRound, epochMs, 'force');
        continue;
      }

      if (evType === 'player-completed-defuseBomb') {
        if (epochMs > activeRound.lastEventEpochMs) activeRound.lastEventEpochMs = epochMs;
        const pid = String(ev.actor?.id ?? '');
        const defuser = playersById.get(pid);
        const plant = [...activeRound.bufferedSpikeEvents]
          .reverse()
          .find((s) => s.data.type === 'planted' && s.epochMs <= epochMs)?.data;
        const site = plant?.site ?? activeRound.targetSite ?? 'A';
        activeRound.bufferedSpikeEvents.push({
          epochMs,
          data: {
            type: 'defused',
            t: 0,
            site,
            x: plant?.x ?? (defuser?.hasValidPos ? defuser.u : 0.5),
            y: plant?.y ?? (defuser?.hasValidPos ? defuser.v : 0.5),
            playerName: defuser?.name ?? ev.actor?.state?.name ?? 'Defuser',
          },
        });
        activeRound.bufferedDefuseAttempts.push({
          epochMs,
          data: {
            t: 0,
            type: 'complete',
            playerName: defuser?.name ?? 'Defuser',
            team: defuser?.team ?? mapTeamId(ev.actor?.state?.teamId),
          },
        });
        captureTick(activeRound, epochMs, 'force');
        continue;
      }

      if (evType === 'player-completed-explodeBomb') {
        if (epochMs > activeRound.lastEventEpochMs) activeRound.lastEventEpochMs = epochMs;
        const plant = [...activeRound.bufferedSpikeEvents]
          .reverse()
          .find((s) => s.data.type === 'planted' && s.epochMs <= epochMs)?.data;
        activeRound.bufferedSpikeEvents.push({
          epochMs,
          data: {
            type: 'detonated',
            t: 0,
            site: plant?.site ?? activeRound.targetSite ?? 'A',
            x: plant?.x ?? 0.5,
            y: plant?.y ?? 0.5,
            playerName: 'Spike',
          },
        });
        continue;
      }

      if (
        evType === 'player-completed-beginDefuseBomb' ||
        evType === 'player-completed-stopDefuseBomb' ||
        evType === 'player-completed-reachDefuseBombCheckpoint'
      ) {
        if (epochMs > activeRound.lastEventEpochMs) activeRound.lastEventEpochMs = epochMs;
        const pid = String(ev.actor?.id ?? '');
        const player = playersById.get(pid);
        const kind =
          evType === 'player-completed-beginDefuseBomb'
            ? 'begin'
            : evType === 'player-completed-stopDefuseBomb'
            ? 'stop'
            : 'half';
        activeRound.bufferedDefuseAttempts.push({
          epochMs,
          data: {
            t: 0,
            type: kind,
            playerName: player?.name ?? ev.actor?.state?.name ?? 'Defuser',
            team: player?.team ?? mapTeamId(ev.actor?.state?.teamId),
          },
        });
        captureTick(activeRound, epochMs);
        continue;
      }

      if (evType === 'player-completed-captureUltimateOrb') {
        if (epochMs > activeRound.lastEventEpochMs) activeRound.lastEventEpochMs = epochMs;
        const pid = String(ev.actor?.id ?? '');
        const player = playersById.get(pid);
        const pos = ev.actor?.state?.game?.position;
        const hasValidOrbPos = Boolean(pos && isFiniteNum(pos.x) && isFiniteNum(pos.y));
        const hasKnownPos = hasValidOrbPos || Boolean(player?.hasValidPos);
        const uv = hasValidOrbPos
          ? worldToMinimap(mapId, pos.x, pos.y)
          : player?.hasValidPos
            ? { x: player.u, y: player.v }
            : { x: 0.5, y: 0.5 };
        activeRound.bufferedOrbCaptures.push({
          epochMs,
          data: {
            t: 0,
            team: player?.team ?? mapTeamId(ev.actor?.state?.teamId),
            playerName: player?.name ?? ev.actor?.state?.name ?? 'Player',
            x: +uv.x.toFixed(5),
            y: +uv.y.toFixed(5),
            zone: hasKnownPos ? nearestCallout(mapId, uv.x, uv.y) : 'Unknown',
          },
        });
        captureTick(activeRound, epochMs);
        continue;
      }

      if (evType === 'team-won-round') {
        if (!activeRound.gameplayClosed && epochMs > activeRound.lastEventEpochMs) {
          activeRound.lastEventEpochMs = epochMs;
        }
        const winnerTid =
          ev.actor?.id !== undefined && ev.actor?.id !== null ? String(ev.actor.id) : undefined;
        const resolvedWinner = tryMapKnownTeamId(winnerTid);
        if (!resolvedWinner) {
          continue;
        }
        activeRound.winner = resolvedWinner;
        activeRound.completed = true;
        const winTypeRaw = String(ev.actor?.stateDelta?.round?.winType ?? '').toLowerCase();
        if (winTypeRaw.includes('defus')) activeRound.winReason = 'spike-defused';
        else if (winTypeRaw.includes('deton') || winTypeRaw.includes('explod')) activeRound.winReason = 'spike-detonated';
        else if (winTypeRaw.includes('time')) activeRound.winReason = 'time';
        else activeRound.winReason = 'elimination';
        if (!activeRound.gameplayClosed) {
          activeRound.endEpochMs = epochMs;
        }
        activeRound.winObservedEpochMs = epochMs;
        const c9S = freshTeamScore(game, c9TeamId);
        const oppS = freshTeamScore(game, oppTeamId);
        if (
          c9S !== null &&
          oppS !== null &&
          Number.isInteger(c9S) &&
          Number.isInteger(oppS) &&
          c9S >= 0 &&
          oppS >= 0 &&
          (resolvedWinner === 'C9' ? c9S >= 1 : oppS >= 1)
        ) {
          activeRound.winScoreCandidate = { c9: c9S, opp: oppS };
        }
        if (!activeRound.gameplayClosed) {
          captureTick(activeRound, epochMs, 'force');
        }
        continue;
      }

      if (evType === 'game-ended-round') {
        if (!activeRound.gameplayClosed && epochMs > activeRound.lastEventEpochMs) {
          activeRound.lastEventEpochMs = epochMs;
        }
        if (activeRound.winner !== null) {
          activeRound.completed = true;
        }
        if (!activeRound.gameplayClosed && epochMs > activeRound.endEpochMs) {
          activeRound.endEpochMs = epochMs;
        }
        activeRound.gameplayClosed = true;
        // Keep end-round snapshot independently so a stale win snapshot never blocks a valid end snapshot
        if (activeRound.winner !== null) {
          const c9S = freshTeamScore(game, c9TeamId);
          const oppS = freshTeamScore(game, oppTeamId);
          if (
            c9S !== null &&
            oppS !== null &&
            Number.isInteger(c9S) &&
            Number.isInteger(oppS) &&
            c9S >= 0 &&
            oppS >= 0 &&
            (activeRound.winner === 'C9' ? c9S >= 1 : oppS >= 1)
          ) {
            activeRound.endScoreCandidate = { c9: c9S, opp: oppS };
          }
        }
        continue;
      }

      // Periodically capture movement samples on clock / item events (retained even when freezetime is absent)
      if (
        evType === 'game-set-gameClock' ||
        evType === 'player-pickedUp-item' ||
        evType === 'player-dropped-item'
      ) {
        if (epochMs > activeRound.lastEventEpochMs) activeRound.lastEventEpochMs = epochMs;
        if (evType === 'game-set-gameClock') {
          if (lastSourceSampleMs > 0 && activeRound.clockDeltasMs.length < 300) {
            const dtMs = epochMs - lastSourceSampleMs;
            if (dtMs > 50 && dtMs < 2500) activeRound.clockDeltasMs.push(dtMs);
          }
          lastSourceSampleMs = epochMs;
        }
        captureTick(activeRound, epochMs, evType === 'game-set-gameClock' ? 'clock' : 'event');
      }
    }
  });

  // Finalize completed rounds into clean RoundData[] (track scores across ALL completed rounds before filtering zero-tick drops)
  let runningC9 = 0;
  let runningOpp = 0;
  let knownC9SinceAnchor = 0;
  let knownOppSinceAnchor = 0;
  let lastAcceptedAuth: { roundNumber: number; c9: number; opp: number } | null = null;
  let hasSequenceGap = false;
  const completedRounds = rounds.filter((r) => r.completed && r.winner !== null);
  if (completedRounds.length > 0 && completedRounds[0].roundNumber !== 1) {
    hasSequenceGap = true;
  }

  const isValidScoreCandidate = (
    cand: ScorePair | null,
    rNum: number,
    reqC9Wins: number,
    reqOppWins: number
  ): cand is ScorePair => {
    if (!cand) return false;
    if (!Number.isInteger(cand.c9) || !Number.isInteger(cand.opp)) return false;
    if (cand.c9 < 0 || cand.opp < 0) return false;
    // Completed round N in VALORANT has exact total score === N (no draws/skips in score count)
    if (cand.c9 + cand.opp !== rNum) return false;

    if (!lastAcceptedAuth) {
      return cand.c9 >= reqC9Wins && cand.opp >= reqOppWins;
    }

    const span = rNum - lastAcceptedAuth.roundNumber;
    if (span <= 0) return false;
    if (span < reqC9Wins + reqOppWins) return false;
    return (
      cand.c9 >= lastAcceptedAuth.c9 + reqC9Wins &&
      cand.opp >= lastAcceptedAuth.opp + reqOppWins
    );
  };

  const scoredRounds = completedRounds.map((r, idx) => {
    const rNum = r.roundNumber || idx + 1;
    if (idx > 0 && rNum !== completedRounds[idx - 1].roundNumber + 1) {
      hasSequenceGap = true;
    }
    const winner: TeamId = r.winner!;
    if (winner === 'C9') {
      runningC9++;
      knownC9SinceAnchor++;
    } else {
      runningOpp++;
      knownOppSinceAnchor++;
    }

    let acceptedCand: ScorePair | null = null;
    for (const cand of [r.winScoreCandidate, r.endScoreCandidate]) {
      if (isValidScoreCandidate(cand, rNum, knownC9SinceAnchor, knownOppSinceAnchor)) {
        acceptedCand = cand;
        break;
      }
    }

    const c9ScoreAfter = acceptedCand ? acceptedCand.c9 : runningC9;
    const oppScoreAfter = acceptedCand ? acceptedCand.opp : runningOpp;
    if (acceptedCand) {
      lastAcceptedAuth = { roundNumber: rNum, c9: acceptedCand.c9, opp: acceptedCand.opp };
      runningC9 = acceptedCand.c9;
      runningOpp = acceptedCand.opp;
      knownC9SinceAnchor = 0;
      knownOppSinceAnchor = 0;
    }

    return {
      raw: r,
      rNum,
      winner,
      c9ScoreAfter,
      oppScoreAfter,
      scoreSource: acceptedCand ? ('observed' as const) : ('inferred' as const),
    };
  });

  const finalizeScoredRound = (item: (typeof scoredRounds)[number]): RoundData | null => {
    const { raw: r, rNum, winner, c9ScoreAfter, oppScoreAfter, scoreSource } = item;
    const hasFreeze = r.freezeEndEpochMs !== null;
    const originMs = r.freezeEndEpochMs ?? r.startEpochMs;
    const toRelSec = (epochMs: number) => +(Math.max(0, epochMs - originMs) / 1000).toFixed(3);

    const sortedBufTicks = [...r.bufferedTicks].sort((a, b) => a.epochMs - b.epochMs);
    const rebasedTicks: TelemetryTick[] = sortedBufTicks.map((bt) => ({
      t: toRelSec(bt.epochMs),
      players: bt.players.map((p) => ({ ...p })),
    }));
    const rebasedAbilityEntries = r.bufferedAbilities
      .map((entry) => {
        const isPreFreeze = hasFreeze && entry.epochMs < originMs;
        return {
          supMatch: Boolean(entry.supMatch),
          supPose: Boolean(entry.supPose),
          sup3D: Boolean(entry.sup3D),
          supGapMs: entry.supGapMs,
          ab: {
            ...entry.data,
            t: isPreFreeze ? 0 : toRelSec(entry.epochMs),
            preRoundSetup: isPreFreeze,
          },
        };
      })
      .sort((a, b) => a.ab.t - b.ab.t);
    const rebasedKills: KillEvent[] = r.bufferedKills
      .map((entry) => ({ ...entry.data, t: toRelSec(entry.epochMs) }))
      .sort((a, b) => a.t - b.t);
    const rebasedSpikes: SpikeEvent[] = r.bufferedSpikeEvents
      .map((entry) => ({ ...entry.data, t: toRelSec(entry.epochMs) }))
      .sort((a, b) => a.t - b.t);
    const rebasedOrbs: OrbCaptureEvent[] = r.bufferedOrbCaptures
      .map((entry) => ({ ...entry.data, t: toRelSec(entry.epochMs) }))
      .sort((a, b) => a.t - b.t);
    const rebasedDefuses: DefuseAttemptEvent[] = r.bufferedDefuseAttempts
      .map((entry) => ({ ...entry.data, t: toRelSec(entry.epochMs) }))
      .sort((a, b) => a.t - b.t);
    const rebasedDamage: DamageEvent[] = r.bufferedDamageEvents
      .map((entry) => ({ ...entry.data, t: toRelSec(entry.epochMs) }))
      .sort((a, b) => a.t - b.t);

    const maxTickRel = rebasedTicks[rebasedTicks.length - 1]?.t ?? 0;
    const maxEventRel = Math.max(
      maxTickRel,
      (r.lastEventEpochMs - originMs) / 1000,
      (r.endEpochMs - originMs) / 1000
    );
    const durationClamped = maxEventRel > MAX_ROUND_DURATION_SEC;

    const ticks = rebasedTicks.filter((tk) => tk.t <= MAX_ROUND_DURATION_SEC);
    if (ticks.length === 0) return null;

    // Compute causal movement speeds and stamina modes after chronological rebasing
    for (let ti = 0; ti < ticks.length; ti++) {
      const curTick = ticks[ti];
      const prevTick = ti > 0 ? ticks[ti - 1] : undefined;
      const prevById = prevTick ? new Map(prevTick.players.map((p) => [p.id, p])) : undefined;
      const dt = prevTick ? curTick.t - prevTick.t : 0;
      for (const p of curTick.players) {
        let speedMps = 0;
        if (prevById && dt > 0 && dt < 10 && p.alive) {
          const prevP = prevById.get(p.id);
          if (
            prevP &&
            prevP.alive &&
            p.worldX !== undefined &&
            p.worldY !== undefined &&
            prevP.worldX !== undefined &&
            prevP.worldY !== undefined
          ) {
            const distM = Math.hypot(p.worldX - prevP.worldX, p.worldY - prevP.worldY) / 100;
            speedMps = Math.min(14, +(distM / dt).toFixed(2));
          }
        }
        p.speedMps = speedMps;
        p.staminaMode = p.alive ? classifyStamina(speedMps) : 'still';
      }
    }

    const survivingAbilityEntries = rebasedAbilityEntries.filter((e) => e.ab.t <= MAX_ROUND_DURATION_SEC);
    const abilities = survivingAbilityEntries.map((e) => e.ab);
    for (const se of survivingAbilityEntries) {
      if (se.supMatch) retainedSupMatch++;
      if (se.supPose) retainedSupPose++;
      if (se.sup3D) retainedSup3D++;
      if (se.supGapMs !== undefined && retainedSupGapsMs.length < 200) {
        retainedSupGapsMs.push(se.supGapMs);
      }
    }
    const kills = rebasedKills
      .filter((k) => k.t <= MAX_ROUND_DURATION_SEC)
      .map((k, kIdx) => ({ ...k, firstBlood: kIdx === 0 }));
    const spikeEvents = rebasedSpikes.filter((s) => s.t <= MAX_ROUND_DURATION_SEC);
    const orbCaptures = rebasedOrbs.filter((o) => o.t <= MAX_ROUND_DURATION_SEC);
    const defuseAttempts = rebasedDefuses.filter((d) => d.t <= MAX_ROUND_DURATION_SEC);
    const damageEvents = rebasedDamage.filter((d) => d.t <= MAX_ROUND_DURATION_SEC);
    const survivingTargetSite = spikeEvents.find((s) => s.type === 'planted')?.site;

    const maxSurvivingTickRel = ticks[ticks.length - 1]?.t ?? 0;
    const maxSurvivingRel = Math.max(
      maxSurvivingTickRel,
      abilities[abilities.length - 1]?.t ?? 0,
      kills[kills.length - 1]?.t ?? 0,
      spikeEvents[spikeEvents.length - 1]?.t ?? 0,
      orbCaptures[orbCaptures.length - 1]?.t ?? 0,
      defuseAttempts[defuseAttempts.length - 1]?.t ?? 0,
      damageEvents[damageEvents.length - 1]?.t ?? 0,
      durationClamped ? MAX_ROUND_DURATION_SEC : Math.max(0, (r.endEpochMs - originMs) / 1000)
    );
    const dur = Math.max(10, Math.min(MAX_ROUND_DURATION_SEC, Math.ceil(maxSurvivingRel * 10) / 10));

    let winObservedAtSec: number | undefined;
    if (r.winObservedEpochMs !== null) {
      const rawWinSec = Math.max(0, (r.winObservedEpochMs - originMs) / 1000);
      if (rawWinSec <= MAX_ROUND_DURATION_SEC) {
        winObservedAtSec = +Math.min(dur, rawWinSec).toFixed(3);
      }
    }

    const summary: NormalizedRoundSummary = {
      durationSec: dur,
      ticks,
      kills,
      spikeEvents,
      defuseAttempts,
    };
    const tag = buildPlaybookTag(summary, mapId);
    retainedClockDeltasMs.push(...r.clockDeltasMs);
    const outRd: RoundData = {
      roundNumber: rNum,
      durationSec: dur,
      winObservedAtSec,
      durationClamped: durationClamped || undefined,
      missingFreezetime: !hasFreeze || undefined,
      c9Side: r.c9Side,
      winner,
      winReason: r.winReason,
      c9ScoreAfter,
      oppScoreAfter,
      scoreSource,
      c9Economy: classifyEconomy(rNum, r.c9LoadoutValue),
      oppEconomy: classifyEconomy(rNum, r.oppLoadoutValue),
      c9LoadoutValue: r.c9LoadoutValue || 4000,
      oppLoadoutValue: r.oppLoadoutValue || 4000,
      ticks,
      abilities,
      kills,
      spikeEvents,
      orbCaptures,
      defuseAttempts,
      damageEvents,
      targetSite: survivingTargetSite,
      phases: buildPhasesForRealRound(summary),
      playbookTagEn: tag.en,
      playbookTagZh: tag.zh,
      sampleRateHz: 1,
      dataSource: 'grid-real',
    };
    return outRd;
  };

  let retainedSupMatch = 0;
  let retainedSupPose = 0;
  let retainedSup3D = 0;
  const retainedSupGapsMs: number[] = [];
  const retainedClockDeltasMs: number[] = [];

  const finalizedRounds: RoundData[] = scoredRounds
    .map(finalizeScoredRound)
    .filter((rd): rd is RoundData => rd !== null);
  const droppedIncompleteRounds = rounds.length - finalizedRounds.length;

  const finalSampleRateMeasured = retainedSupGapsMs.length > 0 || retainedClockDeltasMs.length > 0;
  let finalDetectedHz = 1;
  if (retainedSupGapsMs.length > 0) {
    retainedSupGapsMs.sort((a, b) => a - b);
    const medianSupMs = retainedSupGapsMs[Math.floor(retainedSupGapsMs.length / 2)];
    if (medianSupMs <= 350) finalDetectedHz = 5;
  }
  if (finalDetectedHz <= 1 && retainedClockDeltasMs.length > 0) {
    retainedClockDeltasMs.sort((a, b) => a - b);
    const medianMs = retainedClockDeltasMs[Math.floor(retainedClockDeltasMs.length / 2)];
    if (medianMs <= 350) finalDetectedHz = 5;
  }
  for (const r of finalizedRounds) {
    r.sampleRateHz = finalDetectedHz;
  }

  const finalRound = finalizedRounds[finalizedRounds.length - 1];
  const lastScored = scoredRounds[scoredRounds.length - 1];
  const terminalScoreMismatch = Boolean(
    terminalBoardScore &&
      lastScored &&
      (terminalBoardScore.c9 !== lastScored.c9ScoreAfter ||
        terminalBoardScore.opp !== lastScored.oppScoreAfter)
  );
  const hasClampedRound = finalizedRounds.some((r) => Boolean(r.durationClamped));
  const hasVerifiedTerminalScore = terminalBoardScore !== null && !terminalScoreMismatch;
  const isCompleteCoverage =
    droppedIncompleteRounds === 0 &&
    session.sawGameFinishedFlag &&
    !hasSequenceGap &&
    finalizedRounds.length > 0 &&
    !hasClampedRound &&
    hasVerifiedTerminalScore;
  const isPartialMatch = !isCompleteCoverage;
  const scoreStr =
    isCompleteCoverage && finalRound
      ? `${finalRound.c9ScoreAfter}–${finalRound.oppScoreAfter}`
      : undefined;

  return {
    id: `grid-${seriesId}-g${targetGameNumber}`,
    seriesId,
    gameNumber: targetGameNumber,
    title: `${c9TeamName} vs ${oppTeamName} · ${titleCase(mapId)}`,
    finalScoreLabel: scoreStr,
    map: mapId,
    c9TeamName,
    oppTeamName,
    tournament: options.tournament || 'VCT Official GRID Telemetry',
    stage: options.stage,
    patch: options.patch,
    date: options.date || '2025',
    rounds: finalizedRounds,
    dataSource: 'grid-real',
    hasAbilitySupplement: retainedSupMatch > 0,
    supplementPoseCount: retainedSupPose,
    supplementAim3DCount: retainedSup3D,
    sampleRateHz: finalDetectedHz,
    sampleRateMeasured: finalSampleRateMeasured,
    isPartialMatch,
    isCompleteCoverage,
  };
}
