import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';

/* ============================================================
 * 制冷站三维可视化 —— 设备状态 / 投入量接口
 * ============================================================ */
const STATUS = {
  running: { key: 'running', label: '运行', color: 0x19a974, tint: 0x19a974, emissive: 0x0b5c3f, glow: 0.28 },
  stopped: { key: 'stopped', label: '停止', color: 0x8a97a6, tint: 0x8a97a6, emissive: 0x000000, glow: 0 },
  fault:   { key: 'fault',   label: '故障', color: 0xe5484d, tint: 0xe5484d, emissive: 0xc2181d, glow: 0.6 },
};
// 阀门只有开 / 关两种状态，没有开度数值
const VALVE_STATUS = {
  open:   { key: 'open',   label: '开', color: 0x19a974, tint: 0x19a974, emissive: 0x0b5c3f, glow: 0.28 },
  closed: { key: 'closed', label: '关', color: 0x8a97a6, tint: 0x8a97a6, emissive: 0x000000, glow: 0 },
};
// exact colors decoded from the .blend material names (MACAD_<HEX>_<SYSTEM>)
const PIPE_COLORS = {
  CHWS: 0x0000ff,  // 冷冻水供水 - 蓝
  CHWR: 0x00ffff,  // 冷冻水回水 - 青
  CWS:  0xf8991e,  // 冷却水供水 - 黄
  CWR:  0xed1f24,  // 冷却水回水 - 红
  LINK: 0x00ff00,  // 连接支管 - 绿
};
// 总管仪表：温度 ℃、压力 Bar；供水总管另有流量 m³/h
// anchor 取自源模型总管真实端部（红框所示：冷冻总管 x≈-21 末端、冷却总管塔侧 z≈-16 末端）
const METER_DEFS = [
  { id:'CHWS-M', name:'冷冻供水总管', system:'CHWS', anchor:[-20.9, 1.15, 10.6], fields:['temp','pressure','flow'] },
  { id:'CHWR-M', name:'冷冻回水总管', system:'CHWR', anchor:[-20.9, 0.62, 13.1], fields:['temp','pressure'] },
  // 按用户口径：红色管(CWR)=冷却供水总管，黄色管(CWS)=冷却回水总管
  // 锚点放在冷却总管顶部横向段中部（红圈所示）：红管 y≈3.0/z≈-17.6，黄管 y≈0.42/z≈-18.6
  { id:'CWS-M',  name:'冷却回水总管', system:'CWS',  anchor:[-5.0, 0.75, -18.6], fields:['temp','pressure'] },
  { id:'CWR-M',  name:'冷却供水总管', system:'CWR',  anchor:[-5.0, 3.05, -17.6], fields:['temp','pressure','flow'] },
];
// 每台主机冷冻供水支管流量：锚点取 5 条 CHWS 供水管中点（x≈-13.4，y=0.76）
// 供水管 z 依次为 -8.6 / -4.1 / 0.4 / 4.9 / 9.4，对应主机 CH-01~CH-05
const CHILLER_FLOW_DEFS = [
  { id:'CH-01-FLOW', name:'CH-01 冷冻供水', chiller:'CH-01', anchor:[-13.43, 0.76, -8.6] },
  { id:'CH-02-FLOW', name:'CH-02 冷冻供水', chiller:'CH-02', anchor:[-13.43, 0.76, -4.1] },
  { id:'CH-03-FLOW', name:'CH-03 冷冻供水', chiller:'CH-03', anchor:[-13.43, 0.76, 0.4] },
  { id:'CH-04-FLOW', name:'CH-04 冷冻供水', chiller:'CH-04', anchor:[-13.43, 0.76, 4.9] },
  { id:'CH-05-FLOW', name:'CH-05 冷冻供水', chiller:'CH-05', anchor:[-13.43, 0.76, 9.4] },
];
const CHILLER_FLOW_DEFAULT = 97; // 初始流量 m³/h（冷冻供水总管默认 486 / 5 ≈ 97）
// 压力以 Bar 显示（1 MPa = 10 bar）；旧值 0.35MPa→3.5Bar
const METER_DEFAULT = {
  'CHWS-M': { temp:7.2,  pressure:3.5, flow:486 },
  'CHWR-M': { temp:12.5, pressure:2.8 },
  'CWS-M':  { temp:37.0, pressure:2.2 },             // 冷却回水总管（黄）
  'CWR-M':  { temp:32.0, pressure:3.0, flow:620 },   // 冷却供水总管（红）
};
const METER_UNIT = { temp:'℃', pressure:'Bar', flow:'m³/h' };
// 压差旁通阀：跨接冷冻供/回水总管，两端直接焊接到总管中心线
// 供水端 CHWS 横管 (-13.95, 0.76, 11.00) / 回水端 CHWR 横管 (-13.95, 0.42, 12.64)
const BYPASS_DEF = {
  id: 'BPV-01', name: '压差旁通阀',
  supply: [-13.95, 0.76, 11.00],
  ret:    [-13.95, 0.42, 12.64],
  label:  [-15.0, 2.35, 11.8],
};
const BYPASS_DEFAULT_OPENING = 45;
const DEFAULTS = { chiller: 72, pump: 45, tower: 48 };
const UNITS = { chiller: '%', pump: 'Hz', tower: 'Hz' };
const VALUE_LABEL = { chiller: '负荷率', pump: '运行频率', tower: '风机频率' };
const VALUE_MAX = { chiller: 100, pump: 50, tower: 50 };
const statusInfo = dev => dev.type === 'valve' ? VALVE_STATUS[dev.status] : STATUS[dev.status];

const state = {
  manifest: null,
  devices: new Map(),
  meters: new Map(),
  chillerFlows: new Map(),
  bypass: null,
  selected: null,
  filter: 'all',
  spin: true,
  labels: true,
  view: 'normal',
  listeners: new Map(),
  clock: new THREE.Clock(),
};

/* ---------------- scene ---------------- */
const host = document.getElementById('canvasHost');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xe9eff5);
scene.fog = new THREE.Fog(0xe9eff5, 45, 95);

const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
camera.position.set(-24, 18, 30);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
host.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.target.set(-6, 0.6, 0);
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 4;
controls.maxDistance = 130;

scene.add(new THREE.HemisphereLight(0xffffff, 0xb9c7d4, 2.7));
const sun = new THREE.DirectionalLight(0xffffff, 2.35);
sun.position.set(-14, 26, 18);
scene.add(sun);
const fill = new THREE.DirectionalLight(0xcbe6ff, 0.75);
fill.position.set(16, 10, -18);
scene.add(fill);

const root = new THREE.Group();
scene.add(root);

// ground plane + grid
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(90, 90),
  new THREE.MeshStandardMaterial({ color: 0xdfe7ee, roughness: 0.96, metalness: 0 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.19;
scene.add(ground);
const grid = new THREE.GridHelper(80, 40, 0xb9c8d6, 0xd2dde7);
grid.position.y = -0.185;
grid.material.transparent = true;
grid.material.opacity = 0.55;
scene.add(grid);

/* ---------------- load & build ---------------- */
function buildMesh(chunk, f32, c32, u32) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(f32.subarray(chunk.pStart * 3, (chunk.pStart + chunk.pCount) * 3), 3));
  g.setAttribute('color', new THREE.BufferAttribute(c32.subarray(chunk.cStart * 3, (chunk.cStart + chunk.pCount) * 3), 3));
  g.setIndex(new THREE.BufferAttribute(u32.subarray(chunk.iStart, chunk.iStart + chunk.iCount), 1));
  g.computeVertexNormals();
  // 设备使用纯色材质（状态色），管路/场地保留源模型顶点色
  const isDevice = !['pipe', 'misc'].includes(chunk.type);
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: !isDevice, roughness: 0.62, metalness: 0.18,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.userData.chunk = chunk;
  return mesh;
}

/* ============================================================
   约克螺杆式冷水机组 —— 程序化几何（替换原主机模型）
   移植自 Desktop/组合风柜/Chiller/src/york_chiller.js
   局部坐标：X=机组长度（接管在 -X 端），Y=高度，Z=宽度（双筒 ±Z）
   放置时绕 Y 轴旋转 180°，使接管朝向 +X 总管侧；
   参数按现场四根支管端点反推：scale=0.68、Y 偏移 -0.15、Z 偏移 -0.02、
   双筒间距 0.588、接管高度 1.343/0.804（详见 buildNozzles 与放置处注释）
   ============================================================ */
function buildYorkChiller() {
  const M = {
    shell:      new THREE.MeshStandardMaterial({ color: 0x4b6b5f, roughness: 0.74, metalness: 0.16 }),
    shellDark:  new THREE.MeshStandardMaterial({ color: 0x3c594f, roughness: 0.78, metalness: 0.18 }),
    flange:     new THREE.MeshStandardMaterial({ color: 0x557468, roughness: 0.62, metalness: 0.28 }),
    motor:      new THREE.MeshStandardMaterial({ color: 0x435f55, roughness: 0.68, metalness: 0.24 }),
    cabinet:    new THREE.MeshStandardMaterial({ color: 0x466458, roughness: 0.7,  metalness: 0.2 }),
    louver:     new THREE.MeshStandardMaterial({ color: 0x2b3f38, roughness: 0.85, metalness: 0.1 }),
    steel:      new THREE.MeshStandardMaterial({ color: 0x8b9597, roughness: 0.5,  metalness: 0.7 }),
    steelDark:  new THREE.MeshStandardMaterial({ color: 0x4c5659, roughness: 0.6,  metalness: 0.55 }),
    bolt:       new THREE.MeshStandardMaterial({ color: 0xa9b2b2, roughness: 0.42, metalness: 0.82 }),
    red:        new THREE.MeshStandardMaterial({ color: 0xc63a2c, roughness: 0.55, metalness: 0.15 }),
    concrete:   new THREE.MeshStandardMaterial({ color: 0xa9aca6, roughness: 0.96, metalness: 0 }),
  };
  const model = new THREE.Group();
  function add(parent, geo, mat, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m;
  }
  function cylX(r, len, mat, x, y, z, parent, seg = 32) {
    const g = new THREE.CylinderGeometry(r, r, len, seg); g.rotateZ(Math.PI / 2);
    return add(parent, g, mat, x, y, z);
  }
  function cylY(r, len, mat, x, y, z, parent, seg = 24) {
    return add(parent, new THREE.CylinderGeometry(r, r, len, seg), mat, x, y, z);
  }
  function ringX(R, tube, mat, x, y, z, parent) {
    const g = new THREE.TorusGeometry(R, tube, 8, 48); g.rotateY(Math.PI / 2);
    return add(parent, g, mat, x, y, z);
  }
  function boltCircleX(R, count, x, y, z, parent, boltR = 0.026, len = 0.04) {
    const g = new THREE.CylinderGeometry(boltR, boltR, len, 6); g.rotateZ(Math.PI / 2);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      add(parent, g, M.bolt, x, y + Math.cos(a) * R, z + Math.sin(a) * R);
    }
  }
  function curvePipe(points, radius, mat, parent, radialSeg = 16) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    return add(parent, new THREE.TubeGeometry(curve, 48, radius, radialSeg, false), mat, 0, 0, 0);
  }
  function box(w, h, d, mat, x, y, z, parent) {
    return add(parent, new THREE.BoxGeometry(w, h, d), mat, x, y, z);
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
  function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
  function canvasTex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
  function mainCabPanelTexture() {
    const [c, ctx] = makeCanvas(512, 256);
    ctx.fillStyle = '#425a50'; ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = '#eef2ee'; ctx.font = 'bold 68px Arial, sans-serif'; ctx.fillText('YORK', 22, 80);
    ctx.fillStyle = '#233a31'; roundRect(ctx, 22, 100, 214, 68, 8); ctx.fill();
    ctx.fillStyle = '#8fe0ad'; ctx.font = 'bold 30px Consolas, monospace'; ctx.fillText('RUN', 58, 146);
    ctx.fillStyle = '#1b2b25'; roundRect(ctx, 250, 100, 238, 68, 8); ctx.fill();
    ctx.fillStyle = '#8fe0ad'; ctx.font = 'bold 26px Consolas, monospace'; ctx.fillText('CHILLER OK', 268, 146);
    ctx.fillStyle = '#d8e0dc'; ctx.font = '22px Arial, sans-serif'; ctx.fillText('CONTROL CONSOLE', 22, 214);
    return canvasTex(c);
  }
  function opBoxPanelTexture() {
    const [c, ctx] = makeCanvas(512, 512);
    ctx.fillStyle = '#3f4c47'; ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#141b18'; roundRect(ctx, 28, 28, 456, 320, 16); ctx.fill();
    ctx.fillStyle = '#f2f4f2'; ctx.font = 'bold 96px Arial, sans-serif'; ctx.fillText('YORK', 62, 152);
    ctx.fillStyle = '#0a0e0c'; roundRect(ctx, 62, 182, 388, 130, 8); ctx.fill();
    ctx.strokeStyle = '#7f9a8c'; ctx.lineWidth = 4; roundRect(ctx, 62, 182, 388, 130, 8); ctx.stroke();
    ctx.fillStyle = '#cfd8d2'; ctx.font = '26px Arial, sans-serif'; ctx.fillText('CONTROL PANEL', 48, 420);
    return canvasTex(c);
  }
  function warningTexture(text, bg = '#f2c53d', fg = '#1b1b1b') {
    const [c, ctx] = makeCanvas(256, 128);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#222'; ctx.lineWidth = 6; ctx.strokeRect(3, 3, 250, 122);
    ctx.fillStyle = fg; ctx.font = 'bold 54px Microsoft YaHei, sans-serif';
    ctx.textAlign = 'center'; ctx.fillText(text, 128, 82);
    return canvasTex(c);
  }
  // 混凝土基础
  box(5.7, 0.3, 2.65, M.concrete, 0, 0.15, 0, model);
  box(5.5, 0.04, 2.45, new THREE.MeshStandardMaterial({ color: 0x8e938e, roughness: 0.95 }), 0, 0.31, 0, model);
  // 双筒体
  const SHELL_R = 0.62, SHELL_L = 4.6, SHELL_Y = 1.25, SHELL_Z = 0.588;
  function buildShell(zPos, isFront) {
    const g = new THREE.Group(); g.position.z = zPos; model.add(g);
    cylX(SHELL_R, SHELL_L, M.shell, 0, SHELL_Y, 0, g, 56);
    [-1.55, 1.55].forEach(x => ringX(SHELL_R + 0.008, 0.022, M.shellDark, x, SHELL_Y, 0, g));
    for (const s of [-1, 1]) {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), M.shell);
      dome.scale.set(0.36, SHELL_R, SHELL_R); dome.position.set(s * SHELL_L / 2, SHELL_Y, 0); g.add(dome);
      ringX(SHELL_R, 0.05, M.flange, s * SHELL_L / 2, SHELL_Y, 0, g);
      boltCircleX(SHELL_R * 0.925, 26, s * (SHELL_L / 2 + 0.012), SHELL_Y, 0, g);
      cylY(0.055, 0.2, M.steel, s * 1.1, SHELL_Y + SHELL_R + 0.09, 0, g, 12);
      cylY(0.085, 0.03, M.steelDark, s * 1.1, SHELL_Y + SHELL_R + 0.19, 0, g, 16);
    }
    cylY(0.06, 0.14, M.steelDark, 0.6, SHELL_Y - SHELL_R - 0.05, 0, g, 12);
    const nameplate = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.21),
      new THREE.MeshBasicMaterial({ map: warningTexture('YORK', '#2d4a3f', '#ffffff'), side: THREE.DoubleSide })
    );
    nameplate.position.set(-0.2, SHELL_Y + 0.12, isFront ? SHELL_R + 0.012 : -SHELL_R - 0.012);
    if (!isFront) nameplate.rotation.y = Math.PI;
    g.add(nameplate);
  }
  buildShell(SHELL_Z, true); buildShell(-SHELL_Z, false);
  // 端部固定板 + 顶角红色吊装件
  function buildEndPlates() {
    const baseY = 0.35, halfW = 1.44, top = 1.78, cut = 0.34;
    for (const s of [-1, 1]) {
      const x = s * (SHELL_L / 2 - 0.06);
      const shape = new THREE.Shape();
      shape.moveTo(-halfW, 0); shape.lineTo(halfW, 0);
      shape.lineTo(halfW, top - cut); shape.lineTo(halfW - cut, top);
      shape.lineTo(-halfW + cut, top); shape.lineTo(-halfW, top - cut); shape.closePath();
      for (const zc of [-SHELL_Z, SHELL_Z]) {
        const hole = new THREE.Path(); hole.absarc(zc, SHELL_Y - baseY, SHELL_R + 0.025, 0, Math.PI * 2, true);
        shape.holes.push(hole);
      }
      const plate = new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false });
      plate.rotateY(Math.PI / 2); add(model, plate, M.shellDark, x, baseY, 0);
      for (const sign of [-1, 1]) {
        const pts = sign > 0 ? [[halfW, top - cut], [halfW, top], [halfW - cut, top]]
                             : [[-halfW + cut, top], [-halfW, top], [-halfW, top - cut]];
        const lug = new THREE.Shape();
        lug.moveTo(pts[0][0], pts[0][1]); lug.lineTo(pts[1][0], pts[1][1]); lug.lineTo(pts[2][0], pts[2][1]); lug.closePath();
        const h = new THREE.Path(); h.absarc(sign * (halfW - cut * 0.42), top - cut * 0.42, 0.062, 0, Math.PI * 2, true);
        lug.holes.push(h);
        const lg = new THREE.ExtrudeGeometry(lug, { depth: 0.1, bevelEnabled: false });
        lg.rotateY(Math.PI / 2); add(model, lg, M.red, x, baseY, 0);
      }
    }
  }
  buildEndPlates();
  // 支座
  function buildSupports() {
    for (const x of [-1.92, 1.92]) {
      const shape = new THREE.Shape();
      shape.moveTo(-0.82, 0); shape.lineTo(0.82, 0); shape.lineTo(0.5, 0.62); shape.lineTo(-0.5, 0.62); shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.09, bevelEnabled: false });
      geo.rotateY(Math.PI / 2); add(model, geo, M.steelDark, x, 0.34, 0);
      for (const z of [-1.03, 1.03]) {
        const leg = box(0.15, 0.5, 0.17, M.steelDark, x, 0.57, z, model);
        leg.rotation.x = z > 0 ? -0.12 : 0.12;
        box(0.32, 0.045, 0.3, M.steel, x, 0.33, z * 1.08, model);
      }
      box(0.13, 0.09, 2.2, M.steelDark, x, 0.44, 0, model);
    }
  }
  buildSupports();
  // 螺杆压缩机与电机
  function buildCompressor() {
    const g = new THREE.Group(); model.add(g); const cy = 2.4;
    cylX(0.3, 0.46, M.shellDark, -1.86, cy, 0, g, 40);
    cylX(0.33, 0.09, M.flange, -2.1, cy, 0, g, 40);
    boltCircleX(0.285, 16, -2.15, cy, 0, g, 0.027, 0.035);
    cylX(0.42, 0.1, M.flange, -1.63, cy, 0, g, 44);
    boltCircleX(0.375, 18, -1.69, cy, 0, g, 0.026, 0.035);
    cylX(0.54, 0.15, M.shellDark, -1.48, cy, 0, g, 52);
    ringX(0.55, 0.06, M.flange, -1.56, cy, 0, g);
    boltCircleX(0.5, 24, -1.59, cy, 0, g, 0.03, 0.04);
    cylX(0.47, 0.82, M.motor, -1.02, cy, 0, g, 48);
    cylX(0.25, 0.76, M.shellDark, -1.02, cy - 0.38, 0.13, g, 28);
    box(0.3, 0.2, 0.26, M.cabinet, -1.0, cy + 0.42, 0.18, g);
    cylY(0.035, 0.16, M.steel, -1.24, cy - 0.28, 0.3, g, 12);
    cylX(0.31, 0.26, M.steelDark, -0.48, cy, 0, g, 28);
    for (const x of [-0.58, -0.38]) ringX(0.32, 0.02, M.steel, x, cy, 0, g);
    cylX(0.56, 1.36, M.motor, 0.34, cy, 0, g, 56);
    for (const x of [-0.22, 0.94]) ringX(0.575, 0.05, M.shellDark, x, cy, 0, g);
    cylX(0.52, 0.12, M.shellDark, 1.06, cy, 0, g, 48);
    ringX(0.52, 0.04, M.flange, 1.13, cy, 0, g);
    for (const x of [-0.1, 0.88]) box(0.13, 0.09, 0.2, M.steelDark, x, cy + 0.57, 0, g);
    curvePipe([[-1.45,1.72,0.67],[-1.5,2.0,0.6],[-1.42,2.2,0.42],[-1.28,2.32,0.3]], 0.14, M.shellDark, g);
    curvePipe([[1.1,cy+0.12,-0.05],[1.45,2.48,-0.18],[1.6,2.05,-0.42],[1.5,1.65,-0.62],[1.3,1.5,-0.67]], 0.25, M.shellDark, g);
    for (const x of [-0.95, 0.7]) {
      box(0.16, 0.62, 0.62, M.shellDark, x, 1.98, 0, g);
      box(0.3, 0.05, 0.76, M.steel, x, 1.7, 0, g);
    }
  }
  buildCompressor();
  // 电控箱 + 操作箱
  function buildMainCabinet() {
    const g = new THREE.Group(); const w = 1.5, h = 1.52, d = 0.52;
    g.position.set(-0.95, 1.9 + h / 2, 1.02); model.add(g);
    box(w, h, d, M.cabinet, 0, 0, 0, g);
    for (let i = 0; i < 9; i++) box(w * 0.92, 0.032, 0.024, M.louver, 0, h / 2 + 0.012, -d / 2 + 0.07 + i * 0.047, g);
    for (let i = 0; i < 12; i++) box(w * 0.88, 0.05, 0.02, M.louver, 0, -h / 2 + 0.16 + i * 0.072, d / 2 + 0.013, g);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.9, 0.44),
      new THREE.MeshBasicMaterial({ map: mainCabPanelTexture(), side: THREE.DoubleSide }));
    panel.position.set(0, h / 2 - 0.3, d / 2 + 0.02); g.add(panel);
    for (let i = 0; i < 3; i++) {
      const led = cylY(0.026, 0.02, i === 0 ? M.red : M.steel, -w * 0.34 + i * 0.1, h / 2 - 0.62, d / 2 + 0.032, g, 12);
      led.rotation.x = Math.PI / 2;
    }
    box(0.16, 0.13, 0.008, new THREE.MeshBasicMaterial({ map: warningTexture('!'), side: THREE.DoubleSide }),
      w * 0.34, h / 2 - 0.62, d / 2 + 0.02, g);
    for (let i = 0; i < 11; i++) box(0.02, 0.05, d * 0.8, M.louver, -w / 2 - 0.012, -h / 2 + 0.16 + i * 0.076, 0, g);
    box(0.012, h * 0.94, 0.01, M.louver, w * 0.3, 0, d / 2 + 0.016, g);
    cylY(0.024, 0.14, M.steel, w * 0.38, -0.12, d / 2 + 0.04, g, 12);
  }
  function buildOpBox() {
    const g = new THREE.Group(); const w = 0.62, h = 0.86, d = 0.32;
    g.position.set(0.28, 2.42, 1.12); model.add(g);
    box(w, h, d, M.cabinet, 0, 0, 0, g);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.84, h * 0.62),
      new THREE.MeshBasicMaterial({ map: opBoxPanelTexture(), side: THREE.DoubleSide }));
    panel.position.set(-0.04, 0.12, d / 2 + 0.016); g.add(panel);
    const stop = cylY(0.056, 0.045, M.red, -0.12, -0.26, d / 2 + 0.04, g, 20); stop.rotation.x = Math.PI / 2;
    box(0.13, 0.12, 0.008, new THREE.MeshBasicMaterial({ map: warningTexture('!'), side: THREE.DoubleSide }),
      0.15, -0.25, d / 2 + 0.02, g);
    const lock = cylY(0.022, 0.03, M.steel, 0.22, -0.24, d / 2 + 0.025, g, 12); lock.rotation.x = Math.PI / 2;
    box(0.01, h * 0.94, 0.01, M.louver, -w * 0.44, 0, d / 2 + 0.016, g);
  }
  buildMainCabinet(); buildOpBox();
  // 进出水管口与法兰（同一端 -X）
  // 高度按现场支管反推：放置时 scale=0.68、Y 偏移 -0.15，
  // 世界高度 = 0.68*y - 0.15 → 上排 0.763（蓝/红）、下排 0.397（青/黄）
  const NOZZLE_UP_Y = 1.343, NOZZLE_LOW_Y = 0.804;
  function buildNozzles() {
    const r = 0.15, stubX = -(SHELL_L / 2 + 0.25), flangeX = -(SHELL_L / 2 + 0.5);
    for (const z of [SHELL_Z, -SHELL_Z]) {
      for (const y of [NOZZLE_UP_Y, NOZZLE_LOW_Y]) {
        cylX(r, 0.6, M.shellDark, stubX, y, z, model, 28);
        cylX(r + 0.1, 0.07, M.flange, flangeX, y, z, model, 30);
        ringX(r + 0.1, 0.018, M.steelDark, flangeX - 0.045, y, z, model);
        boltCircleX(r + 0.072, 10, flangeX - 0.05, y, z, model, 0.022, 0.022);
      }
    }
  }
  buildNozzles();
  return model;
}

function createLabel(dev) {
  const el = document.createElement('div');
  el.className = 'dlabel';
  el.dataset.id = dev.id;
  el.innerHTML = `<span class="s"></span><b>${dev.id}</b> <span class="v"></span>`;
  el.addEventListener('click', e => { e.stopPropagation(); selectDevice(dev.id); });
  document.getElementById('labels').appendChild(el);
  dev.labelEl = el;
  updateLabel(dev);
}

function updateLabel(dev) {
  if (!dev.labelEl) return;
  const s = statusInfo(dev);
  dev.labelEl.className = 'dlabel ' + dev.status;
  dev.labelEl.querySelector('.s').style.background = '#' + s.color.toString(16).padStart(6, '0');
  let v;
  if (dev.type === 'valve') v = s.label;
  else v = dev.type === 'chiller' ? Math.round(dev.value) + '%' : dev.value.toFixed(1) + 'Hz';
  dev.labelEl.querySelector('.v').textContent = v;
}

// ---------------- main pipe meters ----------------
function meterText(m) {
  const v = m.values;
  const parts = [`${v.temp.toFixed(1)}℃`, `${v.pressure.toFixed(2)}Bar`];
  if (m.fields.includes('flow')) parts.push(`${Math.round(v.flow)}m³/h`);
  return parts.join(' · ');
}
function createMeterLabel(m) {
  const el = document.createElement('div');
  el.className = 'mlabel ' + m.system.toLowerCase();
  el.dataset.id = m.id;
  el.innerHTML = `<b>${m.name}</b><span class="mv"></span>`;
  document.getElementById('meters').appendChild(el);
  m.labelEl = el;
  updateMeterLabel(m);
}
function updateMeterLabel(m) {
  if (!m.labelEl) return;
  m.labelEl.querySelector('.mv').textContent = meterText(m);
}
function buildMeters() {
  for (const def of METER_DEFS) {
    const m = { ...def, values: { ...METER_DEFAULT[def.id] }, labelEl: null };
    state.meters.set(def.id, m);
    createMeterLabel(m);
  }
}

// ---------------- per-chiller supply pipe flow ----------------
function createChillerFlowLabel(f) {
  const el = document.createElement('div');
  el.className = 'mlabel chws flowlabel';
  el.dataset.id = f.id;
  el.innerHTML = `<b>${f.name}</b><span class="mv"></span>`;
  document.getElementById('meters').appendChild(el);
  f.labelEl = el;
  updateChillerFlowLabel(f);
}
function updateChillerFlowLabel(f) {
  if (!f.labelEl) return;
  f.labelEl.querySelector('.mv').textContent = `${Math.round(f.flow)} m³/h`;
}
function buildChillerFlows() {
  for (const def of CHILLER_FLOW_DEFS) {
    const f = { ...def, flow: CHILLER_FLOW_DEFAULT, labelEl: null };
    state.chillerFlows.set(def.id, f);
    createChillerFlowLabel(f);
  }
}

// ---------------- differential pressure bypass valve ----------------
function tubeBetween(a, b, radius, material) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const dir = B.clone().sub(A);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 20), material);
  mesh.position.copy(A).add(B).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

function buildBypass(f32, c32, u32) {
  const def = BYPASS_DEF;
  const bp = { ...def, opening: BYPASS_DEFAULT_OPENING, labelEl: null };
  state.bypass = bp;

  const g = new THREE.Group();
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0x1857c8, roughness: 0.5, metalness: 0.35 });
  const s = new THREE.Vector3(...def.supply);   // 冷冻供水总管 (-13.95, 0.76, 11.00)
  const r = new THREE.Vector3(...def.ret);      // 冷冻回水总管 (-13.95, 0.42, 12.64)
  const RAD = 0.14 * 0.66;  // 旁通管半径缩小为原来的 66%
  // 90°弯头转接点：保持供水总管标高，水平走到回水总管正上方，再垂直下降接入回水管
  const corner = new THREE.Vector3(r.x, s.y, r.z);
  // ① 水平段：从冷冻总管水平引出，阀体串接在此段（管道水平穿过阀体）
  g.add(tubeBetween(s.toArray(), corner.toArray(), RAD, pipeMat));
  // ② 90°弯头：圆润过渡
  const elbow = new THREE.Mesh(new THREE.SphereGeometry(RAD, 20, 14), pipeMat);
  elbow.position.copy(corner);
  g.add(elbow);
  // ③ 垂直段：从回水总管正上方垂直接入
  g.add(tubeBetween(corner.toArray(), r.toArray(), RAD, pipeMat));

  // 阀体位于水平段中部，轴线沿水平段方向（+Z）
  const mid = s.clone().add(corner).multiplyScalar(0.5);
  const dir = corner.clone().sub(s).normalize();

  // 复用现有蝶阀几何作为旁通阀素材：取 CHV-01 (key 0-0) 的静态网格
  const valveChunk = state.manifest.chunks.find(c => c.type === 'valve' && c.key === '0-0');
  if (valveChunk) {
    const valveMesh = buildMesh(valveChunk, f32, c32, u32);
    // 归零点取阀体圆环（蝶阀本体 y<1.58）的真实中心，而非含顶部执行器的整体包围盒中心；
    // 否则圆环中心会落到管道下方，管道从圆环上方掠过。实测圆环中心 (-10.35, 1.459, 6.75)。
    const src = new THREE.Vector3(-10.35, 1.459, 6.75);
    const valveGroup = new THREE.Group();
    valveMesh.position.copy(src).multiplyScalar(-1); // 归零到模型原点
    valveGroup.add(valveMesh);
    valveGroup.scale.setScalar(1.65);                 // 放大到旁通管可见尺寸
    valveGroup.position.copy(mid);
    // 蝶阀法兰进出方向为局部 X 轴（短圆柱轴向），阀杆为局部 Y 轴。
    // 只绕竖直 Y 轴水平旋转，使局部 +X 对准旁通管方向，阀杆保持朝上。
    // 绕 Y 轴 θ 后局部 +X = (cosθ, 0, -sinθ)，令其对准 dir 的水平分量：
    const yaw = Math.atan2(-dir.z, dir.x);
    valveGroup.rotation.set(0, yaw, 0);
    valveGroup.traverse(o => {
      if (o.isMesh) {
        o.material = new THREE.MeshStandardMaterial({ color: 0x4a9e78, roughness: 0.55, metalness: 0.3 });
      }
    });
    g.add(valveGroup);
  }

  root.add(g);
  bp.group = g;

  const el = document.createElement('div');
  el.className = 'mlabel bypass';
  el.dataset.id = def.id;
  el.innerHTML = `<b>${def.name} ${def.id}</b><span class="mv"></span>`;
  document.getElementById('meters').appendChild(el);
  bp.labelEl = el;
  applyBypassOpening(bp);
}

function updateBypassLabel(bp) {
  if (!bp.labelEl) return;
  bp.labelEl.querySelector('.mv').textContent = `开度 ${Math.round(bp.opening)}%`;
}

function applyBypassOpening(bp) {
  updateBypassLabel(bp);
}

function createStatusRing(dev) {
  const r = dev.type === 'chiller' ? 1.0 : dev.type === 'tower' ? 0.9 : 0.5;
  const geo = new THREE.TorusGeometry(r, dev.type === 'valve' ? 0.035 : 0.05, 8, 40);
  const mat = new THREE.MeshBasicMaterial({ color: STATUS.running.color, transparent: true, opacity: 0.9 });
  const ring = new THREE.Mesh(geo, mat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(dev.center[0], -0.14, dev.center[2]);
  ring.visible = false; // 默认不显示；仅故障或选中时显示
  root.add(ring);
  dev.ring = ring;
}

// 圆圈只在设备故障或被选中时显示
function refreshRings() {
  for (const dev of state.devices.values()) {
    if (!dev.ring) continue;
    dev.ring.visible = dev.status === 'fault' || state.selected === dev.id;
    if (dev.ring.visible && dev.status !== 'fault') dev.ring.material.opacity = 0.9;
  }
}

async function loadScene() {
  const [manifest, bin] = await Promise.all([
    fetch('./assets/scene.json').then(r => { if (!r.ok) throw new Error('scene.json ' + r.status); return r.json(); }),
    fetch('./assets/geometry.bin').then(r => { if (!r.ok) throw new Error('geometry.bin ' + r.status); return r.arrayBuffer(); }),
  ]);
  state.manifest = manifest;
  const nv = manifest.counts.vertices, ni = manifest.counts.indices;
  const f32 = new Float32Array(bin, 0, nv * 3);
  const c32 = new Float32Array(bin, nv * 3 * 4, nv * 3);
  const u32 = new Uint32Array(bin, nv * 3 * 4 * 2, ni);

  const devByKey = new Map();
  for (const d of manifest.devices) {
    const dev = { ...d, status: d.type === 'valve' ? 'open' : 'running',
      value: d.type === 'valve' ? null : DEFAULTS[d.type], meshes: [], animMeshes: [], phase: Math.random() * 10 };
    state.devices.set(d.id, dev);
    devByKey.set(d.type + ':' + d.key, dev);
  }

  for (const chunk of manifest.chunks) {
    // 5 台主机用约克程序化模型替换，跳过原主机几何 chunk
    if (chunk.type === 'chiller') continue;
    const mesh = buildMesh(chunk, f32, c32, u32);
    // 动画部件的 id 形如 pump:CHWP-6:anim:OBPU_xxx；导出脚本的 animated 标志因 split 缺陷恒为 false，
    // 导致这些局部坐标部件堆积在世界原点形成孤立杂物。用 id 判定并强制按 pivot 归位。
    const isAnim = chunk.animated || /:anim:/.test(chunk.id || '');
    if (isAnim && chunk.pivot) mesh.position.set(chunk.pivot[0], chunk.pivot[1], chunk.pivot[2]);
    root.add(mesh);
    const dev = devByKey.get(chunk.type + ':' + chunk.key);
    if (dev) (isAnim ? dev.animMeshes : dev.meshes).push(mesh);
  }

  // 用约克螺杆机模型替换 5 台主机：绕 Y 轴 180° 使接管(-X)朝总管(+X)
  // 变换参数按支管端点精确反推：
  //   法兰本地 x=-2.85 → 世界 x=center.x+2.85*0.68=-13.97（四根管口）
  //   双筒本地 z=±0.588 → 世界 z=center.z±0.4-0.02（+0.38 蓝/青，-0.42 红/黄）
  //   接管本地 y=1.343/0.804 → 世界 y=0.763/0.397（上排蓝/红，下排青/黄）
  const YORK_SCALE = 0.68;
  for (const dev of state.devices.values()) {
    if (dev.type !== 'chiller') continue;
    const york = buildYorkChiller();
    york.scale.setScalar(YORK_SCALE);
    york.rotation.y = Math.PI;
    york.position.set(dev.center[0], -0.15, dev.center[2] - 0.02);
    york.updateMatrixWorld(true);
    dev.yorkMeshes = [];
    york.traverse(o => {
      if (!o.isMesh) return;
      o.userData.chunk = { type: 'chiller', key: dev.key }; // 保持射线选中
      // 记录材质原色（约克保留真实外观，不套用设备纯色染色）
      if (o.material.color && o.material.userData.baseColor === undefined) {
        o.material.userData.baseColor = o.material.color.getHex();
      }
      dev.yorkMeshes.push(o);
    });
    root.add(york);
  }

  scene.updateMatrixWorld(true);
  for (const dev of state.devices.values()) {
    // 标签锚点取设备真实包围盒顶部，紧贴设备，避免悬空远离
    const box = new THREE.Box3();
    for (const m of dev.meshes.concat(dev.animMeshes)) box.expandByObject(m);
    if (dev.yorkMeshes) for (const m of dev.yorkMeshes) box.expandByObject(m);
    dev.labelY = box.isEmpty() ? 1.2 : box.max.y + 0.16;
    createStatusRing(dev);
    createLabel(dev);
    applyVisual(dev);
  }
  refreshRings();
  buildMeters();
  buildChillerFlows();
  buildBypass(f32, c32, u32);
  buildUI();
  document.getElementById('loading').style.display = 'none';
  setView('normal');
  emit('ready', { devices: getDevices(), meters: getMeters(), chillerFlows: getChillerFlows(), bypass: getBypass() });
}

function setView(name) {
  const box = new THREE.Box3().setFromObject(root);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const size = box.getSize(new THREE.Vector3());
  const target = sphere.center.clone();
  controls.target.copy(target);
  const fov = camera.fov * Math.PI / 180;
  if (name === 'top') {
    // 俯视：屏幕上方对应 Three.js -Z，与 Blender 顶视图一致
    camera.up.set(0, 0, -1);
    const distV = size.z / (2 * Math.tan(fov / 2));
    const distH = size.x / (2 * Math.tan(fov / 2) * camera.aspect);
    const dist = Math.max(distV, distH) * 1.18;
    camera.position.set(target.x, target.y + dist, target.z + 0.001);
  } else {
    // 常规斜俯视：按包围球计算距离，保证整机完整入画
    camera.up.set(0, 1, 0);
    const dist = sphere.radius / Math.sin(fov / 2) * 1.08;
    const dir = new THREE.Vector3(-0.72, 0.62, 0.82).normalize();
    camera.position.copy(target).addScaledVector(dir, dist);
  }
  camera.lookAt(target);
  controls.update();
  state.view = name;
}

/* ---------------- status visual ---------------- */
function applyVisual(dev) {
  const s = statusInfo(dev);
  for (const m of dev.meshes.concat(dev.animMeshes)) {
    m.material.color.setHex(s.tint);
    m.material.emissive.setHex(s.emissive);
    m.material.emissiveIntensity = s.glow;
    // 设备状态一律为不透明纯色，避免半透明叠加效果
    m.material.transparent = false;
    m.material.opacity = 1;
  }
  // 约克主机保留真实外观（青绿筒体 / YORK 铭牌 / 红色吊装角）：
  // 运行=原色，停止=灰化，故障=红色辉光（配合状态环与标签体现）
  if (dev.yorkMeshes) {
    const gray = new THREE.Color(0x8a97a6);
    for (const m of dev.yorkMeshes) {
      const mat = m.material;
      const base = mat.userData.baseColor;
      // 贴图面板（MeshBasicMaterial）保持原貌，不灰化不染色
      if (base === undefined || !mat.color || mat.isMeshBasicMaterial) continue;
      if (dev.status === 'stopped') mat.color.copy(gray).lerp(new THREE.Color(base), 0.35);
      else mat.color.setHex(base);
      if (mat.emissive) {
        mat.emissive.setHex(dev.status === 'fault' ? 0xc2181d : 0x000000);
        mat.emissiveIntensity = dev.status === 'fault' ? 0.55 : 0;
      }
      mat.transparent = false; mat.opacity = 1;
    }
  }
  if (dev.ring) dev.ring.material.color.setHex(s.color);
  refreshRings();
  updateLabel(dev);
  if (state.selected === dev.id) updateDetail(dev);
  renderDeviceList();
}

/* ---------------- public API ---------------- */
function emit(type, detail) {
  const set = state.listeners.get(type);
  if (set) for (const cb of set) { try { cb(detail); } catch (e) { console.error('[RS] listener error', e); } }
  window.dispatchEvent(new CustomEvent('rs:' + type, { detail }));
}
function snapshot(d) {
  const s = { id: d.id, name: d.name, type: d.type, status: d.status, center: [...d.center] };
  if (d.type !== 'valve') { s.value = d.value; s.unit = UNITS[d.type]; }
  return s;
}
function getDevices() { return [...state.devices.values()].map(snapshot); }
function getDevice(id) { const d = state.devices.get(id); return d ? snapshot(d) : null; }
function meterSnapshot(m) {
  return { id: m.id, name: m.name, system: m.system, anchor: [...m.anchor],
    fields: [...m.fields], values: { ...m.values }, units: Object.fromEntries(m.fields.map(f => [f, METER_UNIT[f]])) };
}
function getMeters() { return [...state.meters.values()].map(meterSnapshot); }
function getMeter(id) { const m = state.meters.get(id); return m ? meterSnapshot(m) : null; }

// 主机冷冻供水支管流量接口
function chillerFlowSnapshot(f) {
  return { id: f.id, name: f.name, chiller: f.chiller, anchor: [...f.anchor], flow: f.flow, unit: 'm³/h' };
}
function getChillerFlows() { return [...state.chillerFlows.values()].map(chillerFlowSnapshot); }
function getChillerFlow(id) {
  const f = state.chillerFlows.get(id);
  return f ? chillerFlowSnapshot(f) : null;
}
function setChillerFlow(id, value) {
  const f = state.chillerFlows.get(id);
  if (!f) return false;
  const v = Number(value);
  if (!Number.isFinite(v)) return false;
  f.flow = Math.max(0, Math.min(20000, v)); // 0~20000 m³/h
  updateChillerFlowLabel(f);
  emit('chillerflowchange', chillerFlowSnapshot(f));
  return true;
}
function setChillerFlows(patch = {}) {
  let ok = true;
  for (const [id, value] of Object.entries(patch)) ok = setChillerFlow(id, value) && ok;
  return ok;
}
function resetChillerFlows() {
  for (const f of state.chillerFlows.values()) {
    f.flow = CHILLER_FLOW_DEFAULT;
    updateChillerFlowLabel(f);
  }
  emit('chillerflowreset', { chillerFlows: getChillerFlows() });
  return true;
}

// 压差旁通阀：只有开度 0~100%，无开/关状态
function bypassSnapshot() {
  const bp = state.bypass;
  return bp ? { id: bp.id, name: bp.name, opening: bp.opening, unit: '%',
    label: [...bp.label], supply: [...bp.supply], ret: [...bp.ret] } : null;
}
function getBypass() { return bypassSnapshot(); }
function setBypassOpening(value) {
  const bp = state.bypass;
  if (!bp) return false;
  const v = Number(value);
  if (!Number.isFinite(v)) return false;
  bp.opening = Math.max(0, Math.min(100, v));
  applyBypassOpening(bp);
  emit('bypasschange', bypassSnapshot());
  return true;
}
function resetBypass() {
  if (!state.bypass) return false;
  state.bypass.opening = BYPASS_DEFAULT_OPENING;
  applyBypassOpening(state.bypass);
  emit('bypasschange', bypassSnapshot());
  return true;
}

function setMeterValue(id, field, value) {
  const m = state.meters.get(id);
  if (!m || !m.fields.includes(field)) return false;
  const v = Number(value);
  if (!Number.isFinite(v)) return false;
  // 温度 -50~150℃，压力 0~50Bar，流量 0~20000 m³/h
  const limits = { temp: [-50, 150], pressure: [0, 50], flow: [0, 20000] };
  const [lo, hi] = limits[field];
  m.values[field] = Math.max(lo, Math.min(hi, v));
  updateMeterLabel(m);
  emit('meterchange', meterSnapshot(m));
  return true;
}
function setMeter(id, patch = {}) {
  const m = state.meters.get(id);
  if (!m) return false;
  for (const [field, value] of Object.entries(patch)) setMeterValue(id, field, value);
  return true;
}
function resetMeters() {
  for (const m of state.meters.values()) {
    m.values = { ...METER_DEFAULT[m.id] };
    updateMeterLabel(m);
  }
  for (const f of state.chillerFlows.values()) { f.flow = CHILLER_FLOW_DEFAULT; updateChillerFlowLabel(f); }
  if (state.bypass) { state.bypass.opening = BYPASS_DEFAULT_OPENING; applyBypassOpening(state.bypass); }
  emit('meterreset', { meters: getMeters(), chillerFlows: getChillerFlows(), bypass: getBypass() });
}
function setDeviceState(id, status) {
  const d = state.devices.get(id);
  if (!d) return false;
  let s = status;
  if (d.type === 'valve') {
    // 阀门仅有开 / 关状态；兼容 running / stopped 写法
    if (s === 'running') s = 'open';
    if (s === 'stopped') s = 'closed';
    if (!VALVE_STATUS[s]) return false;
  } else if (!STATUS[s]) {
    return false;
  }
  if (d.status === s) return true;
  status = s;
  d.status = status;
  applyVisual(d);
  emit('statechange', snapshot(d));
  return true;
}
function setDeviceValue(id, value) {
  const d = state.devices.get(id);
  if (!d || d.type === 'valve') return false; // 阀门没有开度属性
  const v = Number(value);
  if (!Number.isFinite(v)) return false;
  const max = VALUE_MAX[d.type];
  d.value = Math.max(0, Math.min(max, v));
  updateLabel(d);
  if (state.selected === d.id) updateDetail(d);
  renderDeviceList();
  emit('valuechange', snapshot(d));
  return true;
}
function setDevice(id, patch = {}) {
  if (patch.state !== undefined) setDeviceState(id, patch.state);
  if (patch.value !== undefined) setDeviceValue(id, patch.value);
  return state.devices.has(id);
}
function resetAll() {
  for (const d of state.devices.values()) {
    d.status = d.type === 'valve' ? 'open' : 'running';
    if (d.type !== 'valve') d.value = DEFAULTS[d.type];
    applyVisual(d);
  }
  emit('reset', { devices: getDevices() });
}
window.RS = {
  version: '1.2.0',
  setDeviceState, setDeviceValue, setDevice, getDevice, getDevices, resetAll, setView,
  setMeter, setMeterValue, getMeter, getMeters, resetMeters,
  setChillerFlow, setChillerFlows, getChillerFlow, getChillerFlows, resetChillerFlows,
  setBypassOpening, getBypass, resetBypass,
  setAll: status => {
    let ok = true;
    for (const d of state.devices.values()) {
      // 阀门只有开 / 关：运行→开，停止/故障→关
      const s = d.type === 'valve'
        ? (status === 'running' ? 'open' : 'closed')
        : status;
      ok = setDeviceState(d.id, s) && ok;
    }
    return ok;
  },
  on: (type, cb) => { if (!state.listeners.has(type)) state.listeners.set(type, new Set()); state.listeners.get(type).add(cb); return () => state.listeners.get(type).delete(cb); },
  off: (type, cb) => { const s = state.listeners.get(type); if (s) s.delete(cb); },
  STATUS_TYPES: Object.keys(STATUS),
  VALVE_STATUS_TYPES: Object.keys(VALVE_STATUS),
  DEVICE_TYPES: ['chiller', 'pump', 'tower', 'valve'],
  METER_IDS: METER_DEFS.map(m => m.id),
  CHILLER_FLOW_IDS: CHILLER_FLOW_DEFS.map(f => f.id),
  BYPASS_ID: BYPASS_DEF.id,
};

/* ---------------- UI ---------------- */
const TYPE_NAME = { chiller: '主机', pump: '水泵', tower: '冷却塔', valve: '阀门' };
function buildUI() {
  const legend = document.getElementById('legend');
  legend.innerHTML = [
    ['CHWS', '冷冻水供水'], ['CHWR', '冷冻水回水'], ['CWS', '冷却水回水'],
    ['CWR', '冷却水供水'], ['LINK', '连接支管'],
  ].map(([k, n]) => `<span><i style="background:#${PIPE_COLORS[k].toString(16).padStart(6, '0')}"></i>${n}</span>`).join('');
  document.getElementById('devCount').textContent = state.devices.size;
  renderDeviceList();
}

function renderDeviceList() {
  const list = document.getElementById('deviceList');
  if (!list) return;
  const scroll = list.scrollTop;
  const devs = [...state.devices.values()].filter(d => state.filter === 'all' || d.type === state.filter);
  list.innerHTML = devs.map(d => {
    const s = statusInfo(d);
    const v = d.type === 'valve' ? s.label
      : d.type === 'chiller' ? Math.round(d.value) + '%' : d.value.toFixed(1) + 'Hz';
    return `<div class="dev-row ${state.selected === d.id ? 'active' : ''}" data-id="${d.id}">
      <span class="dot" style="background:#${s.color.toString(16).padStart(6, '0')}"></span>
      <span class="nm">${d.name}<small>${d.id} · ${TYPE_NAME[d.type]}</small></span>
      <span class="vl">${v}</span></div>`;
  }).join('');
  list.scrollTop = scroll;
  list.querySelectorAll('.dev-row').forEach(el => el.addEventListener('click', () => selectDevice(el.dataset.id)));
}

function selectDevice(id) {
  const d = state.devices.get(id);
  if (!d) return;
  state.selected = id;
  refreshRings();
  renderDeviceList();
  updateDetail(d);
  const p = d.center;
  controls.target.set(p[0], 0.8, p[2]);
}

function updateDetail(d) {
  document.getElementById('detailEmpty').style.display = 'none';
  document.getElementById('detailBody').style.display = 'block';
  document.getElementById('detailType').textContent = TYPE_NAME[d.type];
  document.getElementById('detailName').textContent = d.name;
  document.getElementById('detailId').textContent = d.id;
  const isValve = d.type === 'valve';
  const s = statusInfo(d);
  const chip = document.getElementById('detailStatus');
  chip.textContent = s.label;
  chip.className = 'status-chip ' + d.status;

  const btns = document.querySelectorAll('.state-btn');
  if (isValve) {
    btns[0].dataset.state = 'open'; btns[0].textContent = '开';
    btns[1].dataset.state = 'closed'; btns[1].textContent = '关';
    btns[2].style.display = 'none';
  } else {
    btns[0].dataset.state = 'running'; btns[0].textContent = '运行';
    btns[1].dataset.state = 'stopped'; btns[1].textContent = '停止';
    btns[2].dataset.state = 'fault'; btns[2].textContent = '故障';
    btns[2].style.display = '';
  }
  btns.forEach(b => b.classList.toggle('active', b.dataset.state === d.status));

  document.getElementById('valueLabel').textContent = isValve ? '阀门仅开 / 关（无开度）' : VALUE_LABEL[d.type];
  document.getElementById('detailValue').textContent = isValve ? s.label
    : d.type === 'pump' || d.type === 'tower' ? d.value.toFixed(1) : Math.round(d.value);
  document.getElementById('detailUnit').textContent = isValve ? '' : UNITS[d.type];
  const slider = document.getElementById('valueSlider');
  slider.style.display = isValve ? 'none' : '';
  document.querySelector('.range-ticks').style.display = isValve ? 'none' : '';
  if (!isValve) {
    slider.max = VALUE_MAX[d.type];
    slider.value = d.value;
    document.getElementById('rangeMid').textContent = VALUE_MAX[d.type] / 2;
    document.getElementById('rangeMax').textContent = VALUE_MAX[d.type];
  }
  document.getElementById('apiSnapshot').textContent = JSON.stringify(snapshot(d), null, 2);
}

/* ---------------- events ---------------- */
document.querySelectorAll('[data-global]').forEach(b => b.addEventListener('click', () => window.RS.setAll(b.dataset.global)));
document.getElementById('btnReset').addEventListener('click', () => {
  window.RS.resetAll();
  window.RS.resetMeters();
});
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
  b.classList.add('active'); state.filter = b.dataset.filter; renderDeviceList();
}));
document.querySelectorAll('.view-btn').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.view-btn').forEach(x => x.classList.remove('active'));
  b.classList.add('active');
  setView(b.dataset.view);
  emit('viewchange', { view: b.dataset.view });
}));
document.querySelectorAll('.state-btn').forEach(b => b.addEventListener('click', () => {
  if (state.selected) window.RS.setDeviceState(state.selected, b.dataset.state);
}));
document.getElementById('valueSlider').addEventListener('input', e => {
  if (state.selected) window.RS.setDeviceValue(state.selected, e.target.value);
});
document.getElementById('chkLabels').addEventListener('change', e => {
  state.labels = e.target.checked;
  document.getElementById('labels').style.display = state.labels ? 'block' : 'none';
  document.getElementById('meters').style.display = state.labels ? 'block' : 'none';
});
document.getElementById('chkSpin').addEventListener('change', e => state.spin = e.target.checked);
document.getElementById('btnFocus').addEventListener('click', () => { if (state.selected) selectDevice(state.selected); });

renderer.domElement.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  const rect = renderer.domElement.getBoundingClientRect();
  const mouse = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );
  const ray = new THREE.Raycaster();
  ray.setFromCamera(mouse, camera);
  const hits = ray.intersectObjects(root.children.filter(o => o.isMesh && o.userData.chunk), false);
  if (hits.length) {
    const chunk = hits[0].object.userData.chunk;
    const dev = [...state.devices.values()].find(d => d.type === chunk.type && d.key === chunk.key);
    if (dev) selectDevice(dev.id);
  }
});

window.addEventListener('resize', resize);
function resize() {
  const w = host.clientWidth, h = host.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}

/* ---------------- render loop ---------------- */
const v = new THREE.Vector3();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(state.clock.getDelta(), 0.1);
  const t = state.clock.elapsedTime;
  controls.update();

  for (const dev of state.devices.values()) {
    if ((dev.status === 'running' || dev.status === 'open') && state.spin) {
      const speed = (dev.type === 'chiller' ? 0.35 + dev.value / 180
        : dev.type === 'valve' ? 0.12 : 0.25 + dev.value / 24);
      for (const m of dev.animMeshes) {
        if (dev.type === 'tower') m.rotation.y += dt * speed;
        else if (dev.type === 'pump') m.rotation.x += dt * speed * 2.2;
        else m.rotation.z += dt * speed;
      }
    }
    if (dev.status === 'fault') {
      const blink = 0.35 + 0.65 * Math.abs(Math.sin(t * 4.5));
      if (dev.ring && dev.ring.visible) dev.ring.material.opacity = blink;
      for (const m of dev.meshes.concat(dev.animMeshes)) m.material.emissiveIntensity = 0.35 + blink * 1.1;
      if (dev.yorkMeshes) for (const m of dev.yorkMeshes) if (m.material.emissive) m.material.emissiveIntensity = 0.3 + blink * 0.8;
    }
  }

  if (state.labels) {
    const w = host.clientWidth, h = host.clientHeight;
    for (const dev of state.devices.values()) {
      if (!dev.labelEl) continue;
      v.set(dev.center[0], dev.labelY ?? 1.55, dev.center[2]).project(camera);
      const visible = v.z < 1 && v.x > -1.15 && v.x < 1.15 && v.y > -1.15 && v.y < 1.15;
      dev.labelEl.style.display = visible ? 'block' : 'none';
      if (visible) {
        dev.labelEl.style.left = ((v.x + 1) / 2 * w) + 'px';
        dev.labelEl.style.top = ((-v.y + 1) / 2 * h) + 'px';
      }
    }
    for (const m of state.meters.values()) {
      if (!m.labelEl) continue;
      v.set(m.anchor[0], m.anchor[1], m.anchor[2]).project(camera);
      const visible = v.z < 1 && v.x > -1.15 && v.x < 1.15 && v.y > -1.15 && v.y < 1.15;
      m.labelEl.style.display = visible ? 'block' : 'none';
      if (visible) {
        m.labelEl.style.left = ((v.x + 1) / 2 * w) + 'px';
        m.labelEl.style.top = ((-v.y + 1) / 2 * h) + 'px';
      }
    }
    for (const f of state.chillerFlows.values()) {
      if (!f.labelEl) continue;
      v.set(f.anchor[0], f.anchor[1], f.anchor[2]).project(camera);
      const visible = v.z < 1 && v.x > -1.15 && v.x < 1.15 && v.y > -1.15 && v.y < 1.15;
      f.labelEl.style.display = visible ? 'block' : 'none';
      if (visible) {
        f.labelEl.style.left = ((v.x + 1) / 2 * w) + 'px';
        f.labelEl.style.top = ((-v.y + 1) / 2 * h) + 'px';
      }
    }
    if (state.bypass && state.bypass.labelEl) {
      const bp = state.bypass;
      v.set(bp.label[0], bp.label[1], bp.label[2]).project(camera);
      const visible = v.z < 1 && v.x > -1.15 && v.x < 1.15 && v.y > -1.15 && v.y < 1.15;
      bp.labelEl.style.display = visible ? 'block' : 'none';
      if (visible) {
        bp.labelEl.style.left = ((v.x + 1) / 2 * w) + 'px';
        bp.labelEl.style.top = ((-v.y + 1) / 2 * h) + 'px';
      }
    }
  }
  renderer.render(scene, camera);
}

resize();
loadScene().catch(err => {
  console.error(err);
  document.getElementById('loading').innerHTML = '<div>模型加载失败：' + err.message + '<br>请通过本地 HTTP 服务打开（python -m http.server）</div>';
});
animate();
