import React, { useMemo, useState } from 'react';
import type { GridCatalogItem, MapId } from '../types/telemetry';

interface MatchLibraryModalProps {
  open: boolean;
  lang: 'en' | 'zh';
  catalogAvailable: boolean;
  totalCatalogSeries: number;
  localMatches: GridCatalogItem[];
  activeMatchId: string;
  loadingMatchKey: string | null;
  onClose: () => void;
  onSelectLocalGridMatch: (item: GridCatalogItem) => void;
  onAggregateLocalGridMatches?: (items: GridCatalogItem[], map: MapId) => void;
  onSelectBuiltinMap: (map: 'ascent' | 'haven') => void;
  onUploadGridFiles: (feedFile: File, supplementFile: File | null, gameNumber: number) => void;
}

export const MatchLibraryModal: React.FC<MatchLibraryModalProps> = ({
  open,
  lang,
  catalogAvailable,
  totalCatalogSeries,
  localMatches,
  activeMatchId,
  loadingMatchKey,
  onClose,
  onSelectLocalGridMatch,
  onAggregateLocalGridMatches,
  onSelectBuiltinMap,
  onUploadGridFiles,
}) => {
  const [filterTeam, setFilterTeam] = useState<'all' | 'c9' | 'gc'>('all');
  const [filterMap, setFilterMap] = useState<string>('all');
  const [feedFile, setFeedFile] = useState<File | null>(null);
  const [supFile, setSupFile] = useState<File | null>(null);
  const [uploadGameNumber, setUploadGameNumber] = useState(1);

  const uniqueMaps = useMemo(() => {
    const set = new Set<MapId>();
    localMatches.forEach((m) => set.add(m.map));
    return Array.from(set).sort();
  }, [localMatches]);

  const aggregatableGroups = useMemo(() => {
    const byMap = new Map<MapId, GridCatalogItem[]>();
    for (const m of localMatches) {
      const arr = byMap.get(m.map) ?? [];
      arr.push(m);
      byMap.set(m.map, arr);
    }
    return Array.from(byMap.entries())
      .filter(([, arr]) => arr.length >= 2)
      .map(([map, items]) => ({
        map,
        items,
        totalRoundsApprox: items.reduce((acc, it) => acc + it.team1Score + it.team2Score, 0),
      }));
  }, [localMatches]);

  const filteredMatches = useMemo(() => {
    return localMatches.filter((m) => {
      if (filterTeam === 'c9' && !m.isCloud9) return false;
      if (filterTeam === 'gc' && !m.isGameChangers) return false;
      if (filterMap !== 'all' && m.map !== filterMap) return false;
      return true;
    });
  }, [localMatches, filterTeam, filterMap]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="modal-title-row">
              <span className="modal-title">
                {lang === 'zh' ? 'GRID 职业赛遥测库 · 教练复盘入口' : 'GRID Pro Match Library · Coach Film Room'}
              </span>
              {catalogAvailable && (
                <span className="grid-live-pill">
                  REAL GRID · {localMatches.length} {lang === 'zh' ? '张本地职业图' : 'local maps'} / {totalCatalogSeries} {lang === 'zh' ? '场总索引' : 'series index'}
                </span>
              )}
            </div>
            <p className="modal-sub">
              {lang === 'zh'
                ? '直接流式读取本地 stl-hackathon-2026-grid-starter 中的 .jsonl.zst 官方遥测与技能朝向补丁，或浏览器本地拖入任意 GRID 比赛文件。'
                : 'Streams official .jsonl.zst GRID feeds + 3D Ability Supplements directly from local STL_DATA_DIR, or load any .jsonl.zst file locally in-browser.'}
            </p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {/* Section 1: Local Official GRID Matches */}
        <div className="modal-section">
          <div className="modal-section-head">
            <span className="modal-section-title">
              {lang === 'zh' ? '1. 官方 GRID 真实职业赛（本地直连）' : '1. Official GRID Pro Matches (Local STL_DATA_DIR)'}
            </span>
            {catalogAvailable && (
              <div className="modal-filters">
                <button
                  type="button"
                  className={`filter-chip ${filterTeam === 'all' ? 'active' : ''}`}
                  onClick={() => setFilterTeam('all')}
                >
                  {lang === 'zh' ? '全部' : 'All'}
                </button>
                <button
                  type="button"
                  className={`filter-chip ${filterTeam === 'c9' ? 'active' : ''}`}
                  onClick={() => setFilterTeam('c9')}
                >
                  Cloud9
                </button>
                <button
                  type="button"
                  className={`filter-chip ${filterTeam === 'gc' ? 'active' : ''}`}
                  onClick={() => setFilterTeam('gc')}
                >
                  Game Changers (5Hz)
                </button>
                <select
                  className="modal-select"
                  value={filterMap}
                  onChange={(e) => setFilterMap(e.target.value)}
                >
                  <option value="all">{lang === 'zh' ? '全部地图' : 'All Maps'}</option>
                  {uniqueMaps.map((m) => (
                    <option key={m} value={m}>
                      {m.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {catalogAvailable ? (
            <>
              {onAggregateLocalGridMatches && aggregatableGroups.length > 0 && (
                <div className="agg-strip">
                  <span className="agg-strip-label">
                    {lang === 'zh' ? '跨场多局大样本聚合：' : 'Multi-Series Aggregation:'}
                  </span>
                  {aggregatableGroups.map((grp) => (
                    <button
                      key={`agg-${grp.map}`}
                      type="button"
                      className="agg-pack-btn"
                      disabled={loadingMatchKey !== null}
                      onClick={() => onAggregateLocalGridMatches(grp.items, grp.map)}
                    >
                      ⚡ {grp.map.toUpperCase()} ({grp.items.length}{' '}
                      {lang === 'zh' ? '场' : 'matches'} · {grp.totalRoundsApprox}R)
                    </button>
                  ))}
                </div>
              )}

              <div className="match-grid">
              {filteredMatches.map((item) => {
                const key = `${item.seriesId}:${item.gameNumber}`;
                const matchId = `grid-${item.seriesId}-g${item.gameNumber}`;
                const isActive = activeMatchId === matchId;
                const isLoading = loadingMatchKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    className={`match-card ${isActive ? 'active' : ''}`}
                    disabled={loadingMatchKey !== null}
                    onClick={() => onSelectLocalGridMatch(item)}
                  >
                    <div className="match-card-top">
                      <span className="match-map-pill">{item.map.toUpperCase()}</span>
                      <span className="match-hz-pill">{item.sampleRateHz}Hz</span>
                      {item.hasAbilitySupplement && (
                        <span className="match-sup-pill">3D AIM SUP</span>
                      )}
                      {item.isGameChangers && <span className="match-gc-pill">GC</span>}
                    </div>
                    <div className="match-card-teams">
                      <span>{item.team1Name}</span>
                      <span className="match-card-score mono">
                        {item.team1Score} : {item.team2Score}
                      </span>
                      <span>{item.team2Name}</span>
                    </div>
                    <div className="match-card-meta">
                      <span>
                        {item.event} · {item.stage}
                      </span>
                      <span className="mono">
                        {isLoading
                          ? lang === 'zh'
                            ? '解码中…'
                            : 'Decoding…'
                          : `#${item.seriesId} · G${item.gameNumber} · ${item.date}`}
                      </span>
                    </div>
                  </button>
                );
              })}
              </div>
            </>
          ) : (
            <div className="modal-notice">
              {lang === 'zh'
                ? '当前为纯静态网页环境（GitHub Pages）。遵循 GRID 数据许可，原始比赛文件不随仓库分发——请使用下方“浏览器本地拖入”加载你本机 stl-hackathon-2026-grid-starter 中的任意 .jsonl.zst 文件，或使用下方免配置演示局。'
                : 'Static web hosting detected. Per GRID hackathon license, raw feeds are not bundled publicly — load any local .jsonl.zst file from your stl-hackathon-2026-grid-starter clone below, or launch the zero-setup preview.'}
            </div>
          )}
        </div>

        {/* Section 2: Browser Client-Side .jsonl.zst Loader */}
        <div className="modal-section">
          <div className="modal-section-head">
            <span className="modal-section-title">
              {lang === 'zh'
                ? '2. 浏览器本地直读 .jsonl.zst（无需后端，支持配套技能补丁）'
                : '2. Browser-Native .jsonl.zst Import (Client-Side fzstd, Zero Upload)'}
            </span>
          </div>
          <div className="upload-row">
            <label className="upload-box">
              <span className="upload-label">
                {lang === 'zh' ? '主赛事流 (events_*_grid.jsonl.zst / .jsonl)' : 'Series Feed (events_*_grid.jsonl.zst / .jsonl)'}
              </span>
              <input
                type="file"
                accept=".zst,.jsonl,.json,.txt"
                style={{ display: 'none' }}
                onChange={(e) => setFeedFile(e.target.files?.[0] ?? null)}
              />
              <span className="upload-pick-btn">
                {lang === 'zh' ? '选择比赛文件 (.zst / .jsonl)' : 'Choose feed file (.zst / .jsonl)'}
              </span>
              <span className="upload-filename mono">
                {feedFile ? feedFile.name : lang === 'zh' ? '未选择文件' : 'No file selected'}
              </span>
            </label>

            <label className="upload-box">
              <span className="upload-label">
                {lang === 'zh' ? '可选：技能补丁 ({seriesId}.jsonl.zst)' : 'Optional: Ability Supplement ({seriesId}.jsonl.zst)'}
              </span>
              <input
                type="file"
                accept=".zst,.jsonl"
                style={{ display: 'none' }}
                onChange={(e) => setSupFile(e.target.files?.[0] ?? null)}
              />
              <span className="upload-pick-btn">
                {lang === 'zh' ? '选择技能补丁 (.zst)' : 'Choose supplement (.zst)'}
              </span>
              <span className="upload-filename mono">
                {supFile ? supFile.name : lang === 'zh' ? '可选（开启 3D 朝向与落点推算）' : 'Optional (enables 3D aim + landing inference)'}
              </span>
            </label>

            <div className="upload-actions">
              <label className="game-num-label">
                <span>{lang === 'zh' ? '第几图' : 'Game #'}</span>
                <select
                  className="modal-select"
                  value={uploadGameNumber}
                  onChange={(e) => setUploadGameNumber(Number(e.target.value))}
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      Map {n}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="upload-submit-btn"
                disabled={!feedFile}
                onClick={() => {
                  if (feedFile) {
                    onUploadGridFiles(feedFile, supFile, uploadGameNumber);
                  }
                }}
              >
                {lang === 'zh' ? '解码并进入复盘' : 'Decode & Review'}
              </button>
            </div>
          </div>
        </div>

        {/* Section 3: Zero-Setup License-Clean Demo Previews */}
        <div className="modal-section modal-section-compact">
          <span className="modal-section-title">
            {lang === 'zh' ? '3. 免数据快速预览（静态合规示例）' : '3. Built-in Zero-Setup Preview (License-Clean)'}
          </span>
          <div className="builtin-row">
            <button
              type="button"
              className="builtin-btn"
              onClick={() => {
                onSelectBuiltinMap('ascent');
                onClose();
              }}
            >
              Ascent Preview (8R)
            </button>
            <button
              type="button"
              className="builtin-btn"
              onClick={() => {
                onSelectBuiltinMap('haven');
                onClose();
              }}
            >
              Haven Preview (6R)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
