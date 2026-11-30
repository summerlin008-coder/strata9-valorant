import React from 'react';
import type {
  EconomySplitStat,
  SiteSplitStat,
  UtilityHistogramBucket,
} from '../engine/scouting';

interface AnalyticsPanelProps {
  siteSplits: SiteSplitStat[];
  economySplits: EconomySplitStat[];
  utilityHistogram: UtilityHistogramBucket[];
  c9Name: string;
  oppName: string;
  lang: 'en' | 'zh';
}

const ECO_LABELS: Record<EconomySplitStat['economy'], { en: string; zh: string }> = {
  pistol: { en: 'PISTOL', zh: '手枪局' },
  eco: { en: 'ECO', zh: '经济局' },
  force: { en: 'FORCE', zh: '强起局' },
  full: { en: 'FULL BUY', zh: '长枪局' },
};

export const AnalyticsPanel: React.FC<AnalyticsPanelProps> = ({
  siteSplits,
  economySplits,
  utilityHistogram,
  c9Name,
  oppName,
  lang,
}) => {
  const maxUtilCount = Math.max(
    1,
    ...utilityHistogram.map((b) => Math.max(b.c9Count, b.oppCount))
  );

  return (
    <div className="rail-scroll-body">
      {/* Site Hit & Win Rate */}
      <div className="analytics-block">
        <div className="section-heading">
          <span>{lang === 'zh' ? '包点进攻分布与胜率' : 'SITE HIT SHARE & WIN RATE'}</span>
        </div>
        <div className="site-bars-list">
          {siteSplits.map((s) => (
            <div key={s.site} className="site-bar-row">
              <div className="site-bar-meta">
                <span className="site-pill">{s.site}</span>
                <span className="mono site-share-text">
                  {s.sharePct}% ({s.attempts}R)
                </span>
                <span className="mono site-wr-text">
                  {lang === 'zh' ? '胜率' : 'WR'} {s.winRatePct}%
                </span>
              </div>
              <div className="site-track">
                <div className="site-fill" style={{ width: `${s.sharePct}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Economy Win Rate Cards */}
      <div className="analytics-block">
        <div className="section-heading">
          <span>{lang === 'zh' ? '经济局胜率对比' : 'ECONOMY WIN RATES'}</span>
          <span className="muted-text">
            {c9Name} vs {oppName}
          </span>
        </div>
        <div className="eco-grid">
          {economySplits.map((e) => (
            <div key={e.economy} className="eco-card">
              <div className="eco-card-title">{ECO_LABELS[e.economy][lang]}</div>
              <div className="eco-card-row">
                <span className="eco-team c9">C9</span>
                <span className="mono eco-val">
                  {e.c9Rounds > 0 ? `${e.c9WinRatePct}%` : '—'}
                </span>
                <span className="mono eco-sub">
                  ({e.c9Wins}/{e.c9Rounds})
                </span>
              </div>
              <div className="eco-card-row">
                <span className="eco-team opp">OPP</span>
                <span className="mono eco-val">
                  {e.oppRounds > 0 ? `${e.oppWinRatePct}%` : '—'}
                </span>
                <span className="mono eco-sub">
                  ({e.oppWins}/{e.oppRounds})
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Utility Timing Histogram */}
      <div className="analytics-block">
        <div className="section-heading">
          <span>{lang === 'zh' ? '道具释放时间分布 (10s)' : 'UTILITY TIMING HISTOGRAM (10s)'}</span>
        </div>

        <div className="util-legend">
          <span className="legend-item">
            <span className="legend-dot c9" /> {c9Name}
          </span>
          <span className="legend-item">
            <span className="legend-dot opp" /> {oppName}
          </span>
        </div>

        <div className="util-chart">
          {utilityHistogram.map((b) => {
            const c9H = Math.round((b.c9Count / maxUtilCount) * 100);
            const oppH = Math.round((b.oppCount / maxUtilCount) * 100);
            return (
              <div
                key={b.bucketLabel}
                className="util-col"
                title={`${b.bucketLabel}: C9 ${b.c9Count} / OPP ${b.oppCount}`}
              >
                <div className="util-bars">
                  <div className="util-bar c9" style={{ height: `${c9H}%` }} />
                  <div className="util-bar opp" style={{ height: `${oppH}%` }} />
                </div>
                <span className="util-x-label mono">{b.startSec}s</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
