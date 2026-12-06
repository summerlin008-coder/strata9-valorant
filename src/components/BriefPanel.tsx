import React, { useState } from 'react';
import { formatClockMs } from '../engine/fogAndResources';
import type { ScoutingRule, SiteSplitStat } from '../engine/scouting';
import type { CoachBookmark, CoachBookmarkTag } from '../types/telemetry';
import type { PinnedSnapshot } from './TacticalMapCanvas';

interface BriefPanelProps {
  seriesTitle: string;
  mapName: string;
  rules: ScoutingRule[];
  siteSplits: SiteSplitStat[];
  snapshots: PinnedSnapshot[];
  bookmarks: CoachBookmark[];
  onRemoveSnapshot: (id: string) => void;
  onRemoveBookmark: (id: string) => void;
  onJumpToBookmark: (bm: CoachBookmark) => void;
  lang: 'en' | 'zh';
}

export const BOOKMARK_TAG_META: Record<
  CoachBookmarkTag,
  { en: string; zh: string; colorClass: string }
> = {
  'over-rotation': { en: 'Over-Rotation', zh: '过度转点', colorClass: 'bm-coral' },
  crossfire: { en: 'Crossfire', zh: '交叉火力', colorClass: 'bm-amber' },
  'lurk-value': { en: 'Lurk Value', zh: '单挂牵制', colorClass: 'bm-purple' },
  'op-punish': { en: 'Op Punish', zh: '反狙时机', colorClass: 'bm-gold' },
  spacing: { en: 'Spacing / Trade', zh: '补枪间距', colorClass: 'bm-sky' },
  'post-plant': { en: 'Post-Plant', zh: '残局守包', colorClass: 'bm-emerald' },
};

export const BriefPanel: React.FC<BriefPanelProps> = ({
  seriesTitle,
  mapName,
  rules,
  siteSplits,
  snapshots,
  bookmarks,
  onRemoveSnapshot,
  onRemoveBookmark,
  onJumpToBookmark,
  lang,
}) => {
  const [copied, setCopied] = useState(false);
  const top3 = rules.slice(0, 3);

  const buildMarkdown = () => {
    const lines: string[] = [
      `# Strata9 Head-Coach Dossier — ${seriesTitle} (${mapName.toUpperCase()})`,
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

    if (bookmarks.length > 0) {
      lines.push('', `## Coach Film-Room Bookmarks (${bookmarks.length})`);
      bookmarks.forEach((bm, i) => {
        const tagLabel = BOOKMARK_TAG_META[bm.tag]?.en ?? bm.tag;
        const wpText = typeof bm.wpPct === 'number' ? ` · WP ${bm.wpPct}%` : '';
        lines.push(
          `${i + 1}. **[${tagLabel}] R${bm.roundNumber} @ ${formatClockMs(bm.timeSec, 3)}** (Score ${bm.scoreLabel}${wpText}) — ${bm.note || 'Tagged for team film review'}`
        );
      });
    }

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

  const handleDownloadMd = () => {
    const md = buildMarkdown();
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `strata9-dossier-${mapName.toLowerCase()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rail-scroll-body">
      <div className="brief-header-row">
        <div>
          <div className="brief-title">
            {lang === 'zh' ? '主教练复盘与赛前简报' : 'COACH BRIEF & FILM REEL'}
          </div>
          <div className="muted-text">
            {seriesTitle} · {mapName.toUpperCase()}
          </div>
        </div>

        <div className="brief-btn-group">
          <button type="button" className="copy-brief-btn" onClick={handleCopy}>
            {copied
              ? lang === 'zh'
                ? '已复制 ✓'
                : 'Copied ✓'
              : lang === 'zh'
                ? '复制'
                : 'Copy'}
          </button>
          <button type="button" className="copy-brief-btn export-md-btn" onClick={handleDownloadMd}>
            {lang === 'zh' ? '导出 .md' : 'Export .md'}
          </button>
        </div>
      </div>

      {/* Coach Film-Room Bookmarks Review Reel */}
      <div className="section-heading">
        <span>
          {lang === 'zh'
            ? `教练复盘打点 (${bookmarks.length})`
            : `FILM-ROOM BOOKMARKS (${bookmarks.length})`}
        </span>
      </div>

      {bookmarks.length === 0 ? (
        <div className="empty-card">
          {lang === 'zh'
            ? '复盘播放中随时按 B 键或点地图上方「+ 复盘打点」，即可中断并记录带时间戳与战术标签的复盘片段。'
            : 'Press B or click "+ Mark (B)" during replay to pause and save timestamped tactical review bookmarks.'}
        </div>
      ) : (
        <div className="bookmark-list">
          {bookmarks.map((bm, bmIdx) => {
            const meta = BOOKMARK_TAG_META[bm.tag];
            const clockStr = formatClockMs(bm.timeSec, 3);
            return (
              <div key={bm.id} className="bookmark-card">
                <div className="bookmark-card-top">
                  <span className={`bm-tag-pill ${meta.colorClass}`}>
                    {lang === 'zh' ? meta.zh : meta.en}
                  </span>
                  <span className="mono bm-time">
                    R{bm.roundNumber} · {clockStr}
                    {typeof bm.wpPct === 'number' ? ` · WP ${bm.wpPct}%` : ''}
                  </span>
                  <button
                    type="button"
                    className="snapshot-del-btn"
                    onClick={() => onRemoveBookmark(bm.id)}
                    aria-label={
                      lang === 'zh'
                        ? `删除第 ${bmIdx + 1} 条复盘书签 R${bm.roundNumber} ${clockStr} (${meta.zh})`
                        : `Remove bookmark #${bmIdx + 1} R${bm.roundNumber} at ${clockStr} (${meta.en})`
                    }
                  >
                    ✕
                  </button>
                </div>
                {bm.note && <div className="bookmark-note">{bm.note}</div>}
                {bm.snapshotDataUrl && (
                  <img
                    src={bm.snapshotDataUrl}
                    alt={`R${bm.roundNumber}`}
                    className="bookmark-thumb"
                  />
                )}
                <div className="bookmark-card-footer">
                  <span className="mono muted-text">{bm.scoreLabel}</span>
                  <button
                    type="button"
                    className="jump-proof-btn"
                    onClick={() => onJumpToBookmark(bm)}
                  >
                    {lang === 'zh' ? '跳回此帧 ↗' : 'Jump Frame ↗'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="section-heading">
        <span>
          {lang === 'zh' ? '赛前 3 条硬规则' : 'PRIMARY 3 MATCH-DAY RULES'}
        </span>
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
          {snapshots.map((snap, snapIdx) => (
            <div key={snap.id} className="snapshot-card">
              <img src={snap.dataUrl} alt={snap.caption} className="snapshot-img" />
              <div className="snapshot-footer">
                <span className="mono snapshot-cap">{snap.caption}</span>
                <button
                  type="button"
                  className="snapshot-del-btn"
                  onClick={() => onRemoveSnapshot(snap.id)}
                  aria-label={
                    lang === 'zh'
                      ? `删除第 ${snapIdx + 1} 张战术板截图 ${snap.caption}`
                      : `Remove snapshot #${snapIdx + 1} ${snap.caption}`
                  }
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
