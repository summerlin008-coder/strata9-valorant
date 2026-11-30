# Strata9 技术方案与架构设计（v0.1）

## 架构取舍：为什么用纯前端 TypeScript + Canvas 2D

做电竞战术复盘，最影响手感的是两件事：**拖动时间轴有没有延迟**、**评委打开链接能不能 1 秒看到真东西**。如果套一层重后端，不仅部署成本高，每次拉取回放帧还得等网络往返。

Strata9 采用 **Vite + React + TypeScript + 原生 HTML5 Canvas 2D**（零后端，静态构建直出 GitHub Pages），同时在仓库里保留规范的 JetBrains WebStorm 项目配置（`.idea/` 忽略个人缓存、保留共享运行配置或明确使用 JetBrains IDE 工作流），把所有重算留在浏览器本地内存完成，单场 12–24 回合的 GRID 遥测解析控制在 **20ms 内**，画布渲染锁定 **60fps**。

---

## 模块划分

```text
strata9-valorant/
├── docs/
│   ├── zh/                   # 中文版调研、PRD、技术方案与迭代记录
│   └── en/                   # 英文版提交文档
├── src/
│   ├── types/telemetry.ts    # GRID 规范化的核心类型（Series, Round, Frame, PlayerSample, AbilityEvent, KillEvent）
│   ├── engine/
│   │   ├── gridParser.ts     # 兼容 GRID VALORANT JSONL 与 JSON 的容错解析器（含单测）
│   │   ├── scouting.ts       # If/Then 规则挖掘引擎、站点分布、经济胜率、热力图聚合（含单测）
│   │   └── sampleData.ts     # 高仿真 Ascent & Haven 职业对局遥测（Cloud9 vs Rival）
│   ├── maps/
│   │   └── mapGeometry.ts    # 结构化 VALORANT 战术地图矢量几何（Ascent / Haven 墙体、包点 A/B/C、中路标注）
│   ├── components/
│   │   ├── TacticalMapCanvas.tsx  # 60fps 战术地图回放 + 平滑插值 + 视野锥 + 热力图层 + 同帧白板叠层
│   │   ├── TimelineScrubber.tsx   # 回合播放控制、倍速（0.5x/1x/2x）、事件锚点条
│   │   ├── ScoutingPanel.tsx      # Top 3 If/Then 侦察规则卡片 + 一键 Jump to Proof
│   │   ├── AnalyticsPanel.tsx     # 站点占比、经济胜率、技能时间直方图
│   │   └── BriefModal.tsx         # 赛前 3 规则简报视图（含白板快照导出）
│   └── App.tsx
```

---

## 关键技术细节

### 1. GRID JSONL 容错解析（`src/engine/gridParser.ts`）
- 逐行解析 JSONL，兼容常见 GRID 事件结构（`series-started`、`round-started`、`player-position`、`player-used-ability`、`player-killed-player`、`spike-planted`、`spike-defused`、`round-ended`），同时也支持标准化的简化 JSON 回放包导入。
- 对坐标进行归一化映射（世界坐标 → `[0, 1] × [0, 1]` 战术平面坐标），保证不同地图比例尺下渲染不错位；遇到损坏行安全跳过并汇报解析摘要，不崩页面。

### 2. 60fps 帧插值与双层 Canvas 架构（`TacticalMapCanvas.tsx`）
- **底层（Replay Layer）**：利用 `requestAnimationFrame` 在相邻两个遥测采样点（如 200ms 间隔）之间做线性位置插值与最短角度插值（处理 `-π` 到 `π` 跨界翻转，避免选手视野扇形乱转）。
- **顶层（Whiteboard Layer）**：独立透明 Canvas 叠在回放层上方。画笔/箭头/烟雾圈使用 **Bresenham 连续插值**，且本地状态与快照解耦，彻底杜绝松手白屏闪烁；导出战术卡时将两层合成单张高清 PNG。

### 3. If/Then 规则挖掘算法（`src/engine/scouting.ts`）
纯确定性规则引擎（零外部大模型 Key，零幻觉）：
- **默认控图倾向**：统计进攻方前 25 秒在 A/Mid/B 区域的平均人数与首次接触点，超过阈值（如 ≥65%）自动生成规则并附上全部命中回合 ID。
- **前期技能套餐（Early Utility Tells）**：检测开局 15 秒内同一区域反复出现的技能组合（如 Smoke + Recon/Flash），输出平均出手秒数与命中率。
- **经济/强起习惯**：按 Pistol / Eco / Force / Full Buy 分桶计算胜率与高发进攻点，抓出对手强起局的赌点/前压倾向。
- **排序与去噪**：按 `置信度 × 样本权重 × 战术影响系数` 排序，默认只高亮 Top 3 规则（其余折叠为“全部发现”），贴合教练“每图只给选手 3 条硬规则”的真实习惯。

### 4. 测试与自我验收红线
- **单元测试（Vitest）**：覆盖 `gridParser`（正常流、缺失字段、异常行容错）、`scouting`（If/Then 规则命中率、站点分布、经济分桶、空数据兜底）、角度插值边界测试。
- **实机视觉验收**：每个版本完成后本地拉起预览，在桌面端（1280×800）逐项检查画布清晰度、播放流畅度、Jump to Proof 精准跳转、白板连贯划线与零控制台报错，通过后再打 Git Tag 存档进入下一轮。
