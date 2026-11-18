import {
  DEG2RAD,
  generateEphemerisCSV,
  generateCCSDS_OEM,
  generatePassCalendarICS
} from "../orbit-engine.js";
import { propagateTLEToState, generateTLEEphemerisCSV } from "../tle-propagator.js";
import { getThemePalette } from "./theme-palette.js";

function fmt(num, digits = 2) {
  return Number(num).toFixed(digits);
}

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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
    stationName: station ? station.name : "地面测控站"
  });
  downloadTextBlob(ics, `satellite-passes-${station ? station.id : "station"}.ics`, "text/calendar;charset=utf-8");
}

/**
 * Generate pure-vector publication-grade dual-panel SVG figure (1-Orbit Profile + Polar Az-El Skyplot)
 */
export function generateAcademicVectorSVG({ state, station }) {
  const res = state.orbitResult;
  if (!res) return "";
  const isPaper = state.theme === "paper";
  const bg = isPaper ? "#ffffff" : "#070e20";
  const cardBg = isPaper ? "#f8fafc" : "#0b152d";
  const border = isPaper ? "#cbd5e1" : "#1e3a5f";
  const textMain = isPaper ? "#0f172a" : "#f1f5f9";
  const textSub = isPaper ? "#475569" : "#94a3b8";
  const colAlt = isPaper ? "#0284c7" : "#38bdf8";
  const colSpd = isPaper ? "#d97706" : "#f59e0b";
  const colUmbra = isPaper ? "rgba(99,102,241,0.16)" : "rgba(99,102,241,0.28)";
  const colPass = isPaper ? "#059669" : "#34d399";

  const el = res.elements;
  const kin = res.kinematics;
  const samples = state.orbitProfile?.samples || [];

  // Panel A: Profile Chart (x=48..750, y=96..386)
  const pX = 64, pY = 104, pW = 660, pH = 264;
  let altPath = "";
  let spdPath = "";
  let umbraRects = "";
  let minAlt = 0, maxAlt = 1000, minSpd = 0, maxSpd = 8;

  if (samples.length > 1) {
    minAlt = Math.min(...samples.map(s => s.altKm));
    maxAlt = Math.max(...samples.map(s => s.altKm));
    minSpd = Math.min(...samples.map(s => s.speedKmS));
    maxSpd = Math.max(...samples.map(s => s.speedKmS));
    const aSpan = Math.max(20, maxAlt - minAlt);
    const sSpan = Math.max(0.08, maxSpd - minSpd);
    minAlt = Math.max(0, minAlt - aSpan * 0.1);
    maxAlt += aSpan * 0.1;
    minSpd = Math.max(0, minSpd - sSpan * 0.12);
    maxSpd += sSpan * 0.12;

    const aPts = [];
    const sPts = [];
    const segW = pW / (samples.length - 1);
    samples.forEach((s, i) => {
      const x = pX + i * segW;
      const ya = pY + (1 - (s.altKm - minAlt) / (maxAlt - minAlt)) * pH;
      const ys = pY + (1 - (s.speedKmS - minSpd) / (maxSpd - minSpd)) * pH;
      aPts.push(`${i === 0 ? "M" : "L"}${x.toFixed(2)},${ya.toFixed(2)}`);
      sPts.push(`${i === 0 ? "M" : "L"}${x.toFixed(2)},${ys.toFixed(2)}`);
      if (s.inShadow && i < samples.length - 1) {
        umbraRects += `<rect x="${x.toFixed(2)}" y="${pY}" width="${(segW + 0.5).toFixed(2)}" height="${pH}" fill="${colUmbra}"/>`;
      }
    });
    altPath = aPts.join(" ");
    spdPath = sPts.join(" ");
  }

  // Panel B: Polar Az-El Skyplot (center cx=980, cy=238, R=126)
  const cx = 980, cy = 240, R = 124;
  const maskR = R * (1 - Math.max(0, Math.min(85, state.minElevationDeg || 10)) / 90);
  let skyArcSvg = "";
  const selPass = state.passes?.[state.selectedPassIndex] || state.passes?.[0] || null;
  if (state.stationEnabled && selPass?.skyArc?.length > 1) {
    const pts = selPass.skyArc.map((pt, idx) => {
      const r = R * (1 - Math.max(0, Math.min(90, pt.elDeg)) / 90);
      const az = pt.azDeg * DEG2RAD;
      const x = cx + r * Math.sin(az);
      const y = cy - r * Math.cos(az);
      return `${idx === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`;
    });
    skyArcSvg = `<path d="${pts.join(" ")}" fill="none" stroke="${colPass}" stroke-width="2.6" stroke-linecap="round"/>`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="440" viewBox="0 0 1200 440">
  <rect width="1200" height="440" fill="${bg}"/>
  <text x="36" y="38" fill="${textMain}" font-family="sans-serif" font-size="20" font-weight="bold">Earth Orbit Lab v10.0 · 轨道演化剖面与极坐标天顶矢量图</text>
  <text x="36" y="62" fill="${textSub}" font-family="monospace" font-size="13">${fmt(el.perigeeAltKm, 1)} × ${fmt(el.apogeeAltKm, 1)} km | i = ${fmt(el.inclinationDeg, 2)}° | e = ${fmt(el.eccentricity, 5)} | T = ${fmt(kin.periodMin, 2)} min | 地影 = ${fmt(state.orbitProfile?.exactEclipseMin || 0, 1)} min</text>

  <!-- Panel A: 1-Orbit Profile -->
  <rect x="36" y="80" width="738" height="330" rx="10" fill="${cardBg}" stroke="${border}"/>
  ${umbraRects}
  <g stroke="${border}" stroke-dasharray="3,3" stroke-width="1">
    <line x1="${pX}" y1="${pY}" x2="${pX + pW}" y2="${pY}"/>
    <line x1="${pX}" y1="${pY + pH * 0.5}" x2="${pX + pW}" y2="${pY + pH * 0.5}"/>
    <line x1="${pX}" y1="${pY + pH}" x2="${pX + pW}" y2="${pY + pH}"/>
  </g>
  <path d="${altPath}" fill="none" stroke="${colAlt}" stroke-width="2.3"/>
  <path d="${spdPath}" fill="none" stroke="${colSpd}" stroke-width="2.1"/>
  <text x="${pX - 6}" y="${pY + 8}" text-anchor="end" fill="${colAlt}" font-family="monospace" font-size="11">${Math.round(maxAlt)}</text>
  <text x="${pX - 6}" y="${pY + pH}" text-anchor="end" fill="${colAlt}" font-family="monospace" font-size="11">${Math.round(minAlt)}km</text>
  <text x="${pX + pW + 6}" y="${pY + 8}" fill="${colSpd}" font-family="monospace" font-size="11">${fmt(maxSpd, 2)}</text>
  <text x="${pX + pW + 6}" y="${pY + pH}" fill="${colSpd}" font-family="monospace" font-size="11">${fmt(minSpd, 2)}km/s</text>
  <text x="${pX}" y="${pY + pH + 22}" fill="${textSub}" font-family="monospace" font-size="11">t = 0 (近地点)</text>
  <text x="${pX + pW * 0.5}" y="${pY + pH + 22}" text-anchor="middle" fill="${textSub}" font-family="monospace" font-size="11">T / 2</text>
  <text x="${pX + pW}" y="${pY + pH + 22}" text-anchor="end" fill="${textSub}" font-family="monospace" font-size="11">T = ${fmt(kin.periodMin, 1)} min</text>

  <!-- Panel B: Polar Skyplot -->
  <rect x="796" y="80" width="368" height="330" rx="10" fill="${cardBg}" stroke="${border}"/>
  <circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${border}" stroke-width="1.2"/>
  <circle cx="${cx}" cy="${cy}" r="${(R * 2 / 3).toFixed(1)}" fill="none" stroke="${border}" stroke-width="1"/>
  <circle cx="${cx}" cy="${cy}" r="${(R / 3).toFixed(1)}" fill="none" stroke="${border}" stroke-width="1"/>
  <circle cx="${cx}" cy="${cy}" r="${maskR.toFixed(1)}" fill="none" stroke="${colPass}" stroke-dasharray="4,3" stroke-width="1.2"/>
  <line x1="${cx - R}" y1="${cy}" x2="${cx + R}" y2="${cy}" stroke="${border}"/>
  <line x1="${cx}" y1="${cy - R}" x2="${cx}" y2="${cy + R}" stroke="${border}"/>
  ${skyArcSvg}
  <text x="${cx}" y="${cy - R - 8}" text-anchor="middle" fill="${textSub}" font-family="monospace" font-size="11">N 0°</text>
  <text x="${cx}" y="${cy + R + 15}" text-anchor="middle" fill="${textSub}" font-family="monospace" font-size="11">S 180°</text>
  <text x="${cx + R + 12}" y="${cy + 4}" text-anchor="middle" fill="${textSub}" font-family="monospace" font-size="11">E</text>
  <text x="${cx - R - 12}" y="${cy + 4}" text-anchor="middle" fill="${textSub}" font-family="monospace" font-size="11">W</text>
  <text x="${cx}" y="396" text-anchor="middle" fill="${textSub}" font-family="sans-serif" font-size="12">${
    state.stationEnabled && station ? escapeXml(`${station.name} · 极坐标过境天顶图`) : "纯轨道模式（地面测站已关闭）"
  }</text>
</svg>
`;
}

export function exportAcademicVectorSVG({ state, station }) {
  const svg = generateAcademicVectorSVG({ state, station });
  if (!svg) return;
  downloadTextBlob(svg, `earth-orbit-vector-chart-${state.theme}-${Date.now()}.svg`, "image/svg+xml;charset=utf-8");
}

export function exportCompositeSnapshotPNG({
  state,
  simClockText,
  src3dCanvas,
  groundTrackCanvas,
  orbitProfileCanvas,
  skyplotCanvas = null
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
  ctx.fillText("Earth Orbit Lab v10.0 · 地球卫星轨道与测控仿真科研快照", 36, 46);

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

  if (skyplotCanvas) {
    ctx.drawImage(orbitProfileCanvas, 36, 592, 1232, 272);
    ctx.strokeRect(36, 592, 1232, 272);
    ctx.drawImage(skyplotCanvas, 1292, 592, 272, 272);
    ctx.strokeRect(1292, 592, 272, 272);
  } else {
    ctx.drawImage(orbitProfileCanvas, 36, 592, 1528, 272);
    ctx.strokeRect(36, 592, 1528, 272);
  }

  const a = document.createElement("a");
  a.href = out.toDataURL("image/png");
  a.download = `earth-orbit-snapshot-${state.theme}-${Date.now()}.png`;
  a.click();
}
