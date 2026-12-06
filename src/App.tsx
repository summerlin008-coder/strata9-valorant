import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnalyticsPanel } from './components/AnalyticsPanel';
import { BOOKMARK_TAG_META, BriefPanel } from './components/BriefPanel';
import { MatchLibraryModal } from './components/MatchLibraryModal';
import { OperatorProfilerPanel } from './components/OperatorProfilerPanel';
import { ScoutingPanel } from './components/ScoutingPanel';
import { ShortcutsModal } from './components/ShortcutsModal';
import { UtilityIntelPanel } from './components/UtilityIntelPanel';
import {
  type DrawShape,
  type PinnedSnapshot,
  TacticalMapCanvas,
  type TacticalMapCanvasHandle,
} from './components/TacticalMapCanvas';
import { TimelineScrubber } from './components/TimelineScrubber';
import {
  computeDualResourceBudget,
  derivePovFrameState,
  formatClockMs,
  isRoundSettledAtTime,
  type PovMode,
} from './engine/fogAndResources';
import { parseGridInput } from './engine/gridParser';
import type { WalkabilityMask } from './engine/losEngine';
import { analyzeOperatorProfile, type OperatorFilter } from './engine/operatorProfiler';
import {
  classifyJsonlFeedBytes,
  DEFAULT_MAX_LINE_BYTES,
  parseRealGridSeries,
  peekGridMapId,
  validateDecodedLineBounds,
} from './engine/realGridParser';
import type { GridWorkerInMessage, GridWorkerOutMessage } from './workers/gridParse.worker';
import { BUILTIN_SERIES } from './engine/sampleData';
import { analyzeMatchScouting } from './engine/scouting';
import {
  computeLiveDualMetrics,
  computeRoundWinProbCurve,
  detectTurningPoints,
  type TurningPoint,
} from './engine/turningPoints';
import { analyzeUtilityPlacement, type UtilityFilter } from './engine/utilityIntel';
import type {
  CoachBookmark,
  CoachBookmarkTag,
  GridCatalogItem,
  GridCatalogResponse,
  MapId,
  MatchSeries,
  PlayerSample,
} from './types/telemetry';

type RightTab = 'scout' | 'utility' | 'operator' | 'live' | 'analytics' | 'brief';
type Lang = 'en' | 'zh';

interface TimelineEventItem {
  id: string;
  t: number;
  kind: 'kill' | 'ability' | 'spike' | 'orb';
  team: 'C9' | 'OPP' | 'NEUTRAL';
  title: string;
  detail: string;
  badge?: string;
  abilityId?: string;
  orbIdx?: number;
  spikeType?: 'planted' | 'defused' | 'detonated';
  playerName?: string;
  playerTeam?: 'C9' | 'OPP';
  hideInFog?: boolean;
}

function formatSupplementLabel(
  series: MatchSeries,
  has3DAim: boolean,
  lang: Lang,
  compact = false
): string {
  if (!series.hasAbilitySupplement) return '';
  const hasPoses = (series.supplementPoseCount ?? 0) > 0;
  if (compact) {
    if (has3DAim) return ' · +3D SUP';
    return hasPoses ? ' · +SUP (XY)' : ' · +SUP META';
  }
  if (has3DAim) {
    return lang === 'zh' ? ' · 3D 技能补全' : ' · 3D Ability Supplement';
  }
  if (!hasPoses) {
    return lang === 'zh' ? ' · 技能元数据补全' : ' · Ability Metadata Supplement';
  }
  return lang === 'zh' ? ' · 技能补全 (XY)' : ' · Ability Supplement (XY)';
}

interface BookmarkDraft {
  seriesId: string;
  roundNumber: number;
  timeSec: number;
  wpPct: number | null;
  scoreLabel: string;
  snapshotDataUrl?: string;
}

const TOUR_CAPTIONS: Record<number, { en: string; zh: string }> = {
  1: {
    en: '1/6 · Clean Broadcast Film — Role Badges, Live Story & First Blood FX',
    zh: '1/6 · 清爽转播实况 — 四大角色徽章、白话解说条与首杀曳光特效',
  },
  2: {
    en: '2/6 · Player Spotlight — 15s Golden Trail & Role Telemetry Card',
    zh: '2/6 · 单人聚焦追踪 — 15 秒金色行动轨迹与角色专属战情卡',
  },
  3: {
    en: '3/6 · Tactical War Room + OPP POV Fog-of-War — Territory, Crossfires & LKP Ghosts',
    zh: '3/6 · 战术解构 + 对手战争迷雾 — 控图热力、交叉火力与最后已知残影',
  },
  4: {
    en: '4/6 · Category 1 Utility Intel — Placeables-First & 3D Aim-Ray Landing Projections',
    zh: '4/6 · Category 1 道具侦察 — 哨位部署物优先与 3D 瞄准射线落点推演',
  },
  5: {
    en: '5/6 · Category 1 Operator & Odin Profiler — 0–20s / 20–40s / 40s+ Sniper Beams',
    zh: '5/6 · Category 1 狙击与奥丁画像 — 三时间窗激进/稳健拆解与狙击射线',
  },
  6: {
    en: '6/6 · Same-Frame Coach Whiteboard + Film-Room Brief — Pin Counter-Play & Export .md',
    zh: '6/6 · 同帧战术白板与复盘简报 — 画反制方案、自动钉选快照并导出 .md',
  },
};

export function App() {
  const [lang, setLang] = useState<Lang>('en');
  const [selectedMap, setSelectedMap] = useState<'ascent' | 'haven'>('ascent');
  const [importedSeries, setImportedSeries] = useState<MatchSeries | null>(null);
  const [datasetUid, setDatasetUid] = useState<string>('demo-ascent');
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [catalog, setCatalog] = useState<GridCatalogResponse>({
    available: false,
    totalCatalogSeries: 0,
    localMatches: [],
  });
  const [loadingMatchKey, setLoadingMatchKey] = useState<string | null>(null);

  const activeSeries: MatchSeries = importedSeries ?? BUILTIN_SERIES[selectedMap];
  const activeDatasetKey = importedSeries ? datasetUid : `demo-${selectedMap}`;
  const rounds = activeSeries.rounds;

  const [selectedRoundIndex, setSelectedRoundIndex] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);

  const [activeTab, setActiveTab] = useState<RightTab>('scout');
  const [highlightedZone, setHighlightedZone] = useState<string | null>(null);
  const [activeRuleId, setActiveRuleId] = useState<string | null>(null);
  const [focusedPlayerId, setFocusedPlayerId] = useState<string | null>(null);
  const [utilityFilter, setUtilityFilter] = useState<UtilityFilter>({
    team: 'OPP',
    side: 'ALL',
    category: 'placeable',
    timeWindow: 'all',
    playerName: 'ALL',
    abilityId: 'ALL',
  });
  const [selectedUtilClusterId, setSelectedUtilClusterId] = useState<string | null>(null);
  const [operatorFilter, setOperatorFilter] = useState<OperatorFilter>({
    team: 'OPP',
    side: 'ALL',
    weapon: 'all',
    timeWindow: 'all',
  });
  const [selectedOpClusterId, setSelectedOpClusterId] = useState<string | null>(null);
  const [snapshotsBySeries, setSnapshotsBySeries] = useState<Record<string, PinnedSnapshot[]>>({});
  const [bookmarksBySeries, setBookmarksBySeries] = useState<Record<string, CoachBookmark[]>>({});
  const pinnedSnapshots = snapshotsBySeries[activeDatasetKey] ?? [];
  const bookmarks = bookmarksBySeries[activeDatasetKey] ?? [];
  const [bookmarkComposerOpen, setBookmarkComposerOpen] = useState(false);
  const [bookmarkDraft, setBookmarkDraft] = useState<BookmarkDraft | null>(null);
  const [bookmarkTag, setBookmarkTag] = useState<CoachBookmarkTag>('over-rotation');
  const [bookmarkNote, setBookmarkNote] = useState('');
  const isTourPinRef = useRef(false);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [povMode, setPovMode] = useState<PovMode>('ALL');
  const [walkMasksByMap, setWalkMasksByMap] = useState<Partial<Record<MapId, WalkabilityMask>>>({});
  const [tourWhiteboardShapes, setTourWhiteboardShapes] = useState<DrawShape[] | null>(null);
  const [showUpcomingTimeline, setShowUpcomingTimeline] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const eventLogContainerRef = useRef<HTMLDivElement | null>(null);
  const activeEventRef = useRef<HTMLButtonElement | null>(null);
  const mapCanvasRef = useRef<TacticalMapCanvasHandle | null>(null);
  const tourTimersRef = useRef<number[]>([]);
  const tourPinRafRef = useRef<number | null>(null);
  const tourPinGenRef = useRef(0);
  const tourScheduleGenRef = useRef(0);
  const selectionGenRef = useRef(0);
  const loadCounterRef = useRef(0);
  const uploadWorkerRef = useRef<Worker | null>(null);
  const activeUploadCancelRef = useRef<(() => void) | null>(null);
  const networkAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const activeDatasetKeyRef = useRef(activeDatasetKey);
  activeDatasetKeyRef.current = activeDatasetKey;
  const currentRoundNumberRef = useRef(rounds[selectedRoundIndex]?.roundNumber ?? rounds[0]?.roundNumber ?? 1);
  currentRoundNumberRef.current = rounds[selectedRoundIndex]?.roundNumber ?? rounds[0]?.roundNumber ?? 1;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  const isOmniscientTab = (tab: RightTab): boolean =>
    tab === 'scout' || tab === 'utility' || tab === 'operator' || tab === 'analytics' || tab === 'brief';

  const commitViewMode = useCallback((nextTab: RightTab, nextPov: PovMode) => {
    setActiveTab(nextTab);
    setPovMode(nextPov);
    if (nextPov !== 'ALL') {
      setHighlightedZone(null);
      setActiveRuleId(null);
      mapCanvasRef.current?.setHeatmaps({ duels: false, default: false, utility: false });
    }
  }, []);

  const selectRightTab = useCallback(
    (tab: RightTab) => {
      const nextPov = isOmniscientTab(tab) ? 'ALL' : povMode;
      commitViewMode(tab, nextPov);
    },
    [commitViewMode, povMode]
  );

  const handleChangePovMode = useCallback(
    (mode: PovMode) => {
      const nextTab = mode !== 'ALL' && isOmniscientTab(activeTab) ? 'live' : activeTab;
      commitViewMode(nextTab, mode);
    },
    [activeTab, commitViewMode]
  );

  const handleWalkMaskLoaded = useCallback((mId: MapId, mask: WalkabilityMask | null) => {
    if (mask) {
      setWalkMasksByMap((prev) => ({ ...prev, [mId]: mask }));
    }
  }, []);

  const resetSeriesScopedState = useCallback(() => {
    setHighlightedZone(null);
    setActiveRuleId(null);
    setFocusedPlayerId(null);
    setSelectedUtilClusterId(null);
    setSelectedOpClusterId(null);
    setBookmarkComposerOpen(false);
    setBookmarkDraft(null);
    setBookmarkNote('');
    setShowUpcomingTimeline(false);
    setUtilityFilter((prev) => ({ ...prev, playerName: 'ALL', abilityId: 'ALL' }));
  }, []);

  const cancelActiveUpload = useCallback(() => {
    selectionGenRef.current += 1;
    if (networkAbortRef.current) {
      networkAbortRef.current.abort();
      networkAbortRef.current = null;
    }
    const cancel = activeUploadCancelRef.current;
    activeUploadCancelRef.current = null;
    if (cancel) cancel();
    if (uploadWorkerRef.current) {
      uploadWorkerRef.current.terminate();
      uploadWorkerRef.current = null;
    }
  }, []);

  const currentRound = rounds[selectedRoundIndex] ?? rounds[0];

  // Reset series-scoped selection/filter/draft state whenever active match instance changes
  useEffect(() => {
    resetSeriesScopedState();
  }, [activeDatasetKey, resetSeriesScopedState]);

  // Rank rounds to highlight the single highest-drama full-buy tactical showdown
  const topClimaxRoundIndex = useMemo(() => {
    if (rounds.length === 0) return null;
    let bestIdx = 0;
    let bestScore = -1;
    rounds.forEach((r, idx) => {
      let score = 0;
      if (r.c9Economy === 'full' && r.oppEconomy === 'full') score += 6;
      else if (r.c9Economy === 'full' || r.oppEconomy === 'full') score += 2.5;
      const hasHeavy = r.ticks.some((tk) =>
        tk.players.some((p) => p.hasOperator || p.weapon === 'Operator' || p.hasOdin || p.weapon === 'Odin')
      );
      if (hasHeavy) score += 3.5;
      if (r.spikeEvents.some((s) => s.type === 'planted')) score += 2.5;
      if ((r.defuseAttempts ?? []).some((d) => d.type === 'stop')) score += 2;
      if (r.winReason === 'spike-defused') score += 1.5;
      score += r.kills.length * 0.9 + Math.min(12, r.abilities.length) * 0.35;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    });
    return bestIdx;
  }, [rounds]);

  const matchScopeLabel = useMemo(() => {
    const n = rounds.length;
    const isAgg = activeSeries.sourceKind === 'local-aggregate' || activeSeries.id.startsWith('agg-');
    if (isAgg && activeSeries.isPartialMatch) {
      return lang === 'zh' ? `聚合残缺 · ${n} 回合` : `AGG · PARTIAL · ${n}R`;
    }
    if (activeSeries.isPartialMatch) {
      return lang === 'zh' ? `残缺场次 · ${n} 回合` : `PARTIAL · ${n}R`;
    }
    if (isAgg) {
      return lang === 'zh' ? `跨场聚合 · ${n} 回合` : `MULTI-MATCH · ${n}R`;
    }
    if (activeSeries.dataSource === 'grid-real') {
      return lang === 'zh' ? `完整全场 · ${n} 回合` : `FULL MATCH · ${n}R`;
    }
    return lang === 'zh' ? `精选预览 · ${n} 回合` : `PREVIEW · ${n}R`;
  }, [
    rounds.length,
    activeSeries.sourceKind,
    activeSeries.id,
    activeSeries.isPartialMatch,
    activeSeries.dataSource,
    lang,
  ]);

  const handleJumpTopClimax = useCallback(() => {
    if (topClimaxRoundIndex === null) return;
    setSelectedRoundIndex(topClimaxRoundIndex);
    setCurrentTime(4);
    setHighlightedZone(null);
    setIsPlaying(true);
  }, [topClimaxRoundIndex]);

  const scoutingReport = useMemo(
    () => analyzeMatchScouting(activeSeries),
    [activeSeries]
  );

  const utilityIntelReport = useMemo(
    () => analyzeUtilityPlacement(activeSeries, utilityFilter),
    [activeSeries, utilityFilter]
  );

  const operatorProfileReport = useMemo(
    () => analyzeOperatorProfile(activeSeries, operatorFilter),
    [activeSeries, operatorFilter]
  );

  const winProbCurve = useMemo(
    () => (currentRound ? computeRoundWinProbCurve(currentRound) : []),
    [currentRound]
  );

  const turningPoints = useMemo(
    () =>
      currentRound
        ? detectTurningPoints(
            currentRound,
            activeSeries.map,
            activeSeries.c9TeamName,
            activeSeries.oppTeamName
          )
        : [],
    [currentRound, activeSeries.map, activeSeries.c9TeamName, activeSeries.oppTeamName]
  );

  const liveMetrics = useMemo(
    () =>
      currentRound ? computeLiveDualMetrics(currentRound, currentTime, winProbCurve) : null,
    [currentRound, currentTime, winProbCurve]
  );

  const handleJumpTurningPoint = (tp: TurningPoint) => {
    setCurrentTime(Math.max(0, tp.t - 0.6));
    setIsPlaying(false);
    setHighlightedZone(tp.zone);
  };

  // 60fps requestAnimationFrame playback loop
  useEffect(() => {
    if (!isPlaying || !currentRound) return;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dtSec = ((now - lastTs) / 1000) * speed;
      lastTs = now;

      setCurrentTime((prev) => {
        const next = prev + dtSec;
        if (next >= currentRound.durationSec) {
          setIsPlaying(false);
          return currentRound.durationSec;
        }
        return next;
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, speed, currentRound]);

  const liveScoreForRound = useMemo(() => {
    if (!currentRound) return { c9: 0, opp: 0, settled: false };
    const settled = isRoundSettledAtTime(currentRound, currentTime);
    return {
      settled,
      c9: settled
        ? currentRound.c9ScoreAfter
        : currentRound.winner === 'C9'
          ? Math.max(0, currentRound.c9ScoreAfter - 1)
          : currentRound.c9ScoreAfter,
      opp: settled
        ? currentRound.oppScoreAfter
        : currentRound.winner === 'OPP'
          ? Math.max(0, currentRound.oppScoreAfter - 1)
          : currentRound.oppScoreAfter,
    };
  }, [currentRound, currentTime]);

  const handleOpenBookmarkComposer = useCallback(() => {
    setIsPlaying(false);
    if (currentRound) {
      const snapshotDataUrl = mapCanvasRef.current?.captureSnapshotDataUrl() ?? undefined;
      setBookmarkDraft({
        seriesId: activeDatasetKey,
        roundNumber: currentRound.roundNumber,
        timeSec: +currentTime.toFixed(3),
        wpPct: povMode === 'ALL' ? (liveMetrics?.c9WpPct ?? null) : null,
        scoreLabel: `${activeSeries.c9TeamName} ${liveScoreForRound.c9}:${liveScoreForRound.opp} ${activeSeries.oppTeamName}`,
        snapshotDataUrl,
      });
    } else {
      setBookmarkDraft(null);
    }
    setBookmarkComposerOpen(true);
  }, [activeDatasetKey, activeSeries.c9TeamName, activeSeries.oppTeamName, currentRound, currentTime, liveMetrics?.c9WpPct, liveScoreForRound.c9, liveScoreForRound.opp, povMode]);

  const handleTogglePlay = useCallback(() => {
    if (!currentRound) return;
    if (!isPlaying && currentTime >= currentRound.durationSec - 0.05) {
      setCurrentTime(0);
    }
    setIsPlaying((p) => !p);
  }, [currentRound, currentTime, isPlaying]);

  const handleSaveBookmark = () => {
    if (!bookmarkDraft || bookmarkDraft.seriesId !== activeDatasetKey) return;
    const draft = bookmarkDraft;
    const nextBm: CoachBookmark = {
      id: `bm-${Date.now()}`,
      roundNumber: draft.roundNumber,
      timeSec: draft.timeSec,
      tag: bookmarkTag,
      note: bookmarkNote.trim(),
      scoreLabel: draft.scoreLabel,
      wpPct: draft.wpPct,
      snapshotDataUrl: draft.snapshotDataUrl,
    };
    const key = activeDatasetKey;
    setBookmarksBySeries((prev) => ({
      ...prev,
      [key]: [nextBm, ...(prev[key] ?? [])],
    }));
    setBookmarkNote('');
    setBookmarkDraft(null);
    setBookmarkComposerOpen(false);
    if (povMode === 'ALL') {
      commitViewMode('brief', 'ALL');
    }
  };

  const handleJumpToBookmark = (bm: CoachBookmark) => {
    const idx = rounds.findIndex((r) => r.roundNumber === bm.roundNumber);
    if (idx >= 0) setSelectedRoundIndex(idx);
    setCurrentTime(bm.timeSec);
    setIsPlaying(false);
  };

  // Full film-room keyboard shortcuts (Space, ←/→, Shift+←/→, [/], B, F, G, T, R, W, ?, Esc)
  const kbStateRef = useRef({
    handleOpenBookmarkComposer,
    handleTogglePlay,
    handleChangePovMode,
    povMode,
    durationSec: currentRound?.durationSec ?? 100,
    roundsLen: rounds.length,
    shortcutsOpen,
    libraryOpen,
    bookmarkComposerOpen,
  });
  kbStateRef.current = {
    handleOpenBookmarkComposer,
    handleTogglePlay,
    handleChangePovMode,
    povMode,
    durationSec: currentRound?.durationSec ?? 100,
    roundsLen: rounds.length,
    shortcutsOpen,
    libraryOpen,
    bookmarkComposerOpen,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const kb = kbStateRef.current;
      if (e.key === 'Escape') {
        if (kb.shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (kb.libraryOpen) {
          setLibraryOpen(false);
          return;
        }
        if (kb.bookmarkComposerOpen) {
          setBookmarkDraft(null);
          setBookmarkComposerOpen(false);
          return;
        }
      }

      if (kb.shortcutsOpen || kb.libraryOpen) {
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      const isInteractiveControl = Boolean(
        target?.closest('button, a[href], summary, [role="button"], [role="tab"], [role="slider"]')
      );

      if (e.code === 'Space') {
        if (isInteractiveControl) return;
        e.preventDefault();
        kb.handleTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        if (target?.getAttribute('role') === 'tab' || target?.closest('[role="slider"]')) return;
        e.preventDefault();
        const delta = e.shiftKey ? 5 : 1;
        setCurrentTime((t) => Math.max(0, +(t - delta).toFixed(1)));
      } else if (e.key === 'ArrowRight') {
        if (target?.getAttribute('role') === 'tab' || target?.closest('[role="slider"]')) return;
        e.preventDefault();
        const delta = e.shiftKey ? 5 : 1;
        const maxT = kb.durationSec;
        setCurrentTime((t) => Math.min(maxT, +(t + delta).toFixed(1)));
      } else if (e.key === '[') {
        e.preventDefault();
        setSelectedRoundIndex((i) => Math.max(0, i - 1));
        setCurrentTime(0);
        setHighlightedZone(null);
        setFocusedPlayerId(null);
      } else if (e.key === ']') {
        e.preventDefault();
        setSelectedRoundIndex((i) => Math.min(kb.roundsLen - 1, i + 1));
        setCurrentTime(0);
        setHighlightedZone(null);
        setFocusedPlayerId(null);
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        kb.handleOpenBookmarkComposer();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        const next = kb.povMode === 'ALL' ? 'C9' : kb.povMode === 'C9' ? 'OPP' : 'ALL';
        kb.handleChangePovMode(next);
      } else if (e.key === 'g' || e.key === 'G') {
        e.preventDefault();
        mapCanvasRef.current?.toggleTerritory();
      } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        mapCanvasRef.current?.toggleTactics();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        mapCanvasRef.current?.toggleRuler();
      } else if (e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        mapCanvasRef.current?.toggleWhiteboard();
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const stopTour = useCallback(() => {
    tourScheduleGenRef.current += 1;
    tourPinGenRef.current += 1;
    tourTimersRef.current.forEach((id) => window.clearTimeout(id));
    tourTimersRef.current = [];
    if (tourPinRafRef.current !== null) {
      cancelAnimationFrame(tourPinRafRef.current);
      tourPinRafRef.current = null;
    }
    setTourWhiteboardShapes(null);
    mapCanvasRef.current?.setWhiteboard(false, undefined, { silent: true });
    setTourStep(null);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      tourTimersRef.current.forEach((id) => window.clearTimeout(id));
      if (tourPinRafRef.current !== null) {
        cancelAnimationFrame(tourPinRafRef.current);
        tourPinRafRef.current = null;
      }
      cancelActiveUpload();
    };
  }, [cancelActiveUpload]);

  const applyTourBeat = useCallback(
    (step: number) => {
      tourPinGenRef.current += 1;
      const beatGen = tourPinGenRef.current;
      const series = activeSeries;
      const dramaIdx =
        topClimaxRoundIndex !== null
          ? topClimaxRoundIndex
          : Math.min(series.rounds.length - 1, Math.max(0, Math.min(2, series.rounds.length - 1)));
      const dramaRound = series.rounds[dramaIdx] ?? series.rounds[0];
      const fbKill = dramaRound?.kills.find((k) => k.firstBlood) ?? dramaRound?.kills[0];
      const roundDur = Math.max(0, dramaRound?.durationSec ?? 0);
      const rawPeak = fbKill ? +(fbKill.t + 0.4).toFixed(1) : Math.min(16, +(roundDur * 0.5).toFixed(1));
      const peakT = dramaRound
        ? Math.max(0, Math.min(Math.max(0, roundDur - 0.5), rawPeak))
        : 0;
      const fbStartT = fbKill
        ? Math.max(0, Math.min(peakT, +(fbKill.t - 1.3).toFixed(1)))
        : Math.max(0, +(peakT * 0.5).toFixed(1));

      // Pick the Operator holder or first Duelist for Beat 2 Spotlight
      const samplePlayers = dramaRound
        ? derivePovFrameState(dramaRound, peakT, 'ALL', walkMasksByMap[series.map] ?? null).players
        : [];
      const spotlightTarget =
        samplePlayers.find((p) => p.alive && (p.hasOperator || p.weapon === 'Operator')) ??
        samplePlayers.find((p) => p.alive && p.role === 'Duelist') ??
        samplePlayers.find((p) => p.alive) ??
        null;

      const demoShapes: DrawShape[] = [
        {
          tool: 'arrow',
          color: '#00AEEF',
          points: [
            { x: 0.375, y: 0.315 },
            { x: 0.245, y: 0.445 },
          ],
        },
        {
          tool: 'smoke',
          color: '#10B981',
          points: [
            { x: 0.25, y: 0.46 },
            { x: 0.295, y: 0.46 },
          ],
        },
      ];

      setTourStep(step);
      if (step !== 6) {
        setTourWhiteboardShapes(null);
        mapCanvasRef.current?.setWhiteboard(false, undefined, { silent: true });
      }
      if (step === 1) {
        setSelectedRoundIndex(dramaIdx);
        setCurrentTime(fbStartT);
        setSpeed(1);
        setIsPlaying(true);
        setHighlightedZone(null);
        setActiveRuleId(null);
        setFocusedPlayerId(null);
        const sid = activeDatasetKey;
        setSnapshotsBySeries((prev) => ({
          ...prev,
          [sid]: (prev[sid] ?? []).filter((s) => !s.id.startsWith('tour-')),
        }));
        commitViewMode('live', 'ALL');
        mapCanvasRef.current?.setOverlays({ territory: false, tactics: false });
        mapCanvasRef.current?.setHeatmaps({ duels: false, default: false, utility: false });
      } else if (step === 2) {
        setCurrentTime(peakT);
        setIsPlaying(false);
        setFocusedPlayerId(spotlightTarget ? spotlightTarget.id : null);
        commitViewMode('live', 'ALL');
        mapCanvasRef.current?.setOverlays({ territory: false, tactics: false });
      } else if (step === 3) {
        setFocusedPlayerId(null);
        setIsPlaying(false);
        mapCanvasRef.current?.setOverlays({ territory: true, tactics: true });
        commitViewMode('live', 'OPP');
      } else if (step === 4) {
        setFocusedPlayerId(null);
        commitViewMode('utility', 'ALL');
        mapCanvasRef.current?.setOverlays({ territory: false, tactics: false });
        setUtilityFilter((prev) => ({ ...prev, side: 'ALL', category: 'placeable', timeWindow: 'all' }));
      } else if (step === 5) {
        setOperatorFilter((prev) => ({ ...prev, side: 'ALL', weapon: 'all', timeWindow: 'all' }));
        commitViewMode('operator', 'ALL');
      } else if (step === 6) {
        setSelectedRoundIndex(dramaIdx);
        setCurrentTime(peakT);
        setIsPlaying(false);
        commitViewMode('brief', 'ALL');
        setTourWhiteboardShapes(demoShapes);
        mapCanvasRef.current?.setWhiteboard(true, undefined, { silent: true });
        const beatDatasetKey = activeDatasetKeyRef.current;
        const beatRoundNum = dramaRound?.roundNumber ?? 1;
        const pinTimer = window.setTimeout(() => {
          if (tourPinRafRef.current !== null) cancelAnimationFrame(tourPinRafRef.current);
          tourPinRafRef.current = requestAnimationFrame(() => {
            tourPinRafRef.current = requestAnimationFrame(() => {
              tourPinRafRef.current = null;
              if (
                !mountedRef.current ||
                tourPinGenRef.current !== beatGen ||
                activeDatasetKeyRef.current !== beatDatasetKey ||
                currentRoundNumberRef.current !== beatRoundNum ||
                Math.abs(currentTimeRef.current - peakT) >= 0.005
              ) {
                return;
              }
              try {
                isTourPinRef.current = true;
                mapCanvasRef.current?.pinSnapshot();
              } finally {
                isTourPinRef.current = false;
              }
            });
          });
        }, 280);
        tourTimersRef.current.push(pinTimer);
      }
    },
    [activeDatasetKey, activeSeries, topClimaxRoundIndex, walkMasksByMap]
  );

  const scheduleTourFrom = useCallback(
    (startBeat: number) => {
      tourTimersRef.current.forEach((id) => window.clearTimeout(id));
      tourTimersRef.current = [];
      if (tourPinRafRef.current !== null) {
        cancelAnimationFrame(tourPinRafRef.current);
        tourPinRafRef.current = null;
      }
      const scheduleGen = ++tourScheduleGenRef.current;
      applyTourBeat(startBeat);

      const timers: number[] = [];
      const beatMs = 4200;
      for (let next = startBeat + 1; next <= 6; next++) {
        const delay = (next - startBeat) * beatMs;
        timers.push(
          window.setTimeout(() => {
            if (!mountedRef.current || tourScheduleGenRef.current !== scheduleGen) return;
            applyTourBeat(next);
          }, delay)
        );
      }
      timers.push(
        window.setTimeout(() => {
          if (!mountedRef.current || tourScheduleGenRef.current !== scheduleGen) return;
          tourPinGenRef.current += 1;
          if (tourPinRafRef.current !== null) {
            cancelAnimationFrame(tourPinRafRef.current);
            tourPinRafRef.current = null;
          }
          setTourWhiteboardShapes(null);
          mapCanvasRef.current?.setWhiteboard(false, undefined, { silent: true });
          setTourStep(null);
          tourTimersRef.current = [];
        }, (7 - startBeat) * beatMs)
      );
      tourTimersRef.current.push(...timers);
    },
    [applyTourBeat]
  );

  const startTour = () => {
    stopTour();
    scheduleTourFrom(1);
  };

  const advanceTourStep = () => {
    if (tourStep === null) return;
    if (tourStep >= 6) {
      stopTour();
    } else {
      scheduleTourFrom(tourStep + 1);
    }
  };

  const loadLocalGridMatch = useCallback(
    async (item: GridCatalogItem) => {
      cancelActiveUpload();
      const gen = ++selectionGenRef.current;
      const controller = new AbortController();
      networkAbortRef.current = controller;
      const key = `${item.seriesId}:${item.gameNumber}`;
      setLoadingMatchKey(key);
      try {
        const res = await fetch(
          `/api/grid/match?seriesId=${encodeURIComponent(item.seriesId)}&gameNumber=${item.gameNumber}`,
          { signal: controller.signal }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const series = (await res.json()) as MatchSeries;
        if (!mountedRef.current || gen !== selectionGenRef.current) return;
        if (series.rounds.length > 0) {
          stopTour();
          resetSeriesScopedState();
          setDatasetUid(`catalog-${item.seriesId}-g${item.gameNumber}`);
          setImportedSeries({ ...series, sourceKind: 'local-catalog' });
          setSelectedRoundIndex(0);
          setCurrentTime(0);
          setIsPlaying(true);
          const has3DAimNow = series.rounds.some((r) => r.abilities.some((ab) => ab.has3DView));
          const hzApprox = series.sampleRateMeasured === false ? '~' : '';
          setImportStatus(
            `GRID #${item.seriesId} · ${series.rounds.length}R · ${hzApprox}${series.sampleRateHz ?? 1}Hz${formatSupplementLabel(series, has3DAimNow, lang, true)}`
          );
          setLibraryOpen(false);
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        if (mountedRef.current && gen === selectionGenRef.current) {
          setImportStatus('Failed to stream local GRID series');
        }
      } finally {
        if (networkAbortRef.current === controller) {
          networkAbortRef.current = null;
        }
        if (mountedRef.current && gen === selectionGenRef.current) {
          setLoadingMatchKey(null);
        }
      }
    },
    [cancelActiveUpload, stopTour, resetSeriesScopedState, lang]
  );

  const loadAggregatedGridMatches = useCallback(
    async (items: GridCatalogItem[], mapId: string) => {
      cancelActiveUpload();
      const gen = ++selectionGenRef.current;
      const controller = new AbortController();
      networkAbortRef.current = controller;
      setLoadingMatchKey(`agg:${mapId}`);
      try {
        const qs = items.map((it) => `${it.seriesId}:${it.gameNumber}`).join(',');
        const res = await fetch(`/api/grid/aggregate?items=${encodeURIComponent(qs)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const series = (await res.json()) as MatchSeries;
        if (!mountedRef.current || gen !== selectionGenRef.current) return;
        if (series.rounds.length > 0) {
          stopTour();
          resetSeriesScopedState();
          setDatasetUid(`agg-${mapId}-${qs}`);
          const acceptedCount = series.seriesId ? series.seriesId.split(',').length : 1;
          const hzApprox = series.sampleRateMeasured === false ? '~' : '';
          const rateLabel =
            series.sampleRateHzMin !== undefined &&
            series.sampleRateHz !== undefined &&
            series.sampleRateHzMin < series.sampleRateHz
              ? `${hzApprox}${series.sampleRateHzMin}–${series.sampleRateHz}Hz`
              : `${hzApprox}${series.sampleRateHz ?? 1}Hz`;
          setImportedSeries({ ...series, sourceKind: 'local-aggregate' });
          setSelectedRoundIndex(0);
          setCurrentTime(0);
          setIsPlaying(true);
          const has3DAimNow = series.rounds.some((r) => r.abilities.some((ab) => ab.has3DView));
          setImportStatus(
            `AGG · ${acceptedCount}M · ${series.rounds.length}R · ${rateLabel}${formatSupplementLabel(series, has3DAimNow, lang, true)}`
          );
          setLibraryOpen(false);
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        if (mountedRef.current && gen === selectionGenRef.current) {
          setImportStatus('Failed to aggregate local GRID series');
        }
      } finally {
        if (networkAbortRef.current === controller) {
          networkAbortRef.current = null;
        }
        if (mountedRef.current && gen === selectionGenRef.current) {
          setLoadingMatchKey(null);
        }
      }
    },
    [cancelActiveUpload, stopTour, resetSeriesScopedState, lang]
  );

  // Auto-discover sibling stl-hackathon-2026-grid-starter catalog ONLY when running on local dev/preview host
  useEffect(() => {
    const enableBridge =
      import.meta.env.VITE_ENABLE_GRID_BRIDGE === 'true' ||
      (typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' ||
          window.location.hostname === '127.0.0.1' ||
          window.location.hostname === '::1' ||
          window.location.hostname === '[::1]'));
    if (!enableBridge) {
      return;
    }
    let cancelled = false;
    const initialGen = selectionGenRef.current;
    fetch('/api/grid/catalog')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: GridCatalogResponse | null) => {
        if (cancelled || !data) return;
        setCatalog(data);
        if (data.available && data.localMatches.length > 0 && selectionGenRef.current === initialGen) {
          // Auto-load flagship real Cloud9 match (Sentinels vs Cloud9 Ascent) unless user already switched
          loadLocalGridMatch(data.localMatches[0]);
        }
      })
      .catch(() => {
        // Static hosting fallback cleanly to built-in + browser .zst upload
      });
    return () => {
      cancelled = true;
    };
  }, [loadLocalGridMatch]);

  const handleMapSwitch = (mapId: 'ascent' | 'haven') => {
    cancelActiveUpload();
    setLoadingMatchKey(null);
    stopTour();
    resetSeriesScopedState();
    setDatasetUid(`demo-${mapId}`);
    setImportedSeries(null);
    setImportStatus(null);
    setSelectedMap(mapId);
    setSelectedRoundIndex(0);
    setCurrentTime(0);
    setIsPlaying(true);
  };

  const handleSelectRound = (idx: number) => {
    setSelectedRoundIndex(idx);
    setCurrentTime(0);
    setHighlightedZone(null);
    setIsPlaying(true);
  };

  const handleSeek = (t: number) => {
    if (!currentRound) return;
    setCurrentTime(Math.max(0, Math.min(currentRound.durationSec, t)));
  };

  const handleJumpToProof = (
    roundNumber: number,
    timeSec: number,
    zone: string,
    ruleId?: string
  ) => {
    const idx = rounds.findIndex((r) => r.roundNumber === roundNumber);
    if (idx >= 0) {
      setSelectedRoundIndex(idx);
    }
    commitViewMode(activeTab, 'ALL');
    setCurrentTime(timeSec);
    setIsPlaying(false);
    setHighlightedZone(zone);
    setActiveRuleId(ruleId ?? null);
  };

  const handlePinSnapshot = (snapshot: PinnedSnapshot) => {
    const tagged = isTourPinRef.current ? { ...snapshot, id: `tour-${snapshot.id}` } : snapshot;
    const sid = activeDatasetKey;
    setSnapshotsBySeries((prev) => ({
      ...prev,
      [sid]: [tagged, ...(prev[sid] ?? [])],
    }));
  };

  const handleRemoveSnapshot = (id: string) => {
    const sid = activeDatasetKey;
    setSnapshotsBySeries((prev) => ({
      ...prev,
      [sid]: (prev[sid] ?? []).filter((s) => s.id !== id),
    }));
  };

  const handleUploadGridFiles = async (
    feedFile: File,
    supplementFile: File | null,
    gameNumber: number
  ) => {
    const MAX_UPLOAD_BYTES = 120 * 1024 * 1024;
    const MAX_NO_WORKER_BYTES = 4 * 1024 * 1024;
    const MAX_NO_WORKER_COMBINED_DECODED = 8 * 1024 * 1024;
    cancelActiveUpload();
    const gen = ++selectionGenRef.current;
    setLoadingMatchKey(null);
    const hasWorker = typeof Worker !== 'undefined';
    const hasZstdMagic = (bytes: Uint8Array) =>
      bytes.length >= 4 &&
      bytes[0] === 0x28 &&
      bytes[1] === 0xb5 &&
      bytes[2] === 0x2f &&
      bytes[3] === 0xfd;

    try {
      const feedMagicBytes = new Uint8Array(await feedFile.slice(0, 4).arrayBuffer());
      if (!mountedRef.current || gen !== selectionGenRef.current) return;
      const supMagicBytes = supplementFile
        ? new Uint8Array(await supplementFile.slice(0, 4).arrayBuffer())
        : null;
      if (!mountedRef.current || gen !== selectionGenRef.current) return;

      const isZst = feedFile.name.toLowerCase().endsWith('.zst') || hasZstdMagic(feedMagicBytes);
      const supIsZst = Boolean(
        supplementFile &&
          (supplementFile.name.toLowerCase().endsWith('.zst') ||
            (supMagicBytes && hasZstdMagic(supMagicBytes)))
      );

      if (!hasWorker && (isZst || supIsZst)) {
        setImportStatus(
          lang === 'zh'
            ? '当前浏览器不支持 Web Worker，无法离线解压 .zst 文件'
            : 'Compressed .zst files require Web Worker support in this browser'
        );
        return;
      }

      const maxPre = hasWorker ? MAX_UPLOAD_BYTES : MAX_NO_WORKER_BYTES;
      if (
        feedFile.size > maxPre ||
        (supplementFile && supplementFile.size > maxPre) ||
        (!hasWorker && feedFile.size + (supplementFile?.size ?? 0) > MAX_NO_WORKER_BYTES)
      ) {
        const mbLimit = Math.round(maxPre / (1024 * 1024));
        setImportStatus(
          lang === 'zh'
            ? `文件超过 ${mbLimit} MB 浏览器解析上限`
            : `File exceeds ${mbLimit} MB browser parser limit`
        );
        return;
      }

      setImportStatus(lang === 'zh' ? '正在解码 GRID 遥测…' : 'Decoding GRID telemetry…');
      const feedBytes = new Uint8Array(await feedFile.arrayBuffer());
      if (!mountedRef.current || gen !== selectionGenRef.current) return;
      const supBytes = supplementFile
        ? new Uint8Array(await supplementFile.arrayBuffer())
        : null;
      if (!mountedRef.current || gen !== selectionGenRef.current) return;

      const walkMasks: Partial<Record<MapId, WalkabilityMask>> = {};
      const activeMask = mapCanvasRef.current?.getWalkMask(selectedMap);
      if (activeMask) walkMasks[selectedMap] = activeMask;

      let loaded: MatchSeries | null = null;
      let parserBranch: 'official' | 'compact' = isZst ? 'official' : 'compact';
      if (hasWorker) {
        const workerOut = await new Promise<{
          series: MatchSeries | null;
          parserBranch?: 'official' | 'compact';
        } | null>((resolve, reject) => {
          let settled = false;
          const worker = new Worker(new URL('./workers/gridParse.worker.ts', import.meta.url), {
            type: 'module',
          });
          uploadWorkerRef.current = worker;

          let deadlineTimer: number | null = window.setTimeout(() => {
            finish(() => reject(new Error('Telemetry worker decode deadline exceeded')));
          }, 45000);

          const finish = (fn: () => void) => {
            if (settled) return;
            settled = true;
            if (deadlineTimer !== null) {
              window.clearTimeout(deadlineTimer);
              deadlineTimer = null;
            }
            if (activeUploadCancelRef.current) activeUploadCancelRef.current = null;
            worker.terminate();
            if (uploadWorkerRef.current === worker) uploadWorkerRef.current = null;
            fn();
          };

          activeUploadCancelRef.current = () => finish(() => resolve(null));

          worker.onmessage = async (ev: MessageEvent<GridWorkerOutMessage>) => {
            if (settled || ev.data.id !== gen) return;
            if (ev.data.type === 'need-mask') {
              const reqMap = ev.data.mapId;
              let mask: WalkabilityMask | null = null;
              let maskTimer: number | null = null;
              try {
                const maskPromise = mapCanvasRef.current?.ensureWalkMask(reqMap) ?? Promise.resolve(null);
                const deadlinePromise = new Promise<WalkabilityMask | null>((res) => {
                  maskTimer = window.setTimeout(() => res(null), 3500);
                });
                mask =
                  (await Promise.race([maskPromise, deadlinePromise])) ??
                  mapCanvasRef.current?.getWalkMask(reqMap) ??
                  null;
              } catch {
                mask = mapCanvasRef.current?.getWalkMask(reqMap) ?? null;
              } finally {
                if (maskTimer !== null) window.clearTimeout(maskTimer);
              }
              if (settled || !mountedRef.current || gen !== selectionGenRef.current) return;
              const reply: GridWorkerInMessage = {
                type: 'mask-reply',
                id: gen,
                mapId: reqMap,
                mask,
              };
              try {
                worker.postMessage(reply);
              } catch (postErr) {
                finish(() =>
                  reject(postErr instanceof Error ? postErr : new Error(String(postErr)))
                );
              }
              return;
            }
            if (ev.data.type === 'error') {
              const errMsg = ev.data.error;
              finish(() => reject(new Error(errMsg)));
              return;
            }
            const resSeries = ev.data.series ?? null;
            const branch = ev.data.parserBranch;
            finish(() => resolve({ series: resSeries, parserBranch: branch }));
          };

          worker.onmessageerror = () => {
            finish(() => reject(new Error('Worker message deserialization failed')));
          };

          worker.onerror = (err) => {
            finish(() => reject(err));
          };

          const startMsg: GridWorkerInMessage = {
            type: 'start',
            id: gen,
            feedBytes,
            supBytes,
            isZst,
            gameNumber,
            walkMasks,
          };
          const transferables: Transferable[] = [feedBytes.buffer];
          if (supBytes) transferables.push(supBytes.buffer);
          try {
            worker.postMessage(startMsg, transferables);
          } catch (postErr) {
            finish(() =>
              reject(postErr instanceof Error ? postErr : new Error(String(postErr)))
            );
          }
        });
        loaded = workerOut?.series ?? null;
        if (loaded) {
          if (!workerOut?.parserBranch) {
            throw new Error('Worker omitted parserBranch metadata');
          }
          parserBranch = workerOut.parserBranch;
        }
      } else {
        if (
          feedBytes.byteLength > MAX_NO_WORKER_BYTES ||
          (supBytes && supBytes.byteLength > MAX_NO_WORKER_BYTES) ||
          feedBytes.byteLength + (supBytes?.byteLength ?? 0) > MAX_NO_WORKER_BYTES
        ) {
          throw new Error('Telemetry exceeds 4 MB non-worker browser fallback limit');
        }
        const sharedBudget = {
          usedBytes: 0,
          maxBytes: MAX_NO_WORKER_COMBINED_DECODED,
          maxLineBytes: DEFAULT_MAX_LINE_BYTES,
        };
        const isOfficial =
          isZst ||
          classifyJsonlFeedBytes(feedBytes, MAX_NO_WORKER_COMBINED_DECODED, sharedBudget) ===
            'official';
        parserBranch = isOfficial ? 'official' : 'compact';
        if (isOfficial) {
          const detectedMap = peekGridMapId(
            feedBytes,
            gameNumber,
            MAX_NO_WORKER_COMBINED_DECODED,
            sharedBudget
          );
          if (detectedMap && !(detectedMap in walkMasks)) {
            const loadedMask = await mapCanvasRef.current?.ensureWalkMask(detectedMap);
            if (!mountedRef.current || gen !== selectionGenRef.current) return;
            if (loadedMask) walkMasks[detectedMap] = loadedMask;
          }
          loaded = parseRealGridSeries(feedBytes, {
            gameNumber,
            supplementInput: supBytes,
            tournament: 'Uploaded Official GRID Series',
            maxDecodedBytes: MAX_NO_WORKER_COMBINED_DECODED,
            sharedBudget,
            getWalkMask: (mId) => walkMasks[mId] ?? mapCanvasRef.current?.getWalkMask(mId) ?? null,
          });
        } else {
          validateDecodedLineBounds(feedBytes, sharedBudget);
          const text = new TextDecoder('utf-8').decode(feedBytes);
          const fallback = parseGridInput(text);
          if (fallback.series.rounds.length > 0) loaded = fallback.series;
        }
      }

      if (!mountedRef.current || gen !== selectionGenRef.current) return;
      if (!loaded || loaded.rounds.length === 0) {
        setImportStatus(lang === 'zh' ? '未解析出有效回合' : 'No valid rounds found in file');
        return;
      }

      stopTour();
      resetSeriesScopedState();
      const loadedSourceKind = parserBranch === 'official' ? 'uploaded-grid' : 'uploaded-compact';
      const has3DAimNow = loaded.rounds.some((r) => r.abilities.some((ab) => ab.has3DView));
      setDatasetUid(`upload-${loaded.id}-${++loadCounterRef.current}`);
      setImportedSeries({ ...loaded, sourceKind: loadedSourceKind });
      setSelectedRoundIndex(0);
      setCurrentTime(0);
      setIsPlaying(true);
      const supBadge = formatSupplementLabel(loaded, has3DAimNow, lang, true);
      setImportStatus(`GRID · ${loaded.map.toUpperCase()} · ${loaded.rounds.length}R${supBadge}`);
      setLibraryOpen(false);
    } catch (err) {
      if (mountedRef.current && gen === selectionGenRef.current) {
        const msg = err instanceof Error && err.message ? err.message : '';
        setImportStatus(
          msg
            ? lang === 'zh'
              ? `文件解码失败: ${msg}`
              : `Failed to decode GRID file: ${msg}`
            : lang === 'zh'
              ? '文件解码失败'
              : 'Failed to decode GRID file'
        );
      }
    }
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void handleUploadGridFiles(file, null, 1);
  };

  const povFrame = useMemo(() => {
    if (!currentRound) return null;
    return derivePovFrameState(
      currentRound,
      currentTime,
      povMode,
      walkMasksByMap[activeSeries.map] ?? null
    );
  }, [currentRound, currentTime, povMode, activeSeries.map, walkMasksByMap]);

  // Immediately clear focus if POV mode hides or loses sight of an enemy spotlighted player
  useEffect(() => {
    if (!focusedPlayerId || povMode === 'ALL' || !povFrame) return;
    if (!povFrame.visiblePlayerIds.has(focusedPlayerId)) {
      setFocusedPlayerId(null);
    }
  }, [focusedPlayerId, povMode, povFrame]);

  const livePlayers = povFrame?.players ?? [];

  const resourceBudget = useMemo(
    () =>
      currentRound
        ? computeDualResourceBudget(
            livePlayers,
            currentRound,
            currentTime,
            povMode,
            povFrame?.observableAbilityIds
          )
        : null,
    [livePlayers, currentRound, currentTime, povMode, povFrame?.observableAbilityIds]
  );

  const c9Players = useMemo(
    () =>
      livePlayers
        .filter((p) => p.team === 'C9')
        .sort((a, b) => Number(b.alive) - Number(a.alive)),
    [livePlayers]
  );

  const oppPlayers = useMemo(
    () =>
      livePlayers
        .filter((p) => p.team === 'OPP')
        .sort((a, b) => Number(b.alive) - Number(a.alive)),
    [livePlayers]
  );

  const eventLog = useMemo<TimelineEventItem[]>(() => {
    if (!currentRound) return [];
    const items: TimelineEventItem[] = [];

    currentRound.abilities.forEach((ab) => {
      const abilityLabel =
        ab.abilityName && ab.abilityName !== 'Unknown' && ab.abilityName !== 'Ability'
          ? ab.abilityName
          : ab.category === 'unknown'
            ? 'UNKNOWN'
            : ab.type.toUpperCase();
      items.push({
        id: ab.id,
        t: ab.t,
        kind: 'ability',
        team: ab.team,
        title: `${ab.playerName} (${ab.agent})`,
        detail: `${abilityLabel} · ${ab.zone}`,
        badge: 'UTIL',
        abilityId: ab.id,
        hideInFog: true,
      });
    });

    currentRound.kills.forEach((k, idx) => {
      items.push({
        id: `kill-${idx}`,
        t: k.t,
        kind: 'kill',
        team: k.killerTeam,
        title: `${k.killer} → ${k.victim}`,
        detail: `${k.weapon}${k.headshot ? ' · HS' : ''}`,
        badge: k.firstBlood ? 'FB' : 'KILL',
      });
    });

    const roundPlayers0 = currentRound.ticks[0]?.players ?? [];
    const teamByName = new Map<string, 'C9' | 'OPP'>();
    for (const rp of roundPlayers0) teamByName.set(rp.name, rp.team);

    currentRound.spikeEvents.forEach((s, idx) => {
      items.push({
        id: `spike-${idx}`,
        t: s.t,
        kind: 'spike',
        team: 'NEUTRAL',
        title: `Spike ${s.type.toUpperCase()} (${s.site})`,
        detail: `by ${s.playerName}`,
        badge: 'SPIKE',
        spikeType: s.type,
        playerName: s.playerName,
        playerTeam: teamByName.get(s.playerName),
      });
    });

    (currentRound.orbCaptures ?? []).forEach((orb, idx) => {
      items.push({
        id: `orb-${idx}`,
        t: orb.t,
        kind: 'orb',
        team: orb.team,
        title: `${orb.playerName} (+1 ULT)`,
        detail: `ULTIMATE ORB · ${orb.zone}`,
        badge: 'ORB',
        orbIdx: idx,
        playerName: orb.playerName,
        playerTeam: orb.team,
      });
    });

    return items.sort((a, b) => a.t - b.t);
  }, [currentRound]);

  const observedEvents = useMemo(() => {
    const out: TimelineEventItem[] = [];
    for (const ev of eventLog) {
      if (povMode === 'ALL') {
        if (ev.t <= currentTime) out.push(ev);
        continue;
      }

      if (ev.kind === 'ability') {
        if (ev.team === povMode) {
          if (ev.t <= currentTime) out.push(ev);
          continue;
        }
        if (!ev.abilityId || !povFrame?.observableAbilityIds.has(ev.abilityId)) continue;
        const obsT = povFrame?.abilityFirstObservedAt.get(ev.abilityId);
        if (obsT === undefined || obsT > currentTime) continue;
        const casterKnown = Boolean(povFrame?.casterObservedAbilityIds.has(ev.abilityId));
        out.push({
          ...ev,
          t: obsT,
          title: casterKnown
            ? ev.title
            : `${ev.team === 'C9' ? activeSeries.c9TeamName : activeSeries.oppTeamName} Utility`,
        });
        continue;
      }

      if (ev.kind === 'orb') {
        if (ev.t > currentTime) continue;
        if (ev.team === povMode) {
          out.push(ev);
          continue;
        }
        if (ev.orbIdx === undefined || !povFrame?.observableOrbIndices.has(ev.orbIdx)) continue;
        const orbCasterKnown = Boolean(povFrame?.casterObservedOrbIndices.has(ev.orbIdx));
        out.push(
          orbCasterKnown
            ? ev
            : {
                ...ev,
                title: `${ev.team === 'C9' ? activeSeries.c9TeamName : activeSeries.oppTeamName} (+1 ULT)`,
              }
        );
        continue;
      }

      if (ev.t > currentTime) continue;
      if (ev.kind === 'spike' && ev.playerName && ev.playerName !== 'Spike' && currentRound) {
        const spikeActorTeam =
          ev.spikeType === 'planted'
            ? currentRound.c9Side === 'ATK'
              ? 'C9'
              : 'OPP'
            : ev.spikeType === 'defused'
              ? currentRound.c9Side === 'DEF'
                ? 'C9'
                : 'OPP'
              : (ev.playerTeam ?? null);
        if (spikeActorTeam && spikeActorTeam !== povMode) {
          const actorObserved =
            ev.spikeType === 'planted'
              ? Boolean(povFrame?.plantedActorObserved)
              : ev.spikeType === 'defused'
                ? Boolean(povFrame?.defusedActorObserved)
                : true;
          if (!actorObserved) {
            out.push({
              ...ev,
              detail: lang === 'zh' ? '迷雾隐身施放者' : 'Unspotted actor',
            });
            continue;
          }
        }
      }
      out.push(ev);
    }
    return out.sort((a, b) => a.t - b.t || a.id.localeCompare(b.id));
  }, [
    eventLog,
    currentTime,
    povMode,
    lang,
    currentRound?.c9Side,
    povFrame?.observableAbilityIds,
    povFrame?.abilityFirstObservedAt,
    povFrame?.casterObservedAbilityIds,
    povFrame?.observableOrbIndices,
    povFrame?.casterObservedOrbIndices,
    povFrame?.plantedActorObserved,
    povFrame?.defusedActorObserved,
    activeSeries.c9TeamName,
    activeSeries.oppTeamName,
  ]);

  const futureEvents = useMemo(
    () => (povMode === 'ALL' ? eventLog.filter((ev) => ev.t > currentTime) : []),
    [eventLog, currentTime, povMode]
  );

  const latestPastEventId = useMemo(
    () => (observedEvents.length > 0 ? observedEvents[observedEvents.length - 1].id : null),
    [observedEvents]
  );

  useEffect(() => {
    const container = eventLogContainerRef.current;
    const item = activeEventRef.current;
    if (activeTab !== 'live' || !container || !item) return;
    const cRect = container.getBoundingClientRect();
    const iRect = item.getBoundingClientRect();
    const itemTop = iRect.top - cRect.top + container.scrollTop;
    const itemBottom = itemTop + iRect.height;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight;
    if (itemTop < viewTop) {
      container.scrollTop = itemTop;
    } else if (itemBottom > viewBottom) {
      container.scrollTop = itemBottom - container.clientHeight;
    }
  }, [latestPastEventId, activeTab]);

  const hasObserved3DAim = useMemo(
    () => activeSeries.rounds.some((r) => r.abilities.some((ab) => ab.has3DView)),
    [activeSeries]
  );

  if (!currentRound) {
    return (
      <div className="app-shell empty-state">
        <p>No telemetry rounds available.</p>
      </div>
    );
  }

  const tabLabels: Record<RightTab, string> = {
    scout: lang === 'zh' ? '侦察' : 'Scout',
    utility: lang === 'zh' ? '道具' : 'Util',
    operator: lang === 'zh' ? '狙击' : 'Op',
    live: lang === 'zh' ? '实时' : 'Live',
    analytics: lang === 'zh' ? '数据' : 'Data',
    brief: lang === 'zh' ? '简报' : 'Brief',
  };

  const renderRosterRow = (p: PlayerSample, teamCss: 'c9' | 'opp') => {
    const isFocused = focusedPlayerId === p.id;
    const vis = povFrame?.povVis.byPlayerId.get(p.id);
    const isOwnOrAll = povMode === 'ALL' || p.team === povMode;
    const isSpotted = vis?.status === 'spotted';
    const isKilled = !p.alive && Boolean(povFrame?.killedVictimNamesByNow.has(p.name));
    const canInspect = isOwnOrAll || Boolean(povFrame?.inspectablePlayerIds.has(p.id));
    const canSelectRow = canInspect || isSpotted;
    const roleGlyph =
      p.role === 'Duelist'
        ? '⚡'
        : p.role === 'Initiator'
          ? '◎'
          : p.role === 'Controller'
            ? '☁'
            : '⛨';
    const roleClass = p.role.toLowerCase();
    const weaponText = isKilled
      ? lang === 'zh'
        ? '已阵亡'
        : 'ELIMINATED'
      : canInspect
        ? p.weapon
        : isSpotted
          ? lang === 'zh'
            ? '侦测定位'
            : 'RECON SPOT'
          : vis?.status === 'lkp'
            ? `LKP ${vis.lkpAgeSec}s`
            : lang === 'zh'
              ? '迷雾未知'
              : 'IN FOG';
    const hpText = isKilled ? 0 : canInspect ? p.hp : '??';

    return (
      <button
        key={p.id}
        type="button"
        disabled={!canSelectRow}
        aria-disabled={!canSelectRow}
        className={`roster-row ${canSelectRow ? 'clickable' : 'fog-hidden'} ${isKilled ? 'dead' : ''} ${isFocused ? 'focused' : ''}`}
        onClick={() => {
          if (canSelectRow) setFocusedPlayerId(isFocused ? null : p.id);
        }}
        title={
          canInspect
            ? `${p.name} · ${p.agent} (${p.role})`
            : isSpotted
              ? `${p.name} · ${p.agent} (${lang === 'zh' ? '侦测定位，武器血量遮蔽' : 'Recon contact · HP/loadout hidden'})`
              : `${p.name} · ${p.agent} (${lang === 'zh' ? '战争迷雾隐藏' : 'Hidden in Fog of War'})`
        }
      >
        <div className={`roster-agent ${teamCss}`}>{p.agent.slice(0, 3).toUpperCase()}</div>
        <div className="roster-info">
          <div className="roster-name">
            <span className={`roster-role-glyph role-${roleClass}`}>{roleGlyph}</span>
            {p.name}
            {canInspect && p.hasSpike && <span className="spike-tag">SPIKE</span>}
          </div>
          <div className="roster-weapon">{weaponText}</div>
        </div>
        <div className="roster-hp mono">{hpText}</div>
      </button>
    );
  };

  const rightTabsOrder: RightTab[] = ['scout', 'utility', 'operator', 'live', 'analytics', 'brief'];
  const hasVerifiedScoreInSeries = activeSeries.rounds.some((r) => r.scoreSource === 'observed');
  const isAggSeries =
    activeSeries.sourceKind === 'local-aggregate' || activeSeries.id.startsWith('agg-');
  const gridCoverageSuffix = activeSeries.isCompleteCoverage
    ? isAggSeries
      ? lang === 'zh'
        ? ' · 完整聚合'
        : ' · FULL AGGREGATE'
      : lang === 'zh'
        ? ' · 完整全场'
        : ' · FULL MATCH'
    : activeSeries.isPartialMatch
      ? hasVerifiedScoreInSeries
        ? lang === 'zh'
          ? ' · 局部 · 比分实证'
          : ' · PARTIAL (BOARD SCORE)'
        : lang === 'zh'
          ? ' · 局部残局'
          : ' · PARTIAL'
      : '';

  return (
    <div className="app-shell">
      {/* Top Broadcast Bar */}
      <header className="top-bar">
        <div className="brand-group">
          <div className="brand-logo">S9</div>
          <div>
            <div className="brand-title-row">
              <span className="brand-name">STRATA9</span>
              <span className="version-pill">v5.0</span>
              {activeSeries.sourceKind === 'uploaded-grid' ? (
                <span
                  className="uploaded-grid-pill"
                  title="Decoded locally from GRID-format telemetry"
                >
                  {lang === 'zh' ? '导入 GRID 格式' : 'UPLOADED GRID-FORMAT'} ·{' '}
                  {activeSeries.sampleRateMeasured === false ? '~' : ''}
                  {currentRound?.sampleRateHz ?? activeSeries.sampleRateHz ?? 1}Hz
                  {gridCoverageSuffix}
                </span>
              ) : activeSeries.sourceKind === 'uploaded-compact' ? (
                <span
                  className="uploaded-grid-pill"
                  title="Decoded locally from compact JSONL telemetry"
                >
                  {lang === 'zh' ? '导入 JSONL' : 'UPLOADED JSONL'}
                </span>
              ) : activeSeries.dataSource === 'grid-real' ? (
                <span className="real-grid-pill">
                  {lang === 'zh' ? '真实 GRID' : 'REAL GRID'} ·{' '}
                  {activeSeries.sampleRateMeasured === false ? '~' : ''}
                  {currentRound?.sampleRateHz ?? activeSeries.sampleRateHz ?? 1}Hz
                  {activeSeries.sampleRateHzMin !== undefined &&
                  activeSeries.sampleRateHz !== undefined &&
                  activeSeries.sampleRateHzMin < activeSeries.sampleRateHz
                    ? ` (POOL ${activeSeries.sampleRateHzMin}–${activeSeries.sampleRateHz}Hz)`
                    : ''}
                  {gridCoverageSuffix}
                </span>
              ) : (
                <span className="demo-preview-pill">
                  {lang === 'zh' ? '静态预览示例' : 'DEMO PREVIEW'} · {activeSeries.sampleRateHz ?? 2}Hz
                </span>
              )}
              <span className="series-sep">·</span>
              <span className="series-title">
                {activeSeries.title}
                {povMode === 'ALL' &&
                activeSeries.finalScoreLabel &&
                (activeTab === 'scout' ||
                  activeTab === 'utility' ||
                  activeTab === 'operator' ||
                  activeTab === 'analytics' ||
                  activeTab === 'brief' ||
                  (selectedRoundIndex === rounds.length - 1 && liveScoreForRound.settled))
                  ? ` (${activeSeries.finalScoreLabel}${activeSeries.isPartialMatch ? ' PARTIAL' : ''})`
                  : ''}
              </span>
            </div>
            <div className="series-meta">
              {activeSeries.tournament}
              {activeSeries.stage ? ` (${activeSeries.stage})` : ''}
              {activeSeries.date ? ` · ${activeSeries.date}` : ''}
              {formatSupplementLabel(activeSeries, hasObserved3DAim, lang, false)}
            </div>
          </div>
        </div>

        <div className="top-controls">
          {importStatus && <span className="import-badge">{importStatus}</span>}

          <button
            type="button"
            className={`tour-btn ${tourStep !== null ? 'active' : ''}`}
            onClick={tourStep !== null ? stopTour : startTour}
          >
            {tourStep !== null
              ? lang === 'zh'
                ? '■ 停止导览'
                : '■ Stop Tour'
              : lang === 'zh'
                ? '▶ 自动导览'
                : '▶ Auto Tour'}
          </button>

          <button
            type="button"
            className={`shortcuts-btn mono ${shortcutsOpen ? 'active' : ''}`}
            onClick={() => setShortcutsOpen((o) => !o)}
            title={lang === 'zh' ? '复盘室快捷键 (?)' : 'Keyboard Shortcuts (?)'}
            aria-label={lang === 'zh' ? '复盘室快捷键' : 'Keyboard Shortcuts'}
          >
            ?
          </button>

          <button
            type="button"
            className="lang-toggle-btn"
            onClick={() => setLang((l) => (l === 'en' ? 'zh' : 'en'))}
            title="Switch EN / 中文"
          >
            <span className={lang === 'en' ? 'lang-active' : ''}>EN</span>
            <span className="lang-sep">/</span>
            <span className={lang === 'zh' ? 'lang-active' : ''}>中文</span>
          </button>

          <div className="map-switcher" role="group" aria-label="Map selector">
            <button
              type="button"
              className={`map-btn ${!importedSeries && selectedMap === 'ascent' ? 'active' : ''}`}
              aria-pressed={!importedSeries && selectedMap === 'ascent'}
              onClick={() => handleMapSwitch('ascent')}
            >
              Ascent
            </button>
            <button
              type="button"
              className={`map-btn ${!importedSeries && selectedMap === 'haven' ? 'active' : ''}`}
              aria-pressed={!importedSeries && selectedMap === 'haven'}
              onClick={() => handleMapSwitch('haven')}
            >
              Haven
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".zst,.jsonl,.json,.txt"
            onChange={handleImportFile}
            style={{ display: 'none' }}
          />
          <button
            type="button"
            className="import-btn library-trigger-btn"
            onClick={() => setLibraryOpen(true)}
          >
            {lang === 'zh'
              ? `真实赛库 / 导入 (${catalog.localMatches.length > 0 ? catalog.localMatches.length : '.zst'})`
              : `Match Library (${catalog.localMatches.length > 0 ? `${catalog.localMatches.length} GRID` : '.zst'})`}
          </button>
        </div>
      </header>

      {/* Main Tactical Workspace */}
      <main className="workspace-grid">
        {/* Left/Center: 2D Canvas + Scrubber */}
        <section className="replay-column">
          <div className="match-banner">
            <div className="team-tag team-c9">
              <span className="team-dot c9" />
              <span className="team-name">{activeSeries.c9TeamName}</span>
              <span className="side-badge">
                {lang === 'zh'
                  ? currentRound.c9Side === 'DEF'
                    ? '防守'
                    : '进攻'
                  : currentRound.c9Side}
              </span>
              {povMode !== 'OPP' ? (
                <span className="eco-badge">
                  {lang === 'zh'
                    ? currentRound.c9Economy === 'pistol'
                      ? '手枪'
                      : currentRound.c9Economy === 'eco'
                        ? '经济'
                        : currentRound.c9Economy === 'force'
                          ? '强起'
                          : '长枪'
                    : currentRound.c9Economy.toUpperCase()}
                </span>
              ) : (
                <span className="eco-badge fog-locked-eco">? BUY</span>
              )}
              {liveMetrics && (
                povMode === 'OPP' && povFrame ? (
                  <span className="live-metric-chip mono">
                    {povFrame.povVis.enemiesSpotted} SPOTTED · {povFrame.povVis.enemiesInFog} FOG
                  </span>
                ) : (
                  <span className="live-metric-chip mono">
                    {liveMetrics.c9Alive}↑ · {liveMetrics.c9Hp}HP · ${(liveMetrics.c9Loadout / 1000).toFixed(1)}k
                  </span>
                )
              )}
            </div>

            <div className="score-center-group">
              <div
                className="score-center mono"
                title={
                  liveScoreForRound.settled
                    ? currentRound.scoreSource === 'observed'
                      ? 'Final round score'
                      : 'Inferred round score (partial scoreboard)'
                    : currentRound.scoreSource === 'observed'
                      ? 'Score at start of round'
                      : 'Score at start of round (inferred)'
                }
              >
                <span className="score-c9">{liveScoreForRound.c9}</span>
                <span className="score-colon">:</span>
                <span className="score-opp">{liveScoreForRound.opp}</span>
              </div>
              {liveMetrics?.spikePlantedSite && liveMetrics.spikeRemainingSec !== null && (
                <span className="spike-countdown-pill mono">
                  ◆ {liveMetrics.spikePlantedSite} {liveMetrics.spikeRemainingSec.toFixed(1)}s
                </span>
              )}
            </div>

            <div className="team-tag team-opp">
              {liveMetrics && (
                povMode === 'C9' && povFrame ? (
                  <span className="live-metric-chip mono">
                    {povFrame.povVis.enemiesSpotted} SPOTTED · {povFrame.povVis.enemiesInFog} FOG
                  </span>
                ) : (
                  <span className="live-metric-chip mono">
                    ${(liveMetrics.oppLoadout / 1000).toFixed(1)}k · {liveMetrics.oppHp}HP · {liveMetrics.oppAlive}↑
                  </span>
                )
              )}
              {povMode !== 'C9' ? (
                <span className="eco-badge">
                  {lang === 'zh'
                    ? currentRound.oppEconomy === 'pistol'
                      ? '手枪'
                      : currentRound.oppEconomy === 'eco'
                        ? '经济'
                        : currentRound.oppEconomy === 'force'
                          ? '强起'
                          : '长枪'
                    : currentRound.oppEconomy.toUpperCase()}
                </span>
              ) : (
                <span className="eco-badge fog-locked-eco">? BUY</span>
              )}
              <span className="side-badge">
                {lang === 'zh'
                  ? currentRound.c9Side === 'DEF'
                    ? '进攻'
                    : '防守'
                  : currentRound.c9Side === 'DEF'
                    ? 'ATK'
                    : 'DEF'}
              </span>
              <span className="team-name">{activeSeries.oppTeamName}</span>
              <span className="team-dot opp" />
            </div>
          </div>

          <TacticalMapCanvas
            ref={mapCanvasRef}
            mapId={activeSeries.map}
            datasetKey={activeDatasetKey}
            round={currentRound}
            currentTime={currentTime}
            lang={lang}
            povMode={povMode}
            onChangePovMode={handleChangePovMode}
            povFrame={povFrame ?? undefined}
            onWalkMaskLoaded={handleWalkMaskLoaded}
            tourWhiteboardShapes={tourWhiteboardShapes}
            heatmaps={scoutingReport.heatmaps}
            utilityOverlay={
              activeTab === 'utility'
                ? {
                    points: utilityIntelReport.points,
                    clusters: utilityIntelReport.clusters,
                    selectedClusterId: selectedUtilClusterId,
                  }
                : null
            }
            operatorOverlay={
              activeTab === 'operator'
                ? {
                    points: operatorProfileReport.points,
                    clusters: operatorProfileReport.clusters,
                    selectedClusterId: selectedOpClusterId,
                  }
                : null
            }
            highlightedZone={highlightedZone}
            focusedPlayerId={focusedPlayerId}
            c9Name={activeSeries.c9TeamName}
            oppName={activeSeries.oppTeamName}
            onSelectFocusPlayer={setFocusedPlayerId}
            onPauseForWhiteboard={() => setIsPlaying(false)}
            onPinSnapshot={handlePinSnapshot}
            onRequestBookmark={handleOpenBookmarkComposer}
            tourStep={tourStep}
            tourCaption={tourStep !== null && TOUR_CAPTIONS[tourStep] ? TOUR_CAPTIONS[tourStep][lang] : undefined}
            onSelectTourStep={scheduleTourFrom}
            onAdvanceTourStep={advanceTourStep}
            onStopTour={stopTour}
          />

          {bookmarkComposerOpen && (
            <div className="bookmark-composer-bar">
              <span className="mono bm-comp-ts">
                R{bookmarkDraft?.roundNumber ?? currentRound.roundNumber} ·{' '}
                {formatClockMs(bookmarkDraft?.timeSec ?? currentTime, 3)}
              </span>
              <div className="bm-tag-group">
                {(Object.keys(BOOKMARK_TAG_META) as CoachBookmarkTag[]).map((tk) => (
                  <button
                    key={tk}
                    type="button"
                    aria-pressed={bookmarkTag === tk}
                    className={`bm-pick-chip ${BOOKMARK_TAG_META[tk].colorClass} ${bookmarkTag === tk ? 'active' : ''}`}
                    onClick={() => setBookmarkTag(tk)}
                  >
                    {lang === 'zh' ? BOOKMARK_TAG_META[tk].zh : BOOKMARK_TAG_META[tk].en}
                  </button>
                ))}
              </div>
              <input
                type="text"
                className="bm-note-input"
                aria-label={lang === 'zh' ? '教练复盘批注' : 'Coach bookmark note'}
                value={bookmarkNote}
                onChange={(e) => setBookmarkNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveBookmark();
                  if (e.key === 'Escape') {
                    setBookmarkDraft(null);
                    setBookmarkComposerOpen(false);
                  }
                }}
                placeholder={
                  lang === 'zh'
                    ? '输入复盘批注（回车保存并附当前画面快照）…'
                    : 'Coach note (Enter to save with frame snapshot)…'
                }
                autoFocus
              />
              <button type="button" className="bm-save-btn" onClick={handleSaveBookmark}>
                {lang === 'zh' ? '保存打点' : 'Save'}
              </button>
              <button
                type="button"
                className="bm-cancel-btn"
                aria-label={lang === 'zh' ? '取消打点' : 'Cancel bookmark'}
                onClick={() => {
                  setBookmarkDraft(null);
                  setBookmarkComposerOpen(false);
                }}
              >
                ✕
              </button>
            </div>
          )}

          <TimelineScrubber
            rounds={rounds}
            selectedRoundIndex={selectedRoundIndex}
            onSelectRound={handleSelectRound}
            currentTime={currentTime}
            onSeek={handleSeek}
            onJumpTurningPoint={handleJumpTurningPoint}
            isPlaying={isPlaying}
            onTogglePlay={handleTogglePlay}
            speed={speed}
            onChangeSpeed={setSpeed}
            winProbCurve={winProbCurve}
            turningPoints={turningPoints}
            c9Name={activeSeries.c9TeamName}
            oppName={activeSeries.oppTeamName}
            matchScopeLabel={povMode === 'ALL' ? matchScopeLabel : undefined}
            topClimaxRoundIndex={topClimaxRoundIndex}
            onJumpTopClimax={handleJumpTopClimax}
            povMode={povMode}
            datasetKey={activeDatasetKey}
            settled={liveScoreForRound.settled}
            observableAbilityIds={povFrame?.observableAbilityIds}
            observableAbilityFirstObs={povFrame?.abilityFirstObservedAt}
            casterObservedAbilityIds={povFrame?.casterObservedAbilityIds}
            observableKillIndices={povFrame?.observableKillIndices}
            lang={lang}
          />
        </section>

        {/* Right Rail: Clean Coach Workbench */}
        <aside className="hud-rail">
          <div
            className="rail-tabs rail-tabs-6"
            role="tablist"
            aria-label={lang === 'zh' ? '教练工作台标签页' : 'Coach workbench tabs'}
          >
            {rightTabsOrder.map((tab, idx) => (
              <button
                key={tab}
                id={`tab-${tab}`}
                type="button"
                role="tab"
                tabIndex={activeTab === tab ? 0 : -1}
                aria-selected={activeTab === tab}
                aria-controls="coach-rail-tabpanel"
                className={`rail-tab-btn ${activeTab === tab ? 'active' : ''}`}
                onClick={() => selectRightTab(tab)}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                  e.preventDefault();
                  const nextIdx =
                    e.key === 'ArrowRight'
                      ? (idx + 1) % rightTabsOrder.length
                      : (idx - 1 + rightTabsOrder.length) % rightTabsOrder.length;
                  selectRightTab(rightTabsOrder[nextIdx]);
                  const nextBtn = e.currentTarget.parentElement?.children[nextIdx] as HTMLElement | undefined;
                  nextBtn?.focus();
                }}
              >
                {tabLabels[tab]}
                {tab === 'brief' && pinnedSnapshots.length + bookmarks.length > 0 && (
                  <span className="tab-count-pill">
                    {pinnedSnapshots.length + bookmarks.length}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div id="coach-rail-tabpanel" role="tabpanel" aria-labelledby={`tab-${activeTab}`} className="rail-tab-panel-host">
          {activeTab === 'scout' && (
            <ScoutingPanel
              rules={scoutingReport.rules}
              lang={lang}
              activeRuleId={activeRuleId}
              onJumpToProof={handleJumpToProof}
            />
          )}

          {activeTab === 'utility' && (
            <UtilityIntelPanel
              report={utilityIntelReport}
              filter={utilityFilter}
              c9Name={activeSeries.c9TeamName}
              oppName={activeSeries.oppTeamName}
              selectedClusterId={selectedUtilClusterId}
              lang={lang}
              onChangeFilter={(next) => {
                setUtilityFilter(next);
                setSelectedUtilClusterId(null);
              }}
              onSelectCluster={(cl) => setSelectedUtilClusterId(cl ? cl.id : null)}
              onJumpToProof={(rn, ts, z) => handleJumpToProof(rn, ts, z)}
            />
          )}

          {activeTab === 'operator' && (
            <OperatorProfilerPanel
              report={operatorProfileReport}
              filter={operatorFilter}
              c9Name={activeSeries.c9TeamName}
              oppName={activeSeries.oppTeamName}
              selectedClusterId={selectedOpClusterId}
              lang={lang}
              onChangeFilter={(next) => {
                setOperatorFilter(next);
                setSelectedOpClusterId(null);
              }}
              onSelectCluster={(cl) => setSelectedOpClusterId(cl ? cl.id : null)}
              onJumpToProof={(rn, ts, z) => handleJumpToProof(rn, ts, z)}
            />
          )}

          {activeTab === 'live' && (
            <div className="live-tab-stack">
              {resourceBudget && (
                <div className="resource-budget-card">
                  <div className="resource-budget-head">
                    <span>
                      {lang === 'zh' ? '双方技能与资源约束' : 'UTILITY & RESOURCE BUDGET'}
                    </span>
                    <span className="mono muted-text">
                      {lang === 'zh' ? '剩余/总计' : 'LEFT / TOTAL'}
                    </span>
                  </div>
                  <div className="resource-row">
                    <span className="res-team c9">{activeSeries.c9TeamName}</span>
                    {povMode === 'OPP' ? (
                      <>
                        <div className="res-bar-track">
                          <div className="res-bar-fill c9" style={{ width: '0%' }} />
                        </div>
                        <span className="res-meta mono">
                          {resourceBudget.c9.utilSpent} used · ? rem ·{' '}
                          {resourceBudget.c9.orbsCaptured === null
                            ? lang === 'zh'
                              ? '? 球'
                              : '? Orb'
                            : `${resourceBudget.c9.orbsCaptured} ${lang === 'zh' ? '球' : 'Orb'}`}
                        </span>
                      </>
                    ) : (
                      <>
                        <div className="res-bar-track">
                          <div
                            className="res-bar-fill c9"
                            style={{
                              width: `${Math.round((resourceBudget.c9.utilRemaining / Math.max(1, resourceBudget.c9.utilTotal)) * 100)}%`,
                            }}
                          />
                        </div>
                        <span className="res-meta mono">
                          {resourceBudget.c9.utilRemaining}/{resourceBudget.c9.utilTotal} ·{' '}
                          {resourceBudget.c9.orbsCaptured === null
                            ? lang === 'zh'
                              ? '? 球'
                              : '? Orb'
                            : `${resourceBudget.c9.orbsCaptured} ${lang === 'zh' ? '球' : 'Orb'}`}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="resource-row">
                    <span className="res-team opp">{activeSeries.oppTeamName}</span>
                    {povMode === 'C9' ? (
                      <>
                        <div className="res-bar-track">
                          <div className="res-bar-fill opp" style={{ width: '0%' }} />
                        </div>
                        <span className="res-meta mono">
                          {resourceBudget.opp.utilSpent} used · ? rem ·{' '}
                          {resourceBudget.opp.orbsCaptured === null
                            ? lang === 'zh'
                              ? '? 球'
                              : '? Orb'
                            : `${resourceBudget.opp.orbsCaptured} ${lang === 'zh' ? '球' : 'Orb'}`}
                        </span>
                      </>
                    ) : (
                      <>
                        <div className="res-bar-track">
                          <div
                            className="res-bar-fill opp"
                            style={{
                              width: `${Math.round((resourceBudget.opp.utilRemaining / Math.max(1, resourceBudget.opp.utilTotal)) * 100)}%`,
                            }}
                          />
                        </div>
                        <span className="res-meta mono">
                          {resourceBudget.opp.utilRemaining}/{resourceBudget.opp.utilTotal} ·{' '}
                          {resourceBudget.opp.orbsCaptured === null
                            ? lang === 'zh'
                              ? '? 球'
                              : '? Orb'
                            : `${resourceBudget.opp.orbsCaptured} ${lang === 'zh' ? '球' : 'Orb'}`}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}

              <div className="hud-card">
                <div className="hud-card-header">
                  <span>
                    {lang === 'zh' ? '实时选手状态（点击聚焦）' : 'LIVE ROSTER · CLICK TO FOCUS'}
                  </span>
                  <span className="mono muted-text">{formatClockMs(currentTime, 1)}</span>
                </div>

                <div className="roster-split">
                  <div className="roster-team">{c9Players.map((p) => renderRosterRow(p, 'c9'))}</div>
                  <div className="roster-divider" />
                  <div className="roster-team">{oppPlayers.map((p) => renderRosterRow(p, 'opp'))}</div>
                </div>
              </div>

              <div className="hud-card event-log-card">
                <div className="hud-card-header">
                  <span>{lang === 'zh' ? '击杀与道具时间轴' : 'KILLFEED & UTILITY LOG'}</span>
                  <span className="muted-text">
                    {lang === 'zh' ? '点击跳转' : 'Click to seek'}
                  </span>
                </div>

                <div ref={eventLogContainerRef} className="event-log-list">
                  {observedEvents.map((ev) => {
                    const isCurrent = ev.id === latestPastEventId;
                    const kindCss = ev.kind === 'orb' ? 'ability' : ev.kind;
                    return (
                      <button
                        key={ev.id}
                        ref={isCurrent ? activeEventRef : undefined}
                        type="button"
                        className={`event-row past ${isCurrent ? 'current-ev' : ''} team-${ev.team.toLowerCase()}`}
                        onClick={() => handleSeek(ev.t)}
                      >
                        <span className="event-time mono">{formatClockMs(ev.t, 1)}</span>
                        <span className={`event-badge kind-${kindCss}`}>{ev.badge}</span>
                        <div className="event-body">
                          <div className="event-title">{ev.title}</div>
                          <div className="event-detail">{ev.detail}</div>
                        </div>
                      </button>
                    );
                  })}

                  {futureEvents.length > 0 && (
                    <details
                      className="upcoming-events-details"
                      open={showUpcomingTimeline}
                      onToggle={(e) => setShowUpcomingTimeline(e.currentTarget.open)}
                    >
                      <summary className="upcoming-events-summary mono">
                        {lang === 'zh'
                          ? `剧透折叠 · 本回合后续 ${futureEvents.length} 个事件`
                          : `Upcoming in round (${futureEvents.length})`}
                      </summary>
                      {futureEvents.map((ev) => {
                        const kindCss = ev.kind === 'orb' ? 'ability' : ev.kind;
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            className={`event-row upcoming team-${ev.team.toLowerCase()}`}
                            onClick={() => handleSeek(ev.t)}
                          >
                            <span className="event-time mono">{formatClockMs(ev.t, 1)}</span>
                            <span className={`event-badge kind-${kindCss}`}>{ev.badge}</span>
                            <div className="event-body">
                              <div className="event-title">{ev.title}</div>
                              <div className="event-detail">{ev.detail}</div>
                            </div>
                          </button>
                        );
                      })}
                    </details>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'analytics' && (
            <AnalyticsPanel
              siteSplits={scoutingReport.siteSplits}
              economySplits={scoutingReport.economySplits}
              utilityHistogram={scoutingReport.utilityHistogram}
              c9Name={activeSeries.c9TeamName}
              oppName={activeSeries.oppTeamName}
              lang={lang}
            />
          )}

          {activeTab === 'brief' && (
            <BriefPanel
              seriesTitle={activeSeries.title}
              mapName={activeSeries.map}
              rules={scoutingReport.rules}
              siteSplits={scoutingReport.siteSplits}
              snapshots={pinnedSnapshots}
              bookmarks={bookmarks}
              onRemoveSnapshot={handleRemoveSnapshot}
              onRemoveBookmark={(id) => {
                const sid = activeDatasetKey;
                setBookmarksBySeries((prev) => ({
                  ...prev,
                  [sid]: (prev[sid] ?? []).filter((b) => b.id !== id),
                }));
              }}
              onJumpToBookmark={handleJumpToBookmark}
              lang={lang}
            />
          )}
          </div>
        </aside>
      </main>

      <MatchLibraryModal
        open={libraryOpen}
        lang={lang}
        catalogAvailable={catalog.available}
        totalCatalogSeries={catalog.totalCatalogSeries}
        localMatches={catalog.localMatches}
        activeMatchId={activeSeries.id}
        loadingMatchKey={loadingMatchKey}
        onClose={() => setLibraryOpen(false)}
        onSelectLocalGridMatch={loadLocalGridMatch}
        onAggregateLocalGridMatches={loadAggregatedGridMatches}
        onSelectBuiltinMap={handleMapSwitch}
        onUploadGridFiles={handleUploadGridFiles}
      />

      <ShortcutsModal
        open={shortcutsOpen}
        lang={lang}
        onClose={() => setShortcutsOpen(false)}
      />
    </div>
  );
}

export default App;
