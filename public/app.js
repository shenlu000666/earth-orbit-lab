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
  sampleGroundTrack,
  valueToLogSlider,
  logSliderToValue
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

const ALT_LOG_MIN = 100;
const ALT_LOG_MAX = 400000;
const SMA_LOG_MIN = 6460;
const SMA_LOG_MAX = 406000;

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
  lastTelemetryUiMs: 0,
  gmstRad: 0.35,
  camera: {
    yaw: -0.68,
    pitch: 0.42,
    zoom: 1.0,
    dragging: false,
    lastX: 0,
    lastY: 0
  },
  hoverTrackPoint: null,
  orbitResult: null,
  groundTrack: []
};

// DOM Elements
const els = {
  presetList: document.getElementById("presetList"),
  presetDesc: document.getElementById("presetDesc"),
  regimeBadge: document.getElementById("regimeBadge"),
  edgeBadge: document.getElementById("edgeBadge"),
  shareUrlBtn: document.getElementById("shareUrlBtn"),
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
  groundTrackTooltip: document.getElementById("groundTrackTooltip"),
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

// High-DPI Canvas Sizing Cache
const canvasMetrics = new WeakMap();

function prepareHiDPICanvas(canvas) {
  let meta = canvasMetrics.get(canvas);
  if (!meta) {
    meta = { cssW: 720, cssH: 440, dpr: 1 };
    canvasMetrics.set(canvas, meta);
  }
  const rect = canvas.getBoundingClientRect();
  const cssW = Math.max(200, Math.round(rect.width || 720));
  const cssH = Math.max(140, Math.round(rect.height || (cssW * 440) / 720));
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const targetW = Math.round(cssW * dpr);
  const targetH = Math.round(cssH * dpr);

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  meta.cssW = cssW;
  meta.cssH = cssH;
  meta.dpr = dpr;

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, W: cssW, H: cssH, dpr };
}

function setupCanvasObservers() {
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => {
      draw3DScene();
      drawGroundTrackMap();
    });
    ro.observe(els.orbit3dCanvas);
    ro.observe(els.groundTrackCanvas);
  }
}

function fmt(num, digits = 2) {
  return Number(num).toFixed(digits);
}

function setTextIfChanged(el, text) {
  if (el && el.textContent !== text) {
    el.textContent = text;
  }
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

// Persistent zero-GC key-value DOM updater (keeps text selectable while animating)
const kvDomCache = new WeakMap();
function renderKV(container, rows) {
  let cached = kvDomCache.get(container);
  if (!cached || cached.length !== rows.length) {
    container.textContent = "";
    cached = rows.map(([k, v]) => {
      const row = document.createElement("div");
      row.className = "kv-row";
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      row.append(dt, dd);
      container.appendChild(row);
      return { dt, dd };
    });
    kvDomCache.set(container, cached);
    return;
  }
  for (let i = 0; i < rows.length; i++) {
    const [k, v] = rows[i];
    if (cached[i].dt.textContent !== k) cached[i].dt.textContent = k;
    if (cached[i].dd.textContent !== v) cached[i].dd.textContent = v;
  }
}

function setModeUI(mode) {
  state.mode = mode === "kepler" ? "kepler" : "altitudes";
  const isAlt = state.mode === "altitudes";
  els.modeAltBtn.classList.toggle("active", isAlt);
  els.modeAltBtn.setAttribute("aria-selected", String(isAlt));
  els.modeKepBtn.classList.toggle("active", !isAlt);
  els.modeKepBtn.setAttribute("aria-selected", String(!isAlt));
  els.altInputsGroup.classList.toggle("hidden", !isAlt);
  els.kepInputsGroup.classList.toggle("hidden", isAlt);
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
    syncUrlWithState();
  });
}

function highlightActivePreset(presetId) {
  state.activePresetId = presetId || "";
  document.querySelectorAll(".preset-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.preset === state.activePresetId);
  });
}

function applyPreset(preset) {
  highlightActivePreset(preset.id);
  setModeUI("altitudes");
  state.perigeeAltKm = preset.perigeeAltKm;
  state.apogeeAltKm = preset.apogeeAltKm;
  state.inclinationDeg = preset.inclinationDeg;
  state.raanDeg = preset.raanDeg;
  state.argPerigeeDeg = preset.argPerigeeDeg;
  state.trueAnomalyDeg = preset.trueAnomalyDeg;
  state.targetAltKm = preset.targetAltKm;
  state.simElapsedSec = 0;

  els.presetDesc.textContent = preset.description;

  recomputeAll();
  syncInputsFromState();
}

function syncInputsFromState() {
  if (document.activeElement !== els.perigeeAlt) {
    els.perigeeAlt.value = Math.round(state.perigeeAltKm);
  }
  els.perigeeAltRange.value = valueToLogSlider(state.perigeeAltKm, ALT_LOG_MIN, ALT_LOG_MAX);

  if (document.activeElement !== els.apogeeAlt) {
    els.apogeeAlt.value = Math.round(state.apogeeAltKm);
  }
  els.apogeeAltRange.value = valueToLogSlider(state.apogeeAltKm, ALT_LOG_MIN, ALT_LOG_MAX);

  if (document.activeElement !== els.semiMajorAxis) {
    els.semiMajorAxis.value = fmt(state.semiMajorAxisKm, 1);
  }
  els.semiMajorAxisRange.value = valueToLogSlider(state.semiMajorAxisKm, SMA_LOG_MIN, SMA_LOG_MAX);

  if (document.activeElement !== els.eccentricity) {
    els.eccentricity.value = fmt(state.eccentricity, 4);
  }
  els.eccentricityRange.value = state.eccentricity;

  if (document.activeElement !== els.inclination) {
    els.inclination.value = fmt(state.inclinationDeg, 2);
  }
  els.inclinationRange.value = state.inclinationDeg;

  if (document.activeElement !== els.raan) {
    els.raan.value = fmt(state.raanDeg, 1);
  }
  els.raanRange.value = state.raanDeg;

  if (document.activeElement !== els.argPerigee) {
    els.argPerigee.value = fmt(state.argPerigeeDeg, 1);
  }
  els.argPerigeeRange.value = state.argPerigeeDeg;

  if (document.activeElement !== els.trueAnomaly) {
    els.trueAnomaly.value = fmt(state.trueAnomalyDeg, 1);
  }
  els.trueAnomalyRange.value = state.trueAnomalyDeg;

  if (document.activeElement !== els.targetAlt) {
    els.targetAlt.value = Math.round(state.targetAltKm);
  }
  els.targetAltRange.value = valueToLogSlider(state.targetAltKm, ALT_LOG_MIN, ALT_LOG_MAX);
}

/**
 * Bind linear number + range inputs without truncating user typing mid-keystroke.
 */
function bindLinearInput(numEl, rangeEl, key, { min = 0, max = 360, digits = 1 } = {}) {
  rangeEl.addEventListener("input", e => {
    const parsed = Number(e.target.value);
    if (!Number.isFinite(parsed)) return;
    highlightActivePreset("");
    state[key] = parsed;
    numEl.value = digits === 0 ? Math.round(parsed) : fmt(parsed, digits);
    recomputeAll({ commitValues: true });
  });

  rangeEl.addEventListener("change", () => syncUrlWithState());

  numEl.addEventListener("input", e => {
    const raw = e.target.value.trim();
    if (raw === "" || raw === "-" || raw === ".") return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) return;
    highlightActivePreset("");
    state[key] = parsed;
    rangeEl.value = parsed;
    recomputeAll({ commitValues: false });
  });

  const commitNumber = () => {
    const parsed = Number(numEl.value);
    if (Number.isFinite(parsed)) {
      state[key] = Math.min(max, Math.max(min, parsed));
    }
    recomputeAll({ commitValues: true });
    syncInputsFromState();
    syncUrlWithState();
  };
  numEl.addEventListener("change", commitNumber);
  numEl.addEventListener("blur", commitNumber);
}

/**
 * Bind logarithmic slider [0..1000] + direct numeric input [minVal..maxVal].
 */
function bindLogInput(numEl, rangeEl, key, { minVal, maxVal, hardMin = 80, digits = 0 }) {
  rangeEl.addEventListener("input", e => {
    const val = logSliderToValue(e.target.value, minVal, maxVal);
    highlightActivePreset("");
    state[key] = digits === 0 ? Math.round(val) : Number(val.toFixed(digits));
    if (key === "perigeeAltKm" && state.perigeeAltKm > state.apogeeAltKm) {
      state.apogeeAltKm = state.perigeeAltKm;
    } else if (key === "apogeeAltKm" && state.apogeeAltKm < state.perigeeAltKm) {
      state.perigeeAltKm = state.apogeeAltKm;
    }
    recomputeAll({ commitValues: true });
    syncInputsFromState();
  });

  rangeEl.addEventListener("change", () => syncUrlWithState());

  numEl.addEventListener("input", e => {
    const raw = e.target.value.trim();
    if (raw === "") return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < hardMin || parsed > maxVal) return;
    highlightActivePreset("");
    state[key] = parsed;
    rangeEl.value = valueToLogSlider(parsed, minVal, maxVal);
    recomputeAll({ commitValues: false });
  });

  const commitNumber = () => {
    const parsed = Number(numEl.value);
    if (Number.isFinite(parsed)) {
      state[key] = Math.min(maxVal, Math.max(hardMin, parsed));
    }
    recomputeAll({ commitValues: true });
    syncInputsFromState();
    syncUrlWithState();
  };
  numEl.addEventListener("change", commitNumber);
  numEl.addEventListener("blur", commitNumber);
}

function buildShareUrl() {
  const url = new URL(window.location.href);
  const p = url.searchParams;
  p.set("mode", state.mode);
  if (state.mode === "kepler") {
    p.set("a", fmt(state.semiMajorAxisKm, 2));
    p.set("e", fmt(state.eccentricity, 5));
    p.delete("hp");
    p.delete("ha");
  } else {
    p.set("hp", String(Math.round(state.perigeeAltKm)));
    p.set("ha", String(Math.round(state.apogeeAltKm)));
    p.delete("a");
    p.delete("e");
  }
  p.set("inc", fmt(state.inclinationDeg, 2));
  p.set("raan", fmt(state.raanDeg, 1));
  p.set("argp", fmt(state.argPerigeeDeg, 1));
  p.set("nu", fmt(state.trueAnomalyDeg, 1));
  p.set("target", String(Math.round(state.targetAltKm)));
  return url.toString();
}

function syncUrlWithState() {
  try {
    const nextUrl = buildShareUrl();
    window.history.replaceState(null, "", nextUrl);
  } catch {
    // Ignore history errors in restricted sandboxes
  }
}

function loadStateFromUrl() {
  const p = new URLSearchParams(window.location.search);
  if (
    !p.has("hp") &&
    !p.has("ha") &&
    !p.has("a") &&
    !p.has("inc") &&
    !p.has("preset")
  ) {
    return false;
  }

  if (p.has("preset")) {
    const found = PRESET_ORBITS.find(item => item.id === p.get("preset"));
    if (found) {
      applyPreset(found);
      return true;
    }
  }

  highlightActivePreset("");
  const mode = p.get("mode") === "kepler" ? "kepler" : "altitudes";
  setModeUI(mode);

  const readNum = (key, fallback) => {
    if (!p.has(key)) return fallback;
    const n = Number(p.get(key));
    return Number.isFinite(n) ? n : fallback;
  };

  state.perigeeAltKm = readNum("hp", state.perigeeAltKm);
  state.apogeeAltKm = readNum("ha", state.apogeeAltKm);
  state.semiMajorAxisKm = readNum("a", state.semiMajorAxisKm);
  state.eccentricity = readNum("e", state.eccentricity);
  state.inclinationDeg = readNum("inc", state.inclinationDeg);
  state.raanDeg = readNum("raan", state.raanDeg);
  state.argPerigeeDeg = readNum("argp", state.argPerigeeDeg);
  state.trueAnomalyDeg = readNum("nu", state.trueAnomalyDeg);
  state.targetAltKm = readNum("target", state.targetAltKm);

  els.presetDesc.textContent = "当前展示来自 URL 分享链接的自定义轨道参数。";
  recomputeAll({ commitValues: true });
  syncInputsFromState();
  return true;
}

async function copyShareUrl() {
  const shareUrl = buildShareUrl();
  syncUrlWithState();
  try {
    await navigator.clipboard.writeText(shareUrl);
    els.shareUrlBtn.textContent = "✓ 分享链接已复制";
    els.shareUrlBtn.classList.add("copied");
  } catch {
    window.prompt("复制以下轨道参数分享链接：", shareUrl);
  }
  setTimeout(() => {
    els.shareUrlBtn.textContent = "🔗 复制分享链接";
    els.shareUrlBtn.classList.remove("copied");
  }, 2000);
}

function setupControls() {
  bindLogInput(els.perigeeAlt, els.perigeeAltRange, "perigeeAltKm", {
    minVal: ALT_LOG_MIN,
    maxVal: ALT_LOG_MAX,
    hardMin: 80,
    digits: 0
  });
  bindLogInput(els.apogeeAlt, els.apogeeAltRange, "apogeeAltKm", {
    minVal: ALT_LOG_MIN,
    maxVal: ALT_LOG_MAX,
    hardMin: 80,
    digits: 0
  });
  bindLogInput(els.semiMajorAxis, els.semiMajorAxisRange, "semiMajorAxisKm", {
    minVal: SMA_LOG_MIN,
    maxVal: SMA_LOG_MAX,
    hardMin: 6458,
    digits: 1
  });
  bindLinearInput(els.eccentricity, els.eccentricityRange, "eccentricity", {
    min: 0,
    max: 0.95,
    digits: 4
  });
  bindLinearInput(els.inclination, els.inclinationRange, "inclinationDeg", {
    min: 0,
    max: 180,
    digits: 2
  });
  bindLinearInput(els.raan, els.raanRange, "raanDeg", {
    min: 0,
    max: 360,
    digits: 1
  });
  bindLinearInput(els.argPerigee, els.argPerigeeRange, "argPerigeeDeg", {
    min: 0,
    max: 360,
    digits: 1
  });
  bindLinearInput(els.trueAnomaly, els.trueAnomalyRange, "trueAnomalyDeg", {
    min: 0,
    max: 360,
    digits: 1
  });
  bindLogInput(els.targetAlt, els.targetAltRange, "targetAltKm", {
    minVal: ALT_LOG_MIN,
    maxVal: ALT_LOG_MAX,
    hardMin: 100,
    digits: 0
  });

  els.modeAltBtn.addEventListener("click", () => {
    setModeUI("altitudes");
    syncInputsFromState();
    recomputeAll();
    syncUrlWithState();
  });

  els.modeKepBtn.addEventListener("click", () => {
    setModeUI("kepler");
    syncInputsFromState();
    recomputeAll();
    syncUrlWithState();
  });

  els.shareUrlBtn.addEventListener("click", copyShareUrl);

  const togglePlay = () => {
    state.playing = !state.playing;
    els.playPauseBtn.textContent = state.playing ? "⏸ 暂停演化" : "▶ 继续演化";
    els.playPauseBtn.classList.toggle("active", state.playing);
  };
  els.playPauseBtn.addEventListener("click", togglePlay);

  els.timeWarpSelect.addEventListener("change", e => {
    if (e.target.value === "auto") {
      state.timeWarpMode = "auto";
    } else {
      state.timeWarpMode = "manual";
      state.timeWarp = Number(e.target.value) || 220;
    }
  });

  const resetCamera = () => {
    state.camera.yaw = -0.68;
    state.camera.pitch = 0.42;
    state.camera.zoom = 1.0;
  };
  els.resetCamBtn.addEventListener("click", resetCamera);

  // 3D Canvas Pointer + Keyboard Interaction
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
  c3d.addEventListener("pointercancel", () => {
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
  c3d.addEventListener("keydown", e => {
    const step = 0.08;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      state.camera.yaw -= step;
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      state.camera.yaw += step;
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      state.camera.pitch = Math.min(1.45, state.camera.pitch + step);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      state.camera.pitch = Math.max(-1.45, state.camera.pitch - step);
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      state.camera.zoom = Math.min(2.8, state.camera.zoom * 1.1);
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      state.camera.zoom = Math.max(0.45, state.camera.zoom * 0.9);
    } else if (e.key === "0") {
      e.preventDefault();
      resetCamera();
    } else if (e.key === " ") {
      e.preventDefault();
      togglePlay();
    }
  });

  // 2D Ground Track Interactive Hover Inspection
  const gCanvas = els.groundTrackCanvas;
  gCanvas.addEventListener("pointermove", e => {
    if (!state.groundTrack.length) return;
    const rect = gCanvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const W = rect.width || 720;
    const H = rect.height || 440;

    let best = null;
    let bestDistSq = 26 * 26;
    for (const pt of state.groundTrack) {
      const [px, py] = lonLatToXY(pt.lonDeg, pt.latDeg, W, H);
      const dSq = (px - mx) * (px - mx) + (py - my) * (py - my);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = { ...pt, px, py };
      }
    }

    state.hoverTrackPoint = best;
    if (best) {
      const latDir = best.latDeg >= 0 ? "N" : "S";
      const lonDir = best.lonDeg >= 0 ? "E" : "W";
      els.groundTrackTooltip.classList.remove("hidden");
      els.groundTrackTooltip.textContent =
        `T+${formatDuration(best.dtSec)} · ` +
        `${fmt(Math.abs(best.latDeg), 2)}°${latDir}, ${fmt(Math.abs(best.lonDeg), 2)}°${lonDir} · ` +
        `h = ${fmt(best.altKm, 1)} km`;
      const leftPx = Math.min(Math.max(8, best.px + 12), Math.max(8, W - 265));
      const topPx = best.py > 52 ? best.py - 36 : best.py + 14;
      els.groundTrackTooltip.style.left = `${leftPx}px`;
      els.groundTrackTooltip.style.top = `${topPx}px`;
    } else {
      els.groundTrackTooltip.classList.add("hidden");
    }
  });

  gCanvas.addEventListener("pointerleave", () => {
    state.hoverTrackPoint = null;
    els.groundTrackTooltip.classList.add("hidden");
  });

  els.edgeVerifyBtn.addEventListener("click", verifyWithEdgeApi);
}

function recomputeAll({ commitValues = true } = {}) {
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
  if (commitValues) {
    state.perigeeAltKm = res.elements.perigeeAltKm;
    state.apogeeAltKm = res.elements.apogeeAltKm;
    state.semiMajorAxisKm = res.elements.semiMajorAxisKm;
    state.eccentricity = res.elements.eccentricity;
  }

  state.groundTrack = sampleGroundTrack(res, 2.2, 160, state.gmstRad);
  updateTelemetryUI(res);
}

function updateTelemetryUI(res) {
  const { elements: el, kinematics: kin, instantaneous: inst, perturbations: pert, hohmann } = res;

  setTextIfChanged(els.regimeBadge, res.regime);
  setTextIfChanged(els.kpiPeriod, `${fmt(kin.periodMin, 2)} min`);
  setTextIfChanged(
    els.kpiPeriodSub,
    `${formatDuration(kin.periodSec)} · ${fmt(kin.revsPerSolarDay, 2)} 圈/太阳日`
  );

  setTextIfChanged(els.kpiSpeed, `${fmt(inst.speedKmS, 3)} km/s`);
  setTextIfChanged(
    els.kpiSpeedSub,
    `近地点 ${fmt(kin.vPerigeeKmS, 2)} · 远地点 ${fmt(kin.vApogeeKmS, 2)} km/s`
  );

  setTextIfChanged(els.kpiAlt, `${fmt(inst.altitudeKm, 1)} km`);
  setTextIfChanged(els.kpiAltSub, `${fmt(el.perigeeAltKm, 0)} × ${fmt(el.apogeeAltKm, 0)} km`);

  setTextIfChanged(els.kpiAe, `${fmt(el.semiMajorAxisKm, 1)} km`);
  setTextIfChanged(els.kpiAeSub, `偏心率 e = ${fmt(el.eccentricity, 5)}`);

  const raanSign = pert.nodalPrecessionDegPerDay >= 0 ? "+" : "";
  setTextIfChanged(els.kpiRaanDot, `${raanSign}${fmt(pert.nodalPrecessionDegPerDay, 4)} °/d`);
  setTextIfChanged(
    els.kpiRaanDotSub,
    pert.isSunSync
      ? "满足太阳同步条件 (≈ +0.9856°/d)"
      : `近地点进动 ω̇ = ${fmt(pert.apsidalRotationDegPerDay, 3)} °/d`
  );

  setTextIfChanged(els.kpiSwath, `${fmt(inst.swathRadiusKm, 0)} km`);
  setTextIfChanged(els.kpiSwathSub, `地心视场覆盖地球面积 ${fmt(inst.earthCoveragePercent, 2)}%`);

  const latDir = inst.subSatellite.latDeg >= 0 ? "N" : "S";
  const lonDir = inst.subSatellite.lonDeg >= 0 ? "E" : "W";
  setTextIfChanged(
    els.subSatReadout,
    `${fmt(Math.abs(inst.subSatellite.latDeg), 2)}°${latDir} · ${fmt(
      Math.abs(inst.subSatellite.lonDeg),
      2
    )}°${lonDir}`
  );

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
  const cy = Math.cos(cam.yaw);
  const sy = Math.sin(cam.yaw);
  const x1 = x * cy - y * sy;
  const y1 = x * sy + y * cy;
  const z1 = z;

  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const screenX = x1;
  const screenY = -z1 * cp + y1 * sp;
  const depth = y1 * cp + z1 * sp;

  const perspective = 1 / Math.max(0.25, 1 + depth / camDistKm);
  return {
    px: width * 0.5 + screenX * scale * perspective,
    py: height * 0.5 + screenY * scale * perspective,
    depth,
    perspective
  };
}

function draw3DScene() {
  const { ctx, W, H } = prepareHiDPICanvas(els.orbit3dCanvas);
  ctx.clearRect(0, 0, W, H);

  if (!state.orbitResult) return;
  const el = state.orbitResult.elements;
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

  // 1) Draw BACK half of equatorial ring & orbit BEFORE Earth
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

  ctx.lineWidth = 2.6;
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

  // Comet motion trail behind satellite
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
  ctx.fillStyle = "rgba(186, 230, 253, 0.88)";
  ctx.font = "11px 'JetBrains Mono', Consolas, monospace";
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
  ctx.font = "bold 11px 'JetBrains Mono', Consolas, monospace";
  ctx.fillText(label, x + 6, y - 5);
}

function lonLatToXY(lonDeg, latDeg, W, H) {
  const x = ((lonDeg + 180) / 360) * W;
  const y = ((90 - latDeg) / 180) * H;
  return [x, y];
}

function drawGroundTrackMap() {
  const { ctx, W, H } = prepareHiDPICanvas(els.groundTrackCanvas);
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
  ctx.lineWidth = 2.0;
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

  // Hover inspection marker on trajectory
  if (state.hoverTrackPoint) {
    const [hx, hy] = lonLatToXY(state.hoverTrackPoint.lonDeg, state.hoverTrackPoint.latDeg, W, H);
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(hx, hy, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.arc(hx, hy, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Instantaneous sub-satellite point & visibility footprint
  const inst = state.orbitResult.instantaneous;
  const sub = eciToSubsatellitePoint(inst.rEciKm, state.gmstRad);
  const centralAngleRad = Math.acos(Math.min(1, Math.max(-1, EARTH.R_EQ / inst.radiusKm)));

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
  ctx.fillStyle = "rgba(148, 163, 184, 0.78)";
  ctx.font = "11px 'JetBrains Mono', Consolas, monospace";
  ctx.fillText("180°W", 8, H - 8);
  ctx.fillText("0°", W / 2 + 4, H - 8);
  ctx.fillText("180°E", W - 44, H - 8);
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

  if (!document.hidden && state.playing && state.orbitResult) {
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

    if (document.activeElement !== els.trueAnomaly) {
      els.trueAnomaly.value = fmt(state.trueAnomalyDeg, 1);
    }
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

    // Throttle DOM text telemetry updates to ~12.5 Hz (zero innerHTML churn)
    if (nowMs - state.lastTelemetryUiMs > 80) {
      updateTelemetryUI(res);
      state.lastTelemetryUiMs = nowMs;
    }
  }

  if (!document.hidden) {
    draw3DScene();
    drawGroundTrackMap();
  }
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
    const warnSuffix = data.warnings?.length ? ` | 提示: ${data.warnings.join("；")}` : "";
    els.edgeVerifyOutput.textContent =
      `[Edge 节点 ${data.colo} 校核通过] ` +
      `T = ${fmt(r.kinematics.periodMin, 3)} min | ` +
      `v = ${fmt(r.instantaneous.speedKmS, 4)} km/s | ` +
      `Ω̇ = ${fmt(r.perturbations.nodalPrecessionDegPerDay, 4)} °/d | ` +
      `Δv_Hohmann = ${fmt(r.hohmann.dvTotalKmS, 3)} km/s` +
      warnSuffix;
  } catch (err) {
    els.edgeVerifyOutput.textContent = `Edge 校核失败：${err.message}`;
  }
}

// Initialize Application
initPresets();
setupControls();
setupCanvasObservers();
if (!loadStateFromUrl()) {
  applyPreset(PRESET_ORBITS[0]);
}
checkEdgeHealth();
requestAnimationFrame(animate);
