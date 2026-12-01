# Strata9 技术架构说明书（v2.x 完整版）

## 1. 技术栈与设计原则

- **前端运行时**：React 18 + TypeScript（严格模式）+ Vite 5 + 原生 HTML5 Canvas 2D（双层独立画布：底层 60fps 遥测与控图渲染，顶层像素对齐白板与测距标尺）。
- **流式解压**：`fzstd`（纯 JS/TS，浏览器与 Node 测试环境共用同一套解码代码，无需后端数据库即可在数百毫秒内解包 20MB+ 的 `.jsonl.zst` 职业赛事件流）。
- **测试体系**：Vitest（13 个测试套件，45+ 项确定性断言），覆盖真实 GRID 解包、Riot 官方 PNG 透明通道行走性校验、LOS 墙体截断、Category 1 道具与狙击分析、战争迷雾零泄露、控图场及跨场次聚合。
- **工程化与 IDE 集成**：仓库内置去隐私化的 JetBrains WebStorm 项目配置（`.idea/strata9-valorant.iml`、`modules.xml`、`vcs.xml` 及 3 组共享运行配置 `Dev_Server`、`Vitest_Suite`、`Verify_License`）。

---

## 2. 数据流与许可隔离架构

```text
[同级目录 stl-hackathon-2026-grid-starter] (绝不入库)
        │  本地 Vite 只读桥接 (/api/grid/catalog, /match, /aggregate)
        ▼
[realGridParser.ts] ── fzstd 流式解包 + 局部 seriesState 增量合并 + ! 回滚处理
        │                  + 3D Ability Supplement 挂接 (含 gap_exceeded 降级)
        ▼
[matchAggregator.ts] ── 可选：多场同图系列赛回合连续重编与视角对齐
        │
        ▼
  统一 MatchSeries 模型
   ├── scouting.ts          → Top 3 If/Then 赛前硬规则 + Jump to Proof
   ├── utilityIntel.ts      → Placeables 优先聚类 + 3D 落点射线 + COUNTER/SELF-FIX
   ├── operatorProfiler.ts  → Operator/Odin 持有率 + 0-20s/20-40s/40s+ 激进/稳健画像
   ├── turningPoints.ts     → 实时胜率曲线 + KEY SWINGS 转折检测
   ├── losEngine.ts         → 256×256 PNG Alpha 掩码、墙体蓝图轮廓、LOS 射线与测距
   ├── tacticalStructure.ts → 交叉火力几何、补枪间距、单挂光环、局部多打少与转点 ETA
   ├── fogAndResources.ts   → 视角迷雾判定、LKP 残影、双方技能预算与大招球统计
   └── territoryEngine.ts   → 64×64 可行走通道控图权与交锋前线热力场
```

### 2.1 GRID 数据边界与合规守卫
- `.gitignore` 显式屏蔽 `*.zst`、`*.jsonl`、`*.parquet`、`*.sqlite`、`*.duckdb`、`stl-hackathon-2026-grid-starter/`。
- `npm run verify:license` 扫描 `git ls-files`，若发现任何受限遥测文件立即返回非零退出码阻断提交。
- 无本地数据时（如 GitHub Pages 静态部署），系统无缝回退至 `src/engine/sampleData.ts`（100% 合成、经官方地图通道校验零穿墙、含完整 3D 投掷射线/Placeables/Operator/Odin/大招球/假拆事件），并支持用户在浏览器的「真实赛库」弹窗直接拖入自己的 `.jsonl.zst` 文件本地解析。

---

## 3. 核心算法与关键不变式

### 3.1 Riot 官方小地图坐标投影与行走性掩码
采用官方公式将 Riot Unreal Units（`100 UU = 1m`）映射到 `[0, 1]` 归一化小地图空间：
- `u = worldY * xMultiplier + xScalarToAdd`
- `v = worldX * yMultiplier + yScalarToAdd`

在浏览器端载入 `public/maps/<mapId>.png` 后，`buildWalkabilityMaskFromImage` 生成 `256×256` 二值可行走掩码（`alpha > 20` 视为可行走通道），并由 `buildWallContourCanvas` 提取单像素墙体边缘蓝图轮廓用于战情室底图增强。

### 3.2 墙体与烟雾双遮挡 LOS 射线
`castLosCone` 与 `castSingleLosRay` 在 `256×256` 掩码上做步进光线投射，同时检测生效中的烟雾圆（`SmokeOccluder`）。由此支撑三项能力：
1. 选手朝向视野锥不再穿墙或穿烟；
2. 主教练战争迷雾（`C9 POV / OPP POV`）基于真实墙体/烟雾遮挡、友方探测扫描、近期枪声与近距奔跑声判定敌方是否可见，并屏蔽迷雾内未暴露单位的战术光环防止信息泄露；
3. 狙击手射线束在墙角精准截断，直观展示 Operator 实际架住的走廊长度。

### 3.3 多场次跨系列赛聚合（`matchAggregator.ts`）
给定同一张地图的多个 `MatchSeries`（如 Sentinels vs Cloud9 + G2 Esports vs Cloud9 两场 Ascent）：
- 自动统一以 Cloud9 为主视角方向；
- 将回合号按顺序连续重编（`1..N`），合并比分与元数据；
- 保留每回合原始 3D 技能补全信息，使 `Util`、`Op` 和 `Scout` 无需任何分支逻辑即可直接产出跨系列赛大样本统计。

### 3.4 像素级双画布坐标共享（`mapViewport.ts`）
底层回放画布与顶层白板/标尺画布共享同一个居中正方形视口计算函数 `computeMapViewport(cssW, cssH)`，确保任意窗口比例下鼠标拖拽绘制的箭头、烟雾圈、危险区和测距线落点误差 `< 1px`，合成导出 PNG 快照严丝合缝。

---

## 4. 已知边界与后续可扩展方向

- **1Hz vs 5Hz 采样精度差异**：VCT Americas 2025 原始流为 `1Hz`，Game Changers（如 `2972883`）与 Masters Toronto 为 `5Hz`。插值引擎已通过线性位置插值 + 最短弧角插值在 60fps 下保持顺滑，但 `1Hz` 赛局中极短的瞬时急停仍受限于原始采样间隔。
- **跨地图全局选手档案**：当前跨场次聚合按单张地图聚合（保证空间坐标可叠加），后续可增加选手级跨地图经济/狙击习惯汇总表。
- **团队协同标注**：当前复盘打点与白板快照保存在浏览器会话并支持一键导出 Markdown，若接入云端存储可扩展为多人教练组实时协作复盘室。
