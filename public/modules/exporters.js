import {
  generateEphemerisCSV,
  generateCCSDS_OEM,
  generatePassCalendarICS
} from "../orbit-engine.js";
import { propagateTLEToState, generateTLEEphemerisCSV } from "../tle-propagator.js";
import { getThemePalette } from "./theme-palette.js";

function fmt(num, digits = 2) {
  return Number(num).toFixed(digits);
}

export function downloadTextBlob(content, filename, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportEphemerisCSV({ state, simMs }) {
  if (!state.orbitResult) return;
  const csv =
    state.sourceMode === "tle" && state.activeTleRaw
      ? generateTLEEphemerisCSV(state.activeTleRaw, simMs, 2.0, 200)
      : generateEphemerisCSV(state.orbitResult, simMs, 2.0, 200);
  downloadTextBlob(
    csv,
    `earth-orbit-ephemeris-${new Date(simMs).toISOString().slice(0, 10)}.csv`,
    "text/csv;charset=utf-8"
  );
}

export function exportCCSDSOem({ state, simMs }) {
  if (!state.orbitResult) return;
  const isTle = state.sourceMode === "tle" && state.activeTleRaw;
  const oem = generateCCSDS_OEM(state.orbitResult, {
    objectName: isTle ? state.activeTleName : state.activePresetId.toUpperCase() || "CUSTOM-SAT",
    objectId: isTle ? `NORAD-${state.activeCatnr}` : "2026-LAB",
    refFrame: isTle ? "TEME" : "EME2000",
    startUtcMs: simMs,
    numOrbits: 2.0,
    steps: 160,
    evalStateAt: isTle ? dtDate => propagateTLEToState(state.activeTleRaw, dtDate) : null
  });
  downloadTextBlob(oem, `orbit-ephemeris-${Date.now()}.oem`, "text/plain;charset=utf-8");
}

export function exportPassCalendarIcs({ state, station }) {
  if (!state.orbitResult) return;
  const satLabel =
    state.sourceMode === "tle" ? state.activeTleName : state.orbitResult.regime.split("·")[0].trim();
  const ics = generatePassCalendarICS(state.passes, {
    satName: satLabel,
    stationName: station.name
  });
  downloadTextBlob(ics, `satellite-passes-${station.id}.ics`, "text/calendar;charset=utf-8");
}

export function exportCompositeSnapshotPNG({
  state,
  simClockText,
  src3dCanvas,
  groundTrackCanvas,
  orbitProfileCanvas
}) {
  if (!state.orbitResult) return;
  const pal = getThemePalette(state.theme);
  const out = document.createElement("canvas");
  out.width = 1600;
  out.height = 900;
  const ctx = out.getContext("2d");

  ctx.fillStyle = pal.snapshotBg;
  ctx.fillRect(0, 0, out.width, out.height);

  ctx.fillStyle = pal.snapshotTitle;
  ctx.font = "bold 24px sans-serif";
  ctx.fillText("Earth Orbit Lab v3.0 · 地球卫星轨道与测控仿真科研快照", 36, 46);

  const el = state.orbitResult.elements;
  const kin = state.orbitResult.kinematics;
  const hoh = state.orbitResult.hohmann;
  ctx.fillStyle = pal.snapshotSubtitle;
  ctx.font = "15px monospace";
  ctx.fillText(
    `${simClockText} | ${fmt(el.perigeeAltKm, 0)}×${fmt(el.apogeeAltKm, 0)} km | i=${fmt(
      el.inclinationDeg,
      2
    )}° | T=${fmt(kin.periodMin, 2)} min | ${hoh.isLowThrust ? "Edelbaum" : "Hohmann"} Δv=${fmt(
      hoh.activeDvKmS,
      3
    )} km/s`,
    36,
    78
  );

  ctx.strokeStyle = pal.snapshotBorder;
  ctx.lineWidth = 1.5;

  ctx.drawImage(src3dCanvas, 36, 104, 750, 458);
  ctx.strokeRect(36, 104, 750, 458);

  ctx.drawImage(groundTrackCanvas, 814, 104, 750, 458);
  ctx.strokeRect(814, 104, 750, 458);

  ctx.drawImage(orbitProfileCanvas, 36, 592, 1528, 272);
  ctx.strokeRect(36, 592, 1528, 272);

  const a = document.createElement("a");
  a.href = out.toDataURL("image/png");
  a.download = `earth-orbit-snapshot-${state.theme}-${Date.now()}.png`;
  a.click();
}
