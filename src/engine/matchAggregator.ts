import type { MatchSeries, RoundData } from '../types/telemetry';

/**
 * Merges multiple official matches on the same map into a single unified MatchSeries
 * for multi-series scouting, Utility Placement clustering, and Operator tendency profiling
 * with statistically significant sample sizes (e.g. 43–48 rounds across 2+ matches).
 */
export function mergeSeriesForScouting(matches: MatchSeries[]): MatchSeries {
  if (matches.length === 0) {
    throw new Error('Cannot aggregate an empty match list');
  }
  if (matches.length === 1) {
    return matches[0];
  }

  const base = matches[0];
  const mapId = base.map;
  const sameMap = matches.filter((m) => m.map === mapId);

  const mergedRounds: RoundData[] = [];
  let seq = 1;
  const oppNames = new Set<string>();
  const c9Names = new Set<string>();

  sameMap.forEach((m, mIdx) => {
    c9Names.add(m.c9TeamName);
    oppNames.add(m.oppTeamName);
    const shortOpp = m.oppTeamName.split(' ')[0];
    const prefix = `[M${mIdx + 1} vs ${shortOpp} R`;

    for (const r of m.rounds) {
      mergedRounds.push({
        ...r,
        roundNumber: seq++,
        playbookTagEn: `${prefix}${r.roundNumber}] ${r.playbookTagEn ?? 'Tactical Round'}`,
        playbookTagZh: `${prefix}${r.roundNumber}] ${r.playbookTagZh ?? '战术回合'}`,
      });
    }
  });

  const c9Label = Array.from(c9Names).join(' / ');
  const oppLabel =
    oppNames.size === 1
      ? Array.from(oppNames)[0]
      : `${Array.from(oppNames).slice(0, 2).join(' + ')}${oppNames.size > 2 ? ` +${oppNames.size - 2}` : ''}`;

  const mapTitle = mapId.charAt(0).toUpperCase() + mapId.slice(1);
  const maxHz = Math.max(...sameMap.map((m) => m.sampleRateHz ?? 1));

  return {
    id: `agg-${mapId}-${sameMap.map((m) => m.seriesId ?? m.id).join('-')}`,
    seriesId: sameMap.map((m) => m.seriesId ?? m.id).join(','),
    title: `${c9Label} vs ${oppLabel} · ${mapTitle} (${sameMap.length} Matches · ${mergedRounds.length}R)`,
    map: mapId,
    c9TeamName: base.c9TeamName,
    oppTeamName: oppLabel,
    tournament: `Multi-Match Scouting Pool (${sameMap.length} Official GRID Series · ${mergedRounds.length} Rounds)`,
    date: `${sameMap[sameMap.length - 1].date} – ${sameMap[0].date}`,
    rounds: mergedRounds,
    dataSource: sameMap.every((m) => m.dataSource === 'grid-real') ? 'grid-real' : 'demo-preview',
    hasAbilitySupplement: sameMap.some((m) => m.hasAbilitySupplement),
    sampleRateHz: maxHz,
  };
}
