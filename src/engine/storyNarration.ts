import type { PovMode } from './fogAndResources';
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
  visiblePlayers: PlayerSample[],
  currentTime: number,
  c9Name = 'Cloud9',
  oppName = 'Opponent',
  povMode: PovMode = 'ALL',
  observableAbilityIds?: Set<string>,
  casterObservedAbilityIds?: Set<string>,
  observableOrbIndices?: Set<number>,
  inspectablePlayerIds?: Set<string>,
  defusedActorObserved?: boolean,
  abilityFirstObservedAt?: Map<string, number>,
  onsetObservedAbilityIds?: Set<string>
): LiveStoryLine {
  const c9AliveVisible = visiblePlayers.filter((p) => p.team === 'C9' && p.alive);
  const oppAliveVisible = visiblePlayers.filter((p) => p.team === 'OPP' && p.alive);
  const baseTick = round.ticks[0]?.players ?? [];
  const initC9Count =
    povMode === 'ALL'
      ? Math.max(1, baseTick.filter((p) => p.team === 'C9').length || 5)
      : Math.max(1, c9AliveVisible.length || (baseTick.filter((p) => p.team === 'C9').length || 5));
  const initOppCount =
    povMode === 'ALL'
      ? Math.max(1, baseTick.filter((p) => p.team === 'OPP').length || 5)
      : Math.max(1, oppAliveVisible.length || (baseTick.filter((p) => p.team === 'OPP').length || 5));

  // Determine causal survivors & alive counts from nearest-prior tick minus post-tick kills (uniform across ALL/Fog)
  let latestTickPlayers: PlayerSample[] | null = null;
  let latestTickT = -1;
  for (let i = 0; i < round.ticks.length; i++) {
    if (round.ticks[i].t > currentTime) break;
    latestTickPlayers = round.ticks[i].players;
    latestTickT = round.ticks[i].t;
  }
  const c9PostTickVictims = new Set(
    round.kills
      .filter((k) => k.t > latestTickT && k.t <= currentTime && k.victimTeam === 'C9')
      .map((k) => k.victim)
  );
  const oppPostTickVictims = new Set(
    round.kills
      .filter((k) => k.t > latestTickT && k.t <= currentTime && k.victimTeam === 'OPP')
      .map((k) => k.victim)
  );
  const c9CausalAlive = (
    latestTickPlayers ? latestTickPlayers.filter((p) => p.team === 'C9' && p.alive) : c9AliveVisible
  ).filter((p) => !c9PostTickVictims.has(p.name));
  const oppCausalAlive = (
    latestTickPlayers ? latestTickPlayers.filter((p) => p.team === 'OPP' && p.alive) : oppAliveVisible
  ).filter((p) => !oppPostTickVictims.has(p.name));
  const c9N = latestTickPlayers
    ? c9CausalAlive.length
    : povMode === 'ALL'
      ? c9AliveVisible.length
      : Math.max(0, initC9Count - c9PostTickVictims.size);
  const oppN = latestTickPlayers
    ? oppCausalAlive.length
    : povMode === 'ALL'
      ? oppAliveVisible.length
      : Math.max(0, initOppCount - oppPostTickVictims.size);

  // 1. Settled Spike state (never reveal unseen enemy defuser identity in Fog POV)
  const settledSpike = round.spikeEvents.find(
    (s) => (s.type === 'defused' || s.type === 'detonated') && currentTime >= s.t
  );
  if (settledSpike) {
    if (settledSpike.type === 'defused') {
      const defTeam = round.c9Side === 'DEF' ? 'C9' : 'OPP';
      const defTeamName = defTeam === 'C9' ? c9Name : oppName;
      const actorKnown =
        povMode === 'ALL' ||
        defTeam === povMode ||
        Boolean(defusedActorObserved);
      const actorEn = actorKnown ? settledSpike.playerName : `${defTeamName} Defender`;
      const actorZh = actorKnown ? settledSpike.playerName : `${defTeamName} 防守方`;
      return {
        mood: 'end',
        badgeEn: 'DEFUSED',
        badgeZh: '拆包翻盘',
        textEn: `${actorEn} sticks the defuse on ${settledSpike.site}-Site to close Round ${round.roundNumber}.`,
        textZh: `${actorZh} 在 ${settledSpike.site} 点强拆爆能器成功，终结第 ${round.roundNumber} 回合。`,
      };
    }
    return {
      mood: 'end',
      badgeEn: 'DETONATED',
      badgeZh: '引爆获胜',
      textEn: `Spike detonates on ${settledSpike.site}-Site — attackers lock down the post-plant.`,
      textZh: `爆能器在 ${settledSpike.site} 点引爆，进攻方稳健守包拿下本分。`,
    };
  }

  // 2. Active Fake Defuse mindgame (NEVER look ahead past currentTime!)
  const recentFake = (round.defuseAttempts ?? []).find(
    (d) =>
      d.type === 'stop' &&
      currentTime >= d.t &&
      currentTime - d.t <= 2.6 &&
      (povMode === 'ALL' || d.team === povMode)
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

  // 3. Fresh Kill / First Blood (public killfeed within 2.8s)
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

  // 4. Live 1vX Clutch tension (never identify hidden enemy weapon/location in Fog POV)
  if ((c9N === 1 && oppN >= 1) || (oppN === 1 && c9N >= 1)) {
    const c9IsSolo = c9N === 1;
    const soloTeamVisible = povMode === 'ALL' || (c9IsSolo ? povMode === 'C9' : povMode === 'OPP');
    const solo = (c9IsSolo ? c9CausalAlive : oppCausalAlive)[0];
    const enemies = c9IsSolo ? oppN : c9N;
    const soloTeam = c9IsSolo ? c9Name : oppName;
    if (solo && soloTeamVisible) {
      return {
        mood: 'clutch',
        badgeEn: `CLUTCH 1v${enemies}`,
        badgeZh: `残局 1v${enemies}`,
        textEn: `${solo.name} (${solo.agent}, ${solo.weapon}) is last alive for ${soloTeam} against ${enemies}.`,
        textZh: `${soloTeam} 仅剩 ${solo.name}（${solo.agent} · ${solo.weapon}）一人，正在应对 1v${enemies} 残局。`,
      };
    }
    return {
      mood: 'clutch',
      badgeEn: `CLUTCH 1v${enemies}`,
      badgeZh: `残局 1v${enemies}`,
      textEn: `${soloTeam} is down to a 1v${enemies} clutch — location masked in Fog of War.`,
      textZh: `${soloTeam} 进入 1v${enemies} 残局，具体武器与站位受战争迷雾遮蔽。`,
    };
  }

  // 5. Post-plant retake state (public bomb-planted HUD cue)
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

  // 6. Fresh Ultimate Orb capture (disclosed only when own team or explicitly observed in POV)
  const orbList = round.orbCaptures ?? [];
  let freshOrbIdx = -1;
  for (let oi = 0; oi < orbList.length; oi++) {
    const o = orbList[oi];
    if (
      currentTime >= o.t &&
      currentTime - o.t <= 2.5 &&
      (povMode === 'ALL' || o.team === povMode || Boolean(observableOrbIndices?.has(oi)))
    ) {
      freshOrbIdx = oi;
      break;
    }
  }
  if (freshOrbIdx >= 0) {
    const freshOrb = orbList[freshOrbIdx];
    const teamLabel = freshOrb.team === 'C9' ? c9Name : oppName;
    const isOwn = povMode === 'ALL' || freshOrb.team === povMode;
    return {
      mood: 'utility',
      badgeEn: 'ULT ORB +1',
      badgeZh: '大招球争夺',
      textEn: isOwn
        ? `${freshOrb.playerName} secures the ${freshOrb.zone} Ultimate Orb (+1 Ult point).`
        : `Observed ${teamLabel} securing the ${freshOrb.zone} Ultimate Orb (+1 Ult point).`,
      textZh: isOwn
        ? `${freshOrb.playerName} 控下 ${freshOrb.zone} 大招球（大招充能 +1），抢占资源优势。`
        : `目击 ${teamLabel} 控下 ${freshOrb.zone} 大招球（+1 充能）。`,
    };
  }

  // 7. Recent observable Utility (sorted chronologically by observation time, describing unwitnessed onset passively)
  const freshUtilCandidates: Array<{
    ab: RoundData['abilities'][0];
    obsT: number;
    onsetObserved: boolean;
  }> = [];
  for (const a of round.abilities) {
    if (a.preRoundSetup) continue;
    const isOwn = povMode === 'ALL' || a.team === povMode;
    if (!isOwn && (!observableAbilityIds || !observableAbilityIds.has(a.id))) continue;
    const obsT = isOwn ? a.t : abilityFirstObservedAt?.get(a.id);
    if (obsT === undefined || obsT > currentTime || currentTime - obsT > 3.0) continue;
    const onsetObserved = isOwn || Boolean(onsetObservedAbilityIds?.has(a.id));
    freshUtilCandidates.push({ ab: a, obsT, onsetObserved });
  }
  freshUtilCandidates.sort((a, b) => b.obsT - a.obsT || a.ab.id.localeCompare(b.ab.id));
  const freshUtilItem = freshUtilCandidates[0];
  if (freshUtilItem) {
    const { ab: freshUtil, onsetObserved } = freshUtilItem;
    const abName = freshUtil.abilityName || freshUtil.type.toUpperCase();
    const utilTeamName = freshUtil.team === 'C9' ? c9Name : oppName;
    const casterKnown =
      povMode === 'ALL' ||
      freshUtil.team === povMode ||
      Boolean(casterObservedAbilityIds?.has(freshUtil.id));
    const actorEn = casterKnown ? `${freshUtil.playerName} (${freshUtil.agent})` : utilTeamName;
    const actorZh = casterKnown ? `${freshUtil.playerName}（${freshUtil.agent}）` : utilTeamName;
    if (!onsetObserved) {
      return {
        mood: 'utility',
        badgeEn: 'UTILITY',
        badgeZh: '道具博弈',
        textEn: `Observed ${utilTeamName} ${abName} active in ${freshUtil.zone}.`,
        textZh: `侦测到 ${utilTeamName} 在 ${freshUtil.zone} 部署的 ${abName} 生效中。`,
      };
    }
    return {
      mood: 'utility',
      badgeEn: 'UTILITY',
      badgeZh: '道具博弈',
      textEn: `${actorEn} casts ${abName} toward ${freshUtil.zone}.`,
      textZh: `${actorZh} 向 ${freshUtil.zone} 释放 ${abName}，争夺通道控制权。`,
    };
  }

  // 8. Opening / Heavy-weapon watch (fail closed in Fog POV unless causal survivor AND inspectable via LOS)
  const opHolder = visiblePlayers.find(
    (p) =>
      p.alive &&
      (p.hasOperator || p.weapon === 'Operator') &&
      !(p.team === 'C9' ? c9PostTickVictims : oppPostTickVictims).has(p.name) &&
      (povMode === 'ALL' || p.team === povMode || Boolean(inspectablePlayerIds?.has(p.id)))
  );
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
