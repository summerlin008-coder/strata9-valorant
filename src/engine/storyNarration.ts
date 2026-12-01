import type { PlayerSample, RoundData } from '../types/telemetry';

export type StoryMood = 'opening' | 'utility' | 'duel' | 'plant' | 'fake' | 'clutch' | 'end';

export interface LiveStoryLine {
  mood: StoryMood;
  badgeEn: string;
  badgeZh: string;
  textEn: string;
  textZh: string;
}

export function buildLiveStoryLine(
  round: RoundData,
  players: PlayerSample[],
  currentTime: number,
  c9Name = 'Cloud9',
  oppName = 'Opponent'
): LiveStoryLine {
  const c9Alive = players.filter((p) => p.team === 'C9' && p.alive);
  const oppAlive = players.filter((p) => p.team === 'OPP' && p.alive);
  const c9N = c9Alive.length;
  const oppN = oppAlive.length;

  // 1. Fresh Spike Defused / Detonated
  const endSpike = round.spikeEvents.find(
    (s) => (s.type === 'defused' || s.type === 'detonated') && currentTime >= s.t && currentTime - s.t <= 4
  );
  if (endSpike) {
    if (endSpike.type === 'defused') {
      return {
        mood: 'end',
        badgeEn: 'DEFUSED',
        badgeZh: '拆包翻盘',
        textEn: `${endSpike.playerName} sticks the defuse on ${endSpike.site}-Site to close Round ${round.roundNumber}.`,
        textZh: `${endSpike.playerName} 在 ${endSpike.site} 点强拆爆能器成功，终结第 ${round.roundNumber} 回合。`,
      };
    }
    return {
      mood: 'end',
      badgeEn: 'DETONATED',
      badgeZh: '引爆获胜',
      textEn: `Spike detonates on ${endSpike.site}-Site — attackers lock down the post-plant.`,
      textZh: `爆能器在 ${endSpike.site} 点引爆，进攻方稳健守包拿下本分。`,
    };
  }

  // 2. Active Fake Defuse mindgame
  const recentFake = (round.defuseAttempts ?? []).find(
    (d) => d.type === 'stop' && currentTime >= d.t - 0.3 && currentTime - d.t <= 2.6
  );
  if (recentFake) {
    return {
      mood: 'fake',
      badgeEn: 'FAKE DEFUSE',
      badgeZh: '假拆骗枪',
      textEn: `${recentFake.playerName} taps and releases the Spike to bait attackers off angle (${c9N}v${oppN}).`,
      textZh: `${recentFake.playerName} 点包立刻松手假拆，试图诱骗藏点进攻方提前露头（${c9N}v${oppN}）。`,
    };
  }

  // 3. Fresh Kill / First Blood (within 2.8s)
  const freshKill = [...round.kills]
    .reverse()
    .find((k) => currentTime >= k.t && currentTime - k.t <= 2.8);
  if (freshKill) {
    const hsEn = freshKill.headshot ? ' headshot' : '';
    const hsZh = freshKill.headshot ? '爆头' : '';
    return {
      mood: 'duel',
      badgeEn: freshKill.firstBlood ? 'FIRST BLOOD' : 'ELIMINATION',
      badgeZh: freshKill.firstBlood ? '首杀破点' : '交火击杀',
      textEn: `${freshKill.killer} lands a ${freshKill.weapon}${hsEn} kill on ${freshKill.victim} — now ${c9N}v${oppN}.`,
      textZh: `${freshKill.killer} 持 ${freshKill.weapon} ${hsZh}击倒 ${freshKill.victim}，场上人数变为 ${c9N}v${oppN}。`,
    };
  }

  // 4. Live 1vX Clutch tension
  if ((c9N === 1 && oppN >= 1) || (oppN === 1 && c9N >= 1)) {
    const solo = c9N === 1 ? c9Alive[0] : oppAlive[0];
    const enemies = c9N === 1 ? oppN : c9N;
    const soloTeam = c9N === 1 ? c9Name : oppName;
    if (solo) {
      return {
        mood: 'clutch',
        badgeEn: `CLUTCH 1v${enemies}`,
        badgeZh: `残局 1v${enemies}`,
        textEn: `${solo.name} (${solo.agent}, ${solo.weapon}) is last alive for ${soloTeam} against ${enemies}.`,
        textZh: `${soloTeam} 仅剩 ${solo.name}（${solo.agent} · ${solo.weapon}）一人，正在应对 1v${enemies} 残局。`,
      };
    }
  }

  // 5. Post-plant retake state
  const planted = round.spikeEvents.find((s) => s.type === 'planted' && currentTime >= s.t);
  if (planted) {
    const rem = Math.max(0, 45 - (currentTime - planted.t));
    return {
      mood: 'plant',
      badgeEn: `SITE ${planted.site} · ${rem.toFixed(0)}s`,
      badgeZh: `${planted.site} 点守包 · ${rem.toFixed(0)}s`,
      textEn: `Spike down on ${planted.site}-Site (${rem.toFixed(1)}s left) — ${c9N}v${oppN} post-plant battle.`,
      textZh: `爆能器已安放于 ${planted.site} 点（剩余 ${rem.toFixed(1)}s），双方展开 ${c9N}v${oppN} 守包与回防博弈。`,
    };
  }

  // 6. Fresh Ultimate Orb capture (within 2.5s)
  const freshOrb = (round.orbCaptures ?? []).find(
    (o) => currentTime >= o.t && currentTime - o.t <= 2.5
  );
  if (freshOrb) {
    return {
      mood: 'utility',
      badgeEn: 'ULT ORB +1',
      badgeZh: '大招球争夺',
      textEn: `${freshOrb.playerName} secures the ${freshOrb.zone} Ultimate Orb (+1 Ult point).`,
      textZh: `${freshOrb.playerName} 控下 ${freshOrb.zone} 大招球（大招充能 +1），抢占资源优势。`,
    };
  }

  // 7. Recent Utility cast (within 3.0s)
  const freshUtil = [...round.abilities]
    .reverse()
    .find((a) => !a.preRoundSetup && currentTime >= a.t && currentTime - a.t <= 3.0);
  if (freshUtil) {
    const abName = freshUtil.abilityName || freshUtil.type.toUpperCase();
    return {
      mood: 'utility',
      badgeEn: 'UTILITY',
      badgeZh: '道具博弈',
      textEn: `${freshUtil.playerName} (${freshUtil.agent}) casts ${abName} toward ${freshUtil.zone}.`,
      textZh: `${freshUtil.playerName}（${freshUtil.agent}）向 ${freshUtil.zone} 释放 ${abName}，争夺通道控制权。`,
    };
  }

  // 8. Opening / Heavy-weapon watch
  const opHolder = players.find((p) => p.alive && (p.hasOperator || p.weapon === 'Operator'));
  if (opHolder) {
    return {
      mood: 'opening',
      badgeEn: 'OP WATCH',
      badgeZh: '大狙架线',
      textEn: `${opHolder.name} (${opHolder.agent}) holds an Operator while teams probe for opening info (${c9N}v${oppN}).`,
      textZh: `${opHolder.name}（${opHolder.agent}）持冥驹架枪威慑，双方正在试探控图与信息博弈（${c9N}v${oppN}）。`,
    };
  }

  return {
    mood: 'opening',
    badgeEn: 'LIVE FILM',
    badgeZh: '实况推演',
    textEn: `Round ${round.roundNumber} (${c9N}v${oppN}) — click any player on the map or roster to spotlight their role & 15s trail.`,
    textZh: `第 ${round.roundNumber} 回合（${c9N}v${oppN}）— 点击地图或右侧任意选手即可聚焦单人角色与 15 秒轨迹。`,
  };
}
