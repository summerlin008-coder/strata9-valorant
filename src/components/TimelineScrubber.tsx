import React from 'react';
import type { RoundData } from '../types/telemetry';

interface TimelineScrubberProps {
  rounds: RoundData[];
  selectedRoundIndex: number;
  onSelectRound: (index: number) => void;
  currentTime: number;
  onSeek: (timeSec: number) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  speed: number;
  onChangeSpeed: (speed: number) => void;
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
  isPlaying,
  onTogglePlay,
  speed,
  onChangeSpeed,
}) => {
  const round = rounds[selectedRoundIndex];
  const duration = round ? Math.max(1, round.durationSec) : 1;
  const pct = Math.max(0, Math.min(100, (currentTime / duration) * 100));

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio * duration);
  };

  return (
    <div className="scrubber-panel">
      {/* Top Row: Play/Pause, Clock, Timeline Track with Event Pins, Speed */}
      <div className="scrubber-controls">
        <button
          type="button"
          className="play-btn"
          onClick={onTogglePlay}
          title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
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
          role="slider"
          aria-label="Round timeline"
          aria-valuemin={0}
          aria-valuemax={duration}
          aria-valuenow={currentTime}
        >
          <div className="timeline-fill" style={{ width: `${pct}%` }} />

          {/* Event Pins */}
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
      </div>

      {/* Bottom Row: Round Selector Pills */}
      <div className="round-pills">
        {rounds.map((r, idx) => {
          const active = idx === selectedRoundIndex;
          const winnerClass = r.winner === 'C9' ? 'win-c9' : 'win-opp';
          return (
            <button
              key={r.roundNumber}
              type="button"
              className={`round-pill ${winnerClass} ${active ? 'active' : ''}`}
              onClick={() => onSelectRound(idx)}
              title={`Round ${r.roundNumber} · Winner: ${r.winner} (${r.winReason})`}
            >
              <span className="pill-num mono">R{r.roundNumber}</span>
              <span className="pill-eco">{r.oppEconomy.toUpperCase()}</span>
              <span className="pill-score mono">
                {r.c9ScoreAfter}-{r.oppScoreAfter}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
