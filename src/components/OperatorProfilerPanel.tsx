import React from 'react';
import type {
  HeavyWeaponFilter,
  OperatorAngleCluster,
  OperatorFilter,
  OperatorProfileReport,
} from '../engine/operatorProfiler';
import type { SideFilter, TimeWindowFilter } from '../engine/utilityIntel';
import { RadialRing } from './RadialRing';

interface OperatorProfilerPanelProps {
  report: OperatorProfileReport;
  filter: OperatorFilter;
  c9Name: string;
  oppName: string;
  selectedClusterId: string | null;
  lang: 'en' | 'zh';
  onChangeFilter: (next: OperatorFilter) => void;
  onSelectCluster: (cluster: OperatorAngleCluster | null) => void;
  onJumpToProof: (roundNumber: number, timeSec: number, zone: string) => void;
}

export const OperatorProfilerPanel: React.FC<OperatorProfilerPanelProps> = ({
  report,
  filter,
  c9Name,
  oppName,
  selectedClusterId,
  lang,
  onChangeFilter,
  onSelectCluster,
  onJumpToProof,
}) => {
  const isSelf = filter.team === 'C9';

  return (
    <div className="util-intel-panel">
      {/* Opponent vs Self-Scout Toggle */}
      <div className="intel-team-toggle">
        <button
          type="button"
          className={`intel-team-btn ${!isSelf ? 'active-opp' : ''}`}
          aria-pressed={!isSelf}
          onClick={() => onChangeFilter({ ...filter, team: 'OPP' })}
        >
          {lang === 'zh' ? `侦察狙位 · ${oppName}` : `Scout ${oppName}`}
        </button>
        <button
          type="button"
          className={`intel-team-btn ${isSelf ? 'active-c9' : ''}`}
          aria-pressed={isSelf}
          onClick={() => onChangeFilter({ ...filter, team: 'C9' })}
        >
          {lang === 'zh' ? `自检狙位 · ${c9Name}` : `Self-Scout ${c9Name}`}
        </button>
      </div>

      {/* Side + Weapon + Time Window Row */}
      <div className="intel-filter-row">
        <div className="intel-pill-group">
          {(['ALL', 'DEF', 'ATK'] as SideFilter[]).map((s) => (
            <button
              key={s}
              type="button"
              className={`mini-chip ${filter.side === s ? 'active' : ''}`}
              aria-pressed={filter.side === s}
              onClick={() => onChangeFilter({ ...filter, side: s })}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="intel-pill-group">
          {(['all', 'operator', 'odin'] as HeavyWeaponFilter[]).map((w) => (
            <button
              key={w}
              type="button"
              className={`mini-chip ${filter.weapon === w ? 'active' : ''}`}
              aria-pressed={filter.weapon === w}
              onClick={() => onChangeFilter({ ...filter, weapon: w })}
            >
              {w === 'all' ? (lang === 'zh' ? '全部' : 'Both') : w === 'operator' ? 'OP' : 'ODIN'}
            </button>
          ))}
        </div>
      </div>

      <div className="intel-filter-row">
        <span className="op-win-label">
          {lang === 'zh' ? '时间窗口' : 'Time Window'}
        </span>
        <div className="intel-pill-group">
          {(['all', '0-20', '20-40', '40+'] as TimeWindowFilter[]).map((tw) => (
            <button
              key={tw}
              type="button"
              className={`mini-chip mono ${filter.timeWindow === tw ? 'active' : ''}`}
              aria-pressed={filter.timeWindow === tw}
              onClick={() => onChangeFilter({ ...filter, timeWindow: tw })}
            >
              {tw === 'all' ? (lang === 'zh' ? '全程' : 'All') : `${tw}s`}
            </button>
          ))}
        </div>
      </div>

      {/* Economy & Possession KPI Strip (Okta/Better Stack Radial Gauges) */}
      <div className="op-kpi-grid">
        <div className="op-kpi-box op-kpi-with-ring">
          <div>
            <div className="op-kpi-label">OPERATOR</div>
            <div className="op-kpi-val mono">
              {report.opRounds}/{report.eligibleRounds}R
            </div>
          </div>
          <RadialRing
            pct={report.opRatePct}
            size={38}
            strokeWidth={3.2}
            color="#F59E0B"
          />
        </div>
        <div className="op-kpi-box op-kpi-with-ring">
          <div>
            <div className="op-kpi-label">ODIN</div>
            <div className="op-kpi-val mono">
              {report.odinRounds}/{report.eligibleRounds}R
            </div>
          </div>
          <RadialRing
            pct={report.odinRatePct}
            size={38}
            strokeWidth={3.2}
            color="#A855F7"
          />
        </div>
      </div>

      {/* Time-Window Aggression Split Bar (0-20s vs 20-40s vs 40s+) */}
      {report.heavyRounds > 0 && (
        <div className="op-window-card">
          <div className="op-window-head">
            <span>
              {lang === 'zh'
                ? '分时段前压激进率（Aggressive Angle %）'
                : 'Aggressive Angle Rate by Window'}
            </span>
            {report.possessionShifted && (
              <span className="op-shift-pill">
                {lang === 'zh' ? '存在转手' : 'OP SHIFTED'}
              </span>
            )}
          </div>

          <div className="op-bar-list">
            {[
              {
                label: '0–20s',
                pct: report.windowAggression.early0to20Pct,
                n: report.windowAggression.earlyCount,
              },
              {
                label: '20–40s',
                pct: report.windowAggression.mid20to40Pct,
                n: report.windowAggression.midCount,
              },
              {
                label: '40s+',
                pct: report.windowAggression.late40PlusPct,
                n: report.windowAggression.lateCount,
              },
            ].map((row) => (
              <div key={row.label} className="op-bar-row">
                <span className="op-bar-label mono">{row.label}</span>
                <div className="op-bar-track">
                  <div
                    className="op-bar-fill"
                    style={{ width: `${row.pct}%` }}
                  />
                </div>
                <span className="op-bar-val mono">
                  {row.pct}% ({row.n})
                </span>
              </div>
            ))}
          </div>

          {/* Holders Strip */}
          {report.holders.length > 0 && (
            <div className="op-holders-row">
              {report.holders.map((h) => (
                <span key={`${h.playerName}-${h.weapon}`} className="op-holder-pill mono">
                  {h.playerName} ({h.agent}) · {h.weapon === 'Operator' ? 'OP' : 'ODIN'} ·{' '}
                  {h.roundsHeld}R · {h.kills}K
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Headline Insight */}
      <div className="op-headline-box">
        {lang === 'zh' ? report.headlineZh : report.headlineEn}
      </div>

      {/* Scrollable Angle Clusters */}
      <div className="intel-cards-scroll">
        {report.clusters.length === 0 ? (
          <div className="empty-brief-card">
            {lang === 'zh'
              ? '当前筛选条件下没有冥驹/奥丁架点记录，可切换“全部/自检”查看。'
              : 'No Operator/Odin angles match this filter. Try switching Side or Self-Scout.'}
          </div>
        ) : (
          report.clusters.map((cl) => {
            const isSelected = selectedClusterId === cl.id;
            return (
              <div key={cl.id} className={`intel-card ${isSelected ? 'selected-op' : ''}`}>
                <button
                  type="button"
                  className="intel-card-select-btn"
                  aria-pressed={isSelected}
                  onClick={() => onSelectCluster(isSelected ? null : cl)}
                >
                  <div className="intel-card-top">
                    <div className="op-badge-pair">
                      <span className="op-weapon-pill">{cl.weapon.toUpperCase()}</span>
                      <span className={`stance-pill stance-${cl.stance}`}>
                        {cl.stance === 'aggressive'
                          ? lang === 'zh'
                            ? '前压激进'
                            : 'AGGRESSIVE'
                          : lang === 'zh'
                            ? '稳健架点'
                            : 'PASSIVE'}
                      </span>
                    </div>
                    <span className="op-ratio mono">
                      {cl.roundsPresent}/{cl.totalHeavyRounds}R · {cl.roundRatePct}%
                    </span>
                  </div>

                  <div className="intel-card-title">
                    {cl.playerName} <span className="intel-agent">({cl.agent})</span> ·{' '}
                    <span className="op-zone-name">{cl.zone}</span>
                  </div>

                  <div className="intel-card-insight">
                    {lang === 'zh' ? cl.summaryZh : cl.summaryEn}
                  </div>

                  <div className="intel-card-counter">
                    <span className="counter-tag">
                      {isSelf
                        ? lang === 'zh'
                          ? '自检调整'
                          : 'SELF-FIX'
                        : lang === 'zh'
                          ? '反狙方案'
                          : 'ANTI-OP'}
                    </span>
                    <span>{lang === 'zh' ? cl.counterZh : cl.counterEn}</span>
                  </div>
                </button>

                <div className="intel-card-footer">
                  <span className="mono intel-proof-meta">
                    0-20s:{cl.earlyPct0to20}% · 20-40s:{cl.midPct20to40}% · 40s+:{cl.latePct40Plus}%
                  </span>
                  <button
                    type="button"
                    className="jump-proof-btn"
                    aria-label={
                      lang === 'zh'
                        ? `跳转证据 R${cl.proofRoundNumber} @ ${cl.proofTimeSec.toFixed(1)}s`
                        : `Jump Proof R${cl.proofRoundNumber} @ ${cl.proofTimeSec.toFixed(1)}s`
                    }
                    onClick={() => {
                      onSelectCluster(cl);
                      onJumpToProof(cl.proofRoundNumber, cl.proofTimeSec, cl.zone);
                    }}
                  >
                    {lang === 'zh' ? '跳转证据 ↗' : 'Jump Proof ↗'}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
