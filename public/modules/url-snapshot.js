/**
 * URL Query-String & Cloudflare KV Engineering Snapshot Codec (`v9.0`)
 * Extracted from `app.js` for clean modular separation.
 */
import { WORKSPACE_CARDS } from "./cards-config.js";

function fmt(num, digits = 2) {
  return Number(num).toFixed(digits);
}

export function buildShareUrlFromState(state, activeSta) {
  const url = new URL(window.location.href);
  const p = url.searchParams;
  p.delete("preset");
  p.delete("s");

  if (state.sourceMode === "tle") {
    p.set("src", "tle");
    p.set("catnr", String(state.activeCatnr));
  } else {
    p.delete("src");
    p.delete("catnr");
  }

  p.set("mode", state.mode);
  if (state.mode === "kepler") {
    p.set("a", fmt(state.semiMajorAxisKm, 2));
    p.set("e", fmt(state.eccentricity, 5));
    p.delete("hp");
    p.delete("ha");
  } else {
    p.set("hp", fmt(state.perigeeAltKm, 1));
    p.set("ha", fmt(state.apogeeAltKm, 1));
    p.delete("a");
    p.delete("e");
  }
  p.set("inc", fmt(state.inclinationDeg, 2));
  p.set("raan", fmt(state.raanDeg, 1));
  p.set("argp", fmt(state.argPerigeeDeg, 1));
  p.set("nu", fmt(state.trueAnomalyDeg, 1));
  p.set("target", String(Math.round(state.targetAltKm)));
  p.set("tinc", fmt(state.targetInclinationDeg, 1));
  p.set("isp", String(Math.round(state.ispSec)));
  p.set("sta", state.stationId);
  if (!state.stationEnabled) p.set("st_on", "0");
  else p.delete("st_on");

  if (activeSta && (state.stationId === "custom" || state.userStations.some(u => u.id === state.stationId))) {
    p.set("clat", fmt(activeSta.latDeg, 2));
    p.set("clon", fmt(activeSta.lonDeg, 2));
  } else {
    p.delete("clat");
    p.delete("clon");
  }
  p.set("el", String(Math.round(state.minElevationDeg)));
  if (state.walkerId !== "single") p.set("wk", state.walkerId);
  else p.delete("wk");
  if (state.spaceWeather && state.spaceWeather !== "nominal") p.set("wx", state.spaceWeather);
  else p.delete("wx");
  if (state.theme === "paper") p.set("theme", "paper");
  else p.delete("theme");
  if (state.fxMode === "minimal") p.set("fx", "minimal");
  else p.delete("fx");
  const hiddenIds = WORKSPACE_CARDS.filter(c => !state.visibleCards[c.id]).map(c => c.id);
  if (hiddenIds.length > 0) p.set("hide", hiddenIds.join(","));
  else p.delete("hide");
  return url.toString();
}

export function buildEngineeringSnapshotFromState(state) {
  return {
    v: 9,
    theme: state.theme,
    fxMode: state.fxMode,
    layoutMode: state.layoutMode,
    visibleCards: state.visibleCards,
    tzMode: state.tzMode,
    spaceWeather: state.spaceWeather,
    sourceMode: state.sourceMode,
    activeTleRaw: state.activeTleRaw,
    activeTleName: state.activeTleName,
    activeCatnr: state.activeCatnr,
    mode: state.mode,
    activePresetId: state.activePresetId,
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
    stationEnabled: state.stationEnabled,
    stationId: state.stationId,
    customStation: state.customStation,
    userStations: state.userStations,
    networkStationIds: state.networkStationIds,
    rfFreqMhz: state.rfFreqMhz,
    cameraFrame: state.cameraFrame,
    minElevationDeg: state.minElevationDeg,
    walkerId: state.walkerId,
    secondarySatIds: state.secondarySatIds,
    customSecondarySats: state.customSecondarySats,
    showSwathCorridor2d: state.showSwathCorridor2d,
    showLvlhRibbon: state.showLvlhRibbon,
    epochUtcMs: state.epochUtcMs,
    simElapsedSec: state.simElapsedSec
  };
}
