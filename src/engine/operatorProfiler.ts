import { nearestCallout } from '../maps/mapGeometry';
import type { MatchSeries, TeamId } from '../types/telemetry';
import type { SideFilter, TimeWindowFilter } from './utilityIntel';

export type HeavyWeaponFilter = 'all' | 'operator' | 'odin';
export type AngleStance = 'aggressive' | 'passive';

export interface OperatorFilter {
  team: TeamId;
  side: SideFilter;
  weapon: HeavyWeaponFilter;
  timeWindow: TimeWindowFilter;
}

export interface OperatorAnglePoint {
  id: string;
  roundNumber: number;
  t: number;
  timeWindow: '0-20' | '20-40' | '40+';
  side: 'ATK' | 'DEF';
  playerName: string;
  agent: string;
  weapon: 'Operator' | 'Odin';
  x: number;
  y: number;
  aimRad: number;
  zone: string;
  stance: AngleStance;
}

export interface HeavyHolderSummary {
  playerName: string;
  agent: string;
  weapon: 'Operator' | 'Odin';
  roundsHeld: number;
  kills: number;
  firstBloods: number;
}

export interface OperatorAngleCluster {
  id: string;
  playerName: string;
  agent: string;
  weapon: 'Operator' | 'Odin';
  zone: string;
  stance: AngleStance;
  roundsPresent: number;
  totalHeavyRounds: number;
  roundRatePct: number;
  earlyPct0to20: number;
  midPct20to40: number;
  latePct40Plus: number;
  meanX: number;
  meanY: number;
  meanAimRad: number;
  proofRoundNumber: number;
  proofTimeSec: number;
  summaryEn: string;
  summaryZh: string;
  counterEn: string;
  counterZh: string;
  samples: OperatorAnglePoint[];
}

export interface OperatorProfileReport {
  teamName: string;
  eligibleRounds: number;
  opRounds: number;
  odinRounds: number;
  heavyRounds: number;
  opRatePct: number;
  odinRatePct: number;
  holders: HeavyHolderSummary[];
  possessionShifted: boolean;
  windowAggression: {
    early0to20Pct: number;
    mid20to40Pct: number;
    late40PlusPct: number;
    earlyCount: number;
    midCount: number;
    lateCount: number;
  };
  headlineEn: string;
  headlineZh: string;
  clusters: OperatorAngleCluster[];
  points: OperatorAnglePoint[];
}

function getWindowBucket(t: number): '0-20' | '20-40' | '40+' {
  if (t <= 20) return '0-20';
  if (t <= 40) return '20-40';
  return '40+';
}

const AGGRESSIVE_ZONE_KEYWORDS = [
  'main',
  'long',
  'courtyard',
  'catwalk',
  'mid top',
  'lobby',
  'garage',
  'window',
  'tree',
  'tile',
  'arcade',
  'boba',
  'mound',
  'rubble',
  'elbow',
];

function classifyAngleStance(
  side: 'ATK' | 'DEF',
  u: number,
  zone: string,
  t: number
): AngleStance {
  const z = zone.toLowerCase();
  const isForwardZone = AGGRESSIVE_ZONE_KEYWORDS.some((kw) => z.includes(kw));
  if (side === 'DEF') {
    // On official Riot orientation, DEF Spawn sits on the left (u ~ 0.13) and ATK Spawn on right (u ~ 0.82).
    // Pushing forward into Main/Mid/Long (u >= 0.36) or contesting choke early is an aggressive Op angle.
    if (isForwardZone || u >= 0.36 || (t <= 18 && u >= 0.32)) {
      return 'aggressive';
    }
    return 'passive';
  }
  // ATK holding forward space past mid-map early
  if (u <= 0.56 || isForwardZone) {
    return 'aggressive';
  }
  return 'passive';
}

function circularMeanRad(angles: number[]): number {
  if (angles.length === 0) return 0;
  let sx = 0;
  let sy = 0;
  for (const a of angles) {
    sx += Math.cos(a);
    sy += Math.sin(a);
  }
  return Math.atan2(sy, sx);
}

export function analyzeOperatorProfile(
  series: MatchSeries,
  filter: OperatorFilter
): OperatorProfileReport {
  const isSelf = filter.team === 'C9';
  const teamName = isSelf ? series.c9TeamName : series.oppTeamName;

  const eligibleRoundsList = series.rounds.filter((r) => {
    const teamSide: 'ATK' | 'DEF' =
      filter.team === 'C9' ? r.c9Side : r.c9Side === 'ATK' ? 'DEF' : 'ATK';
    return filter.side === 'ALL' || teamSide === filter.side;
  });
  const eligibleRounds = eligibleRoundsList.length;

  const opRoundSet = new Set<number>();
  const odinRoundSet = new Set<number>();
  const heavyRoundSet = new Set<number>();

  const holderStats = new Map<string, HeavyHolderSummary & { roundSet: Set<number> }>();
  const opHoldersDistinct = new Set<string>();
  const allSamples: OperatorAnglePoint[] = [];

  for (const r of eligibleRoundsList) {
    const teamSide: 'ATK' | 'DEF' =
      filter.team === 'C9' ? r.c9Side : r.c9Side === 'ATK' ? 'DEF' : 'ATK';

    // Track per-round heavy kills
    const killsByPlayerWeapon = new Map<string, { kills: number; fb: number }>();
    for (const k of r.kills) {
      if (k.killerTeam !== filter.team) continue;
      const wLow = k.weapon.toLowerCase();
      if (wLow === 'operator' || wLow === 'odin') {
        const key = `${k.killer}|${wLow === 'operator' ? 'Operator' : 'Odin'}`;
        const cur = killsByPlayerWeapon.get(key) ?? { kills: 0, fb: 0 };
        cur.kills += 1;
        if (k.firstBlood) cur.fb += 1;
        killsByPlayerWeapon.set(key, cur);
      }
    }

    // Sample heavy-weapon positions at ~3s intervals per round so 1Hz/5Hz stays balanced
    const lastSampledSecByPlayer = new Map<string, number>();

    for (const tk of r.ticks) {
      for (const p of tk.players) {
        if (p.team !== filter.team || !p.alive) continue;
        const isOp = Boolean(p.hasOperator || p.weapon.toLowerCase() === 'operator');
        const isOdin = Boolean(p.hasOdin || p.weapon.toLowerCase() === 'odin');
        if (!isOp && !isOdin) continue;

        const weaponLabel: 'Operator' | 'Odin' = isOp ? 'Operator' : 'Odin';
        if (isOp) {
          opRoundSet.add(r.roundNumber);
          opHoldersDistinct.add(`${p.name}:${p.agent}`);
        }
        if (isOdin) {
          odinRoundSet.add(r.roundNumber);
        }

        if (filter.weapon === 'operator' && weaponLabel !== 'Operator') continue;
        if (filter.weapon === 'odin' && weaponLabel !== 'Odin') continue;

        heavyRoundSet.add(r.roundNumber);

        const hKey = `${p.name}|${weaponLabel}`;
        let holder = holderStats.get(hKey);
        if (!holder) {
          holder = {
            playerName: p.name,
            agent: p.agent,
            weapon: weaponLabel,
            roundsHeld: 0,
            kills: 0,
            firstBloods: 0,
            roundSet: new Set<number>(),
          };
          holderStats.set(hKey, holder);
        }
        if (!holder.roundSet.has(r.roundNumber)) {
          holder.roundSet.add(r.roundNumber);
          holder.roundsHeld = holder.roundSet.size;
          const ks = killsByPlayerWeapon.get(hKey);
          if (ks) {
            holder.kills += ks.kills;
            holder.firstBloods += ks.fb;
          }
        }

        // Skip buy-wall spawn seconds (t < 3s) for angle profiling
        if (tk.t < 3.0) continue;
        const prevT = lastSampledSecByPlayer.get(hKey) ?? -99;
        if (tk.t - prevT < 3.5) continue;
        lastSampledSecByPlayer.set(hKey, tk.t);

        const winBucket = getWindowBucket(tk.t);
        const zone = nearestCallout(series.map, p.x, p.y);
        const stance = classifyAngleStance(teamSide, p.x, zone, tk.t);

        allSamples.push({
          id: `op-r${r.roundNumber}-${p.id}-${tk.t.toFixed(1)}`,
          roundNumber: r.roundNumber,
          t: tk.t,
          timeWindow: winBucket,
          side: teamSide,
          playerName: p.name,
          agent: p.agent,
          weapon: weaponLabel,
          x: p.x,
          y: p.y,
          aimRad: p.aimRad,
          zone,
          stance,
        });
      }
    }
  }

  // Time-window aggression breakdown (before applying timeWindow filter so comparison stays full)
  const earlySamples = allSamples.filter((s) => s.timeWindow === '0-20');
  const midSamples = allSamples.filter((s) => s.timeWindow === '20-40');
  const lateSamples = allSamples.filter((s) => s.timeWindow === '40+');

  const aggPct = (arr: OperatorAnglePoint[]) =>
    arr.length > 0
      ? Math.round((arr.filter((x) => x.stance === 'aggressive').length / arr.length) * 100)
      : 0;

  const windowAggression = {
    early0to20Pct: aggPct(earlySamples),
    mid20to40Pct: aggPct(midSamples),
    late40PlusPct: aggPct(lateSamples),
    earlyCount: earlySamples.length,
    midCount: midSamples.length,
    lateCount: lateSamples.length,
  };

  const filteredPoints =
    filter.timeWindow === 'all'
      ? allSamples
      : allSamples.filter((s) => s.timeWindow === filter.timeWindow);

  // Cluster by (playerName, weapon, zone)
  const totalHeavyRounds = Math.max(1, heavyRoundSet.size);
  const bucketMap = new Map<string, OperatorAnglePoint[]>();
  for (const pt of filteredPoints) {
    const key = `${pt.playerName}|${pt.weapon}|${pt.zone}`;
    let arr = bucketMap.get(key);
    if (!arr) {
      arr = [];
      bucketMap.set(key, arr);
    }
    arr.push(pt);
  }

  const clusters: OperatorAngleCluster[] = [];
  for (const [key, samples] of bucketMap.entries()) {
    const first = samples[0];
    const roundsSet = new Set(samples.map((s) => s.roundNumber));
    const roundsPresent = roundsSet.size;
    const roundRatePct = Math.round((roundsPresent / totalHeavyRounds) * 100);

    // Compare 0-20s vs 20-40s vs 40+ presence in this exact zone across all heavy rounds
    const zoneAll = allSamples.filter(
      (s) =>
        s.playerName === first.playerName &&
        s.weapon === first.weapon &&
        s.zone === first.zone
    );
    const rEarly = new Set(zoneAll.filter((s) => s.timeWindow === '0-20').map((s) => s.roundNumber)).size;
    const rMid = new Set(zoneAll.filter((s) => s.timeWindow === '20-40').map((s) => s.roundNumber)).size;
    const rLate = new Set(zoneAll.filter((s) => s.timeWindow === '40+').map((s) => s.roundNumber)).size;

    const earlyPct0to20 = Math.round((rEarly / totalHeavyRounds) * 100);
    const midPct20to40 = Math.round((rMid / totalHeavyRounds) * 100);
    const latePct40Plus = Math.round((rLate / totalHeavyRounds) * 100);

    const aggVotes = samples.filter((s) => s.stance === 'aggressive').length;
    const stance: AngleStance = aggVotes >= samples.length / 2 ? 'aggressive' : 'passive';

    const meanX = +(samples.reduce((a, s) => a + s.x, 0) / samples.length).toFixed(4);
    const meanY = +(samples.reduce((a, s) => a + s.y, 0) / samples.length).toFixed(4);
    const meanAimRad = +circularMeanRad(samples.map((s) => s.aimRad)).toFixed(4);

    const sorted = [...samples].sort((a, b) => a.roundNumber - b.roundNumber || a.t - b.t);
    const proof = sorted[0];

    const stanceEn = stance === 'aggressive' ? 'aggressive' : 'passive';
    const stanceZh = stance === 'aggressive' ? '前压激进' : '稳健深点';

    const counterEn = isSelf
      ? `Self-Scout: ${first.playerName}'s ${first.weapon} repeats ${first.zone} (${earlyPct0to20}% in 0–20s). Swap opening lane or delay peek timing.`
      : stance === 'aggressive'
        ? `Smoke off ${first.zone} line or jump-spot bait the first shot, then flash-repeek with a 2-man trade.`
        : `Avoid dry-peeking ${first.zone}; force ${first.playerName} off the pixel angle with Recon / Drone / Molotov before scaling.`;

    const counterZh = isSelf
      ? `自检预警：${first.playerName} 的 ${first.weapon} 在 0–20s 高频重复架 ${first.zone}（${earlyPct0to20}%），建议错开开局站位防对手针对。`
      : stance === 'aggressive'
        ? `用烟雾切断 ${first.zone} 枪线或跳看骗出第一枪，随即双人闪光同步拉出补枪。`
        : `切忌干拉 ${first.zone} 狙击位，用探测箭/无人机或火弹先把 ${first.playerName} 逼离死架点再进点。`;

    clusters.push({
      id: key,
      playerName: first.playerName,
      agent: first.agent,
      weapon: first.weapon,
      zone: first.zone,
      stance,
      roundsPresent,
      totalHeavyRounds,
      roundRatePct,
      earlyPct0to20,
      midPct20to40,
      latePct40Plus,
      meanX,
      meanY,
      meanAimRad,
      proofRoundNumber: proof.roundNumber,
      proofTimeSec: proof.t,
      summaryEn: `${first.playerName} (${first.agent}) holds ${stanceEn} ${first.weapon} angles at ${first.zone}: ${earlyPct0to20}% in 0–20s, ${midPct20to40}% in 20–40s (${roundsPresent}/${totalHeavyRounds} heavy rounds).`,
      summaryZh: `${first.playerName}（${first.agent}）持 ${first.weapon} 在 ${first.zone} 采取${stanceZh}架枪：0–20s 占比 ${earlyPct0to20}%，20–40s 占比 ${midPct20to40}%（${roundsPresent}/${totalHeavyRounds} 个重枪回合）。`,
      counterEn,
      counterZh,
      samples: sorted,
    });
  }

  clusters.sort(
    (a, b) =>
      b.roundsPresent - a.roundsPresent ||
      b.earlyPct0to20 - a.earlyPct0to20 ||
      b.samples.length - a.samples.length
  );

  const holders = Array.from(holderStats.values())
    .map(({ roundSet: _rs, ...rest }) => rest)
    .sort((a, b) => b.roundsHeld - a.roundsHeld || b.kills - a.kills);

  const primary = holders[0];
  const topCluster = clusters[0];
  const opRatePct = eligibleRounds > 0 ? Math.round((opRoundSet.size / eligibleRounds) * 100) : 0;
  const odinRatePct =
    eligibleRounds > 0 ? Math.round((odinRoundSet.size / eligibleRounds) * 100) : 0;

  let headlineEn = `No Operator or Odin rounds detected for ${teamName} under current filters.`;
  let headlineZh = `当前筛选条件下未检测到 ${teamName} 的冥驹或奥丁回合。`;

  if (primary && topCluster) {
    headlineEn = `${teamName}'s primary ${primary.weapon} (${primary.playerName}, ${primary.agent}) appears in ${primary.roundsHeld}/${eligibleRounds} rounds (${Math.round((primary.roundsHeld / Math.max(1, eligibleRounds)) * 100)}%) — holds ${topCluster.stance} angles at ${topCluster.zone} (${topCluster.earlyPct0to20}% in 0–20s vs ${topCluster.midPct20to40}% in 20–40s).`;
    headlineZh = `${teamName} 主力 ${primary.weapon}（${primary.playerName} · ${primary.agent}）出镜 ${primary.roundsHeld}/${eligibleRounds} 回合（${Math.round((primary.roundsHeld / Math.max(1, eligibleRounds)) * 100)}%）——核心架点在 ${topCluster.zone}（0–20s 占 ${topCluster.earlyPct0to20}%，20–40s 占 ${topCluster.midPct20to40}%）。`;
  }

  return {
    teamName,
    eligibleRounds,
    opRounds: opRoundSet.size,
    odinRounds: odinRoundSet.size,
    heavyRounds: heavyRoundSet.size,
    opRatePct,
    odinRatePct,
    holders,
    possessionShifted: opHoldersDistinct.size > 1,
    windowAggression,
    headlineEn,
    headlineZh,
    clusters: clusters.slice(0, 12),
    points: filteredPoints,
  };
}
