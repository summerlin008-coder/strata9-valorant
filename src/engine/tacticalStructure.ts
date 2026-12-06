import { MAP_BLUEPRINTS, nearestCallout, worldDistanceMeters } from '../maps/mapGeometry';
import {
  castSingleLosRay,
  VAL_SPEED_KNIFE_MPS,
  type SmokeOccluder,
  type WalkabilityMask,
} from './losEngine';
import type { KillEvent, MapId, PlayerSample, RoundData, TeamId } from '../types/telemetry';

export interface CrossfirePair {
  team: TeamId;
  playerA: string;
  playerB: string;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  focalX: number;
  focalY: number;
  angleDeg: number;
  zone: string;
}

export interface TradePair {
  team: TeamId;
  playerA: string;
  playerB: string;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  distanceMeters: number;
}

export interface LurkOrAnchorUnit {
  playerId: string;
  playerName: string;
  team: TeamId;
  roleKind: 'lurk' | 'anchor';
  x: number;
  y: number;
  zone: string;
  nearestMateMeters: number;
}

export interface LocalOverloadInfo {
  lane: string;
  atkCount: number;
  defCount: number;
  favors: TeamId;
  nearestRotatorName: string | null;
  rotateEtaSec: number | null;
}

export interface TacticalFrameAnalysis {
  crossfires: CrossfirePair[];
  tradePairs: TradePair[];
  isolatedUnits: LurkOrAnchorUnit[];
  atkFormation: string;
  defFormation: string;
  overload: LocalOverloadInfo | null;
  reasoningEn: string;
  reasoningZh: string;
}

export interface AnnotatedKill {
  kill: KillEvent;
  tradeStatus: 'traded' | 'untraded';
  tradedInSec?: number;
  refragTimeSec?: number;
  traderName?: string;
}

function classifyLane(mapId: MapId, u: number, v: number): 'A' | 'Mid' | 'B' | 'C' {
  const bp = MAP_BLUEPRINTS[mapId];
  const hasC = bp.sites.some((s) => s.site === 'C');
  const zone = nearestCallout(mapId, u, v).toLowerCase();

  if (zone.includes('mid') || zone.includes('courtyard') || zone.includes('catwalk') || zone.includes('pizza') || zone.includes('market') || zone.includes('garage')) {
    return 'Mid';
  }
  if (zone.startsWith('a-') || zone.startsWith('a ') || zone.includes('tree') || zone.includes('heaven') || zone.includes('garden')) {
    return 'A';
  }
  if (hasC && (zone.startsWith('c-') || zone.startsWith('c '))) {
    return 'C';
  }
  if (zone.startsWith('b-') || zone.startsWith('b ') || zone.includes('boat')) {
    return 'B';
  }

  // Fallback by vertical band on official orientation (A top, Mid center, B/C bottom)
  if (v < 0.34) return 'A';
  if (hasC && v > 0.68) return 'C';
  if (v > 0.62) return 'B';
  return 'Mid';
}

/**
 * Ray-ray closest intersection for two 2D segments (p1->p2) and (p3->p4).
 * Returns intersection point if rays intersect within segment bounds.
 */
function segmentIntersection(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  x4: number,
  y4: number
): { x: number; y: number } | null {
  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(denom) < 1e-7) return null;
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;
  if (t >= 0.12 && t <= 1.0 && u >= 0.12 && u <= 1.0) {
    return {
      x: x1 + t * (x2 - x1),
      y: y1 + t * (y2 - y1),
    };
  }
  return null;
}

/**
 * Annotates every kill in a round with whether it was traded within 4.0s
 * (refrag discipline) or left untraded (isolated spacing error).
 */
export function annotateKillChains(round: RoundData): AnnotatedKill[] {
  return round.kills.map((k, idx) => {
    let bestTrade: { idx: number; kill: KillEvent; dt: number } | null = null;
    round.kills.forEach((k2, j) => {
      if (j === idx) return;
      const dt = k2.t - k.t;
      if (dt < 0 || dt > 4.0) return;
      if (dt === 0 && j < idx) return; // Same-ms earlier array entry cannot refrag a later kill
      if (k2.victim !== k.killer || k2.victimTeam !== k.killerTeam || k2.killerTeam !== k.victimTeam) return;
      if (
        !bestTrade ||
        k2.t < bestTrade.kill.t ||
        (k2.t === bestTrade.kill.t && j < bestTrade.idx)
      ) {
        bestTrade = { idx: j, kill: k2, dt };
      }
    });
    if (bestTrade !== null) {
      const hit: { idx: number; kill: KillEvent; dt: number } = bestTrade;
      return {
        kill: k,
        tradeStatus: 'traded',
        tradedInSec: Number(hit.dt.toFixed(1)),
        refragTimeSec: hit.kill.t,
        traderName: hit.kill.killer,
      };
    }
    return {
      kill: k,
      tradeStatus: 'untraded',
    };
  });
}

/**
 * Computes live military/esports tactical structure at a single moment:
 * Crossfire pairs (犄角), Trade pairs (补枪组), Lurkers/Solo Anchors (单挂牵制),
 * Lane formation splits, Local numerical overloads with exact Rotate ETA, and
 * 1-sentence tactical reasoning.
 */
export function analyzeTacticalFrame(
  players: PlayerSample[],
  round: RoundData,
  mapId: MapId,
  walkMask: WalkabilityMask | null = null,
  activeSmokes: SmokeOccluder[] = [],
  povFiltered = false
): TacticalFrameAnalysis {
  const alive = players.filter((p) => p.alive);
  const byTeam: Record<TeamId, PlayerSample[]> = {
    C9: alive.filter((p) => p.team === 'C9'),
    OPP: alive.filter((p) => p.team === 'OPP'),
  };

  const atkTeam: TeamId = round.c9Side === 'ATK' ? 'C9' : 'OPP';
  const defTeam: TeamId = round.c9Side === 'DEF' ? 'C9' : 'OPP';

  // 1. Precompute LOS endpoints for crossfire geometry (skipping redacted/unknown-aim contacts)
  const rayEnds = new Map<string, { x: number; y: number }>();
  for (const p of alive) {
    if (p.redacted || !Number.isFinite(p.aimRad)) continue;
    const range = p.hasOperator || p.weapon === 'Operator' ? 0.3 : 0.19;
    rayEnds.set(p.id, castSingleLosRay(walkMask, p.x, p.y, p.aimRad, range, activeSmokes));
  }

  const crossfires: CrossfirePair[] = [];
  const tradePairs: TradePair[] = [];
  const isolatedUnits: LurkOrAnchorUnit[] = [];

  for (const team of ['C9', 'OPP'] as TeamId[]) {
    const mates = byTeam[team];
    const isAtk = team === atkTeam;

    let teamTradePairs = 0;
    // Pairwise analysis: Crossfires & Trade spacing
    for (let i = 0; i < mates.length; i++) {
      for (let j = i + 1; j < mates.length; j++) {
        const a = mates[i];
        const b = mates[j];
        const distM = worldDistanceMeters(mapId, a.x, a.y, b.x, b.y);

        // Trade-ready duo spacing (3.5m..12.5m), capped per team so both sides get representation
        if (distM >= 3.5 && distM <= 12.5 && teamTradePairs < 4) {
          teamTradePairs++;
          tradePairs.push({
            team,
            playerA: a.name,
            playerB: b.name,
            ax: a.x,
            ay: a.y,
            bx: b.x,
            by: b.y,
            distanceMeters: +distM.toFixed(1),
          });
        }

        // Crossfire (犄角交叉火力): separated by 7m..38m with intersecting sightlines at 32°..148°
        if (distM >= 7 && distM <= 38) {
          const endA = rayEnds.get(a.id);
          const endB = rayEnds.get(b.id);
          if (!endA || !endB) continue;
          const hit = segmentIntersection(a.x, a.y, endA.x, endA.y, b.x, b.y, endB.x, endB.y);
          if (hit) {
            const vAx = hit.x - a.x;
            const vAy = hit.y - a.y;
            const vBx = hit.x - b.x;
            const vBy = hit.y - b.y;
            const magA = Math.hypot(vAx, vAy);
            const magB = Math.hypot(vBx, vBy);
            if (magA > 0.015 && magB > 0.015) {
              const cosTheta = Math.max(-1, Math.min(1, (vAx * vBx + vAy * vBy) / (magA * magB)));
              const angleDeg = Math.round((Math.acos(cosTheta) * 180) / Math.PI);
              if (angleDeg >= 32 && angleDeg <= 148) {
                crossfires.push({
                  team,
                  playerA: a.name,
                  playerB: b.name,
                  ax: a.x,
                  ay: a.y,
                  bx: b.x,
                  by: b.y,
                  focalX: +hit.x.toFixed(4),
                  focalY: +hit.y.toFixed(4),
                  angleDeg,
                  zone: nearestCallout(mapId, hit.x, hit.y),
                });
              }
            }
          }
        }
      }
    }

    // Isolated Lurkers (ATK) & Solo Anchors (DEF): nearest alive teammate >= 25m away
    if (mates.length >= 2) {
      for (const p of mates) {
        let minDist = Infinity;
        for (const other of mates) {
          if (other.id === p.id) continue;
          const d = worldDistanceMeters(mapId, p.x, p.y, other.x, other.y);
          if (d < minDist) minDist = d;
        }
        if (minDist >= 25) {
          isolatedUnits.push({
            playerId: p.id,
            playerName: p.name,
            team,
            roleKind: isAtk ? 'lurk' : 'anchor',
            x: p.x,
            y: p.y,
            zone: nearestCallout(mapId, p.x, p.y),
            nearestMateMeters: +minDist.toFixed(1),
          });
        }
      }
    }
  }

  // Deduplicate to top 2 strongest crossfires per team (closest to ideal 90° angle)
  const sortedCrossfires = [
    ...crossfires
      .filter((c) => c.team === 'C9')
      .sort((a, b) => Math.abs(90 - a.angleDeg) - Math.abs(90 - b.angleDeg))
      .slice(0, 2),
    ...crossfires
      .filter((c) => c.team === 'OPP')
      .sort((a, b) => Math.abs(90 - a.angleDeg) - Math.abs(90 - b.angleDeg))
      .slice(0, 2),
  ];

  // 2. Lane Formation Split (A-Mid-B or A-B-C)
  const bp = MAP_BLUEPRINTS[mapId];
  const hasC = bp.sites.some((s) => s.site === 'C');
  const laneKeys: Array<'A' | 'Mid' | 'B' | 'C'> = hasC ? ['A', 'B', 'C'] : ['A', 'Mid', 'B'];

  const atkCounts: Record<string, number> = { A: 0, Mid: 0, B: 0, C: 0 };
  const defCounts: Record<string, number> = { A: 0, Mid: 0, B: 0, C: 0 };
  const laneCentroids: Record<string, { sx: number; sy: number; n: number }> = {};

  for (const p of byTeam[atkTeam]) {
    let lane = classifyLane(mapId, p.x, p.y);
    if (hasC && lane === 'Mid') lane = 'B';
    atkCounts[lane]++;
    if (!laneCentroids[lane]) laneCentroids[lane] = { sx: 0, sy: 0, n: 0 };
    laneCentroids[lane].sx += p.x;
    laneCentroids[lane].sy += p.y;
    laneCentroids[lane].n++;
  }
  for (const p of byTeam[defTeam]) {
    let lane = classifyLane(mapId, p.x, p.y);
    if (hasC && lane === 'Mid') lane = 'B';
    defCounts[lane]++;
  }

  const atkFormation = laneKeys.map((k) => atkCounts[k]).join('-');
  const defFormation = laneKeys.map((k) => defCounts[k]).join('-');

  // 3. Detect Local Numerical Overload & Nearest Rotator ETA
  let overload: LocalOverloadInfo | null = null;
  let bestDiff = 2; // strictly require >= +2 local manpower edge (e.g. 3v1 or 4v2)
  for (const lane of laneKeys) {
    const aN = atkCounts[lane];
    const dN = defCounts[lane];
    const diff = aN - dN;
    if (aN >= 3 && diff >= bestDiff) {
      bestDiff = diff;
      const centroid = laneCentroids[lane];
      const cx = centroid ? centroid.sx / centroid.n : 0.5;
      const cy = centroid ? centroid.sy / centroid.n : 0.5;

      // Nearest defender NOT currently in this lane (rotator)
      let nearestRotatorName: string | null = null;
      let nearestDistM = Infinity;
      for (const d of byTeam[defTeam]) {
        let dLane = classifyLane(mapId, d.x, d.y);
        if (hasC && dLane === 'Mid') dLane = 'B';
        if (dLane === lane) continue;
        const dm = worldDistanceMeters(mapId, d.x, d.y, cx, cy);
        if (dm < nearestDistM) {
          nearestDistM = dm;
          nearestRotatorName = d.name;
        }
      }
      overload = {
        lane: lane === 'Mid' ? 'Mid' : `${lane}-Site`,
        atkCount: aN,
        defCount: dN,
        favors: atkTeam,
        nearestRotatorName,
        rotateEtaSec:
          nearestRotatorName && nearestDistM < 200
            ? +(nearestDistM / VAL_SPEED_KNIFE_MPS).toFixed(1)
            : null,
      };
    }
  }

  // 4. Synthesize 1-sentence tactical reasoning (why this frame is strategy, NOT a mob brawl)
  const lurker = isolatedUnits.find((u) => u.roleKind === 'lurk');
  const anchor = isolatedUnits.find((u) => u.roleKind === 'anchor');
  const defCross = sortedCrossfires.filter((c) => c.team === defTeam);

  let reasoningEn = `Formation ATK ${atkFormation} vs DEF ${defFormation}`;
  let reasoningZh = `实时阵型：进攻 ${atkFormation} 对 防守 ${defFormation}`;

  if (overload) {
    const etaEn =
      overload.nearestRotatorName && overload.rotateEtaSec
        ? ` (${overload.nearestRotatorName} rotate ETA ${overload.rotateEtaSec}s)`
        : '';
    const etaZh =
      overload.nearestRotatorName && overload.rotateEtaSec
        ? `（${overload.nearestRotatorName} 支援需 ${overload.rotateEtaSec}s）`
        : '';
    const overloadScopeEn = povFiltered ? 'observed overload' : 'local overload';
    const overloadScopeZh = povFiltered ? '可见局部多打少' : '局部多打少';
    reasoningEn += ` · ${overload.lane} ${overload.atkCount}v${overload.defCount} ${overloadScopeEn}${etaEn}`;
    reasoningZh += ` · ${overload.lane} 形成 ${overload.atkCount}v${overload.defCount} ${overloadScopeZh}${etaZh}`;
  } else if (defCross.length > 0) {
    reasoningEn += ` · ${defCross[0].playerA}+${defCross[0].playerB} ${defCross[0].angleDeg}° crossfire locking ${defCross[0].zone}`;
    reasoningZh += ` · ${defCross[0].playerA} 与 ${defCross[0].playerB} 在 ${defCross[0].zone} 架起 ${defCross[0].angleDeg}° 犄角交叉火力`;
  }

  if (lurker) {
    reasoningEn += povFiltered
      ? ` · ${lurker.playerName} isolated in observed view at ${lurker.zone} (${lurker.nearestMateMeters}m split)`
      : ` · ${lurker.playerName} lurking ${lurker.zone} (${lurker.nearestMateMeters}m split)`;
    reasoningZh += povFiltered
      ? ` · ${lurker.playerName} 已观测单走 ${lurker.zone}（距已知队友 ${lurker.nearestMateMeters}m）`
      : ` · ${lurker.playerName} 单挂 ${lurker.zone} 牵制断后（距大部队 ${lurker.nearestMateMeters}m）`;
  } else if (anchor && !overload) {
    reasoningEn += povFiltered
      ? ` · ${anchor.playerName} isolated in observed view at ${anchor.zone}`
      : ` · ${anchor.playerName} solo-anchoring ${anchor.zone}`;
    reasoningZh += povFiltered
      ? ` · ${anchor.playerName} 已观测单防 ${anchor.zone}`
      : ` · ${anchor.playerName} 孤点钉守 ${anchor.zone}`;
  }

  return {
    crossfires: sortedCrossfires,
    tradePairs,
    isolatedUnits,
    atkFormation,
    defFormation,
    overload,
    reasoningEn,
    reasoningZh,
  };
}
