import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TacticalMapCanvas } from './components/TacticalMapCanvas';
import { TimelineScrubber } from './components/TimelineScrubber';
import { interpolatePlayers, parseGridInput } from './engine/gridParser';
import { BUILTIN_SERIES } from './engine/sampleData';
import type { MapId, MatchSeries } from './types/telemetry';

interface TimelineEventItem {
  id: string;
  t: number;
  kind: 'kill' | 'ability' | 'spike';
  team: 'C9' | 'OPP' | 'NEUTRAL';
  title: string;
  detail: string;
  badge?: string;
}

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

export function App() {
  const [selectedMap, setSelectedMap] = useState<MapId>('ascent');
  const [importedSeries, setImportedSeries] = useState<MatchSeries | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);

  const activeSeries: MatchSeries = importedSeries ?? BUILTIN_SERIES[selectedMap];
  const rounds = activeSeries.rounds;

  const [selectedRoundIndex, setSelectedRoundIndex] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const currentRound = rounds[selectedRoundIndex] ?? rounds[0];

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

  // Spacebar play/pause shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && e.target === document.body) {
        e.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleMapSwitch = (mapId: MapId) => {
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

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const result = parseGridInput(text);
      if (result.series.rounds.length === 0) {
        setImportStatus(`No rounds found (${result.skippedLines} skipped)`);
        return;
      }
      setImportedSeries(result.series);
      setSelectedMap(result.series.map);
      setSelectedRoundIndex(0);
      setCurrentTime(0);
      setIsPlaying(true);
      setImportStatus(
        `Loaded ${result.series.rounds.length}R · ${result.parsedLines} events` +
          (result.skippedLines > 0 ? ` (${result.skippedLines} skipped)` : '')
      );
    } catch {
      setImportStatus('Failed to read file');
    } finally {
      e.target.value = '';
    }
  };

  const livePlayers = useMemo(() => {
    if (!currentRound) return [];
    return interpolatePlayers(currentRound, currentTime);
  }, [currentRound, currentTime]);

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

    return items.sort((a, b) => a.t - b.t);
  }, [currentRound]);

  if (!currentRound) {
    return (
      <div className="app-shell empty-state">
        <p>No telemetry rounds available.</p>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {/* Top Broadcast Bar */}
      <header className="top-bar">
        <div className="brand-group">
          <div className="brand-logo">S9</div>
          <div>
            <div className="brand-title-row">
              <span className="brand-name">STRATA9</span>
              <span className="version-pill">v0.2</span>
              <span className="series-sep">·</span>
              <span className="series-title">{activeSeries.title}</span>
            </div>
            <div className="series-meta">
              {activeSeries.tournament} · {activeSeries.date}
            </div>
          </div>
        </div>

        <div className="top-controls">
          {importStatus && <span className="import-badge">{importStatus}</span>}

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
            accept=".jsonl,.json,.txt"
            onChange={handleImportFile}
            style={{ display: 'none' }}
          />
          <button
            type="button"
            className="import-btn"
            onClick={() => fileInputRef.current?.click()}
          >
            Import GRID JSONL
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
              <span className="side-badge">{currentRound.c9Side}</span>
              <span className="eco-badge">{currentRound.c9Economy.toUpperCase()}</span>
            </div>

            <div className="score-center mono">
              <span className="score-c9">{currentRound.c9ScoreAfter}</span>
              <span className="score-colon">:</span>
              <span className="score-opp">{currentRound.oppScoreAfter}</span>
            </div>

            <div className="team-tag team-opp">
              <span className="eco-badge">{currentRound.oppEconomy.toUpperCase()}</span>
              <span className="side-badge">
                {currentRound.c9Side === 'DEF' ? 'ATK' : 'DEF'}
              </span>
              <span className="team-name">{activeSeries.oppTeamName}</span>
              <span className="team-dot opp" />
            </div>
          </div>

          <TacticalMapCanvas
            mapId={activeSeries.map}
            round={currentRound}
            currentTime={currentTime}
          />

          <TimelineScrubber
            rounds={rounds}
            selectedRoundIndex={selectedRoundIndex}
            onSelectRound={handleSelectRound}
            currentTime={currentTime}
            onSeek={handleSeek}
            isPlaying={isPlaying}
            onTogglePlay={handleTogglePlay}
            speed={speed}
            onChangeSpeed={setSpeed}
          />
        </section>

        {/* Right Rail: Live Roster & Clickable Killfeed / Event Log */}
        <aside className="hud-rail">
          <div className="hud-card">
            <div className="hud-card-header">
              <span>LIVE ROSTER</span>
              <span className="mono muted-text">{formatSec(currentTime)}</span>
            </div>

            <div className="roster-split">
              <div className="roster-team">
                {c9Players.map((p) => (
                  <div key={p.id} className={`roster-row ${p.alive ? '' : 'dead'}`}>
                    <div className="roster-agent c9">{p.agent.slice(0, 3).toUpperCase()}</div>
                    <div className="roster-info">
                      <div className="roster-name">
                        {p.name}
                        {p.hasSpike && <span className="spike-tag">SPIKE</span>}
                      </div>
                      <div className="roster-weapon">{p.alive ? p.weapon : 'ELIMINATED'}</div>
                    </div>
                    <div className="roster-hp mono">{p.alive ? p.hp : 0}</div>
                  </div>
                ))}
              </div>

              <div className="roster-divider" />

              <div className="roster-team">
                {oppPlayers.map((p) => (
                  <div key={p.id} className={`roster-row ${p.alive ? '' : 'dead'}`}>
                    <div className="roster-agent opp">{p.agent.slice(0, 3).toUpperCase()}</div>
                    <div className="roster-info">
                      <div className="roster-name">
                        {p.name}
                        {p.hasSpike && <span className="spike-tag">SPIKE</span>}
                      </div>
                      <div className="roster-weapon">{p.alive ? p.weapon : 'ELIMINATED'}</div>
                    </div>
                    <div className="roster-hp mono">{p.alive ? p.hp : 0}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="hud-card event-log-card">
            <div className="hud-card-header">
              <span>KILLFEED &amp; UTILITY LOG</span>
              <span className="muted-text">Click to seek</span>
            </div>

            <div className="event-log-list">
              {eventLog.map((ev) => {
                const isPast = ev.t <= currentTime;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    className={`event-row ${isPast ? 'past' : 'upcoming'} team-${ev.team.toLowerCase()}`}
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
        </aside>
      </main>
    </div>
  );
}

export default App;
