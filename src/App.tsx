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
import { computeDualResourceBudget } from './engine/fogAndResources';
import { interpolatePlayers, parseGridInput } from './engine/gridParser';
import { analyzeOperatorProfile, type OperatorFilter } from './engine/operatorProfiler';
import { parseRealGridSeries } from './engine/realGridParser';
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
  MatchSeries,
} from './types/telemetry';

type RightTab = 'scout' | 'utility' | 'operator' | 'live' | 'analytics' | 'brief';
type Lang = 'en' | 'zh';

interface TimelineEventItem {
  id: string;
  t: number;
  kind: 'kill' | 'ability' | 'spike';
  team: 'C9' | 'OPP' | 'NEUTRAL';
  title: string;
  detail: string;
  badge?: string;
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

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

export function App() {
  const [lang, setLang] = useState<Lang>('en');
  const [selectedMap, setSelectedMap] = useState<'ascent' | 'haven'>('ascent');
  const [importedSeries, setImportedSeries] = useState<MatchSeries | null>(null);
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
  const pinnedSnapshots = snapshotsBySeries[activeSeries.id] ?? [];
  const bookmarks = bookmarksBySeries[activeSeries.id] ?? [];
  const [bookmarkComposerOpen, setBookmarkComposerOpen] = useState(false);
  const [bookmarkTag, setBookmarkTag] = useState<CoachBookmarkTag>('over-rotation');
  const [bookmarkNote, setBookmarkNote] = useState('');
  const isTourPinRef = useRef(false);
  const [tourStep, setTourStep] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeEventRef = useRef<HTMLButtonElement | null>(null);
  const mapCanvasRef = useRef<TacticalMapCanvasHandle | null>(null);
  const tourTimersRef = useRef<number[]>([]);

  const currentRound = rounds[selectedRoundIndex] ?? rounds[0];

  // Reset player spotlight whenever active match changes
  useEffect(() => {
    setFocusedPlayerId(null);
  }, [activeSeries.id]);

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
    if (activeSeries.title.includes('Matches') || activeSeries.id.startsWith('agg-')) {
      return lang === 'zh' ? `跨场聚合 · ${n} 回合` : `MULTI-MATCH · ${n}R`;
    }
    if (activeSeries.dataSource === 'grid-real') {
      return lang === 'zh' ? `完整全场 · ${n} 回合` : `FULL MATCH · ${n}R`;
    }
    return lang === 'zh' ? `精选预览 · ${n} 回合` : `PREVIEW · ${n}R`;
  }, [rounds.length, activeSeries.title, activeSeries.id, activeSeries.dataSource, lang]);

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

  const handleOpenBookmarkComposer = useCallback(() => {
    setIsPlaying(false);
    setBookmarkComposerOpen(true);
  }, []);

  const handleSaveBookmark = () => {
    if (!currentRound) return;
    const snapUrl = mapCanvasRef.current?.captureSnapshotDataUrl() ?? undefined;
    const nextBm: CoachBookmark = {
      id: `bm-${Date.now()}`,
      roundNumber: currentRound.roundNumber,
      timeSec: +currentTime.toFixed(1),
      tag: bookmarkTag,
      note: bookmarkNote.trim(),
      scoreLabel: `${activeSeries.c9TeamName} ${currentRound.c9ScoreAfter}:${currentRound.oppScoreAfter} ${activeSeries.oppTeamName}`,
      wpPct: liveMetrics?.c9WpPct ?? 50,
      snapshotDataUrl: snapUrl,
    };
    const sid = activeSeries.id;
    setBookmarksBySeries((prev) => ({
      ...prev,
      [sid]: [nextBm, ...(prev[sid] ?? [])],
    }));
    setBookmarkNote('');
    setBookmarkComposerOpen(false);
    setActiveTab('brief');
  };

  const handleJumpToBookmark = (bm: CoachBookmark) => {
    const idx = rounds.findIndex((r) => r.roundNumber === bm.roundNumber);
    if (idx >= 0) setSelectedRoundIndex(idx);
    setCurrentTime(bm.timeSec);
    setIsPlaying(false);
  };

  // Full film-room keyboard shortcuts (Space, ←/→, Shift+←/→, [/], B, F, G, T, R, W, ?, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (libraryOpen) {
          setLibraryOpen(false);
          return;
        }
        if (bookmarkComposerOpen) {
          setBookmarkComposerOpen(false);
          return;
        }
      }

      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');
      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const delta = e.shiftKey ? 5 : 1;
        setCurrentTime((t) => Math.max(0, +(t - delta).toFixed(1)));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const delta = e.shiftKey ? 5 : 1;
        const maxT = currentRound?.durationSec ?? 100;
        setCurrentTime((t) => Math.min(maxT, +(t + delta).toFixed(1)));
      } else if (e.key === '[') {
        e.preventDefault();
        setSelectedRoundIndex((i) => Math.max(0, i - 1));
        setCurrentTime(0);
      } else if (e.key === ']') {
        e.preventDefault();
        setSelectedRoundIndex((i) => Math.min(rounds.length - 1, i + 1));
        setCurrentTime(0);
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        handleOpenBookmarkComposer();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        mapCanvasRef.current?.cyclePovMode();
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
  }, [
    handleOpenBookmarkComposer,
    currentRound?.durationSec,
    rounds.length,
    shortcutsOpen,
    libraryOpen,
    bookmarkComposerOpen,
  ]);

  const stopTour = () => {
    tourTimersRef.current.forEach((id) => window.clearTimeout(id));
    tourTimersRef.current = [];
    setTourStep(null);
  };

  useEffect(() => {
    return () => {
      tourTimersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const applyTourBeat = useCallback(
    (step: number) => {
      const series = activeSeries;
      const dramaIdx =
        topClimaxRoundIndex !== null
          ? topClimaxRoundIndex
          : Math.min(series.rounds.length - 1, Math.max(0, Math.min(2, series.rounds.length - 1)));
      const dramaRound = series.rounds[dramaIdx] ?? series.rounds[0];
      const fbKill = dramaRound?.kills.find((k) => k.firstBlood) ?? dramaRound?.kills[0];
      const fbStartT = fbKill ? Math.max(0, +(fbKill.t - 1.3).toFixed(1)) : 8;
      const peakT = fbKill ? Math.min(dramaRound.durationSec - 2, +(fbKill.t + 0.4).toFixed(1)) : 16;

      // Pick the Operator holder or first Duelist for Beat 2 Spotlight
      const samplePlayers = dramaRound ? interpolatePlayers(dramaRound, peakT) : [];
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
      if (step === 1) {
        setSelectedRoundIndex(dramaIdx);
        setCurrentTime(fbStartT);
        setSpeed(1);
        setIsPlaying(true);
        setHighlightedZone(null);
        setActiveRuleId(null);
        setFocusedPlayerId(null);
        const sid = series.id;
        setSnapshotsBySeries((prev) => ({
          ...prev,
          [sid]: (prev[sid] ?? []).filter((s) => !s.id.startsWith('tour-')),
        }));
        setActiveTab('live');
        mapCanvasRef.current?.setPovMode('ALL');
        mapCanvasRef.current?.setOverlays({ territory: false, tactics: false });
        mapCanvasRef.current?.setHeatmaps({ duels: false, default: false, utility: false });
        mapCanvasRef.current?.setWhiteboard(false, []);
      } else if (step === 2) {
        setCurrentTime(peakT);
        setIsPlaying(false);
        setFocusedPlayerId(spotlightTarget ? spotlightTarget.id : null);
        setActiveTab('live');
        mapCanvasRef.current?.setPovMode('ALL');
        mapCanvasRef.current?.setOverlays({ territory: false, tactics: false });
      } else if (step === 3) {
        setFocusedPlayerId(null);
        setIsPlaying(false);
        mapCanvasRef.current?.setOverlays({ territory: true, tactics: true });
        mapCanvasRef.current?.setPovMode('OPP');
        setActiveTab('live');
      } else if (step === 4) {
        setFocusedPlayerId(null);
        mapCanvasRef.current?.setPovMode('ALL');
        mapCanvasRef.current?.setOverlays({ territory: false, tactics: false });
        setUtilityFilter((prev) => ({ ...prev, side: 'ALL', category: 'placeable', timeWindow: 'all' }));
        setActiveTab('utility');
      } else if (step === 5) {
        setOperatorFilter((prev) => ({ ...prev, side: 'ALL', weapon: 'all', timeWindow: 'all' }));
        setActiveTab('operator');
      } else if (step === 6) {
        setActiveTab('brief');
        mapCanvasRef.current?.setWhiteboard(true, demoShapes);
        window.setTimeout(() => {
          isTourPinRef.current = true;
          mapCanvasRef.current?.pinSnapshot();
          isTourPinRef.current = false;
        }, 320);
      }
    },
    [activeSeries, topClimaxRoundIndex]
  );

  const scheduleTourFrom = useCallback(
    (startBeat: number) => {
      tourTimersRef.current.forEach((id) => window.clearTimeout(id));
      tourTimersRef.current = [];
      applyTourBeat(startBeat);

      const timers: number[] = [];
      const beatMs = 4200;
      for (let next = startBeat + 1; next <= 6; next++) {
        const delay = (next - startBeat) * beatMs;
        timers.push(window.setTimeout(() => applyTourBeat(next), delay));
      }
      timers.push(
        window.setTimeout(() => {
          mapCanvasRef.current?.setWhiteboard(false, []);
          setTourStep(null);
          tourTimersRef.current = [];
        }, (7 - startBeat) * beatMs)
      );
      tourTimersRef.current = timers;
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
      mapCanvasRef.current?.setWhiteboard(false, []);
      stopTour();
    } else {
      scheduleTourFrom(tourStep + 1);
    }
  };

  const loadLocalGridMatch = useCallback(async (item: GridCatalogItem) => {
    const key = `${item.seriesId}:${item.gameNumber}`;
    setLoadingMatchKey(key);
    try {
      const res = await fetch(
        `/api/grid/match?seriesId=${encodeURIComponent(item.seriesId)}&gameNumber=${item.gameNumber}`
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const series = (await res.json()) as MatchSeries;
      if (series.rounds.length > 0) {
        setImportedSeries(series);
        setSelectedRoundIndex(0);
        setCurrentTime(0);
        setHighlightedZone(null);
        setActiveRuleId(null);
        setIsPlaying(true);
        setImportStatus(
          `GRID #${item.seriesId} · ${series.rounds.length}R · ${series.sampleRateHz ?? 1}Hz`
        );
        setLibraryOpen(false);
      }
    } catch {
      setImportStatus('Failed to stream local GRID series');
    } finally {
      setLoadingMatchKey(null);
    }
  }, []);

  const loadAggregatedGridMatches = useCallback(
    async (items: GridCatalogItem[], mapId: string) => {
      setLoadingMatchKey(`agg:${mapId}`);
      try {
        const qs = items.map((it) => `${it.seriesId}:${it.gameNumber}`).join(',');
        const res = await fetch(`/api/grid/aggregate?items=${encodeURIComponent(qs)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const series = (await res.json()) as MatchSeries;
        if (series.rounds.length > 0) {
          setImportedSeries(series);
          setSelectedRoundIndex(0);
          setCurrentTime(0);
          setHighlightedZone(null);
          setActiveRuleId(null);
          setIsPlaying(true);
          setImportStatus(
            `AGG · ${items.length}M · ${series.rounds.length}R · ${series.sampleRateHz ?? 1}Hz`
          );
          setLibraryOpen(false);
        }
      } catch {
        setImportStatus('Failed to aggregate local GRID series');
      } finally {
        setLoadingMatchKey(null);
      }
    },
    []
  );

  // Auto-discover sibling stl-hackathon-2026-grid-starter catalog when running locally
  useEffect(() => {
    let cancelled = false;
    fetch('/api/grid/catalog')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: GridCatalogResponse | null) => {
        if (cancelled || !data) return;
        setCatalog(data);
        if (data.available && data.localMatches.length > 0) {
          // Auto-load flagship real Cloud9 match (Sentinels vs Cloud9 Ascent)
          loadLocalGridMatch(data.localMatches[0]);
        }
      })
      .catch(() => {
        // Static hosting (GitHub Pages): fallback cleanly to built-in + browser .zst upload
      });
    return () => {
      cancelled = true;
    };
  }, [loadLocalGridMatch]);

  const handleMapSwitch = (mapId: 'ascent' | 'haven') => {
    stopTour();
    setImportedSeries(null);
    setImportStatus(null);
    setSelectedMap(mapId);
    setSelectedRoundIndex(0);
    setCurrentTime(0);
    setHighlightedZone(null);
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

  const handleTogglePlay = () => {
    if (!currentRound) return;
    if (!isPlaying && currentTime >= currentRound.durationSec - 0.05) {
      setCurrentTime(0);
    }
    setIsPlaying((p) => !p);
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
    setCurrentTime(timeSec);
    setIsPlaying(false);
    setHighlightedZone(zone);
    setActiveRuleId(ruleId ?? null);
  };

  const handlePinSnapshot = (snapshot: PinnedSnapshot) => {
    const tagged = isTourPinRef.current ? { ...snapshot, id: `tour-${snapshot.id}` } : snapshot;
    const sid = activeSeries.id;
    setSnapshotsBySeries((prev) => ({
      ...prev,
      [sid]: [tagged, ...(prev[sid] ?? [])],
    }));
  };

  const handleRemoveSnapshot = (id: string) => {
    const sid = activeSeries.id;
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
    try {
      setImportStatus(lang === 'zh' ? '正在解码 GRID 遥测…' : 'Decoding GRID telemetry…');
      const feedBytes = new Uint8Array(await feedFile.arrayBuffer());
      const supBytes = supplementFile
        ? new Uint8Array(await supplementFile.arrayBuffer())
        : null;

      let loaded: MatchSeries | null = null;
      const isZst = feedFile.name.toLowerCase().endsWith('.zst');
      if (isZst) {
        loaded = parseRealGridSeries(feedBytes, {
          gameNumber,
          supplementInput: supBytes,
          tournament: 'Uploaded Official GRID Series',
        });
      } else {
        const text = new TextDecoder('utf-8').decode(feedBytes);
        // Detect official GRID envelope JSONL vs compact Strata9 JSONL
        if (text.includes('"seriesState"') || text.includes('"events"')) {
          loaded = parseRealGridSeries(text, {
            gameNumber,
            supplementInput: supBytes,
            tournament: 'Uploaded Official GRID Series',
          });
        } else {
          const fallback = parseGridInput(text);
          if (fallback.series.rounds.length > 0) loaded = fallback.series;
        }
      }

      if (!loaded || loaded.rounds.length === 0) {
        setImportStatus(lang === 'zh' ? '未解析出有效回合' : 'No valid rounds found in file');
        return;
      }

      setImportedSeries(loaded);
      setSelectedRoundIndex(0);
      setCurrentTime(0);
      setHighlightedZone(null);
      setActiveRuleId(null);
      setIsPlaying(true);
      setImportStatus(
        `GRID · ${loaded.map.toUpperCase()} · ${loaded.rounds.length}R${loaded.hasAbilitySupplement ? ' · +3D SUP' : ''}`
      );
      setLibraryOpen(false);
    } catch {
      setImportStatus(lang === 'zh' ? '文件解码失败' : 'Failed to decode GRID file');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await handleUploadGridFiles(file, null, 1);
    e.target.value = '';
  };

  const livePlayers = useMemo(() => {
    if (!currentRound) return [];
    return interpolatePlayers(currentRound, currentTime);
  }, [currentRound, currentTime]);

  const resourceBudget = useMemo(
    () =>
      currentRound
        ? computeDualResourceBudget(livePlayers, currentRound, currentTime)
        : null,
    [livePlayers, currentRound, currentTime]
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
      items.push({
        id: ab.id,
        t: ab.t,
        kind: 'ability',
        team: ab.team,
        title: `${ab.playerName} (${ab.agent})`,
        detail: `${ab.type.toUpperCase()} · ${ab.zone}`,
        badge: 'UTIL',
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

    currentRound.spikeEvents.forEach((s, idx) => {
      items.push({
        id: `spike-${idx}`,
        t: s.t,
        kind: 'spike',
        team: 'NEUTRAL',
        title: `Spike ${s.type.toUpperCase()} (${s.site})`,
        detail: `by ${s.playerName}`,
        badge: 'SPIKE',
      });
    });

    (currentRound.orbCaptures ?? []).forEach((orb, idx) => {
      items.push({
        id: `orb-${idx}`,
        t: orb.t,
        kind: 'ability',
        team: orb.team,
        title: `${orb.playerName} (+1 ULT)`,
        detail: `ULTIMATE ORB · ${orb.zone}`,
        badge: 'ORB',
      });
    });

    return items.sort((a, b) => a.t - b.t);
  }, [currentRound]);

  const latestPastEventId = useMemo(() => {
    let lastId: string | null = null;
    for (const ev of eventLog) {
      if (ev.t <= currentTime) lastId = ev.id;
    }
    return lastId;
  }, [eventLog, currentTime]);

  useEffect(() => {
    if (activeTab === 'live' && activeEventRef.current) {
      activeEventRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [latestPastEventId, activeTab]);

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

  return (
    <div className="app-shell">
      {/* Top Broadcast Bar */}
      <header className="top-bar">
        <div className="brand-group">
          <div className="brand-logo">S9</div>
          <div>
            <div className="brand-title-row">
              <span className="brand-name">STRATA9</span>
              <span className="version-pill">v4.0</span>
              {activeSeries.dataSource === 'grid-real' && (
                <span className="real-grid-pill">
                  {lang === 'zh' ? '真实 GRID' : 'REAL GRID'} · {activeSeries.sampleRateHz ?? 1}Hz
                </span>
              )}
              <span className="series-sep">·</span>
              <span className="series-title">{activeSeries.title}</span>
            </div>
            <div className="series-meta">
              {activeSeries.tournament}
              {activeSeries.stage ? ` (${activeSeries.stage})` : ''} · {activeSeries.date}
              {activeSeries.hasAbilitySupplement
                ? lang === 'zh'
                  ? ' · 3D 技能补全'
                  : ' · 3D Ability Supplement'
                : ''}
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

          <div className="map-switcher" role="tablist" aria-label="Map selector">
            <button
              type="button"
              className={`map-btn ${!importedSeries && selectedMap === 'ascent' ? 'active' : ''}`}
              onClick={() => handleMapSwitch('ascent')}
            >
              Ascent
            </button>
            <button
              type="button"
              className={`map-btn ${!importedSeries && selectedMap === 'haven' ? 'active' : ''}`}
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
              {liveMetrics && (
                <span className="live-metric-chip mono">
                  {liveMetrics.c9Alive}↑ · {liveMetrics.c9Hp}HP · ${(liveMetrics.c9Loadout / 1000).toFixed(1)}k
                </span>
              )}
            </div>

            <div className="score-center-group">
              <div className="score-center mono">
                <span className="score-c9">{currentRound.c9ScoreAfter}</span>
                <span className="score-colon">:</span>
                <span className="score-opp">{currentRound.oppScoreAfter}</span>
              </div>
              {liveMetrics?.spikePlantedSite && liveMetrics.spikeRemainingSec !== null && (
                <span className="spike-countdown-pill mono">
                  ◆ {liveMetrics.spikePlantedSite} {liveMetrics.spikeRemainingSec.toFixed(1)}s
                </span>
              )}
            </div>

            <div className="team-tag team-opp">
              {liveMetrics && (
                <span className="live-metric-chip mono">
                  ${(liveMetrics.oppLoadout / 1000).toFixed(1)}k · {liveMetrics.oppHp}HP · {liveMetrics.oppAlive}↑
                </span>
              )}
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
            round={currentRound}
            currentTime={currentTime}
            lang={lang}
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
          />

          {bookmarkComposerOpen && (
            <div className="bookmark-composer-bar">
              <span className="mono bm-comp-ts">
                R{currentRound.roundNumber} · {formatSec(currentTime)}
              </span>
              <div className="bm-tag-group">
                {(Object.keys(BOOKMARK_TAG_META) as CoachBookmarkTag[]).map((tk) => (
                  <button
                    key={tk}
                    type="button"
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
                value={bookmarkNote}
                onChange={(e) => setBookmarkNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveBookmark();
                  if (e.key === 'Escape') setBookmarkComposerOpen(false);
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
                onClick={() => setBookmarkComposerOpen(false)}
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
            matchScopeLabel={matchScopeLabel}
            topClimaxRoundIndex={topClimaxRoundIndex}
            onJumpTopClimax={handleJumpTopClimax}
            lang={lang}
          />
        </section>

        {/* Right Rail: Clean 4-Tab Coach Workbench */}
        <aside className="hud-rail">
          <div className="rail-tabs rail-tabs-6" role="tablist">
            {(['scout', 'utility', 'operator', 'live', 'analytics', 'brief'] as RightTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={activeTab === tab}
                className={`rail-tab-btn ${activeTab === tab ? 'active' : ''}`}
                onClick={() => setActiveTab(tab)}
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
                      {resourceBudget.c9.orbsCaptured} {lang === 'zh' ? '球' : 'Orb'}
                    </span>
                  </div>
                  <div className="resource-row">
                    <span className="res-team opp">{activeSeries.oppTeamName}</span>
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
                      {resourceBudget.opp.orbsCaptured} {lang === 'zh' ? '球' : 'Orb'}
                    </span>
                  </div>
                </div>
              )}

              <div className="hud-card">
                <div className="hud-card-header">
                  <span>
                    {lang === 'zh' ? '实时选手状态（点击聚焦）' : 'LIVE ROSTER · CLICK TO FOCUS'}
                  </span>
                  <span className="mono muted-text">{formatSec(currentTime)}</span>
                </div>

                <div className="roster-split">
                  <div className="roster-team">
                    {c9Players.map((p) => {
                      const isFocused = focusedPlayerId === p.id;
                      const roleGlyph =
                        p.role === 'Duelist'
                          ? '⚡'
                          : p.role === 'Initiator'
                            ? '◎'
                            : p.role === 'Controller'
                              ? '☁'
                              : '⛨';
                      const roleClass = p.role.toLowerCase();
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className={`roster-row clickable ${p.alive ? '' : 'dead'} ${isFocused ? 'focused' : ''}`}
                          onClick={() => setFocusedPlayerId(isFocused ? null : p.id)}
                          title={`${p.name} · ${p.agent} (${p.role})`}
                        >
                          <div className="roster-agent c9">{p.agent.slice(0, 3).toUpperCase()}</div>
                          <div className="roster-info">
                            <div className="roster-name">
                              <span className={`roster-role-glyph role-${roleClass}`}>
                                {roleGlyph}
                              </span>
                              {p.name}
                              {p.hasSpike && <span className="spike-tag">SPIKE</span>}
                            </div>
                            <div className="roster-weapon">
                              {p.alive ? p.weapon : lang === 'zh' ? '已阵亡' : 'ELIMINATED'}
                            </div>
                          </div>
                          <div className="roster-hp mono">{p.alive ? p.hp : 0}</div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="roster-divider" />

                  <div className="roster-team">
                    {oppPlayers.map((p) => {
                      const isFocused = focusedPlayerId === p.id;
                      const roleGlyph =
                        p.role === 'Duelist'
                          ? '⚡'
                          : p.role === 'Initiator'
                            ? '◎'
                            : p.role === 'Controller'
                              ? '☁'
                              : '⛨';
                      const roleClass = p.role.toLowerCase();
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className={`roster-row clickable ${p.alive ? '' : 'dead'} ${isFocused ? 'focused' : ''}`}
                          onClick={() => setFocusedPlayerId(isFocused ? null : p.id)}
                          title={`${p.name} · ${p.agent} (${p.role})`}
                        >
                          <div className="roster-agent opp">{p.agent.slice(0, 3).toUpperCase()}</div>
                          <div className="roster-info">
                            <div className="roster-name">
                              <span className={`roster-role-glyph role-${roleClass}`}>
                                {roleGlyph}
                              </span>
                              {p.name}
                              {p.hasSpike && <span className="spike-tag">SPIKE</span>}
                            </div>
                            <div className="roster-weapon">
                              {p.alive ? p.weapon : lang === 'zh' ? '已阵亡' : 'ELIMINATED'}
                            </div>
                          </div>
                          <div className="roster-hp mono">{p.alive ? p.hp : 0}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="hud-card event-log-card">
                <div className="hud-card-header">
                  <span>{lang === 'zh' ? '击杀与道具时间轴' : 'KILLFEED & UTILITY LOG'}</span>
                  <span className="muted-text">
                    {lang === 'zh' ? '点击跳转' : 'Click to seek'}
                  </span>
                </div>

                <div className="event-log-list">
                  {eventLog.map((ev) => {
                    const isPast = ev.t <= currentTime;
                    const isCurrent = ev.id === latestPastEventId;
                    return (
                      <button
                        key={ev.id}
                        ref={isCurrent ? activeEventRef : undefined}
                        type="button"
                        className={`event-row ${isPast ? 'past' : 'upcoming'} ${isCurrent ? 'current-ev' : ''} team-${ev.team.toLowerCase()}`}
                        onClick={() => handleSeek(ev.t)}
                      >
                        <span className="event-time mono">{formatSec(ev.t)}</span>
                        <span className={`event-badge kind-${ev.kind}`}>{ev.badge}</span>
                        <div className="event-body">
                          <div className="event-title">{ev.title}</div>
                          <div className="event-detail">{ev.detail}</div>
                        </div>
                      </button>
                    );
                  })}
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
                const sid = activeSeries.id;
                setBookmarksBySeries((prev) => ({
                  ...prev,
                  [sid]: (prev[sid] ?? []).filter((b) => b.id !== id),
                }));
              }}
              onJumpToBookmark={handleJumpToBookmark}
              lang={lang}
            />
          )}
        </aside>
      </main>

      {tourStep !== null && TOUR_CAPTIONS[tourStep] && (
        <div className="tour-narrator-pill" role="status" aria-live="polite">
          <div className="tour-micro-dots" role="tablist" aria-label="Tour progress">
            {[1, 2, 3, 4, 5, 6].map((step) => (
              <button
                key={step}
                type="button"
                className={`tour-dot-pill ${
                  step === tourStep ? 'active' : step < tourStep ? 'done' : 'upcoming'
                }`}
                onClick={() => scheduleTourFrom(step)}
                title={TOUR_CAPTIONS[step][lang]}
                aria-label={`Step ${step}`}
              />
            ))}
          </div>
          <span className="tour-narrator-text">{TOUR_CAPTIONS[tourStep][lang]}</span>
          <button
            type="button"
            className="tour-step-btn"
            onClick={advanceTourStep}
            title={lang === 'zh' ? '下一步演示' : 'Next Tour Beat'}
          >
            {tourStep < 6
              ? lang === 'zh'
                ? '下一步 ⏭'
                : 'Next ⏭'
              : lang === 'zh'
                ? '完成 ✓'
                : 'Finish ✓'}
          </button>
          <button
            type="button"
            className="tour-close-x"
            onClick={stopTour}
            aria-label={lang === 'zh' ? '退出导览' : 'Exit Tour'}
          >
            ✕
          </button>
        </div>
      )}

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
