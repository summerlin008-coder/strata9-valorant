import type {
  AbilityCategory,
  AbilityEvent,
  MatchSeries,
  SupplementQuality,
  TeamId,
} from '../types/telemetry';

export type SideFilter = 'ALL' | 'ATK' | 'DEF';
export type TimeWindowFilter = 'all' | '0-20' | '20-40' | '40+';

export interface UtilityFilter {
  team: TeamId;
  side: SideFilter;
  category: 'all' | AbilityCategory;
  timeWindow: TimeWindowFilter;
  playerName: string; // 'ALL' or specific player name
  abilityId: string; // 'ALL' or specific abilityId
}

export interface UtilityCastPoint {
  id: string;
  roundNumber: number;
  t: number;
  side: 'ATK' | 'DEF';
  team: TeamId;
  playerName: string;
  agent: string;
  abilityId: string;
  abilityName: string;
  category: AbilityCategory;
  castX: number;
  castY: number;
  landX: number;
  landY: number;
  inferredLanding: boolean;
  has3DView: boolean;
  preRoundSetup: boolean;
  zone: string;
  supplementQuality: SupplementQuality;
}

export interface UtilityCluster {
  id: string;
  playerName: string;
  agent: string;
  abilityId: string;
  abilityName: string;
  category: AbilityCategory;
  zone: string;
  side: SideFilter;
  castsCount: number;
  roundsHit: number;
  eligibleRounds: number;
  roundRatePct: number;
  avgSec: number;
  meanCastX: number;
  meanCastY: number;
  meanLandX: number;
  meanLandY: number;
  has3DAim: boolean;
  proofRoundNumber: number;
  proofTimeSec: number;
  insightEn: string;
  insightZh: string;
  counterEn: string;
  counterZh: string;
  casts: UtilityCastPoint[];
}

export interface UtilityIntelReport {
  teamName: string;
  eligibleRounds: number;
  totalCasts: number;
  allCategoryTotal: number;
  supplementCoveragePct: number;
  categoryCounts: Record<AbilityCategory, number>;
  availablePlayers: string[];
  availableAbilities: Array<{ id: string; name: string; category: AbilityCategory }>;
  clusters: UtilityCluster[];
  points: UtilityCastPoint[];
}

/** Category 1 official priority order (Placeables first!) */
export const CATEGORY_PRIORITY: Record<AbilityCategory, number> = {
  placeable: 1,
  recon: 2,
  smoke: 3,
  stall: 4,
  flash: 5,
  ultimate: 6,
  movement: 7,
  unknown: 8,
};

function inferCategoryFallback(ab: AbilityEvent): AbilityCategory {
  if (ab.category) return ab.category;
  if (ab.type === 'wall') return 'placeable';
  if (ab.type === 'recon') return 'recon';
  if (ab.type === 'smoke') return 'smoke';
  if (ab.type === 'flash') return 'flash';
  return 'stall';
}

function matchesTimeWindow(t: number, win: TimeWindowFilter): boolean {
  if (win === 'all') return true;
  if (win === '0-20') return t <= 20;
  if (win === '20-40') return t > 20 && t <= 40;
  return t > 40;
}

function buildCounterRecommendation(
  category: AbilityCategory,
  abilityName: string,
  zone: string,
  isSelfScout: boolean
): { en: string; zh: string } {
  if (isSelfScout) {
    return {
      en: `Self-Scout risk: opponents can pre-clear ${abilityName} at ${zone}. Mix setup timings or shift anchor offset every 2–3 rounds.`,
      zh: `自检风险：对手可提前排掉 ${zone} 的 ${abilityName}，建议每 2–3 回合微调摆放点位或延迟释放时机。`,
    };
  }
  switch (category) {
    case 'placeable':
      return {
        en: `Pre-break ${abilityName} in ${zone} with Sova Shock / KAY/O Knife or bait-trigger before site entry.`,
        zh: `进点前用猎枭电击箭 / KAY/O 飞刀或假脚步提前骗掉 ${zone} 的 ${abilityName}，再提速进点。`,
      };
    case 'recon':
      return {
        en: `Pre-aim ${zone} recon line or hold quiet off-angle behind cover until the info scan expires.`,
        zh: `提前架好 ${zone} 探测落点秒打，或先缩掩体静步避开首轮信息扫描再反推。`,
      };
    case 'smoke':
      return {
        en: `Wait out the 15s ${zone} smoke timer, flash through its edge with a trade pair, or pivot opposite lane.`,
        zh: `可等 ${zone} 烟雾 15 秒消散再打、双人闪光穿烟互换，或顺势静音转点避开封烟窗口。`,
      };
    case 'stall':
      return {
        en: `Bait ${abilityName} early with jump-peeks in ${zone}, then re-hit once stall charges are exhausted.`,
        zh: `在 ${zone} 用跳看假动作先骗出 ${abilityName}，等拖延道具交空后再二次提速强攻。`,
      };
    case 'flash':
      return {
        en: `Play anti-flash crossfire in ${zone} (one player tucked looking wall, partner swings on pop).`,
        zh: `在 ${zone} 站防闪交叉位（一人背墙躲闪，队友听弹闪声音同步拉出反架）。`,
      };
    default:
      return {
        en: `Track ${abilityName} timing in ${zone} and counter-scale immediately when cooldown begins.`,
        zh: `盯紧 ${zone} 的 ${abilityName} 释放窗口，在技能进入冷却的瞬间反推控图。`,
      };
  }
}

export function analyzeUtilityPlacement(
  series: MatchSeries,
  filter: UtilityFilter
): UtilityIntelReport {
  const isSelfScout = filter.team === 'C9';
  const teamName = isSelfScout ? series.c9TeamName : series.oppTeamName;

  const eligibleRoundsList = series.rounds.filter((r) => {
    const teamSide: 'ATK' | 'DEF' =
      filter.team === 'C9' ? r.c9Side : r.c9Side === 'ATK' ? 'DEF' : 'ATK';
    return filter.side === 'ALL' || teamSide === filter.side;
  });
  const eligibleRounds = Math.max(1, eligibleRoundsList.length);

  const categoryCounts: Record<AbilityCategory, number> = {
    placeable: 0,
    recon: 0,
    smoke: 0,
    stall: 0,
    flash: 0,
    ultimate: 0,
    movement: 0,
    unknown: 0,
  };

  const playerSet = new Set<string>();
  const abilityMap = new Map<string, { id: string; name: string; category: AbilityCategory }>();
  const allTeamPoints: UtilityCastPoint[] = [];

  for (const r of eligibleRoundsList) {
    const teamSide: 'ATK' | 'DEF' =
      filter.team === 'C9' ? r.c9Side : r.c9Side === 'ATK' ? 'DEF' : 'ATK';

    for (const ab of r.abilities) {
      if (ab.team !== filter.team) continue;
      const cat = inferCategoryFallback(ab);
      const abId = (ab.abilityId || ab.type).toLowerCase();
      const abName = ab.abilityName || ab.type.toUpperCase();

      playerSet.add(ab.playerName);
      if (!abilityMap.has(abId)) {
        abilityMap.set(abId, { id: abId, name: abName, category: cat });
      }

      if (filter.playerName !== 'ALL' && ab.playerName !== filter.playerName) continue;
      if (filter.abilityId !== 'ALL' && abId !== filter.abilityId) continue;
      if (!matchesTimeWindow(ab.t, filter.timeWindow)) continue;

      categoryCounts[cat] = (categoryCounts[cat] ?? 0) + 1;

      if (ab.unlocated) continue;
      if (filter.category !== 'all' && cat !== filter.category) continue;

      allTeamPoints.push({
        id: ab.id,
        roundNumber: r.roundNumber,
        t: ab.t,
        side: teamSide,
        team: ab.team,
        playerName: ab.playerName,
        agent: ab.agent,
        abilityId: abId,
        abilityName: abName,
        category: cat,
        castX: ab.castX ?? ab.x,
        castY: ab.castY ?? ab.y,
        landX: ab.x,
        landY: ab.y,
        inferredLanding: Boolean(ab.inferredLanding),
        has3DView: Boolean(ab.has3DView),
        preRoundSetup: Boolean(ab.preRoundSetup),
        zone: ab.zone,
        supplementQuality: ab.supplementQuality ?? 'grid_only',
      });
    }
  }

  // Group into spatial/tactical clusters by (playerName, abilityId, zone)
  const bucketMap = new Map<string, UtilityCastPoint[]>();
  for (const pt of allTeamPoints) {
    const key = `${pt.playerName}|${pt.abilityId}|${pt.zone}`;
    let arr = bucketMap.get(key);
    if (!arr) {
      arr = [];
      bucketMap.set(key, arr);
    }
    arr.push(pt);
  }

  const clusters: UtilityCluster[] = [];
  for (const [key, casts] of bucketMap.entries()) {
    const first = casts[0];
    const distinctRounds = new Set(casts.map((c) => c.roundNumber));
    const roundsHit = distinctRounds.size;
    const roundRatePct = Math.round((roundsHit / eligibleRounds) * 100);
    const avgSec = +(casts.reduce((a, c) => a + c.t, 0) / casts.length).toFixed(1);
    const meanCastX = +(casts.reduce((a, c) => a + c.castX, 0) / casts.length).toFixed(4);
    const meanCastY = +(casts.reduce((a, c) => a + c.castY, 0) / casts.length).toFixed(4);
    const meanLandX = +(casts.reduce((a, c) => a + c.landX, 0) / casts.length).toFixed(4);
    const meanLandY = +(casts.reduce((a, c) => a + c.landY, 0) / casts.length).toFixed(4);
    const has3DAim = casts.some((c) => c.inferredLanding && c.has3DView);

    // Pick earliest round as proof anchor
    const sortedCasts = [...casts].sort((a, b) => a.roundNumber - b.roundNumber || a.t - b.t);
    const proof = sortedCasts[0];
    const sideLabelEn = filter.side === 'ALL' ? '' : `${filter.side} `;
    const sideLabelZh = filter.side === 'ALL' ? '' : filter.side === 'DEF' ? '防守' : '进攻';

    const counter = buildCounterRecommendation(
      first.category,
      first.abilityName,
      first.zone,
      isSelfScout
    );

    clusters.push({
      id: key,
      playerName: first.playerName,
      agent: first.agent,
      abilityId: first.abilityId,
      abilityName: first.abilityName,
      category: first.category,
      zone: first.zone,
      side: filter.side,
      castsCount: casts.length,
      roundsHit,
      eligibleRounds,
      roundRatePct,
      avgSec,
      meanCastX,
      meanCastY,
      meanLandX,
      meanLandY,
      has3DAim,
      proofRoundNumber: proof.roundNumber,
      proofTimeSec: proof.t,
      insightEn: `${first.playerName} (${first.agent}) uses ${first.abilityName} at ${first.zone} in ${roundsHit}/${eligibleRounds} ${sideLabelEn}rounds (${roundRatePct}%, avg ${avgSec}s).`,
      insightZh: `${first.playerName}（${first.agent}）在 ${roundsHit}/${eligibleRounds} 个${sideLabelZh}回合（${roundRatePct}%）于 ${first.zone} 释放 ${first.abilityName}（均时 ${avgSec}s）。`,
      counterEn: counter.en,
      counterZh: counter.zh,
      casts: sortedCasts,
    });
  }

  // Sort: highest priority category (placeables boosted!) + highest round frequency + cast count
  clusters.sort((a, b) => {
    const scoreA = a.roundRatePct + (a.category === 'placeable' ? 18 : a.category === 'recon' ? 8 : 0);
    const scoreB = b.roundRatePct + (b.category === 'placeable' ? 18 : b.category === 'recon' ? 8 : 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    if (b.roundsHit !== a.roundsHit) return b.roundsHit - a.roundsHit;
    return CATEGORY_PRIORITY[a.category] - CATEGORY_PRIORITY[b.category];
  });

  const supHits = allTeamPoints.filter((p) => p.inferredLanding && p.has3DView).length;
  const supplementCoveragePct =
    allTeamPoints.length > 0 ? Math.round((supHits / allTeamPoints.length) * 100) : 0;
  const allCategoryTotal = Object.values(categoryCounts).reduce((a, b) => a + b, 0);

  return {
    teamName,
    eligibleRounds: eligibleRoundsList.length,
    totalCasts: allTeamPoints.length,
    allCategoryTotal,
    supplementCoveragePct,
    categoryCounts,
    availablePlayers: Array.from(playerSet).sort(),
    availableAbilities: Array.from(abilityMap.values()).sort(
      (a, b) =>
        CATEGORY_PRIORITY[a.category] - CATEGORY_PRIORITY[b.category] ||
        a.name.localeCompare(b.name)
    ),
    clusters: clusters.slice(0, 18),
    points: allTeamPoints,
  };
}
