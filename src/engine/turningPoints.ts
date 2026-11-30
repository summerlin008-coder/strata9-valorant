import { nearestCallout } from '../maps/mapGeometry';
import { interpolatePlayers } from './gridParser';
import type { MapId, RoundData, TeamId } from '../types/telemetry';

export interface WinProbPoint {
  t: number;
  /** Cloud9 / Focus Team win probability in [0, 1] */
  c9Wp: number;
}

export type TurningPointKind =
  | 'first-blood'
  | 'trade-swing'
  | 'untraded'
  | 'spike-plant'
  | 'fake-defuse'
  | 'clutch-swing'
  | 'orb-control';

export interface TurningPoint {
  id: string;
  t: number;
  kind: TurningPointKind;
  favors: TeamId;
  wpBeforePct: number;
  wpAfterPct: number;
  wpDeltaPct: number;
  zone: string;
  x: number;
  y: number;
  badgeEn: string;
  badgeZh: string;
  titleEn: string;
  titleZh: string;
  detailEn: string;
  detailZh: string;
}

export interface LiveDualMetrics {
  c9Alive: number;
  oppAlive: number;
  c9Hp: number;
  oppHp: number;
  c9Loadout: number;
  oppLoadout: number;
  c9WpPct: number;
  oppWpPct: number;
  spikePlantedSite: 'A' | 'B' | 'C' | null;
  spikeRemainingSec: number | null;
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-z));
}

function computeWpAtTime(round: RoundData, t: number): number {
  if (t >= round.durationSec - 0.15) {
    return round.winner === 'C9' ? 0.98 : 0.02;
  }
  const players = interpolatePlayers(round, t);
  let c9Alive = 0;
  let oppAlive = 0;
  let c9Hp = 0;
  let oppHp = 0;
  let c9Val = 0;
  let oppVal = 0;

  for (const p of players) {
    if (!p.alive) continue;
    if (p.team === 'C9') {
      c9Alive++;
      c9Hp += Math.max(0, p.hp);
      c9Val += p.loadoutValue ?? 2800;
    } else {
      oppAlive++;
      oppHp += Math.max(0, p.hp);
      oppVal += p.loadoutValue ?? 2800;
    }
  }

  if (c9Alive === 0 && oppAlive > 0) return 0.02;
  if (oppAlive === 0 && c9Alive > 0) return 0.98;

  const planted = round.spikeEvents.find((s) => s.type === 'planted' && s.t <= t);
  const defused = round.spikeEvents.find((s) => s.type === 'defused' && s.t <= t);
  if (defused) {
    return round.c9Side === 'DEF' ? 0.98 : 0.02;
  }

  // Logistic score from C9's perspective
  let logit = 0;
  // Alive count differential is the dominant VALORANT win driver
  logit += (c9Alive - oppAlive) * 1.18;
  // Remaining HP pool edge
  logit += ((c9Hp - oppHp) / 500) * 0.65;
  // Equipment / rifle differential
  const econDiff =
    (c9Val - oppVal) / 22000 ||
    (round.c9LoadoutValue - round.oppLoadoutValue) / 22000;
  logit += Math.max(-0.8, Math.min(0.8, econDiff)) * 0.45;

  // Spike plant favors Attacking side, escalating as 45s detonation approaches
  if (planted) {
    const elapsedPostPlant = Math.max(0, t - planted.t);
    const atkSign = round.c9Side === 'ATK' ? 1 : -1;
    const plantBonus = 0.72 + Math.min(0.9, (elapsedPostPlant / 45) * 0.85);
    logit += atkSign * plantBonus;
  } else {
    // Late clock with no plant slightly favors Defense
    const defSign = round.c9Side === 'DEF' ? 1 : -1;
    if (t > 65) {
      logit += defSign * Math.min(0.9, ((t - 65) / 35) * 0.8);
    }
  }

  return Math.max(0.03, Math.min(0.97, sigmoid(logit)));
}

export function computeRoundWinProbCurve(round: RoundData): WinProbPoint[] {
  const dur = Math.max(1, round.durationSec);
  const timeSet = new Set<number>([0, dur]);
  const step = dur > 75 ? 2.0 : 1.5;
  for (let t = step; t < dur; t += step) {
    timeSet.add(+t.toFixed(2));
  }
  for (const k of round.kills) {
    if (k.t > 0.3) timeSet.add(+(k.t - 0.25).toFixed(2));
    timeSet.add(+(k.t + 0.2).toFixed(2));
  }
  for (const s of round.spikeEvents) {
    if (s.t > 0.3) timeSet.add(+(s.t - 0.25).toFixed(2));
    timeSet.add(+(s.t + 0.2).toFixed(2));
  }

  const sortedTimes = Array.from(timeSet)
    .filter((t) => t >= 0 && t <= dur)
    .sort((a, b) => a - b);

  return sortedTimes.map((t) => ({
    t,
    c9Wp: +computeWpAtTime(round, t).toFixed(3),
  }));
}

export function sampleWinProbAt(curve: WinProbPoint[], t: number): number {
  if (curve.length === 0) return 0.5;
  if (t <= curve[0].t) return curve[0].c9Wp;
  const last = curve[curve.length - 1];
  if (t >= last.t) return last.c9Wp;
  for (let i = 1; i < curve.length; i++) {
    if (curve[i].t >= t) {
      const a = curve[i - 1];
      const b = curve[i];
      const span = b.t - a.t;
      if (span <= 0) return b.c9Wp;
      const frac = (t - a.t) / span;
      return a.c9Wp + (b.c9Wp - a.c9Wp) * frac;
    }
  }
  return last.c9Wp;
}

export function computeLiveDualMetrics(
  round: RoundData,
  timeSec: number,
  curve?: WinProbPoint[]
): LiveDualMetrics {
  const players = interpolatePlayers(round, timeSec);
  let c9Alive = 0;
  let oppAlive = 0;
  let c9Hp = 0;
  let oppHp = 0;
  let c9Loadout = 0;
  let oppLoadout = 0;

  for (const p of players) {
    if (!p.alive) continue;
    if (p.team === 'C9') {
      c9Alive++;
      c9Hp += Math.round(Math.max(0, p.hp));
      c9Loadout += p.loadoutValue ?? Math.round(round.c9LoadoutValue / 5);
    } else {
      oppAlive++;
      oppHp += Math.round(Math.max(0, p.hp));
      oppLoadout += p.loadoutValue ?? Math.round(round.oppLoadoutValue / 5);
    }
  }

  const wp = curve ? sampleWinProbAt(curve, timeSec) : computeWpAtTime(round, timeSec);
  const c9WpPct = Math.round(wp * 100);
  const planted = round.spikeEvents.find((s) => s.type === 'planted' && s.t <= timeSec);
  const defused = round.spikeEvents.find((s) => s.type === 'defused' && s.t <= timeSec);
  const spikeRemainingSec =
    planted && !defused ? Math.max(0, +(45 - (timeSec - planted.t)).toFixed(1)) : null;

  return {
    c9Alive,
    oppAlive,
    c9Hp,
    oppHp,
    c9Loadout,
    oppLoadout,
    c9WpPct,
    oppWpPct: 100 - c9WpPct,
    spikePlantedSite: planted && !defused ? planted.site : null,
    spikeRemainingSec,
  };
}

/**
 * Automatically detects the 3–5 highest-leverage Turning Points / Climax Moments
 * in a round so the Head Coach can jump directly to pivotal swings.
 */
export function detectTurningPoints(
  round: RoundData,
  mapId: MapId,
  c9Name = 'Cloud9',
  oppName = 'Opponent'
): TurningPoint[] {
  const curve = computeRoundWinProbCurve(round);
  const candidates: TurningPoint[] = [];

  // 1. Kills: First Blood, Traded/Untraded Swings, Clutch Swings
  for (let i = 0; i < round.kills.length; i++) {
    const k = round.kills[i];
    const wpBefore = Math.round(sampleWinProbAt(curve, Math.max(0, k.t - 0.4)) * 100);
    const wpAfter = Math.round(sampleWinProbAt(curve, Math.min(round.durationSec, k.t + 0.4)) * 100);
    const delta = wpAfter - wpBefore;
    const absDelta = Math.abs(delta);
    const zone = nearestCallout(mapId, k.vx, k.vy);

    // Check if victim's team traded the killer within 4.0 seconds
    const tradedBy = round.kills.find(
      (k2, j) => j > i && k2.t - k.t <= 4.0 && k2.victim === k.killer
    );

    // Check alive counts right before this kill for 1vX clutch detection
    const preMetrics = computeLiveDualMetrics(round, Math.max(0, k.t - 0.35), curve);
    const isClutch =
      (k.killerTeam === 'C9' && preMetrics.c9Alive === 1 && preMetrics.oppAlive >= 1) ||
      (k.killerTeam === 'OPP' && preMetrics.oppAlive === 1 && preMetrics.c9Alive >= 1);

    const distTxt = k.distanceMeters ? ` · ${k.distanceMeters}m` : '';

    if (k.firstBlood) {
      candidates.push({
        id: `tp-fb-${i}`,
        t: k.t,
        kind: 'first-blood',
        favors: k.killerTeam,
        wpBeforePct: wpBefore,
        wpAfterPct: wpAfter,
        wpDeltaPct: delta,
        zone,
        x: k.vx,
        y: k.vy,
        badgeEn: 'FB',
        badgeZh: '首杀',
        titleEn: `First Blood: ${k.killer} → ${k.victim}`,
        titleZh: `首杀破点：${k.killer} 击杀 ${k.victim}`,
        detailEn: `${zone} (${k.weapon}${distTxt})${tradedBy ? ` · Traded +${(tradedBy.t - k.t).toFixed(1)}s` : ' · Untraded'}`,
        detailZh: `${zone}（${k.weapon}${distTxt}）${tradedBy ? ` · ${(tradedBy.t - k.t).toFixed(1)}s 被补枪` : ' · 无人补枪'}`,
      });
    } else if (isClutch) {
      const vsStr =
        k.killerTeam === 'C9'
          ? `1v${preMetrics.oppAlive}`
          : `1v${preMetrics.c9Alive}`;
      candidates.push({
        id: `tp-clutch-${i}`,
        t: k.t,
        kind: 'clutch-swing',
        favors: k.killerTeam,
        wpBeforePct: wpBefore,
        wpAfterPct: wpAfter,
        wpDeltaPct: delta,
        zone,
        x: k.vx,
        y: k.vy,
        badgeEn: vsStr,
        badgeZh: `${vsStr}残局`,
        titleEn: `Clutch Swing (${vsStr}): ${k.killer} → ${k.victim}`,
        titleZh: `${vsStr} 残局关键击杀：${k.killer} → ${k.victim}`,
        detailEn: `${zone} (${k.weapon}${distTxt}) · WP ${wpBefore}% → ${wpAfter}%`,
        detailZh: `${zone}（${k.weapon}${distTxt}）· 胜率 ${wpBefore}% → ${wpAfter}%`,
      });
    } else if (absDelta >= 16) {
      candidates.push({
        id: `tp-kill-${i}`,
        t: k.t,
        kind: tradedBy ? 'trade-swing' : 'untraded',
        favors: k.killerTeam,
        wpBeforePct: wpBefore,
        wpAfterPct: wpAfter,
        wpDeltaPct: delta,
        zone,
        x: k.vx,
        y: k.vy,
        badgeEn: tradedBy ? 'TRADE' : 'SWING',
        badgeZh: tradedBy ? '互换' : '转折',
        titleEn: `${k.killer} → ${k.victim} (${delta >= 0 ? '+' : ''}${delta}% WP)`,
        titleZh: `关键击杀：${k.killer} → ${k.victim}（胜率 ${delta >= 0 ? '+' : ''}${delta}%）`,
        detailEn: `${zone} (${k.weapon}${distTxt})${tradedBy ? ` · Traded by ${tradedBy.killer}` : ' · Untraded pick'}`,
        detailZh: `${zone}（${k.weapon}${distTxt}）${tradedBy ? ` · ${tradedBy.killer} 及时补枪` : ' · 掉人未补'}`,
      });
    }
  }

  // 2. Spike Plant turning point
  const plant = round.spikeEvents.find((s) => s.type === 'planted');
  if (plant) {
    const wpBefore = Math.round(sampleWinProbAt(curve, Math.max(0, plant.t - 0.5)) * 100);
    const wpAfter = Math.round(sampleWinProbAt(curve, Math.min(round.durationSec, plant.t + 0.5)) * 100);
    const m = computeLiveDualMetrics(round, plant.t, curve);
    candidates.push({
      id: `tp-plant`,
      t: plant.t,
      kind: 'spike-plant',
      favors: round.c9Side === 'ATK' ? 'C9' : 'OPP',
      wpBeforePct: wpBefore,
      wpAfterPct: wpAfter,
      wpDeltaPct: wpAfter - wpBefore,
      zone: `${plant.site}-Site`,
      x: plant.x,
      y: plant.y,
      badgeEn: `PLANT ${plant.site}`,
      badgeZh: `${plant.site}下包`,
      titleEn: `Spike Planted on ${plant.site} (${m.c9Alive}v${m.oppAlive})`,
      titleZh: `${plant.site} 点落包（${m.c9Alive}v${m.oppAlive}）`,
      detailEn: `Planted by ${plant.playerName} · ${c9Name} ${wpAfter}% vs ${oppName} ${100 - wpAfter}%`,
      detailZh: `${plant.playerName} 下包 · 胜率 ${c9Name} ${wpAfter}% vs ${oppName} ${100 - wpAfter}%`,
    });
  }

  // 3. Fake Defuse mindgame turning point
  const fakeStop = (round.defuseAttempts ?? []).find((d) => d.type === 'stop');
  if (fakeStop && plant) {
    const wpNow = Math.round(sampleWinProbAt(curve, fakeStop.t) * 100);
    candidates.push({
      id: `tp-fake-defuse`,
      t: fakeStop.t,
      kind: 'fake-defuse',
      favors: fakeStop.team,
      wpBeforePct: wpNow,
      wpAfterPct: wpNow,
      wpDeltaPct: 0,
      zone: `${plant.site}-Site`,
      x: plant.x,
      y: plant.y,
      badgeEn: 'FAKE',
      badgeZh: '假拆',
      titleEn: `Fake Defuse Mindgame (${fakeStop.playerName})`,
      titleZh: `假拆心理博弈（${fakeStop.playerName}）`,
      detailEn: `Tapped & released Spike on ${plant.site} to bait post-plant peek`,
      detailZh: `${plant.site} 点轻点爆能器即松手，引诱守包位拉枪`,
    });
  }

  // Keep highest-signal moments (always keep First Blood, Spike Plant, Fake Defuse, Clutch, plus top WP swings)
  const priorityScore = (tp: TurningPoint) => {
    if (tp.kind === 'first-blood') return 100;
    if (tp.kind === 'clutch-swing') return 95;
    if (tp.kind === 'spike-plant') return 90;
    if (tp.kind === 'fake-defuse') return 85;
    return 40 + Math.abs(tp.wpDeltaPct);
  };

  return candidates
    .sort((a, b) => priorityScore(b) - priorityScore(a))
    .slice(0, 5)
    .sort((a, b) => a.t - b.t);
}
