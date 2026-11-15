import {
  EARTH,
  DEG2RAD,
  RAD2DEG,
  PRESET_ORBITS,
  calculateOrbit,
  keplerianToECI,
  eciToSubsatellitePoint,
  solveKepler,
  trueFromEccentric,
  sampleGroundTrack
} from "./orbit-engine.js";

// Simplified world continent outlines [lon, lat] for crisp 2D & 3D rendering
const CONTINENTS = [
  // Eurasia
  [[-10,36],[0,38],[10,44],[25,38],[35,32],[48,30],[60,25],[72,21],[77,8],[88,22],[100,14],[104,2],[109,12],[117,22],[122,31],[121,39],[129,35],[135,35],[141,43],[143,52],[160,58],[170,66],[178,66],[140,73],[105,77],[70,73],[42,68],[28,71],[15,68],[5,60],[8,54],[-5,48],[-9,43],[-10,36]],
  // Africa
  [[-17,15],[-13,28],[-6,36],[10,37],[25,32],[33,30],[43,12],[51,11],[41,-2],[40,-15],[33,-26],[28,-33],[18,-34],[15,-23],[12,-6],[9,4],[0,5],[-8,5],[-17,15]],
  // North America
  [[-166,65],[-140,70],[-110,73],[-82,70],[-64,62],[-55,48],[-66,44],[-75,36],[-81,25],[-90,21],[-97,26],[-96,19],[-84,10],[-79,8],[-88,14],[-105,20],[-115,30],[-124,40],[-125,49],[-136,58],[-152,60],[-166,60],[-166,65]],
  // South America
  [[-78,9],[-62,10],[-50,1],[-35,-6],[-38,-15],[-43,-23],[-53,-33],[-65,-43],[-68,-54],[-74,-52],[-73,-40],[-71,-30],[-70,-18],[-77,-12],[-81,-5],[-78,9]],
  // Australia
  [[114,-22],[122,-17],[131,-12],[136,-13],[142,-11],[146,-18],[153,-27],[150,-37],[141,-38],[131,-32],[122,-34],[115,-34],[114,-22]],
  // Greenland
  [[-52,60],[-43,60],[-22,70],[-19,78],[-42,83],[-65,80],[-70,76],[-56,70],[-52,60]],
  // Japan / Taiwan / Hainan highlights
  [[130,31],[131,34],[137,37],[141,41],[140,36],[135,34],[130,31]]
];

const state = {
  mode: "altitudes",
  activePresetId: "iss",
  perigeeAltKm: 408,
  apogeeAltKm: 418,
  semiMajorAxisKm: 6791.137,
  eccentricity: 0.000736,
  inclinationDeg: 51.64,
  raanDeg: 45.0,
  argPerigeeDeg: 30.0,
  trueAnomalyDeg: 25.0,
  targetAltKm: 35786,
  playing: true,
  timeWarpMode: "auto",
  timeWarp: 220,
  simElapsedSec: 0,
  lastTrackRefreshMs: 0,
  gmstRad: 0.35,
  camera: {
    yaw: -0.68,
    pitch: 0.42,
    zoom: 1.0,
    dragging: false,
    lastX: 0,
    lastY: 0
  },
  orbitResult: null,
  groundTrack: []
};

// DOM Elements
const els = {
  presetList: document.getElementById("presetList"),
  presetDesc: document.getElementById("presetDesc"),
  regimeBadge: document.getElementById("regimeBadge"),
  edgeBadge: document.getElementById("edgeBadge"),
  modeAltBtn: document.getElementById("modeAltBtn"),
  modeKepBtn: document.getElementById("modeKepBtn"),
  altInputsGroup: document.getElementById("altInputsGroup"),
  kepInputsGroup: document.getElementById("kepInputsGroup"),
  perigeeAlt: document.getElementById("perigeeAlt"),
  perigeeAltRange: document.getElementById("perigeeAltRange"),
  apogeeAlt: document.getElementById("apogeeAlt"),
  apogeeAltRange: document.getElementById("apogeeAltRange"),
  semiMajorAxis: document.getElementById("semiMajorAxis"),
  semiMajorAxisRange: document.getElementById("semiMajorAxisRange"),
  eccentricity: document.getElementById("eccentricity"),
  eccentricityRange: document.getElementById("eccentricityRange"),
  inclination: document.getElementById("inclination"),
  inclinationRange: document.getElementById("inclinationRange"),
  raan: document.getElementById("raan"),
  raanRange: document.getElementById("raanRange"),
  argPerigee: document.getElementById("argPerigee"),
  argPerigeeRange: document.getElementById("argPerigeeRange"),
  trueAnomaly: document.getElementById("trueAnomaly"),
  trueAnomalyRange: document.getElementById("trueAnomalyRange"),
  targetAlt: document.getElementById("targetAlt"),
  targetAltRange: document.getElementById("targetAltRange"),
  edgeVerifyBtn: document.getElementById("edgeVerifyBtn"),
  edgeVerifyOutput: document.getElementById("edgeVerifyOutput"),
  playPauseBtn: document.getElementById("playPauseBtn"),
  timeWarpSelect: document.getElementById("timeWarpSelect"),
  resetCamBtn: document.getElementById("resetCamBtn"),
  subSatReadout: document.getElementById("subSatReadout"),
  orbit3dCanvas: document.getElementById("orbit3dCanvas"),
  groundTrackCanvas: document.getElementById("groundTrackCanvas"),
  kpiPeriod: document.getElementById("kpiPeriod"),
  kpiPeriodSub: document.getElementById("kpiPeriodSub"),
  kpiSpeed: document.getElementById("kpiSpeed"),
  kpiSpeedSub: document.getElementById("kpiSpeedSub"),
  kpiAlt: document.getElementById("kpiAlt"),
  kpiAltSub: document.getElementById("kpiAltSub"),
  kpiAe: document.getElementById("kpiAe"),
  kpiAeSub: document.getElementById("kpiAeSub"),
  kpiRaanDot: document.getElementById("kpiRaanDot"),
  kpiRaanDotSub: document.getElementById("kpiRaanDotSub"),
  kpiSwath: document.getElementById("kpiSwath"),
  kpiSwathSub: document.getElementById("kpiSwathSub"),
  dynamicsList: document.getElementById("dynamicsList"),
  stateVectorList: document.getElementById("stateVectorList"),
  perturbationHohmannList: document.getElementById("perturbationHohmannList")
};

function fmt(num, digits = 2) {
  return Number(num).toFixed(digits);
}

function formatDuration(sec) {
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = Math.round(sec % 60);
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
  }
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

function renderKV(container, rows) {
  container.innerHTML = rows
    .map(([k, v]) => `<div class="kv-row"><dt>${k}</dt><dd>${v}</dd></div>`)
    .join("");
}

function initPresets() {
  els.presetList.innerHTML = PRESET_ORBITS.map(
    p => `
      <button type="button" class="preset-btn ${p.id === state.activePresetId ? "active" : ""}" data-preset="${p.id}">
        <strong>${p.name}</strong>
        <small>${p.badge}</small>
      </button>
    `
  ).join("");

  els.presetList.addEventListener("click", e => {
    const btn = e.target.closest("[data-preset]");
    if (!btn) return;
    const preset = PRESET_ORBITS.find(p => p.id === btn.dataset.preset);
    if (!preset) return;
    applyPreset(preset);
  });
}

function applyPreset(preset) {
  state.activePresetId = preset.id;
  state.mode = "altitudes";
  state.perigeeAltKm = preset.perigeeAltKm;
  state.apogeeAltKm = preset.apogeeAltKm;
  state.inclinationDeg = preset.inclinationDeg;
  state.raanDeg = preset.raanDeg;
  state.argPerigeeDeg = preset.argPerigeeDeg;
  state.trueAnomalyDeg = preset.trueAnomalyDeg;
  state.targetAltKm = preset.targetAltKm;
  state.simElapsedSec = 0;

  els.modeAltBtn.classList.add("active");
  els.modeKepBtn.classList.remove("active");
  els.altInputsGroup.classList.remove("hidden");
  els.kepInputsGroup.classList.add("hidden");

  document.querySelectorAll(".preset-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.preset === preset.id);
  });
  els.presetDesc.textContent = preset.description;

  syncInputsFromState();
  recomputeAll();
}

function syncInputsFromState() {
  els.perigeeAlt.value = Math.round(state.perigeeAltKm);
  els.perigeeAltRange.value = Math.min(42000, Math.round(state.perigeeAltKm));
  els.apogeeAlt.value = Math.round(state.apogeeAltKm);
  els.apogeeAltRange.value = Math.min(42000, Math.round(state.apogeeAltKm));
  els.semiMajorAxis.value = fmt(state.semiMajorAxisKm, 1);
  els.semiMajorAxisRange.value = Math.min(50000, Math.round(state.semiMajorAxisKm));
  els.eccentricity.value = fmt(state.eccentricity, 4);
  els.eccentricityRange.value = state.eccentricity;
  els.inclination.value = fmt(state.inclinationDeg, 2);
  els.inclinationRange.value = state.inclinationDeg;
  els.raan.value = fmt(state.raanDeg, 1);
  els.raanRange.value = state.raanDeg;
  els.argPerigee.value = fmt(state.argPerigeeDeg, 1);
  els.argPerigeeRange.value = state.argPerigeeDeg;
  els.trueAnomaly.value = fmt(state.trueAnomalyDeg, 1);
  els.trueAnomalyRange.value = state.trueAnomalyDeg;
  els.targetAlt.value = Math.round(state.targetAltKm);
  els.targetAltRange.value = Math.min(42000, Math.round(state.targetAltKm));
}

function bindDualInput(numEl, rangeEl, key) {
  const update = val => {
    const parsed = Number(val);
    if (!Number.isFinite(parsed)) return;
    state[key] = parsed;
    numEl.value = val;
    rangeEl.value = val;
    recomputeAll();
  };
  numEl.addEventListener("input", e => update(e.target.value));
  rangeEl.addEventListener("input", e => update(e.target.value));
}

function setupControls() {
  bindDualInput(els.perigeeAlt, els.perigeeAltRange, "perigeeAltKm");
  bindDualInput(els.apogeeAlt, els.apogeeAltRange, "apogeeAltKm");
  bindDualInput(els.semiMajorAxis, els.semiMajorAxisRange, "semiMajorAxisKm");
  bindDualInput(els.eccentricity, els.eccentricityRange, "eccentricity");
  bindDualInput(els.inclination, els.inclinationRange, "inclinationDeg");
  bindDualInput(els.raan, els.raanRange, "raanDeg");
  bindDualInput(els.argPerigee, els.argPerigeeRange, "argPerigeeDeg");
  bindDualInput(els.trueAnomaly, els.trueAnomalyRange, "trueAnomalyDeg");
  bindDualInput(els.targetAlt, els.targetAltRange, "targetAltKm");

  els.modeAltBtn.addEventListener("click", () => {
    state.mode = "altitudes";
    els.modeAltBtn.classList.add("active");
    els.modeKepBtn.classList.remove("active");
    els.altInputsGroup.classList.remove("hidden");
    els.kepInputsGroup.classList.add("hidden");
    syncInputsFromState();
    recomputeAll();
  });

  els.modeKepBtn.addEventListener("click", () => {
    state.mode = "kepler";
    els.modeKepBtn.classList.add("active");
    els.modeAltBtn.classList.remove("active");
    els.kepInputsGroup.classList.remove("hidden");
    els.altInputsGroup.classList.add("hidden");
    syncInputsFromState();
    recomputeAll();
  });

  els.playPauseBtn.addEventListener("click", () => {
    state.playing = !state.playing;
    els.playPauseBtn.textContent = state.playing ? "⏸ 暂停演化" : "▶ 继续演化";
    els.playPauseBtn.classList.toggle("active", state.playing);
  });

  els.timeWarpSelect.addEventListener("change", e => {
    if (e.target.value === "auto") {
      state.timeWarpMode = "auto";
    } else {
      state.timeWarpMode = "manual";
      state.timeWarp = Number(e.target.value) || 220;
    }
  });

  els.resetCamBtn.addEventListener("click", () => {
    state.camera.yaw = -0.68;
    state.camera.pitch = 0.42;
    state.camera.zoom = 1.0;
  });

  // 3D Canvas Mouse / Touch Interaction
  const c3d = els.orbit3dCanvas;
  c3d.addEventListener("pointerdown", e => {
    state.camera.dragging = true;
    state.camera.lastX = e.clientX;
    state.camera.lastY = e.clientY;
    c3d.setPointerCapture(e.pointerId);
  });
  c3d.addEventListener("pointermove", e => {
    if (!state.camera.dragging) return;
    const dx = e.clientX - state.camera.lastX;
    const dy = e.clientY - state.camera.lastY;
    state.camera.lastX = e.clientX;
    state.camera.lastY = e.clientY;
    state.camera.yaw += dx * 0.0075;
    state.camera.pitch = Math.max(-1.45, Math.min(1.45, state.camera.pitch + dy * 0.0075));
  });
  c3d.addEventListener("pointerup", () => {
    state.camera.dragging = false;
  });
  c3d.addEventListener(
    "wheel",
    e => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.92 : 1.09;
      state.camera.zoom = Math.max(0.45, Math.min(2.8, state.camera.zoom * factor));
    },
    { passive: false }
  );

  els.edgeVerifyBtn.addEventListener("click", verifyWithEdgeApi);
}

function recomputeAll() {
  const res = calculateOrbit({
    mode: state.mode,
    perigeeAltKm: state.perigeeAltKm,
    apogeeAltKm: state.apogeeAltKm,
    semiMajorAxisKm: state.semiMajorAxisKm,
    eccentricity: state.eccentricity,
    inclinationDeg: state.inclinationDeg,
    raanDeg: state.raanDeg,
    argPerigeeDeg: state.argPerigeeDeg,
    trueAnomalyDeg: state.trueAnomalyDeg,
    targetAltKm: state.targetAltKm
  });

  state.orbitResult = res;
  // Keep alternate mode values synchronized
  state.perigeeAltKm = res.elements.perigeeAltKm;
  state.apogeeAltKm = res.elements.apogeeAltKm;
  state.semiMajorAxisKm = res.elements.semiMajorAxisKm;
  state.eccentricity = res.elements.eccentricity;

  state.groundTrack = sampleGroundTrack(res, 2.2, 160, state.gmstRad);
  updateTelemetryUI(res);
}

function updateTelemetryUI(res) {
  const { elements: el, kinematics: kin, instantaneous: inst, perturbations: pert, hohmann } = res;

  els.regimeBadge.textContent = res.regime;
  els.kpiPeriod.textContent = `${fmt(kin.periodMin, 2)} min`;
  els.kpiPeriodSub.textContent = `${formatDuration(kin.periodSec)} · ${fmt(kin.revsPerSolarDay, 2)} 圈/太阳日`;

  els.kpiSpeed.textContent = `${fmt(inst.speedKmS, 3)} km/s`;
  els.kpiSpeedSub.textContent = `近地点 ${fmt(kin.vPerigeeKmS, 2)} · 远地点 ${fmt(kin.vApogeeKmS, 2)} km/s`;

  els.kpiAlt.textContent = `${fmt(inst.altitudeKm, 1)} km`;
  els.kpiAltSub.textContent = `${fmt(el.perigeeAltKm, 0)} × ${fmt(el.apogeeAltKm, 0)} km`;

  els.kpiAe.textContent = `${fmt(el.semiMajorAxisKm, 1)} km`;
  els.kpiAeSub.textContent = `偏心率 e = ${fmt(el.eccentricity, 5)}`;

  const raanSign = pert.nodalPrecessionDegPerDay >= 0 ? "+" : "";
  els.kpiRaanDot.textContent = `${raanSign}${fmt(pert.nodalPrecessionDegPerDay, 4)} °/d`;
  els.kpiRaanDotSub.textContent = pert.isSunSync
    ? "满足太阳同步条件 (≈ +0.9856°/d)"
    : `近地点进动 ω̇ = ${fmt(pert.apsidalRotationDegPerDay, 3)} °/d`;

  els.kpiSwath.textContent = `${fmt(inst.swathRadiusKm, 0)} km`;
  els.kpiSwathSub.textContent = `地心视场覆盖地球面积 ${fmt(inst.earthCoveragePercent, 2)}%`;

  const latDir = inst.subSatellite.latDeg >= 0 ? "N" : "S";
  const lonDir = inst.subSatellite.lonDeg >= 0 ? "E" : "W";
  els.subSatReadout.textContent = `${fmt(Math.abs(inst.subSatellite.latDeg), 2)}°${latDir} · ${fmt(
    Math.abs(inst.subSatellite.lonDeg),
    2
  )}°${lonDir}`;

  renderKV(els.dynamicsList, [
    ["近地点半径 r_p / 远地点 r_a", `${fmt(el.perigeeRadiusKm, 1)} / ${fmt(el.apogeeRadiusKm, 1)} km`],
    ["半通径 p = a(1−e²)", `${fmt(el.semiLatusRectumKm, 2)} km`],
    ["平均角速度 n", `${fmt(kin.meanMotionRadPerSec * 1000, 4)} ×10⁻³ rad/s`],
    ["比机械能 ε", `${fmt(kin.specificEnergyKm2S2, 3)} km²/s²`],
    ["比角动量 h", `${fmt(kin.specificAngularMomentumKm2S, 1)} km²/s`],
    ["近地点第二宇宙速度 v_esc", `${fmt(kin.vEscapeAtPerigeeKmS, 3)} km/s`],
    ["最大地影食时间估算", `≤ ${fmt(kin.eclipseMaxMin, 1)} min/圈`]
  ]);

  renderKV(els.stateVectorList, [
    ["位置矢量 r_ECI [X, Y, Z]", `[${fmt(inst.rEciKm[0], 1)}, ${fmt(inst.rEciKm[1], 1)}, ${fmt(inst.rEciKm[2], 1)}] km`],
    ["速度矢量 v_ECI [Vx, Vy, Vz]", `[${fmt(inst.vEciKmS[0], 3)}, ${fmt(inst.vEciKmS[1], 3)}, ${fmt(inst.vEciKmS[2], 3)}] km/s`],
    ["地心距 |r| / 航迹角 γ", `${fmt(inst.radiusKm, 2)} km / ${fmt(inst.flightPathAngleDeg, 2)}°`],
    ["真近点角 ν / 偏近点角 E", `${fmt(el.trueAnomalyDeg, 2)}° / ${fmt(el.eccentricAnomalyDeg, 2)}°`],
    ["平近点角 M / 过近地点时间", `${fmt(el.meanAnomalyDeg, 2)}° / ${formatDuration(inst.timeSincePerigeeSec)}`],
    ["星下点坐标 (Lat, Lon)", `${fmt(inst.subSatellite.latDeg, 3)}°, ${fmt(inst.subSatellite.lonDeg, 3)}°`],
    ["地平线最大斜距", `${fmt(inst.slantRangeHorizonKm, 1)} km`]
  ]);

  renderKV(els.perturbationHohmannList, [
    ["J₂ 升交点赤经变化率 Ω̇", `${raanSign}${fmt(pert.nodalPrecessionDegPerDay, 4)} °/天`],
    ["J₂ 近地点幅角变化率 ω̇", `${pert.apsidalRotationDegPerDay >= 0 ? "+" : ""}${fmt(pert.apsidalRotationDegPerDay, 4)} °/天`],
    ["变轨目标圆轨道高度", `${fmt(hohmann.targetAltKm, 0)} km`],
    ["第一次脉冲 Δv₁ (切入转移)", `${fmt(hohmann.dv1KmS * 1000, 1)} m/s (${fmt(hohmann.dv1KmS, 3)} km/s)`],
    ["第二次脉冲 Δv₂ (远点圆化)", `${fmt(hohmann.dv2KmS * 1000, 1)} m/s (${fmt(hohmann.dv2KmS, 3)} km/s)`],
    ["霍曼总速度增量 Δv_total", `${fmt(hohmann.dvTotalKmS, 3)} km/s`],
    ["半椭圆转移耗时 t_H", `${fmt(hohmann.transferTimeHours, 2)} h (${fmt(hohmann.transferTimeMin, 1)} min)`]
  ]);
}

// 3D Projection Helper (units: x,y,z,camDistKm in km; scale in px/km)
function project3D([x, y, z], cam, width, height, scale, camDistKm) {
  // ECI: Z is North Pole, X is Vernal Equinox, Y is 90°E in equatorial plane
  const cy = Math.cos(cam.yaw);
  const sy = Math.sin(cam.yaw);
  const x1 = x * cy - y * sy;
  const y1 = x * sy + y * cy;
  const z1 = z;

  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const screenX = x1;
  const screenY = -z1 * cp + y1 * sp;
  const depth = y1 * cp + z1 * sp; // depth > 0 means further away, depth < 0 means closer to viewer

  const perspective = 1 / Math.max(0.25, 1 + depth / camDistKm);
  return {
    px: width * 0.5 + screenX * scale * perspective,
    py: height * 0.5 + screenY * scale * perspective,
    depth,
    perspective
  };
}

function draw3DScene() {
  const canvas = els.orbit3dCanvas;
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  if (!state.orbitResult) return;
  const el = state.orbitResult.elements;
  // Fit orbit comfortably with margin so LEO has a large crisp globe & orbit, and HEO/GEO fits full ellipse
  const maxExtentKm = Math.max(el.apogeeRadiusKm * 1.15, EARTH.R_EQ * 1.48);
  const baseScale = (Math.min(W, H) * 0.41 * state.camera.zoom) / maxExtentKm;
  const camDistKm = maxExtentKm * 4.2;
  const cam = state.camera;

  // Starfield subtle dots (deterministic)
  ctx.fillStyle = "rgba(200, 225, 255, 0.34)";
  for (let i = 0; i < 52; i++) {
    const sx = (i * 173 + 29) % W;
    const sy = (i * 293 + 71) % H;
    ctx.fillRect(sx, sy, i % 3 === 0 ? 1.7 : 1, i % 3 === 0 ? 1.7 : 1);
  }

  const incRad = el.inclinationDeg * DEG2RAD;
  const raanRad = el.raanDeg * DEG2RAD;
  const argpRad = el.argPerigeeDeg * DEG2RAD;

  // Sample full orbit 3D points
  const orbitPts = [];
  const N = 180;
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
    orbitPts.push({ rEci, proj: project3D(rEci, cam, W, H, baseScale, camDistKm) });
  }

  // Sample equatorial reference ring
  const eqRingR = Math.min(maxExtentKm * 0.92, Math.max(EARTH.R_EQ * 1.28, el.semiMajorAxisKm * 0.88));
  const eqPts = [];
  const NEQ = 96;
  for (let i = 0; i <= NEQ; i++) {
    const th = (i / NEQ) * 2 * Math.PI;
    eqPts.push(project3D([eqRingR * Math.cos(th), eqRingR * Math.sin(th), 0], cam, W, H, baseScale, camDistKm));
  }

  // 1) Draw BACK half of equatorial ring & orbit BEFORE Earth (so Earth naturally occludes hidden segments)
  ctx.strokeStyle = "rgba(56, 189, 248, 0.16)";
  ctx.setLineDash([4, 5]);
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (let i = 0; i < NEQ; i++) {
    if (eqPts[i].depth > 0 || eqPts[i + 1].depth > 0) {
      ctx.moveTo(eqPts[i].px, eqPts[i].py);
      ctx.lineTo(eqPts[i + 1].px, eqPts[i + 1].py);
    }
  }
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.lineWidth = 2.0;
  ctx.strokeStyle = "rgba(167, 139, 250, 0.52)";
  ctx.beginPath();
  for (let i = 0; i < N; i++) {
    const a = orbitPts[i].proj;
    const b = orbitPts[i + 1].proj;
    if (a.depth > 0 || b.depth > 0) {
      ctx.moveTo(a.px, a.py);
      ctx.lineTo(b.px, b.py);
    }
  }
  ctx.stroke();

  // 2) Draw Earth Sphere
  const center = project3D([0, 0, 0], cam, W, H, baseScale, camDistKm);
  const ratio = Math.min(0.85, EARTH.R_EQ / camDistKm);
  const earthRadiusPx = Math.max(8, (EARTH.R_EQ * baseScale) / Math.sqrt(1 - ratio * ratio));

  // Atmosphere glow
  const glow = ctx.createRadialGradient(
    center.px,
    center.py,
    earthRadiusPx * 0.88,
    center.px,
    center.py,
    earthRadiusPx * 1.28
  );
  glow.addColorStop(0, "rgba(56, 189, 248, 0.28)");
  glow.addColorStop(1, "rgba(56, 189, 248, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(center.px, center.py, earthRadiusPx * 1.28, 0, Math.PI * 2);
  ctx.fill();

  // Shaded Earth globe
  const globeGrad = ctx.createRadialGradient(
    center.px - earthRadiusPx * 0.32,
    center.py - earthRadiusPx * 0.32,
    earthRadiusPx * 0.08,
    center.px,
    center.py,
    earthRadiusPx
  );
  globeGrad.addColorStop(0, "#2563eb");
  globeGrad.addColorStop(0.55, "#0f2c67");
  globeGrad.addColorStop(1, "#050d24");
  ctx.fillStyle = globeGrad;
  ctx.beginPath();
  ctx.arc(center.px, center.py, earthRadiusPx, 0, Math.PI * 2);
  ctx.fill();

  // Earth graticule & continents clipped cleanly to Earth disk
  if (earthRadiusPx > 14) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(center.px, center.py, earthRadiusPx, 0, Math.PI * 2);
    ctx.clip();

    ctx.strokeStyle = "rgba(125, 211, 252, 0.2)";
    ctx.lineWidth = 0.85;
    for (let lat = -60; lat <= 60; lat += 30) {
      ctx.beginPath();
      let penDown = false;
      const phi = lat * DEG2RAD;
      for (let lon = 0; lon <= 360; lon += 6) {
        const lam = lon * DEG2RAD + state.gmstRad;
        const pt = [
          EARTH.R_EQ * Math.cos(phi) * Math.cos(lam),
          EARTH.R_EQ * Math.cos(phi) * Math.sin(lam),
          EARTH.R_EQ * Math.sin(phi)
        ];
        const pr = project3D(pt, cam, W, H, baseScale, camDistKm);
        if (pr.depth <= 0) {
          if (!penDown) {
            ctx.moveTo(pr.px, pr.py);
            penDown = true;
          } else {
            ctx.lineTo(pr.px, pr.py);
          }
        } else {
          penDown = false;
        }
      }
      ctx.stroke();
    }

    for (let lon = 0; lon < 360; lon += 30) {
      ctx.beginPath();
      let penDown = false;
      const lam = lon * DEG2RAD + state.gmstRad;
      for (let lat = -80; lat <= 80; lat += 8) {
        const phi = lat * DEG2RAD;
        const pt = [
          EARTH.R_EQ * Math.cos(phi) * Math.cos(lam),
          EARTH.R_EQ * Math.cos(phi) * Math.sin(lam),
          EARTH.R_EQ * Math.sin(phi)
        ];
        const pr = project3D(pt, cam, W, H, baseScale, camDistKm);
        if (pr.depth <= 0) {
          if (!penDown) {
            ctx.moveTo(pr.px, pr.py);
            penDown = true;
          } else {
            ctx.lineTo(pr.px, pr.py);
          }
        } else {
          penDown = false;
        }
      }
      ctx.stroke();
    }

    // 3D Continents rotated by GMST
    ctx.fillStyle = "rgba(16, 185, 129, 0.22)";
    ctx.strokeStyle = "rgba(52, 211, 153, 0.72)";
    ctx.lineWidth = 1.15;
    for (const poly of CONTINENTS) {
      ctx.beginPath();
      let penDown = false;
      for (const [lon, lat] of poly) {
        const phi = lat * DEG2RAD;
        const lam = lon * DEG2RAD + state.gmstRad;
        const pt = [
          EARTH.R_EQ * Math.cos(phi) * Math.cos(lam),
          EARTH.R_EQ * Math.cos(phi) * Math.sin(lam),
          EARTH.R_EQ * Math.sin(phi)
        ];
        const pr = project3D(pt, cam, W, H, baseScale, camDistKm);
        if (pr.depth <= EARTH.R_EQ * 0.08) {
          if (!penDown) {
            ctx.moveTo(pr.px, pr.py);
            penDown = true;
          } else {
            ctx.lineTo(pr.px, pr.py);
          }
        } else {
          penDown = false;
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // Subtle limb rim highlight
  ctx.strokeStyle = "rgba(96, 165, 250, 0.45)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(center.px, center.py, earthRadiusPx, 0, Math.PI * 2);
  ctx.stroke();

  // Polar axis N
  const northPoleSurface = project3D([0, 0, EARTH.R_EQ], cam, W, H, baseScale, camDistKm);
  const northPoleTip = project3D([0, 0, EARTH.R_EQ * 1.35], cam, W, H, baseScale, camDistKm);
  ctx.strokeStyle = "rgba(148, 163, 184, 0.6)";
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(northPoleSurface.px, northPoleSurface.py);
  ctx.lineTo(northPoleTip.px, northPoleTip.py);
  ctx.stroke();
  ctx.fillStyle = "#cbd5e1";
  ctx.font = "bold 11px sans-serif";
  ctx.fillText("N", northPoleTip.px + 4, northPoleTip.py - 3);

  // 3) Draw FRONT half of equatorial ring & orbit AFTER Earth
  ctx.strokeStyle = "rgba(56, 189, 248, 0.34)";
  ctx.setLineDash([4, 5]);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = 0; i < NEQ; i++) {
    if (eqPts[i].depth <= 0 && eqPts[i + 1].depth <= 0) {
      ctx.moveTo(eqPts[i].px, eqPts[i].py);
      ctx.lineTo(eqPts[i + 1].px, eqPts[i + 1].py);
    }
  }
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.lineWidth = 2.7;
  ctx.strokeStyle = "#c084fc";
  ctx.beginPath();
  for (let i = 0; i < N; i++) {
    const a = orbitPts[i].proj;
    const b = orbitPts[i + 1].proj;
    if (a.depth <= 0 && b.depth <= 0) {
      ctx.moveTo(a.px, a.py);
      ctx.lineTo(b.px, b.py);
    }
  }
  ctx.stroke();

  // Comet motion trail behind satellite (45 deg arc)
  const curNuRad = el.trueAnomalyDeg * DEG2RAD;
  const TRAIL_STEPS = 24;
  for (let s = 0; s < TRAIL_STEPS; s++) {
    const nuA = curNuRad - ((TRAIL_STEPS - s) / TRAIL_STEPS) * 0.72;
    const nuB = curNuRad - ((TRAIL_STEPS - s - 1) / TRAIL_STEPS) * 0.72;
    const stA = keplerianToECI({ aKm: el.semiMajorAxisKm, e: el.eccentricity, incRad, raanRad, argPerigeeRad: argpRad, nuRad: nuA });
    const stB = keplerianToECI({ aKm: el.semiMajorAxisKm, e: el.eccentricity, incRad, raanRad, argPerigeeRad: argpRad, nuRad: nuB });
    const pA = project3D(stA.rEci, cam, W, H, baseScale, camDistKm);
    const pB = project3D(stB.rEci, cam, W, H, baseScale, camDistKm);
    const occludedA = pA.depth > 0 && Math.hypot(pA.px - center.px, pA.py - center.py) < earthRadiusPx * 0.98;
    if (!occludedA) {
      const alpha = ((s + 1) / TRAIL_STEPS) * 0.85;
      ctx.strokeStyle = `rgba(250, 204, 21, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 1.6 + (s / TRAIL_STEPS) * 2.2;
      ctx.beginPath();
      ctx.moveTo(pA.px, pA.py);
      ctx.lineTo(pB.px, pB.py);
      ctx.stroke();
    }
  }

  // Perigee & Apogee Markers
  const perigeeState = keplerianToECI({
    aKm: el.semiMajorAxisKm,
    e: el.eccentricity,
    incRad,
    raanRad,
    argPerigeeRad: argpRad,
    nuRad: 0
  });
  const apogeeState = keplerianToECI({
    aKm: el.semiMajorAxisKm,
    e: el.eccentricity,
    incRad,
    raanRad,
    argPerigeeRad: argpRad,
    nuRad: Math.PI
  });
  const pProj = project3D(perigeeState.rEci, cam, W, H, baseScale, camDistKm);
  const aProj = project3D(apogeeState.rEci, cam, W, H, baseScale, camDistKm);

  const pOccluded = pProj.depth > 0 && Math.hypot(pProj.px - center.px, pProj.py - center.py) < earthRadiusPx;
  const aOccluded = aProj.depth > 0 && Math.hypot(aProj.px - center.px, aProj.py - center.py) < earthRadiusPx;
  if (!pOccluded) drawMarker(ctx, pProj.px, pProj.py, "#34d399", "P");
  if (!aOccluded) drawMarker(ctx, aProj.px, aProj.py, "#fb7185", "A");

  // Current Satellite Position & Velocity Vector
  const inst = state.orbitResult.instantaneous;
  const satProj = project3D(inst.rEciKm, cam, W, H, baseScale, camDistKm);
  const satOccluded =
    satProj.depth > 0 && Math.hypot(satProj.px - center.px, satProj.py - center.py) < earthRadiusPx * 0.98;

  // Sub-satellite nadir line to Earth surface
  const rMag = Math.hypot(...inst.rEciKm) || 1;
  const nadirEci = inst.rEciKm.map(c => (c / rMag) * EARTH.R_EQ);
  const nadirProj = project3D(nadirEci, cam, W, H, baseScale, camDistKm);
  if (!satOccluded) {
    ctx.strokeStyle = "rgba(56, 189, 248, 0.5)";
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(nadirProj.px, nadirProj.py);
    ctx.lineTo(satProj.px, satProj.py);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Velocity vector arrow
  const vMag = Math.hypot(...inst.vEciKmS) || 1;
  const vArrowLenKm = maxExtentKm * 0.2;
  const vTipEci = [
    inst.rEciKm[0] + (inst.vEciKmS[0] / vMag) * vArrowLenKm,
    inst.rEciKm[1] + (inst.vEciKmS[1] / vMag) * vArrowLenKm,
    inst.rEciKm[2] + (inst.vEciKmS[2] / vMag) * vArrowLenKm
  ];
  const vTipProj = project3D(vTipEci, cam, W, H, baseScale, camDistKm);
  ctx.strokeStyle = satOccluded ? "rgba(250, 204, 21, 0.35)" : "#facc15";
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(satProj.px, satProj.py);
  ctx.lineTo(vTipProj.px, vTipProj.py);
  ctx.stroke();

  // Glowing satellite dot
  ctx.fillStyle = satOccluded ? "rgba(250, 204, 21, 0.14)" : "rgba(250, 204, 21, 0.34)";
  ctx.beginPath();
  ctx.arc(satProj.px, satProj.py, 11, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = satOccluded ? "rgba(250, 204, 21, 0.5)" : "#facc15";
  ctx.beginPath();
  ctx.arc(satProj.px, satProj.py, 5, 0, Math.PI * 2);
  ctx.fill();

  // Top-left live simulation HUD
  const effWarp = getEffectiveTimeWarp();
  ctx.fillStyle = "rgba(186, 230, 253, 0.86)";
  ctx.font = "11px monospace";
  ctx.fillText(
    `仿真时钟 +${formatDuration(state.simElapsedSec)} · 演化速率 ${Math.round(effWarp)}×`,
    12,
    20
  );
}

function drawMarker(ctx, x, y, color, label) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = "bold 11px monospace";
  ctx.fillText(label, x + 6, y - 5);
}

function lonLatToXY(lonDeg, latDeg, W, H) {
  const x = ((lonDeg + 180) / 360) * W;
  const y = ((90 - latDeg) / 180) * H;
  return [x, y];
}

function drawGroundTrackMap() {
  const canvas = els.groundTrackCanvas;
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  // Ocean background
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#071228");
  bg.addColorStop(0.5, "#0a1936");
  bg.addColorStop(1, "#071228");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Graticule grid
  ctx.strokeStyle = "rgba(94, 142, 212, 0.14)";
  ctx.lineWidth = 1;
  for (let lon = -150; lon <= 150; lon += 30) {
    const [x] = lonLatToXY(lon, 0, W, H);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const [, y] = lonLatToXY(0, lat, W, H);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Equator highlight
  ctx.strokeStyle = "rgba(56, 189, 248, 0.34)";
  ctx.beginPath();
  ctx.moveTo(0, H / 2);
  ctx.lineTo(W, H / 2);
  ctx.stroke();

  // Continents
  ctx.fillStyle = "rgba(30, 58, 95, 0.58)";
  ctx.strokeStyle = "rgba(52, 211, 153, 0.42)";
  ctx.lineWidth = 1.1;
  for (const poly of CONTINENTS) {
    ctx.beginPath();
    poly.forEach(([lon, lat], idx) => {
      const [x, y] = lonLatToXY(lon, lat, W, H);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  if (!state.orbitResult || state.groundTrack.length === 0) return;

  // Ground track path (split across anti-meridian jumps)
  ctx.strokeStyle = "#a78bfa";
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  for (let i = 0; i < state.groundTrack.length; i++) {
    const pt = state.groundTrack[i];
    const [x, y] = lonLatToXY(pt.lonDeg, pt.latDeg, W, H);
    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      const prev = state.groundTrack[i - 1];
      if (Math.abs(pt.lonDeg - prev.lonDeg) > 170) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
  }
  ctx.stroke();

  // Instantaneous sub-satellite point & visibility footprint
  const inst = state.orbitResult.instantaneous;
  const sub = eciToSubsatellitePoint(inst.rEciKm, state.gmstRad);
  const centralAngleRad = Math.acos(Math.min(1, Math.max(-1, EARTH.R_EQ / inst.radiusKm)));

  // Draw spherical visibility circle around (sub.latDeg, sub.lonDeg)
  const lat0 = sub.latDeg * DEG2RAD;
  const lon0 = sub.lonDeg * DEG2RAD;
  ctx.strokeStyle = "rgba(56, 189, 248, 0.8)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  let prevFootLon = null;
  for (let b = 0; b <= 120; b++) {
    const brg = (b / 120) * 2 * Math.PI;
    const sinLat =
      Math.sin(lat0) * Math.cos(centralAngleRad) +
      Math.cos(lat0) * Math.sin(centralAngleRad) * Math.cos(brg);
    const lat = Math.asin(Math.max(-1, Math.min(1, sinLat)));
    const yLon = Math.sin(brg) * Math.sin(centralAngleRad) * Math.cos(lat0);
    const xLon = Math.cos(centralAngleRad) - Math.sin(lat0) * Math.sin(lat);
    let lonDeg = (lon0 + Math.atan2(yLon, xLon)) * RAD2DEG;
    lonDeg = ((lonDeg + 180) % 360 + 360) % 360 - 180;

    const [fx, fy] = lonLatToXY(lonDeg, lat * RAD2DEG, W, H);
    if (b === 0 || (prevFootLon !== null && Math.abs(lonDeg - prevFootLon) > 160)) {
      ctx.moveTo(fx, fy);
    } else {
      ctx.lineTo(fx, fy);
    }
    prevFootLon = lonDeg;
  }
  ctx.stroke();

  // Current satellite ground marker
  const [sx, sy] = lonLatToXY(sub.lonDeg, sub.latDeg, W, H);
  ctx.fillStyle = "rgba(250, 204, 21, 0.28)";
  ctx.beginPath();
  ctx.arc(sx, sy, 11, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#facc15";
  ctx.beginPath();
  ctx.arc(sx, sy, 4.6, 0, Math.PI * 2);
  ctx.fill();

  // Coordinate labels on map corners
  ctx.fillStyle = "rgba(148, 163, 184, 0.72)";
  ctx.font = "11px monospace";
  ctx.fillText("180°W", 8, H - 8);
  ctx.fillText("0°", W / 2 + 4, H - 8);
  ctx.fillText("180°E", W - 42, H - 8);
}

function getEffectiveTimeWarp() {
  if (state.timeWarpMode === "auto" && state.orbitResult) {
    return Math.max(30, state.orbitResult.kinematics.periodSec / 25);
  }
  return state.timeWarp;
}

// Animation Loop
let lastFrameMs = performance.now();
function animate(nowMs) {
  const dtRealSec = Math.min(0.1, (nowMs - lastFrameMs) / 1000);
  lastFrameMs = nowMs;

  if (state.playing && state.orbitResult) {
    const dtSim = dtRealSec * getEffectiveTimeWarp();
    state.simElapsedSec += dtSim;
    state.gmstRad = (state.gmstRad + EARTH.OMEGA_E * dtSim) % (2 * Math.PI);

    const { meanMotionRadPerSec } = state.orbitResult.kinematics;
    const { eccentricity, meanAnomalyDeg } = state.orbitResult.elements;
    const { nodalPrecessionDegPerDay, apsidalRotationDegPerDay } = state.orbitResult.perturbations;

    const Mnext = (meanAnomalyDeg * DEG2RAD + meanMotionRadPerSec * dtSim) % (2 * Math.PI);
    const Enext = solveKepler(Mnext, eccentricity);
    state.trueAnomalyDeg = trueFromEccentric(Enext, eccentricity) * RAD2DEG;
    state.raanDeg = (state.raanDeg + (nodalPrecessionDegPerDay / EARTH.SOLAR_DAY) * dtSim + 360) % 360;
    state.argPerigeeDeg = (state.argPerigeeDeg + (apsidalRotationDegPerDay / EARTH.SOLAR_DAY) * dtSim + 360) % 360;

    els.trueAnomaly.value = fmt(state.trueAnomalyDeg, 1);
    els.trueAnomalyRange.value = state.trueAnomalyDeg;

    const res = calculateOrbit({
      mode: state.mode,
      perigeeAltKm: state.perigeeAltKm,
      apogeeAltKm: state.apogeeAltKm,
      semiMajorAxisKm: state.semiMajorAxisKm,
      eccentricity: state.eccentricity,
      inclinationDeg: state.inclinationDeg,
      raanDeg: state.raanDeg,
      argPerigeeDeg: state.argPerigeeDeg,
      trueAnomalyDeg: state.trueAnomalyDeg,
      targetAltKm: state.targetAltKm
    });
    res.instantaneous.subSatellite = eciToSubsatellitePoint(res.instantaneous.rEciKm, state.gmstRad);
    state.orbitResult = res;

    if (nowMs - state.lastTrackRefreshMs > 450) {
      state.groundTrack = sampleGroundTrack(res, 2.2, 120, state.gmstRad);
      state.lastTrackRefreshMs = nowMs;
    }

    updateTelemetryUI(res);
  }

  draw3DScene();
  drawGroundTrackMap();
  requestAnimationFrame(animate);
}

async function checkEdgeHealth() {
  try {
    const resp = await fetch("/api/health");
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    els.edgeBadge.textContent = `Cloudflare Edge · ${data.colo} (${data.country})`;
  } catch {
    els.edgeBadge.textContent = "静态离线计算模式";
  }
}

async function verifyWithEdgeApi() {
  els.edgeVerifyOutput.classList.remove("hidden");
  els.edgeVerifyOutput.textContent = "正在请求 Cloudflare Edge /api/calculate …";
  try {
    const resp = await fetch("/api/calculate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mode: state.mode,
        perigeeAltKm: state.perigeeAltKm,
        apogeeAltKm: state.apogeeAltKm,
        semiMajorAxisKm: state.semiMajorAxisKm,
        eccentricity: state.eccentricity,
        inclinationDeg: state.inclinationDeg,
        raanDeg: state.raanDeg,
        argPerigeeDeg: state.argPerigeeDeg,
        trueAnomalyDeg: state.trueAnomalyDeg,
        targetAltKm: state.targetAltKm
      })
    });
    const data = await resp.json();
    if (!data.ok) throw new Error(data.error || "Edge error");
    const r = data.result;
    els.edgeVerifyOutput.textContent =
      `[Edge 节点 ${data.colo} 校核通过] ` +
      `T = ${fmt(r.kinematics.periodMin, 3)} min | ` +
      `v = ${fmt(r.instantaneous.speedKmS, 4)} km/s | ` +
      `Ω̇ = ${fmt(r.perturbations.nodalPrecessionDegPerDay, 4)} °/d | ` +
      `Δv_Hohmann = ${fmt(r.hohmann.dvTotalKmS, 3)} km/s`;
  } catch (err) {
    els.edgeVerifyOutput.textContent = `Edge 校核失败：${err.message}`;
  }
}

// Initialize Application
initPresets();
setupControls();
applyPreset(PRESET_ORBITS[0]);
checkEdgeHealth();
requestAnimationFrame(animate);
