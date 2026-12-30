# 制冷站三维可视化模型（chillermodel）

基于 Blender `.blend` 场景解析并用 Three.js 重建的制冷站三维可视化网页，5 台主机已替换为约克螺杆式冷水机组模型，支持设备状态、投入量、总管仪表、支管流量、压差旁通阀与 RS 数据接口。

## 在线浏览
打开 GitHub Pages 网址（仓库 Settings → Pages 中查看，账号主页为 `https://wtuboxborg.github.io/chillermodel/`），或直接打开本仓库的 `index.html`。

## 目录结构
- `index.html` — 离线单文件版（13.3 MB，内联全部几何、材质与 Three.js，双击即可离线打开）
- `使用说明.md` — 功能说明、接口文档与模型参数
- `web/` — 源码与资源（js/main.js、css/style.css、assets/geometry.bin、assets/scene.json、vendor/three）

## 主要特性
- 35 台设备：5 台约克主机、7 台冷冻水泵、7 台冷却水泵、8 台冷却塔、8 个阀门，5 色管路
- 运行 / 停止 / 故障状态与设备动画，常规 / 俯视视角切换，高分屏适配
- 总管温压流仪表、主机冷冻供水支管流量标签、压差旁通阀 BPV-01
- 全局数据接口 `window.RS`（详见 `使用说明.md`）
