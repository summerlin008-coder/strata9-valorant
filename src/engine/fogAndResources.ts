import { shortestAngleDiff } from './gridParser';
import {
  isWalkableNorm,
  type SmokeOccluder,
  type WalkabilityMask,
} from './losEngine';
import type { PlayerSample, RoundData, TeamId } from '../types/telemetry';

export type PovMode = 'ALL' | 'C9' | 'OPP';

export interface EnemyVisibilityState {
  playerId: string;
  playerName: string;
  agent: string;
  status: 'spotted' | 'lkp' | 'unknown';
  spottedBy?: string;
  spotReason?: 'los' | 'recon' | 'combat' | 'sound';
  lkpX?: number;
  lkpY?: number;
  lkpAgeSec?: number;
}

export interface PovVisibilityReport {
  pov: PovMode;
  enemiesTotalAlive: number;
  enemiesSpotted: number;
  enemiesInFog: number;
  byPlayerId: Map<string, EnemyVisibilityState>;
  sightLinks: Array<{
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    reason: 'los' | 'recon' | 'combat' | 'sound';
  }>;
}

export interface TeamResourceBudget {
  team: TeamId;
  utilSpent: number;
  utilRemaining: number;
  utilTotal: number;
  smokesUsed: number;
  placeablesUsed: number;
  orbsCaptured: number;
  heavyWeaponsAlive: number;
}

export interface DualResourceBudget {
  c9: TeamResourceBudget;
  opp: TeamResourceBudget;
}

/**
 * Checks whether an unobstructed straight line-of-sight exists between (x1, y1) and (x2, y2)
 * without crossing a solid wall pixel (mask === 0) or an active smoke sphere.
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
  if (dist < 0.004) return true;

  const step = mask ? 1 / mask.width : 0.008;
  const steps = Math.max(4, Math.ceil(dist / step));

  for (let i = 2; i < steps - 1; i++) {
    const frac = i / steps;
    const u = x1 + dx * frac;
    const v = y1 + dy * frac;

    for (let s = 0; s < smokes.length; s++) {
      const sm = smokes[s];
      const rEff = sm.radius * 0.9;
      if ((u - sm.x) ** 2 + (v - sm.y) ** 2 <= rEff * rEff) {
        return false;
      }
    }

    if (mask && !isWalkableNorm(mask, u, v)) {
      return false;
    }
  }
  return true;
}

/**
 * Computes realistic Team-POV Fog of War visibility at `timeSec`, including
 * wall- & smoke-occluded sightlines, Recon scans, gunfire/combat reveals,
 * loud footstep cues, and Last-Known-Position (LKP) ghosts for unspotted enemies.
 */
export function computePovVisibility(
  players: PlayerSample[],
  round: RoundData,
  timeSec: number,
  pov: PovMode,
  walkMask: WalkabilityMask | null = null,
  activeSmokes: SmokeOccluder[] = []
): PovVisibilityReport {
  const byPlayerId = new Map<string, EnemyVisibilityState>();
  const sightLinks: PovVisibilityReport['sightLinks'] = [];

  if (pov === 'ALL') {
    const enemies = players.filter((p) => p.alive);
    for (const p of enemies) {
      byPlayerId.set(p.id, {
        playerId: p.id,
        playerName: p.name,
        agent: p.agent,
        status: 'spotted',
      });
    }
    return {
      pov,
      enemiesTotalAlive: enemies.length,
      enemiesSpotted: enemies.length,
      enemiesInFog: 0,
      byPlayerId,
      sightLinks,
    };
  }

  const friendlies = players.filter((p) => p.team === pov && p.alive);
  const enemies = players.filter((p) => p.team !== pov && p.alive);

  // Recent friendly recon pings (within last 3.5s)
  const activeFriendlyRecons = round.abilities.filter(
    (ab) => ab.team === pov && ab.type === 'recon' && timeSec >= ab.t && timeSec <= ab.t + 3.8
  );

  let spottedCount = 0;

  for (const enemy of enemies) {
    let spotted = false;
    let spottedBy: string | undefined;
    let spotReason: 'los' | 'recon' | 'combat' | 'sound' | undefined;

    // 1. Direct wall- & smoke-occluded Line-of-Sight from any alive teammate
    for (const ally of friendlies) {
      const dist = Math.hypot(enemy.x - ally.x, enemy.y - ally.y);
      const maxRange = ally.hasOperator || ally.weapon === 'Operator' ? 0.42 : 0.28;
      if (dist <= maxRange) {
        const angleToEnemy = Math.atan2(enemy.y - ally.y, enemy.x - ally.x);
        const angleErr = Math.abs(shortestAngleDiff(ally.aimRad, angleToEnemy));
        if (angleErr <= 1.08 && hasClearLos(walkMask, ally.x, ally.y, enemy.x, enemy.y, activeSmokes)) {
          spotted = true;
          spottedBy = ally.name;
          spotReason = 'los';
          sightLinks.push({
            fromX: ally.x,
            fromY: ally.y,
            toX: enemy.x,
            toY: enemy.y,
            reason: 'los',
          });
          break;
        }
      }
    }

    // 2. Friendly Recon scan reveal
    if (!spotted) {
      for (const rec of activeFriendlyRecons) {
        const d = Math.hypot(enemy.x - rec.x, enemy.y - rec.y);
        if (d <= Math.max(0.11, rec.radius * 2.1)) {
          spotted = true;
          spottedBy = rec.playerName;
          spotReason = 'recon';
          break;
        }
      }
    }

    // 3. Recent combat / gunfire / kill reveal (within 2.2s)
    if (!spotted) {
      const recentKill = round.kills.find(
        (k) => k.killer === enemy.name && timeSec >= k.t && timeSec <= k.t + 2.4
      );
      const recentDmg = (round.damageEvents ?? []).find(
        (d) =>
          (d.attacker === enemy.name || d.victim === enemy.name) &&
          timeSec >= d.t &&
          timeSec <= d.t + 2.0
      );
      if (recentKill || recentDmg) {
        spotted = true;
        spotReason = 'combat';
      }
    }

    // 4. Close audible running footsteps (within ~16m = 0.11 norm)
    if (!spotted && (enemy.speedMps ?? 0) >= 4.4) {
      const hearer = friendlies.find(
        (a) => Math.hypot(enemy.x - a.x, enemy.y - a.y) <= 0.11
      );
      if (hearer) {
        spotted = true;
        spottedBy = hearer.name;
        spotReason = 'sound';
      }
    }

    if (spotted) {
      spottedCount++;
      byPlayerId.set(enemy.id, {
        playerId: enemy.id,
        playerName: enemy.name,
        agent: enemy.agent,
        status: 'spotted',
        spottedBy,
        spotReason,
      });
      continue;
    }

    // Not spotted right now -> search for most recent Last-Known-Position (LKP) from prior ability/kill/damage within 18s
    let lkpT = -1;
    let lkpX: number | undefined;
    let lkpY: number | undefined;

    for (const k of round.kills) {
      if (k.killer === enemy.name && k.t < timeSec && k.t > lkpT) {
        lkpT = k.t;
        lkpX = k.kx;
        lkpY = k.ky;
      }
    }
    for (const ab of round.abilities) {
      if (ab.playerName === enemy.name && ab.t < timeSec && ab.t > lkpT && ab.t > 0.5) {
        lkpT = ab.t;
        lkpX = ab.castX ?? ab.x;
        lkpY = ab.castY ?? ab.y;
      }
    }

    if (lkpT >= 0 && timeSec - lkpT <= 18 && lkpX !== undefined && lkpY !== undefined) {
      byPlayerId.set(enemy.id, {
        playerId: enemy.id,
        playerName: enemy.name,
        agent: enemy.agent,
        status: 'lkp',
        lkpX,
        lkpY,
        lkpAgeSec: +(timeSec - lkpT).toFixed(1),
      });
    } else {
      byPlayerId.set(enemy.id, {
        playerId: enemy.id,
        playerName: enemy.name,
        agent: enemy.agent,
        status: 'unknown',
      });
    }
  }

  return {
    pov,
    enemiesTotalAlive: enemies.length,
    enemiesSpotted: spottedCount,
    enemiesInFog: enemies.length - spottedCount,
    byPlayerId,
    sightLinks,
  };
}

/**
 * Computes real-time Team Utility Resource Budget & Depletion at `timeSec`
 * so the Coach immediately sees utility constraints driving pauses, fakes, and executes.
 */
export function computeDualResourceBudget(
  players: PlayerSample[],
  round: RoundData,
  timeSec: number
): DualResourceBudget {
  const buildTeam = (team: TeamId): TeamResourceBudget => {
    const spentEvents = round.abilities.filter((a) => a.team === team && a.t <= timeSec);
    const totalEventsInRound = round.abilities.filter((a) => a.team === team).length;
    const smokesUsed = spentEvents.filter((a) => a.type === 'smoke' || a.category === 'smoke').length;
    const placeablesUsed = spentEvents.filter((a) => a.category === 'placeable').length;
    const orbsCaptured = (round.orbCaptures ?? []).filter(
      (o) => o.team === team && o.t <= timeSec
    ).length;

    const aliveTeam = players.filter((p) => p.team === team && p.alive);
    const heavyWeaponsAlive = aliveTeam.filter(
      (p) => p.hasOperator || p.hasOdin || p.weapon === 'Operator' || p.weapon === 'Odin'
    ).length;

    // Standard 5-agent VALORANT round carries ~15-18 total utility charges (or higher if recharges occurred)
    const utilTotal = Math.max(15, totalEventsInRound + 3);
    const utilSpent = spentEvents.length;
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
