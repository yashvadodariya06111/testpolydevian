import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// ----------------- Tag palette -----------------
const TAG_COLORS = {
  'Politics':    '#ff5a7a',
  'Sports':      '#6ee7a7',
  'Esports':     '#b06bff',
  'Geopolitics': '#ffa85c',
  'Crypto':      '#ffd166',
  'World':       '#7df9ff',
  'Trump':       '#ff7a5a',
  'Culture':     '#ff8fc0',
  'Tech':        '#5eead4',
  'Middle East': '#d4a773',
  'Soccer':      '#a7f36a',
  'Iran':        '#8ab4f8',
  'Israel':      '#bde0fe',
  'Elections':   '#ff9ecb',
  'Ukraine':     '#ffe066',
  'Bitcoin':     '#f7931a',
  'Business':    '#c7b9ff',
  'Finance':     '#9bf6ff',
  'Economy':     '#caffbf',
  'Other':       '#8a97b8',
};

function tagColor(tag) {
  if (TAG_COLORS[tag]) return TAG_COLORS[tag];
  // Stable hash -> HSL
  let h = 0;
  for (let i = 0; i < tag.length; i++) h = (h * 31 + tag.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  return `hsl(${hue}, 70%, 65%)`;
}

// ----------------- Utils -----------------
const fmt = (n) => {
  if (n == null || isNaN(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (abs >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (abs >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return n.toFixed(0);
};

const fmtUSD = (n) => n == null ? '—' : '$' + fmt(n);

const fmtDate = (iso) => {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch { return '—'; }
};

// Fibonacci sphere point
function fibPoint(i, n, radius) {
  const phi = Math.acos(1 - 2 * (i + 0.5) / n);
  const theta = Math.PI * (1 + Math.sqrt(5)) * i;
  return new THREE.Vector3(
    radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.sin(phi) * Math.sin(theta),
    radius * Math.cos(phi),
  );
}

function mulberry32(seed) {
  return function() {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// Radial gradient sprite texture for glow halo
function makeGlowTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size/2, size/2, 0, size/2, size/2, size/2);
  grad.addColorStop(0.0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.18, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.28)');
  grad.addColorStop(0.75, 'rgba(255,255,255,0.06)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Star texture for particles
function makeStarTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size/2, size/2, 0, size/2, size/2, size/2);
  grad.addColorStop(0.0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

// ----------------- State -----------------
const state = {
  events: [],
  nodes: [],
  hovered: null,
  selected: null,
  autorotate: true,
  tagFilter: new Set(), // empty = show all
  searchText: '',
  glowTex: null,
};

// ----------------- Scene setup -----------------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#02030a');
scene.fog = new THREE.FogExp2('#02030a', 0.0016);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 5000);
camera.position.set(0, 90, 520);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.minDistance = 25;
controls.maxDistance = 1400;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.18;
controls.rotateSpeed = 0.5;
controls.zoomSpeed = 0.9;
controls.panSpeed = 0.6;

// Mild ambient + subtle directional for core sphere shading
scene.add(new THREE.AmbientLight(0xffffff, 0.35));
const key = new THREE.DirectionalLight(0xbfd7ff, 0.65);
key.position.set(60, 120, 80);
scene.add(key);

// ----------------- Cosmic background -----------------

// Layered starfield
function buildStars(count, radius, color, sizeMul) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const rnd = mulberry32(42 + count);
  const base = new THREE.Color(color);
  for (let i = 0; i < count; i++) {
    // random point on sphere
    const u = rnd() * 2 - 1;
    const t = rnd() * Math.PI * 2;
    const r = radius * (0.85 + rnd() * 0.3);
    const s = Math.sqrt(1 - u * u);
    pos[i*3+0] = r * s * Math.cos(t);
    pos[i*3+1] = r * s * Math.sin(t);
    pos[i*3+2] = r * u;
    const tint = 0.6 + rnd() * 0.4;
    const c = base.clone().multiplyScalar(tint);
    // Slight hue jitter
    const hsl = { h:0, s:0, l:0 };
    c.getHSL(hsl);
    c.setHSL((hsl.h + (rnd()-0.5)*0.08 + 1) % 1, hsl.s, hsl.l);
    col[i*3+0] = c.r; col[i*3+1] = c.g; col[i*3+2] = c.b;
    sizes[i] = (0.6 + rnd() * 2.4) * sizeMul;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: makeStarTexture() },
      uTime: { value: 0 },
    },
    vertexShader: `
      attribute float size;
      varying vec3 vColor;
      varying float vTwinkle;
      uniform float uTime;
      void main() {
        vColor = color;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = -mv.z;
        gl_PointSize = size * (300.0 / d);
        gl_Position = projectionMatrix * mv;
        vTwinkle = 0.7 + 0.3 * sin(uTime * 1.6 + position.x * 0.02 + position.y * 0.03);
      }
    `,
    fragmentShader: `
      uniform sampler2D map;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vec4 tex = texture2D(map, gl_PointCoord);
        gl_FragColor = vec4(vColor * vTwinkle, tex.a);
        if (gl_FragColor.a < 0.02) discard;
      }
    `,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  return new THREE.Points(geo, mat);
}

const stars1 = buildStars(1800, 2200, '#dfe9ff', 0.7);
const stars2 = buildStars(900,  1500, '#b0c7ff', 0.6);
const stars3 = buildStars(400,  900,  '#ffd9c0', 0.9);
scene.add(stars1, stars2, stars3);

// Distant nebula clouds — additive glow planes
function addNebula(color, size, pos) {
  const tex = makeGlowTexture();
  const mat = new THREE.SpriteMaterial({
    map: tex,
    color,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    depthTest: false,
  });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(size, size, 1);
  sp.position.copy(pos);
  sp.renderOrder = -1;
  scene.add(sp);
  return sp;
}

addNebula('#2a1550', 1400, new THREE.Vector3(-1200, 200, -1600));
addNebula('#0e2a5a', 1300, new THREE.Vector3( 1300, -300, -1800));
addNebula('#4a143a', 1200, new THREE.Vector3( -900, -600, 1500));
addNebula('#0f3e4a', 1100, new THREE.Vector3( 1000,  800, 1100));

// Central core — a subtle sun/black-hole suggestion
function addCore() {
  const tex = makeGlowTexture();
  const mat = new THREE.SpriteMaterial({
    map: tex,
    color: '#7df9ff',
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const halo = new THREE.Sprite(mat);
  halo.scale.set(36, 36, 1);
  scene.add(halo);

  const mat2 = mat.clone();
  mat2.color = new THREE.Color('#b06bff');
  mat2.opacity = 0.32;
  const halo2 = new THREE.Sprite(mat2);
  halo2.scale.set(74, 74, 1);
  scene.add(halo2);

  // dense core
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(1.6, 32, 32),
    new THREE.MeshBasicMaterial({ color: '#ffffff' })
  );
  scene.add(core);
  return { halo, halo2, core };
}
const core = addCore();

// ----------------- Event nodes -----------------
state.glowTex = makeGlowTexture();

function sizeForVolume(v) {
  const x = Math.log10(Math.max(1, v));
  // vol 1 -> 0, vol 1e9 -> 9
  return 0.55 + x * 0.38; // ~0.55 - ~4.0
}

function buildEventNodes(events) {
  // Group by tag
  const byTag = new Map();
  for (const e of events) {
    const t = e.tag || 'Other';
    if (!byTag.has(t)) byTag.set(t, []);
    byTag.get(t).push(e);
  }
  // Keep top-N tags as distinct clusters, merge the rest into "Other"
  const sortedTags = [...byTag.entries()].sort((a, b) => b[1].length - a[1].length);
  const TOP = 22;
  if (sortedTags.length > TOP) {
    const other = [];
    for (let i = TOP; i < sortedTags.length; i++) other.push(...sortedTags[i][1]);
    const existingOther = byTag.get('Other') || [];
    const merged = existingOther.concat(other);
    const tagListTrimmed = sortedTags.slice(0, TOP).filter(([t]) => t !== 'Other');
    tagListTrimmed.push(['Other', merged]);
    tagListTrimmed.sort((a, b) => b[1].length - a[1].length);
    sortedTags.length = 0;
    sortedTags.push(...tagListTrimmed);
  }
  const tagList = sortedTags;
  const N = tagList.length;

  const nodes = [];
  const clusterRadius = 260;
  tagList.forEach(([tag, evs], i) => {
    // Cluster center via Fibonacci sphere
    const center = fibPoint(i, N, clusterRadius);
    const color = new THREE.Color(tagColor(tag));

    const rnd = mulberry32(0x9E3779B9 ^ i);
    // Cluster spread grows slightly with cluster size
    const spread = 22 + Math.sqrt(evs.length) * 4.2;

    // Sort events within cluster by volume to place bigger closer to center
    const sorted = evs.slice().sort((a, b) => (b.volume || 0) - (a.volume || 0));
    sorted.forEach((e, j) => {
      const t = j / Math.max(1, sorted.length - 1);
      // Local offset — disc-ish around center, some depth
      const ang = rnd() * Math.PI * 2;
      const rr = Math.pow(rnd(), 0.7) * spread * (0.25 + t);
      const local = new THREE.Vector3(
        Math.cos(ang) * rr,
        (rnd() - 0.5) * spread * 0.45,
        Math.sin(ang) * rr
      );

      // Orient local disc roughly tangent to center direction
      const up = center.clone().normalize();
      const any = Math.abs(up.y) > 0.95 ? new THREE.Vector3(1,0,0) : new THREE.Vector3(0,1,0);
      const right = new THREE.Vector3().crossVectors(up, any).normalize();
      const fwd   = new THREE.Vector3().crossVectors(right, up).normalize();
      const world = new THREE.Vector3()
        .add(right.multiplyScalar(local.x))
        .add(up.multiplyScalar(local.y))
        .add(fwd.multiplyScalar(local.z))
        .add(center);

      const size = sizeForVolume(e.volume);

      // Node group
      const group = new THREE.Group();
      group.position.copy(world);

      // Core glowing sphere — whiter for high-volume events
      const volT = Math.min(1, Math.log10(Math.max(1, e.volume)) / 9);
      const coreColor = color.clone().lerp(new THREE.Color('#ffffff'), 0.35 + volT * 0.4);
      const coreMat = new THREE.MeshBasicMaterial({
        color: coreColor,
        transparent: true,
        opacity: 0.98,
      });
      const coreMesh = new THREE.Mesh(
        new THREE.SphereGeometry(size, 20, 20),
        coreMat
      );
      group.add(coreMesh);

      // Halo sprite
      const haloMat = new THREE.SpriteMaterial({
        map: state.glowTex,
        color,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      });
      const halo = new THREE.Sprite(haloMat);
      const haloSize = size * 2.8;
      halo.scale.set(haloSize, haloSize, 1);
      group.add(halo);

      // Outer halo sprite (softer, wider) — only for high-volume events
      let halo2 = null, halo2Size = 0;
      if (e.volume > 500_000) {
        const haloMat2 = haloMat.clone();
        haloMat2.opacity = 0.22;
        halo2 = new THREE.Sprite(haloMat2);
        halo2Size = size * 5.0;
        halo2.scale.set(halo2Size, halo2Size, 1);
        group.add(halo2);
      }

      // Raycast proxy (invisible enlarged sphere) for easier hover
      const pick = new THREE.Mesh(
        new THREE.SphereGeometry(Math.max(size * 1.6, 1.5), 8, 8),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      pick.userData.isPick = true;
      group.add(pick);

      // Orbital drift parameters
      const orbitAxis = new THREE.Vector3(rnd()-0.5, rnd()-0.5, rnd()-0.5).normalize();
      const orbitSpeed = 0.04 + rnd() * 0.08;
      const phase = rnd() * Math.PI * 2;
      const pulseSpeed = 0.7 + rnd() * 1.1;

      scene.add(group);
      const node = {
        event: e,
        group,
        coreMesh,
        halo,
        halo2,
        pick,
        basePos: world.clone(),
        size,
        color,
        tag,
        haloSize,
        halo2Size,
        orbitAxis,
        orbitSpeed,
        phase,
        pulseSpeed,
        visible: true,
      };
      pick.userData.node = node;
      nodes.push(node);
    });
  });

  return { nodes, tagList };
}

// ----------------- Postprocessing -----------------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.85,  // strength
  0.65,  // radius
  0.35   // threshold (higher -> only bright pixels bloom)
);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ----------------- HUD -----------------
const hud = {
  loader: document.getElementById('loader'),
  loaderSub: document.getElementById('loaderSub'),
  stEvents: document.getElementById('stEvents'),
  stVol: document.getElementById('stVol'),
  stVol24: document.getElementById('stVol24'),
  stTags: document.getElementById('stTags'),
  legend: document.getElementById('legend'),
  tooltip: document.getElementById('tooltip'),
  detail: document.getElementById('detail'),
  detailClose: document.getElementById('detailClose'),
  detailTitle: document.getElementById('detailTitle'),
  detailTag: document.getElementById('detailTag'),
  detailIcon: document.getElementById('detailIcon'),
  detailVol: document.getElementById('detailVol'),
  detailVol24: document.getElementById('detailVol24'),
  detailLiq: document.getElementById('detailLiq'),
  detailMarkets: document.getElementById('detailMarkets'),
  detailProb: document.getElementById('detailProb'),
  detailEnds: document.getElementById('detailEnds'),
  detailLink: document.getElementById('detailLink'),
  ts: document.getElementById('ts'),
  search: document.getElementById('search'),
  btnAutorotate: document.getElementById('btnAutorotate'),
  btnReset: document.getElementById('btnReset'),
};

function renderLegend(tagList) {
  const frag = document.createDocumentFragment();
  const title = document.createElement('div');
  title.className = 'legend-title';
  title.textContent = 'Galaxies';
  frag.appendChild(title);
  tagList.forEach(([tag, evs]) => {
    const row = document.createElement('div');
    row.className = 'legend-item';
    row.innerHTML = `
      <span class="swatch" style="background:${tagColor(tag)};color:${tagColor(tag)}"></span>
      <span class="lbl">${tag}</span>
      <span class="cnt">${evs.length}</span>
    `;
    row.addEventListener('click', () => {
      if (state.tagFilter.has(tag)) state.tagFilter.delete(tag);
      else state.tagFilter.add(tag);
      // If all tags are in filter (meaning none should show), clear -> show all
      if (state.tagFilter.size === tagList.length) state.tagFilter.clear();
      applyFilter();
      updateLegendState(tagList);
    });
    frag.appendChild(row);
  });
  hud.legend.innerHTML = '';
  hud.legend.appendChild(frag);
  updateLegendState(tagList);
}

function updateLegendState(tagList) {
  const items = hud.legend.querySelectorAll('.legend-item');
  items.forEach((el, i) => {
    const tag = tagList[i][0];
    // Active = not muted. If filter is empty all are active.
    const muted = state.tagFilter.size > 0 && !state.tagFilter.has(tag);
    el.classList.toggle('muted', muted);
  });
}

function applyFilter() {
  const q = state.searchText.trim().toLowerCase();
  for (const n of state.nodes) {
    const tagOk = state.tagFilter.size === 0 || state.tagFilter.has(n.tag);
    const textOk = !q || n.event.title.toLowerCase().includes(q) ||
                         (n.tag && n.tag.toLowerCase().includes(q));
    const v = tagOk && textOk;
    n.visible = v;
    n.group.visible = v;
  }
}

function showTooltip(x, y, node) {
  const e = node.event;
  const prob = e.prob != null ? (e.prob * 100).toFixed(1) + '%' : '—';
  hud.tooltip.innerHTML = `
    <div class="t-tag" style="color:${tagColor(node.tag)}">${node.tag}</div>
    <div class="t-title">${escapeHtml(e.title)}</div>
    <div class="t-row"><span>Volume</span><span>${fmtUSD(e.volume)}</span></div>
    <div class="t-row"><span>24h</span><span>${fmtUSD(e.volume24hr)}</span></div>
    <div class="t-row"><span>Top outcome</span><span>${prob}</span></div>
    <div class="t-row"><span>Ends</span><span>${fmtDate(e.endDate)}</span></div>
  `;
  hud.tooltip.classList.remove('hidden');
  const pad = 16;
  const tw = hud.tooltip.offsetWidth;
  const th = hud.tooltip.offsetHeight;
  let nx = x + pad, ny = y + pad;
  if (nx + tw > window.innerWidth - 8) nx = x - tw - pad;
  if (ny + th > window.innerHeight - 8) ny = y - th - pad;
  hud.tooltip.style.left = nx + 'px';
  hud.tooltip.style.top = ny + 'px';
}

function hideTooltip() {
  hud.tooltip.classList.add('hidden');
}

function showDetail(node) {
  const e = node.event;
  hud.detailTitle.textContent = e.title;
  hud.detailTag.textContent = node.tag;
  hud.detailTag.style.color = tagColor(node.tag);
  if (e.icon) {
    hud.detailIcon.src = e.icon;
    hud.detailIcon.style.display = '';
  } else {
    hud.detailIcon.style.display = 'none';
  }
  hud.detailVol.textContent = fmtUSD(e.volume);
  hud.detailVol24.textContent = fmtUSD(e.volume24hr);
  hud.detailLiq.textContent = fmtUSD(e.liquidity);
  hud.detailMarkets.textContent = e.numMarkets ?? '—';
  hud.detailProb.textContent = e.prob != null ? (e.prob * 100).toFixed(1) + '%' : '—';
  hud.detailEnds.textContent = fmtDate(e.endDate);
  hud.detailLink.href = e.slug ? `https://polymarket.com/event/${e.slug}` : 'https://polymarket.com/';
  hud.detail.classList.remove('hidden');
  state.selected = node;
}

function hideDetail() {
  hud.detail.classList.add('hidden');
  state.selected = null;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
}

// ----------------- Interaction -----------------
const raycaster = new THREE.Raycaster();
raycaster.params.Sprite = { threshold: 0 };
const pointer = new THREE.Vector2(-10, -10);
let isDragging = false;
let dragStart = null;

canvas.addEventListener('pointerdown', (ev) => {
  isDragging = false;
  dragStart = { x: ev.clientX, y: ev.clientY };
  document.body.classList.add('dragging');
});
canvas.addEventListener('pointerup', (ev) => {
  document.body.classList.remove('dragging');
  // Click detection if tiny movement
  if (dragStart) {
    const dx = Math.abs(ev.clientX - dragStart.x);
    const dy = Math.abs(ev.clientY - dragStart.y);
    if (dx < 5 && dy < 5) {
      handleClick(ev);
    }
  }
  dragStart = null;
});
canvas.addEventListener('pointerleave', () => {
  document.body.classList.remove('dragging');
  document.body.classList.remove('hovering');
  pointer.x = -10; pointer.y = -10;
  hideTooltip();
});
canvas.addEventListener('pointermove', (ev) => {
  pointer.x = (ev.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(ev.clientY / window.innerHeight) * 2 + 1;
  lastMouseScreen = { x: ev.clientX, y: ev.clientY };
  if (dragStart) {
    const dx = Math.abs(ev.clientX - dragStart.x);
    const dy = Math.abs(ev.clientY - dragStart.y);
    if (dx > 3 || dy > 3) isDragging = true;
  }
});

let lastMouseScreen = { x: 0, y: 0 };

function handleClick(ev) {
  const picks = raycastNodes();
  if (picks.length) {
    showDetail(picks[0]);
  } else {
    // Clicked empty space -> close detail
    if (state.selected) hideDetail();
  }
}

function raycastNodes() {
  raycaster.setFromCamera(pointer, camera);
  const meshes = [];
  for (const n of state.nodes) if (n.visible) meshes.push(n.pick);
  const hits = raycaster.intersectObjects(meshes, false);
  return hits.map(h => h.object.userData.node).filter(Boolean);
}

hud.detailClose.addEventListener('click', hideDetail);

hud.search.addEventListener('input', (e) => {
  state.searchText = e.target.value || '';
  applyFilter();
});

hud.btnAutorotate.addEventListener('click', () => {
  state.autorotate = !state.autorotate;
  controls.autoRotate = state.autorotate;
  hud.btnAutorotate.classList.toggle('active', state.autorotate);
});
hud.btnAutorotate.classList.toggle('active', state.autorotate);

hud.btnReset.addEventListener('click', () => {
  // Smoothly reset camera
  const target = new THREE.Vector3(0, 0, 0);
  const camTarget = new THREE.Vector3(0, 40, 220);
  animateCamera(camTarget, target, 900);
});

// ----------------- Animation -----------------
let animating = null;
function animateCamera(camPos, target, duration = 800) {
  const startPos = camera.position.clone();
  const startTarget = controls.target.clone();
  const startTime = performance.now();
  animating = { startPos, startTarget, camPos: camPos.clone(), target: target.clone(), startTime, duration };
}

function updateAnim(now) {
  if (!animating) return;
  const t = Math.min(1, (now - animating.startTime) / animating.duration);
  const eased = t < 0.5 ? 2*t*t : 1 - Math.pow(-2*t+2, 2)/2;
  camera.position.lerpVectors(animating.startPos, animating.camPos, eased);
  controls.target.lerpVectors(animating.startTarget, animating.target, eased);
  if (t >= 1) animating = null;
}

const clock = new THREE.Clock();
let frame = 0;
function tick() {
  const dt = clock.getDelta();
  const now = performance.now();
  const elapsed = clock.elapsedTime;

  // Core pulsing
  const pulse = 1 + Math.sin(elapsed * 0.7) * 0.08;
  core.halo.scale.setScalar(36 * pulse);
  core.halo2.scale.setScalar(74 * (1 + Math.sin(elapsed * 0.4 + 1) * 0.05));

  // Starfield rotation (parallax-ish)
  stars1.rotation.y += dt * 0.003;
  stars2.rotation.y -= dt * 0.002;
  stars3.rotation.y += dt * 0.0015;
  if (stars1.material.uniforms) stars1.material.uniforms.uTime.value = elapsed;
  if (stars2.material.uniforms) stars2.material.uniforms.uTime.value = elapsed;
  if (stars3.material.uniforms) stars3.material.uniforms.uTime.value = elapsed;

  // Nodes: gentle orbital drift + halo pulsation
  for (const n of state.nodes) {
    if (!n.visible) continue;
    const driftAmp = 0.7;
    const off = Math.sin(elapsed * n.orbitSpeed + n.phase);
    const off2 = Math.cos(elapsed * n.orbitSpeed * 0.8 + n.phase);
    n.group.position.set(
      n.basePos.x + n.orbitAxis.x * off * driftAmp,
      n.basePos.y + n.orbitAxis.y * off2 * driftAmp,
      n.basePos.z + n.orbitAxis.z * off * driftAmp
    );
    const k = 1 + Math.sin(elapsed * n.pulseSpeed + n.phase) * 0.09;
    n.halo.scale.setScalar(n.haloSize * k);
    if (n.halo2) n.halo2.scale.setScalar(n.halo2Size * k);
  }

  // Hover raycast
  if (pointer.x > -1) {
    const picks = raycastNodes();
    const top = picks[0] || null;
    if (top !== state.hovered) {
      // restore previous
      if (state.hovered) {
        state.hovered.halo.material.opacity = 0.55;
        if (state.hovered.halo2) state.hovered.halo2.material.opacity = 0.12;
        state.hovered.coreMesh.scale.setScalar(1);
      }
      state.hovered = top;
      document.body.classList.toggle('hovering', !!top);
    }
    if (top) {
      top.halo.material.opacity = 0.95;
      if (top.halo2) top.halo2.material.opacity = 0.35;
      top.coreMesh.scale.setScalar(1.7);
      showTooltip(lastMouseScreen.x, lastMouseScreen.y, top);
    } else {
      hideTooltip();
    }
  }

  updateAnim(now);
  controls.update();
  composer.render();
  frame++;
  requestAnimationFrame(tick);
}

window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
});

// Timestamp tick
function updateTs() {
  const d = new Date();
  hud.ts.textContent = d.toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
}
setInterval(updateTs, 1000); updateTs();

// ----------------- Data loading -----------------
async function loadEvents() {
  hud.loaderSub.textContent = 'Reading local snapshot…';
  // Try local JSON (works when served over HTTP; for file:// it may fail due to CORS).
  try {
    const res = await fetch('data/events.json', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      return data.events || [];
    }
  } catch (e) {
    console.warn('local snapshot fetch failed', e);
  }
  // Fallback: live API
  hud.loaderSub.textContent = 'Fetching from Polymarket API…';
  try {
    const res = await fetch('https://gamma-api.polymarket.com/events?limit=500&closed=false&active=true&order=volume&ascending=false');
    if (res.ok) {
      const arr = await res.json();
      return arr.map(e => {
        const markets = e.markets || [];
        let prob = null;
        if (markets.length) {
          try {
            const prices = JSON.parse(markets[0].outcomePrices || '[]');
            const outcomes = JSON.parse(markets[0].outcomes || '[]');
            const yi = outcomes.findIndex(o => (o || '').toLowerCase() === 'yes');
            prob = parseFloat(prices[yi >= 0 ? yi : 0] || '0');
          } catch {}
        }
        return {
          id: e.id,
          slug: e.slug,
          title: (e.title || '').slice(0, 140),
          icon: e.icon, image: e.image,
          volume: +e.volume || 0,
          liquidity: +e.liquidity || 0,
          volume24hr: +e.volume24hr || 0,
          openInterest: +e.openInterest || 0,
          endDate: e.endDate,
          tag: (e.tags && e.tags[0] && e.tags[0].label) || 'Other',
          numMarkets: (e.markets || []).length,
          prob,
          commentCount: e.commentCount || 0,
        };
      });
    }
  } catch (e) {
    console.error('live fetch failed', e);
  }
  return [];
}

async function boot() {
  const events = await loadEvents();
  if (!events.length) {
    hud.loaderSub.textContent = 'No data. Re-run fetch_events.py or start a local server.';
    return;
  }
  state.events = events;
  const { nodes, tagList } = buildEventNodes(events);
  state.nodes = nodes;

  // HUD stats
  let totalVol = 0, total24 = 0;
  for (const e of events) { totalVol += e.volume || 0; total24 += e.volume24hr || 0; }
  hud.stEvents.textContent = fmt(events.length);
  hud.stVol.textContent = fmtUSD(totalVol);
  hud.stVol24.textContent = fmtUSD(total24);
  hud.stTags.textContent = tagList.length;

  renderLegend(tagList);

  // Start loop
  requestAnimationFrame(tick);

  // Dismiss loader
  hud.loader.classList.add('done');
  setTimeout(() => { hud.loader.style.display = 'none'; }, 800);
}

boot();
