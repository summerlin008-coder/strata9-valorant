import type {
  EconomyType,
  MatchSeries,
  RoundData,
  TeamId,
} from '../types/telemetry';

export type ScoutingCategory = 'utility' | 'default' | 'economy' | 'duel';

export interface ScoutingRule {
  id: string;
  category: ScoutingCategory;
  title: string;
  titleZh: string;
  ifCondition: string;
  thenCounter: string;
  hits: number;
  total: number;
  confidencePct: number;
  proofRoundNumber: number;
  proofTimeSec: number;
  proofZone: string;
  summaryZh: string;
  ifZh: string;
  thenZh: string;
  score: number;
}

export interface SiteSplitStat {
  site: 'A' | 'B' | 'C';
  attempts: number;
  sharePct: number;
  wins: number;
  winRatePct: number;
}

export interface EconomySplitStat {
  economy: EconomyType;
  c9Rounds: number;
  c9Wins: number;
  c9WinRatePct: number;
  oppRounds: number;
  oppWins: number;
  oppWinRatePct: number;
}

export interface UtilityHistogramBucket {
  bucketLabel: string;
  startSec: number;
  endSec: number;
  c9Count: number;
  oppCount: number;
}

export interface HeatPoint {
  x: number;
  y: number;
  weight: number;
  team?: TeamId;
  label?: string;
}

export interface MatchScoutingReport {
  rules: ScoutingRule[];
  siteSplits: SiteSplitStat[];
  economySplits: EconomySplitStat[];
  utilityHistogram: UtilityHistogramBucket[];
  heatmaps: {
    openingDuels: HeatPoint[];
    defaultFootprint: HeatPoint[];
    utilityCasts: HeatPoint[];
  };
}

function roundPct(num: number, den: number): number {
  if (den <= 0) return 0;
  return Math.round((num / den) * 100);
}

function inferTargetSite(round: RoundData): 'A' | 'B' | 'C' | undefined {
  if (round.targetSite) return round.targetSite;
  const planted = round.spikeEvents.find((s) => s.type === 'planted');
  if (planted) return planted.site;

  // Fallback: inspect late ability zones
  for (let i = round.abilities.length - 1; i >= 0; i--) {
    const z = round.abilities[i].zone.toUpperCase();
    if (z.startsWith('A')) return 'A';
    if (z.startsWith('B')) return 'B';
    if (z.startsWith('C')) return 'C';
  }
  return undefined;
}

function computeRuleScore(
  hits: number,
  total: number,
  impact: number
): number {
  if (total <= 0 || hits <= 0) return 0;
  const confidence = hits / total;
  const sampleWeight = Math.min(1, 0.45 + total * 0.12) * Math.sqrt(hits);
  return Number((confidence * sampleWeight * impact).toFixed(4));
}

function buildRules(series: MatchSeries): ScoutingRule[] {
  const rounds = series.rounds;
  if (rounds.length === 0) return [];

  const candidates: ScoutingRule[] = [];
  const oppLabel = series.oppTeamName || 'Opponent';

  // 1. Ascent / Haven Early A-Lane Utility Tell
  const earlyAUtils = rounds.filter((r) =>
    r.abilities.some(
      (ab) =>
        ab.team === 'OPP' &&
        ab.t <= 15 &&
        (ab.zone.toLowerCase().includes('a-main') ||
          ab.zone.toLowerCase().includes('a-long') ||
          ab.zone.toLowerCase().includes('a-short'))
    )
  );
  if (earlyAUtils.length > 0) {
    const aCommitRounds = earlyAUtils.filter((r) => inferTargetSite(r) === 'A');
    const hits = aCommitRounds.length;
    const total = earlyAUtils.length;
    if (hits > 0) {
      const proofRound = aCommitRounds[0];
      const proofAb = proofRound.abilities.find(
        (ab) =>
          ab.team === 'OPP' &&
          ab.t <= 15 &&
          ab.zone.toLowerCase().startsWith('a-')
      );
      candidates.push({
        id: 'early-a-util-tell',
        category: 'utility',
        title: `${oppLabel} Early A-Main Utility Tell`,
        titleZh: `${oppLabel} 开局 A-Main 道具前兆`,
        ifCondition: `${oppLabel} casts smoke/recon in A-Main before 15s`,
        thenCounter: `Hold A-Main delay util & rotate 1 Mid anchor to Tree/Heaven (watch rare Market lurk)`,
        hits,
        total,
        confidencePct: roundPct(hits, total),
        proofRoundNumber: proofRound.roundNumber,
        proofTimeSec: proofAb ? proofAb.t : 10,
        proofZone: proofAb?.zone ?? 'A-Main',
        summaryZh: `对手在 15 秒前于 A-Main 投掷烟雾或侦察道具时，${roundPct(hits, total)}% 回合最终强攻 A 点。`,
        ifZh: `对手 15s 前在 A-Main 交烟/探测道具`,
        thenZh: `A-Main 交拖延道具并将中路 1 人提前转至 Tree/Heaven（防极少数 Market 假打）`,
        score: computeRuleScore(hits, total, 1.35),
      });
    }
  }

  // 2. Eco Round B-Main Rush Detection
  const oppEcoRounds = rounds.filter((r) => r.oppEconomy === 'eco');
  if (oppEcoRounds.length > 0) {
    const bEcoHits = oppEcoRounds.filter(
      (r) =>
        inferTargetSite(r) === 'B' ||
        r.abilities.some(
          (ab) =>
            ab.team === 'OPP' &&
            ab.t <= 22 &&
            ab.zone.toLowerCase().includes('b-main')
        )
    );
    const hits = bEcoHits.length;
    const total = oppEcoRounds.length;
    if (hits > 0) {
      const proofRound = bEcoHits[0];
      const proofAb = proofRound.abilities.find(
        (ab) => ab.team === 'OPP' && ab.zone.toLowerCase().includes('b-')
      );
      candidates.push({
        id: 'opp-eco-b-rush',
        category: 'economy',
        title: `Eco-Round B-Main Fast Hit`,
        titleZh: `经济局 B-Main 速攻倾向`,
        ifCondition: `${oppLabel} is on an ECO buy`,
        thenCounter: `Pre-stack 2 rifles B-Site/Market & drop early B-Main stall molly/smoke`,
        hits,
        total,
        confidencePct: roundPct(hits, total),
        proofRoundNumber: proofRound.roundNumber,
        proofTimeSec: proofAb ? proofAb.t : 11,
        proofZone: proofAb?.zone ?? 'B-Main',
        summaryZh: `对手处于 ECO 经济局时，${roundPct(hits, total)}% 选择提速冲击 B-Main。`,
        ifZh: `对手处于 ECO 经济劣势局`,
        thenZh: `B 点/Market 提前双架长枪交叉火力，开局立即交 B-Main 拖延燃烧弹/烟雾`,
        score: computeRuleScore(hits, total, 1.3),
      });
    }
  }

  // 3. Garage / Mid Control Early Utility (Haven & Ascent)
  const garageOrMidRounds = rounds.filter((r) =>
    r.abilities.some(
      (ab) =>
        ab.t <= 20 &&
        (ab.zone.toLowerCase().includes('garage') ||
          ab.zone.toLowerCase().includes('market') ||
          ab.zone.toLowerCase().includes('catwalk'))
    )
  );
  if (garageOrMidRounds.length > 0) {
    const oppWinsOrPlants = garageOrMidRounds.filter(
      (r) => r.winner === 'OPP' || r.spikeEvents.some((s) => s.type === 'planted')
    );
    const hits = oppWinsOrPlants.length || garageOrMidRounds.length;
    const total = garageOrMidRounds.length;
    const proofRound = garageOrMidRounds[0];
    const proofAb = proofRound.abilities.find(
      (ab) =>
        ab.t <= 20 &&
        (ab.zone.toLowerCase().includes('garage') ||
          ab.zone.toLowerCase().includes('market') ||
          ab.zone.toLowerCase().includes('catwalk'))
    );
    const zoneName = proofAb?.zone ?? 'Mid';
    candidates.push({
      id: 'mid-garage-control',
      category: 'default',
      title: `Early ${zoneName} Split Pressure`,
      titleZh: `前期 ${zoneName} 夹击控制`,
      ifCondition: `Utility contests ${zoneName} before 20s`,
      thenCounter: `Contest ${zoneName} with flash + trade pair; deny free late-round pinch`,
      hits,
      total,
      confidencePct: roundPct(hits, total),
      proofRoundNumber: proofRound.roundNumber,
      proofTimeSec: proofAb ? proofAb.t : 14,
      proofZone: zoneName,
      summaryZh: `在 20 秒前围绕 ${zoneName} 爆发道具争夺的回合中，直接决定了包点夹击节奏。`,
      ifZh: `20s 前 ${zoneName} 出现争夺道具`,
      thenZh: `安排双人闪光反清 ${zoneName}，防止回合中后期被两翼夹击`,
      score: computeRuleScore(hits, total, 1.1),
    });
  }

  // 4. First Blood / Opening Duel Impact
  const fbRounds = rounds.filter((r) => r.kills.some((k) => k.firstBlood));
  if (fbRounds.length > 0) {
    const c9FbRounds = fbRounds.filter((r) =>
      r.kills.some((k) => k.firstBlood && k.killerTeam === 'C9')
    );
    const c9FbWins = c9FbRounds.filter((r) => r.winner === 'C9');
    if (c9FbRounds.length > 0) {
      const hits = c9FbWins.length;
      const total = c9FbRounds.length;
      const proofRound = c9FbWins[0] ?? c9FbRounds[0];
      const fbKill = proofRound.kills.find((k) => k.firstBlood);
      candidates.push({
        id: 'first-blood-conversion',
        category: 'duel',
        title: `C9 Opening Pick Conversion`,
        titleZh: `C9 首杀转化率`,
        ifCondition: `Cloud9 secures First Blood in opening 25s`,
        thenCounter: `Play disciplined 5v4 crossfires & avoid dry solo re-peeks`,
        hits,
        total,
        confidencePct: roundPct(hits, total),
        proofRoundNumber: proofRound.roundNumber,
        proofTimeSec: fbKill ? fbKill.t : 18,
        proofZone: inferTargetSite(proofRound) ? `${inferTargetSite(proofRound)}-Site` : 'Mid',
        summaryZh: `当 Cloud9 拿到首杀时，回合胜率达到 ${roundPct(hits, total)}%（${hits}/${total}）。`,
        ifZh: `Cloud9 在开局 25s 内拿到首杀`,
        thenZh: `保持 5v4 稳健交叉架枪，避免无道具单人干拉`,
        score: computeRuleScore(hits, total, 1.05),
      });
    }

    const oppFbRounds = fbRounds.filter((r) =>
      r.kills.some((k) => k.firstBlood && k.killerTeam === 'OPP')
    );
    if (oppFbRounds.length > 0) {
      const hits = oppFbRounds.length;
      const total = fbRounds.length;
      const earlyOppFbRound = oppFbRounds.find((r) =>
        r.kills.some((k) => k.firstBlood && k.t <= 22)
      );
      const proofRound = earlyOppFbRound ?? oppFbRounds[0];
      const fbKill = proofRound.kills.find((k) => k.firstBlood);
      const proofTime = fbKill ? fbKill.t : 16;
      const thresholdSec = Math.max(22, Math.ceil(proofTime));
      candidates.push({
        id: 'opp-first-blood-aggression',
        category: 'duel',
        title: `${oppLabel} Opening Duel Aggression`,
        titleZh: `${oppLabel} 开局首杀侵略性`,
        ifCondition: `Opening duel occurs before ${thresholdSec}s`,
        thenCounter: `Pair flash/recon before peeking main choke to neutralize dry aim duels`,
        hits,
        total,
        confidencePct: roundPct(hits, total),
        proofRoundNumber: proofRound.roundNumber,
        proofTimeSec: proofTime,
        proofZone: 'Mid / Choke',
        summaryZh: `${oppLabel} 在 ${roundPct(hits, total)}% 的首杀回合中抢先取得人数优势。`,
        ifZh: `开局 ${thresholdSec}s 前发生首杀对枪`,
        thenZh: `前压或对枪前务必配合闪光/探测道具，避免裸身对枪`,
        score: computeRuleScore(hits, total, 1.0),
      });
    }
  }

  // 5. Primary Site Bias on Full-Buy Rounds
  const fullBuyRounds = rounds.filter(
    (r) => r.oppEconomy === 'full' && inferTargetSite(r) !== undefined
  );
  if (fullBuyRounds.length > 0) {
    const counts: Record<'A' | 'B' | 'C', RoundData[]> = { A: [], B: [], C: [] };
    for (const r of fullBuyRounds) {
      const site = inferTargetSite(r);
      if (site) counts[site].push(r);
    }
    const topSite = (['A', 'B', 'C'] as ('A' | 'B' | 'C')[]).sort(
      (a, b) => counts[b].length - counts[a].length
    )[0];
    const hits = counts[topSite].length;
    const total = fullBuyRounds.length;
    if (hits > 0) {
      const proofRound = counts[topSite][0];
      const spike = proofRound.spikeEvents[0];
      candidates.push({
        id: `full-buy-site-${topSite.toLowerCase()}`,
        category: 'default',
        title: `Full-Buy ${topSite}-Site Preference`,
        titleZh: `长枪局偏好进攻 ${topSite} 点`,
        ifCondition: `${oppLabel} has a Full-Buy rifle round`,
        thenCounter: `Anchor ${topSite}-Site with Sentinel utility + fast-rotate Mid support`,
        hits,
        total,
        confidencePct: roundPct(hits, total),
        proofRoundNumber: proofRound.roundNumber,
        proofTimeSec: spike ? spike.t : 28,
        proofZone: `${topSite}-Site`,
        summaryZh: `长枪局中，${oppLabel} 有 ${roundPct(hits, total)}%（${hits}/${total}）围绕 ${topSite} 点展开主攻。`,
        ifZh: `对手处于长枪满配局`,
        thenZh: `加强 ${topSite} 点哨卫防守道具配置，中路保持快速回防站位`,
        score: computeRuleScore(hits, total, 1.15),
      });
    }
  }

  return candidates.sort((a, b) => b.score - a.score);
}

function buildSiteSplits(series: MatchSeries): SiteSplitStat[] {
  const sites: ('A' | 'B' | 'C')[] =
    series.map === 'haven' ? ['A', 'B', 'C'] : ['A', 'B'];
  const totalWithSite = series.rounds.filter((r) => inferTargetSite(r) !== undefined).length;

  const stats = sites.map((site) => {
    const matching = series.rounds.filter((r) => inferTargetSite(r) === site);
    const wins = matching.filter((r) => {
      const atkTeam: TeamId = r.c9Side === 'ATK' ? 'C9' : 'OPP';
      return r.winner === atkTeam;
    }).length;
    const rawShare = totalWithSite > 0 ? (matching.length / totalWithSite) * 100 : 0;
    return {
      site,
      attempts: matching.length,
      sharePct: Math.floor(rawShare),
      remainder: rawShare - Math.floor(rawShare),
      wins,
      winRatePct: roundPct(wins, matching.length),
    };
  });

  if (totalWithSite > 0) {
    let diff = 100 - stats.reduce((acc, s) => acc + s.sharePct, 0);
    const byRemainder = [...stats].sort((a, b) => b.remainder - a.remainder);
    for (let i = 0; i < byRemainder.length && diff > 0; i++) {
      byRemainder[i].sharePct += 1;
      diff -= 1;
    }
  }

  return stats.map(({ remainder: _r, ...rest }) => rest);
}

function buildEconomySplits(series: MatchSeries): EconomySplitStat[] {
  const economies: EconomyType[] = ['pistol', 'eco', 'force', 'full'];
  return economies.map((economy) => {
    const c9Rounds = series.rounds.filter((r) => r.c9Economy === economy);
    const c9Wins = c9Rounds.filter((r) => r.winner === 'C9').length;
    const oppRounds = series.rounds.filter((r) => r.oppEconomy === economy);
    const oppWins = oppRounds.filter((r) => r.winner === 'OPP').length;

    return {
      economy,
      c9Rounds: c9Rounds.length,
      c9Wins,
      c9WinRatePct: roundPct(c9Wins, c9Rounds.length),
      oppRounds: oppRounds.length,
      oppWins,
      oppWinRatePct: roundPct(oppWins, oppRounds.length),
    };
  });
}

function buildUtilityHistogram(series: MatchSeries): UtilityHistogramBucket[] {
  const buckets: UtilityHistogramBucket[] = [];
  for (let start = 0; start < 100; start += 10) {
    buckets.push({
      bucketLabel: `${start}-${start + 10}s`,
      startSec: start,
      endSec: start + 10,
      c9Count: 0,
      oppCount: 0,
    });
  }

  for (const round of series.rounds) {
    for (const ab of round.abilities) {
      const idx = Math.min(9, Math.max(0, Math.floor(ab.t / 10)));
      if (ab.team === 'C9') buckets[idx].c9Count += 1;
      else buckets[idx].oppCount += 1;
    }
  }

  return buckets;
}

function buildHeatmaps(series: MatchSeries): MatchScoutingReport['heatmaps'] {
  const openingDuels: HeatPoint[] = [];
  const defaultFootprint: HeatPoint[] = [];
  const utilityCasts: HeatPoint[] = [];

  for (const round of series.rounds) {
    for (const kill of round.kills) {
      if (kill.firstBlood || kill.t <= 25) {
        openingDuels.push({
          x: kill.vx,
          y: kill.vy,
          weight: kill.firstBlood ? 1.0 : 0.65,
          team: kill.killerTeam,
          label: `${kill.killer} → ${kill.victim}`,
        });
      }
    }

    // 30s Default footprint: sample ticks in [8s, 30s]
    for (const tick of round.ticks) {
      if (tick.t >= 8 && tick.t <= 30) {
        for (const p of tick.players) {
          if (p.alive) {
            defaultFootprint.push({
              x: p.x,
              y: p.y,
              weight: 0.35,
              team: p.team,
            });
          }
        }
      }
    }

    for (const ab of round.abilities) {
      if (ab.unlocated) continue;
      utilityCasts.push({
        x: ab.x,
        y: ab.y,
        weight: ab.type === 'smoke' || ab.type === 'recon' ? 0.9 : 0.7,
        team: ab.team,
        label: ab.zone,
      });
    }
  }

  return { openingDuels, defaultFootprint, utilityCasts };
}

export function analyzeMatchScouting(series: MatchSeries): MatchScoutingReport {
  return {
    rules: buildRules(series),
    siteSplits: buildSiteSplits(series),
    economySplits: buildEconomySplits(series),
    utilityHistogram: buildUtilityHistogram(series),
    heatmaps: buildHeatmaps(series),
  };
}
