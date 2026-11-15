import * as THREE from "./vendor/three-core.js";
import { OrbitControls } from "./vendor/three-core.js";
import { WORLD_LAND_RINGS } from "./vendor/world-land.js";
import { EARTH, DEG2RAD, keplerianToECI, geodeticToECEF } from "./orbit-engine.js";

const R_EQ = EARTH.R_EQ;

// Major world metropolitan clusters [lon, lat, radiusPx, intensity] for night-side lights
const CITY_CLUSTERS = [
  [116.4, 39.9, 14, 1.0], [117.2, 39.1, 10, 0.85], [121.5, 31.2, 16, 1.0], [120.2, 30.3, 11, 0.85],
  [114.1, 22.5, 15, 1.0], [113.3, 23.1, 13, 0.92], [104.1, 30.7, 12, 0.85], [114.3, 30.6, 11, 0.82],
  [108.9, 34.3, 10, 0.78], [121.5, 25.0, 9, 0.88], [126.9, 37.6, 13, 0.95], [139.7, 35.7, 16, 1.0],
  [135.5, 34.7, 12, 0.9], [103.8, 1.35, 9, 0.85], [106.8, -6.2, 12, 0.85], [100.5, 13.7, 11, 0.82],
  [77.2, 28.6, 15, 0.95], [72.9, 19.1, 13, 0.9], [88.4, 22.6, 12, 0.84], [77.6, 13.0, 10, 0.8],
  [55.3, 25.2, 10, 0.86], [31.2, 30.0, 13, 0.92], [37.6, 55.7, 14, 0.92], [28.9, 41.0, 11, 0.85],
  [-0.1, 51.5, 15, 0.98], [2.35, 48.85, 14, 0.95], [6.9, 50.9, 14, 0.92], [9.2, 45.5, 12, 0.88],
  [-3.7, 40.4, 11, 0.85], [13.4, 52.5, 11, 0.84], [18.1, 59.3, 8, 0.75], [3.4, 6.5, 10, 0.78],
  [28.0, -26.2, 10, 0.78], [-74.0, 40.7, 17, 1.0], [-77.0, 38.9, 13, 0.9], [-87.6, 41.9, 14, 0.92],
  [-79.4, 43.7, 12, 0.86], [-84.4, 33.7, 12, 0.84], [-95.4, 29.8, 12, 0.86], [-96.8, 32.8, 11, 0.84],
  [-118.2, 34.1, 15, 0.96], [-122.4, 37.8, 12, 0.88], [-122.3, 47.6, 10, 0.8], [-99.1, 19.4, 14, 0.92],
  [-46.6, -23.5, 15, 0.94], [-43.2, -22.9, 11, 0.84], [-58.4, -34.6, 13, 0.88], [-70.6, -33.4, 9, 0.78],
  [151.2, -33.9, 11, 0.85], [144.9, -37.8, 10, 0.82]
];

function eciKmToVec3([x, y, z]) {
  return new THREE.Vector3(x / R_EQ, z / R_EQ, -y / R_EQ);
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
  oceanGrad.addColorStop(0.0, "#0b2447");
  oceanGrad.addColorStop(0.22, "#0a2e63");
  oceanGrad.addColorStop(0.5, "#0d3b7a");
  oceanGrad.addColorStop(0.78, "#0a2e63");
  oceanGrad.addColorStop(1.0, "#0b2447");
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle bathymetric graticule
  ctx.strokeStyle = "rgba(125, 211, 252, 0.08)";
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

  // Continental biome gradient (ice caps -> boreal -> temperate -> desert -> tropical rainforest)
  const landGrad = ctx.createLinearGradient(0, 0, 0, H);
  landGrad.addColorStop(0.0, "#e2e8f0");
  landGrad.addColorStop(0.11, "#94a3b8");
  landGrad.addColorStop(0.22, "#2f6b4f");
  landGrad.addColorStop(0.34, "#7a6f49");
  landGrad.addColorStop(0.47, "#216e47");
  landGrad.addColorStop(0.53, "#1e6b43");
  landGrad.addColorStop(0.66, "#7b6c46");
  landGrad.addColorStop(0.78, "#33694e");
  landGrad.addColorStop(0.88, "#cbd5e1");
  landGrad.addColorStop(1.0, "#f1f5f9");

  ctx.save();
  ctx.shadowColor = "rgba(56, 189, 248, 0.48)";
  ctx.shadowBlur = 9;
  ctx.fillStyle = landGrad;
  ctx.strokeStyle = "rgba(110, 231, 183, 0.55)";
  ctx.lineWidth = 1.2;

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

  // 2) Night City Lights (R,G) + Land Mask (B) Texture (1024 x 512)
  const NW = 1024;
  const NH = 512;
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

  // Additive city lights inside clipped continents (R, G channels)
  nctx.globalCompositeOperation = "lighter";
  for (const [lon, lat, rad, intensity] of CITY_CLUSTERS) {
    const cx = ((lon + 180) / 360) * NW;
    const cy = ((90 - lat) / 180) * NH;
    const g = nctx.createRadialGradient(cx, cy, 0.5, cx, cy, rad);
    const rCol = Math.round(255 * intensity);
    const gCol = Math.round(195 * intensity);
    g.addColorStop(0, `rgba(${rCol}, ${gCol}, 0, 0.95)`);
    g.addColorStop(0.4, `rgba(${rCol}, ${Math.round(150 * intensity)}, 0, 0.45)`);
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    nctx.fillStyle = g;
    nctx.beginPath();
    nctx.arc(cx, cy, rad, 0, Math.PI * 2);
    nctx.fill();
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

export function createOrbitWebGLController(canvas) {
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

  // Earth WGS-84 Ellipsoid + Custom Day/Night Terminator & City Lights Shader
  const { dayTex, nightTex } = buildEarthTextures();
  const sunDirUniform = { value: new THREE.Vector3(1, 0.2, 0.4).normalize() };

  const earthMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uDayMap: { value: dayTex },
      uNightMaskMap: { value: nightTex },
      uSunDir: sunDirUniform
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
      uniform vec3 uSunDir;
      varying vec3 vObjPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      const float PI = 3.141592653589793;

      void main() {
        vec3 p = normalize(vObjPos);
        // ECEF mapping matching eciKmToVec3(x, z, -y)
        float lon = atan(-p.z, p.x);
        float lat = asin(clamp(p.y, -1.0, 1.0));
        vec2 uv = vec2((lon + PI) / (2.0 * PI), (0.5 * PI - lat) / PI);

        vec3 dayColor = texture2D(uDayMap, uv).rgb;
        vec3 nightSample = texture2D(uNightMaskMap, uv).rgb;
        float landMask = nightSample.b;
        float oceanMask = 1.0 - landMask;
        vec3 cityLights = vec3(1.0, 0.78, 0.34) * (nightSample.r * 1.35);

        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(uSunDir);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotl = dot(N, L);

        float dayFactor = smoothstep(-0.12, 0.18, ndotl);
        float twilight = exp(-pow((ndotl + 0.02) * 8.5, 2.0));

        // Diffuse + Ocean solar specular sun-glint
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 46.0) * oceanMask * smoothstep(0.0, 0.25, ndotl);

        vec3 litDay = dayColor * (0.20 + 0.92 * max(ndotl, 0.0)) + vec3(0.55, 0.78, 1.0) * spec * 0.55;
        vec3 darkNight = dayColor * 0.065 + cityLights * (1.0 - smoothstep(-0.16, 0.08, ndotl));
        vec3 twilightGlow = vec3(0.95, 0.42, 0.18) * twilight * 0.22;

        // Subtle atmospheric rim scattering on surface
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
        vec3 rimColor = mix(vec3(0.08, 0.18, 0.45), vec3(0.28, 0.68, 1.0), dayFactor) * fresnel * 0.52;

        vec3 finalCol = mix(darkNight, litDay, dayFactor) + twilightGlow + rimColor;
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `
  });

  const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), earthMaterial);
  earthMesh.scale.set(1, 1 - EARTH.FLATTENING, 1);
  scene.add(earthMesh);

  // Outer Rayleigh Atmosphere Fresnel Halo
  const atmosphereMat = new THREE.ShaderMaterial({
    uniforms: { uSunDir: sunDirUniform },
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
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float rim = pow(0.66 - dot(-N, V), 3.2);
        float sunSide = smoothstep(-0.35, 0.55, dot(N, normalize(uSunDir)));
        vec3 glowCol = mix(vec3(0.12, 0.28, 0.72), vec3(0.32, 0.76, 1.0), sunSide);
        gl_FragColor = vec4(glowCol, clamp(rim * (0.28 + 0.62 * sunSide), 0.0, 0.82));
      }
    `,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false
  });
  const atmosphereMesh = new THREE.Mesh(new THREE.SphereGeometry(1.055, 64, 48), atmosphereMat);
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

  // Spacecraft 3D Model (Gold Bus + Twin Solar Arrays + Glow)
  const satGroup = new THREE.Group();
  const busMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.045, 0.045, 0.045),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.75, roughness: 0.25, emissive: 0x78350f, emissiveIntensity: 0.5 })
  );
  const wingGeom = new THREE.BoxGeometry(0.15, 0.005, 0.036);
  const wingMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    metalness: 0.6,
    roughness: 0.2,
    emissive: 0x1d4ed8,
    emissiveIntensity: 0.45
  });
  const wingsMesh = new THREE.Mesh(wingGeom, wingMat);
  satGroup.add(busMesh, wingsMesh);
  scene.add(satGroup);

  // Velocity Vector Line & Nadir Line & Station Comms Link
  const velLineGeom = new THREE.BufferGeometry();
  const velLine = new THREE.Line(velLineGeom, new THREE.LineBasicMaterial({ color: 0xfacc15 }));
  scene.add(velLine);

  const nadirGeom = new THREE.BufferGeometry();
  const nadirLine = new THREE.Line(
    nadirGeom,
    new THREE.LineDashedMaterial({ color: 0x38bdf8, dashSize: 0.04, gapSize: 0.03, transparent: true, opacity: 0.7 })
  );
  scene.add(nadirLine);

  const stationBeacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.02, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0x34d399 })
  );
  scene.add(stationBeacon);

  const commsLinkGeom = new THREE.BufferGeometry();
  const commsLinkLine = new THREE.Line(
    commsLinkGeom,
    new THREE.LineDashedMaterial({ color: 0x34d399, dashSize: 0.05, gapSize: 0.03 })
  );
  scene.add(commsLinkLine);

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

  let lastOrbitSignature = "";
  let lastTargetExtent = 0;
  let lastTheme = "dark";

  function resizeIfNeeded() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(200, Math.round(rect.width || 720));
    const h = Math.max(140, Math.round(rect.height || 440));
    const dpr = Math.min(window.devicePixelRatio || 1, 2.2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  }

  function resetCamera(orbitResult, showTransfer = true) {
    if (!orbitResult) return;
    const maxR = Math.max(
      orbitResult.elements.apogeeRadiusKm,
      showTransfer ? orbitResult.hohmann.targetRadiusKm : 0,
      R_EQ * 1.35
    );
    const extent = maxR / R_EQ;
    const dist = Math.max(2.35, Math.min(145, extent * 2.45));
    camera.position.set(dist * 0.68, dist * 0.44, dist * 0.68);
    controls.target.set(0, 0, 0);
    controls.update();
  }

  function rebuildStaticOrbitGeometry(orbitResult, showTransfer, constellationData) {
    const el = orbitResult.elements;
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
    nodesGeom.setFromPoints([eciKmToVec3(ascState.rEci), eciKmToVec3(descState.rEci)]);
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

    // Hohmann / Plane-Change 3D Transfer Ellipse + Target Circular Orbit
    transferGroup.visible = Boolean(showTransfer);
    if (showTransfer) {
      const tPts = [];
      const targetIncRad = hoh.targetInclinationDeg * DEG2RAD;
      const tArgpRad = hoh.transferArgPerigeeDeg * DEG2RAD;
      for (let i = 0; i <= 96; i++) {
        const frac = i / 96;
        const nu = frac * Math.PI;
        const interpInc = incRad + (targetIncRad - incRad) * frac;
        const { rEci } = keplerianToECI({
          aKm: hoh.transferSemiMajorAxisKm,
          e: hoh.transferEccentricity,
          incRad: interpInc,
          raanRad,
          argPerigeeRad: tArgpRad,
          nuRad: nu
        });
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

  function render(frameArgs) {
    const {
      theme = "dark",
      orbitResult,
      gmstRad,
      sunInfo,
      station,
      stationLook,
      showTransfer,
      constellationData
    } = frameArgs || {};
    if (!orbitResult) return;
    resizeIfNeeded();

    if (theme !== lastTheme) {
      lastTheme = theme;
      const isPaper = theme === "paper";
      starPoints.visible = !isPaper;
      orbitLine.material.color.setHex(isPaper ? 0x6d28d9 : 0xc084fc);
      eqLine.material.color.setHex(isPaper ? 0x0284c7 : 0x38bdf8);
      eqLine.material.opacity = isPaper ? 0.35 : 0.24;
    }

    // Rotate Earth by real GMST
    earthMesh.rotation.y = gmstRad;

    // Update Sun direction in Three.js coordinates
    if (sunInfo?.uSunEci) {
      const sVec = eciKmToVec3(sunInfo.uSunEci.map(v => v * R_EQ)).normalize();
      sunDirUniform.value.copy(sVec);
      sunLight.position.copy(sVec).multiplyScalar(50);
    }

    const el = orbitResult.elements;
    const hoh = orbitResult.hohmann;
    const sig = [
      el.semiMajorAxisKm.toFixed(1),
      el.eccentricity.toFixed(5),
      el.inclinationDeg.toFixed(2),
      el.raanDeg.toFixed(2),
      el.argPerigeeDeg.toFixed(2),
      hoh.targetAltKm.toFixed(0),
      hoh.targetInclinationDeg.toFixed(2),
      showTransfer ? "1" : "0",
      constellationData?.planeRings?.length || 0
    ].join("|");

    if (sig !== lastOrbitSignature) {
      lastOrbitSignature = sig;
      rebuildStaticOrbitGeometry(orbitResult, showTransfer, constellationData);
    }

    // Position Spacecraft & Scale Relative to Camera Distance
    const inst = orbitResult.instantaneous;
    const satVec = eciKmToVec3(inst.rEciKm);
    satGroup.position.copy(satVec);
    const camDist = camera.position.distanceTo(satVec);
    const satScale = Math.max(0.45, Math.min(8.5, camDist * 0.22));
    satGroup.scale.setScalar(satScale);
    satGroup.lookAt(0, 0, 0);

    // Velocity vector arrow
    const vVec = eciKmToVec3(inst.vEciKmS).normalize();
    const arrowLen = Math.max(0.18, (el.apogeeRadiusKm / R_EQ) * 0.18);
    velLineGeom.setFromPoints([satVec, satVec.clone().addScaledVector(vVec, arrowLen)]);

    // Nadir beam to Earth ellipsoid surface
    const sub = inst.subSatellite;
    const subEcef = geodeticToECEF(sub.latDeg, sub.lonDeg, 0);
    const cosG = Math.cos(gmstRad);
    const sinG = Math.sin(gmstRad);
    const subEci = [
      cosG * subEcef[0] - sinG * subEcef[1],
      sinG * subEcef[0] + cosG * subEcef[1],
      subEcef[2]
    ];
    nadirGeom.setFromPoints([eciKmToVec3(subEci), satVec]);
    nadirLine.computeLineDistances();

    // Ground Station 3D Beacon & LOS Laser Link
    if (station) {
      const stEcef = geodeticToECEF(station.latDeg, station.lonDeg, (station.altKm || 0) + 12);
      const stEci = [
        cosG * stEcef[0] - sinG * stEcef[1],
        sinG * stEcef[0] + cosG * stEcef[1],
        stEcef[2]
      ];
      const stVec = eciKmToVec3(stEci);
      stationBeacon.position.copy(stVec);
      stationBeacon.scale.setScalar(Math.max(0.6, Math.min(4.0, camera.position.length() * 0.22)));
      stationBeacon.visible = true;

      if (stationLook?.visible) {
        commsLinkGeom.setFromPoints([stVec, satVec]);
        commsLinkLine.computeLineDistances();
        commsLinkLine.visible = true;
      } else {
        commsLinkLine.visible = false;
      }
    }

    // Walker Constellation Satellite Positions (in-place zero-GC buffer update)
    if (constellationData && constellationData.satellites.length > 0) {
      const count = Math.min(MAX_WALKER_SATS, constellationData.satellites.length);
      constellationGroup.visible = true;
      for (let idx = 0; idx < count; idx++) {
        const v = eciKmToVec3(constellationData.satellites[idx].rEciKm);
        walkerBuffer[idx * 3] = v.x;
        walkerBuffer[idx * 3 + 1] = v.y;
        walkerBuffer[idx * 3 + 2] = v.z;
      }
      walkerPosAttr.needsUpdate = true;
      walkerPointsGeom.setDrawRange(0, count);
    } else {
      constellationGroup.visible = false;
    }

    controls.update();
    renderer.render(scene, camera);
  }

  return {
    render,
    resetCamera,
    controls
  };
}
