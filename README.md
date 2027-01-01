# 制冷站三维可视化模型（chillermodel）

基于 `mrdoob/three.js` 的制冷机房三维可视化项目，包含 **SketchUp 导出的 GLB 原模型加载版**（当前默认）与 **Blender 场景重建版**（保留，含 `window.RS` 完整设备数据接口）。

## 在线浏览
- **当前默认（GLB 版）**：GitHub Pages `https://wtuboxborg.github.io/chillermodel/`（仓库 Settings → Pages 中查看）
- 本地运行：双击根目录 `start.bat`，访问 <http://127.0.0.1:8765/index.html>
  > 浏览器禁止 `file://` 下 ES Module 与 GLB 读取，需通过本地 HTTP 服务或 GitHub Pages 打开。
- **旧版离线单文件**：`legacy/index.html`（13.3 MB，双击即可离线打开，含 `window.RS` 35 台设备接口）

## 目录结构
- `index.html` — 当前默认入口，基于 Three.js r160 `GLTFLoader` 加载 GLB
- `models/chiller-room-kaihang.glb` — 草图大师`制冷机房凯航模型终版【三维动态】`，**轻量化后 2.03 MB**（原 25.98 MB，两轮减面 + 去重焊接 + 量化 + Draco + 设备着色 + JSON 精度瘦身；3349 节点唯一命名）
- `models/chiller-room-kaihang.glb.gz` — GLB 的 gzip 传输版 **1.24 MB**（网页优先下载此文件并在浏览器端解压，加载更快；不支持时自动回退到 `.glb`）
- `web/js/glb-viewer.js` — GLB 加载、取景、拾取、节点检索与 `window.RS_GLB` 接口
- `web/vendor/three/` — 本地 Three.js r160 核心、`OrbitControls`、`GLTFLoader`、`DRACOLoader`（离线可用）
- `web/vendor/draco/gltf/` — 本地 Draco WASM 解码器（离线可用）
- `web/vendor/utils/` — `BufferGeometryUtils`、`RoomEnvironment`
- `web/css/` — 页面样式
- `legacy/index.html` — 旧版离线单文件（3D 重建版，35 台设备）
- `web/`（旧版源码）与 `使用说明.md` — 旧版 Blender 重建模型、设备清单与 `window.RS` 接口文档
- `GLB使用说明.md` — 新版 GLB 查看器使用、设备唯一名称清单与数据绑定说明
- `设备节点命名映射.csv` — 3349 个节点的「原名称 → 新名称 / 所属设备 / 层级路径」完整对照表

## 新版主要特性
- 使用 `mrdoob/three.js` 官方 `GLTFLoader` 直接加载 GLB，无需格式转换
- 自动按包围盒取景、常规 / 俯视切换、网格、线框、环境光反射、自动旋转
- 点击构件高亮并显示材质、三角面、包围尺寸、世界坐标；支持按节点名搜索与聚焦
- 外部接口 `window.RS_GLB`：按唯一设备名改色 / 还原，设置设备状态光环（运行 = 绿色常亮、故障 = 红色呼吸动画），用于对接 MQTT / OPC UA 实时运行数据
- 设备唯一命名：`冷却塔1`、`冷却塔2`、`冷水机组1`、`冷水机组2`、`冷却水泵1~3`、`冷冻水泵1~3`，以及全模型 3349 个节点零重名（详见 `GLB使用说明.md` 与 `设备节点命名映射.csv`）
- 已移除 r160 不支持的 `KHR_materials_pbrSpecularGlossiness` 扩展（材质原有 `pbrMetallicRoughness` 参数完全一致，无损）
- 设备配色（淡雅写实）：冷却塔青灰 `#4C7E8C`、冷水机组钢蓝 `#3C5E86`、冷却水泵青绿 `#2F8C7A`、冷冻水泵浅蓝 `#5B8FD1`，管线保留原有绿/蓝水流色标；颜色已烘焙进 GLB 材质，且按设备独立，便于后续 MQTT 状态改色
- 设备状态光环：`RS_GLB.setDeviceStatus('设备名', 'running'|'fault'|null)` —— 运行时设备底部显示绿色常亮光环（内环缓慢旋转），故障时显示红色呼吸光环（缩放 + 亮度约 3 秒周期起伏）；双环柔光样式，自动贴合设备底座尺寸；主机与冷却塔因体积大，光环半径缩小为标准尺寸的 2/3，光环高度自动探测室内地坪（设备基础低于地坪时抬升至地面）
- 状态测试按钮：左侧面板「状态测试」，一键为 10 台主设备（冷却塔/冷水机组/冷却水泵/冷冻水泵）随机分配运行（绿）/故障（红）光环便于演示，再次点击清除
- 全模型轻量化（三轮）：`dedup` → `weld` → `simplify`(0.25) → 设备着色 → `dedup` → `draco` → 二轮 `simplify`(0.15, error 0.02) → `draco`(encode-speed 0) → JSON 浮点精度瘦身（TRS/颜色 3 位小数）+ 大贴图降采样（1000→512px）+ gzip 传输 → 三轮「管道保护性重建」：以一轮成果为基线，细长管道（包围盒长径比 ≥ 8）完全跳过简化，中度拉伸件放宽为 ratio 0.6/error 0.0005，其余 ratio 0.3/error 0.0005，修复二轮过度简化导致的支管变形；25.98 MB → 2.03 MB（−92%），传输仅 1.24 MB（−95%）；渲染三角面 2,101,270 → 1,121,882（−47%），3349 个唯一节点名与 1518 个网格实例全部保留
- `web/vendor/three/three.module.js` 换用官方压缩版（1.33 MB → 0.67 MB），首屏脚本传输约减半

## 授权与许可
**禁止商用，保留所有权利。** 本仓库仅限非商业用途的学习与研究使用，未经仓库所有者 `wtuboxborg` 事先书面许可，不得将模型、源码、文档及任何衍生作品用于任何商业目的。本许可的最终解释权归仓库所有者 `wtuboxborg` 所有。完整条款见 [LICENSE](./LICENSE)。

