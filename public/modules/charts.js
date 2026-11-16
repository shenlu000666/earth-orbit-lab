import { DEG2RAD } from "../orbit-engine.js";
import { getThemePalette } from "./theme-palette.js";

function fmt(num, digits = 2) {
  return Number(num).toFixed(digits);
}

/**
 * Offscreen-cached 1-Orbit Altitude & Speed Profile Chart Renderer
 * Static dual-axis curves & umbra bands are cached to an offscreen canvas and only redrawn when profile changes.
 */
export function createProfileChartRenderer(prepareHiDPICanvas) {
  let cachedLayer = null;
  let cachedKey = "";

  function ensureStaticProfileLayer(W, H, dpr, theme, samples, periodSec) {
    const firstAlt = samples[0]?.altKm?.toFixed(2) || "0";
    const midAlt = samples[Math.floor(samples.length / 2)]?.altKm?.toFixed(2) || "0";
    const key = `${W}x${H}@${dpr}:${theme}:${samples.length}:${firstAlt}:${midAlt}:${Math.round(periodSec)}`;
    if (cachedLayer && cachedKey === key) {
      return cachedLayer;
    }

    const pal = getThemePalette(theme);
    const off = document.createElement("canvas");
    off.width = Math.round(W * dpr);
    off.height = Math.round(H * dpr);
    const octx = off.getContext("2d");
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);

    octx.fillStyle = pal.chartBg;
    octx.fillRect(0, 0, W, H);

    const padL = 48;
    const padR = 48;
    const padT = 18;
    const padB = 26;
    const plotW = Math.max(60, W - padL - padR);
    const plotH = Math.max(50, H - padT - padB);

    let minAlt = Infinity;
    let maxAlt = -Infinity;
    let minSpd = Infinity;
    let maxSpd = -Infinity;
    for (const s of samples) {
      if (s.altKm < minAlt) minAlt = s.altKm;
      if (s.altKm > maxAlt) maxAlt = s.altKm;
      if (s.speedKmS < minSpd) minSpd = s.speedKmS;
      if (s.speedKmS > maxSpd) maxSpd = s.speedKmS;
    }
    const altSpan = Math.max(20, maxAlt - minAlt);
    const spdSpan = Math.max(0.08, maxSpd - minSpd);
    minAlt = Math.max(0, minAlt - altSpan * 0.1);
    maxAlt += altSpan * 0.1;
    minSpd = Math.max(0, minSpd - spdSpan * 0.12);
    maxSpd += spdSpan * 0.12;

    octx.fillStyle = pal.chartShadowFill;
    for (let i = 0; i < samples.length - 1; i++) {
      if (samples[i].inShadow) {
        const x0 = padL + (i / (samples.length - 1)) * plotW;
        const x1 = padL + ((i + 1) / (samples.length - 1)) * plotW;
        octx.fillRect(x0, padT, x1 - x0 + 0.6, plotH);
      }
    }

    octx.strokeStyle = pal.chartGrid;
    octx.lineWidth = 1;
    for (let g = 0; g <= 3; g++) {
      const y = padT + (g / 3) * plotH;
      octx.beginPath();
      octx.moveTo(padL, y);
      octx.lineTo(padL + plotW, y);
      octx.stroke();
    }

    // Altitude curve
    octx.strokeStyle = pal.chartAltLine;
    octx.lineWidth = 2.0;
    octx.beginPath();
    samples.forEach((s, idx) => {
      const x = padL + (idx / (samples.length - 1)) * plotW;
      const y = padT + (1 - (s.altKm - minAlt) / (maxAlt - minAlt)) * plotH;
      if (idx === 0) octx.moveTo(x, y);
      else octx.lineTo(x, y);
    });
    octx.stroke();

    // Speed curve
    octx.strokeStyle = pal.chartSpdLine;
    octx.lineWidth = 1.9;
    octx.beginPath();
    samples.forEach((s, idx) => {
      const x = padL + (idx / (samples.length - 1)) * plotW;
      const y = padT + (1 - (s.speedKmS - minSpd) / (maxSpd - minSpd)) * plotH;
      if (idx === 0) octx.moveTo(x, y);
      else octx.lineTo(x, y);
    });
    octx.stroke();

    octx.font = "10px 'JetBrains Mono', Consolas, monospace";
    octx.fillStyle = pal.chartAltLine;
    octx.fillText(`${Math.round(maxAlt)}`, 6, padT + 8);
    octx.fillText(`${Math.round(minAlt)} km`, 4, padT + plotH);

    octx.fillStyle = pal.chartSpdLine;
    octx.fillText(`${fmt(maxSpd, 2)}`, padL + plotW + 5, padT + 8);
    octx.fillText(`${fmt(minSpd, 2)} km/s`, padL + plotW + 4, padT + plotH);

    octx.fillStyle = pal.axisLabel;
    octx.fillText("t=0", padL, H - 7);
    octx.fillText("T/2", padL + plotW * 0.46, H - 7);
    octx.fillText(`T=${fmt(periodSec / 60, 1)}m`, padL + plotW - 52, H - 7);

    cachedLayer = off;
    cachedKey = key;
    return off;
  }

  function render(canvas, { theme = "dark", orbitProfile, orbitResult, hoverProfileSample }) {
    const { ctx, W, H, dpr } = prepareHiDPICanvas(canvas, 680 / 200);
    const samples = orbitProfile?.samples || [];
    if (!samples.length || !orbitResult) {
      ctx.clearRect(0, 0, W, H);
      return;
    }

    const pal = getThemePalette(theme);
    const periodSec = orbitResult.kinematics.periodSec || 1;
    const base = ensureStaticProfileLayer(W, H, dpr, theme, samples, periodSec);
    ctx.drawImage(base, 0, 0, W, H);

    const padL = 48;
    const padR = 48;
    const padT = 18;
    const padB = 26;
    const plotW = Math.max(60, W - padL - padR);
    const plotH = Math.max(50, H - padT - padB);

    const curFrac = Math.max(0, Math.min(1, orbitResult.instantaneous.timeSincePerigeeSec / periodSec));
    const curX = padL + curFrac * plotW;
    ctx.strokeStyle = pal.chartCursor;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(curX, padT);
    ctx.lineTo(curX, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    if (hoverProfileSample) {
      const hx = padL + hoverProfileSample.frac * plotW;
      ctx.strokeStyle = pal.chartAltLine;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, padT + plotH);
      ctx.stroke();
    }
  }

  return { render };
}

/**
 * Polar Azimuth-Elevation Radar Skyplot Renderer for Ground Station Pass Visualization
 */
export function drawPolarSkyplot(canvas, prepareHiDPICanvas, {
  theme = "dark",
  stationEnabled = true,
  selectedPass = null,
  currentLook = null,
  minElevationDeg = 10
}) {
  if (!canvas) return;
  const { ctx, W, H } = prepareHiDPICanvas(canvas, 1);
  const pal = getThemePalette(theme);
  ctx.fillStyle = pal.skyBg;
  ctx.fillRect(0, 0, W, H);

  const cx = W * 0.5;
  const cy = H * 0.52;
  const R = Math.max(36, Math.min(W, H) * 0.41);

  if (!stationEnabled) {
    ctx.strokeStyle = pal.skyRing;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = pal.axisLabel;
    ctx.font = "bold 11px 'JetBrains Mono', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("地面测站已关闭", cx, cy - 3);
    ctx.font = "10px sans-serif";
    ctx.fillText("纯轨道净空模式", cx, cy + 14);
    ctx.textAlign = "left";
    return;
  }

  const azElToXY = (azDeg, elDeg) => {
    const r = R * (1 - Math.max(0, Math.min(90, elDeg)) / 90);
    const azRad = azDeg * DEG2RAD;
    return [cx + r * Math.sin(azRad), cy - r * Math.cos(azRad)];
  };

  // Masked usable sky dome fill
  const maskR = R * (1 - Math.max(0, Math.min(85, minElevationDeg)) / 90);
  ctx.fillStyle = pal.skyMaskFill;
  ctx.beginPath();
  ctx.arc(cx, cy, maskR, 0, Math.PI * 2);
  ctx.fill();

  // Elevation concentric rings: 0°, 30°, 60°
  ctx.strokeStyle = pal.skyRing;
  ctx.lineWidth = 1;
  for (const elRing of [0, 30, 60]) {
    const rr = R * (1 - elRing / 90);
    ctx.beginPath();
    ctx.arc(cx, cy, rr, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Minimum elevation dashed ring
  if (minElevationDeg > 1) {
    ctx.save();
    ctx.strokeStyle = pal.stationActive;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(cx, cy, maskR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // N-S / E-W crosshairs
  ctx.strokeStyle = pal.skyRing;
  ctx.beginPath();
  ctx.moveTo(cx - R, cy);
  ctx.lineTo(cx + R, cy);
  ctx.moveTo(cx, cy - R);
  ctx.lineTo(cx, cy + R);
  ctx.stroke();

  // Cardinal labels
  ctx.fillStyle = pal.axisLabel;
  ctx.font = "bold 10px 'JetBrains Mono', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("N 0°", cx, cy - R - 5);
  ctx.fillText("S 180°", cx, cy + R + 12);
  ctx.fillText("E", cx + R + 9, cy + 3);
  ctx.fillText("W", cx - R - 9, cy + 3);
  ctx.textAlign = "left";

  // Selected Pass Sky Arc (gold = sunlit, indigo = eclipsed)
  if (selectedPass && selectedPass.skyArc?.length > 1) {
    const arc = selectedPass.skyArc;
    for (let i = 0; i < arc.length - 1; i++) {
      const a = arc[i];
      const b = arc[i + 1];
      const [x1, y1] = azElToXY(a.azDeg, a.elDeg);
      const [x2, y2] = azElToXY(b.azDeg, b.elDeg);
      ctx.save();
      ctx.strokeStyle = a.sunlit ? pal.skySunlitArc : pal.skyShadowArc;
      ctx.lineWidth = 2.2;
      if (!a.sunlit) ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
    }

    // AOS & LOS markers
    const [aosX, aosY] = azElToXY(arc[0].azDeg, arc[0].elDeg);
    const [losX, losY] = azElToXY(arc[arc.length - 1].azDeg, arc[arc.length - 1].elDeg);
    ctx.fillStyle = pal.stationActive;
    ctx.beginPath();
    ctx.arc(aosX, aosY, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fb7185";
    ctx.beginPath();
    ctx.arc(losX, losY, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Live satellite sky position if above horizon
  if (currentLook && currentLook.elevationDeg >= 0) {
    const [lx, ly] = azElToXY(currentLook.azimuthDeg, currentLook.elevationDeg);
    ctx.fillStyle = pal.satHalo;
    ctx.beginPath();
    ctx.arc(lx, ly, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.satCore;
    ctx.beginPath();
    ctx.arc(lx, ly, 4.3, 0, Math.PI * 2);
    ctx.fill();
  }
}
