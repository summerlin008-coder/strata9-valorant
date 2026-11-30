import React, { useState } from 'react';
import type { ScoutingRule, SiteSplitStat } from '../engine/scouting';
import type { PinnedSnapshot } from './TacticalMapCanvas';

interface BriefPanelProps {
  seriesTitle: string;
  mapName: string;
  rules: ScoutingRule[];
  siteSplits: SiteSplitStat[];
  snapshots: PinnedSnapshot[];
  onRemoveSnapshot: (id: string) => void;
  lang: 'en' | 'zh';
}

export const BriefPanel: React.FC<BriefPanelProps> = ({
  seriesTitle,
  mapName,
  rules,
  siteSplits,
  snapshots,
  onRemoveSnapshot,
  lang,
}) => {
  const [copied, setCopied] = useState(false);
  const top3 = rules.slice(0, 3);

  const buildMarkdown = () => {
    const lines: string[] = [
      `# Strata9 Match-Day Brief — ${seriesTitle} (${mapName.toUpperCase()})`,
      '',
      '## Primary If/Then Counter Rules',
    ];

    top3.forEach((r, i) => {
      lines.push(
        `${i + 1}. **${r.title}** (${r.hits}/${r.total} · ${r.confidencePct}%)`,
        `   - **IF:** ${r.ifCondition}`,
        `   - **THEN:** ${r.thenCounter}`,
        `   - **Proof:** R${r.proofRoundNumber} @ ${r.proofTimeSec.toFixed(1)}s (${r.proofZone})`
      );
    });

    lines.push('', '## Site Hit Splits');
    siteSplits.forEach((s) => {
      lines.push(`- **${s.site} Site:** ${s.sharePct}% (${s.attempts} rounds, ${s.winRatePct}% WR)`);
    });

    if (snapshots.length > 0) {
      lines.push('', `## Pinned Whiteboard Snapshots (${snapshots.length})`);
      snapshots.forEach((snap, i) => {
        lines.push(`- Snapshot #${i + 1}: ${snap.caption} (${snap.mapId.toUpperCase()})`);
      });
    }

    return lines.join('\n');
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(buildMarkdown());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="rail-scroll-body">
      <div className="brief-header-row">
        <div>
          <div className="brief-title">
            {lang === 'zh' ? '赛前 3 条核心简报' : 'MATCH-DAY 3-RULE BRIEF'}
          </div>
          <div className="muted-text">
            {seriesTitle} · {mapName.toUpperCase()}
          </div>
        </div>

        <button type="button" className="copy-brief-btn" onClick={handleCopy}>
          {copied
            ? lang === 'zh'
              ? '已复制 ✓'
              : 'Copied ✓'
            : lang === 'zh'
              ? '复制 Markdown'
              : 'Copy Markdown'}
        </button>
      </div>

      <div className="brief-rules-card">
        {top3.map((r, i) => (
          <div key={r.id} className="brief-rule-item">
            <div className="brief-rule-head">
              <span className="rank-badge">#{i + 1}</span>
              <span className="brief-rule-name">{lang === 'zh' ? r.titleZh : r.title}</span>
              <span className="conf-badge mono">{r.confidencePct}%</span>
            </div>
            <div className="brief-rule-counter">
              → {lang === 'zh' ? r.thenZh : r.thenCounter}
            </div>
          </div>
        ))}
      </div>

      <div className="section-heading">
        <span>
          {lang === 'zh'
            ? `已钉选战术板截图 (${snapshots.length})`
            : `PINNED WHITEBOARD SNAPSHOTS (${snapshots.length})`}
        </span>
      </div>

      {snapshots.length === 0 ? (
        <div className="empty-card">
          {lang === 'zh'
            ? '开启地图上方「战术白板」绘制并点击「钉选到简报」，即可将战术板截图附带到此卡片。'
            : 'Enable Whiteboard on the map toolbar, draw counters, and click "Pin to Brief" to attach snapshots here.'}
        </div>
      ) : (
        <div className="snapshot-grid">
          {snapshots.map((snap) => (
            <div key={snap.id} className="snapshot-card">
              <img src={snap.dataUrl} alt={snap.caption} className="snapshot-img" />
              <div className="snapshot-footer">
                <span className="mono snapshot-cap">{snap.caption}</span>
                <button
                  type="button"
                  className="snapshot-del-btn"
                  onClick={() => onRemoveSnapshot(snap.id)}
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
