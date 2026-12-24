# 春班 · FIRST SHIFT

**[在线试玩 · Play](https://jclluo.github.io/first-shift-sample/)**　·　[产品简介 · PDF](docs/First-Shift-Product-Brief.pdf)　·　[设计文档 · GDD](docs/FIRST-SHIFT-GDD.md)　·　[本版更新与验收](docs/v043.md)

[![播放《春班》预告片 · Watch the trailer](docs/pv-poster.jpg)](assets/video/first-shift-pv.mp4)

**[观看预告片 · Trailer · 720p · 1:54](assets/video/first-shift-pv.mp4)**　·　[原版封面](docs/cover.jpg)

**v0.4.4**　/　桌面浏览器　/　键盘与鼠标　/　简体中文　/　单人

> 一座城市靠拆掉自己熬过了长冬。现在春天到了，冬管局还在拆。今天轮到你上早班。

你是维修工偶 SHIFT-01。第一次去旧城车辆段，你得亲自背着精密机芯，听着身后的履带声往回跑。等你守住信标、接上拆解机，同一条路上就会有传送带替你运货。

First Shift is a single-player factory and defense game. Carry your first precision core home through the dark, then build a line that brings back the next one. Every district you thaw gives you a new place to catch your breath.

## 第一次出勤 · First shift

| 想体验什么 | 从标题页选择 |
| --- | --- |
| 先看一片城区解冻 | **快速体验** · 约 3 分钟。走到车辆段的信标旁，按住 `E` 部署，守住 40 秒。样例不占主流程存档。 |
| 从第一条产线开始 | **开始早班** · 接回断掉的铁线，开铜矿、烧煤发电，给机枪塔供弹，再向温室和中央热井推进。 |
| 接着上次玩 | **继续进度** · 在原来的浏览器和页面中读取本地自动存档。 |

**建议第一局选 1 人档。** 通电后会有护航浮灯跟随。2–4 人档只模拟敌量、来袭方向和掉落变化，尚未开放联网合作。

Choose **快速体验** for a three-minute defense or **开始早班** for the full demo. Pick **1 人** for the escort drone. Higher crew settings simulate difficulty only. The interface is in Simplified Chinese.

## 实机画面 · In game

| 先用光找路 · Scout | 再把产线铺过去 · Automate |
| :---: | :---: |
| ![护航浮灯与手电照出旧城车辆段的重型破拆机](screenshots/v041/brute.png) | ![接管后的温室、草地和传送带](screenshots/v041/green.png) |
| **v0.4.3** · 拖带时按 C 固定多个拐点 | **v0.4.3** · 中央热井接管演出 |
| ![三处青色锚点固定传送带的走向](docs/qa/v043/integrated/v043-anchors.png) | ![中央热井的融雪圈向外展开](docs/qa/v043/integrated/v043-preview-3.png) |

上排为 v0.4.1 实机截图。下排为 v0.4.3 验收截图。

- **在黑暗里停一下。** 越过雪线，基地的音乐会渐渐隐去。听清履带声从哪边来，再决定要不要多开一个保险柜。背得越重，回程越慢，收到返程预警就动身。
- **给防线留一道门。** 拆除机会在绕路和破墙之间选择。让机枪塔朝着缺口，再铺条弹药带经过塔边。机枪塔停电还能打，断弹就会熄灯。

## 回暖之后 · v0.4.4

激活信标后有 5 秒准备时间，照明圈内的敌机会显形。车辆段和温室接管后，向地图上标出的拆除机库开火。120 秒后它会恢复出怪，仍可摧毁。守住信标，机库就不会重建。

卸货器按箭头方向出货。旧存档保留四向出口，按 `R` 才改为单向。熔炉和装配机面板可查看或关闭混合带回流。画面模糊时，在 `H` 的画质设置中可选「原生」。

## 常用操作 · Controls

| 按键 | 动作 |
| --- | --- |
| `WASD` / `Space` / 左键 | 移动 / 冲刺 / 开火 · Move / dash / fire |
| 按住 `E` / `Tab` / `G` | 搜刮或部署 / 背包 / 派施工浮机送货 · Interact / bag / send loot home |
| `C` / `V` / `Q` 或中键 | 切换聚光与散光 / 开关灯 / 指派护航浮灯 · Beam / light / escort |
| 拖带时 `C` / 右键 / `Esc` | 固定拐点 / 撤销上一点 / 取消整条 · Pin / undo / cancel |
| `R` / `Ctrl+C` / `Ctrl+V` | 建造时旋转，空手换弹 / 复制 / 粘贴 · Rotate or reload / copy / paste |
| `T` / `H` | 科技与改装 / 图鉴、声音方向辅助与设置 · Research / guide & settings |

## 离线运行 · Offline play

下载仓库后，用 Chrome 或 Edge 打开 `dist/index.html` 即可离线玩。离线版与网页版使用各自的浏览器存档。

离线拷贝时，将 `first-shift-pv.mp4` 和 `first-shift-pv-h264.mp4` 与 HTML 放在同一目录。通关后仅播放一次 114.3 秒预告片，随后显示交接单。开场和通关播放不接受跳过。通过交接单或 `H` 主动重看时，可用 `Esc` 或空格退出。两个编码都无法播放时仍可结算。

Open `dist/index.html` in Chrome or Edge. To rebuild or run tests, use Node.js 22+ with no npm packages to install.

```sh
npm run build              # dist/index.html
npm test
node build.mjs --release   # output/First-Shift-v0.4.4.html
```

本地调试用 `node build.mjs --admin`，进入游戏后按 `F2`，存档独立。正式构建不含调试菜单。产品简介可用 `python tools/product_brief.py` 重新生成，需 ReportLab 4、Pillow 和[脚本列出的字体](tools/product_brief.py)。

## 概念美术与声音 · Art & sound

| 破冰列车 · Icebreaker | 维修站 · Workshop |
| :---: | :---: |
| ![列车穿过风雪](assets/pictures/pv_train.webp) | ![浮机和维修工在机库前焊接](assets/pictures/pv_hub.webp) |
| ![冰河上空吊运货物](assets/pictures/pv_ice.webp) | ![山谷里亮起灯火的旧城](assets/pictures/pv_map.webp) |
| 冰河 · Frozen river | 旧城 · The valley |

Listen for **《接线》**, **《夜班电车》** and **《温室来信》** at the base. Reclaim a district to hear **《化冻》**. The music keeps time while you’re out in the frost and fades back in mid-phrase when you return.

[雪地脚步录音 · CC0](LICENSE-CC0.txt) · [列车声 · Babliy 401](https://babliy.ai/sounds/train-3/) · [敌机音效来源](docs/v043.md#音频)
