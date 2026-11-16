import { twoline2satrec, propagate, jday } from "./vendor/satellite-sgp4.js";
import {
  EARTH,
  RAD2DEG,
  rvToKeplerian,
  computeGMST,
  computeSunPositionECI,
  evaluateSolarEclipse,
  eciToSubsatellitePoint,
  scanPassesWithEvaluator,
  evaluateGroundNetworkCoverage,
  checkEarthLineOfSight
} from "./orbit-engine.js";

/**
 * Extract name (optional) and Lines 1 & 2 from raw 2-line or 3-line TLE text.
 */
export function parseTLEText(rawText) {
  if (!rawText || typeof rawText !== "string") {
    throw new Error("TLE 文本不能为空");
  }
  const lines = rawText
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  let satName = "自定义 TLE 卫星";
  let line1 = "";
  let line2 = "";

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith("1 ") && lines[i + 1]?.startsWith("2 ")) {
      line1 = lines[i];
      line2 = lines[i + 1];
      if (i > 0 && !lines[i - 1].startsWith("1 ") && !lines[i - 1].startsWith("2 ")) {
        satName = lines[i - 1];
      }
      break;
    }
  }

  if (!line1 || !line2 || line1.length < 68 || line2.length < 68) {
    throw new Error("未识别到合法的两行轨道根数（Line 1 需以 '1 ' 开头，Line 2 需以 '2 ' 开头）");
  }

  return { satName, line1, line2 };
}

/**
 * Parse TLE epoch year & day-of-year into a UTC Date.
 */
export function getTLEEpochDate(satrec) {
  const year = satrec.epochyr < 57 ? 2000 + satrec.epochyr : 1900 + satrec.epochyr;
  const jan1UtcMs = Date.UTC(year, 0, 1, 0, 0, 0, 0);
  const epochMs = jan1UtcMs + (satrec.epochdays - 1) * 86400000;
  return new Date(epochMs);
}

// Lightweight cache for compiled satrec objects to avoid re-parsing ASCII TLE every animation frame
const satrecCache = new Map();

export function compileTLESatrec(rawText) {
  const key = rawText.trim();
  let cached = satrecCache.get(key);
  if (cached) return cached;

  const { satName, line1, line2 } = parseTLEText(key);
  const satrec = twoline2satrec(line1, line2);
  if (satrec.error) {
    throw new Error(`SGP4 初始化错误 (code ${satrec.error})`);
  }

  const epochDate = getTLEEpochDate(satrec);
  // Brouwer mean motion [rad/s] from satrec.no [rad/min]
  const meanMotionRadS = (satrec.no || 0.001) / 60;
  const meanSemiMajorAxisKm = Math.cbrt(EARTH.MU / (meanMotionRadS * meanMotionRadS));
  const meanEcc = Math.max(0, Math.min(0.99, satrec.ecco || 0));
  const meanPerigeeAltKm = Math.max(80, meanSemiMajorAxisKm * (1 - meanEcc) - EARTH.R_EQ);
  const meanApogeeAltKm = Math.max(meanPerigeeAltKm, meanSemiMajorAxisKm * (1 + meanEcc) - EARTH.R_EQ);
  const meanPeriodSec = (2 * Math.PI) / meanMotionRadS;

  const meanElements = {
    semiMajorAxisKm: meanSemiMajorAxisKm,
    eccentricity: meanEcc,
    perigeeAltKm: meanPerigeeAltKm,
    apogeeAltKm: meanApogeeAltKm,
    inclinationDeg: (satrec.inclo || 0) * RAD2DEG,
    raanDeg: (((satrec.nodeo || 0) * RAD2DEG) % 360 + 360) % 360,
    argPerigeeDeg: (((satrec.argpo || 0) * RAD2DEG) % 360 + 360) % 360,
    meanAnomalyEpochDeg: (((satrec.mo || 0) * RAD2DEG) % 360 + 360) % 360,
    meanPeriodSec,
    meanPeriodMin: meanPeriodSec / 60,
    bstar: satrec.bstar || 0
  };

  cached = { satName, line1, line2, satrec, epochDate, meanElements };
  if (satrecCache.size > 64) {
    const oldest = satrecCache.keys().next().value;
    satrecCache.delete(oldest);
  }
  satrecCache.set(key, cached);
  return cached;
}

/**
 * Propagate a TLE to targetDate via SGP4/SDP4 and derive both Brouwer Mean & Osculating Keplerian elements.
 */
export function propagateTLEToState(rawText, targetDate = new Date()) {
  const { satName, line1, line2, satrec, epochDate, meanElements } = compileTLESatrec(rawText);

  const pv = propagate(satrec, targetDate);
  if (!pv || !pv.position || !pv.velocity || typeof pv.position === "boolean") {
    throw new Error("SGP4 外推失败（可能轨道已再入大气衰减或历元跨度过大）");
  }

  const rEciKm = [pv.position.x, pv.position.y, pv.position.z];
  const vEciKmS = [pv.velocity.x, pv.velocity.y, pv.velocity.z];
  const osculating = rvToKeplerian(rEciKm, vEciKmS);
  const epochAgeHours = (targetDate.getTime() - epochDate.getTime()) / 3600000;

  return {
    satName,
    noradId: String(satrec.satnum || "").trim(),
    line1,
    line2,
    epochIso: epochDate.toISOString(),
    epochAgeHours,
    jd: jday(targetDate),
    rEciKm,
    vEciKmS,
    elements: osculating,
    meanElements
  };
}

/**
 * Sample ground track across `numOrbits` using exact point-by-point SGP4 propagation
 */
export function sampleTLEGroundTrack(rawText, startUtcMs = Date.now(), numOrbits = 2.2, samplesPerOrbit = 140) {
  const { satrec, meanElements } = compileTLESatrec(rawText);
  const totalSec = numOrbits * meanElements.meanPeriodSec;
  const totalSamples = Math.max(40, Math.round(numOrbits * samplesPerOrbit));
  const points = [];

  for (let i = 0; i <= totalSamples; i++) {
    const dtSec = (i / totalSamples) * totalSec;
    const curMs = startUtcMs + dtSec * 1000;
    const pv = propagate(satrec, new Date(curMs));
    if (!pv || !pv.position || typeof pv.position === "boolean") continue;
    const rEci = [pv.position.x, pv.position.y, pv.position.z];
    const gmst = computeGMST(curMs);
    const sub = eciToSubsatellitePoint(rEci, gmst);
    points.push({
      dtSec,
      latDeg: sub.latDeg,
      lonDeg: sub.lonDeg,
      altKm: sub.altKm
    });
  }
  return points;
}

/**
 * Predict upcoming ground station passes using exact SGP4/SDP4 propagation (eliminates J2 osculating drift)
 */
export function predictTLEGroundPasses(
  rawText,
  station,
  { startUtcMs = Date.now(), hours = 24, minElevationDeg = 10, maxPasses = 10 } = {}
) {
  const { satrec, meanElements } = compileTLESatrec(rawText);
  const stepSec = Math.max(15, Math.min(45, Math.round(meanElements.meanPeriodSec / 180)));

  return scanPassesWithEvaluator(
    dtSec => {
      const pv = propagate(satrec, new Date(startUtcMs + dtSec * 1000));
      if (!pv || !pv.position || typeof pv.position === "boolean") return null;
      return [pv.position.x, pv.position.y, pv.position.z];
    },
    station,
    { startUtcMs, hours, minElevationDeg, maxPasses, stepSec }
  );
}

/**
 * Evaluate 24h multi-station TT&C joint coverage using exact SGP4 propagation
 */
export function evaluateTLEGroundNetworkCoverage(
  rawText,
  stations = [],
  { startUtcMs = Date.now(), hours = 24, minElevationDeg = 10, stepSec = 60 } = {}
) {
  const { satrec } = compileTLESatrec(rawText);
  return evaluateGroundNetworkCoverage(null, stations, {
    startUtcMs,
    hours,
    minElevationDeg,
    stepSec,
    evalPosAt: dtSec => {
      const pv = propagate(satrec, new Date(startUtcMs + dtSec * 1000));
      if (!pv || !pv.position || typeof pv.position === "boolean") return null;
      return [pv.position.x, pv.position.y, pv.position.z];
    }
  });
}

/**
 * Sample 1 full orbital period using exact SGP4 propagation for profile chart & eclipse integration
 */
export function sampleTLEOrbitProfile(rawText, startUtcMs = Date.now(), steps = 120) {
  const { satrec, meanElements } = compileTLESatrec(rawText);
  const periodSec = meanElements.meanPeriodSec;
  const samples = [];
  let eclipseSteps = 0;

  for (let i = 0; i <= steps; i++) {
    const tSec = (i / steps) * periodSec;
    const curMs = startUtcMs + tSec * 1000;
    const pv = propagate(satrec, new Date(curMs));
    if (!pv || !pv.position || !pv.velocity || typeof pv.position === "boolean") continue;
    const rEci = [pv.position.x, pv.position.y, pv.position.z];
    const vEci = [pv.velocity.x, pv.velocity.y, pv.velocity.z];
    const speedKmS = Math.hypot(vEci[0], vEci[1], vEci[2]);
    const gmst = computeGMST(curMs);
    const sub = eciToSubsatellitePoint(rEci, gmst);
    const sun = computeSunPositionECI(curMs, gmst);
    const shadow = evaluateSolarEclipse(rEci, sun.rSunEciKm);
    if (i < steps && shadow.inShadow) eclipseSteps++;

    samples.push({
      tSec,
      rEciKm: rEci,
      altKm: sub.altKm,
      speedKmS,
      latDeg: sub.latDeg,
      lonDeg: sub.lonDeg,
      inShadow: shadow.inShadow,
      shadowState: shadow.state
    });
  }

  const exactEclipseMin = ((eclipseSteps / Math.max(1, steps)) * periodSec) / 60;
  return { samples, exactEclipseMin };
}

/**
 * Generate CSV ephemeris using exact SGP4 propagation
 */
export function generateTLEEphemerisCSV(rawText, startUtcMs = Date.now(), numOrbits = 2.0, steps = 200) {
  const { satrec, meanElements } = compileTLESatrec(rawText);
  const totalSec = numOrbits * meanElements.meanPeriodSec;
  const lines = [
    "step,utc_iso,elapsed_sec,x_eci_km,y_eci_km,z_eci_km,vx_eci_kms,vy_eci_kms,vz_eci_kms,lat_wgs84_deg,lon_deg,alt_wgs84_km,eclipse_state"
  ];

  for (let i = 0; i <= steps; i++) {
    const dt = (i / steps) * totalSec;
    const curMs = startUtcMs + dt * 1000;
    const pv = propagate(satrec, new Date(curMs));
    if (!pv || !pv.position || !pv.velocity || typeof pv.position === "boolean") continue;
    const rEci = [pv.position.x, pv.position.y, pv.position.z];
    const vEci = [pv.velocity.x, pv.velocity.y, pv.velocity.z];
    const gmst = computeGMST(curMs);
    const sub = eciToSubsatellitePoint(rEci, gmst);
    const sun = computeSunPositionECI(curMs, gmst);
    const shadow = evaluateSolarEclipse(rEci, sun.rSunEciKm);

    lines.push(
      [
        i,
        new Date(curMs).toISOString(),
        dt.toFixed(2),
        rEci[0].toFixed(3),
        rEci[1].toFixed(3),
        rEci[2].toFixed(3),
        vEci[0].toFixed(5),
        vEci[1].toFixed(5),
        vEci[2].toFixed(5),
        sub.latDeg.toFixed(4),
        sub.lonDeg.toFixed(4),
        sub.altKm.toFixed(3),
        shadow.state
      ].join(",")
    );
  }

  return lines.join("\n");
}

/**
 * Coarse-to-fine Closest Point of Approach (CPA / Conjunction) scanner between a primary evaluator
 * `evalPrimaryStateAt(dtSec) -> { rEciKm, vEciKmS }` and a secondary SGP4 TLE satellite.
 */
export function findClosestApproach({
  evalPrimaryStateAt,
  secondaryTleRaw,
  startUtcMs = Date.now(),
  hours = 12,
  coarseStepSec = 60
}) {
  const { satrec } = compileTLESatrec(secondaryTleRaw);
  const totalSec = Math.max(300, hours * 3600);

  const evalPair = dtSec => {
    const p = evalPrimaryStateAt(dtSec);
    if (!p || !p.rEciKm) return null;
    const pv = propagate(satrec, new Date(startUtcMs + dtSec * 1000));
    if (!pv || !pv.position || !pv.velocity || typeof pv.position === "boolean") return null;
    const dx = pv.position.x - p.rEciKm[0];
    const dy = pv.position.y - p.rEciKm[1];
    const dz = pv.position.z - p.rEciKm[2];
    const rangeKm = Math.hypot(dx, dy, dz);
    const dvx = pv.velocity.x - (p.vEciKmS ? p.vEciKmS[0] : 0);
    const dvy = pv.velocity.y - (p.vEciKmS ? p.vEciKmS[1] : 0);
    const dvz = pv.velocity.z - (p.vEciKmS ? p.vEciKmS[2] : 0);
    return {
      dtSec,
      rangeKm,
      relSpeedKmS: Math.hypot(dvx, dvy, dvz),
      r1: p.rEciKm,
      r2: [pv.position.x, pv.position.y, pv.position.z]
    };
  };

  let best = null;
  for (let dt = 0; dt <= totalSec; dt += coarseStepSec) {
    const sample = evalPair(dt);
    if (sample && (!best || sample.rangeKm < best.rangeKm)) {
      best = sample;
    }
  }
  if (!best) return null;

  // 2-stage refinement around coarse minimum (10s -> 1s)
  for (const [halfWin, step] of [
    [coarseStepSec, 10],
    [12, 1]
  ]) {
    const lo = Math.max(0, best.dtSec - halfWin);
    const hi = Math.min(totalSec, best.dtSec + halfWin);
    for (let dt = lo; dt <= hi; dt += step) {
      const sample = evalPair(dt);
      if (sample && sample.rangeKm < best.rangeKm) {
        best = sample;
      }
    }
  }

  const los = checkEarthLineOfSight(best.r1, best.r2, 50);
  return {
    minRangeKm: best.rangeKm,
    cpaOffsetSec: best.dtSec,
    cpaUtcMs: startUtcMs + best.dtSec * 1000,
    relSpeedKmS: best.relSpeedKmS,
    unobstructed: los.unobstructed,
    minTangentAltKm: los.minTangentAltKm
  };
}

/**
 * 24-hour SGP4-to-SGP4 orbital conjunction / CPA screening helper for Edge API & SDA diagnostics
 */
export function scanTLEConjunction24h(
  primaryTleRaw,
  secondaryTleRaw,
  { startUtcMs = Date.now(), hours = 24, coarseStepSec = 60 } = {}
) {
  const { satrec: satA } = compileTLESatrec(primaryTleRaw);
  return findClosestApproach({
    evalPrimaryStateAt: dtSec => {
      const pv = propagate(satA, new Date(startUtcMs + dtSec * 1000));
      if (!pv || !pv.position || !pv.velocity || typeof pv.position === "boolean") return null;
      return {
        rEciKm: [pv.position.x, pv.position.y, pv.position.z],
        vEciKmS: [pv.velocity.x, pv.velocity.y, pv.velocity.z]
      };
    },
    secondaryTleRaw,
    startUtcMs,
    hours,
    coarseStepSec
  });
}
