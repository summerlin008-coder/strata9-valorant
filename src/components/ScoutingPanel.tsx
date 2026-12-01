import React, { useState } from 'react';
import type { ScoutingRule } from '../engine/scouting';
import { RadialRing } from './RadialRing';

interface ScoutingPanelProps {
  rules: ScoutingRule[];
  lang: 'en' | 'zh';
  activeRuleId?: string | null;
  onJumpToProof: (roundNumber: number, timeSec: number, zone: string, ruleId: string) => void;
}

const CATEGORY_LABELS: Record<ScoutingRule['category'], { en: string; zh: string }> = {
  utility: { en: 'UTILITY', zh: '道具' },
  default: { en: 'DEFAULT', zh: '默认' },
  economy: { en: 'ECONOMY', zh: '经济' },
  duel: { en: 'DUEL', zh: '对枪' },
};

export const ScoutingPanel: React.FC<ScoutingPanelProps> = ({
  rules,
  lang,
  activeRuleId,
  onJumpToProof,
}) => {
  const [showMore, setShowMore] = useState(false);

  const primaryRules = rules.slice(0, 3);
  const additionalRules = rules.slice(3);

  const renderRuleCard = (rule: ScoutingRule, idx: number, isPrimary: boolean) => {
    const title = lang === 'zh' ? rule.titleZh : rule.title;
    const ifText = lang === 'zh' ? rule.ifZh : rule.ifCondition;
    const thenText = lang === 'zh' ? rule.thenZh : rule.thenCounter;
    const catLabel = CATEGORY_LABELS[rule.category][lang];

    return (
      <div
        key={rule.id}
        className={`scout-rule-card ${isPrimary ? 'primary' : 'secondary'} ${
          activeRuleId === rule.id ? 'active-proof' : ''
        }`}
      >
        <div className="scout-rule-top">
          <div className="scout-rule-badges">
            {isPrimary && <span className="rank-badge">#{idx + 1}</span>}
            <span className={`cat-badge cat-${rule.category}`}>{catLabel}</span>
          </div>
          <div className="scout-conf-group">
            <span className="conf-ratio mono">
              {rule.hits}/{rule.total}
            </span>
            <RadialRing
              pct={rule.confidencePct}
              size={30}
              strokeWidth={2.8}
              color={
                rule.confidencePct >= 75
                  ? '#10B981'
                  : rule.confidencePct >= 55
                    ? '#00AEEF'
                    : '#F59E0B'
              }
            />
          </div>
        </div>

        <div className="scout-rule-title">{title}</div>

        <div className="scout-ifthen">
          <div className="ifthen-row">
            <span className="ifthen-key if-key">{lang === 'zh' ? '如果' : 'IF'}</span>
            <span className="ifthen-val">{ifText}</span>
          </div>
          <div className="ifthen-row">
            <span className="ifthen-key then-key">{lang === 'zh' ? '反制' : 'THEN'}</span>
            <span className="ifthen-val">{thenText}</span>
          </div>
        </div>

        <div className="scout-rule-footer">
          <span className="proof-meta mono">
            R{rule.proofRoundNumber} · {rule.proofTimeSec.toFixed(1)}s · {rule.proofZone}
          </span>
          <button
            type="button"
            className="jump-proof-btn"
            onClick={() =>
              onJumpToProof(rule.proofRoundNumber, rule.proofTimeSec, rule.proofZone, rule.id)
            }
          >
            {lang === 'zh' ? '定位证据 ↗' : 'Jump to Proof ↗'}
          </button>
        </div>
      </div>
    );
  };

  if (rules.length === 0) {
    return (
      <div className="rail-scroll-body">
        <div className="empty-card">
          {lang === 'zh' ? '暂无足够回合数据生成侦察规则。' : 'No scouting signals detected yet.'}
        </div>
      </div>
    );
  }

  return (
    <div className="rail-scroll-body">
      <div className="section-heading">
        <span>{lang === 'zh' ? '核心赛前反制规则 (TOP 3)' : 'PRIMARY MATCH-DAY RULES'}</span>
        <span className="mono muted-text">{primaryRules.length}</span>
      </div>

      <div className="scout-rules-list">
        {primaryRules.map((r, i) => renderRuleCard(r, i, true))}
      </div>

      {additionalRules.length > 0 && (
        <div className="additional-signals-wrap">
          <button
            type="button"
            className="collapse-toggle-btn"
            onClick={() => setShowMore((s) => !s)}
          >
            <span>
              {lang === 'zh'
                ? `更多情报信号 (${additionalRules.length})`
                : `Additional Signals (${additionalRules.length})`}
            </span>
            <span>{showMore ? '▾' : '▸'}</span>
          </button>

          {showMore && (
            <div className="scout-rules-list">
              {additionalRules.map((r, i) => renderRuleCard(r, i + 3, false))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
