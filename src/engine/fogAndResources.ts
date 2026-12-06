import {
  getActiveAbilities,
  getPlayerTrail,
  interpolatePlayers,
  shortestAngleDiff,
} from './gridParser';
import {
  castSingleLosRayDetailed,
  isWalkableNorm,
  type SmokeOccluder,
  type WalkabilityMask,
} from './losEngine';
import type {
  ActiveAbilityState,
  PlayerSample,
  RoundData,
  TeamId,
} from '../types/telemetry';

export type PovMode = 'ALL' | 'C9' | 'OPP';

export interface EnemyVisibilityState {
  playerId: string;
  playerName: string;
  agent: string;
  /** 'spotted' = visual/recon LOS; 'lkp' = prior observed sighting; 'unknown' = hidden in Fog (sound is exclusively emitted in anonymous soundRings) */
  status: 'spotted' | 'lkp' | 'unknown';
  /** True only for direct visual LOS (or ALL vision); false on recon-only scans and LKP */
  inspectable: boolean;
  spottedBy?: string;
  spotReason?: 'los' | 'recon' | 'combat';
  lkpX?: number;
  lkpY?: number;
  lkpAgeSec?: number;
}

export interface SoundRingContact {
  /** Opaque anonymized key (never contains enemy playerId or identity) */
  ringId: string;
  x: number;
  y: number;
}

export interface PovVisibilityReport {
  pov: PovMode;
  enemiesTotalAlive: number;
  enemiesSpotted: number;
  enemiesInFog: number;
  /** True when walkability wall mask is absent and LOS is conservatively capped to short proximity */
  wallMaskDegraded: boolean;
  byPlayerId: Map<string, EnemyVisibilityState>;
  soundRings: SoundRingContact[];
  sightLinks: Array<{
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    reason: 'los' | 'recon' | 'combat';
  }>;
}

export interface TeamResourceBudget {
  team: TeamId;
  utilSpent: number;
  utilRemaining: number;
  utilTotal: number;
  smokesUsed: number;
  placeablesUsed: number;
  /** Observed/own orb count; null when hidden enemy orb tally cannot be verified in Fog POV */
  orbsCaptured: number | null;
  heavyWeaponsAlive: number;
}

export interface DualResourceBudget {
  c9: TeamResourceBudget;
  opp: TeamResourceBudget;
}

export interface PovFrameState {
  pov: PovMode;
  roundSettled: boolean;
  players: PlayerSample[];
  /** Physical simulation active effects (includes unspotted smokes for LOS occlusion) */
  activeAbilities: ActiveAbilityState[];
  /** Display-safe active abilities with unobserved enemy caster identity & cast origins stripped */
  displayAbilities: ActiveAbilityState[];
  activeSmokes: SmokeOccluder[];
  observableAbilityIds: Set<string>;
  abilityFirstObservedAt: Map<string, number>;
  onsetObservedAbilityIds: Set<string>;
  casterObservedAbilityIds: Set<string>;
  observableKillIndices: Set<number>;
  observableVictimIndices: Set<number>;
  observableOrbIndices: Set<number>;
  casterObservedOrbIndices: Set<number>;
  plantedPointKnown: boolean;
  plantedActorObserved: boolean;
  defusedActorObserved: boolean;
  inspectablePlayerIds: Set<string>;
  povVis: PovVisibilityReport;
  visiblePlayerIds: Set<string>;
  visiblePlayers: PlayerSample[];
  visibleAlivePlayers: PlayerSample[];
  visibleDeadPlayers: PlayerSample[];
  killedVictimNamesByNow: Set<string>;
}

const DEGRADED_MASK_MAX_LOS = 0.09;
const SOUND_QUANT_STEP = 0.04;

function quantizeSoundCoord(v: number): number {
  const q = Math.round(v / SOUND_QUANT_STEP) * SOUND_QUANT_STEP;
  return +Math.max(0.02, Math.min(0.98, q)).toFixed(3);
}

/**
 * Rollover-safe minute:second clock formatter (`0:59.999` or `1:00.0`, never `0:60.0`).
 */
export function formatClockMs(sec: number, decimals: 1 | 3 = 3): string {
  const safeSec = Number.isFinite(sec) ? Math.max(0, sec) : 0;
  const factor = decimals === 1 ? 10 : 1000;
  const totalUnits = Math.round(safeSec * factor);
  const mins = Math.floor(totalUnits / (60 * factor));
  const remUnits = totalUnits % (60 * factor);
  const wholeSecs = Math.floor(remUnits / factor);
  const fracUnits = remUnits % factor;
  const secStr = String(wholeSecs).padStart(2, '0');
  const fracStr = decimals === 1 ? String(fracUnits) : String(fracUnits).padStart(3, '0');
  return `${mins}:${secStr}.${fracStr}`;
}

/**
 * Exact round settlement boundary shared by canvas, banner, and bookmarks.
 * Never fabricates settlement at `durationSec` when a round was truncated/clamped past `MAX_ROUND_DURATION_SEC` without observing win/defuse/detonation.
 */
export function isRoundSettledAtTime(round: RoundData, timeSec: number): boolean {
  if (
    (round.spikeEvents ?? []).some(
      (s) => (s.type === 'defused' || s.type === 'detonated') && timeSec >= s.t
    )
  ) {
    return true;
  }
  if (round.winObservedAtSec !== undefined) {
    return timeSec >= round.winObservedAtSec;
  }
  if (round.durationClamped) {
    return false;
  }
  return timeSec >= round.durationSec;
}

function segmentIntersectsSmokeCircle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  sm: SmokeOccluder
): boolean {
  const rEff = sm.radius * 0.9;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) {
    return (x1 - sm.x) ** 2 + (y1 - sm.y) ** 2 <= rEff * rEff;
  }
  const t = Math.max(0, Math.min(1, ((sm.x - x1) * dx + (sm.y - y1) * dy) / lenSq));
  const px = x1 + t * dx;
  const py = y1 + t * dy;
  return (px - sm.x) ** 2 + (py - sm.y) ** 2 <= rEff * rEff;
}

/**
 * Checks unobstructed LOS using the exact Amanatides-Woo grid DDA raycaster.
 * When `mask` is absent (degraded mode), still checks intervening smoke occluders first,
 * and conservatively rejects beyond close proximity so missing wall geometry never grants wallhack.
 */
export function hasClearLos(
  mask: WalkabilityMask | null,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  smokes: SmokeOccluder[] = []
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);

  for (let s = 0; s < smokes.length; s++) {
    if (segmentIntersectsSmokeCircle(x1, y1, x2, y2, smokes[s])) {
      return false;
    }
  }

  if (!mask) {
    return dist <= DEGRADED_MASK_MAX_LOS;
  }

  if (!isWalkableNorm(mask, x1, y1) || !isWalkableNorm(mask, x2, y2)) {
    return false;
  }

  if (dist < 1e-6) return true;
  const hit = castSingleLosRayDetailed(mask, x1, y1, Math.atan2(dy, dx), dist, smokes);
  return hit.stopReason === 'range';
}

interface TaggedSmokeOccluder extends SmokeOccluder {
  id: string;
}

function getTaggedSmokesAtTime(round: RoundData, t: number): TaggedSmokeOccluder[] {
  const out: TaggedSmokeOccluder[] = [];
  for (let i = 0; i < round.abilities.length; i++) {
    const ab = round.abilities[i];
    if (ab.type === 'smoke' && t >= ab.t && t <= ab.t + ab.duration) {
      out.push({ id: ab.id, x: ab.x, y: ab.y, radius: ab.radius });
    }
  }
  return out;
}

function getSmokesAtTime(round: RoundData, t: number): SmokeOccluder[] {
  return getTaggedSmokesAtTime(round, t);
}

function isAbilityShapeSeenByFriendlies(
  friendlies: PlayerSample[],
  ab: RoundData['abilities'][0],
  maxSight: number,
  maxConeRad: number,
  walkMask: WalkabilityMask | null,
  taggedSmokes: TaggedSmokeOccluder[]
): boolean {
  if (ab.type === 'smoke') {
    const otherSmokes = taggedSmokes.filter((s) => s.id !== ab.id);
    const rProbe = Math.max(0.01, ab.radius * 0.72);
    const probes: Array<{ x: number; y: number }> = [
      { x: ab.x, y: ab.y },
      { x: ab.x + rProbe, y: ab.y },
      { x: ab.x - rProbe, y: ab.y },
      { x: ab.x, y: ab.y + rProbe },
      { x: ab.x, y: ab.y - rProbe },
    ];
    for (const pt of probes) {
      if (isPointSeenByFriendlies(friendlies, pt.x, pt.y, maxSight, maxConeRad, walkMask, otherSmokes)) {
        return true;
      }
    }
    return false;
  }
  return Boolean(
    isPointSeenByFriendlies(friendlies, ab.x, ab.y, maxSight, maxConeRad, walkMask, taggedSmokes)
  );
}

function getActiveReconsAtTime(round: RoundData, pov: 'C9' | 'OPP', t: number): RoundData['abilities'] {
  return round.abilities.filter(
    (ab) => ab.team === pov && ab.revealsLocation === true && t >= ab.t && t <= ab.t + 3.8
  );
}

function isPointSeenByFriendlies(
  friendlies: PlayerSample[],
  tx: number,
  ty: number,
  maxRange: number,
  maxConeRad: number,
  walkMask: WalkabilityMask | null,
  activeSmokes: SmokeOccluder[]
): PlayerSample | null {
  for (const ally of friendlies) {
    const dist = Math.hypot(tx - ally.x, ty - ally.y);
    if (dist > maxRange) continue;
    const angleToTarget = Math.atan2(ty - ally.y, tx - ally.x);
    const angleErr = Math.abs(shortestAngleDiff(ally.aimRad, angleToTarget));
    if (angleErr <= maxConeRad && hasClearLos(walkMask, ally.x, ally.y, tx, ty, activeSmokes)) {
      return ally;
    }
  }
  return null;
}

function isDirectObservedMatch(
  friendlies: PlayerSample[],
  enemy: { x: number; y: number },
  walkMask: WalkabilityMask | null,
  activeSmokes: SmokeOccluder[],
  activeFriendlyRecons: RoundData['abilities']
): { spottedBy?: string; reason: 'los' | 'recon'; link?: PovVisibilityReport['sightLinks'][0] } | null {
  // 1. Direct wall- & smoke-occluded Line-of-Sight
  for (const ally of friendlies) {
    const dist = Math.hypot(enemy.x - ally.x, enemy.y - ally.y);
    const maxRange = ally.hasOperator || ally.weapon === 'Operator' ? 0.42 : 0.28;
    if (dist <= maxRange) {
      const angleToEnemy = Math.atan2(enemy.y - ally.y, enemy.x - ally.x);
      const angleErr = Math.abs(shortestAngleDiff(ally.aimRad, angleToEnemy));
      if (angleErr <= 1.08 && hasClearLos(walkMask, ally.x, ally.y, enemy.x, enemy.y, activeSmokes)) {
        return {
          spottedBy: ally.name,
          reason: 'los',
          link: { fromX: ally.x, fromY: ally.y, toX: enemy.x, toY: enemy.y, reason: 'los' },
        };
      }
    }
  }

  // 2. Explicit Recon scan reveal (strictly requires ab.revealsLocation === true)
  for (const rec of activeFriendlyRecons) {
    const d = Math.hypot(enemy.x - rec.x, enemy.y - rec.y);
    if (d <= Math.max(0.11, rec.radius * 2.1)) {
      return { spottedBy: rec.playerName, reason: 'recon' };
    }
  }

  return null;
}

interface ChronologicalPovEvidence {
  observableAbilityIds: Set<string>;
  abilityFirstObservedAt: Map<string, number>;
  onsetObservedAbilityIds: Set<string>;
  casterObservedAbilityIds: Set<string>;
  observableKillIndices: Set<number>;
  observableVictimIndices: Set<number>;
  observableOrbIndices: Set<number>;
  casterObservedOrbIndices: Set<number>;
  plantedActorObserved: boolean;
  defusedActorObserved: boolean;
  lastLkpByEnemyId: Map<string, { t: number; x: number; y: number }>;
}

function getCausalPriorTickFriendlies(round: RoundData, t: number, pov: 'C9' | 'OPP'): PlayerSample[] {
  const ticks = round.ticks;
  let chosen: RoundData['ticks'][0] | null = null;
  for (let i = 0; i < ticks.length; i++) {
    if (ticks[i].t > t) break;
    chosen = ticks[i];
  }
  return chosen ? chosen.players.filter((p) => p.team === pov && p.alive) : [];
}

function getCausalPriorEnemySample(
  round: RoundData,
  t: number,
  name: string,
  team: TeamId
): { tickT: number; player: PlayerSample } | null {
  const ticks = round.ticks;
  let chosen: RoundData['ticks'][0] | null = null;
  for (let i = 0; i < ticks.length; i++) {
    if (ticks[i].t > t) break;
    chosen = ticks[i];
  }
  if (!chosen) return null;
  const pl = chosen.players.find((p) => p.name === name && p.team === team);
  return pl ? { tickT: chosen.t, player: pl } : null;
}

/**
 * Computes strictly causal, event-time team knowledge up to `timeSec`.
 * Blind combat never reveals unseen coordinates or refreshes stale sight timestamps; future ticks never act as prior samples.
 */
function buildChronologicalPovEvidence(
  round: RoundData,
  timeSec: number,
  pov: 'C9' | 'OPP',
  walkMask: WalkabilityMask | null,
  _currentFriendlies: PlayerSample[],
  currentEnemies: PlayerSample[],
  _currentSmokes: SmokeOccluder[]
): ChronologicalPovEvidence {
  const observableAbilityIds = new Set<string>();
  const abilityFirstObservedAt = new Map<string, number>();
  const onsetObservedAbilityIds = new Set<string>();
  const casterObservedAbilityIds = new Set<string>();
  const observableKillIndices = new Set<number>();
  const observableVictimIndices = new Set<number>();
  const observableOrbIndices = new Set<number>();
  const casterObservedOrbIndices = new Set<number>();
  const lastLkpByEnemyId = new Map<string, { t: number; x: number; y: number }>();

  const ticksUpToNow = round.ticks.filter((tk) => tk.t <= timeSec);
  const firstTickT = ticksUpToNow[0]?.t ?? Number.POSITIVE_INFINITY;
  const prefixRound: RoundData =
    ticksUpToNow.length === round.ticks.length ? round : { ...round, ticks: ticksUpToNow };

  // Pre-partition relevant active-window effects up to `timeSec` once (eliminates full ability scans per tick)
  const smokesUpToNow = round.abilities.filter((a) => !a.unlocated && a.type === 'smoke' && a.t <= timeSec);
  const friendlyReconsUpToNow = round.abilities.filter(
    (a) => !a.unlocated && a.team === pov && a.revealsLocation === true && a.t <= timeSec
  );
  const getPrefixTaggedSmokes = (t: number): TaggedSmokeOccluder[] => {
    const out: TaggedSmokeOccluder[] = [];
    for (let i = 0; i < smokesUpToNow.length; i++) {
      const s = smokesUpToNow[i];
      if (t >= s.t && t <= s.t + s.duration) {
        out.push({ id: s.id, x: s.x, y: s.y, radius: s.radius });
      }
    }
    return out;
  };
  const getPrefixRecons = (t: number): RoundData['abilities'] => {
    const out: RoundData['abilities'] = [];
    for (let i = 0; i < friendlyReconsUpToNow.length; i++) {
      const r = friendlyReconsUpToNow[i];
      if (t >= r.t && t <= r.t + 3.8) out.push(r);
    }
    return out;
  };

  const friendliesByTick = ticksUpToNow.map((tk) => tk.players.filter((p) => p.team === pov && p.alive));
  const smokesByTick = ticksUpToNow.map((tk) => getPrefixTaggedSmokes(tk.t));
  const reconsByTick = ticksUpToNow.map((tk) => getPrefixRecons(tk.t));

  // 1. Sampled enemy sighting ledger (direct LOS or explicit revealing recon ONLY)
  for (let ti = 0; ti < ticksUpToNow.length; ti++) {
    const tk = ticksUpToNow[ti];
    const tkFriendlies = friendliesByTick[ti];
    if (tkFriendlies.length === 0) continue;
    const tkSmokes = smokesByTick[ti];
    const tkRecons = reconsByTick[ti];

    for (const pl of tk.players) {
      if (pl.team === pov || !pl.alive) continue;
      if (isDirectObservedMatch(tkFriendlies, pl, walkMask, tkSmokes, tkRecons)) {
        lastLkpByEnemyId.set(pl.id, { t: tk.t, x: pl.x, y: pl.y });
      }
    }
  }

  // Record instant combat damage LKPs ONLY if the shooter itself is observed at that exact prior pose timestamp
  for (const d of round.damageEvents ?? []) {
    if (d.t > timeSec || d.t < firstTickT) continue;
    if (d.attackerTeam === pov) continue;
    const prior = getCausalPriorEnemySample(prefixRound, d.t, d.attacker, d.attackerTeam);
    if (!prior) continue;
    const dFriendlies = getCausalPriorTickFriendlies(prefixRound, prior.tickT, pov);
    const dSmokes = getPrefixTaggedSmokes(prior.tickT);
    const dRecons = getPrefixRecons(prior.tickT);
    if (!isDirectObservedMatch(dFriendlies, prior.player, walkMask, dSmokes, dRecons)) continue;
    const enemyPlayer = currentEnemies.find((e) => e.name === d.attacker && e.team === d.attackerTeam);
    const targetId = enemyPlayer?.id ?? prior.player.id;
    const prev = lastLkpByEnemyId.get(targetId);
    if (!prev || prior.tickT > prev.t) {
      lastLkpByEnemyId.set(targetId, { t: prior.tickT, x: prior.player.x, y: prior.player.y });
    }
  }

  const slicePrefixRoundAt = (t: number): RoundData => {
    const subTicks = ticksUpToNow.filter((tk) => tk.t <= t);
    return subTicks.length === prefixRound.ticks.length ? prefixRound : { ...prefixRound, ticks: subTicks };
  };

  // 2. Chronological, seek-invariant ability observation preserving true earliest firstObservedAt
  for (const ab of round.abilities) {
    if (ab.t > timeSec) continue;
    if (ab.team === pov) {
      observableAbilityIds.add(ab.id);
      abilityFirstObservedAt.set(ab.id, ab.t);
      onsetObservedAbilityIds.add(ab.id);
      casterObservedAbilityIds.add(ab.id);
      continue;
    }
    if (ab.unlocated) continue;
    const maxEnd = Math.min(timeSec, ab.t + ab.duration);
    const maxSight = ab.type === 'smoke' || ab.type === 'wall' ? 0.55 : 0.34;
    let firstObsT: number | null = null;
    let onsetObserved = false;

    const abStartPrefix = slicePrefixRoundAt(ab.t);
    const abStartPlayers = ab.t >= firstTickT ? interpolatePlayers(abStartPrefix, ab.t) : [];
    const abStartFriendlies = abStartPlayers.filter((p) => p.team === pov && p.alive);
    const abTaggedSmokes = getPrefixTaggedSmokes(ab.t);
    if (
      abStartFriendlies.length > 0 &&
      isAbilityShapeSeenByFriendlies(abStartFriendlies, ab, maxSight, 1.25, walkMask, abTaggedSmokes)
    ) {
      firstObsT = ab.t;
      onsetObserved = true;
    }

    if (firstObsT === null && maxEnd >= firstTickT) {
      // Collect ALL discrete ticks + 0.5s deterministic grid checkpoints + maxEnd in strict chronological order
      const scanStart = Math.max(ab.t, firstTickT);
      const candidateTimes = new Set<number>();
      for (let ti = 0; ti < ticksUpToNow.length; ti++) {
        const tt = ticksUpToNow[ti].t;
        if (tt >= scanStart && tt <= maxEnd) candidateTimes.add(tt);
      }
      const startGrid = Math.ceil((scanStart + 0.001) * 2) / 2;
      for (let probeT = startGrid; probeT <= maxEnd + 1e-9; probeT += 0.5) {
        candidateTimes.add(Math.min(maxEnd, +probeT.toFixed(3)));
      }
      if (timeSec <= maxEnd && timeSec >= scanStart) {
        candidateTimes.add(timeSec);
      }
      const orderedTimes = Array.from(candidateTimes).sort((a, b) => a - b);
      for (const pt of orderedTimes) {
        const ptPrefix = slicePrefixRoundAt(pt);
        const pf = interpolatePlayers(ptPrefix, pt).filter((p) => p.team === pov && p.alive);
        if (pf.length === 0) continue;
        if (isAbilityShapeSeenByFriendlies(pf, ab, maxSight, 1.25, walkMask, getPrefixTaggedSmokes(pt))) {
          firstObsT = pt;
          break;
        }
      }
    }

    if (firstObsT !== null) {
      observableAbilityIds.add(ab.id);
      abilityFirstObservedAt.set(ab.id, firstObsT);
      if (onsetObserved) onsetObservedAbilityIds.add(ab.id);
      if (abStartFriendlies.length > 0) {
        const abRecons = getPrefixRecons(ab.t);
        const castLoc =
          ab.castX !== undefined && ab.castY !== undefined
            ? { x: ab.castX, y: ab.castY }
            : abStartPlayers.find((p) => p.name === ab.playerName && p.team === ab.team);
        if (
          castLoc &&
          isDirectObservedMatch(abStartFriendlies, castLoc, walkMask, abTaggedSmokes, abRecons)?.reason === 'los'
        ) {
          casterObservedAbilityIds.add(ab.id);
        }
      }
    }
  }

  // 3. Kill endpoint observations (causal prefix, normal weapon/Op LOS limits only)
  round.kills.forEach((k, idx) => {
    if (k.t > timeSec) return;
    const hasPrefix = k.t >= firstTickT;
    const kPlayersAtT = hasPrefix ? interpolatePlayers(slicePrefixRoundAt(k.t), k.t) : [];
    const kFriendlies = kPlayersAtT.filter((p) => p.team === pov && p.alive);
    const kSmokes = getPrefixTaggedSmokes(k.t);
    const kRecons = getPrefixRecons(k.t);

    if (k.killerTeam === pov) {
      observableKillIndices.add(idx);
    } else if (
      kFriendlies.length > 0 &&
      isDirectObservedMatch(kFriendlies, { x: k.kx, y: k.ky }, walkMask, kSmokes, kRecons)
    ) {
      observableKillIndices.add(idx);
      const killerMatch = currentEnemies.find((e) => e.name === k.killer && e.team === k.killerTeam);
      if (killerMatch) {
        const prev = lastLkpByEnemyId.get(killerMatch.id);
        if (!prev || k.t >= prev.t) {
          lastLkpByEnemyId.set(killerMatch.id, { t: k.t, x: k.kx, y: k.ky });
        }
      }
    }

    if (k.victimTeam === pov) {
      observableVictimIndices.add(idx);
    } else if (
      kFriendlies.length > 0 &&
      isDirectObservedMatch(kFriendlies, { x: k.vx, y: k.vy }, walkMask, kSmokes, kRecons)
    ) {
      observableVictimIndices.add(idx);
    } else {
      const vicMaxEnd = Math.min(timeSec, k.t + 1.5);
      for (let ti = 0; ti < ticksUpToNow.length; ti++) {
        const tk = ticksUpToNow[ti];
        if (tk.t < k.t || tk.t > vicMaxEnd) continue;
        if (isDirectObservedMatch(friendliesByTick[ti], { x: k.vx, y: k.vy }, walkMask, smokesByTick[ti], reconsByTick[ti])) {
          observableVictimIndices.add(idx);
          break;
        }
      }
    }
  });

  // 4. Strictly causal ultimate orb & visual-only captor attribution (requires direct LOS on captor, never recon)
  (round.orbCaptures ?? []).forEach((orb, idx) => {
    if (orb.t > timeSec) return;
    if (orb.team === pov) {
      observableOrbIndices.add(idx);
      casterObservedOrbIndices.add(idx);
      return;
    }
    const orbSmokes = getPrefixTaggedSmokes(orb.t);
    const orbPrefix = slicePrefixRoundAt(orb.t);
    const orbPlayersAtT = orb.t >= firstTickT ? interpolatePlayers(orbPrefix, orb.t) : [];
    const orbStartFriendlies = orbPlayersAtT.filter((p) => p.team === pov && p.alive);
    const orbCaptorAtT = orbPlayersAtT.find((p) => p.name === orb.playerName && p.team === orb.team);
    if (
      orbStartFriendlies.length > 0 &&
      orbCaptorAtT &&
      isDirectObservedMatch(orbStartFriendlies, orbCaptorAtT, walkMask, orbSmokes, [])?.reason === 'los'
    ) {
      observableOrbIndices.add(idx);
      casterObservedOrbIndices.add(idx);
      return;
    }
    if (
      orbStartFriendlies.length > 0 &&
      isPointSeenByFriendlies(orbStartFriendlies, orb.x, orb.y, 0.38, 1.2, walkMask, orbSmokes)
    ) {
      observableOrbIndices.add(idx);
      return;
    }
    const maxEnd = Math.min(timeSec, orb.t + 1.0);
    for (let ti = 0; ti < ticksUpToNow.length; ti++) {
      const tk = ticksUpToNow[ti];
      if (tk.t < orb.t || tk.t > maxEnd) continue;
      if (isPointSeenByFriendlies(friendliesByTick[ti], orb.x, orb.y, 0.38, 1.2, walkMask, smokesByTick[ti])) {
        observableOrbIndices.add(idx);
        break;
      }
    }
  });

  // 5. Event-time Spike actor attribution (visual LOS on planter/defuser at event time only, never recon or retroactive)
  const spikeEvs = round.spikeEvents ?? [];
  const attackerTeam: TeamId = round.c9Side === 'ATK' ? 'C9' : 'OPP';
  const defenderTeam: TeamId = round.c9Side === 'DEF' ? 'C9' : 'OPP';

  const plantedEv = spikeEvs.find((s) => s.type === 'planted' && s.t <= timeSec);
  let plantedActorObserved = false;
  if (plantedEv) {
    if (attackerTeam === pov) {
      plantedActorObserved = true;
    } else if (plantedEv.t >= firstTickT) {
      const pPrefix = slicePrefixRoundAt(plantedEv.t);
      const pPlayers = interpolatePlayers(pPrefix, plantedEv.t);
      const pFriendlies = pPlayers.filter((p) => p.team === pov && p.alive);
      const planter = pPlayers.find((p) => p.name === plantedEv.playerName && p.team === attackerTeam);
      if (
        pFriendlies.length > 0 &&
        planter &&
        isDirectObservedMatch(pFriendlies, planter, walkMask, getPrefixTaggedSmokes(plantedEv.t), [])?.reason === 'los'
      ) {
        plantedActorObserved = true;
      }
    }
  }

  const defusedEv = spikeEvs.find((s) => s.type === 'defused' && s.t <= timeSec);
  let defusedActorObserved = false;
  if (defusedEv) {
    if (defenderTeam === pov) {
      defusedActorObserved = true;
    } else if (defusedEv.t >= firstTickT) {
      const dPrefix = slicePrefixRoundAt(defusedEv.t);
      const dPlayers = interpolatePlayers(dPrefix, defusedEv.t);
      const dFriendlies = dPlayers.filter((p) => p.team === pov && p.alive);
      const defuser = dPlayers.find((p) => p.name === defusedEv.playerName && p.team === defenderTeam);
      if (
        dFriendlies.length > 0 &&
        defuser &&
        isDirectObservedMatch(dFriendlies, defuser, walkMask, getPrefixTaggedSmokes(defusedEv.t), [])?.reason === 'los'
      ) {
        defusedActorObserved = true;
      }
    }
  }

  return {
    observableAbilityIds,
    abilityFirstObservedAt,
    onsetObservedAbilityIds,
    casterObservedAbilityIds,
    observableKillIndices,
    observableVictimIndices,
    observableOrbIndices,
    casterObservedOrbIndices,
    plantedActorObserved,
    defusedActorObserved,
    lastLkpByEnemyId,
  };
}

/**
 * Checks whether an active or historical ability is observable at `timeSec`.
 */
export function isAbilityObservableInPov(
  ab: RoundData['abilities'][0],
  friendlies: PlayerSample[],
  pov: PovMode,
  walkMask: WalkabilityMask | null,
  activeSmokes: SmokeOccluder[] = []
): boolean {
  if (pov === 'ALL' || ab.team === pov) return true;
  const maxSight = ab.type === 'smoke' || ab.type === 'wall' ? 0.55 : 0.34;
  if (ab.type === 'smoke') {
    let excludedSelf = false;
    const otherSmokes = activeSmokes.filter((s) => {
      if (
        !excludedSelf &&
        Math.hypot(s.x - ab.x, s.y - ab.y) <= 1e-4 &&
        Math.abs(s.radius - ab.radius) <= 1e-4
      ) {
        excludedSelf = true;
        return false;
      }
      return true;
    });
    const rProbe = Math.max(0.01, ab.radius * 0.72);
    const probes = [
      { x: ab.x, y: ab.y },
      { x: ab.x + rProbe, y: ab.y },
      { x: ab.x - rProbe, y: ab.y },
      { x: ab.x, y: ab.y + rProbe },
      { x: ab.x, y: ab.y - rProbe },
    ];
    return probes.some((pt) =>
      Boolean(isPointSeenByFriendlies(friendlies, pt.x, pt.y, maxSight, 1.25, walkMask, otherSmokes))
    );
  }
  return Boolean(isPointSeenByFriendlies(friendlies, ab.x, ab.y, maxSight, 1.25, walkMask, activeSmokes));
}

function computePovVisibilityInternal(
  players: PlayerSample[],
  round: RoundData,
  timeSec: number,
  pov: PovMode,
  walkMask: WalkabilityMask | null,
  activeSmokes: SmokeOccluder[],
  evidence?: ChronologicalPovEvidence
): PovVisibilityReport {
  const byPlayerId = new Map<string, EnemyVisibilityState>();
  const soundRings: SoundRingContact[] = [];
  const sightLinks: PovVisibilityReport['sightLinks'] = [];
  const wallMaskDegraded = !walkMask;

  if (pov === 'ALL') {
    const enemies = players.filter((p) => p.alive);
    for (const p of enemies) {
      byPlayerId.set(p.id, {
        playerId: p.id,
        playerName: p.name,
        agent: p.agent,
        status: 'spotted',
        inspectable: true,
      });
    }
    return {
      pov,
      enemiesTotalAlive: enemies.length,
      enemiesSpotted: enemies.length,
      enemiesInFog: 0,
      wallMaskDegraded,
      byPlayerId,
      soundRings,
      sightLinks,
    };
  }

  const friendlies = players.filter((p) => p.team === pov && p.alive);
  const enemies = players.filter((p) => p.team !== pov && p.alive);
  const allTeamEnemies = players.filter((p) => p.team !== pov);
  const ev =
    evidence ??
    buildChronologicalPovEvidence(round, timeSec, pov, walkMask, friendlies, allTeamEnemies, activeSmokes);
  const activeFriendlyRecons = getActiveReconsAtTime(round, pov, timeSec);

  let spottedCount = 0;

  for (const enemy of enemies) {
    const spot = isDirectObservedMatch(friendlies, enemy, walkMask, activeSmokes, activeFriendlyRecons);
    if (spot) {
      spottedCount++;
      if (spot.link) sightLinks.push(spot.link);
      byPlayerId.set(enemy.id, {
        playerId: enemy.id,
        playerName: enemy.name,
        agent: enemy.agent,
        status: 'spotted',
        inspectable: spot.reason === 'los',
        spottedBy: spot.spottedBy,
        spotReason: spot.reason,
      });
      continue;
    }

    // Quantized, anonymized acoustic footstep sector ripple kept STRICTLY outside byPlayerId
    if ((enemy.speedMps ?? 0) >= 4.4) {
      const hearer = friendlies.find((a) => Math.hypot(enemy.x - a.x, enemy.y - a.y) <= 0.11);
      if (hearer) {
        const qx = quantizeSoundCoord(enemy.x);
        const qy = quantizeSoundCoord(enemy.y);
        soundRings.push({ ringId: '', x: qx, y: qy });
      }
    }

    const hit = ev.lastLkpByEnemyId.get(enemy.id);
    if (hit && timeSec - hit.t <= 18 && hit.t <= timeSec) {
      byPlayerId.set(enemy.id, {
        playerId: enemy.id,
        playerName: enemy.name,
        agent: enemy.agent,
        status: 'lkp',
        inspectable: false,
        lkpX: hit.x,
        lkpY: hit.y,
        lkpAgeSec: +(timeSec - hit.t).toFixed(1),
      });
    } else {
      byPlayerId.set(enemy.id, {
        playerId: enemy.id,
        playerName: enemy.name,
        agent: enemy.agent,
        status: 'unknown',
        inspectable: false,
      });
    }
  }

  // Sort & re-index soundRings deterministically by quantized coord so array order never reflects roster order
  soundRings.sort((a, b) => a.x - b.x || a.y - b.y);
  for (let i = 0; i < soundRings.length; i++) {
    soundRings[i].ringId = `sound-${i}`;
  }

  return {
    pov,
    enemiesTotalAlive: enemies.length,
    enemiesSpotted: spottedCount,
    enemiesInFog: Math.max(0, enemies.length - spottedCount),
    wallMaskDegraded,
    byPlayerId,
    soundRings,
    sightLinks,
  };
}

/**
 * Computes realistic Team-POV Fog of War visibility at `timeSec` strictly from
 * chronological observable evidence (wall/smoke LOS, explicit recon scans, instant combat LKP,
 * and anonymized quantized acoustic ripples).
 */
export function computePovVisibility(
  players: PlayerSample[],
  round: RoundData,
  timeSec: number,
  pov: PovMode,
  walkMask: WalkabilityMask | null = null,
  activeSmokes: SmokeOccluder[] = []
): PovVisibilityReport {
  return computePovVisibilityInternal(players, round, timeSec, pov, walkMask, activeSmokes);
}

/**
 * Computes live Team Utility Resource Budget strictly from events <= `timeSec`.
 * Hides unobserved enemy casts and hides enemy orb count in Fog POV.
 */
export function computeDualResourceBudget(
  players: PlayerSample[],
  round: RoundData,
  timeSec: number,
  pov: PovMode = 'ALL',
  observableAbilityIds?: Set<string>
): DualResourceBudget {
  const buildTeam = (team: TeamId): TeamResourceBudget => {
    const canSeeFullTeam = pov === 'ALL' || team === pov;
    const spentEvents = round.abilities.filter(
      (a) =>
        a.team === team &&
        a.t <= timeSec &&
        (canSeeFullTeam || (observableAbilityIds ? observableAbilityIds.has(a.id) : false))
    );
    const smokesUsed = spentEvents.filter((a) => a.type === 'smoke' || a.category === 'smoke').length;
    const placeablesUsed = spentEvents.filter((a) => a.category === 'placeable').length;
    const orbsCaptured = canSeeFullTeam
      ? (round.orbCaptures ?? []).filter((o) => o.team === team && o.t <= timeSec).length
      : null;

    const aliveTeam = canSeeFullTeam ? players.filter((p) => p.team === team && p.alive) : [];
    const heavyWeaponsAlive = aliveTeam.filter(
      (p) => p.hasOperator || p.hasOdin || p.weapon === 'Operator' || p.weapon === 'Odin'
    ).length;

    const PRIOR_NOMINAL_ROUND_UTILITY = 18;
    const utilSpent = spentEvents.length;
    const utilTotal = Math.max(PRIOR_NOMINAL_ROUND_UTILITY, utilSpent);
    const utilRemaining = Math.max(0, utilTotal - utilSpent);

    return {
      team,
      utilSpent,
      utilRemaining,
      utilTotal,
      smokesUsed,
      placeablesUsed,
      orbsCaptured,
      heavyWeaponsAlive,
    };
  };

  return {
    c9: buildTeam('C9'),
    opp: buildTeam('OPP'),
  };
}

/**
 * Computes one unified team-knowledge frame for canvas drawing, hit-testing,
 * rosters, spotlight, resource budget, and live story narration.
 */
export function derivePovFrameState(
  round: RoundData,
  timeSec: number,
  pov: PovMode,
  walkMask: WalkabilityMask | null
): PovFrameState {
  const roundSettled = isRoundSettledAtTime(round, timeSec);
  const ticksUpToTime = round.ticks.filter((tk) => tk.t <= timeSec);
  const causalRound: RoundData =
    ticksUpToTime.length === round.ticks.length ? round : { ...round, ticks: ticksUpToTime };
  const players = interpolatePlayers(pov === 'ALL' ? round : causalRound, timeSec);
  const activeAbilities = getActiveAbilities(round, timeSec);
  const activeSmokes: SmokeOccluder[] = activeAbilities
    .filter((a) => !a.event.unlocated && a.event.type === 'smoke')
    .map((a) => ({ x: a.event.x, y: a.event.y, radius: a.event.radius }));
  const killedVictimNamesByNow = new Set(
    round.kills.filter((k) => k.t <= timeSec).map((k) => k.victim)
  );

  if (pov === 'ALL') {
    const observableAbilityIds = new Set(
      round.abilities.filter((a) => a.t <= timeSec).map((a) => a.id)
    );
    const abilityFirstObservedAt = new Map(
      round.abilities.filter((a) => a.t <= timeSec).map((a) => [a.id, a.t])
    );
    const onsetObservedAbilityIds = new Set(observableAbilityIds);
    const observableKillIndices = new Set(
      round.kills.map((k, idx) => (k.t <= timeSec ? idx : -1)).filter((i) => i >= 0)
    );
    const observableVictimIndices = new Set(observableKillIndices);
    const observableOrbIndices = new Set(
      (round.orbCaptures ?? []).map((o, idx) => (o.t <= timeSec ? idx : -1)).filter((i) => i >= 0)
    );
    const inspectablePlayerIds = new Set(players.map((p) => p.id));
    const povVis = computePovVisibilityInternal(players, round, timeSec, 'ALL', walkMask, activeSmokes);
    return {
      pov,
      roundSettled,
      players,
      activeAbilities,
      displayAbilities: activeAbilities.map((a) => ({
        ...a,
        onsetObserved: true,
        observedAtSec: a.event.t,
      })),
      activeSmokes,
      observableAbilityIds,
      abilityFirstObservedAt,
      onsetObservedAbilityIds,
      casterObservedAbilityIds: new Set(observableAbilityIds),
      observableKillIndices,
      observableVictimIndices,
      observableOrbIndices,
      casterObservedOrbIndices: new Set(observableOrbIndices),
      plantedPointKnown: true,
      plantedActorObserved: true,
      defusedActorObserved: true,
      inspectablePlayerIds,
      povVis,
      visiblePlayerIds: new Set(players.map((p) => p.id)),
      visiblePlayers: players,
      visibleAlivePlayers: players.filter((p) => p.alive),
      visibleDeadPlayers: players.filter((p) => !p.alive),
      killedVictimNamesByNow,
    };
  }

  const friendliesNow = players.filter((p) => p.team === pov && p.alive);
  const enemiesAll = players.filter((p) => p.team !== pov);
  const ev = buildChronologicalPovEvidence(
    causalRound,
    timeSec,
    pov,
    walkMask,
    friendliesNow,
    enemiesAll,
    activeSmokes
  );
  const povVis = computePovVisibilityInternal(
    players,
    causalRound,
    timeSec,
    pov,
    walkMask,
    activeSmokes,
    ev
  );

  // Track the chronologically latest observed death per victim so corpses keep observed death coordinates cleanly
  const latestKillByVictimKey = new Map<string, { idx: number; kill: RoundData['kills'][0] }>();
  round.kills.forEach((k, idx) => {
    if (k.t <= timeSec) {
      const key = `${k.victimTeam}:${k.victim}`;
      const prev = latestKillByVictimKey.get(key);
      if (!prev || k.t >= prev.kill.t) {
        latestKillByVictimKey.set(key, { idx, kill: k });
      }
    }
  });

  const inspectablePlayerIds = new Set<string>();
  const visiblePlayerIds = new Set<string>();
  const visiblePlayers: PlayerSample[] = [];
  const visibleAlivePlayers: PlayerSample[] = [];
  const visibleDeadPlayers: PlayerSample[] = [];

  for (const p of players) {
    if (p.team === pov) {
      inspectablePlayerIds.add(p.id);
      visiblePlayerIds.add(p.id);
      visiblePlayers.push(p);
      if (p.alive) visibleAlivePlayers.push(p);
      else visibleDeadPlayers.push(p);
      continue;
    }

    if (p.alive) {
      const visState = povVis.byPlayerId.get(p.id);
      if (visState?.status !== 'spotted') continue;
      visiblePlayerIds.add(p.id);
      if (visState.inspectable) {
        inspectablePlayerIds.add(p.id);
        visiblePlayers.push(p);
        visibleAlivePlayers.push(p);
      } else {
        // Explicit allowlisted display record for non-inspectable recon contact (never spreads hidden HP/econ/weapon/speed)
        const masked: PlayerSample = {
          id: p.id,
          name: p.name,
          team: p.team,
          agent: p.agent,
          role: p.role,
          x: p.x,
          y: p.y,
          aimRad: 0,
          hp: 0,
          alive: true,
          weapon: 'Unknown',
          hasSpike: false,
          speedMps: 0,
          staminaMode: 'still',
          money: 0,
          loadoutValue: 0,
          netWorth: 0,
          hasOperator: false,
          hasOdin: false,
          ultReady: false,
          abilityCharges: 0,
          redacted: true,
        };
        visiblePlayers.push(masked);
        visibleAlivePlayers.push(masked);
      }
    } else {
      const lastKillEntry = latestKillByVictimKey.get(`${p.team}:${p.name}`);
      if (!lastKillEntry || !ev.observableVictimIndices.has(lastKillEntry.idx)) continue;
      visiblePlayerIds.add(p.id);
      // Freeze corpse at observed death coordinates (never track post-death sample drift)
      const maskedDead: PlayerSample = {
        id: p.id,
        name: p.name,
        team: p.team,
        agent: p.agent,
        role: p.role,
        x: lastKillEntry.kill.vx,
        y: lastKillEntry.kill.vy,
        aimRad: 0,
        hp: 0,
        alive: false,
        weapon: 'Unknown',
        hasSpike: false,
        speedMps: 0,
        staminaMode: 'still',
        money: 0,
        loadoutValue: 0,
        netWorth: 0,
        hasOperator: false,
        hasOdin: false,
        ultReady: false,
        abilityCharges: 0,
        redacted: true,
      };
      visiblePlayers.push(maskedDead);
      visibleDeadPlayers.push(maskedDead);
    }
  }

  // Redact hidden enemy caster identity, origins, AND ALL hidden onset timers regardless of caster observation
  const displayAbilities: ActiveAbilityState[] = activeAbilities
    .filter((a) => !a.event.unlocated && (a.event.team === pov || ev.observableAbilityIds.has(a.event.id)))
    .map((a) => {
      const isOwn = a.event.team === pov;
      const onsetObs = isOwn || ev.onsetObservedAbilityIds.has(a.event.id);
      const obsAt = ev.abilityFirstObservedAt.get(a.event.id) ?? timeSec;
      const elapsed = onsetObs ? a.elapsed : 0;
      const remaining = onsetObs ? a.remaining : 0;
      const progress = onsetObs ? a.progress : 0;

      if (isOwn || ev.casterObservedAbilityIds.has(a.event.id)) {
        const redactedEvent = onsetObs
          ? a.event
          : {
              ...a.event,
              t: obsAt,
              duration: 0,
            };
        return {
          event: redactedEvent,
          elapsed,
          remaining,
          progress,
          onsetObserved: onsetObs,
          observedAtSec: obsAt,
        };
      }
      // Strict allowlist for unobserved-caster effect (omits castX/Y, 3D view, velocityCmS, supplementQuality)
      const safeEv = a.event;
      return {
        event: {
          id: safeEv.id,
          t: onsetObs ? safeEv.t : obsAt,
          duration: onsetObs ? safeEv.duration : 0,
          team: safeEv.team,
          agent: 'Unknown',
          playerName: 'Enemy Utility',
          type: safeEv.type,
          x: safeEv.x,
          y: safeEv.y,
          radius: safeEv.radius,
          endX: safeEv.endX,
          endY: safeEv.endY,
          zone: safeEv.zone,
          abilityId: safeEv.abilityId,
          abilityName: safeEv.abilityName,
          category: safeEv.category,
          revealsLocation: safeEv.revealsLocation,
          positionPrecision: safeEv.positionPrecision,
          preRoundSetup: safeEv.preRoundSetup,
        },
        elapsed,
        remaining,
        progress,
        onsetObserved: onsetObs,
        observedAtSec: obsAt,
      };
    });

  const spikeEvs = round.spikeEvents ?? [];
  const plantedEv = spikeEvs.find((s) => s.type === 'planted' && s.t <= timeSec);
  const attackerTeam: TeamId = round.c9Side === 'ATK' ? 'C9' : 'OPP';
  const defenderTeam: TeamId = round.c9Side === 'DEF' ? 'C9' : 'OPP';
  const defusedByOwnTeam = spikeEvs.some((s) => s.type === 'defused' && s.t <= timeSec && defenderTeam === pov);
  const settledSpikeT = spikeEvs.reduce<number | undefined>(
    (acc, s) =>
      (s.type === 'defused' || s.type === 'detonated') && s.t <= timeSec
        ? acc === undefined || s.t < acc
          ? s.t
          : acc
        : acc,
    undefined
  );
  const plantObsCeiling = Math.min(timeSec, settledSpikeT ?? timeSec);
  // Only live sightings strictly BEFORE defuse/detonation resolution disclose exact Spike coordinates
  const plantedPointKnown = !plantedEv
    ? true
    : defusedByOwnTeam ||
      attackerTeam === pov ||
      Boolean(
        settledSpikeT === undefined &&
          isPointSeenByFriendlies(
            friendliesNow,
            plantedEv.x,
            plantedEv.y,
            0.42,
            1.25,
            walkMask,
            activeSmokes
          )
      ) ||
      ticksUpToPlantObserved(causalRound, plantedEv, plantObsCeiling, pov, walkMask);

  return {
    pov,
    roundSettled,
    players,
    activeAbilities,
    displayAbilities,
    activeSmokes,
    observableAbilityIds: ev.observableAbilityIds,
    abilityFirstObservedAt: ev.abilityFirstObservedAt,
    onsetObservedAbilityIds: ev.onsetObservedAbilityIds,
    casterObservedAbilityIds: ev.casterObservedAbilityIds,
    observableKillIndices: ev.observableKillIndices,
    observableVictimIndices: ev.observableVictimIndices,
    observableOrbIndices: ev.observableOrbIndices,
    casterObservedOrbIndices: ev.casterObservedOrbIndices,
    plantedPointKnown,
    plantedActorObserved: ev.plantedActorObserved,
    defusedActorObserved: ev.defusedActorObserved,
    inspectablePlayerIds,
    povVis,
    visiblePlayerIds,
    visiblePlayers,
    visibleAlivePlayers,
    visibleDeadPlayers,
    killedVictimNamesByNow,
  };
}

function ticksUpToPlantObserved(
  round: RoundData,
  plantedEv: RoundData['spikeEvents'][0],
  timeSec: number,
  pov: 'C9' | 'OPP',
  walkMask: WalkabilityMask | null
): boolean {
  for (let i = 0; i < round.ticks.length; i++) {
    const tk = round.ticks[i];
    if (tk.t < plantedEv.t || tk.t > timeSec) continue;
    const fs = tk.players.filter((p) => p.team === pov && p.alive);
    if (isPointSeenByFriendlies(fs, plantedEv.x, plantedEv.y, 0.42, 1.25, walkMask, getSmokesAtTime(round, tk.t))) {
      return true;
    }
  }
  return false;
}

/**
 * Returns segmented movement trails broken across unobserved Fog intervals,
 * long sample gaps, OR transient smoke obstructions anywhere along a leg.
 */
export function getPovScopedPlayerTrail(
  round: RoundData,
  player: PlayerSample,
  timeSec: number,
  windowSec: number,
  pov: PovMode,
  walkMask: WalkabilityMask | null,
  currentVisible: boolean
): Array<Array<{ x: number; y: number; t: number }>> {
  if (pov === 'ALL' || player.team === pov) {
    const pts = getPlayerTrail(round, player.id, timeSec, windowSec);
    return pts.length > 1 ? [pts] : [];
  }
  const minT = Math.max(0, timeSec - windowSec);
  const segments: Array<Array<{ x: number; y: number; t: number }>> = [];
  let currentSeg: Array<{ x: number; y: number; t: number; friendlies: PlayerSample[] }> = [];

  const prefixTicks = round.ticks.filter((tk) => tk.t <= timeSec);
  const prefixRound: RoundData =
    prefixTicks.length === round.ticks.length ? round : { ...round, ticks: prefixTicks };

  const isContinuousLegVisible = (
    a: { x: number; y: number; t: number; friendlies: PlayerSample[] },
    b: { x: number; y: number; t: number }
  ): boolean => {
    const span = b.t - a.t;
    if (span > 1.6) return false;
    // Sample densely (<= 0.08s) AND at all smoke/recon onset/expiry midpoints inside (a.t, b.t)
    const probeTimes = new Set<number>();
    const uniformCount = Math.max(2, Math.ceil(span / 0.08));
    for (let s = 1; s < uniformCount; s++) {
      probeTimes.add(+(a.t + (span * s) / uniformCount).toFixed(4));
    }
    const boundaryTimes: number[] = [a.t, b.t];
    for (const ab of round.abilities) {
      if (ab.type !== 'smoke' && !(ab.team === pov && ab.revealsLocation === true)) continue;
      const endT = ab.t + (ab.type === 'smoke' ? ab.duration : 3.8);
      if (ab.t > a.t && ab.t < b.t) boundaryTimes.push(ab.t);
      if (endT > a.t && endT < b.t) boundaryTimes.push(endT);
    }
    boundaryTimes.sort((x, y) => x - y);
    for (let bi = 1; bi < boundaryTimes.length; bi++) {
      if (boundaryTimes[bi] - boundaryTimes[bi - 1] > 1e-4) {
        probeTimes.add(+((boundaryTimes[bi - 1] + boundaryTimes[bi]) / 2).toFixed(4));
      }
    }

    for (const subT of probeTimes) {
      const subPlayers = interpolatePlayers(prefixRound, subT);
      const subFriendlies = subPlayers.filter((p) => p.team === pov && p.alive);
      const subEnemy = subPlayers.find((p) => p.id === player.id);
      if (!subEnemy || !subEnemy.alive) {
        return false;
      }
      const subSmokes = getSmokesAtTime(round, subT);
      const subRecons = getActiveReconsAtTime(round, pov, subT);
      if (!isDirectObservedMatch(subFriendlies, { x: subEnemy.x, y: subEnemy.y }, walkMask, subSmokes, subRecons)) {
        return false;
      }
    }
    return true;
  };

  for (const tick of round.ticks) {
    if (tick.t < minT) continue;
    if (tick.t > timeSec) break;
    const sample = tick.players.find((s) => s.id === player.id);
    if (!sample || !sample.alive) {
      if (currentSeg.length > 1) segments.push(currentSeg.map(({ x, y, t }) => ({ x, y, t })));
      currentSeg = [];
      continue;
    }
    const tickFriendlies = tick.players.filter((p) => p.team === pov && p.alive);
    const activeSmokesAtTick = getSmokesAtTime(round, tick.t);
    const tickRecons = getActiveReconsAtTime(round, pov, tick.t);
    const spottedAtTick = isDirectObservedMatch(
      tickFriendlies,
      sample,
      walkMask,
      activeSmokesAtTick,
      tickRecons
    );
    if (spottedAtTick) {
      const nextPt = { x: sample.x, y: sample.y, t: tick.t, friendlies: tickFriendlies };
      if (
        currentSeg.length > 0 &&
        !isContinuousLegVisible(currentSeg[currentSeg.length - 1], nextPt)
      ) {
        if (currentSeg.length > 1) segments.push(currentSeg.map(({ x, y, t }) => ({ x, y, t })));
        currentSeg = [];
      }
      currentSeg.push(nextPt);
    } else {
      if (currentSeg.length > 1) segments.push(currentSeg.map(({ x, y, t }) => ({ x, y, t })));
      currentSeg = [];
    }
  }
  if (currentVisible && currentSeg.length > 0 && timeSec > currentSeg[currentSeg.length - 1].t) {
    const endPt = { x: player.x, y: player.y, t: timeSec };
    if (isContinuousLegVisible(currentSeg[currentSeg.length - 1], endPt)) {
      currentSeg.push({ ...endPt, friendlies: currentSeg[currentSeg.length - 1].friendlies });
    }
  }
  if (currentSeg.length > 1) segments.push(currentSeg.map(({ x, y, t }) => ({ x, y, t })));
  return segments;
}
