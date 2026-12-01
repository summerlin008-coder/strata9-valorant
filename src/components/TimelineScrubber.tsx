import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  classifyRoundTags,
  countRoundFilters,
  matchesRoundFilter,
  type RoundFilterKind,
} from '../engine/roundFilter';
import {
  sampleWinProbAt,
  type TurningPoint,
  type WinProbPoint,
} from '../engine/turningPoints';
import type { RoundData } from '../types/telemetry';
import { RadialRing } from './RadialRing';

interface TimelineScrubberProps {
  rounds: RoundData[];
  selectedRoundIndex: number;
  onSelectRound: (index: number) => void;
  currentTime: number;
  onSeek: (timeSec: number) => void;
  onJumpTurningPoint?: (tp: TurningPoint) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  speed: number;
  onChangeSpeed: (speed: number) => void;
  winProbCurve?: WinProbPoint[];
  turningPoints?: TurningPoint[];
  c9Name?: string;
  oppName?: string;
  matchScopeLabel?: string;
  topClimaxRoundIndex?: number | null;
  onJumpTopClimax?: () => void;
  lang?: 'en' | 'zh';
}

function formatClock(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toFixed(1).padStart(4, '0')}`;
}

export const TimelineScrubber: React.FC<TimelineScrubberProps> = ({
  rounds,
  selectedRoundIndex,
  onSelectRound,
  currentTime,
  onSeek,
  onJumpTurningPoint,
  isPlaying,
  onTogglePlay,
  speed,
  onChangeSpeed,
  winProbCurve = [],
  turningPoints = [],
  c9Name = 'C9',
  oppName = 'OPP',
  matchScopeLabel,
  topClimaxRoundIndex = null,
  onJumpTopClimax,
  lang = 'en',
}) => {
  const round = rounds[selectedRoundIndex];
  const duration = round ? Math.max(1, round.durationSec) : 1;
  const pct = Math.max(0, Math.min(100, (currentTime / duration) * 100));
  const [roundFilter, setRoundFilter] = useState<RoundFilterKind>('all');
  const [hoverScrub, setHoverScrub] = useState<{ pct: number; sec: number; phaseLabel: string } | null>(null);
  const activePillRef = useRef<HTMLButtonElement | null>(null);

  const roundTagsByIndex = useMemo(() => rounds.map((r) => classifyRoundTags(r)), [rounds]);
  const filterCounts = useMemo(() => countRoundFilters(rounds), [rounds]);

  // Reset filter when a different match loads
  useEffect(() => {
    setRoundFilter('all');
  }, [rounds.length]);

  // Smoothly center the active round pill whenever selectedRoundIndex changes (e.g. Top Drama / Proof Jump)
  useEffect(() => {
    activePillRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [selectedRoundIndex, roundFilter]);

  const currentWpPct = useMemo(
    () => Math.round(sampleWinProbAt(winProbCurve, currentTime) * 100),
    [winProbCurve, currentTime]
  );

  // Build compact SVG path coordinates in viewBox 0..1000 x 0..28
  const sparkSvg = useMemo(() => {
    if (winProbCurve.length < 2) return null;
    const W = 1000;
    const H = 26;
    const pts = winProbCurve.map((p) => {
      const x = Math.max(0, Math.min(W, (p.t / duration) * W));
      const y = H - Math.max(1, Math.min(H - 1, p.c9Wp * H));
      return { x: +x.toFixed(1), y: +y.toFixed(1) };
    });
    const lineD = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`)
      .join(' ');
    const areaD = `${lineD} L${pts[pts.length - 1].x},${H / 2} L${pts[0].x},${H / 2} Z`;
    const curX = +(Math.max(0, Math.min(1, currentTime / duration)) * W).toFixed(1);
    const curY = +(H - Math.max(1, Math.min(H - 1, (currentWpPct / 100) * H))).toFixed(1);
    return { W, H, lineD, areaD, curX, curY };
  }, [winProbCurve, duration, currentTime, currentWpPct]);

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement | SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio * duration);
  };

  const handleTrackMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const sec = ratio * duration;
    const ph =
      round?.phases?.find((p) => sec >= p.startSec && sec <= p.endSec) ??
      round?.phases?.[round.phases.length - 1];
    const phaseLabel = ph ? (lang === 'zh' ? ph.labelZh : ph.labelEn) : '';
    setHoverScrub({ pct: ratio * 100, sec, phaseLabel });
  };

  // FLORA-style 20s tick marks along the round timeline
  const tickMarksPct = useMemo(() => {
    const marks: number[] = [];
    for (let s = 20; s < duration - 4; s += 20) {
      marks.push((s / duration) * 100);
    }
    return marks;
  }, [duration]);

  const matchProgressPct =
    rounds.length > 0 ? Math.round(((selectedRoundIndex + 1) / rounds.length) * 100) : 0;

  return (
    <div className="scrubber-panel">
      {/* Win-Probability Sparkline + Turning Point Quick Jumps */}
      {(sparkSvg || turningPoints.length > 0) && (
        <div className="wp-climax-bar">
          {sparkSvg && (
            <div className="wp-spark-wrap">
              <span className="wp-side-label c9 mono">
                {c9Name.slice(0, 3).toUpperCase()} {currentWpPct}%
              </span>
              <svg
                className="wp-spark-svg"
                viewBox={`0 0 ${sparkSvg.W} ${sparkSvg.H}`}
                preserveAspectRatio="none"
                onClick={handleTrackClick}
                role="img"
                aria-label="Live Win Probability Curve"
              >
                <defs>
                  <linearGradient id="wpSplitGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="rgba(0, 174, 239, 0.34)" />
                    <stop offset="50%" stopColor="rgba(0, 174, 239, 0.04)" />
                    <stop offset="50%" stopColor="rgba(255, 70, 85, 0.04)" />
                    <stop offset="100%" stopColor="rgba(255, 70, 85, 0.34)" />
                  </linearGradient>
                </defs>
                <line
                  x1="0"
                  y1={sparkSvg.H / 2}
                  x2={sparkSvg.W}
                  y2={sparkSvg.H / 2}
                  stroke="rgba(148, 163, 184, 0.22)"
                  strokeDasharray="4 4"
                  strokeWidth="1"
                />
                <path d={sparkSvg.areaD} fill="url(#wpSplitGrad)" />
                <path
                  d={sparkSvg.lineD}
                  fill="none"
                  stroke={currentWpPct >= 50 ? '#38BDF8' : '#FB7185'}
                  strokeWidth="1.8"
                />
                <line
                  x1={sparkSvg.curX}
                  y1="0"
                  x2={sparkSvg.curX}
                  y2={sparkSvg.H}
                  stroke="rgba(248, 250, 252, 0.45)"
                  strokeWidth="1"
                />
                <circle
                  cx={sparkSvg.curX}
                  cy={sparkSvg.curY}
                  r="3.2"
                  fill={currentWpPct >= 50 ? '#00AEEF' : '#FF4655'}
                  stroke="#F8FAFC"
                  strokeWidth="1.2"
                />
              </svg>
              <span className="wp-side-label opp mono">
                {100 - currentWpPct}% {oppName.slice(0, 3).toUpperCase()}
              </span>
            </div>
          )}

          {turningPoints.length > 0 && (
            <div className="tp-chips-row">
              <span className="tp-row-label">
                {lang === 'zh' ? '关键转折' : 'KEY SWINGS'}
              </span>
              {turningPoints.map((tp) => {
                const isNear = Math.abs(currentTime - tp.t) < 2.0;
                return (
                  <button
                    key={tp.id}
                    type="button"
                    className={`tp-chip favors-${tp.favors.toLowerCase()} ${isNear ? 'active' : ''}`}
                    title={`${formatClock(tp.t)} — ${lang === 'zh' ? tp.titleZh : tp.titleEn} (${lang === 'zh' ? tp.detailZh : tp.detailEn})`}
                    onClick={() => {
                      if (onJumpTurningPoint) onJumpTurningPoint(tp);
                      else onSeek(Math.max(0, tp.t - 0.6));
                    }}
                  >
                    <span className="tp-chip-badge">
                      {lang === 'zh' ? tp.badgeZh : tp.badgeEn}
                    </span>
                    <span className="tp-chip-time mono">{formatClock(tp.t)}</span>
                    <span className="tp-chip-zone">{tp.zone}</span>
                    {tp.wpDeltaPct !== 0 && (
                      <span className="tp-chip-delta mono">
                        {tp.wpDeltaPct > 0 ? `+${tp.wpDeltaPct}%` : `${tp.wpDeltaPct}%`}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Middle Row: Play/Pause, Clock, Timeline Track with Event Pins, Speed */}
      <div className="scrubber-controls">
        <button
          type="button"
          className="play-btn"
          onClick={onTogglePlay}
          title={
            isPlaying
              ? lang === 'zh'
                ? '暂停 (空格)'
                : 'Pause (Space)'
              : lang === 'zh'
                ? '播放 (空格)'
                : 'Play (Space)'
          }
        >
          {isPlaying ? '❚❚' : '▶'}
        </button>

        <div className="time-readout mono">
          <span className="time-current">{formatClock(currentTime)}</span>
          <span className="time-divider">/</span>
          <span className="time-total">{formatClock(duration)}</span>
        </div>

        <div
          className="timeline-track"
          onClick={handleTrackClick}
          onMouseMove={handleTrackMouseMove}
          onMouseLeave={() => setHoverScrub(null)}
          role="slider"
          aria-label="Round timeline"
          aria-valuemin={0}
          aria-valuemax={duration}
          aria-valuenow={currentTime}
        >
          {/* v4.0 Segmented Tactical Phase Bands (FLORA + Linear style) */}
          {round?.phases?.map((ph, idx) => {
            const leftPct = Math.max(0, Math.min(100, (ph.startSec / duration) * 100));
            const widthPct = Math.max(
              0,
              Math.min(100 - leftPct, ((Math.min(duration, ph.endSec) - ph.startSec) / duration) * 100)
            );
            return (
              <span
                key={`ph-${idx}`}
                className={`timeline-phase-seg phase-seg-${ph.code.toLowerCase()}`}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
              />
            );
          })}

          {/* Subtle 20s tick anchors */}
          {tickMarksPct.map((tp, i) => (
            <span key={`tk-${i}`} className="timeline-tick-mark" style={{ left: `${tp}%` }} />
          ))}

          <div className="timeline-fill" style={{ width: `${pct}%` }} />

          {hoverScrub && (
            <div
              className="timeline-hover-tip mono"
              style={{ left: `${Math.max(8, Math.min(92, hoverScrub.pct))}%` }}
            >
              <span>{formatClock(hoverScrub.sec)}</span>
              {hoverScrub.phaseLabel && (
                <span className="tht-phase">· {hoverScrub.phaseLabel}</span>
              )}
            </div>
          )}

          {round?.abilities.slice(0, 4).map((ab) => (
            <button
              key={ab.id}
              type="button"
              className={`timeline-pin pin-ability ${ab.team === 'C9' ? 'pin-c9' : 'pin-opp'}`}
              style={{ left: `${(ab.t / duration) * 100}%` }}
              title={`${formatClock(ab.t)} — ${ab.agent} ${ab.type} (${ab.zone})`}
              onClick={(e) => {
                e.stopPropagation();
                onSeek(ab.t);
              }}
            />
          ))}

          {round?.kills.map((k, idx) => (
            <button
              key={`k-${idx}`}
              type="button"
              className={`timeline-pin ${k.firstBlood ? 'pin-fb' : 'pin-kill'} ${
                k.killerTeam === 'C9' ? 'pin-c9' : 'pin-opp'
              }`}
              style={{ left: `${(k.t / duration) * 100}%` }}
              title={`${formatClock(k.t)} — ${k.firstBlood ? 'FIRST BLOOD: ' : ''}${k.killer} → ${k.victim}`}
              onClick={(e) => {
                e.stopPropagation();
                onSeek(Math.max(0, k.t - 0.5));
              }}
            />
          ))}

          {round?.spikeEvents
            .filter((s) => s.type === 'planted')
            .map((s, idx) => (
              <button
                key={`sp-${idx}`}
                type="button"
                className="timeline-pin pin-spike"
                style={{ left: `${(s.t / duration) * 100}%` }}
                title={`${formatClock(s.t)} — Spike Planted on ${s.site} by ${s.playerName}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSeek(s.t);
                }}
              />
            ))}

          <div className="timeline-thumb" style={{ left: `${pct}%` }} />
        </div>

        <div className="speed-group">
          {[0.5, 1, 2].map((s) => (
            <button
              key={s}
              type="button"
              className={`speed-btn ${speed === s ? 'active' : ''}`}
              onClick={() => onChangeSpeed(s)}
            >
              {s}x
            </button>
          ))}
        </div>

        {matchScopeLabel && (
          <span className="match-scope-pill mono" title={matchScopeLabel}>
            <RadialRing
              pct={matchProgressPct}
              size={14}
              strokeWidth={2.2}
              color="#34D399"
              hideLabel
            />
            <span>{matchScopeLabel}</span>
          </span>
        )}

        {topClimaxRoundIndex !== null && rounds[topClimaxRoundIndex] && onJumpTopClimax && (
          <button
            type="button"
            className={`climax-jump-btn ${selectedRoundIndex === topClimaxRoundIndex ? 'active' : ''}`}
            onClick={onJumpTopClimax}
            title={
              lang === 'zh'
                ? '一键跳转到本场最具看点的长枪高能对抗回合'
                : 'Jump directly to the highest-drama full-buy round in this match'
            }
          >
            ★ {lang === 'zh' ? '高能局' : 'Top Drama'} R{rounds[topClimaxRoundIndex].roundNumber}
          </button>
        )}
      </div>

      {/* Bottom Row: Smart Round Filter Strip + Auto-Scrolling Round Selector Pills */}
      <div className="round-pills-bar">
        <div className="round-filter-group" role="group" aria-label="Round filter">
          {(
            [
              { id: 'all', en: 'ALL', zh: '全部' },
              { id: 'heavy', en: 'OP', zh: '重枪' },
              { id: 'full', en: 'FULL', zh: '长枪' },
              { id: 'clutch', en: '1vX', zh: '残局' },
              { id: 'c9win', en: 'C9 W', zh: 'C9胜' },
            ] as { id: RoundFilterKind; en: string; zh: string }[]
          ).map((f) => {
            const cnt = filterCounts[f.id];
            if (f.id !== 'all' && cnt === 0) return null;
            return (
              <button
                key={f.id}
                type="button"
                className={`rf-chip mono ${roundFilter === f.id ? 'active' : ''}`}
                onClick={() => setRoundFilter(f.id)}
              >
                {lang === 'zh' ? f.zh : f.en}
                <span className="rf-cnt">{cnt}</span>
              </button>
            );
          })}
        </div>

        <div className="round-pills">
          {rounds.map((r, idx) => {
            const tags = roundTagsByIndex[idx];
            if (tags && !matchesRoundFilter(tags, roundFilter)) return null;
            const active = idx === selectedRoundIndex;
            const isClimax = idx === topClimaxRoundIndex;
            const winnerClass = r.winner === 'C9' ? 'win-c9' : 'win-opp';
            const reasonZh =
              r.winReason === 'spike-defused'
                ? '拆包获胜'
                : r.winReason === 'spike-detonated'
                  ? '引爆获胜'
                  : '全歼获胜';
            return (
              <button
                key={r.roundNumber}
                ref={active ? activePillRef : undefined}
                type="button"
                className={`round-pill ${winnerClass} ${active ? 'active' : ''} ${isClimax ? 'is-climax' : ''}`}
                onClick={() => onSelectRound(idx)}
                title={
                  lang === 'zh'
                    ? `第 ${r.roundNumber} 回合 · ${r.winner === 'C9' ? c9Name : oppName} 胜（${reasonZh}）· ${r.kills.length} 击杀${tags?.hasHeavyWeapon ? ' · 含重枪/狙击' : ''}`
                    : `Round ${r.roundNumber} · Winner: ${r.winner === 'C9' ? c9Name : oppName} (${r.winReason}) · ${r.kills.length} kills${tags?.hasHeavyWeapon ? ' · Op/Odin' : ''}`
                }
              >
                <span className="pill-num mono">
                  {isClimax ? '★' : ''}R{r.roundNumber}
                  {tags?.hasHeavyWeapon && <span className="pill-op-dot" />}
                </span>
                <span className="pill-eco">
                  {lang === 'zh'
                    ? r.oppEconomy === 'pistol'
                      ? '手枪'
                      : r.oppEconomy === 'eco'
                        ? '经济'
                        : r.oppEconomy === 'force'
                          ? '强起'
                          : '长枪'
                    : r.oppEconomy.toUpperCase()}
                </span>
                <span className="pill-score mono">
                  {r.c9ScoreAfter}-{r.oppScoreAfter}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
