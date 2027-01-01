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

window.addEventListener('resize', () => {
  const w = host.clientWidth, h = host.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
});

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  if (boxHelper) boxHelper.update();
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
