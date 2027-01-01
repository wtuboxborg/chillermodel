# 制冷机房凯航模型 · GLB 加载版使用说明

## 1. 模型来源与轻量化处理
- 源文件：`制冷机房凯航模型终版【三维动态】.glb`（草图大师 / SketchUp 导出，SimLab GLTF 生成器，glTF 2.0，25.98 MB；已替代原「终版【凯航】」模型）
- 仓库文件：`models/chiller-room-kaihang.glb` — **2.03 MB（2,028,248 字节）**（较源文件减少 92%，含全模型唯一化命名与设备配色）
- 传输加速文件：`models/chiller-room-kaihang.glb.gz` — **1.24 MB（1,241,510 字节）**，网页优先下载 gzip 版本，浏览器端用 `DecompressionStream` 解压后交给 `GLTFLoader`；不支持时自动回退 `.glb`
- 处理管线（glTF-Transform 4.5.1 + meshoptimizer）：
  1. 无损移除 69 个材质上 Three.js r160 不支持的 `KHR_materials_pbrSpecularGlossiness` 扩展（保留等价 `pbrMetallicRoughness` 颜色与贴图）
  2. `dedup` + `weld`：合并重复资源、焊接重合顶点，消除 CAD 导出中的重复顶点
  3. `simplify`（ratio 0.25，error 0.01）：对高密冷却塔填料、水泵壳体等做保形减面，外观保持一致
  4. 设备着色：按 10 台主设备克隆独立材质并做淡雅写实着色（保留纹理与水流色标），便于 MQTT 单设备改色
  5. `dedup` + `draco`（`KHR_draco_mesh_compression`）：几何压缩；二轮 `simplify`(0.15) + `draco`(encode-speed 0) 进一步压缩
  6. 三轮「管道保护性重建」：二轮的强简化（error 0.02）把部分细长支管压成了薄片状，本轮以一轮成果为基线重新压缩——细长管道（包围盒长径比 ≥ 8，149 个网格）完全跳过简化，中度拉伸件放宽为 ratio 0.6/error 0.0005，其余 ratio 0.3/error 0.0005；`draco`(encode-speed 0) + JSON 精度瘦身 + gzip，最终 2.03 MB
- 压缩后规模：3349 个节点（Three.js 计 3350）、1518 个网格、1,121,882 三角面、107 材质、12 纹理；包围尺寸 18.5 × 8.3 × 41.7 m；JSON 内 TRS/颜色浮点统一 3 位小数（毫米级精度，无视觉影响），最大贴图 1000×1000 → 512×512
- 设备配色（淡雅写实）：冷却塔 `#4C7E8C` 青灰、冷水机组 `#3C5E86` 钢蓝、冷却水泵 `#2F8C7A` 青绿、冷冻水泵 `#5B8FD1` 浅蓝；冷却/冷冻水管保留绿/蓝色标
- 全模型节点唯一化命名：3349 个节点名称互不重复，主设备与部件采用「所属设备_原部件名_序号」层级命名，完整对照见 `设备节点命名映射.csv`
- 解码器：`web/vendor/draco/gltf/` 本地化 Draco WASM 解码器（首次约 246 KB，浏览器缓存后不再请求），`DRACOLoader` 已接入 `GLTFLoader`
- 本地实测：模型加载 + 解码 + 首帧渲染约 0.1–1 s，原 26 MB 版本需数十秒

## 2. 运行方式
1. **GitHub Pages**：打开 `https://wtuboxborg.github.io/chillermodel/`
2. **本地**：双击根目录 `start.bat`，浏览器访问 `http://127.0.0.1:8765/index.html`
   > 不能直接双击 `index.html`：`file://` 协议下浏览器会拦截 ES Module 与 GLB 加载。

## 3. 页面功能
| 功能 | 说明 |
|---|---|
| 常规 / 俯视 | 按模型包围盒自动取景 |
| 重置视角 | 回到常规视角 |
| 线框 / 网格 / 环境光 / 自动旋转 | 显示与光照控制 |
| 节点搜索 | 按名称筛选模型节点（如「冷却」「冷冻」「组件」），点击列表项聚焦 |
| 点击拾取 | 显示构件名称、层级路径、材质、三角面数、包围尺寸、中心坐标 |
| 高亮 | 用蓝色包围盒标出选中构件；支持单构件改色 |

## 4. 设备唯一名称清单（MQTT / OPC 数据映射用）

| 设备名称 | 原始节点名 | 子网格数 | 说明 |
|---|---|---|---|
| `冷却塔1` | `组件#29` (node 1398) | 272 | 画面左后方冷却塔 |
| `冷却塔2` | `组件#29_1` (node 1937) | 272 | 画面右后方冷却塔 |
| `冷水机组1` | `组件#21_1` (node 2677) | 131 | 画面右前方卧式机组 |
| `冷水机组2` | `组件#21` (node 903) | 132 | 画面左前方卧式机组 |
| `冷却水泵1` | `组件#28` (node 10) | 17 | 绿色管排下方左起第 1 台 |
| `冷却水泵2` | `组件#28_1` (node 3295) | 17 | 绿色管排下方第 2 台 |
| `冷却水泵3` | `组件#28_1` (node 2535) | 17 | 绿色管排下方第 3 台 |
| `冷冻水泵1` | `组件#36` (node 42) | 17 | 蓝色管排下方左起第 1 台 |
| `冷冻水泵2` | `组件#36_1` (node 3320) | 17 | 蓝色管排下方第 2 台 |
| `冷冻水泵3` | `组件#36_1` (node 3273) | 17 | 蓝色管排下方第 3 台 |

其余节点按「所属设备_原部件名_0001」或「原部件名_辅助NN」唯一命名，完整 3349 条对照见 `设备节点命名映射.csv`。

## 5. 外部数据接口 `window.RS_GLB`

```js
// 等待模型就绪
RS_GLB.on('ready', stats => console.log('模型已加载', stats));

// 查询
RS_GLB.getStats();
RS_GLB.findByName('冷却');             // 返回匹配节点名数组
RS_GLB.findByNameExact('冷却水泵1');   // 返回 THREE.Object3D（唯一命中）
RS_GLB.getSelected();

// 聚焦与高亮
RS_GLB.focusByName('冷水机组1');
RS_GLB.highlightByName('冷水机组1');

// 按节点名绑定运行状态（克隆材质，不影响其他共享该材质的构件）
RS_GLB.setNodeColor('冷却水泵1', '#19a974'); // 运行：绿
RS_GLB.setNodeColor('冷却水泵1', '#e5484d'); // 故障：红
RS_GLB.setNodeColor('冷却水泵1', '#8a97a6'); // 停止：灰
RS_GLB.setNodeColor('冷却水泵1', null);      // 还原原材质

// 设备状态光环（设备底部，双环柔光样式，自动贴合底座尺寸）
RS_GLB.setDeviceStatus('冷却水泵1', 'running'); // 运行：绿色常亮光环，内环缓慢旋转
RS_GLB.setDeviceStatus('冷却水泵2', 'fault');   // 故障：红色呼吸光环（缩放+亮度约 3 秒周期起伏）
RS_GLB.setDeviceStatus('冷却水泵2', null);      // 清除光环（也接受 'off' / '停止' / '清除'）
RS_GLB.getDeviceStatus('冷却水泵1');            // 查询当前光环状态
RS_GLB.clearDeviceStatuses();                   // 清除全部光环

// 视角与事件
RS_GLB.setView('top');
RS_GLB.setWireframe(true);
RS_GLB.on('select', d => console.log(d.name, d.tris));
```

对接 KEPServerEX / WinCC / MQTT 时，把 OPC UA 标签或 MQTT Topic 与上述唯一设备名做映射，收到数据后调用 `RS_GLB.setDeviceStatus(name, 'running' | 'fault' | null)` 即可实现设备底部的绿/红状态光环联动；如需同时给设备本体改色可再调用 `RS_GLB.setNodeColor(name, color)`。

**光环样式说明**：所有设备均为双环柔光（外色环+内白亮环+地面柔光）；主机（冷水机组 1/2）与冷却塔（1/2）体积大，双环半径缩小为标准尺寸的 2/3（绿=运行、红=故障呼吸）。光环高度自动探测设备周边室内地坪，设备基础低于地坪时（如冷冻水泵）光环自动抬升到地面上。

**演示用「状态测试」按钮**：页面左侧面板内置「状态测试」按钮，点击一次即为 10 台主设备（冷却塔 1/2、冷水机组 1/2、冷却水泵 1~3、冷冻水泵 1~3）随机分配运行（绿色光环）/ 故障（红色呼吸光环，约 30% 概率），再点一次全部清除。接入真实数据后可保留按钮用于联调对比，或在 `web/js/glb-viewer.js` 的 `DEMO_DEVICES` 数组中调整设备名单。

## 6. 旧版保留
- `legacy/index.html`：原离线单文件版（13.3 MB），双击离线可用，含 `window.RS` 的 35 台设备、总管仪表、支管流量、压差旁通阀等完整接口
- `web/` + `使用说明.md`：原 Blender 重建版源码与说明

## 7. 版本与来源
- Three.js r160（`mrdoob/three.js`）：`three.module.js`、`OrbitControls.js`、`GLTFLoader.js`、`DRACOLoader.js`、`BufferGeometryUtils.js`、`RoomEnvironment.js` 及 Draco WASM 解码器均已本地化于 `web/vendor/`，离线可用
- 轻量化工具：`@gltf-transform/cli` 4.5.1 + `meshoptimizer` + `draco3dgltf`
