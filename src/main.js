import { upgradeMaps, addSky, shadeEarth, shadeRings, ringTexture, shadeStar, stellarTime } from './worlds.js?v=13';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { BODIES, createPlanetMaps, createSaturnRingTexture } from './planetsData.js?v=13';

// ============================================================================
// 1. Scene, Camera, Renderer & Controls
// ============================================================================
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
  45,
  window.innerWidth / window.innerHeight,
  0.02,
  3000
);
camera.position.set(0, 8, 36);

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.maxDistance = 800;
controls.minDistance = 0.25;

// Smooth Camera Flight Target
const camFlight = {
  active: false,
  pos: new THREE.Vector3(),
  look: new THREE.Vector3(),
};

function flyCameraTo(posVec, lookVec) {
  camFlight.pos.copy(posVec);
  camFlight.look.copy(lookVec);
  camFlight.active = true;
}

// Automatically steps the camera back on vertical portrait mobile screens so planets fit above the bottom card
function getMobilePortraitBoost() {
  const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
  return aspect < 1.0 ? Math.min(2.1, 1.0 / Math.max(aspect, 0.45)) : 1.0;
}

let userHasInteracted = false;
window.addEventListener('pointerdown', (e) => {
  userHasInteracted = true;
  if (e.target === renderer.domElement) {
    camFlight.active = false;
  }
});

// ============================================================================
// 2. Lighting, Multi-Temperature Starfield & Procedural Asset Cache
// ============================================================================
const ambientLight = new THREE.AmbientLight(0xb6c8ee, 0.13);
scene.add(ambientLight);

const dirLight = new THREE.DirectionalLight(0xfff6e9, 3.65);
dirLight.position.set(-60, 28, 33);
scene.add(dirLight);

const rimLight = new THREE.DirectionalLight(0x699add, 0.16);
rimLight.position.set(35, -18, -40);
scene.add(rimLight);

function createStarfield() {
  const starGeo = new THREE.BufferGeometry();
  const count = 3200;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = [
    new THREE.Color(0xe2e8f0),
    new THREE.Color(0xbae6fd),
    new THREE.Color(0xfef3c7),
    new THREE.Color(0xfecdd3),
  ];

  for (let i = 0; i < count; i++) {
    const r = 460 + Math.random() * 680;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    positions[i * 3 + 2] = r * Math.cos(phi);

    const c = palette[i % palette.length];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const starMat = new THREE.PointsMaterial({
    size: 1.1,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.55,
  });
  scene.add(new THREE.Points(starGeo, starMat));
}
createStarfield();
addSky(scene);

// Cache PBR texture maps
const mapsCache = {};
BODIES.forEach((b) => {
  mapsCache[b.id] = upgradeMaps(b.id, createPlanetMaps(b.id));
});
const saturnRingTex = ringTexture(createSaturnRingTexture());

function formatLargeNumber(num) {
  if (num >= 1e15) return `${(num / 1e15).toFixed(2)} Quadrillion`;
  if (num >= 1e12) return `${(num / 1e12).toFixed(2)} Trillion`;
  if (num >= 1e9) return `${(num / 1e9).toFixed(2)} Billion`;
  if (num >= 1e6) return `${(num / 1e6).toFixed(2)} Million`;
  if (num >= 100) return Math.round(num).toLocaleString();
  if (num >= 1) return num.toFixed(2);
  return num.toFixed(4);
}

function createAtmosphereHalo(radius, colorHex, intensity = 0.65, stellar = false) {
  const geo = new THREE.SphereGeometry(radius * (stellar ? 1.14 : 1.029), 96, 64);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      glowColor: { value: new THREE.Color(colorHex) },
      intensity: { value: intensity },
      edge: { value: stellar ? 0.48 : 0.24 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 glowColor;
      uniform float intensity;
      uniform float edge;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float angle = dot(-normalize(vNormal), normalize(vViewDir));
        float fresnel = pow(smoothstep(0.0, edge, angle), 2.0)
                      * (1.0 - smoothstep(edge, edge + 0.16, angle));
        gl_FragColor = vec4(glowColor, fresnel * intensity);
      }
    `,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  return new THREE.Mesh(geo, mat);
}

function createRadialScaleGrid(maxRadius, ringCount = 6, colorHex = 0x1e3a8a) {
  const group = new THREE.Group();
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.42,
  });

  for (let i = 1; i <= ringCount; i++) {
    const r = (maxRadius / ringCount) * i;
    const pts = [];
    for (let a = 0; a <= 96; a++) {
      const ang = (a / 96) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(ang) * r, 0, Math.sin(ang) * r));
    }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
  }

  // Subtle crosshairs
  const axisPts = [
    new THREE.Vector3(-maxRadius, 0, 0),
    new THREE.Vector3(maxRadius, 0, 0),
    new THREE.Vector3(0, 0, -maxRadius),
    new THREE.Vector3(0, 0, maxRadius),
  ];
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(axisPts), mat));
  return group;
}

function createBodyMesh(body, radius, isTranslucent = false) {
  const group = new THREE.Group();
  const geo = new THREE.SphereGeometry(radius, 112, 72);
  const maps = mapsCache[body.id];

  let mat;
  if (body.category === 'star') {
    mat = new THREE.MeshBasicMaterial({
      // Tint solar granulation for illustrative stellar surfaces.
      map: mapsCache.sun.map,
      color: body.id === 'sun' ? 0xffffff : body.id === 'betelgeuse' ? 0xffad73 : 0xff7348,
      transparent: isTranslucent,
      opacity: isTranslucent ? 0.62 : 1.0,
    });
  } else {
    mat = new THREE.MeshStandardMaterial({
      map: maps.map,
      bumpMap: maps.bumpMap,
      bumpScale: radius * 0.025,
      roughnessMap: maps.roughnessMap,
      roughness: 0.85,
      metalness: 0.06,
      transparent: isTranslucent,
      opacity: isTranslucent ? 0.35 : 1.0,
    });
  }

  if (body.category === 'star') shadeStar(mat);
  if (maps.night) shadeEarth(mat, maps.night);
  const sphere = new THREE.Mesh(geo, mat);
  if (body.id === 'earth') sphere.rotation.y = -1.95;
  sphere.userData = { bodyId: body.id };
  group.add(sphere);

  let cloudSphere = null;
  if (maps.cloudMap && !isTranslucent) {
    const cloudGeo = new THREE.SphereGeometry(radius * 1.006, 96, 64);
    const cloudMat = new THREE.MeshStandardMaterial({
      alphaMap: maps.cloudAlpha,
      transparent: true,
      opacity: 0.85,
      roughness: 0.9,
      depthWrite: false,
    });
    cloudSphere = new THREE.Mesh(cloudGeo, cloudMat);
    group.add(cloudSphere);
  }

  if (body.atmosphereColor && (!isTranslucent || body.category === 'star')) {
    const stellar = body.category === 'star';
    const intensity = stellar ? 0.85 : body.id === 'earth' ? 0.5 : 0.2;
    group.add(createAtmosphereHalo(radius, body.atmosphereColor, intensity, stellar));
  }

  // Add radial UV-mapped rings for Saturn and Uranus
  if (body.id === 'saturn') {
    const innerR = radius * 1.32;
    const outerR = radius * 2.35;
    const ringGeo = new THREE.RingGeometry(innerR, outerR, 96);
    const pos = ringGeo.attributes.position;
    const uv = ringGeo.attributes.uv;
    const v3 = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v3.fromBufferAttribute(pos, i);
      const t = (v3.length() - innerR) / (outerR - innerR);
      uv.setXY(i, t, 0.5);
    }
    ringGeo.rotateX(-1.23);
    ringGeo.rotateZ(-0.28);
    const ringMat = new THREE.MeshStandardMaterial({
      map: saturnRingTex,
      emissive: 0x241c14,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isTranslucent ? 0.25 : 0.9,
      roughness: 0.75,
      depthWrite: false,
    });
    shadeRings(ringMat, radius);
    group.add(new THREE.Mesh(ringGeo, ringMat));
  } else if (body.id === 'uranus') {
    const ringGeo = new THREE.RingGeometry(radius * 1.52, radius * 1.55, 96);
    ringGeo.rotateY(Math.PI / 6);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.35,
    });
    group.add(new THREE.Mesh(ringGeo, ringMat));
  }

  group.userData = { body, radius, sphere, cloudSphere };
  return group;
}

function createLabelSprite(text, subtext = '', color = '#38bdf8', scale = 4) {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = 'rgba(10, 14, 26, 0.84)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.roundRect(16, 16, 608, 128, 24);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 38px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(text, 320, subtext ? 72 : 94, 568);

  if (subtext) {
    ctx.fillStyle = color;
    ctx.font = '600 26px system-ui, sans-serif';
    ctx.fillText(subtext, 320, 118, 568);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, toneMapped: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(scale * 1.15, scale * 1.15 * (160 / 640), 1);
  return sprite;
}

// ============================================================================
// 3. Mode Groups & Application State
// ============================================================================
const lineupGroup = new THREE.Group();
const compareGroup = new THREE.Group();

scene.add(lineupGroup);
scene.add(compareGroup);

const state = {
  mode: 'lineup', // 'lineup' | 'compare'
  lineupTier: 'planetary', // 'planetary' | 'stellar'
  solarOrder: false,
  overview: false,
  selectedBodyId: 'earth',
  showSunInLineup: true,
  compareAId: 'earth',
  compareBId: 'jupiter',
  compareView: 'side', // 'side' | 'concentric' | 'volume'
  volumeFill: 100,
  hudHidden: false,
};

// ============================================================================
// 4. MODE 1: True Scale Lineup (Planetary Stage & Stellar Titan Stage)
// ============================================================================
let lineupMeshes = {};
let sunLineupMesh = null;

// World textures are shared across modes. Only label maps belong to a scene.
function releaseScene(root) {
  root.traverse(obj => {
    if (obj.isInstancedMesh) obj.dispose();
    if (!obj.isSprite) obj.geometry?.dispose();
    if (obj.isSprite) obj.material.map?.dispose();
    obj.material?.dispose();
  });
  root.clear();
}

function buildLineupScene() {
  releaseScene(lineupGroup);
  lineupMeshes = {};
  sunLineupMesh = null;

  const planetary = state.lineupTier === 'planetary';
  document.getElementById('order-controls').hidden = !planetary;
  document.getElementById('solar-tools').hidden = !state.solarOrder;
  document.getElementById('sun-toggle-row').hidden = !planetary || state.solarOrder;
  syncDock();

  if (state.lineupTier === 'planetary') {
    const grid = new THREE.GridHelper(280, 70, 0x1e3a8a, 0x0b132b);
    grid.position.y = -23;
    grid.material.transparent = true;
    grid.material.opacity = 0.18;
    lineupGroup.add(grid);

    grid.visible = !state.solarOrder;
    let cursorX = state.solarOrder ? -14 : -24;
    const order = state.solarOrder ? SOLAR_ORDER.slice(1) : [
      'ceres',
      'pluto',
      'moon',
      'mercury',
      'mars',
      'venus',
      'earth',
      'kepler22b',
      'neptune',
      'uranus',
      'saturn',
      'jupiter',
      'wasp17b',
    ];

    order.forEach((id) => {
      const body = BODIES.find((b) => b.id === id);
      const r = body.earthRatio;
      const gap = r < 1.2 ? 2.6 : r * 1.35 + 3.2;
      // Leave room for rings, the solar corona and the inner planet labels.
      const clearance = id === 'saturn' ? r * 2.35 : r;
      cursorX += state.solarOrder ? clearance + 10 : r + gap * 0.5;

      const meshGroup = createBodyMesh(body, r);
      meshGroup.position.set(cursorX, 0, 0);
      lineupGroup.add(meshGroup);

      const labelScale = Math.max(2.5, Math.min(r * 1.1, 11.5));
      const label = createLabelSprite(
        body.name,
        `${body.earthRatio}× Earth`,
        body.color,
        labelScale
      );
      label.position.set(cursorX, r + labelScale * 0.25 + 0.8, 0);
      lineupGroup.add(label);

      lineupMeshes[id] = { group: meshGroup, label, x: cursorX, r: Math.max(r, 0.45), body };
      cursorX += state.solarOrder ? clearance : r + gap * 0.5;
    });

    const sunBody = BODIES.find((b) => b.id === 'sun');
    const sunR = sunBody.earthRatio;
    sunLineupMesh = createBodyMesh(sunBody, sunR);
    const sunCenterX = -28 - sunR;
    sunLineupMesh.position.set(sunCenterX, 0, 0);
    sunLineupMesh.visible = state.solarOrder || state.showSunInLineup;
    lineupGroup.add(sunLineupMesh);

    const sunLabel = createLabelSprite('The Sun', '109.3× Earth Width!', '#f59e0b', 16);
    sunLabel.position.set(-36, 24, 0);
    sunLineupMesh.add(sunLabel);

    lineupMeshes['sun'] = {
      group: sunLineupMesh,
      x: -28,
      r: 28,
      body: sunBody,
    };
  } else {
    const scaleFactor = 0.05 / 109.3;
    const grid = new THREE.GridHelper(420, 70, 0x7c2d12, 0x1e1b4b);
    grid.position.y = -90;
    grid.material.transparent = true;
    grid.material.opacity = 0.18;
    lineupGroup.add(grid);

    let cursorX = -65;
    const starOrder = ['sun', 'betelgeuse', 'uyscuti'];

    starOrder.forEach((id) => {
      const body = BODIES.find((b) => b.id === id);
      const trueR = body.earthRatio * scaleFactor;
      const visR = Math.max(trueR, 0.12);
      const gap = visR < 2 ? 14 : 26;
      cursorX += visR + gap * 0.5;

      const meshGroup = createBodyMesh(body, visR, id !== 'sun');
      meshGroup.position.set(cursorX, 0, 0);
      lineupGroup.add(meshGroup);

      if (id === 'sun') {
        const haloGeo = new THREE.RingGeometry(0.9, 1.25, 32);
        const haloMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide });
        const halo = new THREE.Mesh(haloGeo, haloMat);
        halo.position.set(cursorX, 0, 0);
        lineupGroup.add(halo);
      }

      if (id === 'betelgeuse' || id === 'uyscuti') {
        const earthOrbitR = 215 * 0.05;
        const earthOrbitGeo = new THREE.RingGeometry(earthOrbitR - 0.25, earthOrbitR + 0.25, 64);
        const earthOrbitMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide });
        const earthRing = new THREE.Mesh(earthOrbitGeo, earthOrbitMat);
        earthRing.position.set(cursorX, 0, 0);
        lineupGroup.add(earthRing);

        const jupiterOrbitR = 1118 * 0.05;
        if (jupiterOrbitR < visR) {
          const jupGeo = new THREE.RingGeometry(jupiterOrbitR - 0.35, jupiterOrbitR + 0.35, 64);
          const jupMat = new THREE.MeshBasicMaterial({ color: 0xfb923c, side: THREE.DoubleSide });
          const jupRing = new THREE.Mesh(jupGeo, jupMat);
          jupRing.position.set(cursorX, 0, 0);
          lineupGroup.add(jupRing);
        }
      }

      const sunRatio = (body.earthRatio / 109.3).toFixed(0);
      const labelScale = id === 'sun' ? 9 : id === 'betelgeuse' ? 24 : 34;
      const label = createLabelSprite(
        body.name,
        `${sunRatio}× Sun (${body.earthRatio.toLocaleString()}× Earth)`,
        body.color,
        labelScale
      );
      label.position.set(cursorX, visR + labelScale * 0.28 + 2.5, 0);
      lineupGroup.add(label);

      lineupMeshes[id] = { group: meshGroup, label, x: cursorX, r: Math.max(visR, 3.5), body };
      cursorX += visR + gap * 0.5;
    });
  }
}

function updateArenaButtons() {
  document.querySelectorAll('#arena-segmented .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tier === state.lineupTier);
  });
}

function selectBodyInLineup(id, fly = true) {
  state.overview = false;
  state.selectedBodyId = id;
  const body = BODIES.find((b) => b.id === id);
  if (!body) return;

  if (fly && userHasInteracted && navigator.vibrate) {
    try { navigator.vibrate(12); } catch {}
  }

  const needsStellarTier = id === 'betelgeuse' || id === 'uyscuti';
  if (needsStellarTier && state.lineupTier !== 'stellar') {
    state.lineupTier = 'stellar';
    updateArenaButtons();
    buildLineupScene();
  } else if (!needsStellarTier && id !== 'sun' && state.lineupTier !== 'planetary') {
    state.lineupTier = 'planetary';
    updateArenaButtons();
    buildLineupScene();
  }

  const areaRatio = body.earthRatio * body.earthRatio;
  document.getElementById('sheet-handle-title').textContent = body.name + ' · Details';
  document.getElementById('selected-planet-name').textContent = body.name;
  document.getElementById('selected-planet-tagline').textContent = (body.tagline || '').replace(/^[^a-zA-Z0-9]+/, '');
  document.getElementById('selected-planet-desc').textContent = body.desc;
  const factsEl = document.getElementById('selected-planet-facts');
  if (factsEl) {
    factsEl.innerHTML = (body.facts || []).map((f) => `<li>${f.replace(/^[^a-zA-Z0-9]+/, '')}</li>`).join('');
  }
  document.getElementById('stat-diameter').textContent = `${body.diameterKm.toLocaleString()} km`;
  document.getElementById('stat-ratio').textContent =
    body.earthRatio >= 1000
      ? `${body.earthRatio.toLocaleString()}× Earth (${Math.round(body.earthRatio / 109.3).toLocaleString()}× Sun)`
      : `${body.earthRatio}× Earth`;
  document.getElementById('stat-area').textContent = `${formatLargeNumber(areaRatio)}× Earth`;
  document.getElementById('stat-gravity').textContent = `${body.gravityG}g`;

  document.querySelectorAll('.dock-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.id === id);
  });

  document.querySelector('.dock-item.active')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  if (fly && state.mode === 'lineup' && lineupMeshes[id]) {
    if (id === 'sun' && state.lineupTier === 'planetary' && !state.solarOrder && !state.showSunInLineup) {
      state.showSunInLineup = true;
      document.getElementById('toggle-sun-lineup').checked = true;
      if (sunLineupMesh) sunLineupMesh.visible = true;
    }
    const target = lineupMeshes[id];
    const space = Math.max(1, innerHeight / (innerWidth > 820 ? innerWidth - 380 : innerWidth));
    const dist = Math.max(target.r, 0.55) * (id === 'saturn' ? 6.45 : 3.95) * space;
    flyCameraTo(
      new THREE.Vector3(target.x - dist * 0.08, target.r * 0.48, dist),
      new THREE.Vector3(target.x, 0, 0)
    );
  }
}

// ============================================================================
// 5. MODE 2: Size & Scale Comparison (Side-by-Side, Concentric & Volume Fit)
// ============================================================================
let compareMeshes = [];
let volumeInstancedMesh = null;
let volumeTotalCount = 0;

function generatePackedPositions(shellR, sphereR, maxCount = 1000) {
  const usableR = Math.max(shellR - sphereR * 1.05, 0);
  if (usableR < sphereR * 0.2) {
    return [new THREE.Vector3(0, 0, 0)];
  }

  const d = sphereR * 2.02; // slight spacing for visual clarity
  const dy = d * Math.sqrt(2 / 3);
  const dz = d * (Math.sqrt(3) / 2);
  const pts = [];

  const maxLayers = Math.ceil(usableR / dy);
  for (let ly = -maxLayers; ly <= maxLayers; ly++) {
    const y = ly * dy;
    if (Math.abs(y) > usableR) continue;
    const layerR = Math.sqrt(Math.max(0, usableR * usableR - y * y));
    const maxRows = Math.ceil(layerR / dz);
    const yOffsetX = Math.abs(ly) % 2 === 1 ? d * 0.5 : 0;
    const yOffsetZ = Math.abs(ly) % 2 === 1 ? dz / 3 : 0;

    for (let lz = -maxRows; lz <= maxRows; lz++) {
      const z = lz * dz + yOffsetZ;
      if (z * z + y * y > usableR * usableR) continue;
      const rowOffsetX = Math.abs(lz) % 2 === 1 ? d * 0.5 : 0;
      const maxCols = Math.ceil(layerR / d);

      for (let lx = -maxCols; lx <= maxCols; lx++) {
        const x = lx * d + rowOffsetX + yOffsetX;
        if (x * x + y * y + z * z <= usableR * usableR) {
          pts.push(new THREE.Vector3(x, y, z));
        }
      }
    }
  }

  // Sort bottom-to-top so the Fill Level slider pours cleanly from the bottom pole upward
  pts.sort((a, b) => a.y - b.y || (a.x * a.x + a.z * a.z) - (b.x * b.x + b.z * b.z));

  if (pts.length > maxCount) {
    // Evenly subsample across height so 0%->100% fill still spans the full sphere
    const step = pts.length / maxCount;
    const sampled = [];
    for (let i = 0; i < maxCount; i++) {
      sampled.push(pts[Math.floor(i * step)]);
    }
    return sampled;
  }
  return pts.length > 0 ? pts : [new THREE.Vector3(0, 0, 0)];
}

function updateVolumeFill() {
  const valEl = document.getElementById('volume-fill-val');
  if (valEl) valEl.textContent = `${state.volumeFill}%`;
  if (volumeInstancedMesh) {
    volumeInstancedMesh.count = Math.round((state.volumeFill / 100) * volumeTotalCount);
  }
}

function buildCompareScene() {
  releaseScene(compareGroup);
  compareMeshes = [];
  volumeInstancedMesh = null;
  volumeTotalCount = 0;

  const bodyA = BODIES.find((b) => b.id === state.compareAId);
  const bodyB = BODIES.find((b) => b.id === state.compareBId);
  if (!bodyA || !bodyB) return;

  const [small, large] =
    bodyA.earthRatio <= bodyB.earthRatio ? [bodyA, bodyB] : [bodyB, bodyA];

  const largeVisualR = 7.5;
  const ratio = large.earthRatio / small.earthRatio;
  const smallVisualR = Math.max(largeVisualR / ratio, 0.08);
  const areaRatio = ratio * ratio;
  const volumeRatio = ratio * ratio * ratio;
  const packedEstimate = Math.max(1, Math.floor(volumeRatio * 0.74));
  const massRatio = large.massEarths / Math.max(small.massEarths, 1e-6);

  // Radial blueprint grid underneath
  const radialGrid = createRadialScaleGrid(22, 6, 0x1e3a8a);
  radialGrid.position.y = -largeVisualR - 1.4;
  compareGroup.add(radialGrid);

  if (state.compareView === 'side') {
    const gap = 3.2;
    const largeX = smallVisualR + gap * 0.5;
    const smallX = -(largeVisualR + gap * 0.5);

    const largeMesh = createBodyMesh(large, largeVisualR, false);
    largeMesh.position.set(largeX, 0, 0);
    compareGroup.add(largeMesh);
    compareMeshes.push(largeMesh);

    const smallMesh = createBodyMesh(small, smallVisualR, false);
    smallMesh.position.set(smallX, 0, 0);
    compareGroup.add(smallMesh);
    compareMeshes.push(smallMesh);

    // Architectural diameter callout line above the pair
    const callY = largeVisualR + 1.4;
    const lineMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.7 });
    const callPts = [
      new THREE.Vector3(largeX - largeVisualR, callY, 0),
      new THREE.Vector3(largeX + largeVisualR, callY, 0),
    ];
    compareGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(callPts), lineMat));

    const largeLabel = createLabelSprite(large.name, `${large.diameterKm.toLocaleString()} km`, large.color, 6.0);
    largeLabel.position.set(largeX, largeVisualR + 2.8, 0);
    compareGroup.add(largeLabel);

    const smallLabel = createLabelSprite(
      small.name,
      `${small.diameterKm.toLocaleString()} km`,
      small.color,
      4.8
    );
    smallLabel.position.set(smallX, Math.max(smallVisualR, 1.0) + 2.1, 0);
    compareGroup.add(smallLabel);

    const ratioBadge = createLabelSprite(`${ratio.toFixed(2)}× Wider`, `${small.name} → ${large.name}`, '#38bdf8', 5.2);
    ratioBadge.position.set(0, -largeVisualR - 0.1, 3.5);
    compareGroup.add(ratioBadge);
  } else if (state.compareView === 'concentric') {
    // Concentric / Silhouette Overlay
    const largeMesh = createBodyMesh(large, largeVisualR, false);
    largeMesh.position.set(0, 0, 0);
    compareGroup.add(largeMesh);
    compareMeshes.push(largeMesh);

    const smallMesh = createBodyMesh(small, smallVisualR, false);
    smallMesh.position.set(0, 0, largeVisualR + smallVisualR + 0.35);
    compareGroup.add(smallMesh);
    compareMeshes.push(smallMesh);

    // Glowing concentric reference ring across the face of the larger world
    const ringGeo = new THREE.RingGeometry(
      Math.max(smallVisualR * 0.96, 0.12),
      Math.max(smallVisualR * 1.06, 0.22),
      64
    );
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const overlayRing = new THREE.Mesh(ringGeo, ringMat);
    overlayRing.position.set(0, 0, largeVisualR + 0.12);
    compareGroup.add(overlayRing);

    const centerLabel = createLabelSprite(
      `${small.name} inside ${large.name}`,
      `${ratio.toFixed(2)}× Diameter • ${formatLargeNumber(areaRatio)}× Area`,
      '#38bdf8',
      6.4
    );
    centerLabel.position.set(0, largeVisualR + 2.5, 0);
    compareGroup.add(centerLabel);
  } else {
    // Volume Fit ("How Many Fit Inside?") — Fresnel Glass Shell + GPU Instanced HCP Lattice
    const shellGroup = new THREE.Group();

    // Translucent glass shell
    const glassGeo = new THREE.SphereGeometry(largeVisualR, 64, 48);
    const glassMat = new THREE.MeshStandardMaterial({
      map: mapsCache[large.id].map,
      transparent: true,
      opacity: 0.16,
      roughness: 0.18,
      metalness: 0.1,
      depthWrite: false,
    });
    shellGroup.add(new THREE.Mesh(glassGeo, glassMat));

    // Glowing Fresnel atmosphere rim
    shellGroup.add(
      createAtmosphereHalo(largeVisualR, large.atmosphereColor || large.color, 0.88)
    );

    // Subtle equator & meridian wireframe arcs for glass architectural depth
    const arcMat = new THREE.LineBasicMaterial({
      color: large.color,
      transparent: true,
      opacity: 0.35,
    });
    const makeCircle = (axis) => {
      const pts = [];
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        if (axis === 'eq') pts.push(new THREE.Vector3(Math.cos(a) * largeVisualR, 0, Math.sin(a) * largeVisualR));
        else pts.push(new THREE.Vector3(Math.cos(a) * largeVisualR, Math.sin(a) * largeVisualR, 0));
      }
      return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), arcMat);
    };
    shellGroup.add(makeCircle('eq'));
    shellGroup.add(makeCircle('meridian'));

    // Packed miniature spheres inside the shell
    const packedSphereR = Math.max(smallVisualR, 0.26);
    const positions = generatePackedPositions(largeVisualR * 0.96, packedSphereR, 1000);
    volumeTotalCount = positions.length;

    const miniGeo = new THREE.SphereGeometry(packedSphereR, 20, 14);
    const miniMat =
      small.category === 'star'
        ? new THREE.MeshBasicMaterial({ map: mapsCache[small.id].map })
        : new THREE.MeshStandardMaterial({
            map: mapsCache[small.id].map,
            roughness: 0.55,
            metalness: 0.08,
          });

    volumeInstancedMesh = new THREE.InstancedMesh(miniGeo, miniMat, volumeTotalCount);
    const dummy = new THREE.Object3D();
    positions.forEach((pos, idx) => {
      dummy.position.copy(pos);
      dummy.rotation.set(0, (idx * 0.618) % (Math.PI * 2), 0);
      dummy.updateMatrix();
      volumeInstancedMesh.setMatrixAt(idx, dummy.matrix);
    });
    volumeInstancedMesh.instanceMatrix.needsUpdate = true;
    shellGroup.add(volumeInstancedMesh);

    compareGroup.add(shellGroup);
    compareMeshes.push(shellGroup);
    updateVolumeFill();

    const smallPlural = `${small.name.replace(/^The\s+/i, '').replace(/\s*\([^)]*\)/g, '')}s`;
    const largeShort = large.name.replace(/\s*\([^)]*\)/g, '');
    const isSampled = volumeRatio > 1000;
    const badgeSub = isSampled
      ? `~${formatLargeNumber(packedEstimate)} intact • ${volumeTotalCount.toLocaleString()}-sphere sample`
      : `~${formatLargeNumber(packedEstimate)} intact spheres (74% packing)`;
    const volLabel = createLabelSprite(
      `${formatLargeNumber(volumeRatio)} ${smallPlural} fit inside ${largeShort}`,
      badgeSub,
      '#38bdf8',
      7.4
    );
    volLabel.position.set(0, largeVisualR + 2.6, 0);
    compareGroup.add(volLabel);
  }

  // Show/hide Fill Level slider
  const fillCtrl = document.getElementById('volume-fill-control');
  if (fillCtrl) fillCtrl.classList.toggle('hidden', state.compareView !== 'volume');

  // Update Inspector Readout & Visual Comparison Bars
  document.getElementById('compare-headline').textContent = `${large.name} vs. ${small.name}`;
  if (state.compareView === 'volume') {
    document.getElementById('compare-diameter-text').textContent =
      volumeRatio < 1.05
        ? 'Nearly Identical Volume'
        : `${formatLargeNumber(volumeRatio)}× Volume (~${formatLargeNumber(packedEstimate)} intact)`;
  } else {
    document.getElementById('compare-diameter-text').textContent =
      ratio < 1.05 ? 'Nearly Identical Width' : `${formatLargeNumber(ratio)}× Wider`;
  }

  document.getElementById('cmp-diam-val').textContent = `${formatLargeNumber(ratio)}×`;
  document.getElementById('cmp-area-val').textContent = `${formatLargeNumber(areaRatio)}×`;
  document.getElementById('cmp-vol-val').textContent = `${formatLargeNumber(volumeRatio)}×`;
  document.getElementById('cmp-mass-val').textContent = `${formatLargeNumber(massRatio)}×`;

  // Log-scaled progress bars so both 1.8x and 1,000,000x differences read cleanly
  const logPct = (val) => `${Math.min(100, Math.max(12, (Math.log10(Math.max(val, 1)) / 6) * 100))}%`;
  document.getElementById('cmp-diam-bar').style.width = logPct(ratio);
  document.getElementById('cmp-area-bar').style.width = logPct(areaRatio);
  document.getElementById('cmp-vol-bar').style.width = logPct(volumeRatio);
  document.getElementById('cmp-mass-bar').style.width = logPct(massRatio);

  const weightOnB = Math.round(150 * bodyB.gravityG);
  document.getElementById('compare-gravity-text').textContent =
    `${bodyB.name} Surface Gravity: ${bodyB.gravityG}g — If you weigh 150 lbs on Earth, you'd weigh ${weightOnB.toLocaleString()} lbs on ${bodyB.name}.`;

  document.querySelectorAll('#compare-view-segmented .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === state.compareView);
  });

  document.querySelectorAll('.dock-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.id === state.compareBId);
  });

  if (state.mode === 'compare') {
    document.getElementById('sheet-handle-title').textContent = 'Comparison';
    document.querySelector('.dock-item.active')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    const boost = innerWidth > 820 ? Math.max(1, innerHeight / (innerWidth - 380)) : getMobilePortraitBoost();
    const baseDist = state.compareView === 'side' ? Math.max(37, 3.1 * (largeVisualR + smallVisualR + 1.6)) : 31;
    const yLook = boost > 1.1 ? 1.5 : 1.0;
    flyCameraTo(new THREE.Vector3(0, 4.5, baseDist * boost), new THREE.Vector3(0, yLook, 0));
  }
}

// ============================================================================
// 6. Mode Switching, Focus Mode & UI Event Listeners
// ============================================================================
function setMode(newMode) {
  state.mode = newMode;
  syncDock();

  document.querySelectorAll('.mode-tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.mode === newMode);
  });

  document.getElementById('panel-lineup').classList.toggle('hidden', newMode !== 'lineup');
  document.getElementById('panel-compare').classList.toggle('hidden', newMode !== 'compare');

  lineupGroup.visible = newMode === 'lineup';
  compareGroup.visible = newMode === 'compare';

  if (newMode === 'lineup') {
    if (state.overview) showSolarSystem();
    else selectBodyInLineup(state.selectedBodyId, true);
  } else if (newMode === 'compare') {
    buildCompareScene();
  }
}

document.querySelectorAll('.mode-tab').forEach((tab) => {
  tab.addEventListener('click', () => setMode(tab.dataset.mode));
});

// Focus / Cinematics Mode (H key or Focus button)
const btnFocusHud = document.getElementById('btn-focus-hud');
const btnRestoreHud = document.getElementById('btn-restore-hud');

function setHudHidden(hidden) {
  state.hudHidden = hidden;
  document.body.classList.toggle('hud-hidden', hidden);
  btnRestoreHud?.classList.toggle('hidden', !hidden);
}

btnFocusHud?.addEventListener('click', () => setHudHidden(true));
btnRestoreHud?.addEventListener('click', () => setHudHidden(false));
window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'h' && !e.metaKey && !e.ctrlKey && !e.altKey) {
    setHudHidden(!state.hudHidden);
  }
});

// Build Bottom Planet Dock & Compare Selectors
const dockEl = document.getElementById('planet-dock');
const selectA = document.getElementById('compare-a');
const selectB = document.getElementById('compare-b');

BODIES.forEach((b) => {
  const btn = document.createElement('button');
  btn.className = `dock-item ${b.id === state.selectedBodyId ? 'active' : ''}`;
  btn.dataset.id = b.id;
  btn.innerHTML = `<span class="dock-dot" style="background:${b.color}"></span>${b.name}`;
  btn.addEventListener('click', () => {
    if (state.mode === 'lineup') {
      selectBodyInLineup(b.id, true);
    } else if (state.mode === 'compare') {
      state.compareBId = b.id;
      selectB.value = b.id;
      buildCompareScene();
    }
  });
  dockEl.appendChild(btn);
  const thumbnail = document.createElement('canvas');
  thumbnail.width = thumbnail.height = 48;
  const paint = () => {
    thumbnail.getContext('2d').drawImage(mapsCache[b.id].map.image, -24, 0, 96, 48);
    btn.firstElementChild.style.backgroundImage = 'url(' + thumbnail.toDataURL() + ')';
  };
  paint();
  mapsCache[b.id].map.onUpdate = paint;

  selectA.add(new Option(`${b.name} (${b.earthRatio}× Earth)`, b.id, false, b.id === state.compareAId));
  selectB.add(new Option(`${b.name} (${b.earthRatio}× Earth)`, b.id, false, b.id === state.compareBId));
});

const SOLAR_ORDER = ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
const dockButtons = new Map([...dockEl.children].map(btn => [btn.dataset.id, btn]));

// Project fixed-size labels so even Mercury stays readable in the full lineup.
const solarLabels = SOLAR_ORDER.slice(1).map((id, index) => {
  const button = document.createElement('button');
  button.className = 'solar-label';
  button.textContent = BODIES.find(b => b.id === id).name;
  button.hidden = true;
  button.addEventListener('click', () => selectBodyInLineup(id));
  container.appendChild(button);
  return { id, index, button, point: new THREE.Vector3() };
});

function positionSolarLabels() {
  const show = state.mode === 'lineup' && state.lineupTier === 'planetary' &&
    state.solarOrder && state.overview && !state.hudHidden && !camFlight.active;
  const narrow = innerWidth < 1100;
  for (const { id, index, button, point } of solarLabels) {
    if (!show) {
      button.hidden = true;
      continue;
    }
    point.copy(lineupMeshes[id].group.position).project(camera);
    const x = (1 + point.x) * innerWidth / 2;
    const y = (1 - point.y) * innerHeight / 2;
    button.hidden = Math.abs(point.z) > 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1;
    // Alternate above and below on small screens, staggering the rocky planets.
    const offset = narrow ? (index % 2 ? 1 : -1) * (index < 2 ? 74 : 44) : (index % 2 ? 1 : -1) * 76;
    button.style.left = Math.max(31, Math.min(innerWidth - 31, x)) + 'px';
    button.style.top = (y + offset) + 'px';
  }
}

function syncDock() {
  const solar = state.mode === 'lineup' && state.lineupTier === 'planetary' && state.solarOrder;
  // Reuse the original buttons and listeners, including their keyboard traversal order.
  dockEl.replaceChildren(...(solar ? SOLAR_ORDER.map(id => dockButtons.get(id)) : dockButtons.values()));
}

function showSolarSystem() {
  selectBodyInLineup('sun', false);
  state.overview = true;
  const left = lineupMeshes.sun.x - 17;
  const last = lineupMeshes.neptune;
  const right = last.x + last.r + 6;
  const center = (left + right) / 2;
  const width = innerWidth > 820 ? innerWidth - 380 : innerWidth;
  const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
  const distance = Math.max(32, (right - left) * innerHeight / (2 * width)) / Math.tan(halfFov);
  flyCameraTo(new THREE.Vector3(center, 4, distance), new THREE.Vector3(center, 0, 0));
}

document.getElementById('toggle-solar-order').addEventListener('change', event => {
  state.solarOrder = event.target.checked;
  buildLineupScene();
  if (state.solarOrder) showSolarSystem();
  else selectBodyInLineup(state.overview || (state.selectedBodyId === 'sun' && !state.showSunInLineup)
    ? 'earth' : state.selectedBodyId);
});
document.getElementById('show-solar-system').addEventListener('click', showSolarSystem);

// Mode 1 listeners (Segmented Controls + Checkboxes)
document.querySelectorAll('#arena-segmented .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.lineupTier = btn.dataset.tier;
    updateArenaButtons();
    buildLineupScene();
    if (state.lineupTier === 'planetary' && state.solarOrder) {
      showSolarSystem();
    } else if (state.lineupTier === 'stellar' && state.selectedBodyId !== 'betelgeuse' && state.selectedBodyId !== 'uyscuti') {
      selectBodyInLineup('uyscuti', true);
    } else if (state.lineupTier === 'planetary' && (state.selectedBodyId === 'betelgeuse' || state.selectedBodyId === 'uyscuti')) {
      selectBodyInLineup('jupiter', true);
    } else {
      selectBodyInLineup(state.selectedBodyId, true);
    }
  });
});

document.getElementById('toggle-sun-lineup').addEventListener('change', (e) => {
  state.showSunInLineup = e.target.checked;
  if (sunLineupMesh) sunLineupMesh.visible = state.showSunInLineup;
});

// Mode 2 listeners
selectA.addEventListener('change', (e) => {
  state.compareAId = e.target.value;
  buildCompareScene();
});
selectB.addEventListener('change', (e) => {
  state.compareBId = e.target.value;
  buildCompareScene();
});

document.getElementById('btn-swap-worlds').addEventListener('click', () => {
  const prevA = state.compareAId;
  state.compareAId = state.compareBId;
  state.compareBId = prevA;
  selectA.value = state.compareAId;
  selectB.value = state.compareBId;
  buildCompareScene();
});

document.querySelectorAll('.chip-btn').forEach((chip) => {
  chip.addEventListener('click', () => {
    state.compareAId = chip.dataset.a;
    state.compareBId = chip.dataset.b;
    selectA.value = state.compareAId;
    selectB.value = state.compareBId;
    buildCompareScene();
  });
});

document.querySelectorAll('#compare-view-segmented .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.compareView = btn.dataset.view;
    buildCompareScene();
  });
});

document.getElementById('volume-fill-slider')?.addEventListener('input', (e) => {
  state.volumeFill = parseInt(e.target.value, 10);
  updateVolumeFill();
});

// 3D Click/Tap Raycaster
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downPos = { x: 0, y: 0 };

window.addEventListener('pointerdown', (e) => {
  downPos = { x: e.clientX, y: e.clientY };
});

window.addEventListener('pointerup', (e) => {
  if (e.target !== renderer.domElement) return;
  if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 8) return;

  if (state.mode === 'lineup') {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(lineupGroup.children, true);
    const hitBody = hits.find((h) => h.object.userData && h.object.userData.bodyId);
    if (hitBody) {
      selectBodyInLineup(hitBody.object.userData.bodyId, true);
    }
  }
});

// Build scenes initially
buildLineupScene();
buildCompareScene();
setMode('lineup');

// ============================================================================
// Desktop (Electron IPC) & Web Export Handlers
// ============================================================================
const desktopStatusEl = document.getElementById('desktop-status');

function showStatus(msg) {
  if (!desktopStatusEl) return;
  desktopStatusEl.textContent = msg;
  setTimeout(() => {
    if (desktopStatusEl.textContent === msg) desktopStatusEl.textContent = '';
  }, 4000);
}

async function handleSaveScreenshot() {
  renderer.render(scene, camera);
  const dataUrl = renderer.domElement.toDataURL('image/png');
  const defaultName = `solar-scale-${state.mode}-${state.selectedBodyId}.png`;

  if (window.desktopAPI && window.desktopAPI.isDesktop) {
    const res = await window.desktopAPI.saveScreenshot(dataUrl, defaultName);
    if (res && res.saved) {
      showStatus(`Saved PNG to disk!`);
    }
  } else {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = defaultName;
    a.click();
    showStatus('Downloaded 3D Snapshot PNG!');
  }
}

async function handleExportJson() {
  const selected = BODIES.find((b) => b.id === state.selectedBodyId);
  const reportObj = {
    app: 'Solar Scale 3D',
    timestamp: new Date().toISOString(),
    activeMode: state.mode,
    lineupOrder: state.lineupTier === 'stellar' ? 'stellar' : state.solarOrder ? 'solar' : 'size',
    selectedBody: selected,
    comparison: {
      worldA: state.compareAId,
      worldB: state.compareBId,
      view: state.compareView,
    },
  };
  const defaultName = `solar-scale-report-${state.selectedBodyId}.json`;

  if (window.desktopAPI && window.desktopAPI.isDesktop) {
    const res = await window.desktopAPI.exportScaleReport(reportObj, defaultName);
    if (res && res.saved) {
      showStatus(`Saved JSON Report to disk!`);
    }
  } else {
    const blob = new Blob([JSON.stringify(reportObj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultName;
    a.click();
    URL.revokeObjectURL(url);
    showStatus('Downloaded Scale Report JSON!');
  }
}

document.getElementById('btn-save-png')?.addEventListener('click', handleSaveScreenshot);
document.getElementById('btn-export-json')?.addEventListener('click', handleExportJson);

// ============================================================================
// Stage 3: Mobile Controls Pull-Down Sheet, PWA Install & Offline Service Worker
// ============================================================================
const inspectorPanel = document.getElementById('inspector-panel');
const btnTogglePanel = document.getElementById('btn-toggle-panel');
const panelDragHandle = document.getElementById('panel-drag-handle');
const sheetChevron = document.getElementById('sheet-chevron');

function setPanelMinimized(minimized) {
  if (!inspectorPanel) return;
  inspectorPanel.classList.remove('collapsed');
  inspectorPanel.classList.toggle('minimized', minimized);
  inspectorPanel.style.transform = '';
  if (sheetChevron) {
    sheetChevron.textContent = minimized ? 'Expand ↑' : 'Collapse ↓';
  }
  if (btnTogglePanel) {
    btnTogglePanel.textContent = minimized ? 'Details' : 'Hide';
  }
}

btnTogglePanel?.addEventListener('click', () => {
  const isMin = inspectorPanel.classList.contains('minimized');
  setPanelMinimized(!isMin);
});

// Start with bottom control sheet minimized on narrow mobile portrait screens so 3D worlds are unobstructed
if (window.innerWidth <= 820 && window.innerHeight > window.innerWidth) {
  setPanelMinimized(true);
}

let sheetDrag = {
  active: false,
  startY: 0,
  currentDeltaY: 0,
  pointerId: null,
};

panelDragHandle?.addEventListener('pointerdown', (e) => {
  sheetDrag.active = true;
  sheetDrag.startY = e.clientY;
  sheetDrag.currentDeltaY = 0;
  sheetDrag.pointerId = e.pointerId;
  inspectorPanel.style.transition = 'none';
  panelDragHandle.setPointerCapture?.(e.pointerId);
});

panelDragHandle?.addEventListener('pointermove', (e) => {
  if (!sheetDrag.active || e.pointerId !== sheetDrag.pointerId) return;
  const dy = e.clientY - sheetDrag.startY;
  sheetDrag.currentDeltaY = dy;
  const isMin = inspectorPanel.classList.contains('minimized');

  if (!isMin && dy > 0) {
    inspectorPanel.style.transform = `translateY(${Math.min(dy, 320)}px)`;
  } else if (isMin && dy < 0) {
    inspectorPanel.style.transform = `translateY(${Math.max(dy, -120)}px)`;
  }
});

function finishSheetDrag() {
  if (!sheetDrag.active) return;
  sheetDrag.active = false;
  inspectorPanel.style.transition = '';

  const dy = sheetDrag.currentDeltaY;
  const isMin = inspectorPanel.classList.contains('minimized');

  if (Math.abs(dy) < 10) {
    setPanelMinimized(!isMin);
  } else if (!isMin && dy > 32) {
    setPanelMinimized(true);
  } else if (isMin && dy < -25) {
    setPanelMinimized(false);
  } else {
    setPanelMinimized(isMin);
  }
}

panelDragHandle?.addEventListener('pointerup', finishSheetDrag);
panelDragHandle?.addEventListener('pointercancel', finishSheetDrag);

let deferredInstallPrompt = null;
const btnInstallPwa = document.getElementById('btn-install-pwa');

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  btnInstallPwa?.classList.remove('hidden');
});

btnInstallPwa?.addEventListener('click', async () => {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    btnInstallPwa.classList.add('hidden');
  } else {
    showStatus('On iOS/Android: Tap Share / Menu → "Add to Home Screen"!');
  }
});

if ('serviceWorker' in navigator && !window.desktopAPI?.isDesktop) {
  const registerSw = () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('Service worker registration skipped:', err);
    });
  };
  if (document.readyState === 'complete') {
    registerSw();
  } else {
    window.addEventListener('load', registerSw);
  }
}

if (window.desktopAPI && window.desktopAPI.onMenuAction) {
  window.desktopAPI.onMenuAction((action) => {
    if (action === 'save-png') handleSaveScreenshot();
    else if (action === 'export-json') handleExportJson();
    else if (action === 'mode-lineup') setMode('lineup');
    else if (action === 'mode-compare') setMode('compare');
  });
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (state.mode === 'lineup' && state.overview) showSolarSystem();
  else if (state.mode === 'lineup') selectBodyInLineup(state.selectedBodyId);
  else buildCompareScene();
});

// ============================================================================
// 7. Interactive Quick-Start Tutorial (Skippable at Session Start)
// ============================================================================
const TUTORIAL_SESSION_KEY = 'solarScale3d_tutorialSeenSession';
const TUTORIAL_DISMISS_KEY = 'solarScale3d_tutorialDontShow';

const TUTORIAL_STEPS = [
  {
    badge: 'WELCOME • STEP 1 OF 4',
    title: 'Welcome to Solar Scale 3D',
    desc: 'Explore dwarf planets, Solar System worlds, exoplanets, and hypergiant stars at true 1:1 relative scale—or skip straight into the 3D scene.',
    visualSvg: `
      <svg viewBox="0 0 360 100" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <radialGradient id="tEarth" cx="35%" cy="35%" r="65%">
            <stop offset="0%" stop-color="#38bdf8"/><stop offset="65%" stop-color="#0369a1"/><stop offset="100%" stop-color="#0c4a6e"/>
          </radialGradient>
        </defs>
        <ellipse cx="180" cy="54" rx="88" ry="26" fill="none" stroke="#38bdf8" stroke-opacity="0.45" stroke-dasharray="5 4" stroke-width="1.5"/>
        <circle cx="180" cy="50" r="24" fill="url(#tEarth)" stroke="#7dd3fc" stroke-width="1.5"/>
        <path d="M168 42 Q178 36 188 45 Q183 56 172 52 Z" fill="#22c55e" opacity="0.85"/>
        <circle cx="105" cy="58" r="6" fill="#ef4444" opacity="0.9"/>
        <circle cx="258" cy="44" r="9" fill="#eab308" opacity="0.9"/>
        <text x="180" y="91" text-anchor="middle" fill="#94a3b8" font-size="10" font-family="system-ui,sans-serif">Drag to Orbit • Scroll / Pinch to Zoom • Tap Any World</text>
      </svg>`,
    tips: [
      '🖱️ Drag anywhere to orbit around worlds; scroll or pinch to zoom.',
      '🎯 Tap any planet in the 3D scene or bottom dock to fly smoothly to it.',
      '❓ Replay this guide anytime from the "?" button in the top bar.',
    ],
    nextLabel: 'Start Quick Tour →',
    highlightSelector: null,
    onEnter: () => {
      setMode('lineup');
      selectBodyInLineup('earth', true);
    },
  },
  {
    badge: 'MODE 1 • STEP 2 OF 4',
    title: 'True 1:1 Scale Lineup & Facts',
    desc: 'Compare dwarf planets, rocky worlds, gas giants, exoplanets, and hypergiant stars at true relative diameter—with key astronomical facts for every body.',
    visualSvg: `
      <svg viewBox="0 0 360 100" xmlns="http://www.w3.org/2000/svg">
        <line x1="28" y1="74" x2="332" y2="74" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="1.5"/>
        <circle cx="66" cy="56" r="7" fill="#38bdf8" stroke="#bae6fd" stroke-width="1.2"/>
        <text x="66" y="38" text-anchor="middle" fill="#e2e8f0" font-size="10" font-weight="700" font-family="system-ui,sans-serif">Earth</text>
        <text x="66" y="88" text-anchor="middle" fill="#7dd3fc" font-size="9" font-family="system-ui,sans-serif">12,742 km (1×)</text>
        <circle cx="174" cy="46" r="20" fill="#fb923c" stroke="#fed7aa" stroke-width="1.5"/>
        <text x="174" y="19" text-anchor="middle" fill="#e2e8f0" font-size="10" font-weight="700" font-family="system-ui,sans-serif">Jupiter</text>
        <text x="174" y="88" text-anchor="middle" fill="#fdba74" font-size="9" font-family="system-ui,sans-serif">11.0× Earth • 2.53g</text>
        <circle cx="300" cy="48" r="28" fill="#f59e0b" fill-opacity="0.85" stroke="#fef08a" stroke-width="1.5"/>
        <text x="300" y="14" text-anchor="middle" fill="#e2e8f0" font-size="10" font-weight="700" font-family="system-ui,sans-serif">The Sun</text>
        <text x="300" y="88" text-anchor="middle" fill="#fde047" font-size="9" font-family="system-ui,sans-serif">109.3× Earth • 27.9g</text>
      </svg>`,
    tips: [
      '🪐 Switch between Planetary Stage and 🌟 Stellar Titans (Betelgeuse & UY Scuti).',
      '📖 Read curated scientific facts, real diameter, surface area, and surface gravity (g).',
    ],
    nextLabel: 'Next: Comparisons →',
    highlightSelector: '#tab-lineup',
    onEnter: () => {
      setMode('lineup');
      state.lineupTier = 'planetary';
      updateArenaButtons();
      buildLineupScene();
      selectBodyInLineup('earth', true);
    },
  },
  {
    badge: 'MODE 2 • STEP 3 OF 4',
    title: 'Size, Overlay & Volume Fit',
    desc: 'Compare any two worlds in Mode 2. Notice Jupiter live behind this card—packed with miniature Earths in 3D Volume Fit mode!',
    visualSvg: `
      <svg viewBox="0 0 360 100" xmlns="http://www.w3.org/2000/svg">
        <g transform="translate(55,50)">
          <circle cx="-18" cy="0" r="6" fill="#38bdf8"/><circle cx="14" cy="0" r="18" fill="#fb923c"/>
          <text x="0" y="36" text-anchor="middle" fill="#94a3b8" font-size="9.5" font-family="system-ui,sans-serif">↔️ Side</text>
        </g>
        <g transform="translate(178,50)">
          <circle cx="0" cy="0" r="22" fill="#fb923c" fill-opacity="0.8"/>
          <circle cx="0" cy="0" r="7" fill="#38bdf8" stroke="#ffffff" stroke-width="1.4"/>
          <text x="0" y="36" text-anchor="middle" fill="#94a3b8" font-size="9.5" font-family="system-ui,sans-serif">🎯 Overlay</text>
        </g>
        <g transform="translate(296,50)">
          <circle cx="0" cy="0" r="24" fill="#fb923c" fill-opacity="0.16" stroke="#fdba74" stroke-width="1.8"/>
          <circle cx="-8" cy="8" r="4" fill="#38bdf8"/><circle cx="0" cy="10" r="4" fill="#38bdf8"/>
          <circle cx="8" cy="8" r="4" fill="#38bdf8"/><circle cx="-4" cy="1" r="4" fill="#38bdf8"/>
          <circle cx="5" cy="1" r="4" fill="#38bdf8"/><circle cx="0" cy="-7" r="4" fill="#38bdf8"/>
          <text x="0" y="36" text-anchor="middle" fill="#7dd3fc" font-size="9.5" font-weight="700" font-family="system-ui,sans-serif">🫙 Volume Fit</text>
        </g>
      </svg>`,
    tips: [
      '🫙 Drag the Fill Level slider to pour miniature worlds into the translucent shell.',
      '⇄ Tap Swap or quick presets to compare Diameter, Area, Volume, Mass & Gravity.',
    ],
    nextLabel: 'Next: Pro Controls →',
    highlightSelector: '#tab-compare',
    onEnter: () => {
      state.compareAId = 'earth';
      state.compareBId = 'jupiter';
      state.compareView = 'volume';
      state.volumeFill = 100;
      const fillSlider = document.getElementById('volume-fill-slider');
      if (fillSlider) fillSlider.value = '100';
      selectA.value = 'earth';
      selectB.value = 'jupiter';
      setMode('compare');
    },
  },
  {
    badge: 'TIPS • STEP 4 OF 4',
    title: 'Focus Mode & Snapshots',
    desc: 'Hide the HUD for pure unobstructed 3D viewing, export PNG snapshots or JSON reports, and swipe controls away on mobile.',
    visualSvg: `
      <svg viewBox="0 0 360 100" xmlns="http://www.w3.org/2000/svg">
        <rect x="26" y="16" width="142" height="68" rx="10" fill="rgba(56,189,248,0.10)" stroke="#38bdf8" stroke-dasharray="4 3" stroke-width="1.4"/>
        <circle cx="97" cy="50" r="18" fill="#38bdf8" fill-opacity="0.75"/>
        <text x="97" y="77" text-anchor="middle" fill="#7dd3fc" font-size="9" font-weight="700" font-family="system-ui,sans-serif">👁️ Focus Mode (H)</text>
        <rect x="192" y="20" width="142" height="26" rx="8" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.2)"/>
        <text x="263" y="37" text-anchor="middle" fill="#e2e8f0" font-size="10" font-weight="600" font-family="system-ui,sans-serif">📸 PNG &amp; 💾 JSON</text>
        <rect x="192" y="54" width="142" height="26" rx="8" fill="rgba(56,189,248,0.14)" stroke="rgba(56,189,248,0.35)"/>
        <text x="263" y="71" text-anchor="middle" fill="#7dd3fc" font-size="10" font-weight="600" font-family="system-ui,sans-serif">▼ Swipe Controls Sheet</text>
      </svg>`,
    tips: [
      '👁️ Tap Focus (or press H) to hide the HUD for cinematic 3D viewing.',
      '📸 Save 3D PNG (Ctrl+S) or Export JSON (Ctrl+E) in the controls panel.',
    ],
    nextLabel: 'Start Exploring 🚀',
    highlightSelector: '#btn-focus-hud',
    onEnter: () => {
      setMode('lineup');
      selectBodyInLineup('earth', true);
    },
  },
];

const tutorialOverlay = document.getElementById('tutorial-overlay');
const tutorialBadge = document.getElementById('tutorial-step-badge');
const tutorialVisual = document.getElementById('tutorial-visual');
const tutorialTitle = document.getElementById('tutorial-title');
const tutorialDesc = document.getElementById('tutorial-desc');
const tutorialTips = document.getElementById('tutorial-tips');
const tutorialDots = document.getElementById('tutorial-dots');
const btnTutorialPrev = document.getElementById('btn-tutorial-prev');
const btnTutorialSkipTop = document.getElementById('btn-tutorial-skip');
const btnTutorialSkipBtn = document.getElementById('btn-tutorial-skip-btn');
const btnTutorialNext = document.getElementById('btn-tutorial-next');
const tutorialDontShow = document.getElementById('tutorial-dont-show');
const btnOpenTutorial = document.getElementById('btn-open-tutorial');

let tutorialStepIndex = 0;

function clearTutorialHighlights() {
  document.querySelectorAll('.tutorial-highlight').forEach((el) => {
    el.classList.remove('tutorial-highlight');
  });
}

function renderTutorialStep(index, triggerScene = true) {
  tutorialStepIndex = Math.max(0, Math.min(index, TUTORIAL_STEPS.length - 1));
  const step = TUTORIAL_STEPS[tutorialStepIndex];

  tutorialBadge.textContent = step.badge;
  if (tutorialVisual) tutorialVisual.innerHTML = step.visualSvg;
  tutorialTitle.textContent = step.title;
  tutorialDesc.textContent = step.desc;
  tutorialTips.innerHTML = step.tips.map((t) => `<li>${t}</li>`).join('');

  tutorialDots.innerHTML = TUTORIAL_STEPS.map(
    (_, i) => `<span class="tutorial-dot ${i === tutorialStepIndex ? 'active' : ''}"></span>`
  ).join('');

  // Dock card & clear scrim on active tour steps (Steps 2–4) so the live 3D scene is crystal clear
  tutorialOverlay.classList.toggle('tour-live', tutorialStepIndex > 0);

  clearTutorialHighlights();
  if (step.highlightSelector) {
    document.querySelector(step.highlightSelector)?.classList.add('tutorial-highlight');
  }

  btnTutorialPrev.classList.toggle('hidden', tutorialStepIndex === 0);
  btnTutorialSkipBtn.classList.toggle('hidden', tutorialStepIndex > 0);
  btnTutorialNext.textContent = step.nextLabel;

  if (triggerScene && typeof step.onEnter === 'function') {
    step.onEnter();
  }
}

function openTutorial(startIndex = 0) {
  if (!tutorialOverlay) return;
  try {
    tutorialDontShow.checked = localStorage.getItem(TUTORIAL_DISMISS_KEY) === '1';
  } catch {}
  document.body.classList.add('tutorial-open');
  tutorialOverlay.classList.remove('hidden');
  renderTutorialStep(startIndex, false);
}

function closeTutorial(returnToLineup = false) {
  if (!tutorialOverlay) return;
  clearTutorialHighlights();
  document.body.classList.remove('tutorial-open');
  tutorialOverlay.classList.remove('tour-live');
  tutorialOverlay.classList.add('hidden');
  try {
    sessionStorage.setItem(TUTORIAL_SESSION_KEY, '1');
    if (tutorialDontShow?.checked) {
      localStorage.setItem(TUTORIAL_DISMISS_KEY, '1');
    } else {
      localStorage.removeItem(TUTORIAL_DISMISS_KEY);
    }
  } catch {}
  if (returnToLineup) {
    setMode('lineup');
    selectBodyInLineup('earth', true);
  }
}

btnOpenTutorial?.addEventListener('click', () => openTutorial(0));
btnTutorialSkipTop?.addEventListener('click', () => closeTutorial(false));
btnTutorialSkipBtn?.addEventListener('click', () => closeTutorial(false));
btnTutorialPrev?.addEventListener('click', () => renderTutorialStep(tutorialStepIndex - 1, true));
btnTutorialNext?.addEventListener('click', () => {
  if (tutorialStepIndex >= TUTORIAL_STEPS.length - 1) {
    closeTutorial(true);
  } else {
    renderTutorialStep(tutorialStepIndex + 1, true);
  }
});

// Clicking outside the modal card also skips cleanly
tutorialOverlay?.addEventListener('click', (e) => {
  if (e.target === tutorialOverlay) closeTutorial(false);
});

window.addEventListener('keydown', (e) => {
  if (!tutorialOverlay || tutorialOverlay.classList.contains('hidden')) return;
  if (e.key === 'Escape') closeTutorial(false);
  else if (e.key === 'ArrowRight') {
    if (tutorialStepIndex < TUTORIAL_STEPS.length - 1) renderTutorialStep(tutorialStepIndex + 1, true);
  } else if (e.key === 'ArrowLeft') {
    if (tutorialStepIndex > 0) renderTutorialStep(tutorialStepIndex - 1, true);
  }
});

// Show tutorial automatically at the start of a new session unless opted out
(() => {
  let seenThisSession = false;
  let dontShowAgain = false;
  try {
    seenThisSession = sessionStorage.getItem(TUTORIAL_SESSION_KEY) === '1';
    dontShowAgain = localStorage.getItem(TUTORIAL_DISMISS_KEY) === '1';
  } catch {}
  if (!seenThisSession && !dontShowAgain) {
    openTutorial(0);
  }
})();

// ============================================================================
// 8. Main Animation Loop
// ============================================================================
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.2);
  stellarTime.value += dt;

  if (camFlight.active) {
    const ease = 1 - Math.exp(-dt * 5);
    camera.position.lerp(camFlight.pos, ease);
    controls.target.lerp(camFlight.look, ease);
    if (camera.position.distanceTo(camFlight.pos) < 0.08) {
      camera.position.copy(camFlight.pos);
      controls.target.copy(camFlight.look);
      camFlight.active = false;
    }
  }

  if (state.mode === 'lineup') {
    Object.values(lineupMeshes).forEach(({ group, body, label }) => {
      if (label) {
        const distance = camera.position.distanceTo(label.position);
        // Suppress oversized labels at close range while keeping the overview legible.
        label.visible = !state.overview && !state.hudHidden && label.scale.x < 0.52 * distance * camera.aspect;
      }
      if (body.id !== 'sun') {
        group.userData.sphere.rotation.y += dt * 0.048;
      }
      if (group.userData.cloudSphere) {
        group.userData.cloudSphere.rotation.y += dt * 0.058;
      }
    });
  } else if (state.mode === 'compare') {
    compareMeshes.forEach((group) => {
      if (group.userData.sphere) group.userData.sphere.rotation.y += dt * 0.048;
      else group.rotation.y += dt * 0.048;
      if (group.userData.cloudSphere) {
        group.userData.cloudSphere.rotation.y += dt * 0.058;
      }
    });
  }

  controls.update();
  // Offset the projection so orbiting and picking still use the actual world center.
  const open = !state.hudHidden && !inspectorPanel.classList.contains('minimized');
  const insetX = open && innerWidth > 820 ? 178 : 0;
  const insetY = open && innerWidth <= 820 ? inspectorPanel.offsetHeight / 2 : 0;
  if (camera.view?.offsetX !== insetX || camera.view?.offsetY !== insetY ||
      camera.view?.fullWidth !== innerWidth || camera.view?.fullHeight !== innerHeight) {
    camera.setViewOffset(innerWidth, innerHeight, insetX, insetY, innerWidth, innerHeight);
  }
  renderer.render(scene, camera);
  positionSolarLabels();
}

animate();
