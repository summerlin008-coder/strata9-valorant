# Strata9 迭代日志（Changelog）

## v0.1 — 行业调研、竞品拆解与双语方案存档
- 调研 Cloud9 / VCT 一线 VALORANT 教练组备战流程，锁定真实痛点：数据过剩与“赛前每张图只给选手 3 条硬规则”之间的压缩断层。
- 拆解三大竞品（RIB.gg / ValoPlant / VLR.gg），确立核心差异化：**GRID 2D 空间回放 + 自动 If/Then 侦察规则 + 同帧教练白板** 三合一。
- 输出中英双语需求说明书与技术架构方案（`docs/zh/`、`docs/en/`）。
- **下一轮（v0.2）改动点**：搭建工程与单元测试基础，落定 GRID JSONL 容错解析器、Ascent/Haven 职业赛遥测数据、结构化矢量地图与 60fps 线性+最短弧插值 2D 回放舞台。

## v0.2 — GRID 解析引擎、矢量地图与 60fps 2D 战术回放（已验收存档）
- 实现 GRID JSONL/JSON 容错解析器与线性+最短弧角度插值引擎（`gridParser.test.ts` 8/8 通过）。
- 内置 Ascent（8 回合）与 Haven（6 回合）两场模拟职业对抗赛，内置真实 A-Main 道具习惯与 B-Main 强起/经济局节奏。
- 完成 `1280×800` 单屏实机验收：0 控制台报错，播放/倍速/拖拽/切换地图与击杀日志定位全部正常。
- **本轮自检抓出的 4 处细节问题（带入 v0.3 一并修完）**：
  1. 右下角击杀日志出现刺眼白色默认滚动条，破坏暗色战术感；
  2. 选手扎堆或烟雾重叠时，人名标签与倒计时数字会互相压字；
  3. 击杀日志自动滚动时顶部第一行容易被切掉半行；
  4. 地图区域名与选手视野锥对比度偏低，部分结构块缺少标牌。
- **下一轮（v0.3）核心增量**：修净上述 4 处视觉瑕疵，并上线核心差异化能力——**同帧教练白板（画箭头/烟雾圈/危险区 + 合成快照）、Top 3 If/Then 自动侦察引擎（含一键 Jump to Proof）、空间热力图层与赛前 3 规则简报卡**。

## v0.3 — 同帧教练白板、Top 3 If/Then 侦察引擎、空间热力图与双语切换（已验收存档）
- 修净 v0.2 自检发现的 4 处细节：全部滚动条改为暗色细条、补全 Ascent/Haven 区域标牌、提亮视野锥与中轴瞄准线、增加扎堆人名防重叠偏移与日志滚动留白。
- 上线核心差异化能力：
  - **If/Then 确定性侦察引擎**（`scouting.test.ts` 5/5 通过，全量 13/13 PASS），自动提炼 Top 3 赛前硬规则并支持一键 **Jump to Proof**（切回合 + 定位秒数 + 金色证据圈高亮）；
  - **同帧教练白板**（Arrow / Pen / Smoke / Zone + 4 色 + Undo/Clear + 合成双层画布 PNG 快照一键 Pin 到简报）；
  - **空间热力图**（Duels / 30s Default / Utility）+ **4 标签页右栏**（Scout / Live / Analytics / Brief）+ 顶部 **`EN / 中文` 切换**。
- **本轮实机自检抓出的 2 处精修点（带入 v0.4 彻底解决）**：
  1. 白板画布坐标换算按整幅宽画布而非居中正方形地图区域计算，导致画出来的箭头和烟雾圈相对鼠标横向偏左约 23%；
  2. 开启白板后悬浮工具条折成两行，贴近地图顶部 `DEF SPAWN` 区域。
- **下一轮（v0.4）核心改动**：彻底修准白板指针像素级对齐、把工具条收纳为画布上方的独立单行工具栏、补上可一键启停的 **5 步自动引导演示（Auto Tour）** 与开源发布配置（MIT License / GitHub Pages）。

## v0.4 & v1.0 — 像素级白板校准、单行工具栏、自动导览与正式发布（已终检验收）
- 抽取共享坐标模块 `mapViewport.ts` 并补齐 4 项往返精度单测（全量 17/17 PASS），实机拖拽测试从 `MID TOP` 到 `A SITE` 落笔像素级精准，彻底消除 v0.3 的横向偏移。
- 将热力图与白板控件收纳为画布上方的独立单行工具栏，开启白板后 `DEF SPAWN` 完全无遮挡。
- 上线支持中英双语字幕的 **`▶ Auto Tour` 5 步自动引导演示**（60fps 实况回放 → 规则 #1 证据跳转+热力图 → 自动画反制箭头与反制烟 → 合成快照 Pin 到简报 → 数据分析面板），全程 0 报错。
- 补齐英文主 README、MIT License 与 GitHub Pages 自动部署工作流，正式打标 `v0.4` 与 `v1.0`。

## v1.1 — 接入 Riot 官方高清俯视地图与官方坐标换算（已验收存档）
- 拉取 Riot 官方 `ascent.png`（22 个官方点位）与 `haven.png`（21 个官方点位）高清俯视小地图，彻底替换掉此前的示意灰方框。
- 在 `mapGeometry.ts` 与 `gridParser.ts` 实现 Riot 官方世界坐标到小地图的精确转换（`worldToMinimap`，19/19 单测 PASS），地图朝向对齐游戏实况（防守出生点居左、进攻出生点居右）。
- **本轮实机自检抓出的核心问题（带入 v1.2 彻底根治）**：旧版走位坐标未按真实地图走廊重算，导致部分选手穿墙、出生点越界及 Tree 区域两人重叠。
- **下一轮（v1.2）核心改动**：用官方地图 PNG 透明通道做 **A\* 走廊寻路与像素级防穿墙单测校验**，重写 Ascent（8 回合）与 Haven（6 回合）的真实 VCT 职业战术剧本（1-3-1 默认、A-Split 夹击、Mid 转 B、假打转点、回防 Retake），并加入实时战术阶段标识。

## v1.2 — 像素级防穿墙走廊寻路与 14 个 VCT 职业战术剧本
- 基于 Riot 官方 `ascent.png` / `haven.png` 真实透明通道执行 A\* 走廊寻路，重写 Ascent（8 回合）与 Haven（6 回合）完整职业赛对局剧本，彻底告别“5 人扎堆往一条路走”的假走位：涵盖 **1-3-1 默认控图、单挂断后、A-Split 夹击、Mid 控图转 B、A-Main 道具假打转 B、经济局强冲、3v3 协同回防 Retake**。
- 新增 `src/engine/walkability.test.ts`（解码官方 PNG Alpha 通道逐点断言），数学验证全部 14 回合所有选手坐标与线段中点 **0 穿墙、0 出生点重叠**（全量 **21/21 单测 PASS**）。

## v1.3 — 广播级清晰度层与上线部署（已存档推送）
- 画布左上角新增 **实时战术阶段条**（动态展示回合剧本名与当前所处阶段 `DEFAULT / CONTROL / EXECUTE / POST_PLANT / RETAKE`，支持 `EN / 中文` 切换）。
- 画布底部停靠 **24px 紧凑双语图例条**（C9、OPP、视野锥、烟雾、闪光、探测、燃烧、爆能器），不遮挡地图，3 秒看懂全盘含义。
- 新增 **画布选手悬停卡片**（非白板模式下鼠标悬停任意选手，浮窗显示特工、角色定位、血量、主武器与带包状态）。
- 修复 `tsconfig.json` 测试文件排除项，`tsc -b && vite build` **0 报错**，正式打标 `v1.3` 并推送至 GitHub Pages 自动部署。

## v1.4 — 终极细节打磨（双人分离、证据卡片联动高亮、文案校准与导览精修）
- 新增渲染级双人防叠分离 `computeAliveTokenOffsets`（2 轮柔和排斥，最大偏移 12px），中路双人同行（如 `Vex` 与 `Lynx`）不再互相遮挡特工图标与名字。
- 点击 `Jump to Proof` 时同步激活右侧对应规则卡片的金色边框高亮，与画布上的金色证据圈形成一眼直达的视觉联动。
- 校准规则 #2（Opening Duel Aggression）阈值文案与证据回合时间戳，彻底消除数值出入。
- 调整 `▶ Auto Tour` 底部导览条至时间轴上方（不再遮挡 `R4–R6` 回合按钮），且重复启动导览自动替换而非堆叠重复简报快照。
- 全量 **21/21 单测 PASS**，`tsc -b && vite build` **0 报错**，正式打标 `v1.4` 推送至 GitHub Pages。


## v1.5 — 接入官方 GRID `.jsonl.zst` 真实比赛流、3D 技能补丁与 12 图比赛库（已实机验收存档）
- 对照 Devpost 官方赛题（Category 1: VALORANT Tactical Scouting, Utility Placement & Operator Profiler）与官方 `cloud9esports/stl-hackathon-2026-grid-starter` 数据规范，搭建纯前端/Node 共用的 `realGridParser.ts`：
  - 基于 `fzstd` 直接流式解码官方 `.jsonl.zst` 赛事流与 `val-ability-supplements/{seriesId}.jsonl.zst` 3D 朝向/速度补丁，严格处理部分状态合并、`!` 回滚撤销、`gap_exceeded` 质量回退与买枪期防线道具对齐；
  - 扩展 `maps_meta.json` 至全部 **12 张官方竞技地图**（Ascent、Haven、Pearl、Lotus、Icebox、Corrode、Sunset、Bind、Split、Abyss、Fracture、Breeze），实测 Sentinels vs Cloud9 全部真实坐标 100.0% 落在 Riot 地图可行走区域内。
- 在 Vite 开发/预览层新增本地只读桥接 `/api/grid/catalog` 与 `/api/grid/match`（直读同级 `STL_DATA_DIR`，配合 `.gitignore` 与 `npm run verify:license` 确保 **0 原始 GRID 数据入库**）；上线 **Match Library** 弹窗，支持一键切换 Sentinels vs Cloud9（Ascent 13–9）、Cloud9 vs 100 Thieves（Haven 13–9）、Cloud9 GC vs FlyQuest Red（Haven 9–13, **5Hz**）等真实职业赛，亦支持静态网页端浏览器本地直读 `.jsonl.zst`。
- 自检抓出并立即修净 22 回合横条撑宽 CSS Grid 导致的横向溢出问题（`minmax(0, 1fr)` + `min-width: 0`）、导览条压住图例条问题（抬升至 `bottom: 144px`）及原生文件按钮中英混排问题。
- 全量 **25/25 单测 PASS**（含 2 场真实官方 `.jsonl.zst` 端到端集成校验），`tsc -b && vite build` **0 报错**，`verify:license` 通过，`1280×800` 实机 0 控制台报错。
- **下一轮（v1.6）核心改动**：真实物理尺度与速度分级（静步/持枪跑/持刀跑 + 脚步声波环）、**基于地图透明掩码与烟雾的真实墙体遮挡视线锥（Wall-Occluded LOS Raycasting）**，以及可拖拽的 **真实米数与转点耗时标尺（Distance & Rotate-Time Ruler）**。


## v1.6 — 真实物理尺度、墙体/烟雾遮挡视线锥与转点测距标尺（已实机验收存档）
- 新增 `src/engine/losEngine.ts` 与 `src/engine/losEngine.test.ts`（全量 **29/29 单测 PASS**）：
  - 基于官方 Riot 地图 PNG 透明通道实时生成 `256×256` 墙体掩码，对每位存活选手执行 **2D 墙体 + 烟雾双重遮挡视线光线投射（Wall-Occluded LOS Raycasting）**，视野锥严格止于墙角、门框与烟雾边缘，彻底告别穿墙假锥；
  - 持 **冥驹（Operator）** 选手自动启用长距狙击视野与金色虚线狙击瞄准线，一眼分辨狙击架点线；
  - 依据 VALORANT 真实物理速度（持刀 `6.75 m/s`、步枪 `5.40 m/s`、静步 `3.38 m/s`），对高速奔跑（`>= 4.0 m/s`）选手叠加淡化脚步声波环，悬停浮窗新增实时速度与静步/奔跑/架枪状态。
- 画布左下角新增常驻建筑级 **20 米物理比例尺（`20m · Knife 3.0s · Rifle 3.7s`）**；工具栏新增 **`Ruler / 测距标尺`**，支持在地图任意两点间拖拽，实时显示两点报点名、真实米数与持刀/步枪/静步转点耗时（实机验证 Ascent `A-Site → B-Site · 86m · Knife 12.7s · Rifle 15.9s · Walk 25.5s`）。
- 全量 **29/29 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过，`1280×800` 实机 **0 控制台报错**。
- **下一轮（v1.7）核心改动**：紧扣 Category 1 官方赛题核心 #1——上线 **道具落点与放置类技能情报引擎（Utility Placement & Placeable Ability Intelligence）**，按官方优先级分层（Placeable 陷阱/墙/炮台 → Recon → Smokes → Stall → Flashes），在地图上可视化 **施法点 → 3D 朝向投射射线 → 推算落点簇 + 样本比（如 `9/12 rounds (75%)`）**。


## v1.7 — Category 1 核心 #1：道具落点与放置类技能情报引擎（已实机验收存档）
- 严格对照 Cloud9 × JetBrains Category 1 官方评审清单，新增 `src/engine/utilityIntel.ts`、`src/engine/utilityIntel.test.ts` 与右栏 **`Util / 道具`** 情报面板：
  - **官方优先级分层**：将 **Placeable 放置类技能**（Vyse Shear/Arc Rose/Razorvine、Cypher Trapwire、Killjoy Alarmbot/Turret、Deadlock Barrier/Sonic Sensor）置于首位，随后为 Recon、Smokes、Stall、Flashes；
  - **3D 施法到落点推算叠加**：直接结合 GRID Ability Supplement 3D 朝向与施法坐标，在 Riot 地图上渲染 **施法空心环 → 3D 虚线投射向量 → 推算落点菱形与密度热力 + 防重叠聚类标牌**；
  - **对手侦察 ↔ Cloud9 自检一键切换**：实机验证 Sentinels DEF 放置类习惯（`Zellsis (Vyse) · Razorvine @ B-Main · 8/12R (67%) · 100% 3D AIM`）及 Cloud9 自检防线暴露（`Xeppaa (Vyse) · Shear @ Mid-Market · 9/10R (90%)`），每条卡片均附明确反制/自检修正建议与一键 `Jump Proof ↗`。
- 全量 **31/31 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过，`1280×800` 实机 **0 控制台报错**。
- **下一轮（v1.8）核心改动**：上线 Category 1 官方核心 #2——**冥驹与重武器倾向画像引擎（Operator & Odin Tendency Profiler）**，按时间窗口（`0–20s / 20–40s / 40s+`）统计持有率、主狙手、转手记录、**前压激进架点 vs 稳健架枪位**分类及地图狙击射线热图。


## v1.8 — Category 1 核心 #2：冥驹与奥丁倾向画像引擎（已实机验收存档）
- 严格对照 Cloud9 × JetBrains Category 1 官方评审示例，新增 `src/engine/operatorProfiler.ts`、`src/engine/operatorProfiler.test.ts` 与右栏 **`Op / 狙击`** 专页（6 标签单行无挤压：`Scout | Util | Op | Live | Data | Brief`）：
  - **持有率与转手追踪**：统计 Operator / Odin 出镜回合比、主狙手与击杀数、是否发生过队内转手（实机验证 Sentinels：`zekken (Jett) · OP · 4R · 4K` + `Zellsis (Vyse) · ODIN · 1R · 0K`，并支持切换 Cloud9 自检查看 OXY 下半场防守冥驹）；
  - **分时段前压激进率对比（`0–20s / 20–40s / 40s+`）**：基于真实地图防线纵深自动区分 **前压激进位（AGGRESSIVE）** 与 **深点稳健位（PASSIVE）**，条形图直观呈现 Sentinels 狙位从 `0–20s (69%)` 到 `20–40s (25%)` 的战术回缩节奏；
  - **地图狙击准星与墙体遮挡射线叠加**：点击任意狙击点位卡片或 `Jump Proof ↗`，画布隔离渲染该点位的准星标记、止于墙体的虚线狙击视野束与分时段占比标牌，并给出针对性 `ANTI-OP` 反狙方案。
- 全量 **33/33 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过，`1280×800` 实机 **0 控制台报错**。
- **下一轮（v1.9）核心改动**：上线 **关键转折与高潮片段引擎（Turning Points & Live Win-Probability Scrubber）**——为每回合计算实时胜率曲线（`WP%`），自动识别 **首杀破点、换人失衡/秒补枪、单挂绕后打断、下包转折、假拆博弈、残局 1vX 逆转** 等关键高峰时刻，在时间轴上方绘制胜率曲线与可一键直达的转折点标记。


## v1.9 — 关键转折自动识别、实时胜率曲线与双方现场指标（已实机验收存档）
- 新增 `src/engine/turningPoints.ts` 与 `src/engine/turningPoints.test.ts`（全量 **36/36 单测 PASS**）：
  - **实时胜率曲线（`WP%`）**：综合存活人数差、剩余总血量池、存活装备经济差与爆能器下包倒计时压力，在时间轴上方绘制 22px 广播级 SVG 胜率曲线（Cloud9 蓝区 / 对手红区，支持任意点点击定位）；
  - **关键转折与高潮片段自动检测（`KEY SWINGS`）**：每回合自动抓取最高杠杆的 3–5 个决胜节点（首杀破点 `FB`、秒补/未补枪、下包 `PLANT`、假拆心理博弈 `FAKE`、1vX 残局 `1v2/1v1`），点击任意标签即预留 0.6s 自动暂停并高亮转折区域（实机验证 Sentinels vs Cloud9 R1：`FB 0:28.4 +26% → PLANT A 0:38.4 +11% → 1v2 1:13.2 -12% → 1v1 1:17.7 +16% → FAKE 1:17.7`）；
  - **顶栏双方现场实时指标**：实时联动展示双方存活人数、总血量池、存活装备经济与下包后的爆能器剩余秒数（如 `1↑ · 74HP · $0.4k | 1 : 0 ◆ A 6.3s | $0.4k · 40HP · 1↑`）。
- 全量 **36/36 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过，`1280×800` 实机 **0 控制台报错、0 横纵向溢出**。
- **下一轮（v2.0）核心改动**：上线 **真实团战战术结构层（Crossfire 交叉火力犄角连线 / 阵型分布与单挂牵制识别 / 击杀距离与补枪链条）**，并同步消除顶部 `SPIKE A` 标牌与阶段条的细微贴边。


## v2.0 — 团战战术结构与兵术分析层（已实机验收存档 · 第 1/10 轮）
- 新增 `src/engine/tacticalStructure.ts` 与 `src/engine/tacticalStructure.test.ts`（全量 **39/39 单测 PASS**），把原本藏在移动圆点背后的真实职业战术逻辑直接摊在沙盘上：
  - **犄角/交叉火力（Crossfire Pairs）**：计算同队两人墙体遮挡视线的实际交汇点与夹角（`32°–148°`），画出半透明交叉火力杀伤区与夹角节点；
  - **补枪双人距（Trade Pairs）与补枪链条（Kill Trade Chains）**：用细虚线标出 `<= 12.5m` 协同补枪双人组，所有击杀连线中点直接标注真实交火米数与 `TRADED +Xs` / `UNTRADED` 纪律判定（实机验证 R8 `35.7m · TRADED +0.8s`）；
  - **单挂牵制（LURK）与孤点钉守（ANCHOR）**：自动识别距大部队 `>= 25m` 的侧翼单挂与单防核心，叠加外圈虚线光环与上方独立标识（实机修正了标识压在人名下的细节）；
  - **实时阵型与局部多打少诊断条**：画布下方停靠独立战况条，实时输出分路阵型（如 `ATK 0-2-2 · DEF 1-2-2`）、局部人数优势、最近转点支援耗时与单挂牵制结论，并同步修正顶部 `SPIKE A` 标牌位置避免贴近阶段条。
- 全量 **39/39 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过，`1280×800` 实机 **0 控制台报错**。
- **下一轮（v2.1 · 第 2/10 轮）核心改动**：上线 **主教练战争迷雾视角（`ALL / C9 POV / OPP POV`）与残影最后已知位置（`LKP ?`）**，叠加 **双方道具资源预算条与单人剩余技能点**，直观解释信息不对称与资源约束为何驱动每一波转点、佯攻与停顿。


## v2.1 — 主教练战争迷雾视角（`ALL / C9 POV / OPP POV`）、残影 LKP 与技能资源预算条（已实机验收存档 · 第 2/10 轮）
- 新增 `src/engine/fogAndResources.ts` 与 `src/engine/fogAndResources.test.ts`（全量 **42/42 单测 PASS**），彻底引入信息不对称与资源约束：
  - **主教练战争迷雾视角（`ALL | C9 POV | OPP POV`）**：切入任一方视角后，仅基于真实墙体与烟雾遮挡视线、探测扫描、交火枪声与近距奔跑声判定敌方是否可见；未侦测到的敌方退化为半透明虚线 **`? LKP (Xs)`** 最后已知残影或彻底隐没于战争迷雾（右上角同步标出 `OPP POV · 2/5 Spotted · 3 In Fog`），并严格屏蔽迷雾内未暴露单位的战术光环杜绝透视泄露；
  - **双方技能与资源预算条（`UTILITY & RESOURCE BUDGET`）**：在 `Live` 面板顶部实时追踪双方剩余技能数 / 总配额与已吃大招球数量（实机验证 R8 `0:18.0`：`Cloud9 7/21` vs `Sentinels 12/18`，一眼看懂进攻方已砸出 14 个技能撕开中路与 B-Main 防线）。
- 实机自检并顺手修净 `Sentinels` 队名截断（拓宽至 64px 完整展示）、迷雾中隐藏未侦测敌方 `LURK` 光环，以及顶边 `ANCHOR` 标牌贴边问题。
- 全量 **42/42 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过，`1280×800` 实机 **0 控制台报错**。
- **下一轮（v2.2 · 第 3/10 轮）核心改动**：上线 **实时地图控图权热力染层（Live Territory Control Wash）**，在可行走地图通道内逐格计算双方实时空间控制占比（`C9 % / Contested % / OPP %`），直观呈现控图扩张与收缩过程。


## v2.2 — 实时地图控图权与交锋前线热力染层（已实机验收存档 · 第 3/10 轮）
- 新增 `src/engine/territoryEngine.ts` 与 `src/engine/territoryEngine.test.ts`（全量 **44/44 单测 PASS**）：
  - 在 `64×64` 可行走通道掩码上结合存活位置、朝向视野加成与生效中道具封锁（烟/火/墙/探测），实时计算每一格空间的归属：**Cloud9 蓝区**、**对手红区** 与 **拉锯交锋前线（琥珀黄）**，严格裁剪在地图通道内部，墙体 0 溢出；
  - 顶栏工具条新增 **`Territory / 控图权`** 开关（默认开启），下方战况条同步展示双方实时控图占比（实机验证 R8 `0:15.0`：`C9 44% / OPP 40%`，其余 `16%` 为中路与 B 点门口交锋前线）。
- 全量 **44/44 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过，`1280×800` 实机 **0 控制台报错**。
- **下一轮（v2.3 · 第 4/10 轮）核心改动**：广播级战情地图质感升级——为 Riot 官方地图生成**墙体边界高亮轮廓层（Wall-Edge Blueprint Outline）**、包点斜线战术边界、大招球争夺点位实时渲染（含已被吃掉状态），补充 `Contested` 交锋图例并做一轮全局人名与图标去重排布。


## v2.3 — 广播级战情地图质感升级与大招球资源可视化（已实机验收存档 · 第 4/10 轮）
- 新增 `buildWallContourCanvas`（`src/engine/losEngine.ts`），基于官方 Riot 地图透明通道自动提取 `256×256` **墙体蓝图边缘高亮轮廓层**，叠加压暗高对比底图后，每条走廊、门框与掩体结构都具备电竞广播战情室级锐度。
- 包点区新增虚线战术下包外环；接入真实 GRID `orbCaptures` 大招球资源点（未拾取时脉动闪烁，拾取后前景弹出 `◆ +1 ULT · 选手名` 提示并同步写入击杀与事件流 `ORB` 项）；底部图例条单行补全 `Contested`（交锋前线）与 `Ult Orb`（大招球）色块，10 项图例无折行。
- 实机自检抓出并立即修净 `+1 ULT` 提示被选手图标遮挡以及新图例点尺寸偏小的问题。
- 全量 **44/44 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过，`1280×800` 实机 **0 控制台报错**。
- **下一轮（v2.4 · 第 5/10 轮）核心改动**：上线 **主教练中断打点与复盘本（Coach Film-Room Bookmarks）**——支持随时按 `B` 键或点 `Bookmark / 打点` 暂停当前毫秒，挂上战术标签（`过度转点 / 交叉火力破口 / 单挂价值 / 反狙时机 / 补枪失误 / 残局复盘`）并自动附带画布快照，统一沉淀至 `Brief` 复盘本且支持一键跳回与导出 Markdown 复盘报告。


## v2.4 — 主教练中断打点复盘本与 Markdown 简报导出（已实机验收存档 · 第 5/10 轮）
- 打通真正的主教练复盘闭环：播放中随时按 `B` 键或点击工具栏 **`+ 复盘打点`**，立即在当前毫秒暂停并呼出底部琥珀色复盘打点条，提供 6 类职业战术标签（`过度转点 / 交叉火力 / 单挂牵制 / 反狙时机 / 补枪间距 / 残局守包`）与教练批注输入框，保存时自动合成当前帧地图快照（含控图权、战术层与白板笔迹）。
- 升级 `BriefPanel.tsx` 为 **主教练复盘与赛前简报**，展示完整时间戳打点列表（含 WP%、比分、批注与缩略图，支持一键 `跳回此帧 ↗`）并新增 **`导出 .md`** 一键下载整场复盘简报文件；实机修净了 `Export .md` 按钮在 340px 侧栏右侧微贴边的问题，并同步验证了 `v2.3` 前景 `◆ +1 ULT · neT` 提示清晰可见。
- 全量 **44/44 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过，`1280×800` 实机 **0 控制台报错**。
- **下一轮（v2.5 · 第 6/10 轮）核心改动**：上线 **跨场次多局样本聚合引擎（Multi-Match Cross-Series Aggregation）** 与 **5Hz Cloud9 Game Changers 实战集**——支持把同一地图的多场官方 GRID 比赛合成为大样本侦察包（例如合并两场 Ascent 共 43 回合或两场 Haven 共 44 回合），让 `Util`、`Op` 和 `Scout` 的统计样本量从单局跃升至多系列赛级别。


## v2.5 — 跨场次多局样本聚合引擎与 5Hz Game Changers 实战集（已实机验收存档 · 第 6/10 轮）
- 新增 `src/engine/matchAggregator.ts` 与 `src/engine/matchAggregator.test.ts`（全量 **45/45 单测 PASS**），在 `vite.config.ts` 中新增本地只读 `/api/grid/aggregate` 聚合接口，并在 `MatchLibraryModal.tsx` 顶部增加 **`Multi-Series Aggregation` 一键跨场合集**（`⚡ ASCENT 2 matches · 43R`、`⚡ HAVEN 2 matches · 44R`、`⚡ PEARL`、`⚡ ICEBOX`、`⚡ LOTUS`）。
- 聚合逻辑严格按同张地图连续重编回合号、自动对齐 Cloud9 视角方向、累加跨系列赛比分与样本量：实机验证 43 回合 Ascent 合集（Sentinels + G2 Esports）下，**`Op` 面板直接产出跨队狙击画像**（`OPERATOR 12/43R (28%)`，同时覆盖 `BABYBAY / zekken / Zellsis`），**`Util` 面板产出 21 回合 97 次投掷、100% 3D 瞄准落点还原**。
- 实机自检并修净长标题（聚合多支对手队名）导致顶栏折行撑高的问题，锁定 `.top-bar` 单行 54px 高度与省略号截断。
- 全量 **45/45 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过，`1280×800` 实机 **0 控制台报错**。
- **下一轮（v2.6 · 第 7/10 轮）核心改动**：升级零依赖静态演示包（GitHub Pages 访客开箱即见完整 3D 道具落点射线、狙击手倾向、大招球争夺与拆包博弈），并重构 6 步双语 **`▶ Auto Tour`** 覆盖全部 `v2.x` 商业化功能链路。


## v2.6 — 商业级零依赖静态演示升级与 6 步全景导览（已实机验收存档 · 第 7/10 轮）
- 全面升级内置零许可风险演示数据（`src/engine/sampleData.ts`，100% 不含任何受限 GRID 原始文件），使 GitHub Pages 公开访客在无本地 `STL_DATA_DIR` 环境下也能完整体验所有 `v2.x` 商业级能力：
  - 为全部 14 回合（Ascent 8R + Haven 6R）自动补齐 **3D 投掷起点与落点射线（`castX/castY + inferredLanding`）**、**哨位开局部署物（Killjoy `Turret` / `Nanoswarm`、Cypher `Trapwire`）**、**Operator / Odin 重枪经济局配置**、**真实移速分档（`still / walk / run / knife`）**、**大招球争夺（`orbCaptures`）** 与 **假拆转真拆博弈（`defuseAttempts`）**。
- 将 **`▶ Auto Tour`** 升级为 **6 步双语全景商业导览**，直接运行在当前已加载对局上：实时控图与交叉火力 → 主教练战争迷雾（`OPP POV`）→ Category 1 道具 3D 落点 → Category 1 狙击/奥丁画像 → 同帧白板反制并钉选快照至复盘简报 → 数据总览。
- 实机自检并修净 `.brand-group > div` 意外拉伸 `S9` 图标的问题，以及 `Util` 面板默认侧改为 `ALL` 确保任何单半场样本立即可见部署物数据。
- 全量 **45/45 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过，`1280×800` 实机 **0 控制台报错**。
- **下一轮（v2.7 · 第 8/10 轮）核心改动**：上线 **完整复盘室快捷键体系与 `?` 快捷键浮窗**（`Space / ← → / Shift+← → / [ ] / B / F / T / G / R / W / ?`），并做全站 **`中文` 模式 100% 汉化终检**，清除每一处残留英文漏翻。


## v2.7 — 完整复盘室快捷键浮窗与全站 100% 中文汉化（已实机验收存档 · 第 8/10 轮）
- 新增 `src/components/ShortcutsModal.tsx` 与顶部 `?` 快捷键入口，接通全部 12 项职业教练拉片热键（输入焦点内自动避让）：
  - **播放与回合控制**：`Space`（播放/暂停）、`← / →`（±1.0s）、`Shift + ←/→`（±5.0s）、`[ / ]`（切换上一/下一回合）；
  - **战情图层与复盘室**：`B`（中断并复盘打点 + 快照）、`F`（循环战争迷雾视角 `全图 → C9 视角 → 对手视角`）、`G`（控图权）、`T`（战术结构层）、`R`（测距标尺）、`W`（战术白板）、`?`（快捷键浮窗）、`Esc`（关闭浮窗或打点栏）。
- 完成全站 **`中文` 模式 100% 汉化终检**：全面汉化顶栏（`真实 GRID · 1Hz`、`3D 技能补全`）、比分条（`进攻/防守`、`手枪/经济/强起/长枪`）、画布工具条与视角徽章（`全图/C9 视角/对手视角`）、20m 比例尺（`持刀 3.0s · 步枪 3.7s`）、选手悬停卡片（`决斗/先锋/控场/哨位`、`已阵亡`、`爆能器`）、战况阵型条、时间轴回合标签与资源条（`球`）。
- 实机复检确认 `S9` 图标已恢复 `32×32px`、顶栏稳定 `54px` 单行、`F` 键切视角与 `?` 快捷键浮窗 0 报错无裁切。
- 全量 **45/45 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过，`1280×800` 实机 **0 控制台报错**。
- **下一轮（v2.8 · 第 9/10 轮）核心改动**：补齐 **JetBrains WebStorm 工程配置（`.idea/`）**、撰写面向 $1,000 加分赛道的 **`AI_SHOWCASE.md`**，并以严苛的去 AI 腔标准重写中英双语主文档（`README.md`、`docs/zh/`、`docs/en/`）全面对齐 `v2.x` 最终架构。


## v2.8 — JetBrains WebStorm 集成（`.idea/`）、`AI_SHOWCASE.md` 与双语文档全面去 AI 腔重写（已存档 · 第 9/10 轮）
- 新增去隐私化、可直接共享的 JetBrains WebStorm 项目与运行配置（`.idea/strata9-valorant.iml`、`modules.xml`、`vcs.xml`、`runConfigurations/Dev_Server.xml`、`Vitest_Suite.xml`、`Verify_License.xml`），并在 `.gitignore` 中排除 `.idea/workspace.xml`。
- 撰写面向 $1,000 加分赛道（`Best AI-Powered Workflow Story`）的 **`AI_SHOWCASE.md`**，用真实工程事实记录 18 个迭代版本的四步闭环、实机抓出的 6 个硬核 Bug（含 Game 2 状态泄漏、23% 白板偏移、22 回合 2537px 爆宽、OPP POV 迷雾泄露、大招球遮挡与 `S9` Logo 拉伸）及 JetBrains + Vitest 工程协作边界。
- 严格按真人去 AI 腔标准全面重写 `README.md`、`docs/zh/01_RESEARCH_AND_PRD.md`、`docs/zh/02_TECH_SPEC.md`、`docs/en/01_RESEARCH_AND_PRD.md`、`docs/en/02_TECH_SPEC.md`，100% 对齐 `v2.x` 最终实装能力与零 GRID 分发合规策略。
- 全量 **45/45 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过。
- **下一轮（v2.9 · 第 10/10 轮 · 商业发布候选终检）核心改动**：执行 **`1280×800` 与 `1440×900` 双分辨率全视图端到端大考**（覆盖真实 Ascent、5Hz Cloud9 GC Haven、`OPP POV`、`Util` 3D 射线、`Op` 狙击画像、`Data`、`Brief` 导出、中文模式与 `▶ Auto Tour`），修净全部终检微瑕、补齐最终单测至 `48+` 项、打标 **`v2.9`** 并核验 GitHub Pages 线上发布。


## v2.9 — 商业发布候选终检（RC）：双分辨率全视图大考、49/49 单测与 5Hz 自动识别（第 10/10 轮 · 完结里程碑）
- 补齐 `realGridParser.ts` 无补全包场景下的 **tick 间隔自动推断采样率** 兜底逻辑，新增 4 项端到端单测（覆盖 `1Hz` 100T Haven + `5Hz` Cloud9 GC FlyQuest Red Haven 跨场次 44 回合真实聚合、内置静态包假拆与三包点倒计时验证），全量单测跃升至 **13 套件 / 49/49 PASS**。
- 完成 **`1280×800` 与 `1440×900` 双分辨率全视图实机大考**：逐一验收真实 Sentinels vs Cloud9 Ascent（`Util` 70 次 100% 3D 落点、`Op` `zekken` + `Zellsis`、`Data` 经济与包点图、`Brief` `B` 键打点与未裁切 `Export .md`）以及 **5Hz Cloud9 Game Changers Haven** 实况回放（0 控制台报错、0 横纵向溢出、`54px` 单行顶栏、`32×32px` Logo）。
- 立即修净终检发现的跨对局打点隔离微瑕：将 `Brief` 复盘打点与白板快照升级为 **按 `series.id` 独立隔离存储**，切换不同比赛不再串味，切回原对局仍完整保留。
- 全量 **49/49 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过（仓库 0 字节受限 GRID 数据），正式打标 **`v2.9`** 推送至 GitHub 并触发 GitHub Pages 自动构建。


## v3.0 — VCT 电竞转播级视觉张力、四大角色徽章与单人聚焦追踪（已实机验收存档）
- **地图角色身份一眼识别**：为全部存活选手圆点右上角新增四色角色徽章（`⚡ 决斗` 琥珀、`◎ 先锋` 天蓝、`☁ 控场` 紫罗兰、`⛨ 哨位` 翠绿），同步在左下角标出 **`OP / OD`** 重枪角标，并在底部图例条与右侧 `LIVE ROSTER` 同步角色图标。
- **点击聚焦单人视角与 15 秒轨迹（Player Spotlight）**：点击地图上任意选手或右侧 `LIVE ROSTER` 列表项，立刻压暗非焦点选手、拉出该选手 **15 秒金色行动轨迹** 与 **金色聚焦光环**，并在画布右下角弹出专属角色卡片（特工、定位、血量、武器、本回合击杀与技能数）。
- **电竞转播级交火特效与首杀横幅**：击杀发生后 `0–1.4s` 渲染白芯高能曳光弹道与扩散冲击波（首杀/爆头/大狙触发金色双环），画布顶部中央同步弹出 VCT 风格 **`FIRST BLOOD · Killer [Weapon · HS] ✕ Victim`** 播报横幅。
- **全场回合标牌与一键跳高能长枪局**：时间轴新增 **`完整全场 · 22 回合`**（/ `跨场聚合 · 43 回合`）明确标牌，以及 **`★ 高能局 R#`** 一键直达本场最具看点的长枪/大狙/残局对抗回合。
- 全量 **49/49 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过，`1440×900` 实机 **0 控制台报错**。


## v3.1 — 商业级视觉降噪：清爽默认视图、`清爽 / 战术解构` 预设与 `图层 ▾` 渐进收纳（已实机验收存档）
- 将画布上方原本 11 枚平铺按钮重构为 **三段式克制商业工具条**：`全图 / C9 视角 / 对手视角` ｜ `清爽 / 战术解构` 一键预设 + `图层 ▾` 渐进式下拉菜单（含已开启计数徽标与一键恢复清爽） ｜ `测距 / 白板 / + 复盘打点`。
- 默认进入 **`清爽（Clean）`** 模式（关闭控图红蓝底色与战术连线叠层），新手与评委第一眼即可看清纯净蓝图底图、角色徽章与击杀特效，需要深度拆解时一键切 **`战术解构`** 或按 `G / T` 随时拉出。
- 同步校准重枪 `OP / OD` 角标至选手圆点左下方，彻底消除与右上角角色徽章 `⚡` 的贴边。
- 全量 **49/49 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过，`1280×800` 实机 **0 控制台报错**。


## v3.2 — 白话实况解说条（Live Play-by-Play）与 3 步快速上手指南（已存档）
- 新增 `src/engine/storyNarration.ts` 与 `src/engine/storyNarration.test.ts`（全量跃升至 **14 套件 / 52/52 单测 PASS**）：在 **`清爽（Clean）`** 默认模式下于画布下方无缝展示单行白话实况解说（按事件优先级自动播报 **拆包翻盘 / 假拆骗枪 / 首杀破点 / 残局 1vX / 守包倒计时 / 大招球争夺 / 道具博弈 / 大狙架线**），切换 `清爽 ↔ 战术解构` 时画布高度 0 抖动。
- 将 `?` 浮窗升级为 **3 步快速上手指南 + 12 项复盘室快捷键**（`01 看懂单回合与角色 → 02 抓道具与狙击习惯 → 03 画反制并导出简报`），让首次打开的用户 15 秒建立完整心智模型。
- 全量 **52/52 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过。


## v3.3 — 智能回合筛选（重枪 / 长枪 / 残局 / C9 胜）与自动居中滚动（已存档）
- 新增 `src/engine/roundFilter.ts` 与 `src/engine/roundFilter.test.ts`（全量跃升至 **15 套件 / 54/54 单测 PASS**），在底部回合条左侧内嵌零增高的智能筛选胶囊组（`全部 / 重枪 / 长枪 / 残局 / C9胜` + 实时回合数统计），22 回合整场与 43 回合跨场聚合下秒筛关键局。
- 为含 Operator / Odin 的回合标出金色重枪圆点提示与中英双语悬停详情；点击 `★ 高能局` 或 `Jump to Proof` 时自动将目标回合平滑居中滚入视野。
- 全量 **54/54 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过。


## v3.4 — 导演级自动演示模式（Broadcast Director Tour + 手动步进 `下一步 ⏭`）（已存档）
- 将 **`▶ Auto Tour`** 重构为严格覆盖 `v3.0–v3.3` 核心亮点的 **6 拍导演编排演示**：
  - `1/6` 清爽转播实况（自动跳至 `★ 高能局` 首杀前 1.3s，现场触发金色 `FIRST BLOOD` 横幅与曳光弹道）→ `2/6` 单人聚焦追踪（自动聚焦本局大狙/决斗手 + 15 秒金色轨迹卡）→ `3/6` 一键切换 `战术解构` + `OPP POV` 战争迷雾对比 → `4/6` Category 1 哨位部署物 3D 射线 → `5/6` Category 1 狙击/奥丁画像 → `6/6` 同帧白板反制并钉选快照至 `Brief`。
- 在悬浮导览条内新增 **`下一步 ⏭` / `完成 ✓`** 与 `✕` 控件，兼顾自动播放与录屏配音手动踩点。
- 全量 **54/54 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过。


## v3.5 — 商业可用终极验收与文档对齐（第 5/5 轮完结里程碑）
- 同步更新 `README.md` 与 `AI_SHOWCASE.md` 至全部 25 个标签版本（`v0.1` → `v3.5`）的最终商业架构，覆盖 `v3.0–v3.4` 全部转播级与易用性升级。
- 完成 `1440×900` 全链路实机大考：验证 `Clean` 清爽默认态 + 白话实况解说条 + 智能回合筛选（`ALL / OP / FULL / 1vX / C9 W`）+ 3 步快速上手指南 + 6 拍导演模式及 `Next ⏭` 手动踩点（**0 控制台报错、0 溢出**）。
- 全量 **15 个测试套件 / 54/54 单测 PASS**，`tsc -b && vite build` **0 报错**，全量 `git log` 历史 **0 字节受限 GRID 数据**，正式打标 **`v3.5`** 推送至 GitHub 与 GitHub Pages。


## v4.0 — Mobbin 商业视觉与进度指示系统重设计（终极视觉打磨）
- 借鉴 Mobbin 精选暗色 SaaS 产品（Better Stack / OpenSea / FLORA / Okta / Krea AI）的进度指示与暗面层次体系，对 Strata9 全栈 UI 进行了系统性视觉升级：
  - **分段战术阶段时间轴 + 悬停预览浮窗**：将回放进度条重构为带阶段色带（默认控图 / 推进 / 守包 / 回防）与 20 秒刻度锚点的精密轨道，鼠标悬停实时弹出玻璃拟态 `0:42.4 · 守包` 精准定位胶囊；右下角 `FULL MATCH · 22R` 内嵌 14px 翠绿环形进度微标。
  - **环形进度仪表系统（`RadialRing.tsx`）**：新增 SVG 环形仪表组件，全面替代静态纯文本百分比——`Scout` 规则置信度（30px）、`Util` 100% 3D 瞄准覆盖（14px）与簇频次（28px）、`Op` 大狙/奥丁持有率 KPI（38px 双环）。
  - **OpenSea 风格可交互胶囊步进器**：将 `▶ Auto Tour` 导览条升级为 6 步可点击胶囊点阵（已完成翠绿圆点 / 当前高亮拉伸蓝胶囊 / 待播暗点），并优化浮层定位避免遮挡底部战术推演条。
  - **Better Stack 暗面层次体系**：主背景沉降为深黑曜石 `#070B13`，卡片与控制栏统一叠加 `1px` 顶部高光描边（specular hairline）与 `4px` Krea 风格渐变微进度条，悬停与切换动效全面平滑化。
- 通过 `1440×900` 实机全标签核验（0 控制台报错、0 布局溢出），**15 套件 / 54/54 单测 PASS**，`tsc -b && vite build` **0 报错**，`verify:license` 通过，正式打标 **`v4.0`** 并重录同步版 2 分 47 秒解说演示视频。