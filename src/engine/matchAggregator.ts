import type { MatchSeries, RoundData } from '../types/telemetry';

function normalizeFocusFamily(name: string): string {
  const low = name.toLowerCase().trim();
  if (low.includes('cloud9')) return 'cloud9';
  return low;
}

/**
 * Merges multiple official matches on the same map into a single unified MatchSeries
 * for multi-series scouting, Utility Placement clustering, and Operator tendency profiling
 * with statistically significant sample sizes (e.g. 43–48 rounds across 2+ matches).
 */
export function mergeSeriesForScouting(matches: MatchSeries[]): MatchSeries {
  if (matches.length === 0) {
    throw new Error('Cannot aggregate an empty match list');
  }
  for (const m of matches) {
    if (!m.rounds || m.rounds.length === 0) {
      throw new Error(`Cannot aggregate match with zero completed rounds: ${m.id}`);
    }
  }

  // Deduplicate exact match instances (seriesId + gameNumber or id)
  const seenKeys = new Set<string>();
  for (const m of matches) {
    const key = m.seriesId ? `${m.seriesId}:${m.gameNumber ?? 1}` : m.id;
    if (seenKeys.has(key)) {
      throw new Error(`Duplicate game detected in aggregation pool: ${key}`);
    }
    seenKeys.add(key);
  }

  if (matches.length === 1) {
    return {
      ...matches[0],
      sourceKind: 'local-aggregate',
      sampleRateMeasured: matches[0].sampleRateMeasured === true,
    };
  }

  const base = matches[0];
  const mapId = base.map;
  const focusFamily = normalizeFocusFamily(base.c9TeamName);

  for (const m of matches) {
    if (m.map !== mapId) {
      throw new Error(`Mixed map aggregation rejected: expected ${mapId}, received ${m.map}`);
    }
    if (normalizeFocusFamily(m.c9TeamName) !== focusFamily) {
      throw new Error(
        `Incompatible focus team alignment rejected: ${base.c9TeamName} vs ${m.c9TeamName}`
      );
    }
  }

  const mergedRounds: RoundData[] = [];
  let seq = 1;
  const oppNames = new Set<string>();
  const c9Names = new Set<string>();

  matches.forEach((m, mIdx) => {
    c9Names.add(m.c9TeamName);
    oppNames.add(m.oppTeamName);
    const shortOpp = m.oppTeamName.split(' ')[0];
    const prefix = `[M${mIdx + 1} vs ${shortOpp} R`;

    for (const r of m.rounds) {
      mergedRounds.push({
        ...r,
        sourceRoundNumber: r.roundNumber,
        sourceGameNumber: m.gameNumber ?? 1,
        sourceSeriesId: m.seriesId ?? m.id,
        roundNumber: seq++,
        sampleRateHz: r.sampleRateHz ?? m.sampleRateHz ?? 1,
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
  const minHz = Math.min(...matches.map((m) => m.sampleRateHzMin ?? m.sampleRateHz ?? 1));
  const maxHz = Math.max(...matches.map((m) => m.sampleRateHz ?? 1));
  const dates = matches.map((m) => m.date).filter(Boolean).sort((a, b) => a.localeCompare(b));
  const dateLabel =
    dates.length === 0
      ? base.date
      : dates[0] === dates[dates.length - 1]
        ? dates[0]
        : `${dates[0]} – ${dates[dates.length - 1]}`;

  const isRealGridSource = matches.every((m) => m.dataSource === 'grid-real');
  const allLocalOfficial = matches.every(
    (m) =>
      m.dataSource === 'grid-real' &&
      m.sourceKind !== 'uploaded-grid' &&
      m.sourceKind !== 'uploaded-compact'
  );
  const distinctSeriesIds = new Set(matches.map((m) => m.seriesId ?? m.id));
  const totalPoseCount = matches.reduce((acc, m) => acc + (m.supplementPoseCount ?? 0), 0);
  const totalAim3DCount = matches.reduce((acc, m) => acc + (m.supplementAim3DCount ?? 0), 0);

  return {
    id: `agg-${mapId}-${matches.map((m) => `${m.seriesId ?? m.id}-g${m.gameNumber ?? 1}`).join('-')}`,
    seriesId: matches.map((m) => m.seriesId ?? m.id).join(','),
    title: `${c9Label} vs ${oppLabel} · ${mapTitle} (${matches.length} Matches · ${mergedRounds.length}R)`,
    map: mapId,
    c9TeamName: base.c9TeamName,
    oppTeamName: oppLabel,
    tournament: `Multi-Match Scouting Pool (${matches.length} ${allLocalOfficial ? 'Official GRID ' : isRealGridSource ? 'GRID ' : ''}Games / ${distinctSeriesIds.size} Series · ${mergedRounds.length} Rounds)`,
    date: dateLabel,
    rounds: mergedRounds,
    dataSource: isRealGridSource ? 'grid-real' : 'demo-preview',
    sourceKind: 'local-aggregate',
    hasAbilitySupplement: matches.some((m) => m.hasAbilitySupplement),
    supplementPoseCount: totalPoseCount,
    supplementAim3DCount: totalAim3DCount,
    sampleRateHz: maxHz,
    sampleRateHzMin: minHz,
    sampleRateMeasured: matches.every((m) => m.sampleRateMeasured === true),
    isPartialMatch: matches.some((m) => Boolean(m.isPartialMatch)),
    isCompleteCoverage: matches.every((m) => m.isCompleteCoverage === true),
  };
}
