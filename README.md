# 春班 · FIRST SHIFT

![FIRST SHIFT Cover](docs/cover.jpg)

[中文](#中文) · [English](#english)

---

## 中文

> 一座城市靠拆掉自己熬过了长冬。现在春天到了，冬管局还在拆。今天轮到你上早班。

**[在线试玩](https://jclluo.github.io/first-shift-sample/)**（桌面浏览器，键盘与鼠标）

单人 2D 浏览器游戏，融合工厂自动化、封冬区搜打撤与区域接管防御。零外部运行依赖，单个 HTML 文件即可离线运行。

![区域稳固实机画面](screenshots/05-stabilised.png)

| 封冬 | 温室化工区 | 中央热井 |
|---|---|---|
| ![封冬](screenshots/02-sealed.png) | ![温室化工区](screenshots/10-greenhouse.png) | ![中央热井](screenshots/11-heat-well.png) |

### 它有什么不同

- **先亲手搜刮，再把搜刮本身自动化**：开局你必须带着滤芯潜入封冬区，手工撬箱子带回精密机芯、设施档案与催化剂；造出信标组件并在信标位守满倒计时后，整片城区解冻归你，直接在旧设施点装上拆解机，让产线替你持续回收。
- **地貌直接呈现局势**：复工信标预热时烘出临时融雪圈，接管后积雪退散，预埋管线、路灯与老电车重新亮起，拆除机库随之停用。
- **不啰嗦的引导**：开场班次提供三步指引（装入信标组件、守住融雪圈、看积雪退开），完整流程仅对开局第一条断掉的传送带做分步教学；其余 13 个阶段目标只写完成条件不教套路，靠鼠标悬停卡、机器缺料标记与 `H` 键图鉴即可读懂全盘。
- **确定性核心与纯单文件交付**：模拟层（`src/sim.js`）无 DOM 依赖、固定步长、带种子随机，配套机制测试与 3 组种子的无作弊全流程通关测试。

### 操作说明

需要桌面端键盘与鼠标，不支持触屏。

| 按键 | 功能 |
|---|---|
| `WASD` / 方向键 | 移动工偶（背包越重越慢） |
| `左键` | 射击 / 放置建筑 / 点选建筑 |
| `右键` / `Q` / `Esc` | 取消工具 / 取消选中 |
| `按住 E` | 打开箱子与保险柜 / 部署信标组件或点火核心 |
| `空格` | 冲刺闪避 |
| `R` | 换弹 / 铺带或选中传送带时转向 |
| `1–0` | 快捷选择建筑 |
| `X` | 拆除建筑（全额返还材料） |
| `B` | 重建附近损毁建筑 |
| `M` / 滚轮 | 俯瞰全图 / 缩放视角 |
| `T` | 打开科技与工偶改装 |
| `H` | 打开图鉴与帮助 |
| `P` | 暂停 / 继续 |
| `Shift+1 / 2 / 3`、`Shift+0` | 切换封冬 / 接管中 / 稳固，以及重置（仅在开场班次有效） |
| `~` / `F2` | 打开 Debug 菜单 |

### 运行方式

打开[在线版](https://jclluo.github.io/first-shift-sample/)，或下载仓库后用桌面浏览器（Chrome / Edge / Firefox）直接打开 `dist/index.html` 即可运行，无需联网或本地服务器。

开始页提供两个入口：
- **开始早班**：约 3 分钟的开场班次，直接体验部署复工信标、守住融雪圈并接管一片城区。
- **从头建厂**：完整流程，从开局一条断掉的铁线起步，一路推进至中央热井。

- 存档保存在浏览器 `localStorage` 中；若禁用存储仍可正常游玩。
- 在网址末尾加 `?state=0`、`?state=1`、`?state=2` 可跳过开场页，直接进入开场班次的封冬、接管中或稳固状态。

### 构建与测试

```bash
node build.mjs    # 打包源码、文案与精灵图到单文件 dist/index.html
npm test          # 运行机制、教学、开场班次、长跑与 3 种子通关测试
npm run check     # 启动真实浏览器键鼠试玩并更新 screenshots/（需 Chrome 或 Edge）
```

精灵图已导入仓库，构建不需要原图。手上有原图时，可用 `python tools/import_art.py [原图目录]` 重新导入（需要 Pillow 与 NumPy）：不带参数即按默认优先级导入全部精灵图与封面、结局图；带上目录则优先使用其中的图，缺少的仍从默认目录补齐。

### 目录结构

```text
.
├── build.mjs            # 单文件打包脚本
├── package.json         # 构建、测试与检查脚本定义
├── dist/
│   └── index.html       # 离线可运行的单文件产物
├── text/                # 文案源文件（copy.json、narrative.json），构建时生成 src/copy.js
├── src/
│   ├── data.js          # 物品、配方、建筑、科技、敌人、城区与目标数据
│   ├── sim.js           # 无 DOM 依赖的固定步长核心模拟
│   ├── scenario.js      # 预设场景与开场班次初始化
│   ├── guide.js         # 首条传送带教学、建筑状态与悬停说明
│   ├── ground.js        # 雪层、融雪线与地表绘制
│   ├── paint.js         # 程序绘制地形、道具与基础图元
│   ├── gfx.js           # 精灵图与图标缓存
│   ├── ui.js            # 渲染、键鼠输入与 HUD
│   ├── debug.js         # Debug 调试面板
│   ├── copy.js          # 构建生成的文案模块
│   ├── style.css        # 界面样式
│   └── template.html    # 页面骨架
├── assets/              # 导入后的精灵图与插画（构建时内联）
├── tools/               # 素材导入与浏览器自动化检查脚本
├── test/                # 单元测试与无作弊脚本玩家通关测试
├── screenshots/         # 浏览器验收截图
└── docs/                # 封面图
```

### 制作人员

- **程序 / 模拟 / 构建**：TODO
- **美术 / 视觉设定**：TODO
- **文案 / 世界观**：TODO
- **试玩与反馈**：TODO

### 许可协议

`TODO: license`

---

## English

> A city dismantled itself to survive a long winter. Spring is here, and the Winter Bureau is still taking it apart. Today you take the first shift.

**[Play in the browser](https://jclluo.github.io/first-shift-sample/)** (desktop, keyboard and mouse)

A single-player 2D browser game combining factory automation, extraction runs into sealed zones, and territory-push defense. Ships as one offline HTML file with zero runtime dependencies.

See the screenshots in the Chinese section above.

### What Makes It Different

- **Scavenge by hand first, then automate the raid**: Early runs require crossing into frost-sealed zones before your filter runs out to pry open crates for precision cores, facility records, and catalysts. Once you craft a Beacon Kit and hold a beacon pad until the countdown finishes, the zone thaws and you can place Salvagers on old facility nodes to feed those materials straight back to the Works by belt.
- **Readable territory state on the ground**: A warming First-Shift Beacon carves out a temporary thaw ring; claiming the zone rolls snow back across the district, lights up buried conduits, streetlamps, and old trams, and shuts down its Dismantler Depots.
- **Minimal guidance, clear signals**: The opening shift provides a three-step walkthrough (install the Beacon Kit, hold the thaw ring, watch the snow recede), while the full run guides only the first broken iron belt step by step. The remaining 13 objectives state what counts as done without prescribing a layout; hover cards, on-machine shortage badges, and the `H` field guide supply the details.
- **Deterministic headless core**: `src/sim.js` has no DOM dependencies, runs on a fixed timestep with seeded RNG, and is verified by unit tests plus cheat-free full playthroughs across three seeds.

### Controls

Desktop keyboard and mouse required; touch input is not supported.

| Key | Action |
|---|---|
| `WASD` / Arrow Keys | Move the rig (heavier pack slows movement) |
| `Left Click` | Shoot / Place building / Select building |
| `Right Click` / `Q` / `Esc` | Cancel tool / Deselect |
| `Hold E` | Open crates & safes / Deploy Beacon Kit or Ignition Core |
| `Space` | Dash |
| `R` | Reload rifle / Rotate belt |
| `1–0` | Quick-select buildings |
| `X` | Dismantle building (full refund) |
| `B` | Rebuild nearby destroyed buildings |
| `M` / Scroll | Overview zoom |
| `T` | Tech & rig upgrades |
| `H` | Field guide & help |
| `P` | Pause / Resume |
| `Shift+1 / 2 / 3`, `Shift+0` | Switch state (Sealed / Claiming / Stabilised) and reset (opening shift only) |
| `~` / `F2` | Toggle Debug menu |

### How to Run

Play the [online version](https://jclluo.github.io/first-shift-sample/), or download the repository and open `dist/index.html` directly in a desktop browser (Chrome, Edge, or Firefox). No server or installation is required.

The title screen offers two entry points:
- **Start First Shift**: A ~3-minute opening shift focused on deploying a First-Shift Beacon, holding the thaw ring, and claiming one zone.
- **Build from Scratch**: The full run, starting from a single broken iron line and pushing all the way to the Central Heatwell.

- Progress saves to browser `localStorage`; if storage is blocked, the game still runs without saving.
- Append `?state=0`, `?state=1`, or `?state=2` to the URL to skip the title screen and open directly in the opening shift's Sealed, Claiming, or Stabilised state.

### Build and Test

```bash
node build.mjs    # Bundle source, copy data, and sprites into single-file dist/index.html
npm test          # Run mechanics, tutorial, opening shift, soak, and 3-seed playthrough tests
npm run check     # Run real-browser playtest and refresh screenshots/ (requires Chrome or Edge)
```

Imported sprites are part of the repository, so building does not need the source artwork. If you have it, run `python tools/import_art.py [source folder]` to import it again (requires Pillow and NumPy). Without an argument it imports every sprite plus the cover and ending pictures in the default order of preference. With a folder, art found there comes first and anything missing is taken from the default folders.

### Project Layout

```text
.
├── build.mjs            # Single-file bundler
├── package.json         # Build, test, and browser check scripts
├── dist/
│   └── index.html       # Self-contained offline build
├── text/                # Copy source files (copy.json, narrative.json), compiled into src/copy.js at build time
├── src/
│   ├── data.js          # Items, recipes, buildings, tech, enemies, zones, objectives
│   ├── sim.js           # Headless fixed-timestep simulation
│   ├── scenario.js      # Preset scenarios and opening shift setup
│   ├── guide.js         # First-belt tutorial, status lines, hover descriptions
│   ├── ground.js        # Snow cover, thaw front, and ground rendering
│   ├── paint.js         # Procedural terrain, props, and base sprites
│   ├── gfx.js           # Sprite and icon caches
│   ├── ui.js            # Canvas rendering, input, and HUD
│   ├── debug.js         # Debug panel
│   ├── copy.js          # Build-generated copy module
│   ├── style.css        # UI styles
│   └── template.html    # HTML shell
├── assets/              # Imported sprites and pictures (inlined at build time)
├── tools/               # Art import and browser verification scripts
├── test/                # Unit tests and cheat-free bot playthroughs
├── screenshots/         # Browser verification screenshots
└── docs/                # Cover art
```

### Credits

- **Programming / Simulation / Build**: TODO
- **Art / Visual Direction**: TODO
- **Copy / Narrative**: TODO
- **Playtesting & Feedback**: TODO

### License

`TODO: license`
