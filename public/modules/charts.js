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

  let cachedMeta = { minA: 0, maxA: 1000, minB: 0, maxB: 10, mode: "kinematics" };

  function getSeriesAccessors(mode) {
    if (mode === "rf") {
      return {
        valA: s => Number(s.linkMarginDb ?? -20),
        valB: s => Number(s.dopplerKhz ?? 0),
        unitA: "dB",
        unitB: "kHz",
        fmtA: v => `${v >= 0 ? "+" : ""}${fmt(v, 1)}`,
        fmtB: v => `${v >= 0 ? "+" : ""}${fmt(v, 1)}`,
        minSpanA: 8,
        minSpanB: 4,
        clampMinZeroA: false,
        clampMinZeroB: false
      };
    }
    if (mode === "eps") {
      return {
        valA: s => Number(s.batterySocPct ?? 90),
        valB: s => Number(s.solarPowerW ?? 0),
        unitA: "%SoC",
        unitB: "W",
        fmtA: v => `${fmt(v, 1)}`,
        fmtB: v => `${Math.round(v)}`,
        minSpanA: 6,
        minSpanB: 200,
        clampMinZeroA: true,
        clampMinZeroB: true
      };
    }
    return {
      valA: s => Number(s.altKm ?? 0),
      valB: s => Number(s.speedKmS ?? 0),
      unitA: "km",
      unitB: "km/s",
      fmtA: v => `${Math.round(v)}`,
      fmtB: v => `${fmt(v, 2)}`,
      minSpanA: 20,
      minSpanB: 0.08,
      clampMinZeroA: true,
      clampMinZeroB: true
    };
  }

  function ensureStaticProfileLayer(W, H, dpr, theme, samples, periodSec, mode = "kinematics") {
    const acc = getSeriesAccessors(mode);
    const firstA = acc.valA(samples[0] || {}).toFixed(2);
    const midA = acc.valA(samples[Math.floor(samples.length / 2)] || {}).toFixed(2);
    const firstB = acc.valB(samples[0] || {}).toFixed(2);
    const key = `${W}x${H}@${dpr}:${theme}:${mode}:${samples.length}:${firstA}:${midA}:${firstB}:${Math.round(periodSec)}`;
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

    const padL = 52;
    const padR = 64;
    const padT = 18;
    const padB = 26;
    const plotW = Math.max(60, W - padL - padR);
    const plotH = Math.max(50, H - padT - padB);

    let minA = Infinity;
    let maxA = -Infinity;
    let minB = Infinity;
    let maxB = -Infinity;
    let minAIdx = 0;
    let maxAIdx = 0;
    samples.forEach((s, i) => {
      const a = acc.valA(s);
      const b = acc.valB(s);
      if (a < minA) {
        minA = a;
        minAIdx = i;
      }
      if (a > maxA) {
        maxA = a;
        maxAIdx = i;
      }
      if (b < minB) minB = b;
      if (b > maxB) maxB = b;
    });
    const rawADelta = maxA - minA;
    const spanA = Math.max(acc.minSpanA, rawADelta);
    const spanB = Math.max(acc.minSpanB, maxB - minB);
    minA = acc.clampMinZeroA ? Math.max(0, minA - spanA * 0.14) : minA - spanA * 0.14;
    maxA = mode === "eps" ? Math.min(102, maxA + spanA * 0.16) : maxA + spanA * 0.16;
    if (maxA - minA < 1e-3) maxA = minA + 1;
    minB = acc.clampMinZeroB ? Math.max(0, minB - spanB * 0.14) : minB - spanB * 0.14;
    maxB += spanB * 0.16;
    if (maxB - minB < 1e-3) maxB = minB + 1;
    cachedMeta = { minA, maxA, minB, maxB, mode };

    // Conical Earth shadow umbra intervals
    octx.fillStyle = pal.chartShadowFill;
    for (let i = 0; i < samples.length - 1; i++) {
      if (samples[i].inShadow) {
        const x0 = padL + (i / (samples.length - 1)) * plotW;
        const x1 = padL + ((i + 1) / (samples.length - 1)) * plotW;
        octx.fillRect(x0, padT, x1 - x0 + 0.6, plotH);
      }
    }

    // Hairline horizontal + vertical quarter-period grid
    octx.strokeStyle = pal.chartGrid;
    octx.lineWidth = 0.7;
    for (let g = 0; g <= 3; g++) {
      const y = padT + (g / 3) * plotH;
      octx.beginPath();
      octx.moveTo(padL, y);
      octx.lineTo(padL + plotW, y);
      octx.stroke();
    }
    for (let q = 0; q <= 4; q++) {
      const x = padL + (q / 4) * plotW;
      octx.beginPath();
      octx.moveTo(x, padT);
      octx.lineTo(x, padT + plotH);
      octx.stroke();
    }

    // RF Mode: Draw 0 dB Link-Closure Threshold Reference Line
    if (mode === "rf" && minA < 0 && maxA > 0) {
      const yZero = padT + (1 - (0 - minA) / (maxA - minA)) * plotH;
      octx.save();
      octx.strokeStyle = theme === "paper" ? "rgba(5, 150, 105, 0.65)" : "rgba(52, 211, 153, 0.58)";
      octx.setLineDash([4, 3]);
      octx.lineWidth = 1.05;
      octx.beginPath();
      octx.moveTo(padL, yZero);
      octx.lineTo(padL + plotW, yZero);
      octx.stroke();
      octx.restore();
    }

    // Primary Left-Axis Series Area Fill
    const altGrad = octx.createLinearGradient(0, padT, 0, padT + plotH);
    altGrad.addColorStop(0, theme === "paper" ? "rgba(2, 132, 199, 0.20)" : "rgba(56, 189, 248, 0.24)");
    altGrad.addColorStop(1, theme === "paper" ? "rgba(2, 132, 199, 0.01)" : "rgba(56, 189, 248, 0.0)");
    octx.fillStyle = altGrad;
    octx.beginPath();
    samples.forEach((s, idx) => {
      const x = padL + (idx / (samples.length - 1)) * plotW;
      const y = padT + (1 - (acc.valA(s) - minA) / (maxA - minA)) * plotH;
      if (idx === 0) octx.moveTo(x, y);
      else octx.lineTo(x, y);
    });
    octx.lineTo(padL + plotW, padT + plotH);
    octx.lineTo(padL, padT + plotH);
    octx.closePath();
    octx.fill();

    // Primary Left-Axis Curve
    octx.strokeStyle = pal.chartAltLine;
    octx.lineWidth = 2.0;
    octx.beginPath();
    samples.forEach((s, idx) => {
      const x = padL + (idx / (samples.length - 1)) * plotW;
      const y = padT + (1 - (acc.valA(s) - minA) / (maxA - minA)) * plotH;
      if (idx === 0) octx.moveTo(x, y);
      else octx.lineTo(x, y);
    });
    octx.stroke();

    // Secondary Right-Axis Curve
    octx.strokeStyle = pal.chartSpdLine;
    octx.lineWidth = 1.65;
    octx.beginPath();
    samples.forEach((s, idx) => {
      const x = padL + (idx / (samples.length - 1)) * plotW;
      const y = padT + (1 - (acc.valB(s) - minB) / (maxB - minB)) * plotH;
      if (idx === 0) octx.moveTo(x, y);
      else octx.lineTo(x, y);
    });
    octx.stroke();

    // Perigee (P) & Apogee (A) Extrema Callout Anchors in kinematics mode
    if (mode === "kinematics" && rawADelta > 1.2) {
      const drawExtremaPin = (idx, tag, col) => {
        const px = padL + (idx / (samples.length - 1)) * plotW;
        const py = padT + (1 - (acc.valA(samples[idx]) - minA) / (maxA - minA)) * plotH;
        octx.fillStyle = col;
        octx.beginPath();
        octx.arc(px, py, 3.1, 0, Math.PI * 2);
        octx.fill();
        octx.font = "bold 9.5px 'JetBrains Mono', monospace";
        octx.fillText(tag, Math.min(padL + plotW - 10, Math.max(padL + 2, px - 3)), py > padT + 14 ? py - 5 : py + 11);
      };
      drawExtremaPin(minAIdx, "P", "#10b981");
      drawExtremaPin(maxAIdx, "A", "#fb7185");
    }

    octx.font = "10px 'JetBrains Mono', Consolas, monospace";
    octx.fillStyle = pal.chartAltLine;
    octx.fillText(acc.fmtA(maxA), 4, padT + 8);
    octx.fillText(`${acc.fmtA(minA)} ${acc.unitA}`, 3, padT + plotH);

    octx.fillStyle = pal.chartSpdLine;
    octx.fillText(acc.fmtB(maxB), padL + plotW + 4, padT + 8);
    octx.fillText(`${acc.fmtB(minB)} ${acc.unitB}`, padL + plotW + 3, padT + plotH);

    octx.fillStyle = pal.axisLabel;
    octx.fillText("t=0", padL, H - 7);
    octx.fillText("T/4", padL + plotW * 0.23, H - 7);
    octx.fillText("T/2", padL + plotW * 0.47, H - 7);
    octx.fillText("3T/4", padL + plotW * 0.71, H - 7);
    octx.fillText(`T=${fmt(periodSec / 60, 1)}m`, padL + plotW - 52, H - 7);

    cachedLayer = off;
    cachedKey = key;
    return off;
  }

  function render(canvas, { theme = "dark", profileMode = "kinematics", orbitProfile, orbitResult, hoverProfileSample }) {
    const { ctx, W, H, dpr } = prepareHiDPICanvas(canvas, 680 / 200);
    const samples = orbitProfile?.samples || [];
    if (!samples.length || !orbitResult) {
      ctx.clearRect(0, 0, W, H);
      return;
    }

    const mode = profileMode === "rf" || profileMode === "eps" ? profileMode : "kinematics";
    const acc = getSeriesAccessors(mode);
    const pal = getThemePalette(theme);
    const periodSec = orbitResult.kinematics.periodSec || 1;
    const base = ensureStaticProfileLayer(W, H, dpr, theme, samples, periodSec, mode);
    ctx.drawImage(base, 0, 0, W, H);

    const padL = 52;
    const padR = 64;
    const padT = 18;
    const padB = 26;
    const plotW = Math.max(60, W - padL - padR);
    const plotH = Math.max(50, H - padT - padB);

    const curFrac = Math.max(0, Math.min(1, orbitResult.instantaneous.timeSincePerigeeSec / periodSec));
    const curX = padL + curFrac * plotW;
    ctx.strokeStyle = pal.chartCursor;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(curX, padT);
    ctx.lineTo(curX, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    const curIdx = Math.min(samples.length - 1, Math.max(0, Math.round(curFrac * (samples.length - 1))));
    const curSample = samples[curIdx];
    if (curSample) {
      const { minA, maxA, minB, maxB } = cachedMeta;
      const aY = padT + (1 - (acc.valA(curSample) - minA) / Math.max(1e-6, maxA - minA)) * plotH;
      const bY = padT + (1 - (acc.valB(curSample) - minB) / Math.max(1e-6, maxB - minB)) * plotH;
      ctx.fillStyle = "rgba(56, 189, 248, 0.30)";
      ctx.beginPath();
      ctx.arc(curX, aY, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.chartAltLine;
      ctx.beginPath();
      ctx.arc(curX, aY, 3.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = pal.chartSpdLine;
      ctx.beginPath();
      ctx.arc(curX, bY, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }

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

  // Masked usable sky dome radial phosphor gradient fill (SpaceX ISS Sim HUD aesthetic)
  const maskR = R * (1 - Math.max(0, Math.min(85, minElevationDeg)) / 90);
  const skyGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, R);
  if (theme === "paper") {
    skyGrad.addColorStop(0, "rgba(2, 132, 199, 0.10)");
    skyGrad.addColorStop(0.75, "rgba(5, 150, 105, 0.05)");
    skyGrad.addColorStop(1, "rgba(241, 245, 249, 0)");
  } else {
    skyGrad.addColorStop(0, "rgba(56, 189, 248, 0.13)");
    skyGrad.addColorStop(0.7, "rgba(16, 185, 129, 0.06)");
    skyGrad.addColorStop(1, "rgba(6, 14, 33, 0)");
  }
  ctx.fillStyle = skyGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, maskR, 0, Math.PI * 2);
  ctx.fill();

  // Elevation concentric rings: 0°, 30°, 60° + precision outer 10° azimuth ticks
  ctx.strokeStyle = pal.skyRing;
  ctx.lineWidth = 0.85;
  for (const elRing of [0, 30, 60]) {
    const rr = R * (1 - elRing / 90);
    ctx.beginPath();
    ctx.arc(cx, cy, rr, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (let deg = 0; deg < 360; deg += 10) {
    const rad = deg * DEG2RAD;
    const isMajor = deg % 30 === 0;
    const rInner = R - (isMajor ? 5.2 : 2.6);
    ctx.strokeStyle = isMajor ? pal.equator : pal.skyRing;
    ctx.lineWidth = isMajor ? 1.0 : 0.65;
    ctx.beginPath();
    ctx.moveTo(cx + rInner * Math.sin(rad), cy - rInner * Math.cos(rad));
    ctx.lineTo(cx + R * Math.sin(rad), cy - R * Math.cos(rad));
    ctx.stroke();
  }

  // Minimum elevation dashed ring
  if (minElevationDeg > 1) {
    ctx.save();
    ctx.strokeStyle = pal.stationActive;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.arc(cx, cy, maskR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // N-S / E-W + 45° diagonal hairline spokes + zenith crosshair
  ctx.strokeStyle = pal.skyRing;
  ctx.lineWidth = 0.7;
  for (const spokeDeg of [0, 45, 90, 135]) {
    const rad = spokeDeg * DEG2RAD;
    ctx.beginPath();
    ctx.moveTo(cx - R * Math.sin(rad), cy + R * Math.cos(rad));
    ctx.lineTo(cx + R * Math.sin(rad), cy - R * Math.cos(rad));
    ctx.stroke();
  }

  // Cardinal & elevation scale labels
  ctx.fillStyle = pal.axisLabel;
  ctx.font = "bold 9.5px 'JetBrains Mono', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("N 0°", cx, cy - R - 5);
  ctx.fillText("S 180°", cx, cy + R + 11);
  ctx.fillText("E", cx + R + 8, cy + 3);
  ctx.fillText("W", cx - R - 8, cy + 3);
  ctx.font = "8.5px 'JetBrains Mono', monospace";
  ctx.fillText("30°", cx + 10, cy - R * (2 / 3) + 8);
  ctx.fillText("60°", cx + 10, cy - R * (1 / 3) + 8);
  ctx.textAlign = "left";

  // Selected Pass Sky Arc (gold = sunlit, indigo = eclipsed) + Peak TCA Tactical Diamond Reticle
  if (selectedPass && selectedPass.skyArc?.length > 1) {
    const arc = selectedPass.skyArc;
    let peakPt = arc[0];
    for (let i = 0; i < arc.length - 1; i++) {
      const a = arc[i];
      const b = arc[i + 1];
      if (b.elDeg > peakPt.elDeg) peakPt = b;
      const [x1, y1] = azElToXY(a.azDeg, a.elDeg);
      const [x2, y2] = azElToXY(b.azDeg, b.elDeg);
      ctx.save();
      ctx.strokeStyle = a.sunlit ? pal.skySunlitArc : pal.skyShadowArc;
      ctx.lineWidth = 2.15;
      if (!a.sunlit) ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
    }

    // AOS, TCA Diamond & LOS markers
    const [aosX, aosY] = azElToXY(arc[0].azDeg, arc[0].elDeg);
    const [losX, losY] = azElToXY(arc[arc.length - 1].azDeg, arc[arc.length - 1].elDeg);
    const [tcaX, tcaY] = azElToXY(peakPt.azDeg, peakPt.elDeg);
    ctx.fillStyle = pal.stationActive;
    ctx.beginPath();
    ctx.arc(aosX, aosY, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fb7185";
    ctx.beginPath();
    ctx.arc(losX, losY, 3.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(tcaX, tcaY);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.4;
    ctx.strokeRect(-4.2, -4.2, 8.4, 8.4);
    ctx.restore();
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
