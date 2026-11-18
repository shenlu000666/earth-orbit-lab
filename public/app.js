import {
  EARTH,
  DEG2RAD,
  RAD2DEG,
  PRESET_ORBITS,
  GROUND_STATIONS,
  WALKER_PRESETS,
  calculateOrbit,
  keplerianToECI,
  eciToSubsatellitePoint,
  solveKepler,
  trueFromEccentric,
  sampleGroundTrack,
  valueToLogSlider,
  logSliderToValue,
  computeGMST,
  computeSunPositionECI,
  evaluateSolarEclipse,
  computeTopocentricLookAngles,
  computeElevationFootprintAngle,
  predictGroundPasses,
  evaluateGroundNetworkCoverage,
  sampleOrbitProfile,
  generateWalkerConstellation,
  checkEarthLineOfSight,
  solveSunSyncInclination,
  solveFrozenOrbit,
  evaluateManeuverTrajectoryAt,
  solveRaanFromLocalTime,
  solveRepeatGroundTrackOrbit,
  computeRelativeTrajectoryLVLH,
  evaluateRfLinkBudget,
  estimatePassDataVolumeGB,
  enrichProfileWithRfAndEps
} from "./orbit-engine.js";
import { LIVE_TLE_SATELLITES, BILINGUAL_SAT_KEYWORDS } from "./tle-catalog.js";
import {
  propagateTLEToState,
  sampleTLEGroundTrack,
  predictTLEGroundPasses,
  evaluateTLEGroundNetworkCoverage,
  sampleTLEOrbitProfile,
  findClosestApproach
} from "./tle-propagator.js";
import { WORLD_LAND_RINGS } from "./vendor/world-land.js";
import { getThemePalette } from "./modules/theme-palette.js";
import { createGroundTrackRenderer, lonLatToXY } from "./modules/map2d.js";
import { createProfileChartRenderer, drawPolarSkyplot } from "./modules/charts.js";
import {
  exportEphemerisCSV,
  exportCCSDSOem,
  exportPassCalendarIcs,
  exportAcademicVectorSVG,
  exportCompositeSnapshotPNG
} from "./modules/exporters.js";
import {
  WORKSPACE_CARDS,
  ANALYSIS_CARD_IDS,
  CARD_SCENE_PRESETS,
  normalizeVisualFxMode,
  normalizeCardVisibility,
  countActiveCards
} from "./modules/cards-config.js";
import { buildShareUrlFromState, buildEngineeringSnapshotFromState } from "./modules/url-snapshot.js";
import { runWorkerJob, drawWalkerLatitudeChart } from "./modules/worker-client.js";

function loadSavedCardVisibility() {
  try {
    const raw = JSON.parse(localStorage.getItem("orbit_visible_cards") || "null");
    return normalizeCardVisibility(raw);
  } catch {
    return normalizeCardVisibility(null);
  }
}

function persistCardVisibility(visMap) {
  try {
    localStorage.setItem("orbit_visible_cards", JSON.stringify(visMap));
  } catch {
    // Ignore storage quota errors
  }
}

const ALT_LOG_MIN = 100;
const ALT_LOG_MAX = 400000;
const SMA_LOG_MIN = 6460;
const SMA_LOG_MAX = 406000;

function loadSavedUserStations() {
  try {
    const raw = JSON.parse(localStorage.getItem("orbit_user_stations") || "[]");
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(s => s && typeof s.id === "string" && Number.isFinite(Number(s.latDeg)) && Number.isFinite(Number(s.lonDeg)))
      .slice(0, 12)
      .map(s => ({
        id: String(s.id),
        name: String(s.name || "自建测控站").slice(0, 18),
        latDeg: Math.max(-89.5, Math.min(89.5, Number(s.latDeg))),
        lonDeg: Math.max(-180, Math.min(180, Number(s.lonDeg))),
        altKm: Math.max(0, Math.min(12, Number(s.altKm) || 0))
      }));
  } catch {
    return [];
  }
}

function persistUserStations(list) {
  try {
    localStorage.setItem("orbit_user_stations", JSON.stringify(list.slice(0, 12)));
  } catch {
    // Ignore storage quota errors
  }
}

const state = {
  theme: localStorage.getItem("orbit_theme") === "paper" ? "paper" : "dark",
  fxMode: normalizeVisualFxMode(localStorage.getItem("orbit_fx")),
  visibleCards: loadSavedCardVisibility(),
  collapsedCards: {},
  layoutMode: localStorage.getItem("orbit_layout") === "split" ? "split" : "hud",
  leftDrawerCollapsed: false,
  pipExpanded: false,
  pipMinimized: false,
  analysisDrawerOpen: false,
  tzMode: localStorage.getItem("orbit_tz") === "utc8" ? "utc8" : "utc",
  workbenchTab: "orbit",
  stationEnabled: localStorage.getItem("orbit_station_enabled") !== "0",
  showFootprint2d: true,
  showSwathCorridor2d: false,
  baselineOrbit: null,
  pickStationArmed: false,
  compactSliders: localStorage.getItem("orbit_compact_sliders") === "1",
  pureHorizonTemp: false,
  maneuverDemoActive: false,
  maneuverElapsedSec: 0,
  maneuverStageInfo: null,
  highlightedCpa: null,
  edgeCpaResults: [],
  spaceWeather: "nominal", // "quiet" | "nominal" | "storm"
  showLvlhRibbon: false,
  lvlhRicTrack: null,
  walkerLatCoverage: null,
  mobileSheet: "console",
  sourceMode: "preset", // "preset" | "tle"
  activeTleRaw: "",
  activeTleName: "",
  activeCatnr: 25544,
  tleMeanElements: null,
  renderEngine: "webgl", // "webgl" | "canvas"
  cameraFrame: "eci", // "eci" | "ecef" | "chase"
  showTransfer3d: true,
  showMotionTrail: true,
  showUmbraCone: true,
  showStationCone: true,
  showAngleGizmos: false,
  walkerId: "single",
  constellationData: { satellites: [], planeRings: [], visibleAtStationCount: 0 },
  secondarySatIds: [],
  customSecondarySats: [],
  secondarySatellites: [],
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
  targetInclinationDeg: 51.64,
  ispSec: 315,
  spacecraftMassKg: 1000,
  thrustMN: 200,
  playing: true,
  timeWarpMode: "auto",
  timeWarp: 220,
  epochUtcMs: Date.now(),
  simElapsedSec: 0,
  lastTrackRefreshMs: 0,
  lastTelemetryUiMs: 0,
  gmstRad: computeGMST(Date.now()),
  sunInfo: computeSunPositionECI(Date.now()),
  shadowInfo: { state: "sunlight", label: "阳照区", inShadow: false },
  stationId: "beijing",
  customStation: { id: "custom", name: "自定义地面站", latDeg: 31.23, lonDeg: 121.47, altKm: 0.02 },
  userStations: loadSavedUserStations(),
  minElevationDeg: 10,
  rfFreqMhz: 2250,
  networkStationIds: [],
  networkStationItems: [],
  networkCoverage: null,
  stationLook: null,
  passes: [],
  selectedPassIndex: 0,
  scrubbingTimeline: false,
  orbitProfile: { samples: [], exactEclipseMin: 0 },
  profileMode: "kinematics",
  lambertPlan: null,
  hoverProfileSample: null,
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

const els = {
  utcClockBadge: document.getElementById("utcClockBadge"),
  syncNowBtn: document.getElementById("syncNowBtn"),
  openCmdPaletteBtn: document.getElementById("openCmdPaletteBtn"),
  cmdPaletteModal: document.getElementById("cmdPaletteModal"),
  cmdPaletteInput: document.getElementById("cmdPaletteInput"),
  cmdPaletteList: document.getElementById("cmdPaletteList"),
  eclipseBadge: document.getElementById("eclipseBadge"),
  eclipseBadgeText: document.getElementById("eclipseBadgeText"),
  eclipseLed: document.getElementById("eclipseLed"),
  regimeBadge: document.getElementById("regimeBadge"),
  edgeBadgeText: document.getElementById("edgeBadgeText"),
  cardCenterWrap: document.getElementById("cardCenterWrap"),
  cardCenterBtn: document.getElementById("cardCenterBtn"),
  cardCountBadge: document.getElementById("cardCountBadge"),
  cardCenterPopover: document.getElementById("cardCenterPopover"),
  closeCardCenterBtn: document.getElementById("closeCardCenterBtn"),
  cardScenePresetsBar: document.getElementById("cardScenePresetsBar"),
  cardTogglesGrid: document.getElementById("cardTogglesGrid"),
  pureCinemaRestoreBtn: document.getElementById("pureCinemaRestoreBtn"),
  fxModeBtn: document.getElementById("fxModeBtn"),
  fxModeLabel: document.getElementById("fxModeLabel"),
  layoutModeBtn: document.getElementById("layoutModeBtn"),
  layoutModeLabel: document.getElementById("layoutModeLabel"),
  themeToggleBtn: document.getElementById("themeToggleBtn"),
  themeToggleIcon: document.getElementById("themeToggleIcon"),
  themeToggleLabel: document.getElementById("themeToggleLabel"),
  ccLayoutToggleBtn: document.getElementById("ccLayoutToggleBtn"),
  ccLayoutToggleLabel: document.getElementById("ccLayoutToggleLabel"),
  ccThemeToggleBtn: document.getElementById("ccThemeToggleBtn"),
  ccThemeToggleLabel: document.getElementById("ccThemeToggleLabel"),
  toggleLeftDrawerBtn: document.getElementById("toggleLeftDrawerBtn"),
  leftDrawerChevron: document.getElementById("leftDrawerChevron"),
  exportMenuWrap: document.getElementById("exportMenuWrap"),
  exportMenuBtn: document.getElementById("exportMenuBtn"),
  exportMenuLabel: document.getElementById("exportMenuLabel"),
  exportDropdown: document.getElementById("exportDropdown"),
  exportCsvBtn: document.getElementById("exportCsvBtn"),
  exportOemBtn: document.getElementById("exportOemBtn"),
  exportIcsBtn: document.getElementById("exportIcsBtn"),
  exportPngBtn: document.getElementById("exportPngBtn"),
  exportSvgBtn: document.getElementById("exportSvgBtn"),
  shareCloudBtn: document.getElementById("shareCloudBtn"),
  shareUrlBtn: document.getElementById("shareUrlBtn"),
  wbTabOrbitBtn: document.getElementById("wbTabOrbitBtn"),
  wbTabStationBtn: document.getElementById("wbTabStationBtn"),
  wbTabManeuverBtn: document.getElementById("wbTabManeuverBtn"),
  wbPaneOrbit: document.getElementById("wbPaneOrbit"),
  wbPaneStation: document.getElementById("wbPaneStation"),
  wbPaneManeuver: document.getElementById("wbPaneManeuver"),
  sourcePresetBtn: document.getElementById("sourcePresetBtn"),
  sourceTleBtn: document.getElementById("sourceTleBtn"),
  sourcePresetGroup: document.getElementById("sourcePresetGroup"),
  sourceTleGroup: document.getElementById("sourceTleGroup"),
  presetList: document.getElementById("presetList"),
  presetDesc: document.getElementById("presetDesc"),
  satSearchInput: document.getElementById("satSearchInput"),
  satSearchResults: document.getElementById("satSearchResults"),
  tleQuickChips: document.getElementById("tleQuickChips"),
  tleRawDetails: document.getElementById("tleRawDetails"),
  liveTleSelect: document.getElementById("liveTleSelect"),
  fetchLiveTleBtn: document.getElementById("fetchLiveTleBtn"),
  customCatnrInput: document.getElementById("customCatnrInput"),
  fetchCatnrBtn: document.getElementById("fetchCatnrBtn"),
  tleTextarea: document.getElementById("tleTextarea"),
  applyTleBtn: document.getElementById("applyTleBtn"),
  tleStatusOutput: document.getElementById("tleStatusOutput"),
  classicalElementsSection: document.getElementById("classicalElementsSection"),
  toggleCompactSlidersBtn: document.getElementById("toggleCompactSlidersBtn"),
  autoSsoIncBtn: document.getElementById("autoSsoIncBtn"),
  autoFrozenOrbitBtn: document.getElementById("autoFrozenOrbitBtn"),
  rgtRevsInput: document.getElementById("rgtRevsInput"),
  rgtDaysInput: document.getElementById("rgtDaysInput"),
  solveRgtBtn: document.getElementById("solveRgtBtn"),
  lockBaselineBtn: document.getElementById("lockBaselineBtn"),
  lockBaselineLabel: document.getElementById("lockBaselineLabel"),
  baselineDiffBanner: document.getElementById("baselineDiffBanner"),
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
  toggleStationMasterBtn: document.getElementById("toggleStationMasterBtn"),
  stationMasterLed: document.getElementById("stationMasterLed"),
  stationMasterLabel: document.getElementById("stationMasterLabel"),
  stationOffBanner: document.getElementById("stationOffBanner"),
  enableStationBannerBtn: document.getElementById("enableStationBannerBtn"),
  stationControlsBody: document.getElementById("stationControlsBody"),
  customStationDetails: document.getElementById("customStationDetails"),
  customStName: document.getElementById("customStName"),
  customStLat: document.getElementById("customStLat"),
  customStLon: document.getElementById("customStLon"),
  customStAlt: document.getElementById("customStAlt"),
  saveCustomStationBtn: document.getElementById("saveCustomStationBtn"),
  deleteCustomStationBtn: document.getElementById("deleteCustomStationBtn"),
  pickMapStationBtn: document.getElementById("pickMapStationBtn"),
  pickMapStationLabel: document.getElementById("pickMapStationLabel"),
  stationSelect: document.getElementById("stationSelect"),
  minElevation: document.getElementById("minElevation"),
  minElevationRange: document.getElementById("minElevationRange"),
  walkerSelect: document.getElementById("walkerSelect"),
  walkerCoverageBox: document.getElementById("walkerCoverageBox"),
  walkerCovSummary: document.getElementById("walkerCovSummary"),
  walkerDopBadge: document.getElementById("walkerDopBadge"),
  walkerLatCanvas: document.getElementById("walkerLatCanvas"),
  mobileSheetTabs: document.getElementById("mobileSheetTabs"),
  stationLiveReadout: document.getElementById("stationLiveReadout"),
  rfBandSelect: document.getElementById("rfBandSelect"),
  rfDopplerReadout: document.getElementById("rfDopplerReadout"),
  selectAllNetStationsBtn: document.getElementById("selectAllNetStationsBtn"),
  clearNetStationsBtn: document.getElementById("clearNetStationsBtn"),
  networkStationChips: document.getElementById("networkStationChips"),
  networkCoverageReadout: document.getElementById("networkCoverageReadout"),
  toggleStationQuickBtn: document.getElementById("toggleStationQuickBtn"),
  toggleFootprintBtn: document.getElementById("toggleFootprintBtn"),
  toggleSwathBtn: document.getElementById("toggleSwathBtn"),
  clearMultiSatBtn: document.getElementById("clearMultiSatBtn"),
  scanEdgeCpaBtn: document.getElementById("scanEdgeCpaBtn"),
  multiSatList: document.getElementById("multiSatList"),
  islReadoutBox: document.getElementById("islReadoutBox"),
  edgeCpaOutput: document.getElementById("edgeCpaOutput"),
  matchIncBtn: document.getElementById("matchIncBtn"),
  targetAlt: document.getElementById("targetAlt"),
  targetAltRange: document.getElementById("targetAltRange"),
  targetInclination: document.getElementById("targetInclination"),
  targetInclinationRange: document.getElementById("targetInclinationRange"),
  ispSelect: document.getElementById("ispSelect"),
  electricParamsGroup: document.getElementById("electricParamsGroup"),
  spacecraftMass: document.getElementById("spacecraftMass"),
  thrustMN: document.getElementById("thrustMN"),
  propellantTankLabel: document.getElementById("propellantTankLabel"),
  propellantTankFill: document.getElementById("propellantTankFill"),
  maneuverAdvOptBox: document.getElementById("maneuverAdvOptBox"),
  showTransferToggle: document.getElementById("showTransferToggle"),
  toggleManeuverDemoBtn: document.getElementById("toggleManeuverDemoBtn"),
  maneuverDemoIcon: document.getElementById("maneuverDemoIcon"),
  maneuverDemoBtnLabel: document.getElementById("maneuverDemoBtnLabel"),
  maneuverDemoBanner: document.getElementById("maneuverDemoBanner"),
  lambertTargetSelect: document.getElementById("lambertTargetSelect"),
  lambertTofMinInput: document.getElementById("lambertTofMinInput"),
  solveLambertBtn: document.getElementById("solveLambertBtn"),
  optLambertBtn: document.getElementById("optLambertBtn"),
  clearLambertBtn: document.getElementById("clearLambertBtn"),
  lambertResultBox: document.getElementById("lambertResultBox"),
  edgeVerifyBtn: document.getElementById("edgeVerifyBtn"),
  edgeVerifyOutput: document.getElementById("edgeVerifyOutput"),
  dragSummaryList: document.getElementById("dragSummaryList"),
  renderWebglBtn: document.getElementById("renderWebglBtn"),
  renderCanvasBtn: document.getElementById("renderCanvasBtn"),
  vizCard3d: document.getElementById("vizCard3d"),
  vizCard2d: document.getElementById("vizCard2d"),
  pipSizeBtn: document.getElementById("pipSizeBtn"),
  pipCollapseBtn: document.getElementById("pipCollapseBtn"),
  title3dFrame: document.getElementById("title3dFrame"),
  hint3dFrame: document.getElementById("hint3dFrame"),
  cameraFrameSelect: document.getElementById("cameraFrameSelect"),
  fullscreen3dBtn: document.getElementById("fullscreen3dBtn"),
  fullscreen3dLabel: document.getElementById("fullscreen3dLabel"),
  legendTransferItem: document.getElementById("legendTransferItem"),
  playPauseBtn: document.getElementById("playPauseBtn"),
  playPauseIcon: document.getElementById("playPauseIcon"),
  playPauseLabel: document.getElementById("playPauseLabel"),
  timeWarpSelect: document.getElementById("timeWarpSelect"),
  resetCamBtn: document.getElementById("resetCamBtn"),
  subSatReadout: document.getElementById("subSatReadout"),
  orbitWebglCanvas: document.getElementById("orbitWebglCanvas"),
  orbit3dCanvas: document.getElementById("orbit3dCanvas"),
  hud3dOverlay: document.getElementById("hud3dOverlay"),
  hud3dPickTooltip: document.getElementById("hud3dPickTooltip"),
  toggleTrailBtn: document.getElementById("toggleTrailBtn"),
  toggleUmbraBtn: document.getElementById("toggleUmbraBtn"),
  toggleStationConeBtn: document.getElementById("toggleStationConeBtn"),
  toggleLvlhBtn: document.getElementById("toggleLvlhBtn"),
  toggleGizmosBtn: document.getElementById("toggleGizmosBtn"),
  stepBack15Btn: document.getElementById("stepBack15Btn"),
  resetTimelineBtn: document.getElementById("resetTimelineBtn"),
  stepFwd15Btn: document.getElementById("stepFwd15Btn"),
  jumpNextPassBtn: document.getElementById("jumpNextPassBtn"),
  timelineScrubber: document.getElementById("timelineScrubber"),
  timelineOffsetReadout: document.getElementById("timelineOffsetReadout"),
  epochPickerLabel: document.getElementById("epochPickerLabel"),
  epochPickerInput: document.getElementById("epochPickerInput"),
  applyEpochBtn: document.getElementById("applyEpochBtn"),
  toggleAnalysisDrawerBtn: document.getElementById("toggleAnalysisDrawerBtn"),
  analysisDrawerLabel: document.getElementById("analysisDrawerLabel"),
  analysisDrawerBody: document.getElementById("analysisDrawerBody"),
  speedArcBar: document.getElementById("speedArcBar"),
  altArcBar: document.getElementById("altArcBar"),
  eclipseSunBar: document.getElementById("eclipseSunBar"),
  eclipseShadowBar: document.getElementById("eclipseShadowBar"),
  eclipseRatioText: document.getElementById("eclipseRatioText"),
  mapHintText: document.getElementById("mapHintText"),
  groundTrackWrap: document.getElementById("groundTrackWrap"),
  groundTrackCanvas: document.getElementById("groundTrackCanvas"),
  groundTrackTooltip: document.getElementById("groundTrackTooltip"),
  orbitProfileCanvas: document.getElementById("orbitProfileCanvas"),
  profileCardTitle: document.getElementById("profileCardTitle"),
  profileModeSwitch: document.getElementById("profileModeSwitch"),
  profileTooltip: document.getElementById("profileTooltip"),
  profileSummaryPill: document.getElementById("profileSummaryPill"),
  passStationSubtitle: document.getElementById("passStationSubtitle"),
  passColAos: document.getElementById("passColAos"),
  passColLos: document.getElementById("passColLos"),
  refreshPassesBtn: document.getElementById("refreshPassesBtn"),
  passTableBody: document.getElementById("passTableBody"),
  skyplotCanvas: document.getElementById("skyplotCanvas"),
  skyplotCaption: document.getElementById("skyplotCaption"),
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

// High-DPI Canvas Sizing Cache (populated by ResizeObserver -> 0 per-frame getBoundingClientRect reflows!)
const canvasMetrics = new WeakMap();

function prepareHiDPICanvas(canvas, fallbackAspect = 720 / 440) {
  let meta = canvasMetrics.get(canvas);
  if (!meta) {
    meta = { cssW: 0, cssH: 0, dpr: 1, ctx: null };
    canvasMetrics.set(canvas, meta);
  }
  if (!meta.cssW || !meta.cssH) {
    const rect = canvas.getBoundingClientRect();
    meta.cssW = Math.max(120, Math.round(rect.width || 680));
    meta.cssH = Math.max(120, Math.round(rect.height || meta.cssW / fallbackAspect));
  }
  const cssW = meta.cssW;
  const cssH = meta.cssH;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const targetW = Math.round(cssW * dpr);
  const targetH = Math.round(cssH * dpr);

  if (canvas.width !== targetW || canvas.height !== targetH || meta.dpr !== dpr) {
    canvas.width = targetW;
    canvas.height = targetH;
    meta.dpr = dpr;
  }

  if (!meta.ctx) {
    meta.ctx = canvas.getContext("2d");
  }
  meta.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx: meta.ctx, W: cssW, H: cssH, dpr };
}

const groundTrackRenderer = createGroundTrackRenderer(prepareHiDPICanvas);
const profileChartRenderer = createProfileChartRenderer(prepareHiDPICanvas);

// Dirty-flag 0-FPS idle sleep & throttled chart redraw scheduler
const dirty = {
  view3d: true,
  dampingFramesLeft: 0,
  map2d: true,
  profile: true,
  skyplot: true,
  lastMapAnimMs: 0,
  lastChartAnimMs: 0
};

function markDirty({ view3d = false, map2d = false, profile = false, skyplot = false, all = false } = {}) {
  if (all || view3d) dirty.view3d = true;
  if (all || map2d) dirty.map2d = true;
  if (all || profile) dirty.profile = true;
  if (all || skyplot) dirty.skyplot = true;
}

// Async code-split WebGL 3D Earth loader (non-blocking first paint!)
let webglCtrl = null;
import("./scene3d-webgl.js")
  .then(mod => {
    webglCtrl = mod.createOrbitWebGLController(els.orbitWebglCanvas, {
      onInvalidate: () => {
        dirty.view3d = true;
        dirty.dampingFramesLeft = 45;
      }
    });
    if (!webglCtrl) {
      setRenderEngineUI("canvas");
    } else if (state.renderEngine === "webgl" && state.orbitResult) {
      webglCtrl.resetCamera(state.orbitResult, state.showTransfer3d);
      markDirty({ view3d: true });
      renderActive3DView();
    }
  })
  .catch(() => {
    setRenderEngineUI("canvas");
  });

function applySpaceWeatherUI(wxMode, { recompute = true } = {}) {
  state.spaceWeather = wxMode === "quiet" || wxMode === "storm" ? wxMode : "nominal";
  document.querySelectorAll("[data-wx-mode]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.wxMode === state.spaceWeather);
  });
  if (recompute && state.orbitResult) {
    recomputeAll({ commitValues: false, recomputePasses: false });
    syncUrlWithState();
  }
}

let walkerJobSeq = 0;
function refreshWalkerCoverageAsync() {
  if (!els.walkerCoverageBox || !state.orbitResult) return;
  const wk = getActiveWalkerConfig();
  if (!wk || wk.totalSats <= 1) {
    state.walkerLatCoverage = null;
    els.walkerCoverageBox.classList.add("hidden");
    return;
  }
  els.walkerCoverageBox.classList.remove("hidden");
  const seq = ++walkerJobSeq;
  runWorkerJob("walkerLatCoverage", {
    orbitResult: state.orbitResult,
    walkerConfig: wk,
    opts: { minElevationDeg: state.minElevationDeg, latStepDeg: 5 }
  })
    .then(cov => {
      if (seq !== walkerJobSeq || !cov) return;
      state.walkerLatCoverage = cov;
      if (els.walkerCovSummary) {
        const pdopTag = Number.isFinite(cov.globalMeanPdop) ? ` · 全球均 PDOP ${fmt(cov.globalMeanPdop, 2)}` : "";
        setTextIfChanged(
          els.walkerCovSummary,
          `1重 ${fmt(cov.global1FoldPct, 1)}% · 4重导航 ${fmt(cov.global4FoldPct, 1)}%${pdopTag}`
        );
      }
      if (state.orbitResult) updateWalkerDopUI();
      drawWalkerLatitudeChart(els.walkerLatCanvas, prepareHiDPICanvas, {
        theme: state.theme,
        coverage: cov
      });
    })
    .catch(() => {});
}

let lvlhCacheSig = "";
function updateLvlhTrackIfNeeded(res, simUtcMs) {
  if (!state.showLvlhRibbon || state.secondarySatIds.length === 0 || !res) {
    state.lvlhRicTrack = null;
    lvlhCacheSig = "";
    return;
  }
  const secPool = getSecondaryCatalogPool();
  const primarySec = secPool.get(state.secondarySatIds[0]);
  if (!primarySec) {
    state.lvlhRicTrack = null;
    return;
  }
  const bucket = Math.floor(simUtcMs / 20000);
  const sig = `${primarySec.id}:${bucket}:${Math.round(res.elements.semiMajorAxisKm)}:${res.elements.inclinationDeg.toFixed(2)}:${Math.round(res.elements.raanDeg)}`;
  if (sig === lvlhCacheSig && state.lvlhRicTrack) return;
  lvlhCacheSig = sig;
  const rawTle = `${primarySec.name}\n${primarySec.line1}\n${primarySec.line2}`;
  try {
    state.lvlhRicTrack = computeRelativeTrajectoryLVLH(
      res,
      dtSec => propagateTLEToState(rawTle, new Date(simUtcMs + dtSec * 1000)).rEciKm,
      { steps: 96, spanOrbits: 1.0 }
    );
  } catch {
    state.lvlhRicTrack = null;
  }
}

function applyThemeUI(theme) {
  state.theme = theme === "paper" ? "paper" : "dark";
  document.documentElement.dataset.theme = state.theme;
  localStorage.setItem("orbit_theme", state.theme);
  const isPaper = state.theme === "paper";
  if (els.themeToggleLabel) {
    els.themeToggleLabel.textContent = isPaper ? "深空暗场" : "论文白底";
  }
  if (els.themeToggleIcon) {
    els.themeToggleIcon.innerHTML = `<use href="${isPaper ? "#i-moon" : "#i-sun"}"></use>`;
  }
  if (els.ccThemeToggleLabel) {
    els.ccThemeToggleLabel.textContent = isPaper ? "切换深空暗场座舱" : "切换论文白底印刷";
  }
  markDirty({ all: true });
  renderActive3DView();
  drawGroundTrackMap();
  drawOrbitProfileChart();
  drawSkyplotView();
  if (state.walkerLatCoverage) {
    drawWalkerLatitudeChart(els.walkerLatCanvas, prepareHiDPICanvas, {
      theme: state.theme,
      coverage: state.walkerLatCoverage
    });
  }
}

function applyCompactSlidersUI(compact) {
  state.compactSliders = Boolean(compact);
  try {
    localStorage.setItem("orbit_compact_sliders", state.compactSliders ? "1" : "0");
  } catch {
    // Ignore storage error
  }
  els.classicalElementsSection?.classList.toggle("sliders-compact", state.compactSliders);
  if (els.toggleCompactSlidersBtn) {
    els.toggleCompactSlidersBtn.classList.toggle("active", state.compactSliders);
    els.toggleCompactSlidersBtn.textContent = state.compactSliders ? "展开滑块" : "精简滑块";
  }
}

function setPureHorizonTemp(active) {
  state.pureHorizonTemp = Boolean(active);
  document.body.classList.toggle("pure-horizon-temp", state.pureHorizonTemp);
  const activeCount = countActiveCards(state.visibleCards);
  els.pureCinemaRestoreBtn?.classList.toggle("hidden", !state.pureHorizonTemp && activeCount > 1);
}

function setManeuverDemoMode(active) {
  state.maneuverDemoActive = Boolean(active);
  state.maneuverElapsedSec = 0;
  state.maneuverStageInfo = null;
  if (state.maneuverDemoActive) {
    state.showTransfer3d = true;
    if (els.showTransferToggle) els.showTransferToggle.checked = true;
    if (!state.playing) {
      state.playing = true;
      document.body.classList.remove("sim-paused");
      if (els.playPauseLabel) els.playPauseLabel.textContent = "暂停";
      if (els.playPauseIcon) els.playPauseIcon.innerHTML = '<use href="#i-pause"></use>';
      els.playPauseBtn?.classList.add("active");
    }
  }
  els.toggleManeuverDemoBtn?.classList.toggle("active", state.maneuverDemoActive);
  if (els.maneuverDemoIcon) {
    els.maneuverDemoIcon.innerHTML = `<use href="${state.maneuverDemoActive ? "#i-pause" : "#i-play"}"></use>`;
  }
  if (els.maneuverDemoBtnLabel) {
    els.maneuverDemoBtnLabel.textContent = state.maneuverDemoActive
      ? "退出三阶段变轨飞行演示"
      : "动态演示三阶段变轨飞行";
  }
  els.maneuverDemoBanner?.classList.toggle("hidden", !state.maneuverDemoActive);
  if (state.orbitResult) {
    recomputeAll({ commitValues: false, recomputePasses: false });
  }
}

function applyManeuverDemoOverride(res) {
  if (!state.maneuverDemoActive || !res) {
    state.maneuverStageInfo = null;
    return;
  }
  const m = evaluateManeuverTrajectoryAt(res, state.maneuverElapsedSec);
  state.maneuverStageInfo = m;
  res.instantaneous.rEciKm = m.rEciKm;
  res.instantaneous.vEciKmS = m.vEciKmS;
  res.instantaneous.radiusKm = m.radiusKm;
  res.instantaneous.speedKmS = m.speedKmS;
  if (els.maneuverDemoBanner) {
    const altNow = Math.round(m.radiusKm - EARTH.R_EQ);
    setTextIfChanged(
      els.maneuverDemoBanner,
      `${m.phaseLabel} · h = ${altNow} km · v = ${fmt(m.speedKmS, 2)} km/s`
    );
  }
}

function applyFxModeUI(fx) {
  state.fxMode = fx === "minimal" ? "minimal" : "liquid";
  document.body.dataset.fx = state.fxMode;
  try {
    localStorage.setItem("orbit_fx", state.fxMode);
  } catch {
    // Ignore storage error
  }
  const isLiquid = state.fxMode === "liquid";
  els.fxModeBtn?.classList.toggle("active", isLiquid);
  if (els.fxModeLabel) {
    els.fxModeLabel.textContent = isLiquid ? "流光特效" : "极简专注";
  }
  document.querySelectorAll("[data-set-fx]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.setFx === state.fxMode);
  });
}

function syncCardVisibilityUI({ animateCardId = null, autoOpenAnalysis = false } = {}) {
  state.visibleCards = normalizeCardVisibility(state.visibleCards);
  persistCardVisibility(state.visibleCards);

  if (autoOpenAnalysis && state.layoutMode === "hud") {
    state.analysisDrawerOpen = true;
    els.analysisDrawerBody?.classList.remove("hud-collapsed");
    document.body.classList.add("analysis-open");
    els.toggleAnalysisDrawerBtn?.setAttribute("aria-expanded", "true");
    if (els.analysisDrawerLabel) els.analysisDrawerLabel.textContent = "▼ 收起分析舱";
  }

  for (const def of WORKSPACE_CARDS) {
    const isOn = Boolean(state.visibleCards[def.id]);
    document.body.classList.toggle(`card-off-${def.id}`, !isOn);
    const cardEl = document.querySelector(`[data-card-id="${def.id}"]`);
    if (!cardEl) continue;

    if (isOn) {
      const wasHidden = cardEl.classList.contains("card-hidden");
      cardEl.classList.remove("card-hidden", "card-closing");
      if (wasHidden && animateCardId === def.id && state.fxMode === "liquid") {
        cardEl.classList.remove("card-entering");
        void cardEl.offsetWidth;
        cardEl.classList.add("card-entering");
      }
    } else if (animateCardId === def.id && state.fxMode === "liquid" && !cardEl.classList.contains("card-hidden")) {
      cardEl.classList.remove("card-entering");
      cardEl.classList.add("card-closing");
      setTimeout(() => {
        if (!state.visibleCards[def.id]) {
          cardEl.classList.remove("card-closing");
          cardEl.classList.add("card-hidden");
        }
      }, 185);
    } else {
      cardEl.classList.remove("card-entering", "card-closing");
      cardEl.classList.add("card-hidden");
    }
  }

  // Auto-adapt 2-column analysis-grid when only 1 of profile / passRadar is visible
  const analysisGrid = document.querySelector(".analysis-grid");
  if (analysisGrid) {
    const topAnalysisCount = (state.visibleCards.profile ? 1 : 0) + (state.visibleCards.passRadar ? 1 : 0);
    analysisGrid.classList.toggle("single-col", topAnalysisCount === 1);
    analysisGrid.classList.toggle("card-hidden", topAnalysisCount === 0);
  }
  const detailsGrid = document.querySelector(".details-grid");
  if (detailsGrid) {
    const detailCount =
      (state.visibleCards.dynamics ? 1 : 0) +
      (state.visibleCards.stateVec ? 1 : 0) +
      (state.visibleCards.maneuver ? 1 : 0);
    detailsGrid.classList.toggle("card-hidden", detailCount === 0);
  }

  const anyAnalysisOn = ANALYSIS_CARD_IDS.some(id => state.visibleCards[id]);
  if (!anyAnalysisOn && state.layoutMode === "hud" && state.analysisDrawerOpen) {
    state.analysisDrawerOpen = false;
    els.analysisDrawerBody?.classList.add("hud-collapsed");
    document.body.classList.remove("analysis-open");
    els.toggleAnalysisDrawerBtn?.setAttribute("aria-expanded", "false");
    if (els.analysisDrawerLabel) els.analysisDrawerLabel.textContent = "▲ 展开分析舱";
  }

  const activeCount = countActiveCards(state.visibleCards);
  if (els.cardCountBadge) {
    els.cardCountBadge.textContent = `${activeCount}/${WORKSPACE_CARDS.length}`;
  }
  els.pureCinemaRestoreBtn?.classList.toggle("hidden", !state.pureHorizonTemp && activeCount > 1);
  renderCardCenterUI();

  markDirty({ all: true });
  if (state.orbitResult) updateTelemetryUI(state.orbitResult);
  requestAnimationFrame(() => {
    renderActive3DView();
    if (state.visibleCards.map2d) drawGroundTrackMap();
    if (state.visibleCards.profile) drawOrbitProfileChart();
    if (state.visibleCards.passRadar) drawSkyplotView();
  });
}

function renderCardCenterUI() {
  if (els.cardScenePresetsBar) {
    els.cardScenePresetsBar.innerHTML = CARD_SCENE_PRESETS.map(p => {
      const matches = WORKSPACE_CARDS.every(c => Boolean(state.visibleCards[c.id]) === Boolean(p.cards[c.id]));
      return `<button type="button" class="cc-preset-pill ${matches ? "active" : ""}" data-card-preset="${p.id}" title="${p.desc}">${p.label}</button>`;
    }).join("");
  }

  if (els.cardTogglesGrid) {
    els.cardTogglesGrid.innerHTML = WORKSPACE_CARDS.map(c => {
      const isOn = Boolean(state.visibleCards[c.id]);
      return `
        <button type="button" class="cc-card-item ${isOn ? "on" : ""}" data-toggle-card="${c.id}" aria-pressed="${isOn}">
          <div class="cc-card-meta">
            <strong><svg class="ico"><use href="#i-${c.icon}"></use></svg><span>${c.title}</span></strong>
            <small>${c.desc}</small>
          </div>
          <span class="cc-switch-pill" aria-hidden="true"></span>
        </button>
      `;
    }).join("");
  }
}

function applyCardScenePreset(presetId) {
  const preset = CARD_SCENE_PRESETS.find(p => p.id === presetId);
  if (!preset) return;
  state.visibleCards = normalizeCardVisibility(preset.cards);
  state.collapsedCards = {};
  document.querySelectorAll(".card-unit.card-minimized").forEach(el => el.classList.remove("card-minimized"));
  if (state.layoutMode === "hud") {
    state.analysisDrawerOpen = Boolean(preset.analysisOpen);
    els.analysisDrawerBody?.classList.toggle("hud-collapsed", !state.analysisDrawerOpen);
    document.body.classList.toggle("analysis-open", state.analysisDrawerOpen);
    els.toggleAnalysisDrawerBtn?.setAttribute("aria-expanded", String(state.analysisDrawerOpen));
    if (els.analysisDrawerLabel) {
      els.analysisDrawerLabel.textContent = state.analysisDrawerOpen ? "▼ 收起分析舱" : "▲ 展开分析舱";
    }
  }
  syncCardVisibilityUI();
  syncUrlWithState();
}

function setupCardCenter() {
  renderCardCenterUI();

  const togglePopover = forceOpen => {
    if (!els.cardCenterPopover || !els.cardCenterBtn) return;
    const willOpen = typeof forceOpen === "boolean" ? forceOpen : els.cardCenterPopover.classList.contains("hidden");
    els.cardCenterPopover.classList.toggle("hidden", !willOpen);
    els.cardCenterBtn.setAttribute("aria-expanded", String(willOpen));
  };

  els.cardCenterBtn?.addEventListener("click", e => {
    e.stopPropagation();
    togglePopover();
  });
  els.closeCardCenterBtn?.addEventListener("click", () => togglePopover(false));

  els.pureCinemaRestoreBtn?.addEventListener("click", e => {
    e.stopPropagation();
    if (state.pureHorizonTemp) {
      setPureHorizonTemp(false);
      return;
    }
    applyCardScenePreset("standard");
  });

  els.ccLayoutToggleBtn?.addEventListener("click", () => {
    applyLayoutModeUI(state.layoutMode === "hud" ? "split" : "hud");
  });

  els.ccThemeToggleBtn?.addEventListener("click", () => {
    applyThemeUI(state.theme === "dark" ? "paper" : "dark");
    syncUrlWithState();
  });

  els.cardCenterPopover?.addEventListener("click", e => {
    const fxBtn = e.target.closest("[data-set-fx]");
    if (fxBtn) {
      applyFxModeUI(fxBtn.dataset.setFx);
      syncUrlWithState();
      return;
    }
    const presetBtn = e.target.closest("[data-card-preset]");
    if (presetBtn) {
      applyCardScenePreset(presetBtn.dataset.cardPreset);
      return;
    }
    const cardBtn = e.target.closest("[data-toggle-card]");
    if (cardBtn) {
      const id = cardBtn.dataset.toggleCard;
      const nextVal = !state.visibleCards[id];
      state.visibleCards[id] = nextVal;
      const isDeepAnalysisCard = nextVal && ANALYSIS_CARD_IDS.includes(id);
      syncCardVisibilityUI({ animateCardId: id, autoOpenAnalysis: isDeepAnalysisCard });
      syncUrlWithState();
    }
  });

  // Delegated per-card header collapse (`data-card-collapse`) & hide (`data-card-hide`)
  document.addEventListener("click", e => {
    if (els.cardCenterWrap && !els.cardCenterWrap.contains(e.target) && e.target !== els.pureCinemaRestoreBtn) {
      els.cardCenterPopover?.classList.add("hidden");
      els.cardCenterBtn?.setAttribute("aria-expanded", "false");
    }

    const collapseBtn = e.target.closest("[data-card-collapse]");
    if (collapseBtn) {
      const id = collapseBtn.dataset.cardCollapse;
      const cardEl = document.querySelector(`[data-card-id="${id}"]`);
      if (cardEl) {
        const minimized = cardEl.classList.toggle("card-minimized");
        state.collapsedCards[id] = minimized;
        if (!minimized) {
          markDirty({ all: true });
          setTimeout(() => {
            if (id === "map2d") drawGroundTrackMap();
            if (id === "profile") drawOrbitProfileChart();
            if (id === "passRadar") drawSkyplotView();
          }, 220);
        }
      }
      return;
    }

    const hideBtn = e.target.closest("[data-card-hide]");
    if (hideBtn) {
      const id = hideBtn.dataset.cardHide;
      state.visibleCards[id] = false;
      syncCardVisibilityUI({ animateCardId: id });
      syncUrlWithState();
    }
  });
}

function setupImmersivePointerGlow() {
  let pendingX = 0;
  let pendingY = 0;
  let pendingTarget = null;
  let rafId = 0;
  let lastLitPanel = null;
  let lastLitPanelRect = null;
  let lastLitSub = null;
  let lastLitSubRect = null;

  const invalidateGlowRects = () => {
    lastLitPanelRect = null;
    lastLitSubRect = null;
  };
  window.addEventListener("resize", invalidateGlowRects, { passive: true });
  document.addEventListener("scroll", invalidateGlowRects, { passive: true, capture: true });

  const commitGlow = () => {
    rafId = 0;
    if (state.fxMode !== "liquid" || !pendingTarget) return;
    const panel = pendingTarget.closest?.(".panel");
    if (panel) {
      if (panel !== lastLitPanel || !lastLitPanelRect) {
        if (lastLitPanel && lastLitPanel !== panel) {
          lastLitPanel.style.setProperty("--mx", "-600px");
          lastLitPanel.style.setProperty("--my", "-600px");
        }
        lastLitPanel = panel;
        lastLitPanelRect = panel.getBoundingClientRect();
      }
      panel.style.setProperty("--mx", `${Math.round(pendingX - lastLitPanelRect.left)}px`);
      panel.style.setProperty("--my", `${Math.round(pendingY - lastLitPanelRect.top)}px`);
    } else if (lastLitPanel) {
      lastLitPanel.style.setProperty("--mx", "-600px");
      lastLitPanel.style.setProperty("--my", "-600px");
      lastLitPanel = null;
      lastLitPanelRect = null;
    }

    const sub = pendingTarget.closest?.(".kpi-card, .preset-btn");
    if (sub) {
      if (sub !== lastLitSub || !lastLitSubRect) {
        if (lastLitSub && lastLitSub !== sub) {
          lastLitSub.style.setProperty("--mx", "-400px");
          lastLitSub.style.setProperty("--my", "-400px");
        }
        lastLitSub = sub;
        lastLitSubRect = sub.getBoundingClientRect();
      }
      sub.style.setProperty("--mx", `${Math.round(pendingX - lastLitSubRect.left)}px`);
      sub.style.setProperty("--my", `${Math.round(pendingY - lastLitSubRect.top)}px`);
    } else if (lastLitSub) {
      lastLitSub.style.setProperty("--mx", "-400px");
      lastLitSub.style.setProperty("--my", "-400px");
      lastLitSub = null;
      lastLitSubRect = null;
    }
  };

  document.addEventListener(
    "pointermove",
    e => {
      if (state.fxMode !== "liquid" || e.pointerType === "touch") return;
      pendingX = e.clientX;
      pendingY = e.clientY;
      pendingTarget = e.target;
      if (!rafId) rafId = requestAnimationFrame(commitGlow);
    },
    { passive: true }
  );
}

function applyLayoutModeUI(mode) {
  state.layoutMode = mode === "split" ? "split" : "hud";
  document.body.dataset.layout = state.layoutMode;
  localStorage.setItem("orbit_layout", state.layoutMode);
  if (els.layoutModeLabel) {
    els.layoutModeLabel.textContent = state.layoutMode === "hud" ? "分栏科研" : "全屏座舱";
  }
  if (els.ccLayoutToggleLabel) {
    els.ccLayoutToggleLabel.textContent =
      state.layoutMode === "hud" ? "切换分栏科研工作台" : "切换全屏空间座舱";
  }
  if (state.layoutMode === "split") {
    els.analysisDrawerBody?.classList.remove("hud-collapsed");
    document.body.classList.remove("analysis-open");
  } else {
    document.body.classList.toggle("analysis-open", Boolean(state.analysisDrawerOpen));
    if (!state.analysisDrawerOpen) {
      els.analysisDrawerBody?.classList.add("hud-collapsed");
    }
  }
  markDirty({ all: true });
  requestAnimationFrame(() => {
    renderActive3DView();
    drawGroundTrackMap();
    drawOrbitProfileChart();
    drawSkyplotView();
  });
}

function setWorkbenchTab(tabId) {
  state.workbenchTab = tabId;
  const order = ["orbit", "station", "maneuver"];
  const tabIdx = Math.max(0, order.indexOf(tabId));
  els.wbTabOrbitBtn?.parentElement?.style.setProperty("--tab-idx", String(tabIdx));
  const map = {
    orbit: [els.wbTabOrbitBtn, els.wbPaneOrbit],
    station: [els.wbTabStationBtn, els.wbPaneStation],
    maneuver: [els.wbTabManeuverBtn, els.wbPaneManeuver]
  };
  for (const [key, [btn, pane]] of Object.entries(map)) {
    const active = key === tabId;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
    pane.classList.toggle("hidden", !active);
  }
  if (tabId === "orbit") {
    if (document.activeElement !== els.trueAnomaly) els.trueAnomaly.value = fmt(state.trueAnomalyDeg, 1);
    els.trueAnomalyRange.value = state.trueAnomalyDeg;
  } else if (state.orbitResult) {
    updateTelemetryUI(state.orbitResult);
  }
}

function applyCameraFrameUI(frame) {
  state.cameraFrame = frame === "ecef" || frame === "chase" ? frame : "eci";
  if (els.cameraFrameSelect) els.cameraFrameSelect.value = state.cameraFrame;
  if (els.title3dFrame) {
    els.title3dFrame.textContent =
      state.cameraFrame === "ecef"
        ? "三维地固系轨道视图 · ECEF 3D"
        : state.cameraFrame === "chase"
        ? "三维星载伴飞视角 · CHASE 3D"
        : "三维地心惯性系轨道视图 · ECI 3D";
  }
  if (els.hint3dFrame) {
    els.hint3dFrame.textContent =
      state.cameraFrame === "ecef"
        ? "地球经度锁定静止 · 绿线为 24h 地固相对轨迹（观察静止星悬停与北斗 8 字环）"
        : state.cameraFrame === "chase"
        ? "相机伴飞航天器 · 拖拽可自由环视太阳翼对日指向与下方地球过境"
        : "拖拽旋转 · 滚轮缩放 · 悬停拾取空间目标";
  }
  markDirty({ view3d: true });
}

function setRenderEngineUI(engine) {
  if (engine === "webgl" && !webglCtrl && state.orbitResult) {
    // Allow staying in webgl while async chunk loads, unless creation failed
  }
  state.renderEngine = engine;
  const isWebgl = engine === "webgl";
  els.orbitWebglCanvas.classList.toggle("hidden", !isWebgl);
  els.orbit3dCanvas.classList.toggle("hidden", isWebgl);
  els.renderWebglBtn.classList.toggle("active", isWebgl);
  els.renderCanvasBtn.classList.toggle("active", !isWebgl);
  markDirty({ view3d: true });
}

function setupCanvasObservers() {
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(entries => {
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        const h = Math.round(entry.contentRect.height);
        if (w > 0 && h > 0) {
          if (entry.target === els.orbitWebglCanvas) {
            webglCtrl?.setViewportSize?.(w, h);
          } else {
            let meta = canvasMetrics.get(entry.target);
            if (!meta) {
              meta = { cssW: w, cssH: h, dpr: 1, ctx: null };
              canvasMetrics.set(entry.target, meta);
            } else {
              meta.cssW = w;
              meta.cssH = h;
            }
          }
        }
      }
      markDirty({ all: true });
      renderActive3DView();
      if (state.visibleCards.map2d && !state.collapsedCards.map2d) drawGroundTrackMap();
      if (state.visibleCards.profile && !state.collapsedCards.profile) drawOrbitProfileChart();
      if (state.visibleCards.passRadar && !state.collapsedCards.passRadar) drawSkyplotView();
    });
    ro.observe(els.orbitWebglCanvas);
    ro.observe(els.orbit3dCanvas);
    ro.observe(els.groundTrackCanvas);
    ro.observe(els.orbitProfileCanvas);
    if (els.skyplotCanvas) ro.observe(els.skyplotCanvas);
    if (els.walkerLatCanvas) ro.observe(els.walkerLatCanvas);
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

function getSimUtcMs() {
  return state.epochUtcMs + state.simElapsedSec * 1000;
}

function getTzLabel() {
  return state.tzMode === "utc8" ? "UTC+8" : "UTC";
}

function formatClockFull(ms) {
  const shifted = state.tzMode === "utc8" ? ms + 8 * 3600000 : ms;
  const iso = new Date(shifted).toISOString();
  return `${getTzLabel()} ${iso.slice(0, 10)} ${iso.slice(11, 19)}`;
}

function formatPassTimeShort(ms) {
  const shifted = state.tzMode === "utc8" ? ms + 8 * 3600000 : ms;
  const iso = new Date(shifted).toISOString();
  return `${iso.slice(5, 10)} ${iso.slice(11, 19)}`;
}

function formatDuration(sec) {
  const abs = Math.abs(sec);
  const hrs = Math.floor(abs / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  const secs = Math.round(abs % 60);
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
  }
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

function formatSignedOffset(sec) {
  const sign = sec < -0.5 ? "-" : "+";
  return `T${sign}${formatDuration(Math.abs(sec))}`;
}

function syncEpochPickerInput() {
  if (!els.epochPickerInput) return;
  const tz = getTzLabel();
  if (els.epochPickerLabel) els.epochPickerLabel.textContent = `历元 (${tz})`;
  if (document.activeElement === els.epochPickerInput) return;
  const shifted = state.tzMode === "utc8" ? getSimUtcMs() + 8 * 3600000 : getSimUtcMs();
  els.epochPickerInput.value = new Date(shifted).toISOString().slice(0, 19);
}

function stepOrSeekSimDelta(deltaSec, { refreshTrack = true, recomputePasses = false } = {}) {
  if (!state.orbitResult) return;
  state.simElapsedSec += deltaSec;
  if (state.maneuverDemoActive) {
    state.maneuverElapsedSec += deltaSec;
  }

  let overrideVec = null;
  if (!state.maneuverDemoActive && state.sourceMode === "tle" && state.activeTleRaw) {
    try {
      const prop = propagateTLEToState(state.activeTleRaw, new Date(getSimUtcMs()));
      state.raanDeg = prop.elements.raanDeg;
      state.argPerigeeDeg = prop.elements.argPerigeeDeg;
      state.trueAnomalyDeg = prop.elements.trueAnomalyDeg;
      overrideVec = prop;
    } catch {
      // Fallback to analytical Keplerian + J2 step
    }
  }

  if (!overrideVec && !state.maneuverDemoActive) {
    const { meanMotionRadPerSec } = state.orbitResult.kinematics;
    const { eccentricity, meanAnomalyDeg } = state.orbitResult.elements;
    const { nodalPrecessionDegPerDay, apsidalRotationDegPerDay } = state.orbitResult.perturbations;

    const twoPi = 2 * Math.PI;
    const Mnext = (((meanAnomalyDeg * DEG2RAD + meanMotionRadPerSec * deltaSec) % twoPi) + twoPi) % twoPi;
    const Enext = solveKepler(Mnext, eccentricity);
    state.trueAnomalyDeg = trueFromEccentric(Enext, eccentricity) * RAD2DEG;
    state.raanDeg = (((state.raanDeg + (nodalPrecessionDegPerDay / EARTH.SOLAR_DAY) * deltaSec) % 360) + 360) % 360;
    state.argPerigeeDeg =
      (((state.argPerigeeDeg + (apsidalRotationDegPerDay / EARTH.SOLAR_DAY) * deltaSec) % 360) + 360) % 360;
  }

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
    targetAltKm: state.targetAltKm,
    targetInclinationDeg: state.targetInclinationDeg,
    ispSec: state.ispSec,
    spacecraftMassKg: state.spacecraftMassKg,
    thrustMN: state.thrustMN,
    spaceWeather: state.spaceWeather
  });
  if (overrideVec) {
    res.instantaneous.rEciKm = overrideVec.rEciKm;
    res.instantaneous.vEciKmS = overrideVec.vEciKmS;
    res.instantaneous.radiusKm = Math.hypot(...overrideVec.rEciKm);
    res.instantaneous.speedKmS = Math.hypot(...overrideVec.vEciKmS);
  }
  applyManeuverDemoOverride(res);
  updateEnvironmentAtSimTime(res);
  state.orbitResult = res;

  if (refreshTrack) {
    const simMs = getSimUtcMs();
    state.groundTrack =
      state.sourceMode === "tle" && state.activeTleRaw
        ? sampleTLEGroundTrack(state.activeTleRaw, simMs, 2.2, 130)
        : sampleGroundTrack(res, 2.2, 140, state.gmstRad);
    state.orbitProfile =
      state.sourceMode === "tle" && state.activeTleRaw
        ? sampleTLEOrbitProfile(state.activeTleRaw, simMs, 120)
        : sampleOrbitProfile(res, state.sunInfo.rSunEciKm, 120, state.gmstRad);
    enrichCurrentOrbitProfile();
  }
  if (recomputePasses) {
    recomputePassesAndRender();
  }
  if (state.walkerId !== "single") {
    refreshWalkerCoverageAsync();
  }
  markDirty({ all: true });
  updateTelemetryUI(res);
}

function seekSimulationToElapsedSec(targetElapsedSec, opts = {}) {
  const deltaSec = targetElapsedSec - state.simElapsedSec;
  stepOrSeekSimDelta(deltaSec, opts);
}

function getActiveStation() {
  if (state.stationId === "custom") return state.customStation;
  const userHit = state.userStations.find(s => s.id === state.stationId);
  if (userHit) return userHit;
  return GROUND_STATIONS.find(s => s.id === state.stationId) || GROUND_STATIONS[0];
}

function getActiveWalkerConfig() {
  return WALKER_PRESETS.find(w => w.id === state.walkerId) || WALKER_PRESETS[0];
}

// Persistent zero-GC key-value DOM updater
const kvDomCache = new WeakMap();
function renderKV(container, rows) {
  if (!container) return;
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

function setSourceTabUI(sourceMode) {
  const isTle = sourceMode === "tle";
  els.sourcePresetBtn.classList.toggle("active", !isTle);
  els.sourcePresetBtn.setAttribute("aria-selected", String(!isTle));
  els.sourceTleBtn.classList.toggle("active", isTle);
  els.sourceTleBtn.setAttribute("aria-selected", String(isTle));
  els.sourcePresetGroup.classList.toggle("hidden", isTle);
  els.sourceTleGroup.classList.toggle("hidden", !isTle);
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

function updateElectricParamsVisibility() {
  const isElec = state.ispSec >= 900;
  els.electricParamsGroup.classList.toggle("hidden", !isElec);
}

function setPickStationMode(armed) {
  if (armed && !state.stationEnabled) {
    setStationEnabledUI(true, { skipSyncUrl: true });
  }
  state.pickStationArmed = Boolean(armed);
  document.body.classList.toggle("globe-pick-armed", state.pickStationArmed);
  els.pickMapStationBtn?.classList.toggle("picking", state.pickStationArmed);
  if (els.pickMapStationLabel) {
    els.pickMapStationLabel.textContent = state.pickStationArmed ? "请点3D球面/地图…" : "球面/图上选站";
  }
  els.groundTrackWrap?.classList.toggle("pick-armed", state.pickStationArmed);
  setTextIfChanged(
    els.mapHintText,
    state.pickStationArmed
      ? "选站已激活：直接点击 3D 光学地球表面或 2D 地图任意位置放置测控站"
      : state.stationEnabled
      ? "悬停拾取轨迹 · 点击台站切换 · Alt+点击 3D地球/2D地图自选坐标"
      : "纯轨道净空模式（测站已关闭）· 点击右下「地面测站」恢复开启"
  );
}

function syncStationToggleButtonsUI() {
  const on = Boolean(state.stationEnabled);
  if (els.toggleStationMasterBtn) {
    els.toggleStationMasterBtn.classList.toggle("active", on);
    els.toggleStationMasterBtn.classList.toggle("muted-off", !on);
    els.toggleStationMasterBtn.setAttribute("aria-pressed", String(on));
  }
  if (els.stationMasterLed) {
    els.stationMasterLed.className = `led ${on ? "led-ok" : "led-idle"}`;
  }
  if (els.stationMasterLabel) {
    els.stationMasterLabel.textContent = on ? "测站开启" : "测站已关";
  }
  if (els.toggleStationQuickBtn) {
    els.toggleStationQuickBtn.classList.toggle("active", on);
  }
  if (els.stationOffBanner) {
    els.stationOffBanner.classList.toggle("hidden", on);
  }
  if (els.stationControlsBody) {
    els.stationControlsBody.classList.toggle("hidden", !on);
  }
  if (els.pickMapStationBtn) {
    els.pickMapStationBtn.classList.toggle("hidden", !on);
  }
}

function setStationEnabledUI(enabled, { skipSyncUrl = false } = {}) {
  state.stationEnabled = Boolean(enabled);
  localStorage.setItem("orbit_station_enabled", state.stationEnabled ? "1" : "0");
  if (!state.stationEnabled && state.pickStationArmed) {
    state.pickStationArmed = false;
    els.groundTrackWrap.classList.remove("pick-armed");
  }
  syncStationToggleButtonsUI();
  setPickStationMode(false);
  if (state.orbitResult) {
    updateEnvironmentAtSimTime(state.orbitResult);
    recomputePassesAndRender();
    updateTelemetryUI(state.orbitResult);
  }
  markDirty({ all: true });
  if (!skipSyncUrl) syncUrlWithState();
}

function syncCustomStationEditorFromActive() {
  if (!els.customStName) return;
  const active = getActiveStation();
  const isSavedUser = state.userStations.some(u => u.id === state.stationId);
  const src = isSavedUser || state.stationId === "custom" ? active : state.customStation;
  els.customStName.value = src.name || "自定义地面站";
  els.customStLat.value = fmt(src.latDeg, 2);
  els.customStLon.value = fmt(src.lonDeg, 2);
  els.customStAlt.value = fmt(src.altKm || 0, 2);
  if (els.deleteCustomStationBtn) {
    els.deleteCustomStationBtn.classList.toggle("hidden", !isSavedUser);
  }
}

function renderTleQuickChips() {
  if (!els.tleQuickChips) return;
  els.tleQuickChips.innerHTML = LIVE_TLE_SATELLITES.slice(0, 8)
    .map(sat => {
      const active = state.sourceMode === "tle" && Number(state.activeCatnr) === Number(sat.catnr);
      const label = sat.shortName || sat.name.split("·")[0].trim().slice(0, 8);
      return `<button type="button" class="chip-btn ${active ? "active" : ""}" data-quick-catnr="${sat.catnr}" title="${sat.name} (#${sat.catnr})">${label}</button>`;
    })
    .join("");
}

function initPresetsAndCatalogs() {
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
    state.sourceMode = "preset";
    state.activeTleRaw = "";
    state.tleMeanElements = null;
    applyPreset(preset);
    syncUrlWithState();
  });

  if (els.liveTleSelect) {
    els.liveTleSelect.innerHTML = LIVE_TLE_SATELLITES.map(
      s => `<option value="${s.catnr}">${s.name}</option>`
    ).join("");
  }
  const defaultTleSat = LIVE_TLE_SATELLITES[0];
  els.tleTextarea.value = `${defaultTleSat.name}\n${defaultTleSat.line1}\n${defaultTleSat.line2}`;
  renderTleQuickChips();

  els.walkerSelect.innerHTML = WALKER_PRESETS.map(
    w => `<option value="${w.id}">${w.name}</option>`
  ).join("");

  renderMultiSatChips();
  refreshLambertTargetOptions();
  refreshStationSelectOptions();
}

function refreshLambertTargetOptions() {
  if (!els.lambertTargetSelect) return;
  const prevVal = els.lambertTargetSelect.value;
  const pool = [...LIVE_TLE_SATELLITES, ...state.customSecondarySats].filter(
    s => !(state.sourceMode === "tle" && Number(s.catnr) === Number(state.activeCatnr))
  );
  els.lambertTargetSelect.innerHTML = pool
    .map(s => `<option value="${s.id}">#${s.catnr} ${s.name}</option>`)
    .join("");
  if (prevVal && pool.some(s => s.id === prevVal)) {
    els.lambertTargetSelect.value = prevVal;
  } else if (pool.length > 0) {
    // Prefer Tianhe (css) if primary is ISS, else ISS
    const preferred = pool.find(s => s.id === "css") || pool[0];
    els.lambertTargetSelect.value = preferred.id;
  }
}

function enrichCurrentOrbitProfile() {
  if (!state.orbitProfile?.samples?.length || !state.orbitResult) return;
  const station = state.stationEnabled ? getActiveStation() : null;
  enrichProfileWithRfAndEps(state.orbitProfile.samples, state.orbitResult, {
    computeLookAt: station
      ? sample =>
          computeTopocentricLookAngles(
            sample.rEciKm,
            state.gmstRad + EARTH.OMEGA_E * sample.tSec,
            station,
            state.minElevationDeg,
            sample.vEciKmS || null,
            state.rfFreqMhz
          )
      : null,
    freqMhz: state.rfFreqMhz,
    minElevationDeg: state.minElevationDeg
  });
}

function updateWalkerDopUI() {
  if (!els.walkerDopBadge) return;
  const dop = state.constellationData?.stationDop;
  if (!state.stationEnabled || !dop) {
    els.walkerDopBadge.textContent = "开启地面测控站即可解算实时导航几何精度因子 (GDOP / PDOP)";
    return;
  }
  if (!dop.feasible) {
    els.walkerDopBadge.innerHTML = `<span>当前测站导航几何</span><span>可见 ${dop.visibleCount} 星 (${dop.qualityLabel})</span>`;
    return;
  }
  els.walkerDopBadge.innerHTML =
    `<span>当前测站 (${dop.visibleCount}星锁定 · <strong>${dop.qualityLabel}</strong>)</span>` +
    `<span>GDOP <strong>${fmt(dop.gdop, 2)}</strong> · PDOP <strong>${fmt(dop.pdop, 2)}</strong> · HDOP ${fmt(dop.hdop, 2)}</span>`;
}

function formatPcBadge(cpa) {
  if (!cpa || !Number.isFinite(cpa.pc)) return "";
  const pc = cpa.pc;
  const pcText = pc >= 1e-9 ? pc.toExponential(1) : "<1e-9";
  const cls = cpa.riskLevel === "red" ? "pc-badge pc-red" : cpa.riskLevel === "amber" ? "pc-badge pc-amber" : "pc-badge pc-green";
  return `<span class="${cls}" title="二维遭遇 B-Plane 高斯碰撞概率 (${cpa.riskLabel})">Pc ${pcText}</span>`;
}

async function runLambertRendezvousSolve(autoOptimize = false) {
  if (!state.orbitResult || !els.lambertTargetSelect || !els.lambertResultBox) return;
  const targetId = els.lambertTargetSelect.value;
  const secPool = getSecondaryCatalogPool();
  const targetSat = secPool.get(targetId) || LIVE_TLE_SATELLITES[0];
  if (!targetSat) return;

  // Ensure target satellite is visible on screen as a secondary satellite
  if (!state.secondarySatIds.includes(targetSat.id)) {
    if (state.secondarySatIds.length >= 6) state.secondarySatIds.shift();
    state.secondarySatIds.push(targetSat.id);
    renderMultiSatChips();
    updateEnvironmentAtSimTime(state.orbitResult);
  }

  els.lambertResultBox.classList.remove("hidden");
  els.lambertResultBox.textContent = "正在解算普适变量 Lambert 三维追赶交会弧…";

  const targetTleRaw = `${targetSat.name}\n${targetSat.line1}\n${targetSat.line2}`;
  const tofMin = Math.max(5, Math.min(1440, Number(els.lambertTofMinInput?.value) || 48));
  try {
    const plan = await runWorkerJob("lambertRendezvous", {
      r1Km: state.orbitResult.instantaneous.rEciKm,
      v1KmS: state.orbitResult.instantaneous.vEciKmS,
      targetTleRaw,
      startUtcMs: getSimUtcMs(),
      tofSec: tofMin * 60,
      autoOptimize,
      periodHintSec: state.orbitResult.kinematics.periodSec,
      ispSec: state.ispSec
    });
    if (!plan || !plan.feasible) {
      state.lambertPlan = null;
      els.lambertResultBox.textContent = plan?.reason || "当前构型无可行单圈交会弧";
      els.clearLambertBtn?.classList.add("hidden");
      markDirty({ view3d: true });
      renderActive3DView();
      return;
    }

    state.lambertPlan = { ...plan, targetName: targetSat.shortName || targetSat.name };
    if (autoOptimize && els.lambertTofMinInput) {
      els.lambertTofMinInput.value = String(Math.round(plan.tofMin));
    }
    els.clearLambertBtn?.classList.remove("hidden");
    const safeTag = plan.safePerigee
      ? `<span class="isl-clear">近地点安全 (${Math.round(plan.minAltKm)} km)</span>`
      : `<span class="cpa-alert">触碰大气预警 (${Math.round(plan.minAltKm)} km)</span>`;
    els.lambertResultBox.innerHTML =
      `<div class="isl-row"><span>追踪目标: <strong>${targetSat.shortName || targetSat.name.slice(0, 12)}</strong></span>${safeTag}</div>` +
      `<div class="isl-row"><span>Δv₁ ${fmt(plan.dv1KmS, 2)} + Δv₂ ${fmt(plan.dv2KmS, 2)} = <strong>${fmt(plan.dvTotalKmS, 3)} km/s</strong></span><span>耗时 ${fmt(plan.tofMin, 1)} min</span></div>` +
      `<div class="isl-row"><span>转移真近点角 Δν = ${fmt(plan.transferAngleDeg, 1)}°</span><span>工质占比 ${fmt(plan.propellantFraction * 100, 1)}%</span></div>`;
    markDirty({ view3d: true });
    renderActive3DView();
  } catch (err) {
    els.lambertResultBox.textContent = `解算异常：${err.message}`;
  }
}

const SEC_SAT_PALETTE = ["#fb7185", "#38bdf8", "#34d399", "#facc15", "#c084fc", "#fb923c"];

function getSecondaryCatalogPool() {
  const map = new Map();
  for (const s of LIVE_TLE_SATELLITES) map.set(s.id, s);
  for (const c of state.customSecondarySats) map.set(c.id, c);
  return map;
}

function renderMultiSatChips() {
  if (!els.multiSatList) return;
  const baseList = LIVE_TLE_SATELLITES.slice(0, 8);
  const extraCustom = state.customSecondarySats.filter(c => !baseList.some(b => b.id === c.id));
  const combined = [...baseList, ...extraCustom];
  els.multiSatList.innerHTML = combined
    .map(sat => {
      const selected = state.secondarySatIds.includes(sat.id);
      return `
        <button type="button" class="multi-sat-chip ${selected ? "selected" : ""}" data-sec-sat="${sat.id}">
          <span class="multi-sat-dot" style="background:${sat.color || "#fb7185"}"></span>
          <span>${sat.shortName || sat.name.slice(0, 10)}</span>
        </button>
      `;
    })
    .join("");
}

function getAllSelectableStations() {
  return [...GROUND_STATIONS, ...state.userStations];
}

function getActiveNetworkStations() {
  if (!state.stationEnabled) return [];
  const primary = getActiveStation();
  const byId = new Map([[primary.id, primary]]);
  const pool = getAllSelectableStations();
  for (const id of state.networkStationIds) {
    const found = pool.find(s => s.id === id);
    if (found) byId.set(found.id, found);
  }
  return Array.from(byId.values());
}

function renderNetworkStationChips() {
  if (!els.networkStationChips) return;
  const pool = getAllSelectableStations();
  els.networkStationChips.innerHTML = pool
    .map(st => {
      const isPrimary = st.id === state.stationId;
      const selected = isPrimary || state.networkStationIds.includes(st.id);
      const shortLabel = st.name.replace(/航天城|发射场|测控站/g, "").slice(0, 6) || st.name.slice(0, 6);
      return `
        <button
          type="button"
          class="multi-sat-chip ${selected ? "selected" : ""}"
          data-net-sta="${st.id}"
          title="${st.name} (${fmt(st.latDeg, 2)}°, ${fmt(st.lonDeg, 2)}°)"
        >
          <span class="multi-sat-dot" style="background:${isPrimary ? "#facc15" : "#34d399"}"></span>
          <span>${shortLabel}${isPrimary ? "·主" : ""}</span>
        </button>
      `;
    })
    .join("");
}

function refreshStationSelectOptions() {
  const customLabel = `[选点] 临时坐标 (${fmt(Math.abs(state.customStation.latDeg), 2)}°${
    state.customStation.latDeg >= 0 ? "N" : "S"
  }, ${fmt(Math.abs(state.customStation.lonDeg), 2)}°${state.customStation.lonDeg >= 0 ? "E" : "W"})`;

  const userOpts = state.userStations
    .map(
      u =>
        `<option value="${u.id}" ${u.id === state.stationId ? "selected" : ""}>[自建] ${u.name} (${fmt(
          Math.abs(u.latDeg),
          2
        )}°${u.latDeg >= 0 ? "N" : "S"}, ${fmt(Math.abs(u.lonDeg), 2)}°${u.lonDeg >= 0 ? "E" : "W"})</option>`
    )
    .join("");

  els.stationSelect.innerHTML =
    GROUND_STATIONS.map(
      s =>
        `<option value="${s.id}" ${s.id === state.stationId ? "selected" : ""}>${s.name} (${s.latDeg.toFixed(
          1
        )}°N, ${s.lonDeg.toFixed(1)}°E)</option>`
    ).join("") +
    userOpts +
    `<option value="custom" ${state.stationId === "custom" ? "selected" : ""}>${customLabel}</option>`;
  syncCustomStationEditorFromActive();
  renderNetworkStationChips();
}

function detachManualModeFromTle() {
  if (state.sourceMode === "tle") {
    state.sourceMode = "preset";
    state.activeTleRaw = "";
    state.tleMeanElements = null;
  }
  highlightActivePreset("");
}

function highlightActivePreset(presetId) {
  state.activePresetId = presetId || "";
  document.querySelectorAll(".preset-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.preset === state.activePresetId);
  });
}

function applyPreset(preset) {
  if (state.maneuverDemoActive) setManeuverDemoMode(false);
  state.highlightedCpa = null;
  state.lambertPlan = null;
  els.lambertResultBox?.classList.add("hidden");
  els.clearLambertBtn?.classList.add("hidden");
  highlightActivePreset(preset.id);
  setSourceTabUI("preset");
  renderTleQuickChips();
  setModeUI("altitudes");
  state.perigeeAltKm = preset.perigeeAltKm;
  state.apogeeAltKm = preset.apogeeAltKm;
  state.inclinationDeg = preset.inclinationDeg;
  state.raanDeg = preset.raanDeg;
  state.argPerigeeDeg = preset.argPerigeeDeg;
  state.trueAnomalyDeg = preset.trueAnomalyDeg;
  state.targetAltKm = preset.targetAltKm;
  state.targetInclinationDeg = preset.id === "gto" ? 0.0 : preset.inclinationDeg;
  state.epochUtcMs = Date.now();
  state.simElapsedSec = 0;

  els.presetDesc.textContent = preset.description;

  recomputeAll({ commitValues: true, recomputePasses: true });
  syncInputsFromState();
  if (webglCtrl) webglCtrl.resetCamera(state.orbitResult, state.showTransfer3d);
}

async function fetchLiveTleByCatnr(catnr) {
  setSourceTabUI("tle");
  els.tleStatusOutput.classList.remove("hidden");
  els.tleStatusOutput.textContent = `正在通过 Cloudflare Edge 请求 NORAD ${catnr} 最新星历…`;
  try {
    const resp = await fetch(`/api/tle?catnr=${encodeURIComponent(catnr)}`);
    const data = await resp.json();
    if (!data.ok) throw new Error(data.error || "获取 TLE 失败");

    state.activeCatnr = Number(data.catnr) || catnr;
    const rawTle = `${data.name}\n${data.line1}\n${data.line2}`;
    els.tleTextarea.value = rawTle;
    if (els.customCatnrInput) els.customCatnrInput.value = String(state.activeCatnr);
    if (els.liveTleSelect) els.liveTleSelect.value = String(state.activeCatnr);
    applyTleFromTextarea(
      data.source === "celestrak-live"
        ? `CelesTrak 实时星历 (${data.colo}${data.cacheHit ? " · 边缘缓存命中" : ""})`
        : "内置参考星历兜底"
    );
    syncUrlWithState();
  } catch (err) {
    const localSat = LIVE_TLE_SATELLITES.find(s => s.catnr === Number(catnr));
    if (localSat) {
      state.activeCatnr = localSat.catnr;
      els.tleTextarea.value = `${localSat.name}\n${localSat.line1}\n${localSat.line2}`;
      applyTleFromTextarea("本地内置参考星历");
    } else {
      els.tleStatusOutput.textContent = `拉取失败：${err.message}`;
    }
  }
}

function applyTleFromTextarea(sourceLabel = "手动输入 TLE") {
  els.tleStatusOutput.classList.remove("hidden");
  try {
    state.epochUtcMs = Date.now();
    state.simElapsedSec = 0;
    const nowDate = new Date(state.epochUtcMs);
    const prop = propagateTLEToState(els.tleTextarea.value, nowDate);

    state.sourceMode = "tle";
    state.activeTleRaw = els.tleTextarea.value;
    state.activeTleName = prop.satName;
    state.tleMeanElements = prop.meanElements;
    if (prop.noradId) state.activeCatnr = Number(prop.noradId) || state.activeCatnr;
    if (state.maneuverDemoActive) setManeuverDemoMode(false);
    state.highlightedCpa = null;
    state.lambertPlan = null;
    els.lambertResultBox?.classList.add("hidden");
    els.clearLambertBtn?.classList.add("hidden");
    highlightActivePreset("");
    renderTleQuickChips();
    refreshLambertTargetOptions();
    setModeUI("altitudes");

    // Use stable Brouwer mean elements for orbit shape so J2 short-period terms don't jitter inputs
    state.perigeeAltKm = prop.meanElements.perigeeAltKm;
    state.apogeeAltKm = prop.meanElements.apogeeAltKm;
    state.semiMajorAxisKm = prop.meanElements.semiMajorAxisKm;
    state.eccentricity = prop.meanElements.eccentricity;
    state.inclinationDeg = prop.meanElements.inclinationDeg;
    state.raanDeg = prop.elements.raanDeg;
    state.argPerigeeDeg = prop.elements.argPerigeeDeg;
    state.trueAnomalyDeg = prop.elements.trueAnomalyDeg;
    state.targetInclinationDeg = prop.meanElements.inclinationDeg;

    recomputeAll({ commitValues: true, recomputePasses: true, overrideStateVec: prop });
    syncInputsFromState();
    if (webglCtrl) webglCtrl.resetCamera(state.orbitResult, state.showTransfer3d);

    const ageDays = Math.abs(prop.epochAgeHours || 0) / 24;
    const staleWarn =
      ageDays > 7
        ? ` | [历元预警] 偏离仿真时刻 ${fmt(ageDays, 1)} 天（建议点击「同步」获取最新星历减小阻力外推偏差）`
        : "";
    els.tleStatusOutput.classList.toggle("tle-age-warn", ageDays > 7);

    els.tleStatusOutput.textContent =
      `[全链路 SGP4 锁定: ${prop.satName}] 来源: ${sourceLabel} | ` +
      `历元: ${prop.epochIso.slice(0, 16).replace("T", " ")} UTC | ` +
      `Brouwer 平均高度: ${fmt(prop.meanElements.perigeeAltKm, 1)} × ${fmt(prop.meanElements.apogeeAltKm, 1)} km ` +
      `(瞬时密切: ${fmt(prop.elements.perigeeAltKm, 1)} × ${fmt(prop.elements.apogeeAltKm, 1)} km)` +
      staleWarn;
  } catch (err) {
    els.tleStatusOutput.classList.remove("tle-age-warn");
    els.tleStatusOutput.textContent = `TLE 解析失败：${err.message}`;
  }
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

  if (document.activeElement !== els.minElevation) {
    els.minElevation.value = Math.round(state.minElevationDeg);
  }
  els.minElevationRange.value = state.minElevationDeg;

  if (document.activeElement !== els.targetAlt) {
    els.targetAlt.value = Math.round(state.targetAltKm);
  }
  els.targetAltRange.value = valueToLogSlider(state.targetAltKm, ALT_LOG_MIN, ALT_LOG_MAX);

  if (document.activeElement !== els.targetInclination) {
    els.targetInclination.value = fmt(state.targetInclinationDeg, 1);
  }
  els.targetInclinationRange.value = state.targetInclinationDeg;

  els.ispSelect.value = String(state.ispSec);
  if (document.activeElement !== els.spacecraftMass) {
    els.spacecraftMass.value = Math.round(state.spacecraftMassKg);
  }
  if (document.activeElement !== els.thrustMN) {
    els.thrustMN.value = Math.round(state.thrustMN);
  }
  updateElectricParamsVisibility();
  els.showTransferToggle.checked = state.showTransfer3d;
  els.walkerSelect.value = state.walkerId;
}

function bindLinearInput(numEl, rangeEl, key, { min = 0, max = 360, digits = 1, recomputePasses = false, detachTle = true } = {}) {
  rangeEl.addEventListener("input", e => {
    const parsed = Number(e.target.value);
    if (!Number.isFinite(parsed)) return;
    if (detachTle) detachManualModeFromTle();
    state[key] = parsed;
    numEl.value = digits === 0 ? Math.round(parsed) : fmt(parsed, digits);
    recomputeAll({ commitValues: true, recomputePasses });
  });

  rangeEl.addEventListener("change", () => syncUrlWithState());

  numEl.addEventListener("input", e => {
    const raw = e.target.value.trim();
    if (raw === "" || raw === "-" || raw === ".") return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) return;
    if (detachTle) detachManualModeFromTle();
    state[key] = parsed;
    rangeEl.value = parsed;
    recomputeAll({ commitValues: false, recomputePasses });
  });

  const commitNumber = () => {
    const parsed = Number(numEl.value);
    if (Number.isFinite(parsed)) {
      state[key] = Math.min(max, Math.max(min, parsed));
    }
    recomputeAll({ commitValues: true, recomputePasses: true });
    syncInputsFromState();
    syncUrlWithState();
  };
  numEl.addEventListener("change", commitNumber);
  numEl.addEventListener("blur", commitNumber);
}

function bindLogInput(numEl, rangeEl, key, { minVal, maxVal, hardMin = 80, digits = 0, detachTle = true }) {
  rangeEl.addEventListener("input", e => {
    const val = logSliderToValue(e.target.value, minVal, maxVal);
    if (detachTle) detachManualModeFromTle();
    state[key] = digits === 0 ? Math.round(val) : Number(val.toFixed(digits));
    if (key === "perigeeAltKm" && state.perigeeAltKm > state.apogeeAltKm) {
      state.apogeeAltKm = state.perigeeAltKm;
    } else if (key === "apogeeAltKm" && state.apogeeAltKm < state.perigeeAltKm) {
      state.perigeeAltKm = state.apogeeAltKm;
    }
    recomputeAll({ commitValues: true, recomputePasses: false });
    syncInputsFromState();
  });

  rangeEl.addEventListener("change", () => {
    recomputePassesAndRender();
    syncUrlWithState();
  });

  numEl.addEventListener("input", e => {
    const raw = e.target.value.trim();
    if (raw === "") return;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < hardMin || parsed > maxVal) return;
    if (detachTle) detachManualModeFromTle();
    state[key] = parsed;
    rangeEl.value = valueToLogSlider(parsed, minVal, maxVal);
    recomputeAll({ commitValues: false, recomputePasses: false });
  });

  const commitNumber = () => {
    const parsed = Number(numEl.value);
    if (Number.isFinite(parsed)) {
      state[key] = Math.min(maxVal, Math.max(hardMin, parsed));
    }
    recomputeAll({ commitValues: true, recomputePasses: true });
    syncInputsFromState();
    syncUrlWithState();
  };
  numEl.addEventListener("change", commitNumber);
  numEl.addEventListener("blur", commitNumber);
}

// Complete URL State Serialization & Engineering Snapshot Codec (delegated to `modules/url-snapshot.js`)
function buildShareUrl() {
  return buildShareUrlFromState(state, getActiveStation());
}

function syncUrlWithState() {
  try {
    window.history.replaceState(null, "", buildShareUrl());
  } catch {
    // Ignore history errors in restricted contexts
  }
}

function loadStateFromUrl() {
  const p = new URLSearchParams(window.location.search);
  if (p.get("theme") === "paper") {
    applyThemeUI("paper");
  }
  if (p.has("fx")) {
    applyFxModeUI(p.get("fx"));
  }
  if (p.has("hide")) {
    const hideSet = new Set((p.get("hide") || "").split(",").map(s => s.trim()).filter(Boolean));
    const nextVis = {};
    for (const c of WORKSPACE_CARDS) {
      nextVis[c.id] = !hideSet.has(c.id);
    }
    state.visibleCards = normalizeCardVisibility(nextVis);
    syncCardVisibilityUI();
  }

  if (
    !p.has("hp") &&
    !p.has("ha") &&
    !p.has("a") &&
    !p.has("inc") &&
    !p.has("preset") &&
    !p.has("catnr")
  ) {
    return false;
  }

  const readNum = (key, fallback) => {
    if (!p.has(key)) return fallback;
    const n = Number(p.get(key));
    return Number.isFinite(n) ? n : fallback;
  };

  if (p.get("st_on") === "0") {
    state.stationEnabled = false;
  } else if (p.get("st_on") === "1") {
    state.stationEnabled = true;
  }

  if (p.has("sta")) {
    const sta = p.get("sta");
    if (sta === "custom" || (!GROUND_STATIONS.some(s => s.id === sta) && p.has("clat") && p.has("clon"))) {
      state.stationId = "custom";
      state.customStation.latDeg = readNum("clat", state.customStation.latDeg);
      state.customStation.lonDeg = readNum("clon", state.customStation.lonDeg);
      refreshStationSelectOptions();
    } else if (GROUND_STATIONS.some(s => s.id === sta) || state.userStations.some(u => u.id === sta)) {
      state.stationId = sta;
      refreshStationSelectOptions();
    }
  }

  state.minElevationDeg = readNum("el", state.minElevationDeg);
  state.ispSec = readNum("isp", state.ispSec);
  if (p.has("wk") && WALKER_PRESETS.some(w => w.id === p.get("wk"))) {
    state.walkerId = p.get("wk");
  }
  if (p.get("wx") === "quiet" || p.get("wx") === "storm") {
    applySpaceWeatherUI(p.get("wx"), { recompute: false });
  }

  if (p.get("src") === "tle" && p.has("catnr")) {
    const catnr = readNum("catnr", 25544);
    state.targetAltKm = readNum("target", state.targetAltKm);
    state.targetInclinationDeg = readNum("tinc", state.targetInclinationDeg);
    syncInputsFromState();
    fetchLiveTleByCatnr(catnr);
    return true;
  }

  if (p.has("preset")) {
    const found = PRESET_ORBITS.find(item => item.id === p.get("preset"));
    if (found) {
      applyPreset(found);
      return true;
    }
  }

  highlightActivePreset("");
  setModeUI(p.get("mode") === "kepler" ? "kepler" : "altitudes");

  state.perigeeAltKm = readNum("hp", state.perigeeAltKm);
  state.apogeeAltKm = readNum("ha", state.apogeeAltKm);
  state.semiMajorAxisKm = readNum("a", state.semiMajorAxisKm);
  state.eccentricity = readNum("e", state.eccentricity);
  state.inclinationDeg = readNum("inc", state.inclinationDeg);
  state.raanDeg = readNum("raan", state.raanDeg);
  state.argPerigeeDeg = readNum("argp", state.argPerigeeDeg);
  state.trueAnomalyDeg = readNum("nu", state.trueAnomalyDeg);
  state.targetAltKm = readNum("target", state.targetAltKm);
  state.targetInclinationDeg = readNum("tinc", state.inclinationDeg);

  els.presetDesc.textContent = "当前展示来自 URL 分享链接的自定义轨道与测控状态。";
  recomputeAll({ commitValues: true, recomputePasses: true });
  syncInputsFromState();
  return true;
}

async function copyShareUrl() {
  const shareUrl = buildShareUrl();
  syncUrlWithState();
  els.exportDropdown.classList.add("hidden");
  try {
    await navigator.clipboard.writeText(shareUrl);
    if (els.exportMenuLabel) els.exportMenuLabel.textContent = "已复制链接";
    els.exportMenuBtn.classList.add("copied");
  } catch {
    window.prompt("复制以下轨道参数分享链接：", shareUrl);
  }
  setTimeout(() => {
    if (els.exportMenuLabel) els.exportMenuLabel.textContent = "导出与分享";
    els.exportMenuBtn.classList.remove("copied");
  }, 2000);
}

function buildEngineeringSnapshot() {
  return buildEngineeringSnapshotFromState(state);
}

async function shareCloudSnapshot() {
  els.exportDropdown.classList.add("hidden");
  if (els.exportMenuLabel) els.exportMenuLabel.textContent = "写入 KV…";
  try {
    const resp = await fetch("/api/share", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ snapshot: buildEngineeringSnapshot() })
    });
    const data = await resp.json();
    if (!data.ok || !data.shortUrl) throw new Error(data.error || "生成短链失败");

    try {
      window.history.replaceState(null, "", `/?s=${encodeURIComponent(data.id)}`);
    } catch {
      // Ignore history error
    }
    try {
      await navigator.clipboard.writeText(data.shortUrl);
      if (els.exportMenuLabel) els.exportMenuLabel.textContent = "短链已复制";
      els.exportMenuBtn.classList.add("copied");
    } catch {
      window.prompt("复制以下 Cloudflare KV 工程短链（含完整 TLE 与副星状态）：", data.shortUrl);
    }
  } catch (err) {
    window.alert(`生成云端短链失败：${err.message}`);
  } finally {
    setTimeout(() => {
      if (els.exportMenuLabel) els.exportMenuLabel.textContent = "导出与分享";
      els.exportMenuBtn.classList.remove("copied");
    }, 2400);
  }
}

async function hydrateCloudSnapshotIfPresent() {
  const code = new URLSearchParams(window.location.search).get("s");
  if (!code) return false;
  try {
    const resp = await fetch(`/api/share?id=${encodeURIComponent(code)}`);
    const data = await resp.json();
    if (!data.ok || !data.snapshot) return false;
    const snap = data.snapshot;

    if (snap.theme) applyThemeUI(snap.theme);
    if (snap.fxMode) applyFxModeUI(snap.fxMode);
    if (snap.layoutMode === "hud" || snap.layoutMode === "split") applyLayoutModeUI(snap.layoutMode);
    if (snap.visibleCards && typeof snap.visibleCards === "object") {
      state.visibleCards = normalizeCardVisibility(snap.visibleCards);
      syncCardVisibilityUI();
    }
    if (snap.tzMode === "utc8" || snap.tzMode === "utc") state.tzMode = snap.tzMode;
    if (snap.spaceWeather === "quiet" || snap.spaceWeather === "nominal" || snap.spaceWeather === "storm") {
      applySpaceWeatherUI(snap.spaceWeather, { recompute: false });
    }
    if (typeof snap.showLvlhRibbon === "boolean") {
      state.showLvlhRibbon = snap.showLvlhRibbon;
      els.toggleLvlhBtn?.classList.toggle("active", state.showLvlhRibbon);
    }
    if (typeof snap.stationEnabled === "boolean") state.stationEnabled = snap.stationEnabled;
    if (Array.isArray(snap.userStations) && snap.userStations.length > 0) {
      state.userStations = snap.userStations.slice(0, 12);
      persistUserStations(state.userStations);
    }
    if (snap.customStation && typeof snap.customStation === "object") {
      state.customStation = { ...state.customStation, ...snap.customStation };
    }
    if (snap.stationId) {
      state.stationId = snap.stationId;
      refreshStationSelectOptions();
    }
    if (Array.isArray(snap.networkStationIds)) {
      state.networkStationIds = snap.networkStationIds.slice(0, 14);
      renderNetworkStationChips();
    }
    if (Number.isFinite(snap.rfFreqMhz)) {
      state.rfFreqMhz = snap.rfFreqMhz;
      if (els.rfBandSelect) els.rfBandSelect.value = String(state.rfFreqMhz);
    }
    if (snap.cameraFrame === "eci" || snap.cameraFrame === "ecef" || snap.cameraFrame === "chase") {
      applyCameraFrameUI(snap.cameraFrame);
    }
    syncStationToggleButtonsUI();
    if (Number.isFinite(snap.minElevationDeg)) state.minElevationDeg = snap.minElevationDeg;
    if (Number.isFinite(snap.ispSec)) state.ispSec = snap.ispSec;
    if (Number.isFinite(snap.spacecraftMassKg)) state.spacecraftMassKg = snap.spacecraftMassKg;
    if (Number.isFinite(snap.thrustMN)) state.thrustMN = snap.thrustMN;
    if (Number.isFinite(snap.targetAltKm)) state.targetAltKm = snap.targetAltKm;
    if (Number.isFinite(snap.targetInclinationDeg)) state.targetInclinationDeg = snap.targetInclinationDeg;
    if (snap.walkerId) state.walkerId = snap.walkerId;
    if (Array.isArray(snap.customSecondarySats)) {
      state.customSecondarySats = snap.customSecondarySats.slice(0, 8);
    }
    if (Array.isArray(snap.secondarySatIds)) {
      state.secondarySatIds = snap.secondarySatIds.slice(0, 6);
      renderMultiSatChips();
    }
    if (typeof snap.showSwathCorridor2d === "boolean") {
      state.showSwathCorridor2d = snap.showSwathCorridor2d;
      els.toggleSwathBtn?.classList.toggle("active", state.showSwathCorridor2d);
    }
    if (Number.isFinite(snap.epochUtcMs)) state.epochUtcMs = snap.epochUtcMs;
    if (Number.isFinite(snap.simElapsedSec)) state.simElapsedSec = snap.simElapsedSec;

    if (snap.sourceMode === "tle" && snap.activeTleRaw) {
      setSourceTabUI("tle");
      els.tleTextarea.value = snap.activeTleRaw;
      const keepEpoch = state.epochUtcMs;
      const keepElapsed = state.simElapsedSec;
      applyTleFromTextarea("Cloudflare KV 云端工程快照");
      state.epochUtcMs = keepEpoch;
      state.simElapsedSec = keepElapsed;
      stepOrSeekSimDelta(0, { refreshTrack: true, recomputePasses: true });
      return true;
    }

    setSourceTabUI("preset");
    setModeUI(snap.mode === "kepler" ? "kepler" : "altitudes");
    highlightActivePreset(snap.activePresetId || "");
    for (const k of [
      "perigeeAltKm",
      "apogeeAltKm",
      "semiMajorAxisKm",
      "eccentricity",
      "inclinationDeg",
      "raanDeg",
      "argPerigeeDeg",
      "trueAnomalyDeg"
    ]) {
      if (Number.isFinite(snap[k])) state[k] = snap[k];
    }
    els.presetDesc.textContent = "已从 Cloudflare KV 云端工程短链恢复完整任务快照。";
    recomputeAll({ commitValues: true, recomputePasses: true });
    syncInputsFromState();
    if (webglCtrl) webglCtrl.resetCamera(state.orbitResult, state.showTransfer3d);
    return true;
  } catch {
    return false;
  }
}

function exportEphemerisCSVFile() {
  els.exportDropdown.classList.add("hidden");
  exportEphemerisCSV({ state, simMs: getSimUtcMs() });
}

function exportCCSDSOemFile() {
  els.exportDropdown.classList.add("hidden");
  exportCCSDSOem({ state, simMs: getSimUtcMs() });
}

function exportPassCalendarIcsFile() {
  els.exportDropdown.classList.add("hidden");
  if (!state.passes.length) recomputePassesAndRender();
  exportPassCalendarIcs({ state, station: getActiveStation() });
}

function exportSnapshotPNG() {
  if (!state.orbitResult) return;
  els.exportDropdown.classList.add("hidden");
  renderActive3DView();
  drawGroundTrackMap();
  drawOrbitProfileChart();
  drawSkyplotView();
  const src3d = state.renderEngine === "webgl" && webglCtrl ? els.orbitWebglCanvas : els.orbit3dCanvas;
  exportCompositeSnapshotPNG({
    state,
    simClockText: formatClockFull(getSimUtcMs()),
    src3dCanvas: src3d,
    groundTrackCanvas: els.groundTrackCanvas,
    orbitProfileCanvas: els.orbitProfileCanvas,
    skyplotCanvas: els.skyplotCanvas
  });
}

function exportAcademicSvgFile() {
  if (!state.orbitResult) return;
  els.exportDropdown.classList.add("hidden");
  exportAcademicVectorSVG({ state, station: state.stationEnabled ? getActiveStation() : null });
}

function setupControls() {
  // Workbench tabs
  [els.wbTabOrbitBtn, els.wbTabStationBtn, els.wbTabManeuverBtn].forEach(btn => {
    btn.addEventListener("click", () => setWorkbenchTab(btn.dataset.wb));
  });

  // Theme, Layout Mode, Drawers & Timezone toggles
  els.themeToggleBtn.addEventListener("click", () => {
    applyThemeUI(state.theme === "dark" ? "paper" : "dark");
    syncUrlWithState();
  });

  els.fxModeBtn?.addEventListener("click", () => {
    applyFxModeUI(state.fxMode === "liquid" ? "minimal" : "liquid");
    syncUrlWithState();
  });

  els.layoutModeBtn?.addEventListener("click", () => {
    applyLayoutModeUI(state.layoutMode === "hud" ? "split" : "hud");
  });

  els.toggleLeftDrawerBtn?.addEventListener("click", () => {
    state.leftDrawerCollapsed = !state.leftDrawerCollapsed;
    document.body.classList.toggle("left-collapsed", state.leftDrawerCollapsed);
    els.toggleLeftDrawerBtn.setAttribute("aria-expanded", String(!state.leftDrawerCollapsed));
    if (els.leftDrawerChevron) els.leftDrawerChevron.textContent = state.leftDrawerCollapsed ? "›" : "‹";
    if (!state.leftDrawerCollapsed && state.orbitResult) {
      if (document.activeElement !== els.trueAnomaly) els.trueAnomaly.value = fmt(state.trueAnomalyDeg, 1);
      els.trueAnomalyRange.value = state.trueAnomalyDeg;
      updateTelemetryUI(state.orbitResult);
    }
    markDirty({ all: true });
  });

  els.pipSizeBtn?.addEventListener("click", () => {
    state.pipExpanded = !state.pipExpanded;
    state.pipMinimized = false;
    els.vizCard2d?.classList.toggle("pip-expanded", state.pipExpanded);
    document.body.classList.toggle("pip-wide", state.pipExpanded);
    els.vizCard2d?.classList.remove("pip-minimized");
    els.pipSizeBtn.textContent = state.pipExpanded ? "还原" : "放大";
    if (els.pipCollapseBtn) els.pipCollapseBtn.textContent = "收起";
    markDirty({ map2d: true });
    setTimeout(() => drawGroundTrackMap(), 260);
  });

  els.pipCollapseBtn?.addEventListener("click", () => {
    state.pipMinimized = !state.pipMinimized;
    els.vizCard2d?.classList.toggle("pip-minimized", state.pipMinimized);
    if (state.pipMinimized) document.body.classList.remove("pip-wide");
    else document.body.classList.toggle("pip-wide", state.pipExpanded);
    els.pipCollapseBtn.textContent = state.pipMinimized ? "展开" : "收起";
    if (!state.pipMinimized) {
      markDirty({ map2d: true });
      drawGroundTrackMap();
    }
  });

  els.toggleAnalysisDrawerBtn?.addEventListener("click", () => {
    state.analysisDrawerOpen = !state.analysisDrawerOpen;
    els.analysisDrawerBody?.classList.toggle("hud-collapsed", !state.analysisDrawerOpen);
    document.body.classList.toggle("analysis-open", state.analysisDrawerOpen);
    els.toggleAnalysisDrawerBtn.setAttribute("aria-expanded", String(state.analysisDrawerOpen));
    if (els.analysisDrawerLabel) {
      els.analysisDrawerLabel.textContent = state.analysisDrawerOpen ? "▼ 收起分析舱" : "▲ 展开分析舱";
    }
    if (state.analysisDrawerOpen) {
      if (state.orbitResult) updateTelemetryUI(state.orbitResult);
      markDirty({ profile: true, skyplot: true });
      requestAnimationFrame(() => {
        drawOrbitProfileChart();
        drawSkyplotView();
      });
    }
  });

  els.utcClockBadge.addEventListener("click", () => {
    state.tzMode = state.tzMode === "utc" ? "utc8" : "utc";
    localStorage.setItem("orbit_tz", state.tzMode);
    syncEpochPickerInput();
    renderPassTable(getActiveStation());
    if (state.orbitResult) updateTelemetryUI(state.orbitResult);
  });

  // 3D Physical Layer Quick-Toggle Pills
  const bindLayerToggle = (btn, stateKey) => {
    if (!btn) return;
    btn.classList.toggle("active", Boolean(state[stateKey]));
    btn.addEventListener("click", () => {
      state[stateKey] = !state[stateKey];
      btn.classList.toggle("active", state[stateKey]);
      markDirty({ view3d: true });
      renderActive3DView();
    });
  };
  bindLayerToggle(els.toggleTrailBtn, "showMotionTrail");
  bindLayerToggle(els.toggleUmbraBtn, "showUmbraCone");
  bindLayerToggle(els.toggleStationConeBtn, "showStationCone");
  bindLayerToggle(els.toggleGizmosBtn, "showAngleGizmos");

  els.toggleLvlhBtn?.addEventListener("click", () => {
    state.showLvlhRibbon = !state.showLvlhRibbon;
    els.toggleLvlhBtn.classList.toggle("active", state.showLvlhRibbon);
    if (state.showLvlhRibbon && state.secondarySatIds.length === 0) {
      const autoSat =
        LIVE_TLE_SATELLITES.find(s => Number(s.catnr) !== Number(state.activeCatnr)) || LIVE_TLE_SATELLITES[0];
      if (autoSat) {
        state.secondarySatIds.push(autoSat.id);
        renderMultiSatChips();
      }
    }
    lvlhCacheSig = "";
    if (state.orbitResult) {
      updateEnvironmentAtSimTime(state.orbitResult);
      updateTelemetryUI(state.orbitResult);
    }
    markDirty({ view3d: true, map2d: true });
    renderActive3DView();
    syncUrlWithState();
  });

  // Mobile & Tablet Sticky Frosted Bottom-Sheet Switcher (`<= 1180px`)
  els.mobileSheetTabs?.addEventListener("click", e => {
    const btn = e.target.closest("[data-msheet]");
    if (!btn) return;
    const sheet = btn.dataset.msheet;
    state.mobileSheet = sheet;
    document.body.dataset.msheet = sheet;
    els.mobileSheetTabs.querySelectorAll("[data-msheet]").forEach(b => {
      b.classList.toggle("active", b.dataset.msheet === sheet);
    });
    markDirty({ all: true });
    requestAnimationFrame(() => {
      if (sheet === "map") drawGroundTrackMap();
      if (sheet === "telemetry") {
        if (state.orbitResult) updateTelemetryUI(state.orbitResult);
        drawOrbitProfileChart();
        drawSkyplotView();
      }
    });
  });

  // Ground Station Master ON/OFF & 2D Map Quick Layer Toggles
  syncStationToggleButtonsUI();
  els.toggleStationMasterBtn?.addEventListener("click", () => {
    setStationEnabledUI(!state.stationEnabled);
  });
  els.enableStationBannerBtn?.addEventListener("click", () => {
    setStationEnabledUI(true);
  });
  els.toggleStationQuickBtn?.addEventListener("click", () => {
    setStationEnabledUI(!state.stationEnabled);
  });
  els.toggleFootprintBtn?.addEventListener("click", () => {
    state.showFootprint2d = !state.showFootprint2d;
    els.toggleFootprintBtn.classList.toggle("active", state.showFootprint2d);
    markDirty({ map2d: true });
    drawGroundTrackMap();
  });
  els.toggleSwathBtn?.addEventListener("click", () => {
    state.showSwathCorridor2d = !state.showSwathCorridor2d;
    els.toggleSwathBtn.classList.toggle("active", state.showSwathCorridor2d);
    markDirty({ map2d: true });
    drawGroundTrackMap();
  });

  // A/B Orbit Baseline Lock Toggle
  els.lockBaselineBtn?.addEventListener("click", () => {
    if (state.baselineOrbit) {
      state.baselineOrbit = null;
      els.lockBaselineBtn.classList.remove("active");
      if (els.lockBaselineLabel) els.lockBaselineLabel.textContent = "锁定基准 A";
    } else if (state.orbitResult) {
      const label =
        state.sourceMode === "tle" && state.activeTleName
          ? state.activeTleName.slice(0, 12)
          : `${Math.round(state.orbitResult.elements.perigeeAltKm)}×${Math.round(
              state.orbitResult.elements.apogeeAltKm
            )}km`;
      state.baselineOrbit = {
        label,
        orbitResult: structuredClone(state.orbitResult),
        groundTrack: state.groundTrack.slice()
      };
      els.lockBaselineBtn.classList.add("active");
      if (els.lockBaselineLabel) els.lockBaselineLabel.textContent = "解除基准 A";
    }
    if (state.orbitResult) updateTelemetryUI(state.orbitResult);
    markDirty({ map2d: true });
    drawGroundTrackMap();
  });

  // Custom Station Precise Editor Save & Delete
  els.saveCustomStationBtn?.addEventListener("click", () => {
    const rawName = (els.customStName?.value || "").trim() || "自建测控站";
    const lat = Math.max(-89.5, Math.min(89.5, Number(els.customStLat?.value) || 0));
    const lon = Math.max(-180, Math.min(180, Number(els.customStLon?.value) || 0));
    const alt = Math.max(0, Math.min(12, Number(els.customStAlt?.value) || 0));

    const existingIdx = state.userStations.findIndex(
      u => u.id === state.stationId || u.name.toLowerCase() === rawName.toLowerCase()
    );
    let targetId;
    if (existingIdx >= 0) {
      targetId = state.userStations[existingIdx].id;
      state.userStations[existingIdx] = { id: targetId, name: rawName.slice(0, 18), latDeg: lat, lonDeg: lon, altKm: alt };
    } else {
      targetId = `usr-${Date.now().toString(36).slice(-5)}`;
      state.userStations.push({ id: targetId, name: rawName.slice(0, 18), latDeg: lat, lonDeg: lon, altKm: alt });
      if (state.userStations.length > 12) state.userStations.shift();
    }
    persistUserStations(state.userStations);
    state.stationId = targetId;
    state.stationEnabled = true;
    localStorage.setItem("orbit_station_enabled", "1");
    syncStationToggleButtonsUI();
    refreshStationSelectOptions();
    recomputeAll({ commitValues: false, recomputePasses: true });
    syncUrlWithState();
  });

  els.deleteCustomStationBtn?.addEventListener("click", () => {
    const idx = state.userStations.findIndex(u => u.id === state.stationId);
    if (idx < 0) return;
    const removedId = state.userStations[idx].id;
    state.userStations.splice(idx, 1);
    state.networkStationIds = state.networkStationIds.filter(id => id !== removedId);
    persistUserStations(state.userStations);
    state.stationId = GROUND_STATIONS[0].id;
    refreshStationSelectOptions();
    recomputeAll({ commitValues: false, recomputePasses: true });
    syncUrlWithState();
  });

  // RF Carrier Frequency Band & Multi-Station TT&C Network Controls
  els.rfBandSelect?.addEventListener("change", e => {
    state.rfFreqMhz = Number(e.target.value) || 2250;
    if (state.orbitResult) {
      updateEnvironmentAtSimTime(state.orbitResult);
      enrichCurrentOrbitProfile();
      renderPassTable(getActiveStation());
      updateTelemetryUI(state.orbitResult);
      markDirty({ profile: true });
      drawOrbitProfileChart();
    }
  });

  els.networkStationChips?.addEventListener("click", e => {
    const btn = e.target.closest("[data-net-sta]");
    if (!btn) return;
    const id = btn.dataset.netSta;
    if (id === state.stationId) return; // primary station is always in active set when enabled
    const idx = state.networkStationIds.indexOf(id);
    if (idx >= 0) state.networkStationIds.splice(idx, 1);
    else state.networkStationIds.push(id);
    renderNetworkStationChips();
    if (state.orbitResult) {
      updateEnvironmentAtSimTime(state.orbitResult);
      recomputePassesAndRender();
      updateTelemetryUI(state.orbitResult);
      markDirty({ all: true });
    }
  });

  els.selectAllNetStationsBtn?.addEventListener("click", () => {
    state.networkStationIds = getAllSelectableStations()
      .map(s => s.id)
      .filter(id => id !== state.stationId);
    renderNetworkStationChips();
    if (state.orbitResult) {
      updateEnvironmentAtSimTime(state.orbitResult);
      recomputePassesAndRender();
      updateTelemetryUI(state.orbitResult);
      markDirty({ all: true });
    }
  });

  els.clearNetStationsBtn?.addEventListener("click", () => {
    state.networkStationIds = [];
    renderNetworkStationChips();
    if (state.orbitResult) {
      updateEnvironmentAtSimTime(state.orbitResult);
      recomputePassesAndRender();
      updateTelemetryUI(state.orbitResult);
      markDirty({ all: true });
    }
  });

  // 3D Camera Frame Selector & Fullscreen Toggle
  els.cameraFrameSelect?.addEventListener("change", e => {
    applyCameraFrameUI(e.target.value);
    renderActive3DView();
  });

  els.fullscreen3dBtn?.addEventListener("click", () => {
    const card = els.vizCard3d;
    if (!card) return;
    if (!document.fullscreenElement) {
      card.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });
  document.addEventListener("fullscreenchange", () => {
    if (els.fullscreen3dLabel) {
      els.fullscreen3dLabel.textContent = document.fullscreenElement === els.vizCard3d ? "退出" : "全屏";
    }
    markDirty({ all: true });
  });

  // Mission Timeline Transport, Scrubber & Arbitrary Epoch Picker
  els.stepBack15Btn?.addEventListener("click", () => {
    stepOrSeekSimDelta(-900, { refreshTrack: true });
  });
  els.stepFwd15Btn?.addEventListener("click", () => {
    stepOrSeekSimDelta(900, { refreshTrack: true });
  });
  els.resetTimelineBtn?.addEventListener("click", () => {
    seekSimulationToElapsedSec(0, { refreshTrack: true });
  });
  els.jumpNextPassBtn?.addEventListener("click", () => {
    if (!state.passes.length) recomputePassesAndRender();
    if (!state.passes.length) return;
    const nowSim = getSimUtcMs();
    const upcomingIdx = state.passes.findIndex(p => p.tcaUtcMs > nowSim + 5000);
    const targetIdx = upcomingIdx >= 0 ? upcomingIdx : 0;
    state.selectedPassIndex = targetIdx;
    const targetPass = state.passes[targetIdx];
    seekSimulationToElapsedSec((targetPass.tcaUtcMs - state.epochUtcMs) / 1000, { refreshTrack: true });
    renderPassTable(getActiveStation());
    drawSkyplotView();
  });

  els.timelineScrubber?.addEventListener("input", e => {
    if (!state.orbitResult) return;
    state.scrubbingTimeline = true;
    const orbitFrac = Number(e.target.value) || 0;
    const targetSec = orbitFrac * state.orbitResult.kinematics.periodSec;
    seekSimulationToElapsedSec(targetSec, { refreshTrack: false });
  });
  els.timelineScrubber?.addEventListener("change", () => {
    state.scrubbingTimeline = false;
    stepOrSeekSimDelta(0, { refreshTrack: true });
  });

  els.applyEpochBtn?.addEventListener("click", () => {
    const raw = (els.epochPickerInput?.value || "").trim();
    if (!raw) return;
    const isoUtc = raw.length === 16 ? `${raw}:00Z` : `${raw}Z`;
    let parsedMs = Date.parse(isoUtc);
    if (!Number.isFinite(parsedMs)) return;
    if (state.tzMode === "utc8") parsedMs -= 8 * 3600000;
    const deltaSec = (parsedMs - getSimUtcMs()) / 1000;
    stepOrSeekSimDelta(deltaSec, { refreshTrack: false });
    state.epochUtcMs = parsedMs;
    state.simElapsedSec = 0;
    recomputeAll({ commitValues: false, recomputePasses: true });
  });

  // Pass Table Row Click -> Instant Jump to Pass TCA & Highlight on Polar Skyplot (or re-enable station)
  els.passTableBody?.addEventListener("click", e => {
    if (e.target.closest("[data-enable-station]")) {
      setStationEnabledUI(true);
      return;
    }
    const row = e.target.closest("[data-pass-idx]");
    if (!row) return;
    const idx = Number(row.dataset.passIdx);
    const targetPass = state.passes[idx];
    if (!targetPass) return;
    state.selectedPassIndex = idx;
    seekSimulationToElapsedSec((targetPass.tcaUtcMs - state.epochUtcMs) / 1000, { refreshTrack: true });
    renderPassTable(getActiveStation());
    markDirty({ skyplot: true });
    drawSkyplotView();
  });

  // Floating Export Dropdown
  els.exportMenuBtn.addEventListener("click", e => {
    e.stopPropagation();
    const open = els.exportDropdown.classList.toggle("hidden");
    els.exportMenuBtn.setAttribute("aria-expanded", String(!open));
  });
  document.addEventListener("click", e => {
    if (!els.exportMenuWrap.contains(e.target)) {
      els.exportDropdown.classList.add("hidden");
      els.exportMenuBtn.setAttribute("aria-expanded", "false");
    }
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      els.exportDropdown.classList.add("hidden");
      setPickStationMode(false);
    }
  });

  els.shareCloudBtn?.addEventListener("click", shareCloudSnapshot);
  els.shareUrlBtn.addEventListener("click", copyShareUrl);
  els.exportCsvBtn.addEventListener("click", exportEphemerisCSVFile);
  els.exportOemBtn.addEventListener("click", exportCCSDSOemFile);
  els.exportIcsBtn.addEventListener("click", exportPassCalendarIcsFile);
  els.exportPngBtn.addEventListener("click", exportSnapshotPNG);
  els.exportSvgBtn?.addEventListener("click", exportAcademicSvgFile);

  // Global Satellite Bilingual Fuzzy Search (Cloudflare KV + local fallback + 1-click Add to Multi-Sat ISL!)
  let searchTimer = null;
  let latestSearchHits = [];
  const renderSearchHits = (hits, sourceTag = "") => {
    latestSearchHits = hits || [];
    if (!els.satSearchResults) return;
    if (!latestSearchHits.length) {
      els.satSearchResults.innerHTML = `<div class="hint" style="padding:6px 8px;">未匹配到在轨目标，可尝试输入 NORAD 编号或粘贴 TLE</div>`;
      els.satSearchResults.classList.remove("hidden");
      return;
    }
    els.satSearchResults.innerHTML = latestSearchHits
      .map(
        (sat, idx) => `
        <div class="search-result-row">
          <button type="button" class="search-result-btn" data-hit-idx="${idx}" role="option" title="点击将该卫星设为主追踪星">
            <span>${sat.name}</span>
            <small>#${sat.catnr}${sat.incDeg ? ` · ${sat.incDeg}°` : ""}${sourceTag}</small>
          </button>
          <button type="button" class="search-add-sec-btn" data-add-sec-idx="${idx}" title="将该卫星直接加入同屏副星对比与三维星间链路 (ISL)">
            +副星
          </button>
        </div>
      `
      )
      .join("");
    els.satSearchResults.classList.remove("hidden");
  };

  els.satSearchInput?.addEventListener("input", e => {
    const q = e.target.value.trim();
    if (searchTimer) clearTimeout(searchTimer);
    if (!q) {
      els.satSearchResults?.classList.add("hidden");
      return;
    }
    searchTimer = setTimeout(async () => {
      try {
        const resp = await fetch(`/api/satellites?q=${encodeURIComponent(q)}&limit=16`);
        const data = await resp.json();
        if (data.ok && Array.isArray(data.results)) {
          renderSearchHits(data.results, data.kvHit ? " · KV" : "");
          return;
        }
      } catch {
        // Offline local fallback
      }
      const ql = q.toLowerCase();
      const extra = Object.entries(BILINGUAL_SAT_KEYWORDS)
        .filter(([zh]) => ql.includes(zh) || zh.includes(ql))
        .flatMap(([, list]) => list);
      const localHits = LIVE_TLE_SATELLITES.filter(s => {
        const hay = `${s.catnr} ${s.name} ${(s.aliases || []).join(" ")}`.toLowerCase();
        return hay.includes(ql) || extra.some(tok => hay.includes(tok));
      });
      renderSearchHits(localHits, " · 本地");
    }, 200);
  });

  // 4-in-1 Omnibox Enter Key: Direct NORAD ID fetch (e.g. `25544`) OR top search candidate
  els.satSearchInput?.addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    const q = els.satSearchInput.value.trim();
    if (!q) return;
    e.preventDefault();
    if (/^\d{1,6}$/.test(q)) {
      els.satSearchResults?.classList.add("hidden");
      fetchLiveTleByCatnr(Number(q));
      return;
    }
    if (latestSearchHits.length > 0) {
      const top = latestSearchHits[0];
      els.satSearchResults?.classList.add("hidden");
      if (top.line1 && top.line2) {
        state.activeCatnr = Number(top.catnr) || state.activeCatnr;
        if (els.customCatnrInput) els.customCatnrInput.value = String(state.activeCatnr);
        els.tleTextarea.value = `${top.name}\n${top.line1}\n${top.line2}`;
        applyTleFromTextarea(`全球星历库检索 (#${top.catnr})`);
        syncUrlWithState();
      } else {
        fetchLiveTleByCatnr(top.catnr);
      }
    }
  });

  els.tleQuickChips?.addEventListener("click", e => {
    const btn = e.target.closest("[data-quick-catnr]");
    if (!btn) return;
    const catnr = Number(btn.dataset.quickCatnr);
    if (catnr > 0) fetchLiveTleByCatnr(catnr);
  });

  els.satSearchResults?.addEventListener("click", async e => {
    const addSecBtn = e.target.closest("[data-add-sec-idx]");
    if (addSecBtn) {
      const hit = latestSearchHits[Number(addSecBtn.dataset.addSecIdx)];
      if (!hit) return;
      let line1 = hit.line1;
      let line2 = hit.line2;
      if (!line1 || !line2) {
        try {
          const r = await fetch(`/api/tle?catnr=${encodeURIComponent(hit.catnr)}`);
          const d = await r.json();
          if (d.ok) {
            line1 = d.line1;
            line2 = d.line2;
          }
        } catch {
          // ignore
        }
      }
      if (!line1 || !line2) return;

      const curatedMatch = LIVE_TLE_SATELLITES.find(s => s.catnr === Number(hit.catnr));
      const secId = curatedMatch ? curatedMatch.id : `cat-${hit.catnr}`;
      if (!curatedMatch && !state.customSecondarySats.some(c => c.id === secId)) {
        const color = SEC_SAT_PALETTE[state.customSecondarySats.length % SEC_SAT_PALETTE.length];
        state.customSecondarySats.push({
          id: secId,
          catnr: Number(hit.catnr),
          name: hit.name,
          shortName: hit.name.split("·")[0].trim().slice(0, 10),
          color,
          line1,
          line2
        });
        if (state.customSecondarySats.length > 8) state.customSecondarySats.shift();
      }
      if (!state.secondarySatIds.includes(secId)) {
        if (state.secondarySatIds.length >= 6) state.secondarySatIds.shift();
        state.secondarySatIds.push(secId);
      }
      addSecBtn.textContent = "✓ 已加";
      renderMultiSatChips();
      recomputeAll({ commitValues: false, recomputePasses: false });
      return;
    }

    const btn = e.target.closest("[data-hit-idx]");
    if (!btn) return;
    const hit = latestSearchHits[Number(btn.dataset.hitIdx)];
    if (!hit) return;
    els.satSearchResults.classList.add("hidden");
    if (hit.line1 && hit.line2) {
      state.activeCatnr = Number(hit.catnr) || state.activeCatnr;
      els.customCatnrInput.value = String(state.activeCatnr);
      els.tleTextarea.value = `${hit.name}\n${hit.line1}\n${hit.line2}`;
      applyTleFromTextarea(`全球星历库检索 (#${hit.catnr})`);
      syncUrlWithState();
    } else {
      fetchLiveTleByCatnr(hit.catnr);
    }
  });

  // Multi-Satellite Simultaneous Tracking & ISL Controls
  els.multiSatList?.addEventListener("click", e => {
    const btn = e.target.closest("[data-sec-sat]");
    if (!btn) return;
    const satId = btn.dataset.secSat;
    const idx = state.secondarySatIds.indexOf(satId);
    if (idx >= 0) {
      state.secondarySatIds.splice(idx, 1);
    } else {
      if (state.secondarySatIds.length >= 6) state.secondarySatIds.shift();
      state.secondarySatIds.push(satId);
    }
    renderMultiSatChips();
    recomputeAll({ commitValues: false, recomputePasses: false });
  });

  els.clearMultiSatBtn?.addEventListener("click", () => {
    state.secondarySatIds = [];
    state.customSecondarySats = [];
    state.secondarySatellites = [];
    state.highlightedCpa = null;
    els.edgeCpaOutput?.classList.add("hidden");
    renderMultiSatChips();
    recomputeAll({ commitValues: false, recomputePasses: false });
  });

  els.scanEdgeCpaBtn?.addEventListener("click", () => {
    runEdgeConjunctionScreen();
  });

  els.edgeCpaOutput?.addEventListener("click", e => {
    const jumpBtn = e.target.closest("[data-edge-cpa-idx]");
    if (!jumpBtn) return;
    const hit = state.edgeCpaResults[Number(jumpBtn.dataset.edgeCpaIdx)];
    if (!hit) return;
    const curatedMatch = LIVE_TLE_SATELLITES.find(s => s.catnr === Number(hit.catnr));
    const secId = curatedMatch ? curatedMatch.id : `cat-${hit.catnr}`;
    if (!curatedMatch && hit.line1 && hit.line2 && !state.customSecondarySats.some(c => c.id === secId)) {
      const color = SEC_SAT_PALETTE[state.customSecondarySats.length % SEC_SAT_PALETTE.length];
      state.customSecondarySats.push({
        id: secId,
        catnr: Number(hit.catnr),
        name: hit.name,
        shortName: hit.name.split("·")[0].trim().slice(0, 10),
        color,
        line1: hit.line1,
        line2: hit.line2
      });
      if (state.customSecondarySats.length > 8) state.customSecondarySats.shift();
    }
    if (!state.secondarySatIds.includes(secId)) {
      if (state.secondarySatIds.length >= 6) state.secondarySatIds.shift();
      state.secondarySatIds.push(secId);
    }
    renderMultiSatChips();
    refreshLambertTargetOptions();
    state.highlightedCpa = { cpaUtcMs: hit.cpaUtcMs, secondaryId: secId, sigmaRicKm: hit.sigmaRicKm };
    seekSimulationToElapsedSec((hit.cpaUtcMs - state.epochUtcMs) / 1000, { refreshTrack: true });
  });

  els.islReadoutBox?.addEventListener("click", e => {
    const jumpBtn = e.target.closest("[data-cpa-ms]");
    if (!jumpBtn) return;
    const cpaMs = Number(jumpBtn.dataset.cpaMs);
    const secId = jumpBtn.dataset.cpaSec || "";
    const secHit = state.secondarySatellites.find(s => s.id === secId);
    if (Number.isFinite(cpaMs)) {
      if (secId) {
        state.highlightedCpa = {
          cpaUtcMs: cpaMs,
          secondaryId: secId,
          sigmaRicKm: secHit?.cpa?.sigmaRicKm
        };
      }
      seekSimulationToElapsedSec((cpaMs - state.epochUtcMs) / 1000, { refreshTrack: true });
    }
  });

  // Altitude Anchor Snap Chips, Compact Sliders Toggle & Smart Inclination Solver
  els.toggleCompactSlidersBtn?.addEventListener("click", () => {
    applyCompactSlidersUI(!state.compactSliders);
  });

  els.autoSsoIncBtn?.addEventListener("click", () => {
    detachManualModeFromTle();
    const curEl = state.orbitResult?.elements;
    const aTry = curEl ? curEl.semiMajorAxisKm : state.semiMajorAxisKm;
    const eTry = curEl ? curEl.eccentricity : state.eccentricity;
    let sol = solveSunSyncInclination({ semiMajorAxisKm: aTry, eccentricity: eTry });
    if (!sol.feasible) {
      // Orbit above 5,974 km cannot achieve J2 SSO precession -> snap to standard 705 km SSO circular orbit
      setModeUI("altitudes");
      state.perigeeAltKm = 705;
      state.apogeeAltKm = 705;
      sol = solveSunSyncInclination({ semiMajorAxisKm: EARTH.R_EQ + 705, eccentricity: 0 });
      if (els.presetDesc) {
        els.presetDesc.textContent = "当前高度超出 J₂ 太阳同步理论上限 (5974 km)，已自动对齐至 705 km 标准晨昏/上午太阳同步圆轨。";
      }
    }
    if (sol.feasible && Number.isFinite(sol.inclinationDeg)) {
      state.inclinationDeg = Number(sol.inclinationDeg.toFixed(2));
      recomputeAll({ commitValues: true, recomputePasses: true });
      syncInputsFromState();
      syncUrlWithState();
    }
  });

  document.querySelectorAll("[data-inc-snap]").forEach(chip => {
    chip.addEventListener("click", () => {
      const snapInc = Number(chip.dataset.incSnap);
      if (!Number.isFinite(snapInc)) return;
      detachManualModeFromTle();
      state.inclinationDeg = snapInc;
      recomputeAll({ commitValues: true, recomputePasses: true });
      syncInputsFromState();
      syncUrlWithState();
    });
  });

  // V10.0: Analytical J2 + J3 Frozen Orbit One-Click Solver & Argument of Perigee Snap Chips
  els.autoFrozenOrbitBtn?.addEventListener("click", () => {
    detachManualModeFromTle();
    const curEl = state.orbitResult?.elements;
    const aTry = curEl ? curEl.semiMajorAxisKm : state.semiMajorAxisKm;
    const sol = solveFrozenOrbit({ semiMajorAxisKm: aTry, inclinationDeg: state.inclinationDeg });
    if (!sol.feasible) {
      if (els.presetDesc) els.presetDesc.textContent = sol.reason || "当前倾角无冻轨平衡点";
      return;
    }
    if (state.mode === "altitudes") {
      state.perigeeAltKm = Number(sol.perigeeAltKm.toFixed(2));
      state.apogeeAltKm = Number(sol.apogeeAltKm.toFixed(2));
    } else {
      state.semiMajorAxisKm = Number(aTry.toFixed(2));
      state.eccentricity = Number(sol.eccentricity.toFixed(5));
    }
    state.argPerigeeDeg = sol.argPerigeeDeg;
    if (els.presetDesc) {
      els.presetDesc.textContent =
        `已锁定 ${sol.note}：e_frozen = ${sol.eccentricity.toFixed(5)}，` +
        `h_p = ${fmt(sol.perigeeAltKm, 1)} km × h_a = ${fmt(sol.apogeeAltKm, 1)} km，近地点长期漂移消除为 0.000°/d。`;
    }
    recomputeAll({ commitValues: true, recomputePasses: true });
    syncInputsFromState();
    syncUrlWithState();
  });

  document.querySelectorAll("[data-argp-snap]").forEach(chip => {
    chip.addEventListener("click", () => {
      const snapArgp = Number(chip.dataset.argpSnap);
      if (!Number.isFinite(snapArgp)) return;
      detachManualModeFromTle();
      state.argPerigeeDeg = snapArgp;
      recomputeAll({ commitValues: true, recomputePasses: true });
      syncInputsFromState();
      syncUrlWithState();
    });
  });

  // V10.0: Lambert Spacecraft-to-Spacecraft 3D Rendezvous Planner Controls
  els.solveLambertBtn?.addEventListener("click", () => runLambertRendezvousSolve(false));
  els.optLambertBtn?.addEventListener("click", () => runLambertRendezvousSolve(true));
  els.clearLambertBtn?.addEventListener("click", () => {
    state.lambertPlan = null;
    els.lambertResultBox?.classList.add("hidden");
    els.clearLambertBtn?.classList.add("hidden");
    markDirty({ view3d: true });
    renderActive3DView();
  });

  // V10.0: Multi-Modal 1-Orbit Telemetry Oscilloscope Switcher (`kinematics` / `rf` / `eps`)
  els.profileModeSwitch?.addEventListener("click", e => {
    const btn = e.target.closest("[data-prof-mode]");
    if (!btn) return;
    const mode = btn.dataset.profMode;
    state.profileMode = mode === "rf" || mode === "eps" ? mode : "kinematics";
    els.profileModeSwitch.querySelectorAll("[data-prof-mode]").forEach(b => {
      b.classList.toggle("active", b.dataset.profMode === state.profileMode);
    });
    if (els.profileCardTitle) {
      els.profileCardTitle.textContent =
        state.profileMode === "rf"
          ? "单周期通信链路余量 Eb/N₀(t) 与多普勒频移 Δf(t) 演化"
          : state.profileMode === "eps"
          ? "单周期星上太阳翼发电功率 P(t) 与锂电池 SoC(t) 平衡"
          : "单周期高度 h(t) 与速度 v(t) 演化剖面";
    }
    markDirty({ profile: true });
    drawOrbitProfileChart();
  });
  document.querySelectorAll("[data-lt-node]").forEach(chip => {
    chip.addEventListener("click", () => {
      const nodeType = chip.dataset.ltNode === "ltan" ? "ltan" : "ltdn";
      const localHour = Number(chip.dataset.ltHour);
      if (!Number.isFinite(localHour)) return;
      detachManualModeFromTle();
      const lt = solveRaanFromLocalTime({ utcMs: getSimUtcMs(), localHour, nodeType });
      state.raanDeg = Number(lt.raanDeg.toFixed(2));

      // Auto-lock SSO inclination if currently in LEO/SSO altitude range so orbital plane stays sun-locked!
      const curEl = state.orbitResult?.elements;
      const aTry = curEl ? curEl.semiMajorAxisKm : state.semiMajorAxisKm;
      const eTry = curEl ? curEl.eccentricity : state.eccentricity;
      const sso = solveSunSyncInclination({ semiMajorAxisKm: aTry, eccentricity: eTry });
      if (sso.feasible && !state.orbitResult?.perturbations?.isSunSync) {
        state.inclinationDeg = Number(sso.inclinationDeg.toFixed(2));
      }
      if (els.presetDesc) {
        const hh = String(Math.floor(localHour)).padStart(2, "0");
        const mm = String(Math.round((localHour % 1) * 60)).padStart(2, "0");
        els.presetDesc.textContent = `已按当前太阳赤经 (${fmt(lt.sunRaDeg, 1)}°) 锁定 ${nodeType.toUpperCase()} ${hh}:${mm} 地方时轨道面：Ω = ${fmt(state.raanDeg, 1)}°。`;
      }
      recomputeAll({ commitValues: true, recomputePasses: true });
      syncInputsFromState();
      syncUrlWithState();
    });
  });

  // V9.0: Exact J2-Coupled Repeat Ground-Track (D-Day N-Rev) Solver
  const runRgtSolve = (revsN, daysD) => {
    const sol = solveRepeatGroundTrackOrbit({
      revsN,
      daysD,
      eccentricity: 0,
      sunSync: true,
      inclinationDeg: state.inclinationDeg
    });
    if (!sol.feasible) {
      if (els.presetDesc) els.presetDesc.textContent = sol.reason || "该圈天比无物理可行回归圆轨道";
      return;
    }
    detachManualModeFromTle();
    setModeUI("altitudes");
    state.perigeeAltKm = Number(sol.perigeeAltKm.toFixed(2));
    state.apogeeAltKm = Number(sol.apogeeAltKm.toFixed(2));
    state.inclinationDeg = Number(sol.inclinationDeg.toFixed(2));
    if (els.rgtRevsInput) els.rgtRevsInput.value = String(sol.revsN);
    if (els.rgtDaysInput) els.rgtDaysInput.value = String(sol.daysD);
    if (els.presetDesc) {
      els.presetDesc.textContent = `已反解 ${sol.daysD} 天 ${sol.revsN} 圈严格闭合回归圆轨：h = ${fmt(sol.altitudeKm, 2)} km，i = ${fmt(sol.inclinationDeg, 2)}°${sol.isSunSync ? " (SSO)" : ""}。`;
    }
    recomputeAll({ commitValues: true, recomputePasses: true });
    syncInputsFromState();
    syncUrlWithState();
    if (webglCtrl) webglCtrl.resetCamera(state.orbitResult, state.showTransfer3d);
  };

  document.querySelectorAll("[data-rgt-preset]").forEach(chip => {
    chip.addEventListener("click", () => {
      const [nStr, dStr] = String(chip.dataset.rgtPreset || "").split("/");
      runRgtSolve(Number(nStr), Number(dStr));
    });
  });

  els.solveRgtBtn?.addEventListener("click", () => {
    runRgtSolve(Number(els.rgtRevsInput?.value || 43), Number(els.rgtDaysInput?.value || 3));
  });

  // V9.0: 3-Tier Space Weather Thermospheric Drag Selector
  document.querySelectorAll("[data-wx-mode]").forEach(btn => {
    btn.addEventListener("click", () => {
      applySpaceWeatherUI(btn.dataset.wxMode);
    });
  });

  document.querySelectorAll("[data-alt-snap]").forEach(chip => {
    chip.addEventListener("click", () => {
      const snapAlt = Number(chip.dataset.altSnap);
      if (!Number.isFinite(snapAlt)) return;
      detachManualModeFromTle();
      setModeUI("altitudes");
      state.perigeeAltKm = snapAlt;
      state.apogeeAltKm = snapAlt;
      recomputeAll({ commitValues: true, recomputePasses: true });
      syncInputsFromState();
      syncUrlWithState();
      if (webglCtrl) webglCtrl.resetCamera(state.orbitResult, state.showTransfer3d);
    });
  });

  els.sourcePresetBtn.addEventListener("click", () => setSourceTabUI("preset"));
  els.sourceTleBtn.addEventListener("click", () => setSourceTabUI("tle"));

  els.renderWebglBtn.addEventListener("click", () => setRenderEngineUI("webgl"));
  els.renderCanvasBtn.addEventListener("click", () => setRenderEngineUI("canvas"));

  els.liveTleSelect?.addEventListener("change", e => {
    const catnr = Number(e.target.value);
    if (els.customCatnrInput) els.customCatnrInput.value = String(catnr);
    fetchLiveTleByCatnr(catnr);
  });
  els.fetchLiveTleBtn?.addEventListener("click", () => {
    fetchLiveTleByCatnr(Number(state.activeCatnr || els.liveTleSelect?.value || 25544));
  });
  els.fetchCatnrBtn?.addEventListener("click", () => {
    const catnr = Number(els.customCatnrInput?.value);
    if (catnr > 0) fetchLiveTleByCatnr(catnr);
  });
  els.applyTleBtn?.addEventListener("click", () => applyTleFromTextarea("自定义粘贴 TLE"));

  els.syncNowBtn.addEventListener("click", () => {
    state.epochUtcMs = Date.now();
    state.simElapsedSec = 0;
    if (state.sourceMode === "tle" && state.activeTleRaw) {
      applyTleFromTextarea("当前时刻实时重同步");
    } else {
      recomputeAll({ commitValues: false, recomputePasses: true });
    }
  });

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
  bindLinearInput(els.minElevation, els.minElevationRange, "minElevationDeg", {
    min: 0,
    max: 45,
    digits: 0,
    recomputePasses: true,
    detachTle: false
  });
  bindLogInput(els.targetAlt, els.targetAltRange, "targetAltKm", {
    minVal: ALT_LOG_MIN,
    maxVal: ALT_LOG_MAX,
    hardMin: 100,
    digits: 0,
    detachTle: false
  });
  bindLinearInput(els.targetInclination, els.targetInclinationRange, "targetInclinationDeg", {
    min: 0,
    max: 180,
    digits: 1,
    detachTle: false
  });

  els.matchIncBtn.addEventListener("click", () => {
    state.targetInclinationDeg = state.inclinationDeg;
    syncInputsFromState();
    recomputeAll({ commitValues: false, recomputePasses: false });
    syncUrlWithState();
  });

  els.ispSelect.addEventListener("change", e => {
    state.ispSec = Number(e.target.value) || 315;
    updateElectricParamsVisibility();
    recomputeAll({ commitValues: false, recomputePasses: false });
    syncUrlWithState();
  });

  els.spacecraftMass.addEventListener("change", () => {
    const v = Number(els.spacecraftMass.value);
    if (Number.isFinite(v) && v >= 10) state.spacecraftMassKg = v;
    recomputeAll({ commitValues: false, recomputePasses: false });
  });
  els.thrustMN.addEventListener("change", () => {
    const v = Number(els.thrustMN.value);
    if (Number.isFinite(v) && v >= 1) state.thrustMN = v;
    recomputeAll({ commitValues: false, recomputePasses: false });
  });

  els.showTransferToggle.addEventListener("change", e => {
    state.showTransfer3d = e.target.checked;
    markDirty({ view3d: true });
  });

  els.toggleManeuverDemoBtn?.addEventListener("click", () => {
    setManeuverDemoMode(!state.maneuverDemoActive);
  });

  els.walkerSelect.addEventListener("change", e => {
    state.walkerId = e.target.value;
    recomputeAll({ commitValues: false, recomputePasses: false });
    refreshWalkerCoverageAsync();
    syncUrlWithState();
  });

  els.pickMapStationBtn.addEventListener("click", () => {
    setPickStationMode(!state.pickStationArmed);
  });

  els.stationSelect.addEventListener("change", e => {
    state.stationId = e.target.value;
    syncCustomStationEditorFromActive();
    if (state.orbitResult) {
      updateEnvironmentAtSimTime(state.orbitResult);
      recomputePassesAndRender();
      updateTelemetryUI(state.orbitResult);
      if (webglCtrl && state.cameraFrame !== "chase") {
        webglCtrl.flyToStation(getActiveStation(), state.gmstRad, state.orbitResult);
      }
    }
    markDirty({ all: true });
    syncUrlWithState();
  });
  els.refreshPassesBtn.addEventListener("click", () => {
    if (!state.stationEnabled) setStationEnabledUI(true);
    else recomputePassesAndRender();
  });

  els.modeAltBtn.addEventListener("click", () => {
    setModeUI("altitudes");
    syncInputsFromState();
    recomputeAll({ commitValues: true, recomputePasses: false });
    syncUrlWithState();
  });

  els.modeKepBtn.addEventListener("click", () => {
    setModeUI("kepler");
    syncInputsFromState();
    recomputeAll({ commitValues: true, recomputePasses: false });
    syncUrlWithState();
  });

  const togglePlay = () => {
    state.playing = !state.playing;
    document.body.classList.toggle("sim-paused", !state.playing);
    if (els.playPauseLabel) els.playPauseLabel.textContent = state.playing ? "暂停" : "演化";
    if (els.playPauseIcon) {
      els.playPauseIcon.innerHTML = `<use href="${state.playing ? "#i-pause" : "#i-play"}"></use>`;
    }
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
    if (webglCtrl && state.orbitResult) {
      webglCtrl.resetCamera(state.orbitResult, state.showTransfer3d);
    }
    markDirty({ view3d: true });
  };
  els.resetCamBtn.addEventListener("click", resetCamera);

  // Fallback 2D Canvas 3D Projection Pointer + Keyboard Interaction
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
    markDirty({ view3d: true });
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
      markDirty({ view3d: true });
    },
    { passive: false }
  );
  c3d.addEventListener("keydown", e => {
    const step = 0.08;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      state.camera.yaw -= step;
      markDirty({ view3d: true });
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      state.camera.yaw += step;
      markDirty({ view3d: true });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      state.camera.pitch = Math.min(1.45, state.camera.pitch + step);
      markDirty({ view3d: true });
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      state.camera.pitch = Math.max(-1.45, state.camera.pitch - step);
      markDirty({ view3d: true });
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      state.camera.zoom = Math.min(2.8, state.camera.zoom * 1.1);
      markDirty({ view3d: true });
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      state.camera.zoom = Math.max(0.45, state.camera.zoom * 0.9);
      markDirty({ view3d: true });
    } else if (e.key === "0") {
      e.preventDefault();
      resetCamera();
    } else if (e.key === " ") {
      e.preventDefault();
      togglePlay();
    }
  });

  // 2D Ground Track Hover + Smart Station Selection (no accidental touch-scroll override!)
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

    const prevHadHover = Boolean(state.hoverTrackPoint);
    state.hoverTrackPoint = best;
    if (Boolean(best) || prevHadHover) {
      markDirty({ map2d: true });
    }
    if (best) {
      const latDir = best.latDeg >= 0 ? "N" : "S";
      const lonDir = best.lonDeg >= 0 ? "E" : "W";
      els.groundTrackTooltip.classList.remove("hidden");
      els.groundTrackTooltip.textContent =
        `T+${formatDuration(best.dtSec)} · ` +
        `${fmt(Math.abs(best.latDeg), 2)}°${latDir}, ${fmt(Math.abs(best.lonDeg), 2)}°${lonDir} · ` +
        `h = ${fmt(best.altKm, 1)} km`;
      const leftPx = Math.min(Math.max(8, best.px + 12), Math.max(8, W - 270));
      const topPx = best.py > 52 ? best.py - 36 : best.py + 14;
      els.groundTrackTooltip.style.left = `${leftPx}px`;
      els.groundTrackTooltip.style.top = `${topPx}px`;
    } else {
      els.groundTrackTooltip.classList.add("hidden");
    }
  });

  gCanvas.addEventListener("pointerleave", () => {
    if (state.hoverTrackPoint) markDirty({ map2d: true });
    state.hoverTrackPoint = null;
    els.groundTrackTooltip.classList.add("hidden");
  });

  gCanvas.addEventListener("click", e => {
    const rect = gCanvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const W = rect.width || 720;
    const H = rect.height || 440;

    // 1) When station layer is enabled, clicking near any preset or saved user station switches to it
    if (state.stationEnabled && !state.pickStationArmed) {
      const clickableStations = [...GROUND_STATIONS, ...state.userStations];
      for (const gs of clickableStations) {
        const [gx, gy] = lonLatToXY(gs.lonDeg, gs.latDeg, W, H);
        if ((gx - mx) * (gx - mx) + (gy - my) * (gy - my) <= 13 * 13) {
          state.stationId = gs.id;
          refreshStationSelectOptions();
          if (state.orbitResult) updateEnvironmentAtSimTime(state.orbitResult);
          recomputePassesAndRender();
          if (state.orbitResult) updateTelemetryUI(state.orbitResult);
          if (webglCtrl && state.cameraFrame !== "chase") {
            webglCtrl.flyToStation(gs, state.gmstRad, state.orbitResult);
          }
          markDirty({ all: true });
          syncUrlWithState();
          return;
        }
      }
    }

    // 2) Place map-picked custom station ONLY when explicitly armed or holding Alt key (prevents accidental misclicks!)
    if (state.pickStationArmed || e.altKey) {
      const lonDeg = (mx / W) * 360 - 180;
      const latDeg = 90 - (my / H) * 180;
      state.customStation = {
        id: "custom",
        name: "地图选点测控站",
        latDeg: Math.max(-89.5, Math.min(89.5, latDeg)),
        lonDeg: Math.max(-180, Math.min(180, lonDeg)),
        altKm: 0.05
      };
      state.stationId = "custom";
      state.stationEnabled = true;
      localStorage.setItem("orbit_station_enabled", "1");
      syncStationToggleButtonsUI();
      setPickStationMode(false);
      refreshStationSelectOptions();
      if (state.orbitResult) updateEnvironmentAtSimTime(state.orbitResult);
      recomputePassesAndRender();
      if (state.orbitResult) updateTelemetryUI(state.orbitResult);
      markDirty({ all: true });
      syncUrlWithState();
    }
  });

  // 3D WebGL Raycasting Hover Tooltip & Click-to-Target Inspection
  const wCanvas = els.orbitWebglCanvas;
  let webglDownX = 0;
  let webglDownY = 0;
  wCanvas?.addEventListener("pointerdown", e => {
    webglDownX = e.clientX;
    webglDownY = e.clientY;
    els.hud3dPickTooltip?.classList.add("hidden");
  });
  wCanvas?.addEventListener("pointermove", e => {
    if (!webglCtrl || e.buttons !== 0) return;
    const picked = webglCtrl.pickAtClientXY(e.clientX, e.clientY);
    if (picked && els.hud3dPickTooltip) {
      wCanvas.style.cursor = "pointer";
      const rect = wCanvas.getBoundingClientRect();
      const lx = Math.min(Math.max(10, e.clientX - rect.left + 14), Math.max(10, rect.width - 260));
      const ly = Math.max(12, e.clientY - rect.top - 28);
      els.hud3dPickTooltip.textContent = `[ TARGET · ${picked.label} ]`;
      els.hud3dPickTooltip.style.left = `${lx}px`;
      els.hud3dPickTooltip.style.top = `${ly}px`;
      els.hud3dPickTooltip.classList.remove("hidden");
    } else {
      wCanvas.style.cursor = "";
      els.hud3dPickTooltip?.classList.add("hidden");
    }
  });
  wCanvas?.addEventListener("pointerleave", () => {
    if (wCanvas) wCanvas.style.cursor = "";
    els.hud3dPickTooltip?.classList.add("hidden");
  });
  wCanvas?.addEventListener("click", e => {
    if (!webglCtrl) return;
    if (Math.hypot(e.clientX - webglDownX, e.clientY - webglDownY) > 5) return;

    // 1) Direct 3D WGS-84 Globe Raycast Ground Station Placement (`pickStationArmed` or `Alt+Click`)
    if (state.pickStationArmed || e.altKey) {
      const geo = webglCtrl.pickGlobeLatLonAtClientXY?.(e.clientX, e.clientY, state.gmstRad);
      if (geo) {
        state.customStation = {
          id: "custom",
          name: "3D球面选点站",
          latDeg: geo.latDeg,
          lonDeg: geo.lonDeg,
          altKm: 0.05
        };
        state.stationId = "custom";
        state.stationEnabled = true;
        localStorage.setItem("orbit_station_enabled", "1");
        syncStationToggleButtonsUI();
        setPickStationMode(false);
        refreshStationSelectOptions();
        if (state.orbitResult) {
          updateEnvironmentAtSimTime(state.orbitResult);
          recomputePassesAndRender();
          updateTelemetryUI(state.orbitResult);
          if (state.cameraFrame !== "chase") {
            webglCtrl.flyToStation(state.customStation, state.gmstRad, state.orbitResult);
          }
        }
        markDirty({ all: true });
        syncUrlWithState();
        return;
      }
    }

    const picked = webglCtrl.pickAtClientXY(e.clientX, e.clientY);
    if (!picked) return;
    if (picked.kind === "primary") {
      applyCameraFrameUI(state.cameraFrame === "chase" ? "eci" : "chase");
      renderActive3DView();
    } else if (picked.kind === "station" && picked.stationId) {
      state.stationId = picked.stationId;
      refreshStationSelectOptions();
      if (state.orbitResult) {
        updateEnvironmentAtSimTime(state.orbitResult);
        recomputePassesAndRender();
        updateTelemetryUI(state.orbitResult);
        webglCtrl.flyToStation(getActiveStation(), state.gmstRad, state.orbitResult);
      }
      markDirty({ all: true });
      syncUrlWithState();
    } else if (picked.kind === "secondary" && picked.satId) {
      const pool = getSecondaryCatalogPool();
      const sat = pool.get(picked.satId);
      if (sat) {
        setSourceTabUI("tle");
        els.tleTextarea.value = `${sat.name}\n${sat.line1}\n${sat.line2}`;
        applyTleFromTextarea(`3D 空间目标直接拾取 (${sat.shortName || sat.name})`);
        syncUrlWithState();
      }
    }
  });

  // 1-Orbit Profile Chart Hover (with Cross-View Holographic Ghost Marker in 3D & 2D!)
  const pCanvas = els.orbitProfileCanvas;
  pCanvas.addEventListener("pointermove", e => {
    const samples = state.orbitProfile.samples;
    if (!samples.length) return;
    const rect = pCanvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const padL = 52;
    const padR = 64;
    const plotW = Math.max(60, rect.width - padL - padR);
    const frac = Math.max(0, Math.min(1, (mx - padL) / plotW));
    const idx = Math.round(frac * (samples.length - 1));
    const item = samples[idx];
    state.hoverProfileSample = { ...item, frac };
    markDirty({ profile: true, view3d: true, map2d: true });
    els.profileTooltip.classList.remove("hidden");
    if (state.profileMode === "rf") {
      els.profileTooltip.textContent =
        `t = ${formatDuration(item.tSec)} · 链路余量 = ${item.linkMarginDb >= 0 ? "+" : ""}${fmt(
          item.linkMarginDb || 0,
          1
        )} dB · Δf = ${fmt(item.dopplerKhz || 0, 1)} kHz`;
    } else if (state.profileMode === "eps") {
      els.profileTooltip.textContent =
        `t = ${formatDuration(item.tSec)} · 电池 SoC = ${fmt(item.batterySocPct || 90, 1)}% · ` +
        `发电 = ${Math.round(item.solarPowerW || 0)} W (${item.inShadow ? "地影放电" : "阳照充电"})`;
    } else {
      els.profileTooltip.textContent =
        `t = ${formatDuration(item.tSec)} · h = ${fmt(item.altKm, 1)} km · ` +
        `v = ${fmt(item.speedKmS, 3)} km/s · ${item.inShadow ? "本影食" : "阳照"}`;
    }
    const leftPx = Math.min(Math.max(8, mx + 10), Math.max(8, rect.width - 285));
    els.profileTooltip.style.left = `${leftPx}px`;
    els.profileTooltip.style.top = "10px";
  });
  pCanvas.addEventListener("pointerleave", () => {
    if (state.hoverProfileSample) markDirty({ profile: true, view3d: true, map2d: true });
    state.hoverProfileSample = null;
    els.profileTooltip.classList.add("hidden");
  });

  setupCommandPalette();

  // Global Aerospace Desktop Keyboard Shortcuts (Space, [ / ], C, R, H)
  const WARP_STEPS = ["1", "60", "300", "1200", "3600", "auto"];
  document.addEventListener("keydown", e => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!els.cmdPaletteModal?.classList.contains("hidden")) return;
    const tag = e.target?.tagName || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable) return;

    const k = e.key;
    if (k === " ") {
      e.preventDefault();
      togglePlay();
    } else if (k === "[" || k === "]") {
      e.preventDefault();
      const curVal = els.timeWarpSelect?.value || "auto";
      const curIdx = Math.max(0, WARP_STEPS.indexOf(curVal));
      const nextIdx =
        k === "]" ? Math.min(WARP_STEPS.length - 1, curIdx + 1) : Math.max(0, curIdx - 1);
      const nextVal = WARP_STEPS[nextIdx];
      if (els.timeWarpSelect) {
        els.timeWarpSelect.value = nextVal;
        els.timeWarpSelect.dispatchEvent(new Event("change"));
      }
    } else if (k === "c" || k === "C") {
      e.preventDefault();
      const order = ["eci", "ecef", "chase"];
      const nextFrame = order[(order.indexOf(state.cameraFrame) + 1) % order.length];
      applyCameraFrameUI(nextFrame);
      renderActive3DView();
    } else if (k === "r" || k === "R") {
      e.preventDefault();
      resetCamera();
    } else if (k === "h" || k === "H") {
      e.preventDefault();
      setPureHorizonTemp(!state.pureHorizonTemp);
    }
  });

  els.edgeVerifyBtn.addEventListener("click", verifyWithEdgeApi);
}

function setupCommandPalette() {
  if (!els.cmdPaletteModal || !els.cmdPaletteInput || !els.cmdPaletteList) return;
  let activeIdx = 0;
  let currentActions = [];
  let satTimer = null;

  const getBaseCommands = () => [
    {
      title: "一键求解 J₂+J₃ 严格冻轨 (锁定 e_frozen 与 ω=90° 消除近地点漂移)",
      tag: "FROZEN",
      keywords: "frozen j3 冻轨 近地点 90 偏心率",
      run: () => els.autoFrozenOrbitBtn?.click()
    },
    {
      title: "打开双星追赶交会求解器并寻优最低 Δv 三维拦截弧 (Lambert)",
      tag: "LAMBERT",
      keywords: "lambert rendezvous 交会 追赶 拦截 双脉冲",
      run: () => {
        setWorkbenchTab("maneuver");
        const det = document.getElementById("lambertPlannerDetails");
        if (det) det.open = true;
        runLambertRendezvousSolve(true);
      }
    },
    {
      title: "锁定 06:00 晨昏分界线太阳同步轨道面 (SAR 雷达星全圈永昼零地影)",
      tag: "LTAN 06:00",
      keywords: "ltan dawn dusk 晨昏 06:00 永昼 零地影 sar",
      run: () => document.querySelector('[data-lt-node="ltan"][data-lt-hour="6"]')?.click()
    },
    {
      title: "锁定 10:30 AM 经典上午光学遥感降交点地方时 (LTDN 10:30)",
      tag: "LTDN 10:30",
      keywords: "ltdn 10:30 上午 遥感 地方时",
      run: () => document.querySelector('[data-lt-node="ltdn"][data-lt-hour="10.5"]')?.click()
    },
    {
      title: "反解 16 天 233 圈严格回归太阳同步轨道 (Landsat 标准闭合网格)",
      tag: "RGT 233/16",
      keywords: "repeat ground track rgt 回归 233 16 landsat 闭合",
      run: () => document.querySelector('[data-rgt-preset="233/16"]')?.click()
    },
    {
      title: "解析反算并锁定 J₂ 太阳同步轨道倾角 (SSO +0.9856°/d)",
      tag: "SSO SOLVER",
      keywords: "sso sun sync 太阳同步 倾角 自动求解 反算",
      run: () => els.autoSsoIncBtn?.click()
    },
    {
      title: state.maneuverDemoActive
        ? "退出三阶段变轨飞行动态演示"
        : "启动三阶段变轨飞行动态演示（滑行 → 霍曼/电推螺旋升轨 → 目标轨巡航）",
      tag: "MANEUVER",
      keywords: "maneuver hohmann spiral 变轨 演示 飞行 霍曼 电推",
      run: () => setManeuverDemoMode(!state.maneuverDemoActive)
    },
    {
      title: "执行未来 48h 全球在轨目标边缘碰撞预警筛查 (Edge CPA)",
      tag: "48H SDA",
      keywords: "cpa conjunction collision 碰撞 交会 预警 48h sda",
      run: () => {
        setWorkbenchTab("station");
        runEdgeConjunctionScreen();
      }
    },
    {
      title: state.pureHorizonTemp ? "恢复全部 HUD 卡片视图 (快捷键 H)" : "一键进入纯净太空视界 (快捷键 H)",
      tag: "HOTKEY H",
      keywords: "pure horizon hide ui 纯净 隐藏 视界 h",
      run: () => setPureHorizonTemp(!state.pureHorizonTemp)
    },
    {
      title:
        state.fxMode === "liquid"
          ? "切换视觉引擎至「极简专注风（零模糊扁平纯色）」"
          : "切换视觉引擎至「流光特效风（液态玻璃 + 鸿蒙光感 + 物理弹簧）」",
      tag: "FX ENGINE",
      keywords: "fx glass liquid minimal 特效 极简 液态玻璃 毛玻璃 光感 动画",
      run: () => {
        applyFxModeUI(state.fxMode === "liquid" ? "minimal" : "liquid");
        syncUrlWithState();
      }
    },
    ...CARD_SCENE_PRESETS.map(p => ({
      title: `卡片场景编排：${p.label}（${p.desc}）`,
      tag: "CARDS",
      keywords: `card scene preset 卡片 场景 ${p.label} ${p.id}`,
      run: () => applyCardScenePreset(p.id)
    })),
    ...WORKSPACE_CARDS.map(c => ({
      title: `${state.visibleCards[c.id] ? "隐藏" : "显示"}卡片：${c.title}`,
      tag: state.visibleCards[c.id] ? "HIDE CARD" : "SHOW CARD",
      keywords: `card toggle 卡片 显示 隐藏 开关 ${c.title} ${c.id}`,
      run: () => {
        const nextVal = !state.visibleCards[c.id];
        state.visibleCards[c.id] = nextVal;
        syncCardVisibilityUI({ animateCardId: c.id, autoOpenAnalysis: nextVal && ANALYSIS_CARD_IDS.includes(c.id) });
        syncUrlWithState();
      }
    })),
    {
      title: state.layoutMode === "hud" ? "切换至「分栏科研工作台」布局" : "切换至「全屏无界空间座舱 HUD」布局",
      tag: "LAYOUT",
      keywords: "layout hud split 布局 座舱 分栏 全屏",
      run: () => applyLayoutModeUI(state.layoutMode === "hud" ? "split" : "hud")
    },
    {
      title: state.theme === "dark" ? "切换至「科研论文白底印刷主题」" : "切换至「深空暗场测控座舱主题」",
      tag: "THEME",
      keywords: "theme paper dark light 白底 论文 暗黑 主题",
      run: () => {
        applyThemeUI(state.theme === "dark" ? "paper" : "dark");
        syncUrlWithState();
      }
    },
    {
      title: state.stationEnabled ? "关闭全部地面测控站（进入纯轨道净空模式）" : "重新开启地面测控站与过境预报",
      tag: "STATION",
      keywords: "station off toggle 地面站 测控站 关闭 开启 净空",
      run: () => setStationEnabledUI(!state.stationEnabled)
    },
    {
      title: "3D 相机切换至：ECEF 地固系（观察静止星悬停与北斗 8 字环）",
      tag: "CAMERA",
      keywords: "ecef camera 相机 地固 静止 8字",
      run: () => {
        applyCameraFrameUI("ecef");
        renderActive3DView();
      }
    },
    {
      title: "3D 相机切换至：星载伴飞第一人称视角 (Chase 3D)",
      tag: "CAMERA",
      keywords: "chase follow 星载 伴飞 跟随 视角",
      run: () => {
        applyCameraFrameUI("chase");
        renderActive3DView();
      }
    },
    {
      title: "3D 相机切换至：ECI 地心惯性系",
      tag: "CAMERA",
      keywords: "eci inertial 惯性系 相机",
      run: () => {
        applyCameraFrameUI("eci");
        renderActive3DView();
      }
    },
    {
      title: "导出无损矢量双联学术图表 (.svg)",
      tag: "EXPORT",
      keywords: "svg vector export 导出 矢量 论文 图表",
      run: () => exportAcademicSvgFile()
    },
    {
      title: "导出 1600×900 四联高清科研快照 (.png)",
      tag: "EXPORT",
      keywords: "png snapshot 截图 快照 导出",
      run: () => exportSnapshotPNG()
    },
    {
      title: "生成 Cloudflare KV 云端工程分享短链",
      tag: "SHARE",
      keywords: "share kv cloud 短链 分享 云端",
      run: () => shareCloudSnapshot()
    },
    ...PRESET_ORBITS.map(p => ({
      title: `加载经典轨道预设：${p.name}`,
      tag: "PRESET",
      keywords: `preset ${p.id} ${p.name} ${p.badge}`,
      run: () => {
        state.sourceMode = "preset";
        state.activeTleRaw = "";
        applyPreset(p);
        syncUrlWithState();
      }
    })),
    ...LIVE_TLE_SATELLITES.map(s => ({
      title: `追踪实测在轨航天器：${s.name}`,
      tag: `#${s.catnr}`,
      keywords: `tle sat ${s.id} ${s.catnr} ${s.name} ${(s.aliases || []).join(" ")}`,
      run: () => fetchLiveTleByCatnr(s.catnr)
    })),
    ...getAllSelectableStations().map(st => ({
      title: `切换主测控地面站并飞跃对准：${st.name}`,
      tag: "TT&C",
      keywords: `station 测站 ${st.id} ${st.name}`,
      run: () => {
        setStationEnabledUI(true, { skipSyncUrl: true });
        state.stationId = st.id;
        refreshStationSelectOptions();
        if (state.orbitResult) {
          updateEnvironmentAtSimTime(state.orbitResult);
          recomputePassesAndRender();
          updateTelemetryUI(state.orbitResult);
          webglCtrl?.flyToStation(st, state.gmstRad, state.orbitResult);
        }
        syncUrlWithState();
      }
    }))
  ];

  const renderCmdList = list => {
    currentActions = list;
    if (activeIdx >= currentActions.length) activeIdx = 0;
    if (!currentActions.length) {
      els.cmdPaletteList.innerHTML = `<div class="hint" style="padding:10px 12px;">无匹配指令，可输入任意卫星名称检索 CelesTrak 实时库…</div>`;
      return;
    }
    els.cmdPaletteList.innerHTML = currentActions
      .map(
        (item, i) => `
        <button type="button" class="cmd-item ${i === activeIdx ? "active" : ""}" data-cmd-idx="${i}" role="option">
          <span>${item.title}</span>
          <small>${item.tag}</small>
        </button>
      `
      )
      .join("");
  };

  const openModal = () => {
    els.cmdPaletteModal.classList.remove("hidden");
    els.cmdPaletteInput.value = "";
    activeIdx = 0;
    renderCmdList(getBaseCommands().slice(0, 12));
    requestAnimationFrame(() => els.cmdPaletteInput.focus());
  };

  const closeModal = () => {
    els.cmdPaletteModal.classList.add("hidden");
  };

  els.openCmdPaletteBtn?.addEventListener("click", openModal);
  els.cmdPaletteModal.addEventListener("click", e => {
    if (e.target === els.cmdPaletteModal) closeModal();
    const btn = e.target.closest("[data-cmd-idx]");
    if (btn) {
      const action = currentActions[Number(btn.dataset.cmdIdx)];
      closeModal();
      action?.run();
    }
  });

  els.cmdPaletteInput.addEventListener("input", () => {
    const q = els.cmdPaletteInput.value.trim().toLowerCase();
    activeIdx = 0;
    const base = getBaseCommands();
    if (!q) {
      renderCmdList(base.slice(0, 12));
      return;
    }
    const localFiltered = base.filter(c => `${c.title} ${c.keywords} ${c.tag}`.toLowerCase().includes(q)).slice(0, 10);
    renderCmdList(localFiltered);

    if (satTimer) clearTimeout(satTimer);
    satTimer = setTimeout(async () => {
      try {
        const resp = await fetch(`/api/satellites?q=${encodeURIComponent(q)}&limit=6`);
        const data = await resp.json();
        if (data.ok && Array.isArray(data.results) && !els.cmdPaletteModal.classList.contains("hidden")) {
          const remoteItems = data.results.map(sat => ({
            title: `全球星历锁定：${sat.name}`,
            tag: `KV #${sat.catnr}`,
            run: () => {
              if (sat.line1 && sat.line2) {
                setSourceTabUI("tle");
                state.activeCatnr = Number(sat.catnr) || state.activeCatnr;
                els.tleTextarea.value = `${sat.name}\n${sat.line1}\n${sat.line2}`;
                applyTleFromTextarea(`快捷指令锁定 (#${sat.catnr})`);
                syncUrlWithState();
              } else {
                fetchLiveTleByCatnr(sat.catnr);
              }
            }
          }));
          renderCmdList([...localFiltered, ...remoteItems].slice(0, 14));
        }
      } catch {
        // Ignore offline errors
      }
    }, 180);
  });

  els.cmdPaletteInput.addEventListener("keydown", e => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (currentActions.length) {
        activeIdx = (activeIdx + 1) % currentActions.length;
        renderCmdList(currentActions);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (currentActions.length) {
        activeIdx = (activeIdx - 1 + currentActions.length) % currentActions.length;
        renderCmdList(currentActions);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      const chosen = currentActions[activeIdx];
      if (chosen) {
        closeModal();
        chosen.run();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeModal();
    }
  });

  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (els.cmdPaletteModal.classList.contains("hidden")) openModal();
      else closeModal();
    }
  });
}

const secondaryOrbitRingCache = new Map();
const secondaryCpaCache = new Map();

function getSecondaryCpaCached(res, sat, simUtcMs) {
  if (state.sourceMode === "tle" && sat.catnr && Number(sat.catnr) === Number(state.activeCatnr)) {
    return null;
  }
  const bucket = Math.floor(simUtcMs / 600000);
  const pKey =
    state.sourceMode === "tle" && state.activeTleRaw
      ? `tle:${state.activeTleRaw.slice(-36)}`
      : `kep:${Math.round(res.elements.semiMajorAxisKm)}:${res.elements.eccentricity.toFixed(3)}:${res.elements.inclinationDeg.toFixed(1)}:${Math.round(res.elements.raanDeg)}`;
  const cacheKey = `${sat.id}:${bucket}:${pKey}`;
  if (secondaryCpaCache.has(cacheKey)) return secondaryCpaCache.get(cacheKey);

  const secondaryTleRaw = `${sat.name}\n${sat.line1}\n${sat.line2}`;
  const isPrimaryTle = state.sourceMode === "tle" && state.activeTleRaw;
  const el = res.elements;
  const kin = res.kinematics;
  const pert = res.perturbations;
  const incRad = el.inclinationDeg * DEG2RAD;
  const raan0 = el.raanDeg * DEG2RAD;
  const argp0 = el.argPerigeeDeg * DEG2RAD;
  const M0 = el.meanAnomalyDeg * DEG2RAD;
  const raanDot = (pert.nodalPrecessionDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;
  const argpDot = (pert.apsidalRotationDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;

  const evalPrimaryStateAt = dtSec => {
    if (isPrimaryTle) {
      try {
        const st = propagateTLEToState(state.activeTleRaw, new Date(simUtcMs + dtSec * 1000));
        return { rEciKm: st.rEciKm, vEciKmS: st.vEciKmS };
      } catch {
        return null;
      }
    }
    const M = M0 + kin.meanMotionRadPerSec * dtSec;
    const E = solveKepler(M, el.eccentricity);
    const nuRad = trueFromEccentric(E, el.eccentricity);
    const kv = keplerianToECI({
      aKm: el.semiMajorAxisKm,
      e: el.eccentricity,
      incRad,
      raanRad: raan0 + raanDot * dtSec,
      argPerigeeRad: argp0 + argpDot * dtSec,
      nuRad
    });
    return { rEciKm: kv.rEci, vEciKmS: kv.vEci };
  };

  let cpa = null;
  try {
    cpa = findClosestApproach({
      evalPrimaryStateAt,
      secondaryTleRaw,
      startUtcMs: simUtcMs,
      hours: 6,
      coarseStepSec: 90
    });
  } catch {
    cpa = null;
  }
  if (secondaryCpaCache.size > 24) secondaryCpaCache.clear();
  secondaryCpaCache.set(cacheKey, cpa);
  return cpa;
}

function getSecondaryOrbitRingEci(sat, simUtcMs) {
  const bucket = Math.floor(simUtcMs / 600000); // refresh ring every 10 min of sim time
  const key = `${sat.id}:${bucket}`;
  if (secondaryOrbitRingCache.has(key)) return secondaryOrbitRingCache.get(key);

  const rawTle = `${sat.name}\n${sat.line1}\n${sat.line2}`;
  const prop = propagateTLEToState(rawTle, new Date(simUtcMs));
  const el = prop.elements;
  const incRad = el.inclinationDeg * DEG2RAD;
  const raanRad = el.raanDeg * DEG2RAD;
  const argpRad = el.argPerigeeDeg * DEG2RAD;
  const ring = [];
  for (let i = 0; i < 96; i++) {
    const nu = (i / 96) * 2 * Math.PI;
    const { rEci } = keplerianToECI({
      aKm: prop.meanElements.semiMajorAxisKm,
      e: prop.meanElements.eccentricity,
      incRad,
      raanRad,
      argPerigeeRad: argpRad,
      nuRad: nu
    });
    ring.push(rEci);
  }
  if (secondaryOrbitRingCache.size > 32) secondaryOrbitRingCache.clear();
  secondaryOrbitRingCache.set(key, { ring, sig: String(bucket) });
  return { ring, sig: String(bucket) };
}

function updateEnvironmentAtSimTime(res) {
  const simUtcMs = getSimUtcMs();
  const station = state.stationEnabled ? getActiveStation() : null;
  state.gmstRad = computeGMST(simUtcMs);
  state.sunInfo = computeSunPositionECI(simUtcMs, state.gmstRad);
  res.instantaneous.subSatellite = eciToSubsatellitePoint(res.instantaneous.rEciKm, state.gmstRad);
  state.shadowInfo = evaluateSolarEclipse(res.instantaneous.rEciKm, state.sunInfo.rSunEciKm);
  state.stationLook = station
    ? computeTopocentricLookAngles(
        res.instantaneous.rEciKm,
        state.gmstRad,
        station,
        state.minElevationDeg,
        res.instantaneous.vEciKmS,
        state.rfFreqMhz
      )
    : null;

  if (station) {
    const netStations = getActiveNetworkStations();
    state.networkStationItems = netStations.map(st => ({
      station: st,
      look:
        st.id === station.id
          ? state.stationLook
          : computeTopocentricLookAngles(
              res.instantaneous.rEciKm,
              state.gmstRad,
              st,
              state.minElevationDeg,
              res.instantaneous.vEciKmS,
              state.rfFreqMhz
            )
    }));
  } else {
    state.networkStationItems = [];
  }
  state.constellationData = generateWalkerConstellation(
    res,
    getActiveWalkerConfig(),
    state.gmstRad,
    station,
    state.minElevationDeg
  );

  // Propagate Secondary Satellites & Evaluate 3D Inter-Satellite Link (ISL) Line-of-Sight
  if (state.secondarySatIds.length > 0) {
    const pR = res.instantaneous.rEciKm;
    const pV = res.instantaneous.vEciKmS;
    const secPool = getSecondaryCatalogPool();
    const secList = [];
    for (const id of state.secondarySatIds) {
      const sat = secPool.get(id);
      if (!sat) continue;
      try {
        const rawTle = `${sat.name}\n${sat.line1}\n${sat.line2}`;
        const prop = propagateTLEToState(rawTle, new Date(simUtcMs));
        const sub = eciToSubsatellitePoint(prop.rEciKm, state.gmstRad);
        const relVx = prop.vEciKmS[0] - pV[0];
        const relVy = prop.vEciKmS[1] - pV[1];
        const relVz = prop.vEciKmS[2] - pV[2];
        const relSpeedKmS = Math.hypot(relVx, relVy, relVz);
        const isl = checkEarthLineOfSight(pR, prop.rEciKm, 50);
        const { ring, sig } = getSecondaryOrbitRingEci(sat, simUtcMs);
        const cpa = getSecondaryCpaCached(res, sat, simUtcMs);
        secList.push({
          id: sat.id,
          name: sat.name,
          shortName: sat.shortName || sat.id.toUpperCase(),
          color: sat.color || "#fb7185",
          rEciKm: prop.rEciKm,
          latDeg: sub.latDeg,
          lonDeg: sub.lonDeg,
          altKm: sub.altKm,
          rangeKm: isl.rangeKm,
          relSpeedKmS,
          islUnobstructed: isl.unobstructed,
          tangentAltKm: isl.minTangentAltKm,
          orbitRingEciKm: ring,
          orbitSig: sig,
          cpa
        });
      } catch {
        // Skip invalid propagation
      }
    }
    state.secondarySatellites = secList;
    updateLvlhTrackIfNeeded(res, simUtcMs);
  } else if (state.secondarySatellites.length > 0 || state.lvlhRicTrack) {
    state.secondarySatellites = [];
    state.lvlhRicTrack = null;
  }
}

let netCovSeq = 0;
function recomputePassesAndRender() {
  if (!state.orbitResult) return;
  if (!state.stationEnabled) {
    state.passes = [];
    state.networkCoverage = null;
    renderPassTable(null);
    markDirty({ skyplot: true });
    drawSkyplotView();
    return;
  }
  const station = getActiveStation();
  const simMs = getSimUtcMs();
  state.passes =
    state.sourceMode === "tle" && state.activeTleRaw
      ? predictTLEGroundPasses(state.activeTleRaw, station, {
          startUtcMs: simMs,
          hours: 24,
          minElevationDeg: state.minElevationDeg,
          maxPasses: 10
        })
      : predictGroundPasses(state.orbitResult, station, {
          startUtcMs: simMs,
          hours: 24,
          minElevationDeg: state.minElevationDeg,
          maxPasses: 10
        });

  const netStations = getActiveNetworkStations();
  if (netStations.length > 1) {
    const seq = ++netCovSeq;
    runWorkerJob("networkCoverage", {
      isTle: state.sourceMode === "tle" && Boolean(state.activeTleRaw),
      activeTleRaw: state.activeTleRaw,
      orbitResult: state.orbitResult,
      stations: netStations,
      opts: {
        startUtcMs: simMs,
        hours: 24,
        minElevationDeg: state.minElevationDeg,
        stepSec: 60
      }
    })
      .then(cov => {
        if (seq !== netCovSeq) return;
        state.networkCoverage = cov;
        if (state.orbitResult) updateTelemetryUI(state.orbitResult);
      })
      .catch(() => {});
  } else {
    state.networkCoverage = null;
  }

  if (state.selectedPassIndex >= state.passes.length) {
    state.selectedPassIndex = 0;
  }
  renderPassTable(station);
  markDirty({ skyplot: true });
  drawSkyplotView();
}

function renderPassTable(station) {
  const tz = getTzLabel();
  setTextIfChanged(els.passColAos, `入境 AOS (${tz})`);
  setTextIfChanged(els.passColLos, `出境 LOS (${tz})`);

  if (!state.stationEnabled || !station) {
    setTextIfChanged(els.passStationSubtitle, "地面测控站已关闭（纯轨道净空模式）· 不绘制测站与通信视场锥");
    els.passTableBody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:18px 8px;">当前已关闭地面测控站显示与过境轮询 &nbsp;<button type="button" data-enable-station="1" class="btn-small active">重新开启地面测控站</button></td></tr>`;
    return;
  }

  setTextIfChanged(
    els.passStationSubtitle,
    `测站：${station.name} (${fmt(station.latDeg, 2)}°, ${fmt(station.lonDeg, 2)}°) · 仰角 ≥ ${Math.round(
      state.minElevationDeg
    )}° · 点击行跳转 TCA`
  );

  if (!state.passes.length) {
    const currentlyUp = state.stationLook?.visible;
    const msg = currentlyUp
      ? "卫星相对当前测站全天持续处于通信仰角门限之上（如地球静止轨道定点覆盖）"
      : "未来 24 小时内无满足最低仰角门限的可见过境弧段（可降低仰角门限或切换测站）";
    els.passTableBody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:18px 8px;">${msg}</td></tr>`;
    return;
  }

  els.passTableBody.innerHTML = state.passes
    .map((p, i) => {
      const volGb = estimatePassDataVolumeGB(p, state.rfFreqMhz);
      const volBadge =
        volGb >= 1.0
          ? ` · <small style="color:var(--cyan-strong)">${fmt(volGb, 1)} GB</small>`
          : volGb >= 0.005
          ? ` · <small style="color:var(--cyan-strong)">${Math.round(volGb * 1000)} MB</small>`
          : "";
      return `
      <tr class="pass-row-clickable ${i === state.selectedPassIndex ? "active-pass" : ""}" data-pass-idx="${i}" title="点击将仿真时钟跳转至此次过境峰值仰角时刻 (TCA)">
        <td>#${i + 1}</td>
        <td>${formatPassTimeShort(p.aosUtcMs)} (${Math.round(p.aosAzimuthDeg)}°)</td>
        <td class="pass-peak">${fmt(p.maxElevationDeg, 1)}° · ${Math.round(p.minRangeKm)} km</td>
        <td>${formatPassTimeShort(p.losUtcMs)} (${Math.round(p.losAzimuthDeg)}°)</td>
        <td>${formatDuration(p.durationSec)}${volBadge}${
          p.opticalVisible
            ? '<span class="badge-optical">光学可见</span>'
            : p.daylitImaging
            ? '<span class="badge-imaging">阳照遥感</span>'
            : ""
        }</td>
      </tr>
    `;
    })
    .join("");
}

function recomputeAll({ commitValues = true, recomputePasses = false, overrideStateVec = null } = {}) {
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
    targetAltKm: state.targetAltKm,
    targetInclinationDeg: state.targetInclinationDeg,
    ispSec: state.ispSec,
    spacecraftMassKg: state.spacecraftMassKg,
    thrustMN: state.thrustMN,
    spaceWeather: state.spaceWeather
  });

  if (overrideStateVec) {
    res.instantaneous.rEciKm = overrideStateVec.rEciKm;
    res.instantaneous.vEciKmS = overrideStateVec.vEciKmS;
    res.instantaneous.radiusKm = Math.hypot(...overrideStateVec.rEciKm);
    res.instantaneous.speedKmS = Math.hypot(...overrideStateVec.vEciKmS);
  }
  applyManeuverDemoOverride(res);

  state.orbitResult = res;
  if (commitValues) {
    state.perigeeAltKm = res.elements.perigeeAltKm;
    state.apogeeAltKm = res.elements.apogeeAltKm;
    state.semiMajorAxisKm = res.elements.semiMajorAxisKm;
    state.eccentricity = res.elements.eccentricity;
  }

  updateEnvironmentAtSimTime(res);
  const simMs = getSimUtcMs();
  if (state.sourceMode === "tle" && state.activeTleRaw) {
    state.groundTrack = sampleTLEGroundTrack(state.activeTleRaw, simMs, 2.2, 140);
    state.orbitProfile = sampleTLEOrbitProfile(state.activeTleRaw, simMs, 120);
  } else {
    state.groundTrack = sampleGroundTrack(res, 2.2, 150, state.gmstRad);
    state.orbitProfile = sampleOrbitProfile(res, state.sunInfo.rSunEciKm, 120, state.gmstRad);
  }
  enrichCurrentOrbitProfile();

  if (recomputePasses) {
    recomputePassesAndRender();
  }
  if (state.walkerId !== "single") {
    refreshWalkerCoverageAsync();
  }
  markDirty({ all: true });
  updateTelemetryUI(res);
}

function setKpiSplit(el, numStr, unitStr) {
  if (!el) return;
  const html = `${numStr}<span class="unit">${unitStr}</span>`;
  if (el._lastHtml !== html) {
    el.innerHTML = html;
    el._lastHtml = html;
  }
}

function updateTelemetryUI(res) {
  const { elements: el, kinematics: kin, instantaneous: inst, perturbations: pert, drag, hohmann } = res;
  const sub = inst.subSatellite;

  setTextIfChanged(els.utcClockBadge, formatClockFull(getSimUtcMs()));
  setTextIfChanged(els.eclipseBadgeText || els.eclipseBadge, state.shadowInfo.label);
  if (els.eclipseLed) {
    els.eclipseLed.className = `led ${state.shadowInfo.inShadow ? "led-idle" : "led-warn"}`;
  }
  els.eclipseBadge.classList.toggle("pill-amber", !state.shadowInfo.inShadow);
  els.eclipseBadge.classList.toggle("pill-shadow", state.shadowInfo.inShadow);

  setTextIfChanged(
    els.regimeBadge,
    state.sourceMode === "tle" ? `SGP4 · ${state.activeTleName}` : res.regime
  );

  const effWarp = getEffectiveTimeWarp();
  if (state.visibleCards.camera) {
    setTextIfChanged(
      els.hud3dOverlay,
      `${formatSignedOffset(state.simElapsedSec)} · ${Math.round(effWarp)}× · ${state.shadowInfo.label}`
    );
  }
  if (state.visibleCards.timeline && !state.collapsedCards.timeline) {
    setTextIfChanged(els.timelineOffsetReadout, formatSignedOffset(state.simElapsedSec));
    if (els.timelineScrubber && !state.scrubbingTimeline && kin.periodSec > 0) {
      const frac = Math.max(-1, Math.min(3, state.simElapsedSec / kin.periodSec));
      els.timelineScrubber.value = String(frac);
    }
    syncEpochPickerInput();
  }

  const raanSign = pert.nodalPrecessionDegPerDay >= 0 ? "+" : "";
  const effFootRad = computeElevationFootprintAngle(inst.radiusKm, state.minElevationDeg);
  const effSwathKm = EARTH.R_EQ * effFootRad;

  if (state.visibleCards.kpi && !state.collapsedCards.kpi) {
    setKpiSplit(els.kpiPeriod, fmt(kin.periodMin, 2), "min");
    setTextIfChanged(
      els.kpiPeriodSub,
      `${formatDuration(kin.periodSec)} · ${fmt(kin.revsPerSolarDay, 2)} rev/d`
    );

    setKpiSplit(els.kpiSpeed, fmt(inst.speedKmS, 3), "km/s");
    setTextIfChanged(
      els.kpiSpeedSub,
      `Vp ${fmt(kin.vPerigeeKmS, 2)} · Va ${fmt(kin.vApogeeKmS, 2)}`
    );

    setKpiSplit(els.kpiAlt, fmt(sub.altKm, 1), "km");
    setTextIfChanged(els.kpiAltSub, `${fmt(el.perigeeAltKm, 0)} × ${fmt(el.apogeeAltKm, 0)} km`);

    setKpiSplit(els.kpiAe, fmt(el.semiMajorAxisKm, 1), "km");
    setTextIfChanged(els.kpiAeSub, `e = ${fmt(el.eccentricity, 5)}`);

    setKpiSplit(els.kpiRaanDot, `${raanSign}${fmt(pert.nodalPrecessionDegPerDay, 4)}`, "°/d");
    setTextIfChanged(
      els.kpiRaanDotSub,
      pert.isSunSync
        ? "SSO 太阳同步 (+0.9856°/d)"
        : `ω̇ = ${fmt(pert.apsidalRotationDegPerDay, 3)} °/d`
    );

    setKpiSplit(els.kpiSwath, fmt(effSwathKm, 0), "km");
    setTextIfChanged(
      els.kpiSwathSub,
      `El ≥ ${Math.round(state.minElevationDeg)}° · MAX ${fmt(inst.swathRadiusKm, 0)} km`
    );

    // Update SpaceX Dual SVG Arc Gauges
    if (els.speedArcBar) {
      const vNorm = Math.max(0.06, Math.min(1, inst.speedKmS / 10.8));
      els.speedArcBar.setAttribute("stroke-dasharray", `${(vNorm * 104).toFixed(1)} 140`);
    }
    if (els.altArcBar) {
      const altNorm = Math.max(0.06, Math.min(1, Math.log10(Math.max(100, sub.altKm) / 80) / Math.log10(45000 / 80)));
      els.altArcBar.setAttribute("stroke-dasharray", `${(altNorm * 104).toFixed(1)} 140`);
    }
  }
  if (els.propellantTankFill && els.propellantTankLabel) {
    const pmfPct = Math.max(0, Math.min(99.9, hohmann.propellantMassFraction * 100));
    els.propellantTankFill.style.width = `${pmfPct.toFixed(1)}%`;
    setTextIfChanged(els.propellantTankLabel, `${fmt(pmfPct, 1)}% 工质 / ${fmt(100 - pmfPct, 1)}% 干重`);
  }
  if (els.eclipseSunBar && els.eclipseShadowBar && kin.periodMin > 0) {
    const shadowPct = Math.max(0, Math.min(100, (state.orbitProfile.exactEclipseMin / kin.periodMin) * 100));
    const sunPct = 100 - shadowPct;
    els.eclipseSunBar.style.width = `${sunPct.toFixed(1)}%`;
    els.eclipseShadowBar.style.width = `${shadowPct.toFixed(1)}%`;
    setTextIfChanged(els.eclipseRatioText, `${Math.round(sunPct)}% 阳照`);
  }

  const latDir = sub.latDeg >= 0 ? "N" : "S";
  const lonDir = sub.lonDeg >= 0 ? "E" : "W";
  setTextIfChanged(
    els.subSatReadout,
    `${fmt(Math.abs(sub.latDeg), 2)}°${latDir} · ${fmt(Math.abs(sub.lonDeg), 2)}°${lonDir}`
  );

  setTextIfChanged(
    els.profileSummaryPill,
    `真实地影 ${fmt(state.orbitProfile.exactEclipseMin, 1)} min/圈`
  );

  // A/B Baseline Orbit Comparison Diff Banner
  if (els.baselineDiffBanner) {
    if (!state.baselineOrbit?.orbitResult) {
      els.baselineDiffBanner.classList.add("hidden");
    } else {
      els.baselineDiffBanner.classList.remove("hidden");
      const baseRes = state.baselineOrbit.orbitResult;
      const dT = kin.periodMin - baseRes.kinematics.periodMin;
      const dHp = el.perigeeAltKm - baseRes.elements.perigeeAltKm;
      const dHa = el.apogeeAltKm - baseRes.elements.apogeeAltKm;
      const baseSwath =
        EARTH.R_EQ * computeElevationFootprintAngle(baseRes.instantaneous.radiusKm, state.minElevationDeg);
      const dSwath = effSwathKm - baseSwath;
      const dDv = hohmann.activeDvKmS - baseRes.hohmann.activeDvKmS;
      const sgn = v => (v >= 0 ? `+${fmt(v, 2)}` : fmt(v, 2));
      els.baselineDiffBanner.innerHTML = `
        <div class="isl-row">
          <span>[基准 A] <strong>${state.baselineOrbit.label}</strong></span>
          <span>ΔT: ${sgn(dT)} min</span>
        </div>
        <div class="isl-row">
          <span>Δh: ${dHp >= 0 ? "+" : ""}${Math.round(dHp)} / ${dHa >= 0 ? "+" : ""}${Math.round(dHa)} km</span>
          <span>Δ幅宽: ${dSwath >= 0 ? "+" : ""}${Math.round(dSwath)} km · Δv: ${sgn(dDv)}</span>
        </div>
      `;
    }
  }

  if (state.stationLook) {
    const lk = state.stationLook;
    const statusIcon = lk.visible ? "[锁定]" : "[待机]";
    const walkerExtra =
      state.constellationData.satellites.length > 0
        ? ` | 星座可见 ${state.constellationData.visibleAtStationCount}/${state.constellationData.satellites.length}`
        : "";
    setTextIfChanged(
      els.stationLiveReadout,
      `${statusIcon} Az ${fmt(lk.azimuthDeg, 1)}° · El ${lk.elevationDeg >= 0 ? "+" : ""}${fmt(
        lk.elevationDeg,
        1
      )}° · ${fmt(lk.rangeKm, 0)} km${walkerExtra}`
    );
    els.stationLiveReadout.classList.toggle("visible", lk.visible || state.constellationData.visibleAtStationCount > 0);

    if (els.rfDopplerReadout) {
      const dopSign = lk.dopplerHz >= 0 ? "+" : "";
      const dopStr =
        Math.abs(lk.dopplerHz) >= 1e6
          ? `${dopSign}${fmt(lk.dopplerHz / 1e6, 3)} MHz`
          : `${dopSign}${fmt(lk.dopplerHz / 1e3, 2)} kHz`;
      const lb = evaluateRfLinkBudget({
        freqMhz: state.rfFreqMhz,
        rangeKm: lk.rangeKm,
        elevationDeg: lk.elevationDeg,
        visible: lk.visible
      });
      const marginStr = lk.visible
        ? `余量 ${lb.marginDb >= 0 ? "+" : ""}${fmt(lb.marginDb, 1)} dB [${lb.linkClosed ? "闭锁" : "断链"}]`
        : `仰角不足 (FSPL ${fmt(lk.fsplDb, 0)} dB)`;
      setTextIfChanged(
        els.rfDopplerReadout,
        `Δf ${dopStr} | C/N₀ ${fmt(lb.cn0DbHz, 1)} dBHz | ${marginStr}`
      );
    }
  }
  if (state.walkerId !== "single") {
    updateWalkerDopUI();
  }

  if (els.maneuverAdvOptBox) {
    const adv = hohmann.advancedOpt;
    if (!hohmann.isLowThrust && adv && (adv.splitSavingsMps >= 3 || adv.biElliptic?.beatsSingleHohmann)) {
      els.maneuverAdvOptBox.classList.remove("hidden");
      const rows = [];
      if (adv.splitSavingsMps >= 3) {
        rows.push(
          `<div class="isl-row"><span>最优分拆变倾角 (${fmt(adv.splitDi1Deg, 1)}° + ${fmt(adv.splitDi2Deg, 1)}°)</span><span class="isl-clear">省 Δv ${Math.round(adv.splitSavingsMps)} m/s (${Math.round(adv.splitPropellantSavedKgPerTon)} kg/t)</span></div>`
        );
      }
      if (adv.biElliptic?.beatsSingleHohmann) {
        rows.push(
          `<div class="isl-row"><span>三脉冲双椭圆 (借 ${Math.round(adv.biElliptic.altIntermediateKm)} km 翻面)</span><span class="isl-clear">比霍曼省 ${Math.round(adv.biElliptic.savingsVsHohmannMps)} m/s</span></div>`
        );
      }
      const nextHtml = rows.join("");
      if (els.maneuverAdvOptBox._lastHtml !== nextHtml) {
        els.maneuverAdvOptBox.innerHTML = nextHtml;
        els.maneuverAdvOptBox._lastHtml = nextHtml;
      }
    } else {
      els.maneuverAdvOptBox.classList.add("hidden");
    }
  }

  if (els.networkCoverageReadout) {
    if (!state.stationEnabled || state.networkStationItems.length <= 1 || !state.networkCoverage) {
      els.networkCoverageReadout.classList.add("hidden");
    } else {
      els.networkCoverageReadout.classList.remove("hidden");
      const liveLocks = state.networkStationItems.filter(it => it.look?.visible).length;
      const cov = state.networkCoverage;
      els.networkCoverageReadout.innerHTML = `
        <div class="isl-row">
          <span>联合测控网 (${cov.stationCount} 站协同)</span>
          <span class="${liveLocks > 0 ? "isl-clear" : ""}">瞬时接力 ${liveLocks}/${cov.stationCount} 站</span>
        </div>
        <div class="isl-row">
          <span>24h 联合覆盖率: <strong>${fmt(cov.coveragePercent, 1)}%</strong></span>
          <span>最长盲区: ${formatDuration(cov.maxGapSec)}</span>
        </div>
      `;
    }
  }

  if (els.legendTransferItem) {
    els.legendTransferItem.innerHTML = hohmann.isLowThrust
      ? '<i class="dot dot-footprint"></i>电推螺旋升轨'
      : '<i class="dot dot-transfer"></i>脉冲转移椭圆';
  }

  if (els.islReadoutBox) {
    if (state.secondarySatellites.length === 0) {
      els.islReadoutBox.classList.add("hidden");
    } else {
      els.islReadoutBox.classList.remove("hidden");
      const html = state.secondarySatellites
        .map(sec => {
          const cpaWarn = sec.cpa && (sec.cpa.minRangeKm < 250 || sec.cpa.riskLevel === "red");
          const camTag =
            sec.cpa?.cam && sec.cpa.minRangeKm < 500
              ? ` · 规避 Δv ${fmt(sec.cpa.cam.dvCmS, 1)}cm/s`
              : "";
          const cpaSub = sec.cpa
            ? `<div class="isl-row isl-cpa-row ${cpaWarn ? "cpa-alert" : ""}">
                <span>6h CPA <strong>${Math.round(sec.cpa.minRangeKm)} km</strong> ${formatPcBadge(sec.cpa)}${camTag}</span>
                <button type="button" class="cpa-jump-btn" data-cpa-ms="${Math.round(sec.cpa.cpaUtcMs)}" data-cpa-sec="${sec.id}" title="跳转至最近交会时刻观看三维近距飞掠与 RIC 误差椭球">跳转交会</button>
              </div>`
            : "";
          return `
          <div class="isl-row">
            <span style="color:${sec.color}">● ${sec.shortName}</span>
            <span>${Math.round(sec.rangeKm)} km · ${fmt(sec.relSpeedKmS, 2)} km/s</span>
            <span class="${sec.islUnobstructed ? "isl-clear" : "isl-blocked"}"><i class="led ${
              sec.islUnobstructed ? "led-ok" : "led-err"
            }"></i> ${sec.islUnobstructed ? "星间直视" : "地球遮挡"}</span>
          </div>${cpaSub}
        `;
        })
        .join("");
      if (els.islReadoutBox._lastHtml !== html) {
        els.islReadoutBox.innerHTML = html;
        els.islReadoutBox._lastHtml = html;
      }
    }
  }

  const wxLabel =
    drag.spaceWeather === "storm"
      ? ` [磁暴 ×${fmt(drag.weatherMultiplier || 1, 1)}]`
      : drag.spaceWeather === "quiet"
      ? ` [宁静 ×${fmt(drag.weatherMultiplier || 1, 2)}]`
      : "";
  const decayText = drag.negligible
    ? "≈ 0 m/d (超高轨无阻力)"
    : `-${fmt(drag.decayMetersPerDay, 2)} m/d (年维持 ${fmt(drag.stationkeepingMpsPerYear, 2)} m/s)`;

  const consoleVisible = state.visibleCards.console && (state.layoutMode === "split" || !state.leftDrawerCollapsed);
  if (consoleVisible && state.workbenchTab === "maneuver") {
    renderKV(els.dragSummaryList, [
      [
        `近地点大气密度 ρ(h_p)${wxLabel}`,
        drag.densityPerigeeKgM3 > 0 ? `${drag.densityPerigeeKgM3.toExponential(2)} kg/m³` : "< 10⁻¹⁶ kg/m³"
      ],
      ["半长轴自然衰减率 da/dt", decayText],
      ["无控自然在轨寿命预估", drag.lifetimeLabel]
    ]);
  }

  // Skip string assembly & DOM updates for deep analysis cards when the HUD analysis drawer is closed or card is hidden!
  const analysisOpen = state.layoutMode === "split" || Boolean(state.analysisDrawerOpen);
  if (!analysisOpen) return;

  if (state.visibleCards.dynamics && !state.collapsedCards.dynamics) {
    const j2j3 = pert.apsidalRotationJ2J3DegPerDay ?? pert.apsidalRotationDegPerDay;
    const frozenBadge = Math.abs(j2j3) < 0.02 ? " [冻轨平衡]" : "";
    renderKV(els.dynamicsList, [
      ["近地点半径 r_p / 远地点 r_a", `${fmt(el.perigeeRadiusKm, 1)} / ${fmt(el.apogeeRadiusKm, 1)} km`],
      ["半通径 p / J₂+J₃ 近地点漂移", `${fmt(el.semiLatusRectumKm, 1)} km / ${fmt(j2j3, 3)} °/d${frozenBadge}`],
      ["平均角速度 n / 比机械能 ε", `${fmt(kin.meanMotionRadPerSec * 1000, 3)} mrad/s / ${fmt(kin.specificEnergyKm2S2, 2)} km²/s²`],
      ["比角动量 h / 近地点逃逸速度", `${fmt(kin.specificAngularMomentumKm2S, 0)} km²/s / ${fmt(kin.vEscapeAtPerigeeKmS, 2)} km/s`],
      ["当前周期真实本影食时长", `${fmt(state.orbitProfile.exactEclipseMin, 1)} min/圈 (${state.shadowInfo.label})`],
      ["低轨大气衰减率 (Bc=110)", decayText],
      ["自然轨道寿命预估", drag.lifetimeLabel]
    ]);
  }

  if (state.visibleCards.stateVec && !state.collapsedCards.stateVec) {
    renderKV(els.stateVectorList, [
      ["位置矢量 r_ECI [X, Y, Z]", `[${fmt(inst.rEciKm[0], 1)}, ${fmt(inst.rEciKm[1], 1)}, ${fmt(inst.rEciKm[2], 1)}] km`],
      ["速度矢量 v_ECI [Vx, Vy, Vz]", `[${fmt(inst.vEciKmS[0], 3)}, ${fmt(inst.vEciKmS[1], 3)}, ${fmt(inst.vEciKmS[2], 3)}] km/s`],
      ["地心距 |r| / 航迹角 γ", `${fmt(inst.radiusKm, 2)} km / ${fmt(inst.flightPathAngleDeg, 2)}°`],
      ["WGS-84 大地纬度 / 经度", `${fmt(sub.latDeg, 3)}°, ${fmt(sub.lonDeg, 3)}°`],
      ["地心球面纬度 (扁率偏差)", `${fmt(sub.geocentricLatDeg, 3)}° (Δ=${fmt(sub.latDeg - sub.geocentricLatDeg, 3)}°)`],
      ["WGS-84 椭球高度 / 球面高", `${fmt(sub.altKm, 2)} km / ${fmt(sub.sphericalAltKm, 2)} km`],
      ["太阳直射点 (Subsolar)", `${fmt(state.sunInfo.subsolarLatDeg, 2)}°, ${fmt(state.sunInfo.subsolarLonDeg, 2)}°`]
    ]);
  }

  if (state.visibleCards.maneuver && !state.collapsedCards.maneuver) {
    if (hohmann.isLowThrust) {
      renderKV(els.perturbationHohmannList, [
        ["J₂ 升交点 / 近地点进动", `${raanSign}${fmt(pert.nodalPrecessionDegPerDay, 3)} / ${fmt(pert.apsidalRotationDegPerDay, 3)} °/d`],
        ["机动体制 (电推进小推力)", `Edelbaum 连续螺旋升轨 (Isp=${Math.round(hohmann.ispSec)}s)`],
        ["目标圆轨高度 / 倾角修正 Δi", `${fmt(hohmann.targetAltKm, 0)} km / Δi = ${fmt(hohmann.planeChangeDeg, 2)}°`],
        ["Edelbaum 螺旋总 Δv", `${fmt(hohmann.edelbaumDvKmS, 3)} km/s (脉冲霍曼 ${fmt(hohmann.dvTotalKmS, 3)})`],
        [`电推工质消耗 (m₀=${Math.round(hohmann.spacecraftMassKg)}kg)`, `${fmt(hohmann.propellantMassFraction * 100, 1)}% (${fmt(hohmann.propellantMassKg, 1)} kg)`],
        [`连续推力耗时 (F=${Math.round(hohmann.thrustMN)}mN)`, `${fmt(hohmann.spiralTransferDays, 1)} 天 (${fmt(hohmann.spiralTransferDays * 24, 0)} h)`],
        ["同目标化学双脉冲耗时对比", `${fmt(hohmann.transferTimeHours, 2)} h`]
      ]);
    } else {
      const adv = hohmann.advancedOpt;
      const optNote =
        adv?.biElliptic?.beatsSingleHohmann
          ? `双椭圆更优 (省 ${Math.round(adv.biElliptic.savingsVsHohmannMps)} m/s)`
          : adv && adv.splitSavingsMps >= 2
          ? `分拆变倾角可省 ${fmt(adv.splitSavingsMps, 1)} m/s`
          : `单点最优 (共面 ${fmt(hohmann.dvCoplanarKmS, 3)} km/s)`;
      renderKV(els.perturbationHohmannList, [
        ["J₂ 升交点 / 近地点进动", `${raanSign}${fmt(pert.nodalPrecessionDegPerDay, 3)} / ${fmt(pert.apsidalRotationDegPerDay, 3)} °/d`],
        ["目标圆轨高度 / 倾角修正 Δi", `${fmt(hohmann.targetAltKm, 0)} km / Δi = ${fmt(hohmann.planeChangeDeg, 2)}°`],
        ["第一次脉冲 Δv₁ (切入转移)", `${fmt(hohmann.dv1KmS * 1000, 1)} m/s (${fmt(hohmann.dv1KmS, 3)} km/s)`],
        ["第二次联合脉冲 Δv₂ (圆化+调倾角)", `${fmt(hohmann.dv2KmS * 1000, 1)} m/s (${fmt(hohmann.dv2KmS, 3)} km/s)`],
        ["总脉冲 Δv_total / 多脉冲寻优", `${fmt(hohmann.dvTotalKmS, 3)} km/s · ${optNote}`],
        [`推进剂质量占比 (Isp=${Math.round(hohmann.ispSec)}s)`, `${fmt(hohmann.propellantMassFraction * 100, 1)}% (${fmt(hohmann.propellantKgPerTon, 0)} kg/吨)`],
        ["半椭圆转移耗时 t_H", `${fmt(hohmann.transferTimeHours, 2)} h (${fmt(hohmann.transferTimeMin, 1)} min)`]
      ]);
    }
  }
}

function renderActive3DView() {
  if (state.renderEngine === "webgl" && webglCtrl) {
    const primaryLabel =
      state.sourceMode === "tle" && state.activeTleName
        ? `${state.activeTleName} (${Math.round(state.orbitResult?.instantaneous?.subSatellite?.altKm || 0)} km)`
        : `${state.orbitResult?.regime?.split("·")[0]?.trim() || "航天器"} (${Math.round(
            state.orbitResult?.instantaneous?.subSatellite?.altKm || 0
          )} km)`;

    let cpaMissSegment = null;
    if (state.highlightedCpa && state.orbitResult) {
      const dtFromCpa = Math.abs(getSimUtcMs() - state.highlightedCpa.cpaUtcMs) / 1000;
      if (dtFromCpa <= 180) {
        const secMatch = state.secondarySatellites.find(s => s.id === state.highlightedCpa.secondaryId);
        if (secMatch?.rEciKm) {
          cpaMissSegment = {
            aEciKm: state.orbitResult.instantaneous.rEciKm,
            bEciKm: secMatch.rEciKm,
            sigmaRicKm: state.highlightedCpa.sigmaRicKm || secMatch.cpa?.sigmaRicKm
          };
        }
      }
    }

    return webglCtrl.render({
      theme: state.theme,
      cameraFrame: state.cameraFrame,
      primaryLabel,
      orbitResult: state.orbitResult,
      gmstRad: state.gmstRad,
      sunInfo: state.sunInfo,
      station: state.stationEnabled ? getActiveStation() : null,
      stationLook: state.stationEnabled ? state.stationLook : null,
      networkStationItems: state.stationEnabled ? state.networkStationItems : [],
      minElevationDeg: state.minElevationDeg,
      showTransfer: state.showTransfer3d || state.maneuverDemoActive,
      showMotionTrail: state.showMotionTrail,
      showUmbraCone: state.showUmbraCone,
      showStationCone: state.stationEnabled && state.showStationCone,
      showAngleGizmos: state.showAngleGizmos,
      constellationData: state.constellationData,
      secondarySatellites: state.secondarySatellites,
      ghostEciKm: state.hoverProfileSample?.rEciKm || null,
      maneuverBurning: Boolean(state.maneuverDemoActive && state.maneuverStageInfo?.burning),
      maneuverElapsedSec: state.maneuverDemoActive ? state.maneuverElapsedSec : null,
      cpaMissSegment,
      lvlhRicTrack: state.showLvlhRibbon ? state.lvlhRicTrack : null,
      lambertArcEciKm: state.lambertPlan?.arcEciKm || null
    });
  }
  drawFallbackCanvas3D();
  return false;
}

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

function drawFallbackCanvas3D() {
  const targetCanvas = state.renderEngine === "webgl" && !webglCtrl ? els.orbitWebglCanvas : els.orbit3dCanvas;
  if (targetCanvas === els.orbitWebglCanvas) return;
  const { ctx, W, H } = prepareHiDPICanvas(els.orbit3dCanvas);
  const pal = getThemePalette(state.theme);
  ctx.clearRect(0, 0, W, H);

  if (!state.orbitResult) return;
  const el = state.orbitResult.elements;
  const maxExtentKm = Math.max(el.apogeeRadiusKm * 1.15, EARTH.R_EQ * 1.48);
  const baseScale = (Math.min(W, H) * 0.41 * state.camera.zoom) / maxExtentKm;
  const camDistKm = maxExtentKm * 4.2;
  const cam = state.camera;

  if (state.theme === "dark") {
    ctx.fillStyle = "rgba(200, 225, 255, 0.34)";
    for (let i = 0; i < 52; i++) {
      const sx = (i * 173 + 29) % W;
      const sy = (i * 293 + 71) % H;
      ctx.fillRect(sx, sy, i % 3 === 0 ? 1.7 : 1, i % 3 === 0 ? 1.7 : 1);
    }
  }

  const incRad = el.inclinationDeg * DEG2RAD;
  const raanRad = el.raanDeg * DEG2RAD;
  const argpRad = el.argPerigeeDeg * DEG2RAD;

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

  ctx.lineWidth = 2.0;
  ctx.strokeStyle = state.theme === "paper" ? "rgba(109, 40, 217, 0.4)" : "rgba(167, 139, 250, 0.52)";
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

  const center = project3D([0, 0, 0], cam, W, H, baseScale, camDistKm);
  const ratio = Math.min(0.85, EARTH.R_EQ / camDistKm);
  const earthRadiusPx = Math.max(8, (EARTH.R_EQ * baseScale) / Math.sqrt(1 - ratio * ratio));

  const globeGrad = ctx.createRadialGradient(
    center.px - earthRadiusPx * 0.28,
    center.py - earthRadiusPx * 0.28,
    earthRadiusPx * 0.08,
    center.px,
    center.py,
    earthRadiusPx
  );
  if (state.theme === "paper") {
    globeGrad.addColorStop(0, "#bae6fd");
    globeGrad.addColorStop(0.65, "#7dd3fc");
    globeGrad.addColorStop(1, "#38bdf8");
  } else {
    globeGrad.addColorStop(0, "#2563eb");
    globeGrad.addColorStop(0.58, "#0f2c67");
    globeGrad.addColorStop(1, "#040a1d");
  }
  ctx.fillStyle = globeGrad;
  ctx.beginPath();
  ctx.arc(center.px, center.py, earthRadiusPx, 0, Math.PI * 2);
  ctx.fill();

  if (earthRadiusPx > 14) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(center.px, center.py, earthRadiusPx, 0, Math.PI * 2);
    ctx.clip();

    ctx.strokeStyle = pal.landStroke;
    ctx.lineWidth = 1.0;
    for (const ring of WORLD_LAND_RINGS) {
      ctx.beginPath();
      let penDown = false;
      for (const [lon, lat] of ring) {
        const phi = lat * DEG2RAD;
        const lam = lon * DEG2RAD + state.gmstRad;
        const pt = [
          EARTH.R_EQ * Math.cos(phi) * Math.cos(lam),
          EARTH.R_EQ * Math.cos(phi) * Math.sin(lam),
          EARTH.R_EQ * Math.sin(phi)
        ];
        const pr = project3D(pt, cam, W, H, baseScale, camDistKm);
        if (pr.depth <= EARTH.R_EQ * 0.05) {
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

  ctx.lineWidth = 2.6;
  ctx.strokeStyle = pal.trackPrimary;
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

  const inst = state.orbitResult.instantaneous;
  const satProj = project3D(inst.rEciKm, cam, W, H, baseScale, camDistKm);
  ctx.fillStyle = pal.satCore;
  ctx.beginPath();
  ctx.arc(satProj.px, satProj.py, 5, 0, Math.PI * 2);
  ctx.fill();
}

function drawGroundTrackMap() {
  groundTrackRenderer.render(els.groundTrackCanvas, {
    theme: state.theme,
    orbitResult: state.orbitResult,
    groundTrack: state.groundTrack,
    sunInfo: state.sunInfo,
    stationEnabled: state.stationEnabled,
    activeStation: state.stationEnabled ? getActiveStation() : null,
    extraStations: state.userStations,
    networkStationItems: state.stationEnabled ? state.networkStationItems : [],
    stationLook: state.stationEnabled ? state.stationLook : null,
    minElevationDeg: state.minElevationDeg,
    showFootprint: state.showFootprint2d,
    showSwathCorridor: state.showSwathCorridor2d,
    baselineGroundTrack: state.baselineOrbit?.groundTrack || [],
    constellationData: state.constellationData,
    secondarySatellites: state.secondarySatellites,
    hoverTrackPoint: state.hoverTrackPoint,
    ghostSubPoint: state.hoverProfileSample
  });
}

function drawOrbitProfileChart() {
  profileChartRenderer.render(els.orbitProfileCanvas, {
    theme: state.theme,
    profileMode: state.profileMode,
    orbitProfile: state.orbitProfile,
    orbitResult: state.orbitResult,
    hoverProfileSample: state.hoverProfileSample
  });
}

function drawSkyplotView() {
  if (!els.skyplotCanvas) return;
  const selPass = state.passes[state.selectedPassIndex] || state.passes[0] || null;
  drawPolarSkyplot(els.skyplotCanvas, prepareHiDPICanvas, {
    theme: state.theme,
    stationEnabled: state.stationEnabled,
    selectedPass: selPass,
    currentLook: state.stationLook,
    minElevationDeg: state.minElevationDeg
  });
  if (els.skyplotCaption) {
    const caption = !state.stationEnabled
      ? "纯轨道净空模式 (测站关闭)"
      : selPass
      ? `过境 #${(state.passes.indexOf(selPass) + 1) || 1} · 峰值 ${fmt(selPass.maxElevationDeg, 1)}°${
          selPass.opticalVisible ? " [光学]" : ""
        }`
      : state.stationLook?.elevationDeg >= 0
      ? `实时 El +${fmt(state.stationLook.elevationDeg, 1)}° · Az ${Math.round(state.stationLook.azimuthDeg)}°`
      : "极坐标 Az-El 雷达天顶图";
    setTextIfChanged(els.skyplotCaption, caption);
  }
}

function getEffectiveTimeWarp() {
  if (state.timeWarpMode === "auto" && state.orbitResult) {
    if (state.maneuverDemoActive) {
      const m = state.maneuverStageInfo || evaluateManeuverTrajectoryAt(state.orbitResult, state.maneuverElapsedSec);
      const targetWallSec = m.stage === 1 ? 4.5 : m.stage === 2 ? 14.0 : 7.5;
      return Math.max(25, (m.stageDurSec || state.orbitResult.kinematics.periodSec) / targetWallSec);
    }
    return Math.max(30, state.orbitResult.kinematics.periodSec / 25);
  }
  return state.timeWarp;
}

// Animation Loop
let lastFrameMs = performance.now();
function animate(nowMs) {
  const dtRealSec = Math.min(0.1, (nowMs - lastFrameMs) / 1000);
  lastFrameMs = nowMs;

  if (!document.hidden && state.playing && !state.scrubbingTimeline && state.orbitResult) {
    const dtSim = dtRealSec * getEffectiveTimeWarp();
    state.simElapsedSec += dtSim;
    if (state.maneuverDemoActive) {
      state.maneuverElapsedSec += dtSim;
    }

    let overrideVec = null;
    if (!state.maneuverDemoActive && state.sourceMode === "tle" && state.activeTleRaw) {
      try {
        const prop = propagateTLEToState(state.activeTleRaw, new Date(getSimUtcMs()));
        // Keep mean shape stable while updating instantaneous angular orientation & exact SGP4 state vector
        state.raanDeg = prop.elements.raanDeg;
        state.argPerigeeDeg = prop.elements.argPerigeeDeg;
        state.trueAnomalyDeg = prop.elements.trueAnomalyDeg;
        overrideVec = prop;
      } catch {
        // Fallback to analytical Keplerian + J2 step
      }
    }

    if (!overrideVec && !state.maneuverDemoActive) {
      const { meanMotionRadPerSec } = state.orbitResult.kinematics;
      const { eccentricity, meanAnomalyDeg } = state.orbitResult.elements;
      const { nodalPrecessionDegPerDay, apsidalRotationDegPerDay } = state.orbitResult.perturbations;

      const Mnext = (meanAnomalyDeg * DEG2RAD + meanMotionRadPerSec * dtSim) % (2 * Math.PI);
      const Enext = solveKepler(Mnext, eccentricity);
      state.trueAnomalyDeg = trueFromEccentric(Enext, eccentricity) * RAD2DEG;
      state.raanDeg = (state.raanDeg + (nodalPrecessionDegPerDay / EARTH.SOLAR_DAY) * dtSim + 360) % 360;
      state.argPerigeeDeg = (state.argPerigeeDeg + (apsidalRotationDegPerDay / EARTH.SOLAR_DAY) * dtSim + 360) % 360;
    }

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
      targetAltKm: state.targetAltKm,
      targetInclinationDeg: state.targetInclinationDeg,
      ispSec: state.ispSec,
      spacecraftMassKg: state.spacecraftMassKg,
      thrustMN: state.thrustMN,
      spaceWeather: state.spaceWeather
    });
    if (overrideVec) {
      res.instantaneous.rEciKm = overrideVec.rEciKm;
      res.instantaneous.vEciKmS = overrideVec.vEciKmS;
      res.instantaneous.radiusKm = Math.hypot(...overrideVec.rEciKm);
      res.instantaneous.speedKmS = Math.hypot(...overrideVec.vEciKmS);
    }
    applyManeuverDemoOverride(res);
    updateEnvironmentAtSimTime(res);
    state.orbitResult = res;

    if (nowMs - state.lastTrackRefreshMs > 550) {
      state.groundTrack =
        state.sourceMode === "tle" && state.activeTleRaw
          ? sampleTLEGroundTrack(state.activeTleRaw, getSimUtcMs(), 2.2, 110)
          : sampleGroundTrack(res, 2.2, 120, state.gmstRad);
      state.lastTrackRefreshMs = nowMs;
    }

    if (nowMs - state.lastTelemetryUiMs > 85) {
      const orbitTabVisible =
        state.visibleCards.console &&
        (state.layoutMode === "split" || !state.leftDrawerCollapsed) &&
        state.workbenchTab === "orbit";
      if (orbitTabVisible) {
        if (document.activeElement !== els.trueAnomaly) {
          els.trueAnomaly.value = fmt(state.trueAnomalyDeg, 1);
        }
        els.trueAnomalyRange.value = state.trueAnomalyDeg;
      }
      updateTelemetryUI(res);
      state.lastTelemetryUiMs = nowMs;
    }

    dirty.view3d = true;
    if (nowMs - dirty.lastMapAnimMs > 38) {
      dirty.map2d = true;
      dirty.lastMapAnimMs = nowMs;
    }
    if (nowMs - dirty.lastChartAnimMs > 150) {
      dirty.profile = true;
      if (state.stationEnabled) dirty.skyplot = true;
      dirty.lastChartAnimMs = nowMs;
    }
  }

  if (!document.hidden) {
    if (dirty.view3d || dirty.dampingFramesLeft > 0) {
      const camMoved = renderActive3DView();
      dirty.view3d = false;
      if (camMoved) {
        dirty.dampingFramesLeft = Math.max(dirty.dampingFramesLeft - 1, 1);
      } else if (dirty.dampingFramesLeft > 0) {
        dirty.dampingFramesLeft -= 1;
      }
    }
    if (dirty.map2d) {
      if (state.visibleCards.map2d && !state.collapsedCards.map2d) drawGroundTrackMap();
      dirty.map2d = false;
    }
    if (dirty.profile) {
      if (state.visibleCards.profile && !state.collapsedCards.profile) drawOrbitProfileChart();
      dirty.profile = false;
    }
    if (dirty.skyplot) {
      if (state.visibleCards.passRadar && !state.collapsedCards.passRadar) drawSkyplotView();
      dirty.skyplot = false;
    }
  }
  requestAnimationFrame(animate);
}

async function checkEdgeHealth() {
  try {
    const resp = await fetch("/api/health");
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    els.edgeBadgeText.textContent = `Edge · ${data.colo} (${data.country})${data.kvBound ? " · KV" : ""}`;
  } catch {
    els.edgeBadgeText.textContent = "本地离线引擎";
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
        targetAltKm: state.targetAltKm,
        targetInclinationDeg: state.targetInclinationDeg,
        ispSec: state.ispSec,
        spacecraftMassKg: state.spacecraftMassKg,
        thrustMN: state.thrustMN,
        spaceWeather: state.spaceWeather
      })
    });
    const data = await resp.json();
    if (!data.ok) throw new Error(data.error || "Edge error");
    const r = data.result;
    const warnSuffix = data.warnings?.length ? ` | 提示: ${data.warnings.join("；")}` : "";
    els.edgeVerifyOutput.textContent =
      `[Edge 节点 ${data.colo} 校核通过] ` +
      `T = ${fmt(r.kinematics.periodMin, 3)} min | ` +
      `${r.hohmann.isLowThrust ? "Edelbaum" : "Hohmann"} Δv = ${fmt(r.hohmann.activeDvKmS, 3)} km/s ` +
      `(工质占比 ${fmt(r.hohmann.propellantMassFraction * 100, 1)}%)` +
      warnSuffix;
  } catch (err) {
    els.edgeVerifyOutput.textContent = `Edge 校核失败：${err.message}`;
  }
}

async function runEdgeConjunctionScreen() {
  if (!els.edgeCpaOutput || !state.orbitResult) return;
  els.edgeCpaOutput.classList.remove("hidden");
  els.edgeCpaOutput.innerHTML = `<div class="isl-row"><span>正在通过 Cloudflare Edge 筛查未来 48h 同高度层在轨目标…</span></div>`;

  const simUtcMs = getSimUtcMs();
  const secPool = getSecondaryCatalogPool();
  const activeSecCatnrs = state.secondarySatIds
    .map(id => secPool.get(id)?.catnr)
    .filter(n => Number.isInteger(n) && n > 0);

  let results = [];
  let sourceTag = "EDGE";
  try {
    const payload = {
      screenCatalog: true,
      hours: 48,
      startUtcMs: simUtcMs,
      catnrA: state.sourceMode === "tle" ? state.activeCatnr : 0,
      primaryTle: state.sourceMode === "tle" ? state.activeTleRaw : "",
      secondaryCatnrs: activeSecCatnrs,
      primaryOrbit: {
        mode: state.mode,
        perigeeAltKm: state.perigeeAltKm,
        apogeeAltKm: state.apogeeAltKm,
        semiMajorAxisKm: state.semiMajorAxisKm,
        eccentricity: state.eccentricity,
        inclinationDeg: state.inclinationDeg,
        raanDeg: state.raanDeg,
        argPerigeeDeg: state.argPerigeeDeg,
        trueAnomalyDeg: state.trueAnomalyDeg
      }
    };
    const resp = await fetch("/api/conjunction", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await resp.json();
    if (!data.ok || !Array.isArray(data.results)) throw new Error(data.error || "CPA screen failed");
    results = data.results;
    sourceTag = `${data.colo || "EDGE"} · 库容 ${data.catalogSize || results.length} 星`;
  } catch {
    // Resilient offline fallback offloaded to Background Web Worker!
    sourceTag = "本地 Worker 离线引擎";
    try {
      results = await runWorkerJob("offlineCpaScreen", {
        isTle: state.sourceMode === "tle" && Boolean(state.activeTleRaw),
        activeTleRaw: state.activeTleRaw,
        activeCatnr: state.activeCatnr,
        orbitResult: state.orbitResult,
        candidates: Array.from(secPool.values()),
        startUtcMs: simUtcMs,
        hours: 48
      });
    } catch {
      results = [];
    }
  }

  state.edgeCpaResults = results;
  if (!results.length) {
    els.edgeCpaOutput.innerHTML = `<div class="isl-row"><span>未来 48h 未检出同高度层交会目标</span></div>`;
    return;
  }

  els.edgeCpaOutput.innerHTML =
    `<div class="isl-row" style="color:var(--cyan-strong);border-bottom:1px solid var(--border-subtle);padding-bottom:3px;">
      <span>[48h 交会预警 TOP ${results.length}]</span>
      <span>${sourceTag}</span>
    </div>` +
    results
      .map((r, idx) => {
        const alertCls = r.minRangeKm < 150 || r.riskLevel === "red" ? "cpa-alert" : "";
        const shortName = r.name.split("·")[0].trim().slice(0, 12);
        const camHint = r.cam
          ? ` · 规避 Δv ${fmt(r.cam.dvCmS, 1)}cm/s (${Math.round(r.cam.propellantGrams)}g)`
          : "";
        return `
        <div class="isl-row isl-cpa-row ${alertCls}">
          <span>#${r.catnr} ${shortName} · <strong>${r.minRangeKm < 100 ? fmt(r.minRangeKm, 1) : Math.round(r.minRangeKm)} km</strong> ${formatPcBadge(r)}${camHint}</span>
          <button type="button" class="cpa-jump-btn" data-edge-cpa-idx="${idx}" title="加入副星并跳转至 ${formatPassTimeShort(r.cpaUtcMs)} 观看三维最近交会矢量与 RIC 误差椭球">同屏交会</button>
        </div>`;
      })
      .join("");
}

// Initialize Application
applyFxModeUI(state.fxMode);
applyLayoutModeUI(state.layoutMode);
applyThemeUI(state.theme);
applyCompactSlidersUI(state.compactSliders);
setupImmersivePointerGlow();
setupCardCenter();
syncCardVisibilityUI();
initPresetsAndCatalogs();
setupControls();
setupCanvasObservers();
if (!loadStateFromUrl()) {
  applyPreset(PRESET_ORBITS[0]);
}
hydrateCloudSnapshotIfPresent();
checkEdgeHealth();
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
requestAnimationFrame(animate);
