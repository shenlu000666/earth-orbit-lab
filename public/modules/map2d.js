import {
  DEG2RAD,
  RAD2DEG,
  GROUND_STATIONS,
  computeTerminatorCurve,
  computeElevationFootprintAngle
} from "../orbit-engine.js";
import { WORLD_LAND_RINGS } from "../vendor/world-land.js";
import { getThemePalette } from "./theme-palette.js";

export function lonLatToXY(lonDeg, latDeg, W, H) {
  const x = ((lonDeg + 180) / 360) * W;
  const y = ((90 - latDeg) / 180) * H;
  return [x, y];
}

function drawSphericalCircleOnMap(ctx, lat0Rad, lon0Rad, centralAngleRad, W, H, strokeStyle, lineWidth = 1.5, dashed = false) {
  if (centralAngleRad <= 0.002) return;
  ctx.save();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  if (dashed) ctx.setLineDash([4, 4]);
  ctx.beginPath();
  let prevFootLon = null;
  for (let b = 0; b <= 120; b++) {
    const brg = (b / 120) * 2 * Math.PI;
    const sinLat =
      Math.sin(lat0Rad) * Math.cos(centralAngleRad) +
      Math.cos(lat0Rad) * Math.sin(centralAngleRad) * Math.cos(brg);
    const lat = Math.asin(Math.max(-1, Math.min(1, sinLat)));
    const yLon = Math.sin(brg) * Math.sin(centralAngleRad) * Math.cos(lat0Rad);
    const xLon = Math.cos(centralAngleRad) - Math.sin(lat0Rad) * Math.sin(lat);
    let lonDeg = (lon0Rad + Math.atan2(yLon, xLon)) * RAD2DEG;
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
  ctx.restore();
}

/**
 * Offscreen-cached 2D WGS-84 Ground Track Renderer
 * Re-renders Natural Earth coastlines & graticules ONLY when canvas dimensions or theme change.
 */
export function createGroundTrackRenderer(prepareHiDPICanvas) {
  let staticLayer = null;
  let cachedKey = "";

  function ensureStaticBaseMap(W, H, dpr, theme) {
    const key = `${W}x${H}@${dpr}:${theme}`;
    if (staticLayer && cachedKey === key) {
      return staticLayer;
    }

    const pal = getThemePalette(theme);
    const off = document.createElement("canvas");
    off.width = Math.round(W * dpr);
    off.height = Math.round(H * dpr);
    const octx = off.getContext("2d");
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Ocean gradient
    const bg = octx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, pal.oceanTop);
    bg.addColorStop(0.5, pal.oceanMid);
    bg.addColorStop(1, pal.oceanBottom);
    octx.fillStyle = bg;
    octx.fillRect(0, 0, W, H);

    // Hairline Graticule Grid (30 deg, earth.nullschool minimalist style)
    octx.strokeStyle = pal.graticule;
    octx.lineWidth = 0.65;
    for (let lon = -150; lon <= 150; lon += 30) {
      const [x] = lonLatToXY(lon, 0, W, H);
      octx.beginPath();
      octx.moveTo(x, 0);
      octx.lineTo(x, H);
      octx.stroke();
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const [, y] = lonLatToXY(0, lat, W, H);
      octx.beginPath();
      octx.moveTo(0, y);
      octx.lineTo(W, y);
      octx.stroke();
    }

    // Natural Earth 110m Global Coastlines (crisp 0.68px hairline vector!)
    octx.fillStyle = pal.landFill;
    octx.strokeStyle = pal.landStroke;
    octx.lineWidth = 0.68;
    octx.lineJoin = "round";
    for (const ring of WORLD_LAND_RINGS) {
      octx.beginPath();
      for (let i = 0; i < ring.length; i++) {
        const [lon, lat] = ring[i];
        const [x, y] = lonLatToXY(lon, lat, W, H);
        if (i === 0) octx.moveTo(x, y);
        else octx.lineTo(x, y);
      }
      octx.closePath();
      octx.fill();
      octx.stroke();
    }

    // Equator reference hairline + micro perimeter coordinate ticks
    octx.strokeStyle = pal.equator;
    octx.lineWidth = 0.85;
    octx.beginPath();
    octx.moveTo(0, H / 2);
    octx.lineTo(W, H / 2);
    octx.stroke();

    octx.strokeStyle = pal.axisLabel;
    octx.lineWidth = 0.8;
    for (let lon = -150; lon <= 150; lon += 30) {
      const [tx] = lonLatToXY(lon, 0, W, H);
      octx.beginPath();
      octx.moveTo(tx, H - 4);
      octx.lineTo(tx, H);
      octx.moveTo(tx, 0);
      octx.lineTo(tx, 3.5);
      octx.stroke();
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const [, ty] = lonLatToXY(0, lat, W, H);
      octx.beginPath();
      octx.moveTo(0, ty);
      octx.lineTo(4, ty);
      octx.moveTo(W - 4, ty);
      octx.lineTo(W, ty);
      octx.stroke();
    }

    // Coordinate scale micro-labels
    octx.fillStyle = pal.axisLabel;
    octx.font = "9.5px 'JetBrains Mono', Consolas, monospace";
    octx.fillText("180°W", 7, H - 7);
    octx.fillText("90°W", W * 0.25 + 3, H - 7);
    octx.fillText("0°", W * 0.5 + 3, H - 7);
    octx.fillText("90°E", W * 0.75 + 3, H - 7);
    octx.fillText("180°E", W - 38, H - 7);

    staticLayer = off;
    cachedKey = key;
    return off;
  }

  function render(canvas, {
    theme = "dark",
    orbitResult,
    groundTrack = [],
    sunInfo,
    stationEnabled = true,
    activeStation,
    extraStations = [],
    networkStationItems = [],
    stationLook,
    minElevationDeg = 10,
    showFootprint = true,
    showSwathCorridor = false,
    baselineGroundTrack = [],
    constellationData,
    secondarySatellites = [],
    hoverTrackPoint = null,
    ghostSubPoint = null
  }) {
    const { ctx, W, H, dpr } = prepareHiDPICanvas(canvas);
    const pal = getThemePalette(theme);
    const base = ensureStaticBaseMap(W, H, dpr, theme);

    // Blit cached static map layer in O(1)
    ctx.drawImage(base, 0, 0, W, H);

    // Soft 3-Tier Twilight (Civil / Nautical / Astronomical) Solar Terminator + Subsolar Reticle
    if (sunInfo) {
      const { curve, darkPoleLat } = computeTerminatorCurve(
        sunInfo.subsolarLatDeg,
        sunInfo.subsolarLonDeg,
        2
      );
      const [, darkPoleY] = lonLatToXY(0, darkPoleLat, W, H);
      const poleSign = darkPoleLat < 0 ? 1 : -1;
      const tiers = theme === "paper"
        ? [
            [0, "rgba(15, 23, 42, 0.05)"],
            [poleSign * (H * 0.032), "rgba(15, 23, 42, 0.06)"],
            [poleSign * (H * 0.068), "rgba(15, 23, 42, 0.08)"]
          ]
        : [
            [-poleSign * (H * 0.022), "rgba(2, 6, 18, 0.16)"],
            [poleSign * (H * 0.018), "rgba(2, 6, 18, 0.22)"],
            [poleSign * (H * 0.058), "rgba(1, 4, 12, 0.28)"]
          ];

      for (const [yShift, shadeStyle] of tiers) {
        ctx.fillStyle = shadeStyle;
        ctx.beginPath();
        curve.forEach(([lon, lat], idx) => {
          const [x, y] = lonLatToXY(lon, lat, W, H);
          const sy = Math.max(0, Math.min(H, y + yShift));
          if (idx === 0) ctx.moveTo(x, sy);
          else ctx.lineTo(x, sy);
        });
        ctx.lineTo(W, darkPoleY);
        ctx.lineTo(0, darkPoleY);
        ctx.closePath();
        ctx.fill();
      }

      ctx.strokeStyle = pal.terminatorStroke;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      curve.forEach(([lon, lat], idx) => {
        const [x, y] = lonLatToXY(lon, lat, W, H);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      const [sunX, sunY] = lonLatToXY(sunInfo.subsolarLonDeg, sunInfo.subsolarLatDeg, W, H);
      ctx.save();
      ctx.fillStyle = theme === "paper" ? "rgba(217, 119, 6, 0.18)" : "rgba(250, 204, 21, 0.2)";
      ctx.beginPath();
      ctx.arc(sunX, sunY, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = pal.satCore;
      ctx.lineWidth = 1.25;
      for (let r = 0; r < 8; r++) {
        const ang = (r * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(sunX + Math.cos(ang) * 4.5, sunY + Math.sin(ang) * 4.5);
        ctx.lineTo(sunX + Math.cos(ang) * 7.2, sunY + Math.sin(ang) * 7.2);
        ctx.stroke();
      }
      ctx.fillStyle = pal.satCore;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (!orbitResult || groundTrack.length === 0) return;

    // Optional A/B Locked Baseline Reference Ground Track (dashed)
    if (Array.isArray(baselineGroundTrack) && baselineGroundTrack.length > 1) {
      ctx.save();
      ctx.strokeStyle = theme === "paper" ? "rgba(100, 116, 139, 0.55)" : "rgba(148, 163, 184, 0.48)";
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      for (let i = 0; i < baselineGroundTrack.length; i++) {
        const pt = baselineGroundTrack[i];
        const [bx, by] = lonLatToXY(pt.lonDeg, pt.latDeg, W, H);
        if (i === 0 || Math.abs(pt.lonDeg - baselineGroundTrack[i - 1].lonDeg) > 170) ctx.moveTo(bx, by);
        else ctx.lineTo(bx, by);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Optional Sensor Swath Corridor Ribbon along Ground Track
    if (showSwathCorridor) {
      const swathCentralRad = computeElevationFootprintAngle(orbitResult.instantaneous.radiusKm, minElevationDeg);
      const swathWidthPx = Math.max(4, Math.min(H * 0.65, ((swathCentralRad * 2) / Math.PI) * H));
      ctx.save();
      ctx.strokeStyle = theme === "paper" ? "rgba(2, 132, 199, 0.14)" : "rgba(56, 189, 248, 0.14)";
      ctx.lineWidth = swathWidthPx;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      for (let i = 0; i < groundTrack.length; i++) {
        const pt = groundTrack[i];
        const [x, y] = lonLatToXY(pt.lonDeg, pt.latDeg, W, H);
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          const prev = groundTrack[i - 1];
          if (Math.abs(pt.lonDeg - prev.lonDeg) > 160) {
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // Time-Faded 3-Stage Ground Track (Immediate Bright Cyan -> Mid Orbit Indigo -> Future Orbit Tail) + Heading Chevrons
    const nPts = groundTrack.length;
    const split1 = Math.max(2, Math.floor(nPts * 0.34));
    const split2 = Math.max(split1 + 1, Math.floor(nPts * 0.7));
    const trackStages = [
      { start: split2 - 1, end: nPts, color: pal.trackTail || pal.trackPrimary, width: 1.25, dash: [4, 3] },
      { start: split1 - 1, end: split2, color: pal.trackMid || pal.trackPrimary, width: 1.75, dash: [] },
      { start: 0, end: split1, color: pal.trackPrimary, width: 2.25, dash: [] }
    ];

    for (const seg of trackStages) {
      ctx.save();
      ctx.strokeStyle = seg.color;
      ctx.lineWidth = seg.width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (seg.dash.length) ctx.setLineDash(seg.dash);
      ctx.beginPath();
      for (let i = Math.max(0, seg.start); i < Math.min(nPts, seg.end); i++) {
        const pt = groundTrack[i];
        const [x, y] = lonLatToXY(pt.lonDeg, pt.latDeg, W, H);
        if (i === Math.max(0, seg.start) || Math.abs(pt.lonDeg - groundTrack[i - 1].lonDeg) > 170) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // Velocity heading micro-chevrons along Orbit 1
    for (const frac of [0.14, 0.45]) {
      const idx = Math.floor(nPts * frac);
      if (idx > 0 && idx < nPts - 1) {
        const a = groundTrack[idx - 1];
        const b = groundTrack[idx + 1];
        if (Math.abs(b.lonDeg - a.lonDeg) < 120) {
          const [ax, ay] = lonLatToXY(a.lonDeg, a.latDeg, W, H);
          const [bx, by] = lonLatToXY(b.lonDeg, b.latDeg, W, H);
          const ang = Math.atan2(by - ay, bx - ax);
          const mx = (ax + bx) * 0.5;
          const my = (ay + by) * 0.5;
          ctx.save();
          ctx.translate(mx, my);
          ctx.rotate(ang);
          ctx.strokeStyle = pal.trackPrimary;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(-4, -3.2);
          ctx.lineTo(1.8, 0);
          ctx.lineTo(-4, 3.2);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    const showStationLayer = Boolean(stationEnabled && activeStation);

    // All preset + saved custom ground station pins (inactive stations clickable when station layer is ON!)
    if (showStationLayer) {
      const allPins = [...GROUND_STATIONS, ...(extraStations || [])];
      for (const gs of allPins) {
        if (gs.id === activeStation.id) continue;
        const [gx, gy] = lonLatToXY(gs.lonDeg, gs.latDeg, W, H);
        ctx.fillStyle = pal.stationInactive;
        ctx.beginPath();
        ctx.arc(gx, gy, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const [stX, stY] = showStationLayer ? lonLatToXY(activeStation.lonDeg, activeStation.latDeg, W, H) : [0, 0];

    // Walker Constellation sub-satellite dots & station links
    if (constellationData && constellationData.satellites.length > 0) {
      for (const cSat of constellationData.satellites) {
        const [cx, cy] = lonLatToXY(cSat.lonDeg, cSat.latDeg, W, H);
        if (showStationLayer && cSat.visible && Math.abs(activeStation.lonDeg - cSat.lonDeg) < 165) {
          ctx.strokeStyle = theme === "paper" ? "rgba(5, 150, 105, 0.42)" : "rgba(52, 211, 153, 0.36)";
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          ctx.moveTo(stX, stY);
          ctx.lineTo(cx, cy);
          ctx.stroke();
        }
        ctx.fillStyle = showStationLayer && cSat.visible ? pal.stationActive : pal.footprintMask;
        ctx.beginPath();
        ctx.arc(cx, cy, 2.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Secondary Multi-Satellite Comparison Overlay
    const inst = orbitResult.instantaneous;
    const sub = inst.subSatellite;
    const [sx, sy] = lonLatToXY(sub.lonDeg, sub.latDeg, W, H);

    if (secondarySatellites && secondarySatellites.length > 0) {
      for (const sec of secondarySatellites) {
        const [ox, oy] = lonLatToXY(sec.lonDeg, sec.latDeg, W, H);
        if (sec.islUnobstructed && Math.abs(sub.lonDeg - sec.lonDeg) < 165) {
          ctx.save();
          ctx.strokeStyle = sec.color || "#fb7185";
          ctx.setLineDash([3, 3]);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ox, oy);
          ctx.stroke();
          ctx.restore();
        }
        ctx.fillStyle = sec.color || "#fb7185";
        ctx.beginPath();
        ctx.arc(ox, oy, 4.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = "bold 10px 'JetBrains Mono', sans-serif";
        ctx.fillText(sec.shortName, Math.min(W - 55, ox + 6), Math.max(12, oy - 4));
      }
    }

    if (hoverTrackPoint) {
      const [hx, hy] = lonLatToXY(hoverTrackPoint.lonDeg, hoverTrackPoint.latDeg, W, H);
      ctx.strokeStyle = pal.footprintMask;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(hx, hy, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = pal.footprintMask;
      ctx.beginPath();
      ctx.arc(hx, hy, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cross-View Holographic Ghost Reticle (when hovering 1-Orbit Profile Chart)
    if (ghostSubPoint && Number.isFinite(ghostSubPoint.lonDeg) && Number.isFinite(ghostSubPoint.latDeg)) {
      const [gx, gy] = lonLatToXY(ghostSubPoint.lonDeg, ghostSubPoint.latDeg, W, H);
      ctx.save();
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 1.6;
      ctx.translate(gx, gy);
      ctx.rotate(Math.PI / 4);
      ctx.strokeRect(-6, -6, 12, 12);
      ctx.fillStyle = "rgba(56, 189, 248, 0.35)";
      ctx.fillRect(-3, -3, 6, 6);
      ctx.restore();
    }

    // Instantaneous sub-satellite footprints
    if (showFootprint) {
      const lat0 = sub.latDeg * DEG2RAD;
      const lon0 = sub.lonDeg * DEG2RAD;
      const horizonAngle = computeElevationFootprintAngle(inst.radiusKm, 0);
      const maskedAngle = computeElevationFootprintAngle(inst.radiusKm, minElevationDeg);

      if (minElevationDeg > 0.5) {
        drawSphericalCircleOnMap(ctx, lat0, lon0, horizonAngle, W, H, pal.footprintHorizon, 1.1, true);
      }
      drawSphericalCircleOnMap(ctx, lat0, lon0, maskedAngle, W, H, pal.footprintMask, 1.65, false);
    }

    if (showStationLayer) {
      if (stationLook?.visible && Math.abs(activeStation.lonDeg - sub.lonDeg) < 165) {
        ctx.save();
        ctx.strokeStyle = pal.stationActive;
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        ctx.moveTo(stX, stY);
        ctx.lineTo(sx, sy);
        ctx.stroke();
        ctx.restore();
      }

      // Active Ground Station Marker
      ctx.fillStyle = pal.stationActive;
      ctx.beginPath();
      ctx.arc(stX, stY, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = pal.stationActive;
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      ctx.arc(stX, stY, 8.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = pal.stationLabel;
      ctx.font = "bold 10px 'JetBrains Mono', sans-serif";
      ctx.fillText(activeStation.name.slice(0, 6), Math.min(W - 60, stX + 10), Math.max(12, stY - 4));

      // Joint Multi-Station TT&C Network Markers & Relay Links
      for (const item of networkStationItems) {
        if (!item?.station || item.station.id === activeStation.id) continue;
        const [nx, ny] = lonLatToXY(item.station.lonDeg, item.station.latDeg, W, H);
        if (item.look?.visible && Math.abs(item.station.lonDeg - sub.lonDeg) < 165) {
          ctx.save();
          ctx.strokeStyle = pal.stationActive;
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = 1.45;
          ctx.beginPath();
          ctx.moveTo(nx, ny);
          ctx.lineTo(sx, sy);
          ctx.stroke();
          ctx.restore();
        }
        ctx.fillStyle = item.look?.visible ? pal.stationActive : pal.footprintMask;
        ctx.beginPath();
        ctx.arc(nx, ny, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = item.look?.visible ? pal.stationActive : pal.footprintMask;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(nx, ny, 7.0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = pal.stationLabel;
        ctx.font = "9.5px 'JetBrains Mono', sans-serif";
        ctx.fillText(item.station.name.slice(0, 4), Math.min(W - 48, nx + 8), Math.max(12, ny - 3));
      }
    }

    // Primary Satellite Tactical Reticle Sub-point Marker
    ctx.save();
    ctx.fillStyle = pal.satHalo;
    ctx.beginPath();
    ctx.arc(sx, sy, 10.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = pal.satCore;
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(sx - 9, sy);
    ctx.lineTo(sx - 5.2, sy);
    ctx.moveTo(sx + 5.2, sy);
    ctx.lineTo(sx + 9, sy);
    ctx.moveTo(sx, sy - 9);
    ctx.lineTo(sx, sy - 5.2);
    ctx.moveTo(sx, sy + 5.2);
    ctx.lineTo(sx, sy + 9);
    ctx.stroke();
    ctx.fillStyle = pal.satCore;
    ctx.beginPath();
    ctx.arc(sx, sy, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  return { render };
}
