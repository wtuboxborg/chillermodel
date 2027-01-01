import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { GLTFLoader } from 'three/addons/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/DRACOLoader.js';
import { RoomEnvironment } from '../vendor/utils/RoomEnvironment.js';

const MODEL_URL = './models/chiller-room-kaihang.glb';
const MODEL_GZ_URL = './models/chiller-room-kaihang.glb.gz';
const $ = (id) => document.getElementById(id);

const host = $('canvasHost');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(host.clientWidth, host.clientHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, host.clientWidth / host.clientHeight, 0.1, 100000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.maxPolarAngle = Math.PI * 0.995;

// 光照（收敛强度，避免高光冲淡设备配色）
const hemi = new THREE.HemisphereLight(0xffffff, 0x8fa3b8, 0.86);
scene.add(hemi);
const key = new THREE.DirectionalLight(0xffffff, 1.72);
key.position.set(40, 80, 50);
scene.add(key);
const fill = new THREE.DirectionalLight(0xcfe4ff, 0.70);
fill.position.set(-60, 40, -50);
scene.add(fill);

// 基于 mrdoob/three.js RoomEnvironment 的 PBR 环境反射
let envTexture = null;
try {
  const pmrem = new THREE.PMREMGenerator(renderer);
  envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTexture;
  scene.environmentIntensity = 0.35;
  pmrem.dispose();
} catch (e) {
  console.warn('环境贴图初始化失败，使用基础光照:', e);
}

let model = null;
let grid = null;
let boxHelper = null;
let selected = null;
let stats = null;
let namedMeshes = [];
const originalColors = new Map();
const listeners = { ready: [], select: [] };

function emit(type, data) {
  (listeners[type] || []).forEach((fn) => fn(data));
}

// 自适应取景
function fitView(mode = 'normal') {
  if (!model) return;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const radius = Math.max(sphere.radius, 0.001);
  const fov = THREE.MathUtils.degToRad(camera.fov);
  const aspect = Math.max(camera.aspect, 0.1);
  const distV = radius / Math.sin(fov / 2);
  const distH = radius / Math.sin(Math.atan(Math.tan(fov / 2) * aspect));
  const dist = Math.max(distV, distH) * 1.12;

  const dir = mode === 'top'
    ? new THREE.Vector3(0, 1, 0.0001)
    : new THREE.Vector3(0.85, 0.62, 1).normalize();
  controls.target.copy(center);
  camera.position.copy(center).addScaledVector(dir, dist);
  camera.near = Math.max(dist / 1000, 0.01);
  camera.far = dist * 20;
  camera.updateProjectionMatrix();
  controls.update();
}

function focusObject(obj) {
  if (!obj) return;
  obj.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const radius = Math.max(sphere.radius, 0.05);
  const dist = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov) / 2) * 1.6;
  controls.target.copy(center);
  camera.position.copy(center).add(new THREE.Vector3(0.7, 0.55, 1).normalize().multiplyScalar(dist));
  controls.update();
  selectObject(obj);
}

function setHighlight(obj) {
  if (boxHelper) {
    scene.remove(boxHelper);
    boxHelper.geometry.dispose();
    boxHelper.material.dispose();
    boxHelper = null;
  }
  if (obj) {
    boxHelper = new THREE.BoxHelper(obj, 0x0b6e99);
    boxHelper.material.depthTest = false;
    boxHelper.renderOrder = 999;
    scene.add(boxHelper);
  }
}

function selectObject(obj) {
  selected = obj;
  setHighlight(obj);
  $('selEmpty').style.display = 'none';
  $('selBody').style.display = '';
  if (!obj) {
    $('selBody').style.display = 'none';
    $('selEmpty').style.display = '';
    $('selType').textContent = '--';
    emit('select', null);
    return;
  }
  const name = obj.name || '(未命名节点)';
  let path = name;
  let p = obj.parent;
  while (p && p !== scene) {
    if (p.name) path = p.name + ' / ' + path;
    p = p.parent;
  }
  $('selName').textContent = name;
  $('selPath').textContent = path;
  $('selType').textContent = obj.type;

  const mats = new Set();
  let tris = 0;
  obj.traverse((c) => {
    if (c.isMesh) {
      const g = c.geometry;
      if (g) tris += g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
      const m = Array.isArray(c.material) ? c.material : [c.material];
      m.forEach((x) => x && mats.add(x.name || '(未命名材质)'));
    }
  });
  $('selMat').textContent = Array.from(mats).slice(0, 4).join(', ') || '--';
  $('selTris').textContent = Math.round(tris).toLocaleString();
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  $('selDim').textContent = `${size.x.toFixed(2)} × ${size.y.toFixed(2)} × ${size.z.toFixed(2)}`;
  $('selCenter').textContent = `${center.x.toFixed(2)}, ${center.y.toFixed(2)}, ${center.z.toFixed(2)}`;
  $('btnHighlight').classList.toggle('active', originalColors.has(obj));
  emit('select', { name, path, tris: Math.round(tris), object: obj });
}

// 单构件改色（数字孪生状态绑定；克隆材质避免影响共享材质）
function setNodeColor(nameOrObj, hex) {
  const obj = typeof nameOrObj === 'string' ? findByNameExact(nameOrObj) : nameOrObj;
  if (!obj) return false;
  const meshes = [];
  obj.traverse((c) => { if (c.isMesh) meshes.push(c); });
  if (!meshes.length) return false;
  if (hex === null || hex === undefined || hex === '') {
    if (originalColors.has(obj)) {
      originalColors.get(obj).forEach((item) => {
        item.mesh.material = item.material;
      });
      originalColors.delete(obj);
    }
  } else {
    if (!originalColors.has(obj)) {
      originalColors.set(obj, meshes.map((m) => ({ mesh: m, material: m.material })));
    }
    const color = new THREE.Color(hex);
    meshes.forEach((m) => {
      if (Array.isArray(m.material)) {
        m.material = m.material.map((mat) => {
          const c = mat.clone();
          if (c.color) c.color.copy(color);
          return c;
        });
      } else if (m.material) {
        const c = m.material.clone();
        if (c.color) c.color.copy(color);
        m.material = c;
      }
    });
  }
  if (selected === obj) $('btnHighlight').classList.toggle('active', originalColors.has(obj));
  return true;
}

function findByNameExact(name) {
  if (!model) return null;
  let found = null;
  model.traverse((o) => {
    if (!found && o.name === name) found = o;
  });
  return found;
}

function findByName(keyword, limit = 100) {
  if (!model) return [];
  const kw = String(keyword || '').trim().toLowerCase();
  const out = [];
  model.traverse((o) => {
    if (out.length >= limit) return;
    if (o.name && (!kw || o.name.toLowerCase().includes(kw))) out.push(o.name);
  });
  return out;
}

function renderNodeList(filter = '') {
  const kw = filter.trim().toLowerCase();
  const list = namedMeshes.filter((n) => !kw || n.name.toLowerCase().includes(kw));
  $('nodeCount').textContent = `${list.length} / ${namedMeshes.length}`;
  const box = $('nodeList');
  box.innerHTML = '';
  const frag = document.createDocumentFragment();
  list.slice(0, 300).forEach((n) => {
    const row = document.createElement('div');
    row.className = 'dev-row node-row';
    row.innerHTML = `<span class="dot" style="background:#0f8fb5"></span><span class="nm">${escapeHtml(n.name)}</span><small>${escapeHtml(n.type)}</small>`;
    row.addEventListener('click', () => focusObject(n));
    frag.appendChild(row);
  });
  if (list.length > 300) {
    const more = document.createElement('div');
    more.className = 'empty';
    more.textContent = `仅显示前 300 项，请用上方搜索框缩小范围（共 ${list.length} 项）`;
    frag.appendChild(more);
  }
  box.appendChild(frag);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 点击拾取
let downPos = null;
renderer.domElement.addEventListener('pointerdown', (e) => { downPos = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downPos || !model) return;
  if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return;
  const rect = renderer.domElement.getBoundingClientRect();
  const mouse = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );
  const ray = new THREE.Raycaster();
  ray.setFromCamera(mouse, camera);
  const hits = ray.intersectObject(model, true);
  selectObject(hits.length ? hits[0].object : null);
});

// 控件
document.querySelectorAll('.view-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.view-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    fitView(btn.dataset.view);
  });
});
$('btnReset').addEventListener('click', () => fitView('normal'));
$('btnWire').addEventListener('click', () => {
  const on = !$('btnWire').classList.contains('active');
  $('btnWire').classList.toggle('active', on);
  if (model) model.traverse((o) => { if (o.isMesh && o.material) {
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((m) => { if ('wireframe' in m) m.wireframe = on; });
  }});
});
$('chkGrid').addEventListener('change', (e) => { if (grid) grid.visible = e.target.checked; });
$('chkEnv').addEventListener('change', (e) => { scene.environment = e.target.checked ? envTexture : null; });
$('chkRotate').addEventListener('change', (e) => { controls.autoRotate = e.target.checked; controls.autoRotateSpeed = 0.6; });
$('nodeSearch').addEventListener('input', (e) => renderNodeList(e.target.value));
$('btnFocus').addEventListener('click', () => focusObject(selected));
$('btnHighlight').addEventListener('click', () => {
  if (!selected) return;
  const on = !originalColors.has(selected);
  setNodeColor(selected, on ? '#19a974' : null);
});

// 状态测试：为各设备随机分配 运行（绿色光环）/ 故障（红色呼吸光环），再次点击清除
const DEMO_DEVICES = [
  '冷却塔1', '冷却塔2', '冷水机组1', '冷水机组2',
  '冷却水泵1', '冷却水泵2', '冷却水泵3',
  '冷冻水泵1', '冷冻水泵2', '冷冻水泵3'
];
$('btnStatusDemo').addEventListener('click', () => {
  const btn = $('btnStatusDemo');
  const on = !btn.classList.contains('active');
  btn.classList.toggle('active', on);
  if (!on) {
    DEMO_DEVICES.forEach((n) => disposeStatusHalo(n));
    return;
  }
  let running = 0, fault = 0;
  DEMO_DEVICES.forEach((n) => {
    const isFault = Math.random() < 0.3; // 约 30% 概率故障
    if (setDeviceStatus(n, isFault ? 'fault' : 'running')) {
      isFault ? fault++ : running++;
    }
  });
  console.info(`[状态测试] 运行 ${running} 台 · 故障 ${fault} 台`);
});

window.addEventListener('resize', () => {
  const w = host.clientWidth, h = host.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
});

// ===== 设备状态光环：运行 = 绿色常亮，故障 = 红色呼吸 =====
const STATUS_COLORS = { running: '#35d461', fault: '#ff4d4f' };
const STATUS_SYNONYMS = {
  running: ['running', 'run', 'on', 'normal', 'start', '运行', '运行中', '正常', '开启'],
  fault: ['fault', 'error', 'alarm', 'warning', '故障', '报警', '告警', '异常'],
  clear: ['off', 'stop', 'clear', 'none', '停机', '停止', '清除', '复位', 'null']
};
let statusClock = null;
const statusHalos = new Map(); // 设备名 -> { group, soft, outer, inner, status, r }
// 大型设备（主机 / 冷却塔）体积大，双环 + 柔光过于庞大，仅显示贴底座的小色环
const SMALL_HALO_DEVICES = new Set(['冷水机组1', '冷水机组2', '冷却塔1', '冷却塔2']);

// 向下射线探测设备周边地面高度（返回 null 表示未探测到，沿用包围盒底部）
function detectGroundY(box, center, r) {
  try {
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const cands = [];
    for (let a = 0; a < 8; a++) {
      const rad = a * Math.PI / 4;
      ray.set(
        new THREE.Vector3(center.x + Math.cos(rad) * (r + 0.4), box.max.y + 0.3, center.z + Math.sin(rad) * (r + 0.4)),
        down
      );
      const hits = ray.intersectObject(model, true);
      for (const h of hits) {
        // 只取设备基准面附近或略低的表面，排除顶部管道等高处构件
        if (h.point.y <= box.min.y + 0.15 && h.point.y >= box.min.y - 1.0) { cands.push(h.point.y); break; }
      }
    }
    return cands.length ? Math.max(...cands) : null;
  } catch (e) {
    return null;
  }
}

function statusTexture(hex) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const col = new THREE.Color(hex);
  const rgb = `${Math.round(col.r * 255)},${Math.round(col.g * 255)},${Math.round(col.b * 255)}`;
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0.0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.55, `rgba(${rgb},0.35)`);
  grad.addColorStop(0.8, `rgba(${rgb},0.18)`);
  grad.addColorStop(1.0, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function disposeStatusHalo(name) {
  const h = statusHalos.get(name);
  if (!h) return;
  scene.remove(h.group);
  h.group.traverse((o) => {
    if (o.isMesh) {
      o.geometry.dispose();
      if (o.material.map) o.material.map.dispose();
      o.material.dispose();
    }
  });
  statusHalos.delete(name);
}

function normalizeStatus(status) {
  const s = String(status ?? 'clear').trim().toLowerCase();
  for (const [key, words] of Object.entries(STATUS_SYNONYMS)) {
    if (words.includes(s)) return key;
  }
  return null;
}

function buildStatusHalo(name, status) {
  const root = findByNameExact(name);
  if (!root) return false;
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) return false;
  disposeStatusHalo(name);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const r = Math.max(size.x, size.z) * 0.75;
  // 光环高度：默认取设备包围盒底部；若设备基础低于室内地坪（如冷冻水泵，包围盒含地面以下部分），
  // 则向下探测设备周边地面高度，把光环抬升到地面上
  let y = box.min.y + 0.04;
  const groundY = detectGroundY(box, center, r);
  if (groundY !== null && groundY > box.min.y + 0.05) y = groundY + 0.04;
  const hex = STATUS_COLORS[status];
  const smallOnly = SMALL_HALO_DEVICES.has(name); // 大型设备（主机/冷却塔）仅显示小环

  const group = new THREE.Group();
  if (smallOnly) {
    // 仅一个贴底座的小色环（随状态绿/红），普通混合保证在明亮地面上颜色可辨
    const inner = new THREE.Mesh(
      new THREE.RingGeometry(r * 0.72, r * 0.82, 96),
      new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
    );
    inner.rotation.x = -Math.PI / 2;
    inner.position.set(center.x, y + 0.01, center.z);
    inner.renderOrder = 11;
    group.add(inner);
    scene.add(group);
    statusHalos.set(name, { group, soft: null, outer: null, inner, status, r, smallOnly: true });
    return true;
  }
  const soft = new THREE.Mesh(
    new THREE.PlaneGeometry(r * 4.4, r * 4.4),
    new THREE.MeshBasicMaterial({ map: statusTexture(hex), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
  );
  soft.rotation.x = -Math.PI / 2;
  soft.position.set(center.x, y, center.z);
  soft.renderOrder = 10;
  const outer = new THREE.Mesh(
    new THREE.RingGeometry(r * 1.18, r * 1.34, 96),
    new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
  );
  outer.rotation.x = -Math.PI / 2;
  outer.position.set(center.x, y + 0.01, center.z);
  outer.renderOrder = 11;
  const inner = new THREE.Mesh(
    new THREE.RingGeometry(r * 0.72, r * 0.80, 96),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
  );
  inner.rotation.x = -Math.PI / 2;
  inner.position.set(center.x, y + 0.01, center.z);
  inner.renderOrder = 11;
  group.add(soft, outer, inner);
  scene.add(group);
  statusHalos.set(name, { group, soft, outer, inner, status, r });
  return true;
}

function updateStatusHalos(t) {
  for (const h of statusHalos.values()) {
    if (h.status === 'fault') {
      // 呼吸：缩放 + 亮度起伏（约 3 秒一个周期）
      const p = 0.62 + 0.38 * Math.sin(t * 2.0 - 1.4);
      if (h.soft) { h.soft.scale.setScalar(1 + 0.14 * p); h.soft.material.opacity = 0.4 + 0.5 * p; }
      if (h.outer) h.outer.material.opacity = 0.4 + 0.5 * p;
      if (h.smallOnly) {
        // 小环呼吸：亮度 + 轻微缩放
        h.inner.material.opacity = 0.45 + 0.5 * p;
        h.inner.scale.setScalar(1 + 0.06 * p);
      } else {
        h.inner.material.opacity = 0.3 + 0.4 * p;
      }
    } else {
      // 运行：常亮，内环缓慢旋转
      h.inner.rotation.z = t * 0.6;
    }
  }
}

function setDeviceStatus(nameOrObj, status) {
  const name = typeof nameOrObj === 'string' ? nameOrObj : (nameOrObj && nameOrObj.name);
  if (!name) return false;
  const key = normalizeStatus(status);
  if (!key) { console.warn('[RS_GLB] 未知状态:', status, '（可用: running / fault / null）'); return false; }
  if (key === 'clear') { disposeStatusHalo(name); return true; }
  return buildStatusHalo(name, key);
}

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  if (boxHelper) boxHelper.update();
  if (statusHalos.size) {
    if (!statusClock) statusClock = new THREE.Clock();
    updateStatusHalos(statusClock.getElapsedTime());
  }
  renderer.render(scene, camera);
}
animate();

// 外部数字孪生接口
window.RS_GLB = {
  getScene: () => model,
  getStats: () => stats,
  getSelected: () => selected,
  findByName,
  findByNameExact,
  focusByName: (name) => { const o = findByNameExact(name); if (o) focusObject(o); return !!o; },
  highlightByName: (name) => { const o = findByNameExact(name); if (!o) return false; selectObject(o); return true; },
  setNodeColor,
  resetNodeColor: (name) => setNodeColor(name, null),
  setDeviceStatus,
  getDeviceStatus: (name) => statusHalos.get(name)?.status || null,
  clearDeviceStatuses: () => { Array.from(statusHalos.keys()).forEach(disposeStatusHalo); return true; },
  setView: (mode) => {
    document.querySelectorAll('.view-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === mode));
    fitView(mode);
  },
  fitView,
  setWireframe: (on) => {
    const btn = $('btnWire');
    if (btn.classList.contains('active') !== !!on) btn.click();
  },
  on: (type, fn) => { (listeners[type] || (listeners[type] = [])).push(fn); return () => { listeners[type] = listeners[type].filter((f) => f !== fn); }; },
  getCamera: () => camera,
  getControls: () => controls,
  ready: false
};

// 加载 GLB：优先下载 gzip 压缩版（约 1.3MB），浏览器端解压后交给 GLTFLoader + Draco 解码
function setProgress(pct, text) {
  $('progressBar').style.width = Math.min(100, Math.max(0, pct)) + '%';
  $('loadingPct').textContent = pct + '%';
  if (text) $('loadingText').textContent = text;
}

async function fetchModelBuffer(url, isGzip) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  const total = Number(res.headers.get('content-length') || 0);
  if (!isGzip || typeof DecompressionStream === 'undefined') {
    const buf = await res.arrayBuffer();
    setProgress(100, '正在解码三维模型…');
    return { buffer: buf, bytes: buf.byteLength };
  }
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    if (total > 0) setProgress(Math.round(loaded / total * 100), '正在下载轻量化模型…');
  }
  const packed = new Uint8Array(loaded);
  let offset = 0;
  for (const c of chunks) { packed.set(c, offset); offset += c.length; }
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  setProgress(100, '正在解码三维模型…');
  return { buffer, bytes: loaded };
}

async function loadModelBuffer() {
  try {
    return await fetchModelBuffer(MODEL_GZ_URL, true);
  } catch (e) {
    console.warn('gzip 模型不可用，回退到原始 GLB:', e);
    return await fetchModelBuffer(MODEL_URL, false);
  }
}

const loadStart = performance.now();
const loader = new GLTFLoader();
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('./web/vendor/draco/gltf/');
dracoLoader.setDecoderConfig({ type: 'wasm' });
loader.setDRACOLoader(dracoLoader);

function onModelLoaded(gltf, bytes) {
  model = gltf.scene;
  model.updateMatrixWorld(true);
  scene.add(model);

  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  grid = new THREE.GridHelper(Math.max(size.x, size.z) * 1.4, 40, 0xb9c6d4, 0xd7e0ea);
  grid.position.set(center.x, box.min.y - 0.02, center.z);
  grid.visible = $('chkGrid').checked;
  scene.add(grid);

  let meshes = 0, tris = 0, nodeCount = 0;
  const mats = new Set(), tex = new Set();
  namedMeshes = [];
  model.traverse((o) => {
    nodeCount++;
    if (o.name) namedMeshes.push(o);
    if (o.isMesh) {
      meshes++;
      const g = o.geometry;
      if (g) tris += g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach((m) => {
        if (!m) return;
        mats.add(m);
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap']) {
          if (m[k]) tex.add(m[k]);
        }
      });
    }
  });

  stats = {
    nodes: nodeCount, meshes, triangles: Math.round(tris),
    materials: mats.size, textures: tex.size,
    size: [size.x, size.y, size.z], center: [center.x, center.y, center.z]
  };
  $('statNodes').textContent = nodeCount.toLocaleString();
  $('statMeshes').textContent = meshes.toLocaleString();
  $('statTris').textContent = Math.round(tris).toLocaleString();
  $('statMats').textContent = mats.size;
  $('statTex').textContent = tex.size;
  $('statDim').textContent = `${size.x.toFixed(1)}×${size.y.toFixed(1)}×${size.z.toFixed(1)}`;
  const elapsed = ((performance.now() - loadStart) / 1000).toFixed(2);
  $('statSize').textContent = (bytes / 1e6).toFixed(2) + ' MB · ' + elapsed + 's';
  renderNodeList();
  fitView('normal');

  $('loading').style.display = 'none';
  window.RS_GLB.ready = true;
  emit('ready', stats);
  console.info('[RS_GLB] 模型加载完成，耗时 ' + elapsed + ' s', stats);
}

loadModelBuffer()
  .then(({ buffer, bytes }) => new Promise((resolve, reject) => loader.parse(buffer, './', resolve, reject))
    .then((gltf) => onModelLoaded(gltf, bytes)))
  .catch((err) => {
    console.error(err);
    $('loading').style.display = 'none';
    $('errorBox').style.display = '';
    $('errorBox').textContent = '模型加载失败：' + (err?.message || err) + '。请通过本地 HTTP 服务或 GitHub Pages 打开（浏览器禁止 file:// 直接读取 GLB）。';
  });
