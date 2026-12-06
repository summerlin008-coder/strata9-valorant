import { worldToMinimap } from '../maps/mapGeometry';
import type {
  AbilityEvent,
  AbilityType,
  ActiveAbilityState,
  AgentRole,
  EconomyType,
  KillEvent,
  MapId,
  MatchSeries,
  ParseGridResult,
  PlayerSample,
  RoundData,
  SpikeEvent,
  TeamId,
} from '../types/telemetry';

export interface WorldBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function clamp01(v: number): number {
  if (Number.isNaN(v)) return 0.5;
  return Math.max(0, Math.min(1, v));
}

export function normalizeCoord(
  value: number,
  min: number,
  max: number,
  alreadyNormalized = false
): number {
  if (alreadyNormalized) {
    return clamp01(value);
  }
  if (max === min) return 0.5;
  return clamp01((value - min) / (max - min));
}

/**
 * Normalizes an angle in radians to [-PI, PI].
 */
export function normalizeAngle(rad: number): number {
  let a = rad % (2 * Math.PI);
  if (a > Math.PI) a -= 2 * Math.PI;
  if (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

/**
 * Computes the shortest signed angular difference from `fromRad` to `toRad` in [-PI, PI].
 */
export function shortestAngleDiff(fromRad: number, toRad: number): number {
  return normalizeAngle(toRad - fromRad);
}

/**
 * Shortest-arc angular interpolation handling -PI / +PI wraparound cleanly.
 */
export function interpolateAngle(fromRad: number, toRad: number, alpha: number): number {
  const diff = shortestAngleDiff(fromRad, toRad);
  return normalizeAngle(fromRad + diff * clamp01(alpha));
}

/**
 * Interpolates all player positions and aim angles at `timeSec` within a round.
 * Uses binary search over sorted ticks, linear (x, y) interpolation,
 * and shortest-arc angular interpolation for `aimRad`.
 */
export function interpolatePlayers(round: RoundData, timeSec: number): PlayerSample[] {
  const ticks = round.ticks;
  if (ticks.length === 0) return [];

  if (timeSec <= ticks[0].t) {
    return ticks[0].players;
  }
  const lastIdx = ticks.length - 1;
  if (timeSec >= ticks[lastIdx].t) {
    return ticks[lastIdx].players;
  }

  // Binary search for largest index `lo` where ticks[lo].t <= timeSec
  let lo = 0;
  let hi = lastIdx;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (ticks[mid].t <= timeSec) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const prev = ticks[lo];
  const next = ticks[hi];
  const span = next.t - prev.t;
  if (span <= 0) return prev.players;

  const alpha = clamp01((timeSec - prev.t) / span);
  const nextById = new Map<string, PlayerSample>();
  for (const p of next.players) {
    nextById.set(p.id, p);
  }

  return prev.players.map((p0) => {
    const p1 = nextById.get(p0.id);
    if (!p1) return p0;

    // Dead players stay stationary at their elimination spot
    if (!p0.alive) {
      return p0;
    }

    return {
      ...p0,
      x: p0.x + (p1.x - p0.x) * alpha,
      y: p0.y + (p1.y - p0.y) * alpha,
      aimRad: interpolateAngle(p0.aimRad, p1.aimRad, alpha),
      hp: p0.hp,
      alive: p0.alive,
      weapon: p0.weapon,
      hasSpike: p0.hasSpike,
      speedMps: p1.speedMps ?? p0.speedMps,
      staminaMode: p1.staminaMode ?? p0.staminaMode,
    };
  });
}

/**
 * Returns all abilities currently active at `timeSec`.
 */
export function getActiveAbilities(round: RoundData, timeSec: number): ActiveAbilityState[] {
  const active: ActiveAbilityState[] = [];
  for (const ab of round.abilities) {
    if (timeSec >= ab.t && timeSec <= ab.t + ab.duration) {
      const elapsed = timeSec - ab.t;
      const remaining = Math.max(0, ab.t + ab.duration - timeSec);
      const progress = ab.duration > 0 ? clamp01(elapsed / ab.duration) : 1;
      active.push({ event: ab, elapsed, remaining, progress });
    }
  }
  return active;
}

/**
 * Extracts recent movement trail points for a player over `[timeSec - windowSec, timeSec]`.
 */
export function getPlayerTrail(
  round: RoundData,
  playerId: string,
  timeSec: number,
  windowSec = 2.5
): Array<{ x: number; y: number; t: number }> {
  const minT = Math.max(0, timeSec - windowSec);
  const trail: Array<{ x: number; y: number; t: number }> = [];

  for (const tick of round.ticks) {
    if (tick.t < minT) continue;
    if (tick.t > timeSec) break;
    const sample = tick.players.find((p) => p.id === playerId);
    if (sample && sample.alive) {
      trail.push({ x: sample.x, y: sample.y, t: tick.t });
    }
  }

  return trail;
}

function asMapId(raw: unknown): MapId {
  if (typeof raw === 'string' && raw.toLowerCase() === 'haven') return 'haven';
  return 'ascent';
}

function asTeamId(raw: unknown): TeamId {
  if (raw === 'C9' || raw === 'c9' || raw === 'Cloud9') return 'C9';
  return 'OPP';
}

function asEconomy(raw: unknown): EconomyType {
  if (raw === 'pistol' || raw === 'eco' || raw === 'force' || raw === 'full') {
    return raw;
  }
  return 'full';
}

function asRole(raw: unknown): AgentRole {
  if (raw === 'Duelist' || raw === 'Initiator' || raw === 'Controller' || raw === 'Sentinel') {
    return raw;
  }
  return 'Duelist';
}

function asAbilityType(raw: unknown): AbilityType {
  if (raw === 'smoke' || raw === 'flash' || raw === 'recon' || raw === 'molly' || raw === 'wall') {
    return raw;
  }
  return 'smoke';
}

function isNormalizedPair(x: number, y: number): boolean {
  return x >= 0 && x <= 1 && y >= 0 && y <= 1;
}

function isValidMatchSeries(obj: unknown): obj is MatchSeries {
  if (!obj || typeof obj !== 'object') return false;
  const candidate = obj as Partial<MatchSeries>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.title === 'string' &&
    Array.isArray(candidate.rounds)
  );
}

interface RawEvent {
  type?: string;
  event?: string;
  [key: string]: unknown;
}

/**
 * Fault-tolerant parser supporting both:
 * 1) Normalized MatchSeries JSON files
 * 2) GRID-style JSONL telemetry streams (`series-started`, `round-started`,
 *    `player-position`, `player-used-ability`, `player-killed-player`,
 *    `spike-planted`, `spike-defused`, `spike-detonated`, `round-ended`)
 */
export function parseGridInput(rawText: string): ParseGridResult {
  const trimmed = rawText.trim();
  const warnings: string[] = [];

  if (!trimmed) {
    return {
      series: {
        id: 'empty-series',
        title: 'Empty Telemetry',
        map: 'ascent',
        c9TeamName: 'Cloud9',
        oppTeamName: 'Opponent',
        tournament: 'Imported GRID Stream',
        date: new Date().toISOString().slice(0, 10),
        rounds: [],
      },
      warnings: ['Input was empty.'],
      parsedLines: 0,
      skippedLines: 0,
    };
  }

  // Try single-document normalized JSON first
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (isValidMatchSeries(parsed)) {
        return {
          series: parsed,
          warnings: [],
          parsedLines: 1,
          skippedLines: 0,
        };
      }
      if (
        parsed &&
        typeof parsed === 'object' &&
        'series' in parsed &&
        isValidMatchSeries((parsed as { series: unknown }).series)
      ) {
        return {
          series: (parsed as { series: MatchSeries }).series,
          warnings: [],
          parsedLines: 1,
          skippedLines: 0,
        };
      }
    } catch {
      // Not a single JSON object — fall through to JSONL line-by-line parsing
    }
  }

  // JSONL stream parsing
  const lines = trimmed.split(/\r?\n/);
  let parsedLines = 0;
  let skippedLines = 0;

  let seriesId = 'grid-imported';
  let title = 'Imported GRID Match';
  let map: MapId = 'ascent';
  let c9TeamName = 'Cloud9';
  let oppTeamName = 'Opponent';
  let tournament = 'GRID Telemetry Import';
  let date = new Date().toISOString().slice(0, 10);
  let customBounds: WorldBounds | null = null;

  const rounds: RoundData[] = [];
  let currentRound: RoundData | null = null;
  let tickMap = new Map<number, Map<string, PlayerSample>>();

  const flushCurrentRound = () => {
    if (!currentRound) return;
    const sortedTimes = Array.from(tickMap.keys()).sort((a, b) => a - b);
    currentRound.ticks = sortedTimes.map((tKey) => ({
      t: tKey / 1000,
      players: Array.from(tickMap.get(tKey)!.values()),
    }));
    currentRound.abilities.sort((a, b) => a.t - b.t);
    currentRound.kills.sort((a, b) => a.t - b.t);
    currentRound.spikeEvents.sort((a, b) => a.t - b.t);

    if (currentRound.durationSec <= 0 && currentRound.ticks.length > 0) {
      currentRound.durationSec =
        currentRound.ticks[currentRound.ticks.length - 1].t + 1;
    }
    rounds.push(currentRound);
    currentRound = null;
    tickMap = new Map();
  };

  const ensureRound = (roundNumFallback = 1): RoundData => {
    if (!currentRound) {
      currentRound = {
        roundNumber: roundNumFallback,
        durationSec: 0,
        c9Side: 'DEF',
        winner: 'C9',
        winReason: 'elimination',
        c9ScoreAfter: 0,
        oppScoreAfter: 0,
        c9Economy: 'full',
        oppEconomy: 'full',
        c9LoadoutValue: 20000,
        oppLoadoutValue: 20000,
        ticks: [],
        abilities: [],
        kills: [],
        spikeEvents: [],
      };
    }
    return currentRound;
  };

  const toNormPoint = (rawX: number, rawY: number): { x: number; y: number } => {
    if (customBounds) {
      return {
        x: normalizeCoord(rawX, customBounds.minX, customBounds.maxX, false),
        y: normalizeCoord(rawY, customBounds.minY, customBounds.maxY, false),
      };
    }
    if (isNormalizedPair(rawX, rawY)) {
      return {
        x: clamp01(rawX),
        y: clamp01(rawY),
      };
    }
    // Raw Riot/GRID world coordinates -> exact official Riot minimap (u, v)
    return worldToMinimap(map, rawX, rawY);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    let ev: RawEvent;
    try {
      ev = JSON.parse(line) as RawEvent;
    } catch {
      skippedLines++;
      warnings.push(`Line ${i + 1}: malformed JSON skipped.`);
      continue;
    }

    if (!ev || typeof ev !== 'object') {
      skippedLines++;
      warnings.push(`Line ${i + 1}: non-object event skipped.`);
      continue;
    }

    const eventType = String(ev.type ?? ev.event ?? '').toLowerCase();
    if (!eventType) {
      skippedLines++;
      warnings.push(`Line ${i + 1}: missing event type.`);
      continue;
    }

    parsedLines++;

    switch (eventType) {
      case 'series-started': {
        if (typeof ev.id === 'string') seriesId = ev.id;
        if (typeof ev.title === 'string') title = ev.title;
        if (ev.map) map = asMapId(ev.map);
        if (typeof ev.c9TeamName === 'string') c9TeamName = ev.c9TeamName;
        if (typeof ev.oppTeamName === 'string') oppTeamName = ev.oppTeamName;
        if (typeof ev.tournament === 'string') tournament = ev.tournament;
        if (typeof ev.date === 'string') date = ev.date;
        if (ev.bounds && typeof ev.bounds === 'object') {
          const b = ev.bounds as Partial<WorldBounds>;
          if (
            typeof b.minX === 'number' &&
            typeof b.maxX === 'number' &&
            typeof b.minY === 'number' &&
            typeof b.maxY === 'number'
          ) {
            customBounds = { minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY };
          }
        }
        break;
      }

      case 'round-started': {
        flushCurrentRound();
        const roundNumber =
          typeof ev.roundNumber === 'number' ? ev.roundNumber : rounds.length + 1;
        currentRound = {
          roundNumber,
          durationSec: typeof ev.durationSec === 'number' ? ev.durationSec : 0,
          c9Side: ev.c9Side === 'ATK' ? 'ATK' : 'DEF',
          winner: asTeamId(ev.winner ?? 'C9'),
          winReason: 'elimination',
          c9ScoreAfter: typeof ev.c9ScoreAfter === 'number' ? ev.c9ScoreAfter : 0,
          oppScoreAfter: typeof ev.oppScoreAfter === 'number' ? ev.oppScoreAfter : 0,
          c9Economy: asEconomy(ev.c9Economy),
          oppEconomy: asEconomy(ev.oppEconomy),
          c9LoadoutValue: typeof ev.c9LoadoutValue === 'number' ? ev.c9LoadoutValue : 20000,
          oppLoadoutValue: typeof ev.oppLoadoutValue === 'number' ? ev.oppLoadoutValue : 20000,
          ticks: [],
          abilities: [],
          kills: [],
          spikeEvents: [],
          targetSite:
            ev.targetSite === 'A' || ev.targetSite === 'B' || ev.targetSite === 'C'
              ? ev.targetSite
              : undefined,
        };
        break;
      }

      case 'player-position': {
        ensureRound(rounds.length + 1);
        const t = typeof ev.t === 'number' ? ev.t : 0;
        const tKey = Math.round(t * 1000);
        const rawX = typeof ev.x === 'number' ? ev.x : 0.5;
        const rawY = typeof ev.y === 'number' ? ev.y : 0.5;
        const pt = toNormPoint(rawX, rawY);

        const id = String(ev.playerId ?? ev.id ?? ev.name ?? `p-${Math.random()}`);
        const sample: PlayerSample = {
          id,
          name: String(ev.name ?? id),
          team: asTeamId(ev.team),
          agent: String(ev.agent ?? 'Jett'),
          role: asRole(ev.role),
          x: pt.x,
          y: pt.y,
          aimRad: normalizeAngle(typeof ev.aimRad === 'number' ? ev.aimRad : 0),
          hp: typeof ev.hp === 'number' ? ev.hp : 100,
          alive: typeof ev.alive === 'boolean' ? ev.alive : (typeof ev.hp === 'number' ? ev.hp > 0 : true),
          weapon: String(ev.weapon ?? 'Vandal'),
          hasSpike: Boolean(ev.hasSpike),
        };

        if (!tickMap.has(tKey)) {
          tickMap.set(tKey, new Map());
        }
        tickMap.get(tKey)!.set(id, sample);
        break;
      }

      case 'player-used-ability': {
        const round = ensureRound(rounds.length + 1);
        const rawX = typeof ev.x === 'number' ? ev.x : 0.5;
        const rawY = typeof ev.y === 'number' ? ev.y : 0.5;
        const pt = toNormPoint(rawX, rawY);

        let endX: number | undefined;
        let endY: number | undefined;
        if (typeof ev.endX === 'number' && typeof ev.endY === 'number') {
          const endPt = toNormPoint(ev.endX, ev.endY);
          endX = endPt.x;
          endY = endPt.y;
        }

        const abilityNameRaw = typeof ev.abilityName === 'string' ? ev.abilityName : typeof ev.abilityId === 'string' ? ev.abilityId : '';
        const abilityType = asAbilityType(ev.abilityType ?? ev.ability ?? ev.kind);
        const revealsExplicit =
          typeof ev.revealsLocation === 'boolean'
            ? ev.revealsLocation
            : abilityType === 'recon' &&
              ['recon-bolt', 'zero-point', 'zero/point', 'haunt', 'owl-drone', 'trailblazer', 'seekers', 'neural-theft'].includes(
                abilityNameRaw.toLowerCase().trim()
              );
        const ability: AbilityEvent = {
          id: String(ev.id ?? `ab-${round.roundNumber}-${round.abilities.length + 1}`),
          t: typeof ev.t === 'number' ? ev.t : 0,
          duration: typeof ev.duration === 'number' ? ev.duration : 10,
          team: asTeamId(ev.team),
          agent: String(ev.agent ?? 'Omen'),
          playerName: String(ev.playerName ?? ev.player ?? 'Player'),
          type: abilityType,
          revealsLocation: revealsExplicit,
          x: pt.x,
          y: pt.y,
          radius: typeof ev.radius === 'number' ? ev.radius : 0.055,
          endX,
          endY,
          zone: String(ev.zone ?? 'Mid'),
        };
        round.abilities.push(ability);
        break;
      }

      case 'player-killed-player': {
        const round = ensureRound(rounds.length + 1);
        const kPt = toNormPoint(
          typeof ev.kx === 'number' ? ev.kx : 0.5,
          typeof ev.ky === 'number' ? ev.ky : 0.5
        );
        const vPt = toNormPoint(
          typeof ev.vx === 'number' ? ev.vx : 0.5,
          typeof ev.vy === 'number' ? ev.vy : 0.5
        );
        const kill: KillEvent = {
          t: typeof ev.t === 'number' ? ev.t : 0,
          killer: String(ev.killer ?? 'Unknown'),
          killerTeam: asTeamId(ev.killerTeam),
          victim: String(ev.victim ?? 'Unknown'),
          victimTeam: asTeamId(ev.victimTeam),
          weapon: String(ev.weapon ?? 'Vandal'),
          kx: kPt.x,
          ky: kPt.y,
          vx: vPt.x,
          vy: vPt.y,
          headshot: Boolean(ev.headshot),
          firstBlood:
            typeof ev.firstBlood === 'boolean' ? ev.firstBlood : round.kills.length === 0,
        };
        round.kills.push(kill);
        break;
      }

      case 'spike-planted':
      case 'spike-defused':
      case 'spike-detonated': {
        const round = ensureRound(rounds.length + 1);
        const pt = toNormPoint(
          typeof ev.x === 'number' ? ev.x : 0.5,
          typeof ev.y === 'number' ? ev.y : 0.5
        );
        const spikeType =
          eventType === 'spike-planted'
            ? 'planted'
            : eventType === 'spike-defused'
              ? 'defused'
              : 'detonated';
        const spikeEv: SpikeEvent = {
          type: spikeType,
          t: typeof ev.t === 'number' ? ev.t : 0,
          site: ev.site === 'B' || ev.site === 'C' ? ev.site : 'A',
          x: pt.x,
          y: pt.y,
          playerName: String(ev.playerName ?? ev.player ?? 'Player'),
        };
        round.spikeEvents.push(spikeEv);
        if (!round.targetSite) round.targetSite = spikeEv.site;
        break;
      }

      case 'round-ended': {
        const round = ensureRound(rounds.length + 1);
        if (ev.winner) round.winner = asTeamId(ev.winner);
        if (
          ev.winReason === 'elimination' ||
          ev.winReason === 'spike-detonated' ||
          ev.winReason === 'spike-defused' ||
          ev.winReason === 'time'
        ) {
          round.winReason = ev.winReason;
        }
        if (typeof ev.c9ScoreAfter === 'number') round.c9ScoreAfter = ev.c9ScoreAfter;
        if (typeof ev.oppScoreAfter === 'number') round.oppScoreAfter = ev.oppScoreAfter;
        if (typeof ev.durationSec === 'number') round.durationSec = ev.durationSec;
        flushCurrentRound();
        break;
      }

      default: {
        skippedLines++;
        parsedLines--;
        warnings.push(`Line ${i + 1}: unrecognized event "${eventType}" skipped.`);
        break;
      }
    }
  }

  flushCurrentRound();

  return {
    series: {
      id: seriesId,
      title,
      map,
      c9TeamName,
      oppTeamName,
      tournament,
      date,
      rounds,
    },
    warnings,
    parsedLines,
    skippedLines,
  };
}
