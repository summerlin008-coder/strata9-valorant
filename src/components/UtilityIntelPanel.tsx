import React from 'react';
import type {
  SideFilter,
  TimeWindowFilter,
  UtilityCluster,
  UtilityFilter,
  UtilityIntelReport,
} from '../engine/utilityIntel';
import type { AbilityCategory } from '../types/telemetry';
import { RadialRing } from './RadialRing';

interface UtilityIntelPanelProps {
  report: UtilityIntelReport;
  filter: UtilityFilter;
  c9Name: string;
  oppName: string;
  selectedClusterId: string | null;
  lang: 'en' | 'zh';
  onChangeFilter: (next: UtilityFilter) => void;
  onSelectCluster: (cluster: UtilityCluster | null) => void;
  onJumpToProof: (roundNumber: number, timeSec: number, zone: string) => void;
}

const CATEGORY_META: Array<{
  id: 'all' | AbilityCategory;
  en: string;
  zh: string;
  colorClass: string;
}> = [
  { id: 'all', en: 'All', zh: '全部', colorClass: 'cat-all' },
  { id: 'placeable', en: 'Placeable', zh: '放置陷阱', colorClass: 'cat-placeable' },
  { id: 'recon', en: 'Recon', zh: '信息探测', colorClass: 'cat-recon' },
  { id: 'smoke', en: 'Smokes', zh: '烟雾', colorClass: 'cat-smoke' },
  { id: 'stall', en: 'Stall', zh: '拖延伤害', colorClass: 'cat-stall' },
  { id: 'flash', en: 'Flashes', zh: '闪光', colorClass: 'cat-flash' },
];

export const UtilityIntelPanel: React.FC<UtilityIntelPanelProps> = ({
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
  const isSelfScout = filter.team === 'C9';

  return (
    <div className="util-intel-panel">
      {/* Opponent vs Self-Scouting Toggle */}
      <div className="intel-team-toggle">
        <button
          type="button"
          className={`intel-team-btn ${!isSelfScout ? 'active-opp' : ''}`}
          aria-pressed={!isSelfScout}
          onClick={() =>
            onChangeFilter({ ...filter, team: 'OPP', playerName: 'ALL', abilityId: 'ALL' })
          }
        >
          {lang === 'zh' ? `侦察对手 · ${oppName}` : `Scout ${oppName}`}
        </button>
        <button
          type="button"
          className={`intel-team-btn ${isSelfScout ? 'active-c9' : ''}`}
          aria-pressed={isSelfScout}
          onClick={() =>
            onChangeFilter({ ...filter, team: 'C9', playerName: 'ALL', abilityId: 'ALL' })
          }
        >
          {lang === 'zh' ? `自检 · ${c9Name}` : `Self-Scout ${c9Name}`}
        </button>
      </div>

      {/* Compact Side + Time Window Filter Row */}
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

      {/* Category 1 Official Priority Chips (Placeable First!) */}
      <div className="intel-cat-row">
        {CATEGORY_META.map((c) => {
          const count = c.id === 'all' ? report.allCategoryTotal : report.categoryCounts[c.id] ?? 0;
          return (
            <button
              key={c.id}
              type="button"
              className={`cat-chip ${c.colorClass} ${filter.category === c.id ? 'active' : ''}`}
              aria-pressed={filter.category === c.id}
              onClick={() =>
                onChangeFilter({ ...filter, category: c.id, abilityId: 'ALL' })
              }
            >
              <span>{lang === 'zh' ? c.zh : c.en}</span>
              <span className="cat-count mono">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Player & Specific Ability Selectors */}
      <div className="intel-select-row">
        <select
          className="intel-select"
          aria-label={lang === 'zh' ? '按选手筛选道具' : 'Filter utility by player'}
          value={filter.playerName}
          onChange={(e) => onChangeFilter({ ...filter, playerName: e.target.value })}
        >
          <option value="ALL">{lang === 'zh' ? '全部选手' : 'All Players'}</option>
          {report.availablePlayers.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>

        <select
          className="intel-select"
          aria-label={lang === 'zh' ? '按技能筛选道具' : 'Filter utility by ability'}
          value={filter.abilityId}
          onChange={(e) => onChangeFilter({ ...filter, abilityId: e.target.value })}
        >
          <option value="ALL">{lang === 'zh' ? '全部技能' : 'All Abilities'}</option>
          {report.availableAbilities.map((ab) => (
            <option key={ab.id} value={ab.id}>
              {ab.name}
            </option>
          ))}
        </select>
      </div>

      {/* Sample Size & Supplement Precision Bar */}
      <div className="intel-meta-bar mono">
        <span>
          {report.eligibleRounds}R · {report.totalCasts}{' '}
          {lang === 'zh' ? '次施法' : 'casts'}
        </span>
        {report.supplementCoveragePct > 0 && (
          <span
            className="sup-cov-tag sup-cov-ring"
            title={
              lang === 'zh'
                ? '具备有限 3D XYZ 视角向量并投射落点的技能占比'
                : 'Share of filtered casts with finite 3D XYZ view vectors projected to landing point'
            }
          >
            <RadialRing
              pct={report.supplementCoveragePct}
              size={14}
              strokeWidth={2.2}
              color="#10B981"
              hideLabel
            />
            <span>{report.supplementCoveragePct}% 3D AIM</span>
          </span>
        )}
      </div>

      {/* Scrollable Cluster Insight Cards */}
      <div className="intel-cards-scroll">
        {report.clusters.length === 0 ? (
          <div className="empty-brief-card">
            {lang === 'zh'
              ? '当前筛选条件下没有匹配的道具释放记录。'
              : 'No utility casts match the active filter.'}
          </div>
        ) : (
          report.clusters.map((cl) => {
            const isSelected = selectedClusterId === cl.id;
            return (
              <div key={cl.id} className={`intel-card ${isSelected ? 'selected' : ''}`}>
                <button
                  type="button"
                  className="intel-card-select-btn"
                  aria-pressed={isSelected}
                  onClick={() => onSelectCluster(isSelected ? null : cl)}
                >
                  <div className="intel-card-top">
                    <span className={`intel-cat-pill cat-${cl.category}`}>
                      {cl.category.toUpperCase()}
                    </span>
                    <div className="scout-conf-group">
                      <span className="intel-ratio mono">
                        {cl.roundsHit}/{cl.eligibleRounds}R
                      </span>
                      <RadialRing
                        pct={cl.roundRatePct}
                        size={28}
                        strokeWidth={2.6}
                        color={isSelfScout ? '#00AEEF' : '#F59E0B'}
                      />
                    </div>
                  </div>

                  <div className="intel-card-title">
                    {cl.playerName} <span className="intel-agent">({cl.agent})</span> ·{' '}
                    <span className="intel-ability">{cl.abilityName}</span>
                  </div>

                  <div className="intel-card-insight">
                    {lang === 'zh' ? cl.insightZh : cl.insightEn}
                  </div>

                  <div className="intel-card-counter">
                    <span className="counter-tag">
                      {isSelfScout
                        ? lang === 'zh'
                          ? '自检修正'
                          : 'SELF-FIX'
                        : lang === 'zh'
                          ? '反制方案'
                          : 'COUNTER'}
                    </span>
                    <span>{lang === 'zh' ? cl.counterZh : cl.counterEn}</span>
                  </div>
                </button>

                <div className="intel-card-footer">
                  <span className="mono intel-proof-meta">
                    {cl.zone} · avg {cl.avgSec}s · {cl.castsCount}×
                    {cl.has3DAim ? ' · 3D→' : ''}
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
