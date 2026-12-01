import React from 'react';

interface ShortcutsModalProps {
  open: boolean;
  lang: 'en' | 'zh';
  onClose: () => void;
}

interface ShortcutRow {
  keys: string[];
  en: string;
  zh: string;
}

const PLAYBACK_SHORTCUTS: ShortcutRow[] = [
  { keys: ['Space'], en: 'Play / Pause round replay', zh: '播放 / 暂停回合回放' },
  { keys: ['←', '→'], en: 'Step backward / forward 1.0s', zh: '后退 / 前进 1.0 秒' },
  { keys: ['Shift', '←/→'], en: 'Jump backward / forward 5.0s', zh: '快退 / 快进 5.0 秒' },
  { keys: ['[', ']'], en: 'Previous / Next round', zh: '切换上一回合 / 下一回合' },
];

const FILMROOM_SHORTCUTS: ShortcutRow[] = [
  { keys: ['B'], en: 'Interrupt & drop Coach Bookmark + frame snapshot', zh: '暂停并在当前毫秒添加主教练复盘打点 + 快照' },
  { keys: ['F'], en: 'Cycle Fog-of-War POV (ALL → C9 POV → OPP POV)', zh: '切换战争迷雾视角（全图 → C9 视角 → 对手视角）' },
  { keys: ['G'], en: 'Toggle Live Territory Control wash', zh: '开关实时通道控图权与交锋前线' },
  { keys: ['T'], en: 'Toggle Tactical Layer (Crossfires, Trade Pairs, Lurks)', zh: '开关战术结构层（交叉火力、补枪距、单挂牵制）' },
  { keys: ['R'], en: 'Toggle Distance & Rotate-Time Ruler', zh: '开关真实米数与转点耗时测距标尺' },
  { keys: ['W'], en: 'Toggle Same-Frame Coach Whiteboard', zh: '开关同帧主教练战术白板' },
  { keys: ['?'], en: 'Open / Close this Keyboard Shortcuts reference', zh: '打开 / 关闭快捷键面板' },
  { keys: ['Esc'], en: 'Close modal or Bookmark composer', zh: '关闭浮窗或打点输入框' },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, lang, onClose }) => {
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="shortcuts-modal" onClick={(e) => e.stopPropagation()}>
        <div className="shortcuts-modal-header">
          <div>
            <h3>
              {lang === 'zh'
                ? '快速上手与复盘室快捷键'
                : 'Quick-Start Guide & Film-Room Shortcuts'}
            </h3>
            <p className="muted-text">
              {lang === 'zh'
                ? '3 步上手 Strata9：先看清对局，再看透习惯，最后出反制简报'
                : '3-step workflow: watch clean film, pull Category 1 scouting intel, export counter-briefs'}
            </p>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label={lang === 'zh' ? '关闭' : 'Close'}
          >
            ✕
          </button>
        </div>

        <div className="quickstart-steps">
          <div className="qs-card">
            <span className="qs-num mono">01</span>
            <div className="qs-body">
              <strong>{lang === 'zh' ? '看懂单回合与角色' : 'Read the Round & Roles'}</strong>
              <span>
                {lang === 'zh'
                  ? '点 ★ 高能局 直达精彩长枪对抗；点击地图或列表任意选手可追踪 15s 轨迹，按 F 体验战争迷雾。'
                  : 'Click ★ Top Drama for full-buy duels; click any player to spotlight their 15s trail; press F for Fog-of-War.'}
              </span>
            </div>
          </div>
          <div className="qs-card">
            <span className="qs-num mono">02</span>
            <div className="qs-body">
              <strong>{lang === 'zh' ? '抓道具与狙击习惯' : 'Scout Util & Operator'}</strong>
              <span>
                {lang === 'zh'
                  ? '切右侧 道具 / 狙击 / 侦察 标签，看 3D 落点射线与 0–20s 架枪习惯，点 Jump to Proof 秒核验。'
                  : 'Open Util, Op & Scout tabs for 3D landing rays, 0–20s sniper splits & 1-click Jump to Proof.'}
              </span>
            </div>
          </div>
          <div className="qs-card">
            <span className="qs-num mono">03</span>
            <div className="qs-body">
              <strong>{lang === 'zh' ? '画反制并导出简报' : 'Sketch & Export Dossier'}</strong>
              <span>
                {lang === 'zh'
                  ? '按 W 在同帧画反制箭头与烟雾，按 B 打点批注，切到 简报 一键导出 Markdown。'
                  : 'Press W to sketch counter-strats on the live frame, B to drop timestamped bookmarks, export .md in Brief.'}
              </span>
            </div>
          </div>
        </div>

        <div className="shortcuts-section">
          <div className="shortcuts-section-title">
            {lang === 'zh' ? '时间轴与回合控制' : 'PLAYBACK & ROUND NAVIGATION'}
          </div>
          <div className="shortcuts-grid">
            {PLAYBACK_SHORTCUTS.map((row, i) => (
              <div key={i} className="shortcut-row">
                <span className="shortcut-keys">
                  {row.keys.map((k, ki) => (
                    <kbd key={ki} className="kbd-cap mono">
                      {k}
                    </kbd>
                  ))}
                </span>
                <span className="shortcut-desc">{lang === 'zh' ? row.zh : row.en}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="shortcuts-section">
          <div className="shortcuts-section-title">
            {lang === 'zh' ? '战情图层与主教练复盘室' : 'TACTICAL LAYERS & COACH FILM ROOM'}
          </div>
          <div className="shortcuts-grid">
            {FILMROOM_SHORTCUTS.map((row, i) => (
              <div key={i} className="shortcut-row">
                <span className="shortcut-keys">
                  {row.keys.map((k, ki) => (
                    <kbd key={ki} className="kbd-cap mono">
                      {k}
                    </kbd>
                  ))}
                </span>
                <span className="shortcut-desc">{lang === 'zh' ? row.zh : row.en}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
