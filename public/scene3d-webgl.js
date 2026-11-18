import * as THREE from "./vendor/three-core.js";
import { OrbitControls } from "./vendor/three-core.js";
import { WORLD_LAND_RINGS } from "./vendor/world-land.js";
import {
  EARTH,
  DEG2RAD,
  keplerianToECI,
  geodeticToECEF,
  eciToSubsatellitePoint,
  sampleTransferCurvePoint,
  evaluateManeuverTrajectoryAt
} from "./orbit-engine.js";

const R_EQ = EARTH.R_EQ;

// Major world metropolitan hubs & coastal corridors [lon, lat, spreadDeg, intensity] for NASA Black Marble pinpoint night lights
const CITY_CLUSTERS = [
  // East & South Asia
  [116.4, 39.9, 2.4, 1.0], [117.2, 39.1, 1.8, 0.88], [114.5, 38.0, 2.0, 0.8], [117.0, 36.7, 2.2, 0.82],
  [121.5, 31.2, 2.6, 1.0], [120.2, 30.3, 2.0, 0.88], [118.8, 32.1, 2.0, 0.86], [120.6, 31.3, 1.6, 0.9],
  [114.1, 22.5, 2.1, 1.0], [113.3, 23.1, 2.1, 0.95], [118.1, 24.5, 1.5, 0.78], [121.5, 25.0, 1.2, 0.9],
  [104.1, 30.7, 2.1, 0.88], [106.5, 29.6, 1.8, 0.84], [114.3, 30.6, 2.0, 0.86], [113.6, 34.8, 2.2, 0.84],
  [108.9, 34.3, 1.8, 0.8], [123.4, 41.8, 1.8, 0.78], [126.9, 37.6, 1.9, 0.98], [129.0, 35.2, 1.4, 0.84],
  [139.7, 35.7, 2.1, 1.0], [136.9, 35.2, 1.5, 0.88], [135.5, 34.7, 1.7, 0.94], [130.4, 33.6, 1.3, 0.78],
  [103.8, 1.35, 1.0, 0.92], [101.7, 3.14, 1.4, 0.82], [106.8, -6.2, 2.2, 0.88], [112.7, -7.25, 1.8, 0.8],
  [100.5, 13.7, 1.8, 0.86], [106.7, 10.8, 1.6, 0.82], [105.8, 21.0, 1.5, 0.8], [121.0, 14.6, 1.5, 0.85],
  [77.2, 28.6, 2.8, 0.96], [72.9, 19.1, 2.0, 0.92], [88.4, 22.6, 2.3, 0.86], [77.6, 13.0, 1.9, 0.84],
  [80.3, 13.1, 1.6, 0.8], [78.5, 17.4, 1.7, 0.8], [74.3, 31.5, 2.0, 0.82], [67.0, 24.9, 1.6, 0.8],
  // Middle East, Africa & Europe
  [55.3, 25.2, 1.4, 0.92], [51.4, 35.7, 1.8, 0.86], [46.7, 24.7, 1.5, 0.82], [34.8, 32.1, 1.2, 0.86],
  [31.2, 30.0, 1.8, 0.95], [31.0, 27.2, 1.4, 0.76], [37.6, 55.7, 2.5, 0.94], [30.3, 59.9, 1.6, 0.82],
  [28.9, 41.0, 1.7, 0.88], [-0.1, 51.5, 2.2, 0.98], [-2.2, 53.5, 1.7, 0.84], [2.35, 48.85, 2.0, 0.96],
  [4.35, 50.85, 1.8, 0.9], [4.9, 52.37, 1.6, 0.9], [6.9, 50.9, 2.0, 0.92], [8.7, 50.1, 1.6, 0.84],
  [9.2, 45.5, 2.0, 0.9], [12.5, 41.9, 1.5, 0.84], [-3.7, 40.4, 1.6, 0.88], [2.17, 41.38, 1.4, 0.85],
  [13.4, 52.5, 1.7, 0.86], [16.37, 48.2, 1.5, 0.8], [21.0, 52.2, 1.7, 0.8], [18.1, 59.3, 1.3, 0.78],
  [3.4, 6.5, 1.6, 0.8], [28.0, -26.2, 1.7, 0.82], [-7.6, 33.6, 1.4, 0.76],
  // Americas & Oceania
  [-74.0, 40.7, 2.3, 1.0], [-71.1, 42.36, 1.6, 0.86], [-75.16, 39.95, 1.6, 0.88], [-77.0, 38.9, 1.7, 0.9],
  [-87.6, 41.9, 2.2, 0.94], [-83.0, 42.3, 1.7, 0.82], [-79.4, 43.7, 1.8, 0.88], [-73.6, 45.5, 1.5, 0.82],
  [-84.4, 33.7, 1.9, 0.86], [-80.2, 25.8, 1.5, 0.86], [-95.4, 29.8, 2.0, 0.88], [-96.8, 32.8, 1.9, 0.86],
  [-112.1, 33.4, 1.6, 0.82], [-118.2, 34.1, 2.1, 0.96], [-122.4, 37.8, 1.7, 0.9], [-122.3, 47.6, 1.5, 0.82],
  [-99.1, 19.4, 2.0, 0.94], [-46.6, -23.5, 2.1, 0.95], [-43.2, -22.9, 1.6, 0.86], [-58.4, -34.6, 1.9, 0.9],
  [-70.6, -33.4, 1.4, 0.8], [-74.1, 4.7, 1.5, 0.8], [151.2, -33.9, 1.4, 0.86], [144.9, -37.8, 1.4, 0.84]
];

function eciKmToVec3([x, y, z]) {
  return new THREE.Vector3(x / R_EQ, z / R_EQ, -y / R_EQ);
}

function setEciKmToVec3(out, r) {
  return out.set(r[0] / R_EQ, r[2] / R_EQ, -r[1] / R_EQ);
}

function createDynamicLineGeom() {
  const geom = new THREE.BufferGeometry();
  const attr = new THREE.Float32BufferAttribute(new Float32Array(6), 3);
  attr.setUsage(THREE.DynamicDrawUsage);
  geom.setAttribute("position", attr);
  return { geom, attr };
}

function writeLineSegmentAttr(attr, a, b) {
  const arr = attr.array;
  arr[0] = a.x; arr[1] = a.y; arr[2] = a.z;
  arr[3] = b.x; arr[4] = b.y; arr[5] = b.z;
  attr.needsUpdate = true;
}

function buildEarthTextures() {
  // 1) High-res Day Albedo Texture (2048 x 1024)
  const W = 2048;
  const H = 1024;
  const dayCanvas = document.createElement("canvas");
  dayCanvas.width = W;
  dayCanvas.height = H;
  const ctx = dayCanvas.getContext("2d");

  const oceanGrad = ctx.createLinearGradient(0, 0, 0, H);
  oceanGrad.addColorStop(0.0, "#071833");
  oceanGrad.addColorStop(0.22, "#062147");
  oceanGrad.addColorStop(0.5, "#082c5e");
  oceanGrad.addColorStop(0.78, "#062147");
  oceanGrad.addColorStop(1.0, "#071833");
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle bathymetric graticule
  ctx.strokeStyle = "rgba(125, 211, 252, 0.05)";
  ctx.lineWidth = 1;
  for (let lon = -150; lon <= 180; lon += 30) {
    const x = ((lon + 180) / 360) * W;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = ((90 - lat) / 180) * H;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Continental shelf shallow-water turquoise glow before land fill
  ctx.save();
  ctx.shadowColor = "rgba(14, 165, 233, 0.62)";
  ctx.shadowBlur = 22;
  ctx.fillStyle = "rgba(14, 116, 144, 0.35)";
  for (const ring of WORLD_LAND_RINGS) {
    ctx.beginPath();
    for (let i = 0; i < ring.length; i++) {
      const [lon, lat] = ring[i];
      const x = ((lon + 180) / 360) * W;
      const y = ((90 - lat) / 180) * H;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Continental biome base gradient (modulated on GPU by 5-octave 3D FBM relief & desert/alpine biomes)
  const landGrad = ctx.createLinearGradient(0, 0, 0, H);
  landGrad.addColorStop(0.0, "#e2e8f0");
  landGrad.addColorStop(0.11, "#94a3b8");
  landGrad.addColorStop(0.22, "#24543d");
  landGrad.addColorStop(0.34, "#6e6240");
  landGrad.addColorStop(0.47, "#1a5638");
  landGrad.addColorStop(0.53, "#185235");
  landGrad.addColorStop(0.66, "#6f603e");
  landGrad.addColorStop(0.78, "#295742");
  landGrad.addColorStop(0.88, "#cbd5e1");
  landGrad.addColorStop(1.0, "#f1f5f9");

  ctx.save();
  ctx.fillStyle = landGrad;
  ctx.strokeStyle = "rgba(125, 211, 252, 0.36)";
  ctx.lineWidth = 1.0;

  for (const ring of WORLD_LAND_RINGS) {
    ctx.beginPath();
    for (let i = 0; i < ring.length; i++) {
      const [lon, lat] = ring[i];
      const x = ((lon + 180) / 360) * W;
      const y = ((90 - lat) / 180) * H;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // 2) High-Definition NASA Black Marble Pinpoint Night City Lights (R=warm sodium, G=cool LED core) + Land Mask (B) (2048 x 1024)
  const NW = 2048;
  const NH = 1024;
  const nightCanvas = document.createElement("canvas");
  nightCanvas.width = NW;
  nightCanvas.height = NH;
  const nctx = nightCanvas.getContext("2d");
  nctx.fillStyle = "rgb(0, 0, 0)";
  nctx.fillRect(0, 0, NW, NH);

  // Fill Blue channel = 255 on land (so shader knows land vs specular ocean)
  nctx.save();
  nctx.beginPath();
  for (const ring of WORLD_LAND_RINGS) {
    for (let i = 0; i < ring.length; i++) {
      const [lon, lat] = ring[i];
      const x = ((lon + 180) / 360) * NW;
      const y = ((90 - lat) / 180) * NH;
      if (i === 0) nctx.moveTo(x, y);
      else nctx.lineTo(x, y);
    }
    nctx.closePath();
  }
  nctx.fillStyle = "rgb(0, 0, 255)";
  nctx.fill();
  nctx.clip();

  // Deterministic PRNG for sharp metropolitan pinpoint scatter & highway filaments (zero blurry yellow blobs!)
  let rng = 0x51f15eed;
  const nextRand = () => {
    rng = (rng + 0x6d2b79f5) | 0;
    let t = Math.imul(rng ^ (rng >>> 15), 1 | rng);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  nctx.globalCompositeOperation = "lighter";
  for (const [lon, lat, spreadDeg, intensity] of CITY_CLUSTERS) {
    const cx = ((lon + 180) / 360) * NW;
    const cy = ((90 - lat) / 180) * NH;
    const glowR = Math.max(3.2, spreadDeg * 2.6);

    // Subtle regional skyglow (low alpha so it never forms an opaque yellow spot)
    const g = nctx.createRadialGradient(cx, cy, 0.4, cx, cy, glowR);
    g.addColorStop(0, `rgba(${Math.round(235 * intensity)}, ${Math.round(165 * intensity)}, 0, 0.34)`);
    g.addColorStop(0.45, `rgba(${Math.round(190 * intensity)}, ${Math.round(90 * intensity)}, 0, 0.11)`);
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    nctx.fillStyle = g;
    nctx.beginPath();
    nctx.arc(cx, cy, glowR, 0, Math.PI * 2);
    nctx.fill();

    // Crisp cool-white LED metropolitan core pinpoint
    nctx.fillStyle = `rgba(255, ${Math.round(245 * intensity)}, 0, 0.92)`;
    nctx.fillRect(cx - 0.9, cy - 0.9, 1.8, 1.8);

    // Surrounding satellite towns & radial highway corridor micro-points
    const subCount = Math.round(18 + intensity * 24);
    const axisAngle = nextRand() * Math.PI;
    for (let s = 0; s < subCount; s++) {
      const alongCorridor = s % 3 !== 0;
      const rNorm = Math.pow(nextRand(), 1.65);
      const ang = alongCorridor
        ? axisAngle + (nextRand() - 0.5) * 0.55 + (s % 2 === 0 ? 0 : Math.PI)
        : nextRand() * Math.PI * 2;
      const distDeg = rNorm * spreadDeg * (alongCorridor ? 1.35 : 0.85);
      const sx = cx + (distDeg / 360) * NW * Math.cos(ang);
      const sy = cy + (distDeg / 180) * NH * Math.sin(ang);
      const pInt = intensity * (1 - rNorm * 0.68) * (0.55 + 0.45 * nextRand());
      const sz = rNorm < 0.28 ? 1.35 : 0.88;
      const coolCore = rNorm < 0.25 ? Math.round(220 * pInt) : Math.round(115 * pInt);
      nctx.fillStyle = `rgba(${Math.round(255 * pInt)}, ${coolCore}, 0, ${(0.42 + 0.48 * pInt).toFixed(2)})`;
      nctx.fillRect(sx - sz * 0.5, sy - sz * 0.5, sz, sz);
    }
  }
  nctx.restore();

  const dayTex = new THREE.CanvasTexture(dayCanvas);
  dayTex.flipY = false;
  dayTex.wrapS = THREE.RepeatWrapping;
  dayTex.wrapT = THREE.ClampToEdgeWrapping;
  dayTex.minFilter = THREE.LinearFilter;
  dayTex.magFilter = THREE.LinearFilter;

  const nightTex = new THREE.CanvasTexture(nightCanvas);
  nightTex.flipY = false;
  nightTex.wrapS = THREE.RepeatWrapping;
  nightTex.wrapT = THREE.ClampToEdgeWrapping;
  nightTex.minFilter = THREE.LinearFilter;
  nightTex.magFilter = THREE.LinearFilter;

  return { dayTex, nightTex };
}

function makeLabelSprite(text, bgHex = "#10b981") {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  ctx.fillStyle = bgHex;
  ctx.beginPath();
  ctx.arc(32, 32, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = "#04101f";
  ctx.font = "bold 26px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 32, 33);

  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.11, 0.11, 1);
  return sprite;
}

function makeTagSprite(text, accentHex = "#38bdf8") {
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 48;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "rgba(6, 12, 26, 0.86)";
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 3;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(4, 6, 152, 36, 10);
  } else {
    ctx.rect(4, 6, 152, 36);
  }
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = accentHex;
  ctx.font = "bold 21px 'JetBrains Mono', Consolas, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text.slice(0, 10), 80, 25);

  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.26, 0.078, 1);
  return { sprite, tex };
}

function makeSolarCoronaSprite() {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const ctx = c.getContext("2d");
  const half = S / 2;

  const g = ctx.createRadialGradient(half, half, 2, half, half, half);
  g.addColorStop(0.0, "rgba(255, 255, 255, 1.0)");
  g.addColorStop(0.08, "rgba(255, 244, 214, 0.92)");
  g.addColorStop(0.24, "rgba(251, 191, 36, 0.36)");
  g.addColorStop(0.55, "rgba(56, 189, 248, 0.08)");
  g.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);

  // 6-ray diffraction starburst spikes
  ctx.save();
  ctx.translate(half, half);
  for (let i = 0; i < 3; i++) {
    ctx.rotate(Math.PI / 3);
    const rg = ctx.createLinearGradient(-half, 0, half, 0);
    rg.addColorStop(0, "rgba(255,255,255,0)");
    rg.addColorStop(0.5, "rgba(255,248,220,0.55)");
    rg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = rg;
    ctx.fillRect(-half, -1.4, S, 2.8);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(22, 22, 1);
  return sp;
}

function buildSolarArrayTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#0c2461";
  ctx.fillRect(0, 0, 256, 64);

  // Photovoltaic monocrystalline cell matrix + silver busbars
  ctx.strokeStyle = "rgba(147, 197, 253, 0.42)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= 256; x += 16) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 64);
    ctx.stroke();
  }
  for (let y = 0; y <= 64; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  // Gold Kapton structural panel seams
  ctx.fillStyle = "#f59e0b";
  ctx.fillRect(83, 0, 3, 64);
  ctx.fillRect(170, 0, 3, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

export function createOrbitWebGLController(canvas, { onInvalidate = null } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance"
    });
  } catch {
    return null;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.2));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 720 / 440, 0.05, 500);
  camera.position.set(2.5, 1.55, 2.55);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.minDistance = 1.32;
  controls.maxDistance = 180;
  if (typeof onInvalidate === "function") {
    controls.addEventListener("change", onInvalidate);
  }

  // Starfield background in inertial space
  const starCount = 1350;
  const starPositions = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const u = ((i * 7919) % 10000) / 10000;
    const v = ((i * 6271) % 10000) / 10000;
    const theta = 2 * Math.PI * u;
    const phi = Math.acos(2 * v - 1);
    const rad = 185 + (i % 7) * 14;
    starPositions[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = rad * Math.cos(phi);
    starPositions[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);

    const tint = i % 5 === 0 ? [0.75, 0.88, 1.0] : i % 7 === 0 ? [1.0, 0.93, 0.78] : [0.9, 0.95, 1.0];
    starColors[i * 3] = tint[0];
    starColors[i * 3 + 1] = tint[1];
    starColors[i * 3 + 2] = tint[2];
  }
  const starGeom = new THREE.BufferGeometry();
  starGeom.setAttribute("position", new THREE.Float32BufferAttribute(starPositions, 3));
  starGeom.setAttribute("color", new THREE.Float32BufferAttribute(starColors, 3));
  const starPoints = new THREE.Points(
    starGeom,
    new THREE.PointsMaterial({ size: 1.45, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.78 })
  );
  scene.add(starPoints);

  const sunLight = new THREE.DirectionalLight(0xffffff, 2.2);
  scene.add(sunLight);
  scene.add(new THREE.AmbientLight(0x334155, 0.55));

  // Distant Solar Corona & Starburst Sprite along real uSunDir
  const sunCoronaSprite = makeSolarCoronaSprite();
  scene.add(sunCoronaSprite);

  // Shared GLSL 3D Spherical Hash & FBM Helper (zero seam, zero polar pinch!)
  const GLSL_NOISE_3D = `
    float hash31(vec3 p) {
      p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
      p *= 17.0;
      return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
    }
    float noise3(vec3 x) {
      vec3 i = floor(x);
      vec3 f = fract(x);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(mix(hash31(i + vec3(0,0,0)), hash31(i + vec3(1,0,0)), f.x),
            mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
            mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
        f.z
      );
    }
    float fbm3(vec3 p) {
      float v = 0.0;
      float a = 0.5;
      for (int i = 0; i < 5; i++) {
        v += a * noise3(p);
        p = p * 2.03 + vec3(13.1, 7.7, 5.3);
        a *= 0.5;
      }
      return v;
    }
  `;

  // Bake static 3D spherical relief (R=elev, G=aridity, B=ridge) & cloud density (A=cloud) ONCE onto a 1024x512 GPU texture.
  // Eliminates 38 octaves (304 hash31 ops/pixel) of redundant per-frame 3D FBM noise (~88% fragment shader ALU reduction!).
  const bakedReliefCloudTarget = new THREE.WebGLRenderTarget(1024, 512, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false
  });
  {
    const bakeScene = new THREE.Scene();
    const bakeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const bakeMat = new THREE.ShaderMaterial({
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        const float PI = 3.141592653589793;
        ${GLSL_NOISE_3D}
        void main() {
          // Match Earth UV mapping: u = (lon + PI)/(2*PI), v = (0.5*PI - lat)/PI (with flipY=false convention)
          float lon = vUv.x * 2.0 * PI - PI;
          float lat = 0.5 * PI - vUv.y * PI;
          float cosLat = cos(lat);
          vec3 p = normalize(vec3(cosLat * cos(lon), sin(lat), -cosLat * sin(lon)));
          float absLat = abs(lat) / (0.5 * PI);

          float elev = fbm3(p * 6.5);
          float aridity = fbm3(p * 3.4 + vec3(4.2, 1.9, 8.1));
          float ridge = pow(1.0 - abs(noise3(p * 17.5) * 2.0 - 1.0), 2.3);

          vec3 q = p * 3.8 + vec3(fbm3(p * 6.2) * 0.55);
          float cn = fbm3(q * 1.65);
          float cDetail = fbm3(q * 4.4);
          float beltBoost = 0.08 * exp(-pow(absLat * 6.0, 2.0)) + 0.09 * exp(-pow((absLat - 0.54) * 5.0, 2.0));
          float cloud = smoothstep(0.50 - beltBoost, 0.78, cn * 0.72 + cDetail * 0.36);

          gl_FragColor = vec4(elev, aridity, ridge, cloud);
        }
      `,
      depthTest: false,
      depthWrite: false
    });
    const bakeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bakeMat);
    bakeScene.add(bakeQuad);
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(bakedReliefCloudTarget);
    renderer.render(bakeScene, bakeCam);
    renderer.setRenderTarget(prevTarget);
    bakeQuad.geometry.dispose();
    bakeMat.dispose();
  }

  // Earth WGS-84 Ellipsoid + Pre-Baked Multi-Biome Relief, Bump-Terminator, Bathymetry & Sunset Scattering Shader
  const { dayTex, nightTex } = buildEarthTextures();
  const maxAniso = renderer.capabilities?.getMaxAnisotropy ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 1;
  dayTex.anisotropy = maxAniso;
  nightTex.anisotropy = maxAniso;
  bakedReliefCloudTarget.texture.anisotropy = maxAniso;
  const sunDirUniform = { value: new THREE.Vector3(1, 0.2, 0.4).normalize() };
  const paperUniform = { value: 0.0 };

  const earthMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uDayMap: { value: dayTex },
      uNightMaskMap: { value: nightTex },
      uBakedMap: { value: bakedReliefCloudTarget.texture },
      uSunDir: sunDirUniform,
      uIsPaper: paperUniform
    },
    vertexShader: `
      varying vec3 vObjPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vObjPos = position;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uDayMap;
      uniform sampler2D uNightMaskMap;
      uniform sampler2D uBakedMap;
      uniform vec3 uSunDir;
      uniform float uIsPaper;
      varying vec3 vObjPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      const float PI = 3.141592653589793;
      ${GLSL_NOISE_3D}

      void main() {
        vec3 p = normalize(vObjPos);
        float lon = atan(-p.z, p.x);
        float lat = asin(clamp(p.y, -1.0, 1.0));
        float absLat = abs(lat) / (0.5 * PI);
        vec2 uv = vec2((lon + PI) / (2.0 * PI), (0.5 * PI - lat) / PI);

        vec3 baseColor = texture2D(uDayMap, uv).rgb;
        vec3 nightSample = texture2D(uNightMaskMap, uv).rgb;
        vec4 baked = texture2D(uBakedMap, uv);
        float landMask = nightSample.b;
        float oceanMask = 1.0 - landMask;

        // Pre-baked 3D Spherical Continental Relief & Bathymetry (0 per-frame FBM evaluations!)
        float elev = baked.r;
        float aridity = baked.g;
        float ridge = baked.b;

        // Subtropical desert belt (Sahara / Arabia / Gobi / Outback) + Alpine rock + Snow peaks
        float desertBelt = exp(-pow((absLat - 0.29) * 5.2, 2.0)) * smoothstep(0.42, 0.68, aridity);
        vec3 desertCol = vec3(0.74, 0.61, 0.42);
        vec3 forestCol = vec3(0.11, 0.35, 0.23);
        vec3 highlandCol = vec3(0.45, 0.43, 0.39);
        vec3 snowCol = vec3(0.91, 0.95, 0.98);

        vec3 landBiome = mix(baseColor, forestCol, 0.35 * (1.0 - desertBelt));
        landBiome = mix(landBiome, desertCol, desertBelt * 0.78);
        landBiome = mix(landBiome, highlandCol, smoothstep(0.54, 0.78, elev) * 0.72);
        landBiome = mix(landBiome, snowCol, smoothstep(0.74, 0.92, ridge * elev * 1.45) * 0.65);
        landBiome = mix(landBiome, snowCol, smoothstep(0.76, 0.90, absLat));

        // Subtle mid-ocean ridge bathymetry variation
        vec3 oceanCol = baseColor * (0.82 + 0.34 * smoothstep(0.3, 0.75, elev));
        vec3 darkThemeAlbedo = mix(oceanCol, landBiome, landMask);

        // Academic Paper Theme Cartographic Albedo (harmonizes with light #eef5fc canvas)
        vec3 paperOcean = mix(vec3(0.66, 0.83, 0.96), vec3(0.78, 0.90, 0.98), smoothstep(0.25, 0.75, elev));
        vec3 paperLand = mix(vec3(0.77, 0.85, 0.80), vec3(0.64, 0.73, 0.69), smoothstep(0.45, 0.82, elev));
        paperLand = mix(paperLand, vec3(0.93, 0.96, 0.98), smoothstep(0.76, 0.90, absLat));
        vec3 dayAlbedo = mix(darkThemeAlbedo, mix(paperOcean, paperLand, landMask), uIsPaper);

        // Micro-relief normal perturbation via fast baked heightmap finite difference (2 texel taps vs 10 noise octaves!)
        vec3 N = normalize(vWorldNormal);
        if (landMask > 0.3) {
          float hx = texture2D(uBakedMap, uv + vec2(0.0014, 0.0)).r - elev;
          float hy = texture2D(uBakedMap, uv - vec2(0.0, 0.0028)).r - elev;
          N = normalize(N + vec3(hx, hy, 0.0) * 1.45 * landMask);
        }

        vec3 L = normalize(uSunDir);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotl = dot(N, L);

        // Early-out city light pinpoint filaments ONLY on night-side lit urban pixels (skips ~97% of pixels!)
        vec3 cityLights = vec3(0.0);
        if (uIsPaper < 0.5 && ndotl < 0.07 && nightSample.r > 0.008) {
          float microSpark = 0.55 + 0.75 * smoothstep(0.34, 0.80, noise3(p * 240.0)) * (0.55 + 0.45 * noise3(p * 540.0));
          vec3 cityTone = mix(vec3(1.0, 0.56, 0.18), vec3(1.0, 0.96, 0.88), clamp(nightSample.g * 1.25, 0.0, 1.0));
          cityLights = cityTone * pow(nightSample.r, 1.12) * microSpark * 1.48 * (1.0 - smoothstep(-0.15, 0.07, ndotl));
        }

        float dayFactor = smoothstep(-0.11, 0.17, ndotl);
        float twilight = exp(-pow((ndotl + 0.015) * 8.2, 2.0));

        // Broad + tight dual-lobe ocean solar glint
        vec3 H = normalize(L + V);
        float specTight = pow(max(dot(N, H), 0.0), 64.0);
        float specBroad = pow(max(dot(N, H), 0.0), 14.0) * 0.22;
        float spec = (specTight + specBroad) * oceanMask * smoothstep(-0.02, 0.24, ndotl);

        vec3 litDay = mix(
          dayAlbedo * (0.17 + 0.95 * max(ndotl, 0.0)) + vec3(0.65, 0.85, 1.0) * spec * 0.62,
          dayAlbedo * (0.72 + 0.34 * max(ndotl, 0.0)) + vec3(1.0) * spec * 0.28,
          uIsPaper
        );
        vec3 darkNight = dayAlbedo * mix(0.042, 0.54, uIsPaper) + cityLights;

        // Mie forward-scattering golden sunset glow along terminator & backlit limb
        float mieForward = pow(max(dot(V, -L), 0.0), 3.2);
        vec3 twilightGlow = mix(vec3(0.92, 0.38, 0.14), vec3(1.0, 0.62, 0.24), mieForward) * twilight * (0.24 + 0.28 * mieForward) * (1.0 - uIsPaper * 0.82);

        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.3);
        vec3 rimSapphire = mix(vec3(0.06, 0.16, 0.42), vec3(0.28, 0.68, 1.0), dayFactor);
        vec3 rimSunset = vec3(1.0, 0.52, 0.18) * mieForward * smoothstep(-0.35, 0.35, ndotl);
        vec3 rimDark = (rimSapphire + rimSunset * 0.85) * fresnel * 0.56;
        vec3 rimPaper = vec3(0.02, 0.45, 0.72) * fresnel * 0.32;

        vec3 finalCol = mix(darkNight, litDay, dayFactor) + twilightGlow + mix(rimDark, rimPaper, uIsPaper);
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `
  });

  const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), earthMaterial);
  earthMesh.scale.set(1, 1 - EARTH.FLATTENING, 1);
  scene.add(earthMesh);

  // Dynamic Floating 3D Atmospheric Cloud Layer (samples pre-baked 15-octave cloud alpha in 1 texture tap!)
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: {
      uBakedMap: { value: bakedReliefCloudTarget.texture },
      uSunDir: sunDirUniform
    },
    vertexShader: `
      varying vec3 vObjPos;
      varying vec3 vWorldNormal;
      void main() {
        vObjPos = position;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uBakedMap;
      uniform vec3 uSunDir;
      varying vec3 vObjPos;
      varying vec3 vWorldNormal;
      const float PI = 3.141592653589793;

      void main() {
        vec3 p = normalize(vObjPos);
        float lon = atan(-p.z, p.x);
        float lat = asin(clamp(p.y, -1.0, 1.0));
        vec2 uv = vec2((lon + PI) / (2.0 * PI), (0.5 * PI - lat) / PI);

        float cloud = texture2D(uBakedMap, uv).a;
        if (cloud < 0.01) discard;

        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(uSunDir);
        float ndotl = dot(N, L);
        float dayLit = smoothstep(-0.14, 0.22, ndotl);
        float sunsetBand = exp(-pow((ndotl + 0.02) * 7.5, 2.0));

        vec3 cloudCol = mix(vec3(0.05, 0.08, 0.15), vec3(0.97, 0.99, 1.0), dayLit);
        cloudCol += vec3(1.0, 0.48, 0.22) * sunsetBand * 0.55;
        float alpha = cloud * mix(0.08, 0.46, dayLit);
        gl_FragColor = vec4(cloudCol, alpha);
      }
    `,
    transparent: true,
    depthWrite: false
  });
  const cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(1.0115, 72, 48), cloudMat);
  cloudMesh.scale.set(1, 1 - EARTH.FLATTENING, 1);
  scene.add(cloudMesh);

  // Outer Rayleigh + Mie Sunset Atmosphere Fresnel Halo (switches cleanly in Paper Blueprint theme)
  const atmosphereMat = new THREE.ShaderMaterial({
    uniforms: { uSunDir: sunDirUniform, uIsPaper: paperUniform },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform float uIsPaper;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 L = normalize(uSunDir);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float rim = pow(0.68 - dot(-N, V), 3.1);
        float ndotl = dot(N, L);
        float sunSide = smoothstep(-0.35, 0.55, ndotl);
        float mie = pow(max(dot(V, -L), 0.0), 4.0) * exp(-pow(ndotl * 3.2, 2.0));
        vec3 rayleighCol = mix(vec3(0.09, 0.24, 0.68), vec3(0.30, 0.74, 1.0), sunSide);
        vec3 glowCol = mix(rayleighCol + vec3(1.0, 0.52, 0.18) * mie * 0.95, vec3(0.08, 0.48, 0.80), uIsPaper);
        float alpha = mix(
          clamp(rim * (0.26 + 0.64 * sunSide + 0.35 * mie), 0.0, 0.86),
          clamp(rim * 0.30, 0.0, 0.32),
          uIsPaper
        );
        gl_FragColor = vec4(glowCol, alpha);
      }
    `,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false
  });
  const atmosphereMesh = new THREE.Mesh(new THREE.SphereGeometry(1.058, 64, 48), atmosphereMat);
  atmosphereMesh.scale.set(1, 1 - EARTH.FLATTENING, 1);
  scene.add(atmosphereMesh);

  // Polar North Axis Marker
  const axisGeom = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 1.0, 0),
    new THREE.Vector3(0, 1.32, 0)
  ]);
  scene.add(new THREE.Line(axisGeom, new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.6 })));
  const northSprite = makeLabelSprite("N", "#38bdf8");
  northSprite.position.set(0, 1.38, 0);
  scene.add(northSprite);

  // Equatorial reference ring
  const eqRingGeom = new THREE.BufferGeometry();
  const eqLine = new THREE.LineLoop(
    eqRingGeom,
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.24 })
  );
  scene.add(eqLine);

  // Primary orbit loop + semi-transparent orbital plane + Line of Nodes
  const orbitGeom = new THREE.BufferGeometry();
  const orbitLine = new THREE.LineLoop(
    orbitGeom,
    new THREE.LineBasicMaterial({ color: 0xc084fc, linewidth: 2 })
  );
  scene.add(orbitLine);

  const planeFanGeom = new THREE.BufferGeometry();
  const planeFanMesh = new THREE.Mesh(
    planeFanGeom,
    new THREE.MeshBasicMaterial({
      color: 0xa78bfa,
      transparent: true,
      opacity: 0.075,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  scene.add(planeFanMesh);

  const nodesGeom = new THREE.BufferGeometry();
  const nodesLine = new THREE.Line(
    nodesGeom,
    new THREE.LineDashedMaterial({ color: 0x7dd3fc, dashSize: 0.06, gapSize: 0.04, transparent: true, opacity: 0.55 })
  );
  scene.add(nodesLine);

  // Hohmann Transfer Ellipse + Target Circular Orbit Group
  const transferGroup = new THREE.Group();
  const transferArcGeom = new THREE.BufferGeometry();
  const transferArcLine = new THREE.Line(
    transferArcGeom,
    new THREE.LineDashedMaterial({ color: 0xfbbf24, dashSize: 0.08, gapSize: 0.05 })
  );
  const targetOrbitGeom = new THREE.BufferGeometry();
  const targetOrbitLine = new THREE.LineLoop(
    targetOrbitGeom,
    new THREE.LineDashedMaterial({ color: 0x34d399, dashSize: 0.09, gapSize: 0.06, transparent: true, opacity: 0.68 })
  );
  transferGroup.add(transferArcLine, targetOrbitLine);
  scene.add(transferGroup);

  // Perigee & Apogee Labels
  const perigeeSprite = makeLabelSprite("P", "#34d399");
  const apogeeSprite = makeLabelSprite("A", "#fb7185");
  scene.add(perigeeSprite, apogeeSprite);

  // High-Detail Spacecraft 3D Assembly (Octagonal Gold MLI Bus + High-Gain Dish + Segmented Photovoltaic Wings + Hall Plume)
  const satGroup = new THREE.Group();
  const mliMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    metalness: 0.82,
    roughness: 0.24,
    emissive: 0x78350f,
    emissiveIntensity: 0.42
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.7,
    roughness: 0.3,
    emissive: 0x1e293b,
    emissiveIntensity: 0.25
  });

  // Main octagonal spacecraft bus aligned along +Y (velocity axis)
  const busMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.023, 0.058, 8), mliMat);
  // Forward docking collar (+Y)
  const dockRingMesh = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.003, 8, 18), alloyMat);
  dockRingMesh.rotation.x = Math.PI / 2;
  dockRingMesh.position.set(0, 0.032, 0);

  // Nadir-pointing (+Z) parabolic High-Gain Antenna Dish
  const dishGeom = new THREE.SphereGeometry(0.018, 16, 10, 0, Math.PI * 2, 0, 0.95);
  const dishMesh = new THREE.Mesh(dishGeom, alloyMat);
  dishMesh.rotation.x = -Math.PI / 2;
  dishMesh.position.set(0, 0.004, 0.033);
  const feedStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 0.018, 6), alloyMat);
  feedStrut.rotation.x = Math.PI / 2;
  feedStrut.position.set(0, 0.004, 0.024);

  // Aft Hall/Ion thruster glow cone (-Y)
  const plumeMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const plumeMesh = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.042, 12, 1, true), plumeMat);
  plumeMesh.position.set(0, -0.048, 0);

  // Twin Segmented Solar Array Wings Group (articulates around spanwise X axis to track the Sun!)
  const wingsMesh = new THREE.Group();
  const solarTex = buildSolarArrayTexture();
  const wingPanelMat = new THREE.MeshStandardMaterial({
    map: solarTex,
    metalness: 0.55,
    roughness: 0.22,
    emissive: 0x0f2c67,
    emissiveIntensity: 0.48
  });
  const yokeBar = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.205, 6), alloyMat);
  yokeBar.rotation.z = Math.PI / 2;
  const leftWing = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.003, 0.032), wingPanelMat);
  leftWing.position.set(-0.068, 0, 0);
  const rightWing = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.003, 0.032), wingPanelMat);
  rightWing.position.set(0.068, 0, 0);
  wingsMesh.add(yokeBar, leftWing, rightWing);

  satGroup.add(busMesh, dockRingMesh, dishMesh, feedStrut, plumeMesh, wingsMesh);
  scene.add(satGroup);

  // Velocity Vector Line & Nadir Line & Station Comms Link (pre-allocated DynamicDrawUsage 2-vertex segments)
  const { geom: velLineGeom, attr: velLineAttr } = createDynamicLineGeom();
  const velLine = new THREE.Line(velLineGeom, new THREE.LineBasicMaterial({ color: 0xfacc15 }));
  velLine.frustumCulled = false;
  scene.add(velLine);

  const { geom: nadirGeom, attr: nadirLineAttr } = createDynamicLineGeom();
  const nadirLine = new THREE.Line(
    nadirGeom,
    new THREE.LineDashedMaterial({ color: 0x38bdf8, dashSize: 0.04, gapSize: 0.03, transparent: true, opacity: 0.7 })
  );
  nadirLine.frustumCulled = false;
  scene.add(nadirLine);

  // V3-P1: Wide Glowing Spacecraft Orbit Motion Ribbon (48 segments, zero-GC DynamicDrawUsage)
  const TRAIL_SEGMENTS = 48;
  const TRAIL_VERT_COUNT = TRAIL_SEGMENTS * 6;
  const trailPosBuffer = new Float32Array(TRAIL_VERT_COUNT * 3);
  const trailColBuffer = new Float32Array(TRAIL_VERT_COUNT * 3);
  for (let s = 0; s < TRAIL_SEGMENTS; s++) {
    const f0 = Math.pow(s / TRAIL_SEGMENTS, 2.15);
    const f1 = Math.pow((s + 1) / TRAIL_SEGMENTS, 2.15);
    const setCol = (vIdx, f) => {
      // Blends from electric cyan-violet tail into bright solar gold at spacecraft
      trailColBuffer[vIdx * 3] = (0.22 + 0.78 * f) * f;
      trailColBuffer[vIdx * 3 + 1] = (0.62 + 0.24 * f) * f;
      trailColBuffer[vIdx * 3 + 2] = (0.98 - 0.72 * f) * f;
    };
    const base = s * 6;
    setCol(base + 0, f0);
    setCol(base + 1, f0);
    setCol(base + 2, f1);
    setCol(base + 3, f1);
    setCol(base + 4, f0);
    setCol(base + 5, f1);
  }
  const trailGeom = new THREE.BufferGeometry();
  const trailPosAttr = new THREE.Float32BufferAttribute(trailPosBuffer, 3);
  trailPosAttr.setUsage(THREE.DynamicDrawUsage);
  trailGeom.setAttribute("position", trailPosAttr);
  trailGeom.setAttribute("color", new THREE.Float32BufferAttribute(trailColBuffer, 3));
  const trailMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const trailMesh = new THREE.Mesh(trailGeom, trailMat);
  trailMesh.frustumCulled = false;
  scene.add(trailMesh);

  // V3-P1: 3D Conical Earth Umbra Shadow Volume (aligned along -uSunDir)
  const umbraGeom = new THREE.CylinderGeometry(0.72, 1.002, 5.4, 48, 1, true);
  umbraGeom.translate(0, 2.7, 0);
  const umbraColorUniform = { value: new THREE.Color(0x312e81) };
  const umbraOpacityUniform = { value: 0.26 };
  const umbraMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: umbraColorUniform,
      uOpacity: umbraOpacityUniform
    },
    vertexShader: `
      varying float vAxial;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vAxial = clamp(position.y / 5.4, 0.0, 1.0);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vAxial;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float edgeSoft = pow(abs(dot(normalize(vWorldNormal), V)), 0.72);
        float axialFade = pow(1.0 - vAxial, 1.35);
        gl_FragColor = vec4(uColor, uOpacity * edgeSoft * axialFade);
      }
    `,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false
  });
  const umbraConeMesh = new THREE.Mesh(umbraGeom, umbraMat);
  scene.add(umbraConeMesh);

  // V3-P1: Ground Station Beacon + 3D Minimum-Elevation Sensor Visibility Cone
  const stationBeacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.02, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0x34d399 })
  );
  scene.add(stationBeacon);

  const stationConeGroup = new THREE.Group();
  const stConeGeom = new THREE.CylinderGeometry(1.0, 0.0, 1.0, 44, 1, true);
  stConeGeom.translate(0, 0.5, 0);
  const stConeMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.11,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const stConeMesh = new THREE.Mesh(stConeGeom, stConeMat);
  const stConeRimPts = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    stConeRimPts.push(new THREE.Vector3(Math.cos(a), 1.0, Math.sin(a)));
  }
  const stConeRimMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.48 });
  const stConeRim = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(stConeRimPts), stConeRimMat);
  stationConeGroup.add(stConeMesh, stConeRim);
  scene.add(stationConeGroup);

  const { geom: commsLinkGeom, attr: commsLinkAttr } = createDynamicLineGeom();
  const commsLinkLine = new THREE.Line(
    commsLinkGeom,
    new THREE.LineDashedMaterial({ color: 0x34d399, dashSize: 0.05, gapSize: 0.03 })
  );
  commsLinkLine.frustumCulled = false;
  scene.add(commsLinkLine);

  // V3-P1: Classical Orbital Elements 3D Teaching Gizmos (♈, Ω, i, ω, ν)
  const gizmoGroup = new THREE.Group();
  gizmoGroup.visible = false;
  const vernalGeom = new THREE.BufferGeometry();
  const vernalLine = new THREE.Line(
    vernalGeom,
    new THREE.LineBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.78 })
  );
  const vernalSprite = makeLabelSprite("♈", "#facc15");
  const raanArcGeom = new THREE.BufferGeometry();
  const raanArcLine = new THREE.Line(raanArcGeom, new THREE.LineBasicMaterial({ color: 0x38bdf8 }));
  const raanSprite = makeLabelSprite("Ω", "#38bdf8");
  const incArcGeom = new THREE.BufferGeometry();
  const incArcLine = new THREE.Line(incArcGeom, new THREE.LineBasicMaterial({ color: 0x34d399 }));
  const incSprite = makeLabelSprite("i", "#34d399");
  const argpArcGeom = new THREE.BufferGeometry();
  const argpArcLine = new THREE.Line(argpArcGeom, new THREE.LineBasicMaterial({ color: 0xc084fc }));
  const argpSprite = makeLabelSprite("ω", "#c084fc");
  const nuArcGeom = new THREE.BufferGeometry();
  const nuArcLine = new THREE.Line(nuArcGeom, new THREE.LineBasicMaterial({ color: 0xfb7185 }));
  const nuSprite = makeLabelSprite("ν", "#fb7185");
  gizmoGroup.add(
    vernalLine,
    vernalSprite,
    raanArcGeom ? raanArcLine : null,
    raanSprite,
    incArcLine,
    incSprite,
    argpArcLine,
    argpSprite,
    nuArcLine,
    nuSprite
  );
  scene.add(gizmoGroup);

  // V3-P2 Ready: Secondary Multi-Satellite 3D Comparison & ISL Group
  const secondarySatsGroup = new THREE.Group();
  scene.add(secondarySatsGroup);
  let secondaryCacheKey = "";
  const secondaryNodeMap = new Map();

  // V4-P1: Earth-Fixed (ECEF) 3D Ground-Relative Trajectory Group (shows GEO hover / IGSO Figure-8 / Molniya loop)
  const ecefGroup = new THREE.Group();
  ecefGroup.visible = false;
  const ecefTrackGeom = new THREE.BufferGeometry();
  const ecefTrackLine = new THREE.Line(
    ecefTrackGeom,
    new THREE.LineBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.86 })
  );
  ecefGroup.add(ecefTrackLine);
  scene.add(ecefGroup);

  // V4-P1: Reusable 3D Multi-Station TT&C Network Pool (zero per-frame GC)
  const MAX_NET_STATIONS = 14;
  const networkGroup = new THREE.Group();
  const netStationPool = Array.from({ length: MAX_NET_STATIONS }, () => {
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.017, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    const { geom: linkGeom, attr: linkAttr } = createDynamicLineGeom();
    const linkLine = new THREE.Line(
      linkGeom,
      new THREE.LineDashedMaterial({ color: 0x34d399, dashSize: 0.045, gapSize: 0.03, transparent: true, opacity: 0.85 })
    );
    linkLine.frustumCulled = false;
    beacon.visible = false;
    linkLine.visible = false;
    networkGroup.add(beacon, linkLine);
    return { beacon, linkGeom, linkAttr, linkLine };
  });
  scene.add(networkGroup);

  // V5-P2: Cross-View Holographic Ghost Marker (illuminated when hovering 1-Orbit Profile Chart)
  const ghostGroup = new THREE.Group();
  ghostGroup.visible = false;
  const ghostCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.026, 14, 14),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 })
  );
  const ghostHalo = new THREE.Mesh(
    new THREE.RingGeometry(0.04, 0.056, 24),
    new THREE.MeshBasicMaterial({ color: 0x7dd3fc, side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
  );
  ghostGroup.add(ghostCore, ghostHalo);
  scene.add(ghostGroup);

  // V8.0 + V10.0: 3D Close-Approach (CPA) Miss-Distance Laser Vector + 3D RIC Covariance Uncertainty Ellipsoid
  const { geom: cpaMissGeom, attr: cpaMissAttr } = createDynamicLineGeom();
  const cpaMissLine = new THREE.Line(
    cpaMissGeom,
    new THREE.LineDashedMaterial({ color: 0xf43f5e, dashSize: 0.032, gapSize: 0.018, transparent: true, opacity: 0.96 })
  );
  cpaMissLine.frustumCulled = false;
  cpaMissLine.visible = false;
  scene.add(cpaMissLine);

  const cpaEllipsoidMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 18, 14),
    new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      wireframe: true,
      transparent: true,
      opacity: 0.34,
      depthWrite: false
    })
  );
  cpaEllipsoidMesh.visible = false;
  scene.add(cpaEllipsoidMesh);
  const tmpCpaAVec = new THREE.Vector3();
  const tmpCpaBVec = new THREE.Vector3();

  // V10.0: 3D Lambert Spacecraft-to-Spacecraft Rendezvous Intercept Arc + Future Target Halo (zero-GC buffer)
  const MAX_LAMBERT_PTS = 96;
  const lambertPosBuffer = new Float32Array(MAX_LAMBERT_PTS * 3);
  const lambertPosAttr = new THREE.Float32BufferAttribute(lambertPosBuffer, 3);
  lambertPosAttr.setUsage(THREE.DynamicDrawUsage);
  const lambertGeom = new THREE.BufferGeometry();
  lambertGeom.setAttribute("position", lambertPosAttr);
  lambertGeom.setDrawRange(0, 0);
  const lambertArcLine = new THREE.Line(
    lambertGeom,
    new THREE.LineDashedMaterial({ color: 0x10b981, dashSize: 0.042, gapSize: 0.022, transparent: true, opacity: 0.96 })
  );
  lambertArcLine.frustumCulled = false;
  lambertArcLine.visible = false;
  scene.add(lambertArcLine);

  const lambertTargetHalo = new THREE.Mesh(
    new THREE.RingGeometry(0.032, 0.048, 24),
    new THREE.MeshBasicMaterial({ color: 0x10b981, side: THREE.DoubleSide, transparent: true, opacity: 0.88 })
  );
  lambertTargetHalo.visible = false;
  scene.add(lambertTargetHalo);

  // V9.0: Hill / Clohessy-Wiltshire LVLH Relative Motion Corridor (zero-GC pre-allocated buffer)
  const MAX_LVLH_PTS = 128;
  const lvlhPosBuffer = new Float32Array(MAX_LVLH_PTS * 3);
  const lvlhPosAttr = new THREE.Float32BufferAttribute(lvlhPosBuffer, 3);
  lvlhPosAttr.setUsage(THREE.DynamicDrawUsage);
  const lvlhGeom = new THREE.BufferGeometry();
  lvlhGeom.setAttribute("position", lvlhPosAttr);
  lvlhGeom.setDrawRange(0, 0);
  const lvlhTrackLine = new THREE.Line(
    lvlhGeom,
    new THREE.LineBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.9 })
  );
  lvlhTrackLine.frustumCulled = false;
  lvlhTrackLine.visible = false;
  scene.add(lvlhTrackLine);

  // V5-P2: 3D Raycaster & Smooth 650ms Cubic-Out Camera Fly-To State
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let lastRenderedPrimaryLabel = "主航天器";
  let lastRenderedStation = null;
  let lastRenderedExtraStations = [];
  let lastRenderedSecondaries = [];

  const flyAnim = {
    active: false,
    startMs: 0,
    durationMs: 650,
    fromPos: new THREE.Vector3(),
    toPos: new THREE.Vector3(),
    fromTarget: new THREE.Vector3(),
    toTarget: new THREE.Vector3()
  };

  function startCameraFlyTo(targetPosVec, targetLookVec = new THREE.Vector3(0, 0, 0), durationMs = 650) {
    flyAnim.active = true;
    flyAnim.startMs = performance.now();
    flyAnim.durationMs = durationMs;
    flyAnim.fromPos.copy(camera.position);
    flyAnim.toPos.copy(targetPosVec);
    flyAnim.fromTarget.copy(controls.target);
    flyAnim.toTarget.copy(targetLookVec);
    if (typeof onInvalidate === "function") onInvalidate();
  }

  // Walker Constellation Points (pre-allocated zero-GC GPU attribute) & Plane Rings
  const MAX_WALKER_SATS = 256;
  const walkerBuffer = new Float32Array(MAX_WALKER_SATS * 3);
  const walkerPosAttr = new THREE.Float32BufferAttribute(walkerBuffer, 3);
  walkerPosAttr.setUsage(THREE.DynamicDrawUsage);

  const constellationGroup = new THREE.Group();
  const walkerPointsGeom = new THREE.BufferGeometry();
  walkerPointsGeom.setAttribute("position", walkerPosAttr);
  walkerPointsGeom.setDrawRange(0, 0);
  const walkerPoints = new THREE.Points(
    walkerPointsGeom,
    new THREE.PointsMaterial({ color: 0x38bdf8, size: 5.5, sizeAttenuation: false })
  );
  const walkerRingsGroup = new THREE.Group();
  constellationGroup.add(walkerPoints, walkerRingsGroup);
  scene.add(constellationGroup);

  // Pre-allocated math scratch objects for zero-GC 60fps updates
  const UP_AXIS = new THREE.Vector3(0, 1, 0);
  const tmpSunVec = new THREE.Vector3();
  const tmpAntiSun = new THREE.Vector3();
  const tmpSatVec = new THREE.Vector3();
  const tmpVelVec = new THREE.Vector3();
  const tmpVelTip = new THREE.Vector3();
  const tmpSubVec = new THREE.Vector3();
  const tmpStationVec = new THREE.Vector3();
  const tmpNetVec = new THREE.Vector3();
  const tmpSecVec = new THREE.Vector3();
  const tmpGhostVec = new THREE.Vector3();
  const tmpZenith = new THREE.Vector3();
  const tmpLvlhX = new THREE.Vector3();
  const tmpLvlhY = new THREE.Vector3();
  const tmpLvlhZ = new THREE.Vector3();
  const tmpRotMat = new THREE.Matrix4();
  const tmpInvQuat = new THREE.Quaternion();
  const tmpSunLocal = new THREE.Vector3();
  const trailCenterPts = Array.from({ length: TRAIL_SEGMENTS + 1 }, () => new THREE.Vector3());
  const tmpViewDir = new THREE.Vector3();
  const tmpTangent = new THREE.Vector3();
  const tmpSide = new THREE.Vector3();
  const tmpChaseDelta = new THREE.Vector3();

  let lastOrbitSignature = "";
  let lastTargetExtent = 0;
  let lastTheme = "dark";
  let lastCameraFrame = "eci";
  let lastGmstForCam = null;
  let hasLastSatVec = false;
  const lastSatVecForChase = new THREE.Vector3();

  let cachedViewportW = 0;
  let cachedViewportH = 0;

  function setViewportSize(w, h) {
    cachedViewportW = Math.max(200, Math.round(w || 720));
    cachedViewportH = Math.max(140, Math.round(h || 440));
  }

  function resizeIfNeeded() {
    if (!cachedViewportW || !cachedViewportH) {
      const rect = canvas.getBoundingClientRect();
      cachedViewportW = Math.max(200, Math.round(rect.width || 720));
      cachedViewportH = Math.max(140, Math.round(rect.height || 440));
    }
    const w = cachedViewportW;
    const h = cachedViewportH;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  }

  function resetCamera(orbitResult, showTransfer = true, { immediate = false } = {}) {
    if (!orbitResult) return;
    const maxR = Math.max(
      orbitResult.elements.apogeeRadiusKm,
      showTransfer ? orbitResult.hohmann.targetRadiusKm : 0,
      R_EQ * 1.35
    );
    const extent = maxR / R_EQ;
    const dist = Math.max(2.35, Math.min(145, extent * 2.45));
    const goalPos = new THREE.Vector3(dist * 0.68, dist * 0.44, dist * 0.68);
    const goalTarget = new THREE.Vector3(0, 0, 0);
    if (immediate || lastTargetExtent === 0) {
      flyAnim.active = false;
      camera.position.copy(goalPos);
      controls.target.copy(goalTarget);
      controls.update();
    } else {
      startCameraFlyTo(goalPos, goalTarget, 650);
    }
  }

  function flyToStation(station, gmstRad, orbitResult) {
    if (!station) return;
    const stEcef = geodeticToECEF(station.latDeg, station.lonDeg, (station.altKm || 0) + 12);
    const cosG = Math.cos(gmstRad);
    const sinG = Math.sin(gmstRad);
    const stEci = [cosG * stEcef[0] - sinG * stEcef[1], sinG * stEcef[0] + cosG * stEcef[1], stEcef[2]];
    const dir = eciKmToVec3(stEci).normalize();
    const curDist = Math.max(2.2, Math.min(18, camera.position.length()));
    const goalPos = dir.multiplyScalar(curDist);
    // Elevate slightly toward North if near equator so view isn't edge-on
    goalPos.y = Math.max(-curDist * 0.85, Math.min(curDist * 0.85, goalPos.y + curDist * 0.14));
    goalPos.normalize().multiplyScalar(curDist);
    startCameraFlyTo(goalPos, new THREE.Vector3(0, 0, 0), 650);
  }

  function pickAtClientXY(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);

    const candidates = [];
    busMesh.userData = { kind: "primary", label: lastRenderedPrimaryLabel };
    candidates.push(busMesh);

    if (stationBeacon.visible && lastRenderedStation) {
      stationBeacon.userData = {
        kind: "station",
        stationId: lastRenderedStation.id,
        label: `测控站 · ${lastRenderedStation.name}`
      };
      candidates.push(stationBeacon);
    }

    for (let k = 0; k < MAX_NET_STATIONS; k++) {
      const slot = netStationPool[k];
      const item = lastRenderedExtraStations[k];
      if (slot.beacon.visible && item?.station) {
        slot.beacon.userData = {
          kind: "station",
          stationId: item.station.id,
          label: `联合网测站 · ${item.station.name}`
        };
        candidates.push(slot.beacon);
      }
    }

    for (const sec of lastRenderedSecondaries) {
      const node = secondaryNodeMap.get(sec.id);
      if (node?.beacon) {
        node.beacon.userData = {
          kind: "secondary",
          satId: sec.id,
          label: `副星 · ${sec.shortName} (${Math.round(sec.altKm)} km)`
        };
        candidates.push(node.beacon);
      }
    }

    const hits = raycaster.intersectObjects(candidates, false);
    if (!hits.length) return null;
    return hits[0].object.userData || null;
  }

  /**
   * V8.0: Direct 3D WGS-84 Ellipsoid Raycast -> Geodetic Latitude / Longitude
   * Used when clicking on the 3D Earth with `pickStationArmed` or `Alt+Click` to place a ground station.
   */
  function pickGlobeLatLonAtClientXY(clientX, clientY, gmstRad) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);

    const hits = raycaster.intersectObject(earthMesh, false);
    if (!hits.length) return null;
    const p = hits[0].point;
    const rEciKm = [p.x * R_EQ, -p.z * R_EQ, p.y * R_EQ];
    const sub = eciToSubsatellitePoint(rEciKm, gmstRad);
    return {
      latDeg: Math.max(-89.5, Math.min(89.5, sub.latDeg)),
      lonDeg: Math.max(-180, Math.min(180, sub.lonDeg))
    };
  }

  function rebuildStaticOrbitGeometry(orbitResult, showTransfer, constellationData, gmst0 = 0) {
    const el = orbitResult.elements;
    const kin = orbitResult.kinematics;
    const pert = orbitResult.perturbations;
    const hoh = orbitResult.hohmann;
    const incRad = el.inclinationDeg * DEG2RAD;
    const raanRad = el.raanDeg * DEG2RAD;
    const argpRad = el.argPerigeeDeg * DEG2RAD;

    const N = 192;
    const pts = [];
    const fanPositions = [];
    let prevVec = null;
    for (let i = 0; i <= N; i++) {
      const nu = (i / N) * 2 * Math.PI;
      const { rEci } = keplerianToECI({
        aKm: el.semiMajorAxisKm,
        e: el.eccentricity,
        incRad,
        raanRad,
        argPerigeeRad: argpRad,
        nuRad: nu
      });
      const v = eciKmToVec3(rEci);
      if (i < N) pts.push(v);
      if (prevVec) {
        fanPositions.push(0, 0, 0, prevVec.x, prevVec.y, prevVec.z, v.x, v.y, v.z);
      }
      prevVec = v;
    }
    orbitGeom.setFromPoints(pts);
    planeFanGeom.setAttribute("position", new THREE.Float32BufferAttribute(fanPositions, 3));

    // Line of Ascending & Descending Nodes
    const ascState = keplerianToECI({
      aKm: el.semiMajorAxisKm,
      e: el.eccentricity,
      incRad,
      raanRad,
      argPerigeeRad: argpRad,
      nuRad: -argpRad
    });
    const descState = keplerianToECI({
      aKm: el.semiMajorAxisKm,
      e: el.eccentricity,
      incRad,
      raanRad,
      argPerigeeRad: argpRad,
      nuRad: Math.PI - argpRad
    });
    const ascVec = eciKmToVec3(ascState.rEci);
    const descVec = eciKmToVec3(descState.rEci);
    nodesGeom.setFromPoints([ascVec, descVec]);
    nodesLine.computeLineDistances();

    // Equatorial reference ring scaled neatly
    const eqRad = Math.max(1.28, (el.semiMajorAxisKm / R_EQ) * 0.9);
    const eqPts = [];
    for (let i = 0; i < 96; i++) {
      const th = (i / 96) * 2 * Math.PI;
      eqPts.push(new THREE.Vector3(eqRad * Math.cos(th), 0, -eqRad * Math.sin(th)));
    }
    eqRingGeom.setFromPoints(eqPts);

    // Perigee & Apogee 3D Sprites
    const pVec = eciKmToVec3(
      keplerianToECI({ aKm: el.semiMajorAxisKm, e: el.eccentricity, incRad, raanRad, argPerigeeRad: argpRad, nuRad: 0 }).rEci
    );
    const aVec = eciKmToVec3(
      keplerianToECI({ aKm: el.semiMajorAxisKm, e: el.eccentricity, incRad, raanRad, argPerigeeRad: argpRad, nuRad: Math.PI }).rEci
    );
    const markerScale = Math.max(0.08, Math.min(0.65, (el.apogeeRadiusKm / R_EQ) * 0.055));
    perigeeSprite.position.copy(pVec);
    apogeeSprite.position.copy(aVec);
    perigeeSprite.scale.setScalar(markerScale);
    apogeeSprite.scale.setScalar(markerScale);

    // Build Classical 6-Element Teaching Gizmo Arcs (♈, Ω, i, ω)
    const gizmoScale = Math.max(0.075, markerScale * 0.92);
    const vernalLen = eqRad * 1.12;
    vernalGeom.setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(vernalLen, 0, 0)]);
    vernalSprite.position.set(vernalLen + gizmoScale * 0.7, 0, 0);
    vernalSprite.scale.setScalar(gizmoScale);

    // Ω arc in equatorial plane from 0 to raanRad
    const raanArcRad = eqRad * 0.62;
    const raanPts = [];
    const raanSteps = 32;
    for (let i = 0; i <= raanSteps; i++) {
      const ang = (i / raanSteps) * raanRad;
      raanPts.push(new THREE.Vector3(raanArcRad * Math.cos(ang), 0, -raanArcRad * Math.sin(ang)));
    }
    raanArcGeom.setFromPoints(raanPts);
    const midRaan = raanRad * 0.5;
    raanSprite.position.set((raanArcRad + gizmoScale * 0.6) * Math.cos(midRaan), 0.03, -(raanArcRad + gizmoScale * 0.6) * Math.sin(midRaan));
    raanSprite.scale.setScalar(gizmoScale);

    // i arc tilting from equatorial plane to orbital plane around Ascending Node axis
    const nodeDir = ascVec.clone().normalize();
    const eqPerp = new THREE.Vector3(-Math.sin(raanRad), 0, -Math.cos(raanRad)).normalize();
    const orbTangent = eciKmToVec3(ascState.vEci).normalize();
    const orbPerp = orbTangent.clone().sub(nodeDir.clone().multiplyScalar(orbTangent.dot(nodeDir))).normalize();
    const incArcRad = Math.max(0.22, eqRad * 0.28);
    const incPts = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const dir = eqPerp.clone().lerp(orbPerp, t).normalize();
      incPts.push(ascVec.clone().addScaledVector(dir, incArcRad));
    }
    incArcGeom.setFromPoints(incPts);
    incSprite.position.copy(ascVec).addScaledVector(eqPerp.clone().lerp(orbPerp, 0.5).normalize(), incArcRad + gizmoScale * 0.55);
    incSprite.scale.setScalar(gizmoScale);

    // ω arc in orbital plane from Ascending Node (-argpRad) to Perigee (0)
    const argpArcScale = 0.76;
    const argpPts = [];
    for (let i = 0; i <= 32; i++) {
      const nuVal = -argpRad + (i / 32) * argpRad;
      const { rEci } = keplerianToECI({
        aKm: el.semiMajorAxisKm * argpArcScale,
        e: el.eccentricity,
        incRad,
        raanRad,
        argPerigeeRad: argpRad,
        nuRad: nuVal
      });
      argpPts.push(eciKmToVec3(rEci));
    }
    argpArcGeom.setFromPoints(argpPts);
    argpSprite.position.copy(argpPts[16]).multiplyScalar(1.06);
    argpSprite.scale.setScalar(gizmoScale);
    nuSprite.scale.setScalar(gizmoScale);

    // Hohmann Impulsive Ellipse OR Edelbaum Continuous Low-Thrust 3D Spiral + Target Circular Orbit
    transferGroup.visible = Boolean(showTransfer);
    if (showTransfer) {
      const tPts = [];
      const targetIncRad = hoh.targetInclinationDeg * DEG2RAD;
      const arcSteps = hoh.isLowThrust ? 432 : 192;
      if (hoh.isLowThrust) {
        transferArcLine.material.color.setHex(0x38bdf8);
        transferArcLine.material.dashSize = 0.038;
        transferArcLine.material.gapSize = 0.02;
      } else {
        transferArcLine.material.color.setHex(0xfbbf24);
        transferArcLine.material.dashSize = 0.08;
        transferArcLine.material.gapSize = 0.05;
      }
      for (let i = 0; i <= arcSteps; i++) {
        const { rEci } = sampleTransferCurvePoint(orbitResult, i / arcSteps);
        tPts.push(eciKmToVec3(rEci));
      }
      transferArcGeom.setFromPoints(tPts);
      transferArcLine.computeLineDistances();

      const targPts = [];
      for (let i = 0; i < 128; i++) {
        const nu = (i / 128) * 2 * Math.PI;
        const { rEci } = keplerianToECI({
          aKm: hoh.targetRadiusKm,
          e: 0,
          incRad: targetIncRad,
          raanRad,
          argPerigeeRad: 0,
          nuRad: nu
        });
        targPts.push(eciKmToVec3(rEci));
      }
      targetOrbitGeom.setFromPoints(targPts);
      targetOrbitLine.computeLineDistances();
    }

    // 1-Sidereal-Day Earth-Fixed (ECEF) 3D Relative Trajectory (Analemma / Figure-8 / Hover loop)
    const ecefPts = [];
    const ecefSteps = 240;
    const spanSec = EARTH.SIDEREAL_DAY;
    const raanDotRadS = ((pert?.nodalPrecessionDegPerDay || 0) * DEG2RAD) / EARTH.SOLAR_DAY;
    const argpDotRadS = ((pert?.apsidalRotationDegPerDay || 0) * DEG2RAD) / EARTH.SOLAR_DAY;
    const nRadS = kin?.meanMotionRadPerSec || Math.sqrt(EARTH.MU / Math.pow(el.semiMajorAxisKm, 3));
    const nu0Rad = el.trueAnomalyDeg * DEG2RAD;
    for (let i = 0; i <= ecefSteps; i++) {
      const dt = (i / ecefSteps) * spanSec;
      // Approximate nu progression smoothly (exact for e=0, high-fidelity visual trace for eccentric orbits)
      const nuApprox = nu0Rad + nRadS * dt + 2 * el.eccentricity * (Math.sin(nu0Rad + nRadS * dt) - Math.sin(nu0Rad));
      const { rEci } = keplerianToECI({
        aKm: el.semiMajorAxisKm,
        e: el.eccentricity,
        incRad,
        raanRad: raanRad + raanDotRadS * dt,
        argPerigeeRad: argpRad + argpDotRadS * dt,
        nuRad: nuApprox
      });
      const g = gmst0 + EARTH.OMEGA_E * dt;
      const cg = Math.cos(g);
      const sg = Math.sin(g);
      const xEcef = cg * rEci[0] + sg * rEci[1];
      const yEcef = -sg * rEci[0] + cg * rEci[1];
      const zEcef = rEci[2];
      ecefPts.push(eciKmToVec3([xEcef, yEcef, zEcef]));
    }
    ecefTrackGeom.setFromPoints(ecefPts);

    // Walker Constellation Plane Rings
    while (walkerRingsGroup.children.length > 0) {
      const child = walkerRingsGroup.children.pop();
      child.geometry.dispose();
    }
    if (constellationData && constellationData.planeRings.length > 1) {
      for (const ring of constellationData.planeRings) {
        const rPts = [];
        for (let i = 0; i < 96; i++) {
          const nu = (i / 96) * 2 * Math.PI;
          const { rEci } = keplerianToECI({
            aKm: ring.aKm,
            e: ring.e,
            incRad: ring.incRad,
            raanRad: ring.raanRad,
            argPerigeeRad: ring.argPerigeeRad,
            nuRad: nu
          });
          rPts.push(eciKmToVec3(rEci));
        }
        const rg = new THREE.BufferGeometry().setFromPoints(rPts);
        walkerRingsGroup.add(
          new THREE.LineLoop(rg, new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.25 }))
        );
      }
    }

    // Auto-reframe camera smoothly when orbital scale changes by more than 2.2x
    const maxR = Math.max(el.apogeeRadiusKm, showTransfer ? hoh.targetRadiusKm : 0, R_EQ * 1.35) / R_EQ;
    if (lastTargetExtent === 0 || maxR / lastTargetExtent > 2.2 || lastTargetExtent / maxR > 2.2) {
      lastTargetExtent = maxR;
      resetCamera(orbitResult, showTransfer);
    }
  }

  function syncSecondarySatellites3D(secondarySatellites, satVec) {
    const list = secondarySatellites || [];
    const key = list.map(s => `${s.id}:${s.orbitSig || ""}`).join("|");
    if (key !== secondaryCacheKey) {
      secondaryCacheKey = key;
      for (const node of secondaryNodeMap.values()) {
        node.ringGeom.dispose();
        node.islGeom.dispose();
        node.beaconGeom.dispose();
        node.tagTex.dispose();
        node.tagSprite.material.dispose();
      }
      secondaryNodeMap.clear();
      while (secondarySatsGroup.children.length > 0) {
        secondarySatsGroup.remove(secondarySatsGroup.children[0]);
      }

      for (const sec of list) {
        const col = new THREE.Color(sec.color || "#fb7185");
        const ringPts = (sec.orbitRingEciKm || []).map(pt => eciKmToVec3(pt));
        const ringGeom = new THREE.BufferGeometry().setFromPoints(ringPts);
        const ringLine = new THREE.LineLoop(
          ringGeom,
          new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.42 })
        );
        const beaconGeom = new THREE.SphereGeometry(0.024, 14, 14);
        const beacon = new THREE.Mesh(beaconGeom, new THREE.MeshBasicMaterial({ color: col }));
        const { sprite: tagSprite, tex: tagTex } = makeTagSprite(sec.shortName || sec.name, sec.color || "#fb7185");
        const { geom: islGeom, attr: islAttr } = createDynamicLineGeom();
        const islLine = new THREE.Line(
          islGeom,
          new THREE.LineDashedMaterial({ color: col, dashSize: 0.06, gapSize: 0.04, transparent: true, opacity: 0.82 })
        );
        islLine.frustumCulled = false;
        secondarySatsGroup.add(ringLine, beacon, tagSprite, islLine);
        secondaryNodeMap.set(sec.id, { ringGeom, beaconGeom, beacon, tagSprite, tagTex, islGeom, islAttr, islLine });
      }
    }

    for (const sec of list) {
      const node = secondaryNodeMap.get(sec.id);
      if (!node || !sec.rEciKm) continue;
      const secVec = setEciKmToVec3(tmpSecVec, sec.rEciKm);
      const camD = camera.position.distanceTo(secVec);
      const sc = Math.max(0.55, Math.min(5.0, camD * 0.22));
      node.beacon.position.copy(secVec);
      node.beacon.scale.setScalar(sc);
      node.tagSprite.position.set(secVec.x, secVec.y + 0.065 * sc, secVec.z);
      node.tagSprite.scale.set(0.24 * sc, 0.072 * sc, 1);

      if (sec.islUnobstructed) {
        writeLineSegmentAttr(node.islAttr, satVec, secVec);
        node.islLine.computeLineDistances();
        node.islLine.visible = true;
      } else {
        node.islLine.visible = false;
      }
    }
  }

  function render(frameArgs) {
    const {
      theme = "dark",
      cameraFrame = "eci",
      primaryLabel = "主航天器",
      orbitResult,
      gmstRad,
      sunInfo,
      station,
      stationLook,
      networkStationItems = [],
      minElevationDeg = 10,
      showTransfer,
      showMotionTrail = true,
      showUmbraCone = true,
      showStationCone = true,
      showAngleGizmos = false,
      constellationData,
      secondarySatellites = [],
      ghostEciKm = null,
      maneuverBurning = false,
      maneuverElapsedSec = null,
      cpaMissSegment = null,
      lvlhRicTrack = null,
      lambertArcEciKm = null
    } = frameArgs || {};
    if (!orbitResult) return false;
    resizeIfNeeded();
    lastRenderedPrimaryLabel = primaryLabel;
    lastRenderedStation = station;
    lastRenderedSecondaries = secondarySatellites;

    if (theme !== lastTheme) {
      lastTheme = theme;
      const isPaper = theme === "paper";
      paperUniform.value = isPaper ? 1.0 : 0.0;
      atmosphereMat.blending = isPaper ? THREE.NormalBlending : THREE.AdditiveBlending;
      atmosphereMat.needsUpdate = true;
      starPoints.visible = !isPaper;
      sunCoronaSprite.visible = !isPaper;
      orbitLine.material.color.setHex(isPaper ? 0x4338ca : 0x7dd3fc);
      eqLine.material.color.setHex(isPaper ? 0x0284c7 : 0x38bdf8);
      eqLine.material.opacity = isPaper ? 0.38 : 0.2;
      trailMat.blending = isPaper ? THREE.NormalBlending : THREE.AdditiveBlending;
      trailMat.opacity = isPaper ? 0.68 : 0.88;
      umbraColorUniform.value.setHex(isPaper ? 0x4338ca : 0x312e81);
      umbraOpacityUniform.value = isPaper ? 0.14 : 0.26;
    }

    // Rotate Earth, Drifting Cloud Sphere & ECEF Reference Group by real GMST
    earthMesh.rotation.y = gmstRad;
    cloudMesh.rotation.y = gmstRad * 1.032 + 0.18;
    ecefGroup.rotation.y = gmstRad;
    ecefGroup.visible = cameraFrame === "ecef";
    orbitLine.material.transparent = cameraFrame === "ecef";
    orbitLine.material.opacity = cameraFrame === "ecef" ? 0.28 : 1.0;

    // Update Sun direction, Distant Solar Corona + 3D Earth Umbra Shadow Cone (zero allocation)
    if (sunInfo?.uSunEci) {
      const su = sunInfo.uSunEci;
      tmpSunVec.set(su[0], su[2], -su[1]).normalize();
      sunDirUniform.value.copy(tmpSunVec);
      sunLight.position.copy(tmpSunVec).multiplyScalar(50);
      sunCoronaSprite.position.copy(tmpSunVec).multiplyScalar(142);
      tmpAntiSun.copy(tmpSunVec).negate();
      umbraConeMesh.quaternion.setFromUnitVectors(UP_AXIS, tmpAntiSun);
    }
    umbraConeMesh.visible = Boolean(showUmbraCone);
    plumeMesh.visible = Boolean(maneuverBurning || (showTransfer && orbitResult.hohmann?.isLowThrust));

    const el = orbitResult.elements;
    const hoh = orbitResult.hohmann;
    const sig = `${el.semiMajorAxisKm.toFixed(1)}|${el.eccentricity.toFixed(5)}|${el.inclinationDeg.toFixed(2)}|${el.raanDeg.toFixed(2)}|${el.argPerigeeDeg.toFixed(2)}|${hoh.targetAltKm.toFixed(0)}|${hoh.targetInclinationDeg.toFixed(2)}|${hoh.isLowThrust ? "s" : "i"}|${showTransfer ? 1 : 0}|${cameraFrame === "ecef" ? "e" : "i"}|${constellationData?.planeRings?.length || 0}`;

    if (sig !== lastOrbitSignature) {
      lastOrbitSignature = sig;
      rebuildStaticOrbitGeometry(orbitResult, showTransfer, constellationData, gmstRad);
    }

    // Position Spacecraft & Orient in True LVLH Attitude + Sun-Tracking Solar Wings
    const inst = orbitResult.instantaneous;
    const satVec = setEciKmToVec3(tmpSatVec, inst.rEciKm);
    const vVec = setEciKmToVec3(tmpVelVec, inst.vEciKmS).normalize();

    // Camera Reference Frame Transitions & Tracking (ECI Inertial / ECEF Earth-Fixed / Spacecraft Chase)
    if (cameraFrame !== lastCameraFrame) {
      if (cameraFrame === "chase") {
        controls.minDistance = 0.12;
        const radialOut = satVec.clone().normalize();
        const chaseDist = Math.max(0.28, Math.min(1.5, (el.apogeeRadiusKm / R_EQ) * 0.24));
        camera.position
          .copy(satVec)
          .addScaledVector(vVec, -chaseDist * 0.85)
          .addScaledVector(radialOut, chaseDist * 0.58);
        controls.target.copy(satVec);
      } else {
        controls.minDistance = 1.32;
        if (lastCameraFrame === "chase") {
          resetCamera(orbitResult, showTransfer);
        } else {
          controls.target.set(0, 0, 0);
        }
      }
      lastCameraFrame = cameraFrame;
      lastGmstForCam = gmstRad;
      lastSatVecForChase.copy(satVec);
      hasLastSatVec = true;
    } else if (cameraFrame === "ecef") {
      if (lastGmstForCam !== null) {
        const dGmst = gmstRad - lastGmstForCam;
        if (Math.abs(dGmst) > 1e-9) {
          camera.position.applyAxisAngle(UP_AXIS, dGmst);
        }
      }
      controls.target.set(0, 0, 0);
      lastGmstForCam = gmstRad;
    } else if (cameraFrame === "chase") {
      if (hasLastSatVec) {
        tmpChaseDelta.subVectors(satVec, lastSatVecForChase);
        camera.position.add(tmpChaseDelta);
      }
      controls.target.copy(satVec);
    } else {
      lastGmstForCam = gmstRad;
    }
    lastSatVecForChase.copy(satVec);
    hasLastSatVec = true;
    satGroup.position.copy(satVec);
    const camDist = camera.position.distanceTo(satVec);
    const satScale = Math.max(0.45, Math.min(8.5, camDist * 0.22));
    satGroup.scale.setScalar(satScale);

    tmpLvlhZ.copy(satVec).normalize().negate(); // +Z = Nadir toward Earth center
    tmpLvlhX.crossVectors(satVec, vVec);
    if (tmpLvlhX.lengthSq() > 1e-8) {
      tmpLvlhX.normalize(); // +X = Orbit normal (solar wings spanwise axis)
      tmpLvlhY.crossVectors(tmpLvlhZ, tmpLvlhX).normalize(); // +Y = Along-track velocity
      tmpRotMat.makeBasis(tmpLvlhX, tmpLvlhY, tmpLvlhZ);
      satGroup.quaternion.setFromRotationMatrix(tmpRotMat);

      // Articulate solar panels around spanwise X axis to track the Sun
      tmpInvQuat.copy(satGroup.quaternion).invert();
      tmpSunLocal.copy(sunDirUniform.value).applyQuaternion(tmpInvQuat);
      wingsMesh.rotation.x = Math.atan2(tmpSunLocal.z, tmpSunLocal.y);
    } else {
      satGroup.lookAt(0, 0, 0);
    }

    // V9.0: Render Hill / Clohessy-Wiltshire LVLH Relative Motion Corridor around Primary Spacecraft
    if (Array.isArray(lvlhRicTrack) && lvlhRicTrack.length > 1 && tmpLvlhX.lengthSq() > 1e-8) {
      const count = Math.min(MAX_LVLH_PTS, lvlhRicTrack.length);
      for (let i = 0; i < count; i++) {
        const [dR, dI, dC] = lvlhRicTrack[i];
        const rScene = dR / R_EQ;
        const iScene = dI / R_EQ;
        const cScene = dC / R_EQ;
        const off = i * 3;
        // +Radial = -tmpLvlhZ, +In-track = +tmpLvlhY, +Cross-track = +tmpLvlhX
        lvlhPosBuffer[off] = satVec.x - rScene * tmpLvlhZ.x + iScene * tmpLvlhY.x + cScene * tmpLvlhX.x;
        lvlhPosBuffer[off + 1] = satVec.y - rScene * tmpLvlhZ.y + iScene * tmpLvlhY.y + cScene * tmpLvlhX.y;
        lvlhPosBuffer[off + 2] = satVec.z - rScene * tmpLvlhZ.z + iScene * tmpLvlhY.z + cScene * tmpLvlhX.z;
      }
      lvlhPosAttr.needsUpdate = true;
      lvlhGeom.setDrawRange(0, count);
      lvlhTrackLine.visible = true;
    } else {
      lvlhTrackLine.visible = false;
    }

    // Dynamic True Anomaly ν Gizmo Arc
    gizmoGroup.visible = Boolean(showAngleGizmos);
    if (showAngleGizmos) {
      const incRad = el.inclinationDeg * DEG2RAD;
      const raanRad = el.raanDeg * DEG2RAD;
      const argpRad = el.argPerigeeDeg * DEG2RAD;
      const nuNow = el.trueAnomalyDeg * DEG2RAD;
      const nuPts = [];
      for (let i = 0; i <= 28; i++) {
        const nuStep = (i / 28) * nuNow;
        const { rEci } = keplerianToECI({
          aKm: el.semiMajorAxisKm * 0.86,
          e: el.eccentricity,
          incRad,
          raanRad,
          argPerigeeRad: argpRad,
          nuRad: nuStep
        });
        nuPts.push(eciKmToVec3(rEci));
      }
      nuArcGeom.setFromPoints(nuPts);
      nuSprite.position.copy(nuPts[14]).multiplyScalar(1.06);
    }

    // Update Wide Glowing Orbit Motion Ribbon (zero-GC buffer fill)
    trailMesh.visible = Boolean(showMotionTrail);
    if (showMotionTrail) {
      if (Number.isFinite(maneuverElapsedSec)) {
        // Sample trailing points along the exact 3-stage maneuver curve (uniform in curve arc for zero sagitta!)
        const curM = evaluateManeuverTrajectoryAt(orbitResult, maneuverElapsedSec);
        if (curM.stage === 2) {
          const sHead = curM.sCurve;
          const sSpan = Math.min(sHead, hoh.isLowThrust ? 0.08 : 0.22);
          for (let i = 0; i <= TRAIL_SEGMENTS; i++) {
            if (i === TRAIL_SEGMENTS || sSpan <= 1e-4) {
              trailCenterPts[i].copy(satVec);
            } else {
              const sPast = sHead - (1 - i / TRAIL_SEGMENTS) * sSpan;
              const { rEci } = sampleTransferCurvePoint(orbitResult, sPast);
              trailCenterPts[i].set(rEci[0] / R_EQ, rEci[2] / R_EQ, -rEci[1] / R_EQ);
            }
          }
        } else {
          const cycleSec = curM.cycleSec || 7200;
          const tInCycle = ((maneuverElapsedSec % cycleSec) + cycleSec) % cycleSec;
          const maxStageSpan =
            curM.stage === 1
              ? Math.min(curM.stageElapsedSec, curM.stageDurSec * 0.42)
              : Math.min(curM.stageElapsedSec, (curM.targetPeriodSec || curM.stageDurSec) * 0.16);
          const spanSec = Math.min(tInCycle, maxStageSpan);
          for (let i = 0; i <= TRAIL_SEGMENTS; i++) {
            if (i === TRAIL_SEGMENTS || spanSec <= 0.5) {
              trailCenterPts[i].copy(satVec);
            } else {
              const mPast = evaluateManeuverTrajectoryAt(orbitResult, tInCycle - (1 - i / TRAIL_SEGMENTS) * spanSec);
              const r = mPast.rEciKm;
              trailCenterPts[i].set(r[0] / R_EQ, r[2] / R_EQ, -r[1] / R_EQ);
            }
          }
        }
      } else {
        const incRad = el.inclinationDeg * DEG2RAD;
        const raanRad = el.raanDeg * DEG2RAD;
        const argpRad = el.argPerigeeDeg * DEG2RAD;
        const nuHead = el.trueAnomalyDeg * DEG2RAD;
        const spanRad = 78 * DEG2RAD;
        for (let i = 0; i <= TRAIL_SEGMENTS; i++) {
          if (i === TRAIL_SEGMENTS) {
            trailCenterPts[i].copy(satVec);
          } else {
            const nuVal = nuHead - (1 - i / TRAIL_SEGMENTS) * spanRad;
            const { rEci } = keplerianToECI({
              aKm: el.semiMajorAxisKm,
              e: el.eccentricity,
              incRad,
              raanRad,
              argPerigeeRad: argpRad,
              nuRad: nuVal
            });
            trailCenterPts[i].set(rEci[0] / R_EQ, rEci[2] / R_EQ, -rEci[1] / R_EQ);
          }
        }
      }

      const baseHalfW = Math.max(0.008, 0.0115 * satScale);
      for (let s = 0; s < TRAIL_SEGMENTS; s++) {
        const p0 = trailCenterPts[s];
        const p1 = trailCenterPts[s + 1];
        tmpTangent.subVectors(p1, p0);
        if (tmpTangent.lengthSq() < 1e-10) tmpTangent.copy(vVec);
        else tmpTangent.normalize();
        tmpViewDir.subVectors(camera.position, p0).normalize();
        tmpSide.crossVectors(tmpViewDir, tmpTangent);
        if (tmpSide.lengthSq() < 1e-8) tmpSide.set(0, 1, 0);
        else tmpSide.normalize();

        const w0 = baseHalfW * (0.18 + 0.82 * (s / TRAIL_SEGMENTS));
        const w1 = baseHalfW * (0.18 + 0.82 * ((s + 1) / TRAIL_SEGMENTS));

        const ax = p0.x + tmpSide.x * w0, ay = p0.y + tmpSide.y * w0, az = p0.z + tmpSide.z * w0;
        const bx = p0.x - tmpSide.x * w0, by = p0.y - tmpSide.y * w0, bz = p0.z - tmpSide.z * w0;
        const cx = p1.x + tmpSide.x * w1, cy = p1.y + tmpSide.y * w1, cz = p1.z + tmpSide.z * w1;
        const dx = p1.x - tmpSide.x * w1, dy = p1.y - tmpSide.y * w1, dz = p1.z - tmpSide.z * w1;

        const off = s * 18;
        trailPosBuffer[off + 0] = ax; trailPosBuffer[off + 1] = ay; trailPosBuffer[off + 2] = az;
        trailPosBuffer[off + 3] = bx; trailPosBuffer[off + 4] = by; trailPosBuffer[off + 5] = bz;
        trailPosBuffer[off + 6] = cx; trailPosBuffer[off + 7] = cy; trailPosBuffer[off + 8] = cz;
        trailPosBuffer[off + 9] = cx; trailPosBuffer[off + 10] = cy; trailPosBuffer[off + 11] = cz;
        trailPosBuffer[off + 12] = bx; trailPosBuffer[off + 13] = by; trailPosBuffer[off + 14] = bz;
        trailPosBuffer[off + 15] = dx; trailPosBuffer[off + 16] = dy; trailPosBuffer[off + 17] = dz;
      }
      trailPosAttr.needsUpdate = true;
    }

    // Velocity vector arrow (in-place DynamicDrawUsage buffer update)
    const arrowLen = Math.max(0.18, (el.apogeeRadiusKm / R_EQ) * 0.18);
    tmpVelTip.copy(satVec).addScaledVector(vVec, arrowLen);
    writeLineSegmentAttr(velLineAttr, satVec, tmpVelTip);

    // Nadir beam to Earth ellipsoid surface
    const sub = inst.subSatellite;
    const subEcef = geodeticToECEF(sub.latDeg, sub.lonDeg, 0);
    const cosG = Math.cos(gmstRad);
    const sinG = Math.sin(gmstRad);
    tmpSubVec.set(
      (cosG * subEcef[0] - sinG * subEcef[1]) / R_EQ,
      subEcef[2] / R_EQ,
      -(sinG * subEcef[0] + cosG * subEcef[1]) / R_EQ
    );
    writeLineSegmentAttr(nadirLineAttr, tmpSubVec, satVec);
    nadirLine.computeLineDistances();

    // Ground Station 3D Beacon, Minimum-Elevation Visibility Cone & LOS Laser Link
    if (station) {
      const stEcef = geodeticToECEF(station.latDeg, station.lonDeg, (station.altKm || 0) + 12);
      const stVec = tmpStationVec.set(
        (cosG * stEcef[0] - sinG * stEcef[1]) / R_EQ,
        stEcef[2] / R_EQ,
        -(sinG * stEcef[0] + cosG * stEcef[1]) / R_EQ
      );
      stationBeacon.position.copy(stVec);
      stationBeacon.scale.setScalar(Math.max(0.6, Math.min(4.0, camera.position.length() * 0.22)));
      stationBeacon.visible = true;

      stationConeGroup.visible = Boolean(showStationCone);
      if (showStationCone) {
        tmpZenith.copy(stVec).normalize();
        const coneH = Math.max(0.22, Math.min(1.35, ((el.apogeeRadiusKm / R_EQ) - 0.98) * 0.62));
        const halfApertureDeg = Math.max(16, Math.min(73, 90 - minElevationDeg));
        const coneR = coneH * Math.tan(halfApertureDeg * DEG2RAD);
        stationConeGroup.position.copy(stVec);
        stationConeGroup.quaternion.setFromUnitVectors(UP_AXIS, tmpZenith);
        stationConeGroup.scale.set(coneR, coneH, coneR);
        const visCol = stationLook?.visible ? 0x34d399 : 0x38bdf8;
        stConeMat.color.setHex(visCol);
        stConeMat.opacity = stationLook?.visible ? 0.18 : 0.09;
        stConeRimMat.color.setHex(visCol);
      }

      if (stationLook?.visible) {
        writeLineSegmentAttr(commsLinkAttr, stVec, satVec);
        commsLinkLine.computeLineDistances();
        commsLinkLine.visible = true;
      } else {
        commsLinkLine.visible = false;
      }
    } else {
      stationBeacon.visible = false;
      stationConeGroup.visible = false;
      commsLinkLine.visible = false;
    }

    // Extra Multi-Station TT&C Network Beacons & Simultaneous 3D Tracking Links (zero filter allocation)
    lastRenderedExtraStations.length = 0;
    if (station && networkStationItems.length > 0) {
      for (let i = 0; i < networkStationItems.length; i++) {
        const it = networkStationItems[i];
        if (it.station.id !== station.id) lastRenderedExtraStations.push(it);
      }
    }
    const beaconScale = Math.max(0.55, Math.min(3.6, camera.position.length() * 0.2));
    for (let k = 0; k < MAX_NET_STATIONS; k++) {
      const slot = netStationPool[k];
      const item = lastRenderedExtraStations[k];
      if (!item) {
        slot.beacon.visible = false;
        slot.linkLine.visible = false;
        continue;
      }
      const nEcef = geodeticToECEF(item.station.latDeg, item.station.lonDeg, (item.station.altKm || 0) + 12);
      const nVec = tmpNetVec.set(
        (cosG * nEcef[0] - sinG * nEcef[1]) / R_EQ,
        nEcef[2] / R_EQ,
        -(sinG * nEcef[0] + cosG * nEcef[1]) / R_EQ
      );
      slot.beacon.position.copy(nVec);
      slot.beacon.scale.setScalar(beaconScale);
      slot.beacon.material.color.setHex(item.look?.visible ? 0x34d399 : 0x38bdf8);
      slot.beacon.visible = true;
      if (item.look?.visible) {
        writeLineSegmentAttr(slot.linkAttr, nVec, satVec);
        slot.linkLine.computeLineDistances();
        slot.linkLine.visible = true;
      } else {
        slot.linkLine.visible = false;
      }
    }

    // Secondary Multi-Satellite Comparison & 3D Inter-Satellite Links
    syncSecondarySatellites3D(secondarySatellites, satVec);

    // Walker Constellation Satellite Positions (in-place zero-GC buffer update)
    if (constellationData && constellationData.satellites.length > 0) {
      const count = Math.min(MAX_WALKER_SATS, constellationData.satellites.length);
      constellationGroup.visible = true;
      for (let idx = 0; idx < count; idx++) {
        const r = constellationData.satellites[idx].rEciKm;
        walkerBuffer[idx * 3] = r[0] / R_EQ;
        walkerBuffer[idx * 3 + 1] = r[2] / R_EQ;
        walkerBuffer[idx * 3 + 2] = -r[1] / R_EQ;
      }
      walkerPosAttr.needsUpdate = true;
      walkerPointsGeom.setDrawRange(0, count);
    } else {
      constellationGroup.visible = false;
    }

    // Cross-View Holographic Ghost Marker (when hovering 1-Orbit Profile Chart)
    if (Array.isArray(ghostEciKm) && ghostEciKm.length === 3) {
      const gVec = setEciKmToVec3(tmpGhostVec, ghostEciKm);
      ghostGroup.position.copy(gVec);
      ghostGroup.scale.setScalar(Math.max(0.55, Math.min(6.0, camera.position.distanceTo(gVec) * 0.22)));
      ghostHalo.lookAt(camera.position);
      ghostGroup.visible = true;
    } else {
      ghostGroup.visible = false;
    }

    // V8.0 + V10.0: 3D CPA Miss-Distance Highlight Vector & 3D RIC Covariance Uncertainty Ellipsoid
    if (cpaMissSegment && Array.isArray(cpaMissSegment.aEciKm) && Array.isArray(cpaMissSegment.bEciKm)) {
      setEciKmToVec3(tmpCpaAVec, cpaMissSegment.aEciKm);
      setEciKmToVec3(tmpCpaBVec, cpaMissSegment.bEciKm);
      writeLineSegmentAttr(cpaMissAttr, tmpCpaAVec, tmpCpaBVec);
      cpaMissLine.computeLineDistances();
      cpaMissLine.visible = true;

      const sig = cpaMissSegment.sigmaRicKm || [0.12, 0.85, 0.2];
      // Exaggerate visual 3-sigma envelope cleanly to scene scale so cigar-shaped along-track covariance is legible
      const visGain = Math.max(0.022, Math.min(0.11, camDist * 0.028));
      const maxSig = Math.max(0.2, sig[0], sig[1], sig[2]);
      cpaEllipsoidMesh.position.copy(tmpCpaAVec);
      cpaEllipsoidMesh.quaternion.copy(satGroup.quaternion);
      // satGroup basis: X = Cross-track (C), Y = Along-track (I), Z = Nadir (-R)
      cpaEllipsoidMesh.scale.set(
        visGain * Math.max(0.28, sig[2] / maxSig),
        visGain * Math.max(0.45, (sig[1] / maxSig) * 1.65),
        visGain * Math.max(0.24, sig[0] / maxSig)
      );
      cpaEllipsoidMesh.visible = true;
    } else {
      cpaMissLine.visible = false;
      cpaEllipsoidMesh.visible = false;
    }

    // V10.0: 3D Lambert Spacecraft-to-Spacecraft Rendezvous Intercept Arc + Future Target Halo
    if (Array.isArray(lambertArcEciKm) && lambertArcEciKm.length >= 2) {
      const count = Math.min(MAX_LAMBERT_PTS, lambertArcEciKm.length);
      for (let i = 0; i < count; i++) {
        const pt = lambertArcEciKm[i];
        lambertPosBuffer[i * 3] = pt[0] / R_EQ;
        lambertPosBuffer[i * 3 + 1] = pt[2] / R_EQ;
        lambertPosBuffer[i * 3 + 2] = -pt[1] / R_EQ;
      }
      lambertPosAttr.needsUpdate = true;
      lambertGeom.setDrawRange(0, count);
      lambertArcLine.computeLineDistances();
      lambertArcLine.visible = true;

      const endPt = lambertArcEciKm[count - 1];
      lambertTargetHalo.position.set(endPt[0] / R_EQ, endPt[2] / R_EQ, -endPt[1] / R_EQ);
      lambertTargetHalo.scale.setScalar(Math.max(0.65, Math.min(5.0, camera.position.distanceTo(lambertTargetHalo.position) * 0.24)));
      lambertTargetHalo.lookAt(camera.position);
      lambertTargetHalo.visible = true;
    } else {
      lambertArcLine.visible = false;
      lambertTargetHalo.visible = false;
    }

    // Smooth 650ms Cubic-Ease-Out Camera Fly-To Progression
    let flyMoving = false;
    if (flyAnim.active) {
      const u = Math.min(1, (performance.now() - flyAnim.startMs) / flyAnim.durationMs);
      const ease = 1 - Math.pow(1 - u, 3);
      camera.position.lerpVectors(flyAnim.fromPos, flyAnim.toPos, ease);
      controls.target.lerpVectors(flyAnim.fromTarget, flyAnim.toTarget, ease);
      if (u >= 1) flyAnim.active = false;
      else flyMoving = true;
    }

    const cameraMoved = controls.update();
    renderer.render(scene, camera);
    return Boolean(cameraMoved || flyMoving);
  }

  return {
    render,
    setViewportSize,
    resetCamera,
    flyToStation,
    pickAtClientXY,
    pickGlobeLatLonAtClientXY,
    controls
  };
}
