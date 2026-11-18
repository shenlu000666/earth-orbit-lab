/**
 * Earth Satellite Astrodynamics & Orbital Mechanics Engine (WGS-84)
 * Shared ES module used by both Cloudflare Worker Edge API and Browser UI.
 */

import {
  J3_EARTH,
  solveFrozenOrbit,
  computeJ2J3ApsidalDriftDegPerDay,
  optimizeAdvancedManeuver,
  propagateUniversalKepler,
  solveLambertUniversal,
  planLambertRendezvous,
  evaluateConjunctionRiskPc,
  evaluateRfLinkBudget,
  estimatePassDataVolumeGB,
  enrichProfileWithRfAndEps,
  computeConstellationDOP
} from "./modules/astrodynamics-v10.js";

export {
  J3_EARTH,
  solveFrozenOrbit,
  computeJ2J3ApsidalDriftDegPerDay,
  optimizeAdvancedManeuver,
  propagateUniversalKepler,
  solveLambertUniversal,
  planLambertRendezvous,
  evaluateConjunctionRiskPc,
  evaluateRfLinkBudget,
  estimatePassDataVolumeGB,
  enrichProfileWithRfAndEps,
  computeConstellationDOP
};

export const EARTH = Object.freeze({
  MU: 398600.4418,             // Standard gravitational parameter [km^3/s^2]
  R_EQ: 6378.137,              // WGS-84 equatorial radius [km]
  R_POLAR: 6356.7523142,       // WGS-84 polar radius [km]
  FLATTENING: 1 / 298.257223563, // WGS-84 flattening f
  J2: 1.08262668e-3,           // Second zonal harmonic coefficient
  J3: J3_EARTH,                // Third zonal harmonic coefficient (pear-shaped asymmetry)
  OMEGA_E: 7.2921150e-5,       // Earth rotation rate [rad/s]
  SIDEREAL_DAY: 86164.0905,    // Sidereal day [s]
  SOLAR_DAY: 86400.0           // Solar day [s]
});

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export const PRESET_ORBITS = [
  {
    id: "iss",
    name: "ISS 国际空间站",
    badge: "LEO · 载人空间站",
    description: "近地低轨载人科学实验室，每天绕地球约 15.5 圈。",
    perigeeAltKm: 408,
    apogeeAltKm: 418,
    inclinationDeg: 51.64,
    raanDeg: 45.0,
    argPerigeeDeg: 30.0,
    trueAnomalyDeg: 25.0,
    targetAltKm: 35786
  },
  {
    id: "tiangong",
    name: "CSS 中国空间站（天宫）",
    badge: "LEO · 载人空间站",
    description: "运行于约 390 km 近圆轨道，倾角 41.47° 兼顾发射效率与国土覆盖。",
    perigeeAltKm: 389,
    apogeeAltKm: 396,
    inclinationDeg: 41.47,
    raanDeg: 110.0,
    argPerigeeDeg: 0.0,
    trueAnomalyDeg: 60.0,
    targetAltKm: 705
  },
  {
    id: "sso",
    name: "SSO 太阳同步遥感轨道",
    badge: "SSO · 光学/SAR遥感",
    description: "利用地球 J2 非球形摄动使升交点进动率约等于 +0.9856°/天，保持地方时恒定。",
    perigeeAltKm: 705,
    apogeeAltKm: 705,
    inclinationDeg: 98.21,
    raanDeg: 20.0,
    argPerigeeDeg: 90.0,
    trueAnomalyDeg: 0.0,
    targetAltKm: 500
  },
  {
    id: "meo-nav",
    name: "北斗 / GPS 中圆导航轨道",
    badge: "MEO · 全球卫星导航",
    description: "约 12 小时恒星周期中圆地球轨道，提供全球连续定位与授时覆盖。",
    perigeeAltKm: 20180,
    apogeeAltKm: 20180,
    inclinationDeg: 55.0,
    raanDeg: 60.0,
    argPerigeeDeg: 0.0,
    trueAnomalyDeg: 40.0,
    targetAltKm: 35786
  },
  {
    id: "gto",
    name: "GTO 地球同步转移轨道",
    badge: "GTO · 大椭圆转移",
    description: "连接低轨停泊轨道与地球静止轨道的椭圆转移轨道，近地点高速、远地点低速。",
    perigeeAltKm: 250,
    apogeeAltKm: 35786,
    inclinationDeg: 27.0,
    raanDeg: 0.0,
    argPerigeeDeg: 180.0,
    trueAnomalyDeg: 115.0,
    targetAltKm: 35786
  },
  {
    id: "geo",
    name: "GEO 地球静止通信轨道",
    badge: "GEO · 静止通信/气象",
    description: "轨道周期严格等于地球自转恒星日（23h 56m 04s），相对地面定点悬停。",
    perigeeAltKm: 35786,
    apogeeAltKm: 35786,
    inclinationDeg: 0.0,
    raanDeg: 105.0,
    argPerigeeDeg: 0.0,
    trueAnomalyDeg: 0.0,
    targetAltKm: 36086
  },
  {
    id: "molniya",
    name: "Molniya 闪电高纬通信轨道",
    badge: "HEO · 临界倾角 63.43°",
    description: "采用临界倾角 63.435° 消除近地点幅角漂移，远地点长时间驻留高纬度上空。",
    perigeeAltKm: 500,
    apogeeAltKm: 39873,
    inclinationDeg: 63.435,
    raanDeg: 80.0,
    argPerigeeDeg: 270.0,
    trueAnomalyDeg: 155.0,
    targetAltKm: 35786
  }
];

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function normalizeDeg(deg) {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

function wrapLonDeg(deg) {
  let lon = ((deg + 180) % 360 + 360) % 360 - 180;
  if (lon === -180) lon = 180;
  return lon;
}

/**
 * Solve Kepler's Equation M = E - e * sin(E) for Eccentric Anomaly E [rad]
 */
export function solveKepler(meanAnomalyRad, e) {
  const M = ((meanAnomalyRad % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  let E = e > 0.8 ? Math.PI : M;
  for (let iter = 0; iter < 30; iter++) {
    const f = E - e * Math.sin(E) - M;
    const fp = 1 - e * Math.cos(E);
    const dE = -f / fp;
    E += dE;
    if (Math.abs(dE) < 1e-12) break;
  }
  return E;
}

/**
 * Convert True Anomaly nu [rad] to Eccentric Anomaly E [rad] and Mean Anomaly M [rad]
 */
export function anomaliesFromTrue(nuRad, e) {
  const halfNu = nuRad / 2;
  const E = 2 * Math.atan2(
    Math.sqrt(1 - e) * Math.sin(halfNu),
    Math.sqrt(1 + e) * Math.cos(halfNu)
  );
  const Enorm = ((E % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const Mnorm = ((Enorm - e * Math.sin(Enorm)) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
  return { eccentricAnomalyRad: Enorm, meanAnomalyRad: Mnorm };
}

/**
 * Convert Eccentric Anomaly E [rad] to True Anomaly nu [rad]
 */
export function trueFromEccentric(ERad, e) {
  const nu = 2 * Math.atan2(
    Math.sqrt(1 + e) * Math.sin(ERad / 2),
    Math.sqrt(1 - e) * Math.cos(ERad / 2)
  );
  return ((nu % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
}

/**
 * Compute ECI position [km] and velocity [km/s] from Keplerian elements
 */
export function keplerianToECI({ aKm, e, incRad, raanRad, argPerigeeRad, nuRad }) {
  const p = aKm * (1 - e * e);
  const r = p / (1 + e * Math.cos(nuRad));

  // Perifocal frame coordinates
  const cosNu = Math.cos(nuRad);
  const sinNu = Math.sin(nuRad);
  const rPqw = [r * cosNu, r * sinNu, 0];

  const vFactor = Math.sqrt(EARTH.MU / p);
  const vPqw = [-vFactor * sinNu, vFactor * (e + cosNu), 0];

  // Rotation matrix PQW -> ECI: R3(-Omega) * R1(-i) * R3(-omega)
  const cO = Math.cos(raanRad);
  const sO = Math.sin(raanRad);
  const ci = Math.cos(incRad);
  const si = Math.sin(incRad);
  const cw = Math.cos(argPerigeeRad);
  const sw = Math.sin(argPerigeeRad);

  const m11 = cO * cw - sO * sw * ci;
  const m12 = -cO * sw - sO * cw * ci;
  const m21 = sO * cw + cO * sw * ci;
  const m22 = -sO * sw + cO * cw * ci;
  const m31 = sw * si;
  const m32 = cw * si;

  const rEci = [
    m11 * rPqw[0] + m12 * rPqw[1],
    m21 * rPqw[0] + m22 * rPqw[1],
    m31 * rPqw[0] + m32 * rPqw[1]
  ];

  const vEci = [
    m11 * vPqw[0] + m12 * vPqw[1],
    m21 * vPqw[0] + m22 * vPqw[1],
    m31 * vPqw[0] + m32 * vPqw[1]
  ];

  return { rKm: r, rEci, vEci };
}

/**
 * Convert ECI position [km] & velocity [km/s] into Classical Orbital Elements (COE)
 */
export function rvToKeplerian(rEci, vEci, mu = EARTH.MU) {
  const [rx, ry, rz] = rEci;
  const [vx, vy, vz] = vEci;
  const rMag = Math.hypot(rx, ry, rz);
  const vMagSq = vx * vx + vy * vy + vz * vz;
  const rDotV = rx * vx + ry * vy + rz * vz;

  // Specific angular momentum h = r x v
  const hx = ry * vz - rz * vy;
  const hy = rz * vx - rx * vz;
  const hz = rx * vy - ry * vx;
  const hMag = Math.hypot(hx, hy, hz);

  // Node vector n = k x h = [-hy, hx, 0]
  const nx = -hy;
  const ny = hx;
  const nMag = Math.hypot(nx, ny);

  // Eccentricity vector e = ((v^2 - mu/r)*r - (r.v)*v) / mu
  const c1 = vMagSq - mu / rMag;
  const ex = (c1 * rx - rDotV * vx) / mu;
  const ey = (c1 * ry - rDotV * vy) / mu;
  const ez = (c1 * rz - rDotV * vz) / mu;
  const e = clamp(Math.hypot(ex, ey, ez), 0, 0.9999);

  // Semi-major axis a
  const energy = 0.5 * vMagSq - mu / rMag;
  const aKm = Math.abs(energy) > 1e-9 ? -mu / (2 * energy) : hMag * hMag / mu;

  // Inclination
  const incRad = Math.acos(clamp(hz / (hMag || 1), -1, 1));
  const equatorial = nMag < 1e-9;
  const circular = e < 1e-8;

  // RAAN
  let raanRad = 0;
  if (!equatorial) {
    raanRad = Math.atan2(ny, nx);
    if (raanRad < 0) raanRad += 2 * Math.PI;
  }

  // Argument of perigee
  let argPerigeeRad = 0;
  if (!circular) {
    if (!equatorial) {
      const cosW = clamp((nx * ex + ny * ey) / (nMag * e), -1, 1);
      argPerigeeRad = ez >= 0 ? Math.acos(cosW) : 2 * Math.PI - Math.acos(cosW);
    } else {
      argPerigeeRad = Math.atan2(ey, ex);
      if (hz < 0) argPerigeeRad = -argPerigeeRad;
      if (argPerigeeRad < 0) argPerigeeRad += 2 * Math.PI;
    }
  }

  // True anomaly
  let nuRad = 0;
  if (!circular) {
    const cosNu = clamp((ex * rx + ey * ry + ez * rz) / (e * rMag), -1, 1);
    nuRad = rDotV >= 0 ? Math.acos(cosNu) : 2 * Math.PI - Math.acos(cosNu);
  } else if (!equatorial) {
    const cosU = clamp((nx * rx + ny * ry) / (nMag * rMag), -1, 1);
    nuRad = rz >= 0 ? Math.acos(cosU) : 2 * Math.PI - Math.acos(cosU);
  } else {
    nuRad = Math.atan2(ry, rx);
    if (hz < 0) nuRad = -nuRad;
    if (nuRad < 0) nuRad += 2 * Math.PI;
  }

  const perigeeAltKm = Math.max(80, aKm * (1 - e) - EARTH.R_EQ);
  const apogeeAltKm = Math.max(perigeeAltKm, aKm * (1 + e) - EARTH.R_EQ);

  return {
    semiMajorAxisKm: aKm,
    eccentricity: e,
    perigeeAltKm,
    apogeeAltKm,
    inclinationDeg: incRad * RAD2DEG,
    raanDeg: normalizeDeg(raanRad * RAD2DEG),
    argPerigeeDeg: normalizeDeg(argPerigeeRad * RAD2DEG),
    trueAnomalyDeg: normalizeDeg(nuRad * RAD2DEG)
  };
}

/**
 * Logarithmic slider mapping [minVal..maxVal] <-> [0..sliderMax]
 */
export function valueToLogSlider(val, minVal = 100, maxVal = 400000, sliderMax = 1000) {
  const safeVal = clamp(Number(val) || minVal, minVal, maxVal);
  const ratio = Math.log(safeVal / minVal) / Math.log(maxVal / minVal);
  return Math.round(clamp(ratio, 0, 1) * sliderMax);
}

export function logSliderToValue(sliderPos, minVal = 100, maxVal = 400000, sliderMax = 1000) {
  const t = clamp((Number(sliderPos) || 0) / sliderMax, 0, 1);
  return minVal * Math.pow(maxVal / minVal, t);
}

export const GROUND_STATIONS = [
  { id: "beijing", name: "北京航天城测控中心", latDeg: 40.072, lonDeg: 116.258, altKm: 0.052 },
  { id: "kashi", name: "喀什深空测控站", latDeg: 39.508, lonDeg: 76.031, altKm: 1.31 },
  { id: "sanya", name: "三亚陆态测控站", latDeg: 18.312, lonDeg: 109.602, altKm: 0.045 },
  { id: "wenchang", name: "文昌航天发射场", latDeg: 19.614, lonDeg: 110.951, altKm: 0.025 },
  { id: "jiuquan", name: "酒泉卫星发射中心", latDeg: 40.96, lonDeg: 100.291, altKm: 1.0 },
  { id: "xichang", name: "西昌卫星发射中心", latDeg: 28.246, lonDeg: 102.027, altKm: 1.83 }
];

/**
 * Convert UTC Date or ms timestamp to Julian Date (JD)
 */
export function dateToJulianDate(dateOrMs = new Date()) {
  const ms = typeof dateOrMs === "number" ? dateOrMs : dateOrMs.getTime();
  return 2440587.5 + ms / 86400000;
}

/**
 * Compute IAU 1982 Greenwich Mean Sidereal Time (GMST) in radians [0, 2π)
 */
export function computeGMST(dateOrMs = new Date()) {
  const jd = dateToJulianDate(dateOrMs);
  const d = jd - 2451545.0;
  const T = d / 36525.0;
  const gmstDeg =
    280.46061837 +
    360.98564736629 * d +
    0.000387933 * T * T -
    (T * T * T) / 38710000.0;
  return normalizeDeg(gmstDeg) * DEG2RAD;
}

/**
 * Compute Sun position in ECI [km] and geographic subsolar point (latDeg, lonDeg)
 */
export function computeSunPositionECI(dateOrMs = new Date(), gmstRad = null) {
  const jd = dateToJulianDate(dateOrMs);
  const n = jd - 2451545.0;
  const Ldeg = normalizeDeg(280.46 + 0.9856474 * n);
  const gRad = normalizeDeg(357.528 + 0.9856003 * n) * DEG2RAD;
  const lambdaRad =
    normalizeDeg(Ldeg + 1.915 * Math.sin(gRad) + 0.02 * Math.sin(2 * gRad)) * DEG2RAD;
  const epsRad = (23.439 - 0.0000004 * n) * DEG2RAD;
  const distAu = 1.00014 - 0.01671 * Math.cos(gRad) - 0.00014 * Math.cos(2 * gRad);
  const distKm = distAu * 149597870.7;

  const ux = Math.cos(lambdaRad);
  const uy = Math.cos(epsRad) * Math.sin(lambdaRad);
  const uz = Math.sin(epsRad) * Math.sin(lambdaRad);
  const rSunEciKm = [ux * distKm, uy * distKm, uz * distKm];

  const g = gmstRad === null ? computeGMST(dateOrMs) : gmstRad;
  const raRad = Math.atan2(uy, ux);
  const subsolarLatDeg = Math.asin(clamp(uz, -1, 1)) * RAD2DEG;
  const subsolarLonDeg = wrapLonDeg((raRad - g) * RAD2DEG);

  return {
    uSunEci: [ux, uy, uz],
    rSunEciKm,
    distKm,
    subsolarLatDeg,
    subsolarLonDeg
  };
}

/**
 * Conical Earth shadow test (Umbra / Penumbra / Sunlight)
 */
export function evaluateSolarEclipse(rSatEciKm, rSunEciKm) {
  const R_SUN_KM = 695700.0;
  const sunDist = Math.hypot(rSunEciKm[0], rSunEciKm[1], rSunEciKm[2]) || 149597870.7;
  const ux = rSunEciKm[0] / sunDist;
  const uy = rSunEciKm[1] / sunDist;
  const uz = rSunEciKm[2] / sunDist;

  const proj = rSatEciKm[0] * ux + rSatEciKm[1] * uy + rSatEciKm[2] * uz;
  if (proj >= 0) {
    return { state: "sunlight", label: "阳照区", inShadow: false };
  }

  const s = -proj;
  const dx = rSatEciKm[0] + s * ux;
  const dy = rSatEciKm[1] + s * uy;
  const dz = rSatEciKm[2] + s * uz;
  const perpKm = Math.hypot(dx, dy, dz);

  const sinUmbra = clamp((R_SUN_KM - EARTH.R_EQ) / sunDist, 0, 0.5);
  const sinPenumbra = clamp((R_SUN_KM + EARTH.R_EQ) / sunDist, 0, 0.5);
  const tanUmbra = sinUmbra / Math.sqrt(1 - sinUmbra * sinUmbra);
  const tanPenumbra = sinPenumbra / Math.sqrt(1 - sinPenumbra * sinPenumbra);

  const rUmbra = Math.max(0, EARTH.R_EQ - s * tanUmbra);
  const rPenumbra = EARTH.R_EQ + s * tanPenumbra;

  if (perpKm <= rUmbra) {
    return { state: "umbra", label: "本影食区", inShadow: true };
  }
  if (perpKm <= rPenumbra) {
    return { state: "penumbra", label: "半影过渡", inShadow: true };
  }
  return { state: "sunlight", label: "阳照区", inShadow: false };
}

/**
 * Compute Day/Night Terminator curve points [lonDeg, latDeg] across [-180..180]
 */
export function computeTerminatorCurve(subsolarLatDeg, subsolarLonDeg, stepDeg = 3) {
  const decRad =
    (Math.abs(subsolarLatDeg) < 0.05 ? (subsolarLatDeg >= 0 ? 0.05 : -0.05) : subsolarLatDeg) *
    DEG2RAD;
  const tanDec = Math.tan(decRad);
  const curve = [];
  for (let lon = -180; lon <= 180; lon += stepDeg) {
    const dLon = (lon - subsolarLonDeg) * DEG2RAD;
    const latRad = Math.atan(-Math.cos(dLon) / tanDec);
    curve.push([lon, latRad * RAD2DEG]);
  }
  const darkPoleLat = subsolarLatDeg >= 0 ? -90 : 90;
  return { curve, darkPoleLat };
}

/**
 * Convert WGS-84 Geodetic (latDeg, lonDeg, altKm) to ECEF [km]
 */
export function geodeticToECEF(latDeg, lonDeg, altKm = 0) {
  const f = EARTH.FLATTENING;
  const e2 = 2 * f - f * f;
  const phi = latDeg * DEG2RAD;
  const lam = lonDeg * DEG2RAD;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const N = EARTH.R_EQ / Math.sqrt(1 - e2 * sinPhi * sinPhi);

  const x = (N + altKm) * cosPhi * Math.cos(lam);
  const y = (N + altKm) * cosPhi * Math.sin(lam);
  const z = (N * (1 - e2) + altKm) * sinPhi;
  return [x, y, z];
}

/**
 * Convert ECI position [km] to exact WGS-84 Geodetic lat/lon/alt (Bowring's method)
 */
export function eciToSubsatellitePoint(rEci, gmstRad = 0) {
  const [x, y, z] = rEci;
  const rMag = Math.hypot(x, y, z);
  const cosG = Math.cos(gmstRad);
  const sinG = Math.sin(gmstRad);

  // ECEF coordinates
  const xEcef = cosG * x + sinG * y;
  const yEcef = -sinG * x + cosG * y;
  const zEcef = z;

  const lonDeg = wrapLonDeg(Math.atan2(yEcef, xEcef) * RAD2DEG);
  const geocentricLatDeg = Math.asin(clamp(zEcef / (rMag || 1), -1, 1)) * RAD2DEG;

  // Exact WGS-84 Bowring Geodetic Transformation
  const a = EARTH.R_EQ;
  const f = EARTH.FLATTENING;
  const b = a * (1 - f);
  const e2 = 2 * f - f * f;
  const ep2 = (a * a - b * b) / (b * b);
  const p = Math.hypot(xEcef, yEcef);

  let geodeticLatRad;
  let altKm;
  if (p < 1e-6) {
    geodeticLatRad = zEcef >= 0 ? Math.PI / 2 : -Math.PI / 2;
    altKm = Math.abs(zEcef) - b;
  } else {
    const theta = Math.atan2(zEcef * a, p * b);
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    geodeticLatRad = Math.atan2(
      zEcef + ep2 * b * sinT * sinT * sinT,
      p - e2 * a * cosT * cosT * cosT
    );
    const sinPhi = Math.sin(geodeticLatRad);
    const cosPhi = Math.cos(geodeticLatRad);
    const N = a / Math.sqrt(1 - e2 * sinPhi * sinPhi);
    if (Math.abs(geodeticLatRad) < 75 * DEG2RAD) {
      altKm = p / cosPhi - N;
    } else {
      altKm = zEcef / sinPhi - N * (1 - e2);
    }
  }

  return {
    latDeg: geodeticLatRad * RAD2DEG,
    geocentricLatDeg,
    lonDeg,
    altKm,
    sphericalAltKm: rMag - EARTH.R_EQ,
    rMagKm: rMag
  };
}

const LIGHT_SPEED_KMS = 299792.458;

/**
 * Compute topocentric Azimuth / Elevation / Slant Range + optional Range-Rate, RF Doppler & FSPL from a WGS-84 ground station
 */
export function computeTopocentricLookAngles(
  rSatEciKm,
  gmstRad,
  station,
  minElevationDeg = 10,
  vSatEciKmS = null,
  freqMhz = 2250
) {
  const cosG = Math.cos(gmstRad);
  const sinG = Math.sin(gmstRad);
  const xSatEcef = cosG * rSatEciKm[0] + sinG * rSatEciKm[1];
  const ySatEcef = -sinG * rSatEciKm[0] + cosG * rSatEciKm[1];
  const zSatEcef = rSatEciKm[2];

  const [xSta, ySta, zSta] = geodeticToECEF(station.latDeg, station.lonDeg, station.altKm || 0);
  const rx = xSatEcef - xSta;
  const ry = ySatEcef - ySta;
  const rz = zSatEcef - zSta;
  const rangeKm = Math.hypot(rx, ry, rz);

  const phi = station.latDeg * DEG2RAD;
  const lam = station.lonDeg * DEG2RAD;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const sinLam = Math.sin(lam);
  const cosLam = Math.cos(lam);

  // ECEF difference -> East, North, Up (ENU)
  const east = -sinLam * rx + cosLam * ry;
  const north = -sinPhi * cosLam * rx - sinPhi * sinLam * ry + cosPhi * rz;
  const up = cosPhi * cosLam * rx + cosPhi * sinLam * ry + sinPhi * rz;

  const elevationDeg = Math.asin(clamp(up / (rangeKm || 1), -1, 1)) * RAD2DEG;
  const azimuthDeg = normalizeDeg(Math.atan2(east, north) * RAD2DEG);

  let rangeRateKmS = 0;
  let dopplerHz = 0;
  if (Array.isArray(vSatEciKmS) && rangeKm > 1e-6) {
    // Exact time derivative of r_ECEF = R_z(gmst) * r_ECI (station is fixed in ECEF)
    const vxEcef = cosG * vSatEciKmS[0] + sinG * vSatEciKmS[1] + EARTH.OMEGA_E * ySatEcef;
    const vyEcef = -sinG * vSatEciKmS[0] + cosG * vSatEciKmS[1] - EARTH.OMEGA_E * xSatEcef;
    const vzEcef = vSatEciKmS[2];
    rangeRateKmS = (rx * vxEcef + ry * vyEcef + rz * vzEcef) / rangeKm;
    dopplerHz = (-rangeRateKmS / LIGHT_SPEED_KMS) * (Math.max(1, freqMhz) * 1e6);
  }

  const fsplDb =
    32.4478 + 20 * Math.log10(Math.max(0.01, rangeKm)) + 20 * Math.log10(Math.max(1, freqMhz));

  return {
    azimuthDeg,
    elevationDeg,
    rangeKm,
    rangeRateKmS,
    dopplerHz,
    fsplDb,
    visible: elevationDeg >= minElevationDeg
  };
}

/**
 * Compute Earth central angle [rad] of visibility footprint for minimum elevation mask [deg]
 */
export function computeElevationFootprintAngle(radiusKm, minElevationDeg = 0) {
  if (radiusKm <= EARTH.R_EQ) return 0;
  const elRad = clamp(minElevationDeg, 0, 85) * DEG2RAD;
  const ratio = clamp((EARTH.R_EQ * Math.cos(elRad)) / radiusKm, -1, 1);
  return Math.max(0, Math.acos(ratio) - elRad);
}

/**
 * Generic pass scanner given an evaluator `evalPosAt(dtSec) -> rEciKm`
 * Computes AOS/TCA/LOS, station solar elevation, naked-eye optical visibility, and 25-point polar skyArc.
 */
export function scanPassesWithEvaluator(
  evalPosAt,
  station,
  { startUtcMs = Date.now(), hours = 24, minElevationDeg = 10, maxPasses = 10, stepSec = 25 } = {}
) {
  const gmst0 = computeGMST(startUtcMs);

  const evalAt = dtSec => {
    const rEci = evalPosAt(dtSec);
    if (!rEci) return { azimuthDeg: 0, elevationDeg: -90, rangeKm: 999999, visible: false, rEci: null };
    const gmst = gmst0 + EARTH.OMEGA_E * dtSec;
    const look = computeTopocentricLookAngles(rEci, gmst, station, minElevationDeg);
    return { ...look, rEci, gmst };
  };

  const refineCrossing = (tLow, tHigh, rising) => {
    let lo = tLow;
    let hi = tHigh;
    for (let i = 0; i < 10; i++) {
      const mid = 0.5 * (lo + hi);
      const look = evalAt(mid);
      const above = look.elevationDeg >= minElevationDeg;
      if (rising ? above : !above) hi = mid;
      else lo = mid;
    }
    return 0.5 * (lo + hi);
  };

  const totalSec = hours * 3600;
  const passes = [];

  let inPass = false;
  let aosDt = 0;
  let aosAz = 0;
  let bestEl = -90;
  let bestDt = 0;
  let bestRange = 0;
  let bestAz = 0;
  let prevLook = evalAt(0);
  if (prevLook.visible) {
    inPass = true;
    aosDt = 0;
    aosAz = prevLook.azimuthDeg;
    bestEl = prevLook.elevationDeg;
    bestDt = 0;
    bestRange = prevLook.rangeKm;
    bestAz = prevLook.azimuthDeg;
  }

  for (let dt = stepSec; dt <= totalSec; dt += stepSec) {
    const curLook = evalAt(dt);
    if (!inPass && curLook.visible) {
      aosDt = refineCrossing(dt - stepSec, dt, true);
      const aosLook = evalAt(aosDt);
      inPass = true;
      aosAz = aosLook.azimuthDeg;
      bestEl = curLook.elevationDeg;
      bestDt = dt;
      bestRange = curLook.rangeKm;
      bestAz = curLook.azimuthDeg;
    } else if (inPass && curLook.visible) {
      if (curLook.elevationDeg > bestEl) {
        bestEl = curLook.elevationDeg;
        bestDt = dt;
        bestRange = curLook.rangeKm;
        bestAz = curLook.azimuthDeg;
      }
    } else if (inPass && !curLook.visible) {
      const losDt = refineCrossing(dt - stepSec, dt, false);
      const losLook = evalAt(losDt);

      // Fine search peak TCA around bestDt
      const fineStart = Math.max(aosDt, bestDt - stepSec);
      const fineEnd = Math.min(losDt, bestDt + stepSec);
      for (let f = fineStart; f <= fineEnd; f += 2) {
        const fl = evalAt(f);
        if (fl.elevationDeg > bestEl) {
          bestEl = fl.elevationDeg;
          bestDt = f;
          bestRange = fl.rangeKm;
          bestAz = fl.azimuthDeg;
        }
      }

      if (losDt - aosDt >= 20) {
        const tcaMs = startUtcMs + bestDt * 1000;
        const tcaEval = evalAt(bestDt);
        const sunAtTca = computeSunPositionECI(tcaMs, tcaEval.gmst);
        const sunLookAtStation = computeTopocentricLookAngles(sunAtTca.rSunEciKm, tcaEval.gmst, station, -90);
        const satShadowAtTca = tcaEval.rEci
          ? evaluateSolarEclipse(tcaEval.rEci, sunAtTca.rSunEciKm)
          : { inShadow: true };
        const opticalVisible = sunLookAtStation.elevationDeg <= -6.0 && !satShadowAtTca.inShadow;

        // Sample 24 sky-arc points for Polar Az-El Skyplot
        const skyArc = [];
        const arcSteps = 24;
        for (let k = 0; k <= arcSteps; k++) {
          const sampleDt = aosDt + ((losDt - aosDt) * k) / arcSteps;
          const sl = evalAt(sampleDt);
          const sSun = computeSunPositionECI(startUtcMs + sampleDt * 1000, sl.gmst);
          const sShadow = sl.rEci ? evaluateSolarEclipse(sl.rEci, sSun.rSunEciKm) : { inShadow: true };
          skyArc.push({
            dtSec: sampleDt,
            utcMs: startUtcMs + sampleDt * 1000,
            azDeg: sl.azimuthDeg,
            elDeg: Math.max(0, sl.elevationDeg),
            rangeKm: sl.rangeKm,
            sunlit: !sShadow.inShadow
          });
        }

        passes.push({
          aosUtcMs: startUtcMs + aosDt * 1000,
          tcaUtcMs: tcaMs,
          losUtcMs: startUtcMs + losDt * 1000,
          durationSec: Math.round(losDt - aosDt),
          aosAzimuthDeg: aosAz,
          tcaAzimuthDeg: bestAz,
          losAzimuthDeg: losLook.azimuthDeg,
          maxElevationDeg: bestEl,
          minRangeKm: bestRange,
          sunElevationAtTcaDeg: sunLookAtStation.elevationDeg,
          satSunlitAtTca: !satShadowAtTca.inShadow,
          opticalVisible,
          daylitImaging: Boolean(!satShadowAtTca.inShadow && sunLookAtStation.elevationDeg >= 8),
          skyArc
        });
        if (passes.length >= maxPasses) break;
      }
      inPass = false;
    }
    prevLook = curLook;
  }

  return passes;
}

/**
 * Predict upcoming ground station passes over the next `hours` using J2 secular propagation
 */
export function predictGroundPasses(
  orbitResult,
  station,
  { startUtcMs = Date.now(), hours = 24, minElevationDeg = 10, maxPasses = 10 } = {}
) {
  const {
    semiMajorAxisKm: aKm,
    eccentricity: e,
    inclinationDeg,
    raanDeg,
    argPerigeeDeg,
    meanAnomalyDeg
  } = orbitResult.elements;
  const { meanMotionRadPerSec, periodSec } = orbitResult.kinematics;
  const { nodalPrecessionDegPerDay, apsidalRotationDegPerDay } = orbitResult.perturbations;

  const incRad = inclinationDeg * DEG2RAD;
  const raan0 = raanDeg * DEG2RAD;
  const argp0 = argPerigeeDeg * DEG2RAD;
  const M0 = meanAnomalyDeg * DEG2RAD;
  const raanDot = (nodalPrecessionDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;
  const argpDot = (apsidalRotationDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;
  const stepSec = Math.max(15, Math.min(45, Math.round(periodSec / 180)));

  return scanPassesWithEvaluator(
    dtSec => {
      const M = M0 + meanMotionRadPerSec * dtSec;
      const E = solveKepler(M, e);
      const nuRad = trueFromEccentric(E, e);
      return keplerianToECI({
        aKm,
        e,
        incRad,
        raanRad: raan0 + raanDot * dtSec,
        argPerigeeRad: argp0 + argpDot * dtSec,
        nuRad
      }).rEci;
    },
    station,
    { startUtcMs, hours, minElevationDeg, maxPasses, stepSec }
  );
}

/**
 * Evaluate multi-station TT&C ground network joint coverage ratio & longest tracking blackout gap over `hours`
 */
export function evaluateGroundNetworkCoverage(
  orbitResult,
  stations = [],
  { startUtcMs = Date.now(), hours = 24, minElevationDeg = 10, stepSec = 60, evalPosAt = null } = {}
) {
  if (!Array.isArray(stations) || stations.length === 0) {
    return {
      stationCount: 0,
      coverageRatio: 0,
      coveragePercent: 0,
      totalContactSec: 0,
      maxGapSec: hours * 3600
    };
  }

  let getPos = evalPosAt;
  if (!getPos) {
    const {
      semiMajorAxisKm: aKm,
      eccentricity: e,
      inclinationDeg,
      raanDeg,
      argPerigeeDeg,
      meanAnomalyDeg
    } = orbitResult.elements;
    const { meanMotionRadPerSec } = orbitResult.kinematics;
    const { nodalPrecessionDegPerDay, apsidalRotationDegPerDay } = orbitResult.perturbations;
    const incRad = inclinationDeg * DEG2RAD;
    const raan0 = raanDeg * DEG2RAD;
    const argp0 = argPerigeeDeg * DEG2RAD;
    const M0 = meanAnomalyDeg * DEG2RAD;
    const raanDot = (nodalPrecessionDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;
    const argpDot = (apsidalRotationDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;

    getPos = dtSec => {
      const M = M0 + meanMotionRadPerSec * dtSec;
      const E = solveKepler(M, e);
      const nuRad = trueFromEccentric(E, e);
      return keplerianToECI({
        aKm,
        e,
        incRad,
        raanRad: raan0 + raanDot * dtSec,
        argPerigeeRad: argp0 + argpDot * dtSec,
        nuRad
      }).rEci;
    };
  }

  const gmst0 = computeGMST(startUtcMs);
  const totalSec = hours * 3600;
  const steps = Math.max(1, Math.floor(totalSec / stepSec));
  let coveredSteps = 0;
  let currentGapSteps = 0;
  let maxGapSteps = 0;

  for (let i = 0; i <= steps; i++) {
    const dt = i * stepSec;
    const rEci = getPos(dt);
    const gmst = gmst0 + EARTH.OMEGA_E * dt;
    let anyVisible = false;
    if (rEci) {
      for (let s = 0; s < stations.length; s++) {
        if (computeTopocentricLookAngles(rEci, gmst, stations[s], minElevationDeg).visible) {
          anyVisible = true;
          break;
        }
      }
    }
    if (anyVisible) {
      coveredSteps++;
      if (currentGapSteps > maxGapSteps) maxGapSteps = currentGapSteps;
      currentGapSteps = 0;
    } else {
      currentGapSteps++;
    }
  }
  if (currentGapSteps > maxGapSteps) maxGapSteps = currentGapSteps;

  const totalSamples = steps + 1;
  const coverageRatio = coveredSteps / totalSamples;
  return {
    stationCount: stations.length,
    coverageRatio,
    coveragePercent: coverageRatio * 100,
    totalContactSec: Math.round(coverageRatio * totalSec),
    maxGapSec: Math.min(totalSec, maxGapSteps * stepSec)
  };
}

// Piecewise exponential thermosphere model (CIRA / US Standard Atmosphere 1976 mean solar activity)
const THERMOSPHERE_TABLE = [
  [80, 1.846e-5, 5.4],
  [100, 5.297e-7, 5.877],
  [130, 8.152e-9, 16.14],
  [150, 2.070e-9, 26.828],
  [200, 2.789e-10, 37.105],
  [250, 7.248e-11, 45.546],
  [300, 2.418e-11, 53.628],
  [350, 9.518e-12, 53.298],
  [400, 3.725e-12, 58.515],
  [450, 1.585e-12, 60.828],
  [500, 6.967e-13, 63.822],
  [600, 1.454e-13, 71.835],
  [700, 3.614e-14, 88.667],
  [800, 1.170e-14, 124.64],
  [900, 5.245e-15, 181.05],
  [1000, 3.019e-15, 268.0]
];

/**
 * Estimate LEO atmospheric density, orbital semi-major axis decay rate [m/day], and annual station-keeping Δv
 */
export function estimateAtmosphericDrag({
  perigeeAltKm,
  semiMajorAxisKm,
  eccentricity,
  periodSec,
  meanMotionRadPerSec,
  ballisticCoeffKgM2 = 110,
  spaceWeather = "nominal"
}) {
  const wxMode = spaceWeather === "quiet" || spaceWeather === "storm" ? spaceWeather : "nominal";
  if (perigeeAltKm > 1100) {
    return {
      negligible: true,
      spaceWeather: wxMode,
      weatherMultiplier: 1.0,
      densityPerigeeKgM3: 0,
      decayMetersPerDay: 0,
      stationkeepingMpsPerYear: 0,
      lifetimeLabel: "> 10,000 年 (超高轨基本无大气阻力)"
    };
  }

  let base = THERMOSPHERE_TABLE[0];
  for (const row of THERMOSPHERE_TABLE) {
    if (perigeeAltKm >= row[0]) base = row;
    else break;
  }
  const [h0, rho0, scaleH] = base;
  const uAlt = clamp((perigeeAltKm - 120) / 580, 0, 1);
  const weatherMultiplier =
    wxMode === "quiet"
      ? 0.82 * Math.pow(0.16 / 0.82, Math.pow(uAlt, 0.82))
      : wxMode === "storm"
      ? 1.45 * Math.pow(13.5 / 1.45, Math.pow(uAlt, 0.75))
      : 1.0;
  const rhoPerigee = rho0 * Math.exp(-(perigeeAltKm - h0) / scaleH) * weatherMultiplier;

  // King-Hele eccentricity attenuation factor around perigee
  const z = (semiMajorAxisKm * eccentricity) / scaleH;
  const eccAtten = z > 0.25 ? Math.min(1, Math.sqrt(1 / (2 * Math.PI * z))) : 1.0;

  const aMeters = semiMajorAxisKm * 1000;
  const bc = Math.max(15, ballisticCoeffKgM2);
  const deltaAPerRevM = 2 * Math.PI * (rhoPerigee / bc) * aMeters * aMeters * eccAtten;
  const revsPerDay = EARTH.SOLAR_DAY / Math.max(1, periodSec);
  const decayMetersPerDay = deltaAPerRevM * revsPerDay;
  const stationkeepingMpsPerYear = 0.5 * meanMotionRadPerSec * (decayMetersPerDay * 365.25);

  const marginKm = Math.max(1, perigeeAltKm - 120);
  const approxYears = (marginKm * 1000) / Math.max(1e-6, decayMetersPerDay * 365.25 * 2.2);
  let lifetimeLabel;
  if (approxYears < 0.1) lifetimeLabel = `< ${Math.max(1, Math.round(approxYears * 365))} 天 (快速再入衰减)`;
  else if (approxYears < 2) lifetimeLabel = `约 ${(approxYears * 12).toFixed(1)} 个月`;
  else if (approxYears < 200) lifetimeLabel = `约 ${approxYears.toFixed(1)} 年`;
  else lifetimeLabel = "> 200 年 (长寿命稳定轨道)";

  return {
    negligible: decayMetersPerDay < 0.05,
    spaceWeather: wxMode,
    weatherMultiplier,
    densityPerigeeKgM3: rhoPerigee,
    decayMetersPerDay,
    stationkeepingMpsPerYear,
    lifetimeLabel
  };
}

/**
 * Sample 1 full orbital period uniformly in time for telemetry profile plotting & exact eclipse integration
 */
export function sampleOrbitProfile(orbitResult, rSunEciKm = null, steps = 120, startGmstRad = 0) {
  const {
    semiMajorAxisKm: aKm,
    eccentricity: e,
    inclinationDeg,
    raanDeg,
    argPerigeeDeg
  } = orbitResult.elements;
  const { periodSec, meanMotionRadPerSec } = orbitResult.kinematics;
  const incRad = inclinationDeg * DEG2RAD;
  const raanRad = raanDeg * DEG2RAD;
  const argPerigeeRad = argPerigeeDeg * DEG2RAD;

  const samples = [];
  let eclipseSteps = 0;

  for (let i = 0; i <= steps; i++) {
    const tSec = (i / steps) * periodSec;
    const M = meanMotionRadPerSec * tSec;
    const E = solveKepler(M, e);
    const nuRad = trueFromEccentric(E, e);
    const { rEci, vEci } = keplerianToECI({
      aKm,
      e,
      incRad,
      raanRad,
      argPerigeeRad,
      nuRad
    });
    const speedKmS = Math.hypot(vEci[0], vEci[1], vEci[2]);
    const sub = eciToSubsatellitePoint(rEci, startGmstRad + EARTH.OMEGA_E * tSec);
    const shadow = rSunEciKm ? evaluateSolarEclipse(rEci, rSunEciKm) : { state: "sunlight", inShadow: false };
    if (i < steps && shadow.inShadow) eclipseSteps++;

    samples.push({
      tSec,
      rEciKm: rEci,
      vEciKmS: vEci,
      altKm: sub.altKm,
      speedKmS,
      latDeg: sub.latDeg,
      lonDeg: sub.lonDeg,
      inShadow: shadow.inShadow,
      shadowState: shadow.state
    });
  }

  const exactEclipseMin = ((eclipseSteps / steps) * periodSec) / 60;
  return { samples, exactEclipseMin };
}

/**
 * Classify orbital regime from altitudes, eccentricity, and inclination
 */
export function classifyOrbit({ perigeeAltKm, apogeeAltKm, e, inclinationDeg, nodalPrecessionDegPerDay }) {
  const meanAlt = 0.5 * (perigeeAltKm + apogeeAltKm);
  if (Math.abs(meanAlt - 35786) < 350 && e < 0.02 && inclinationDeg < 2.0) {
    return "GEO · 地球静止轨道";
  }
  if (Math.abs(meanAlt - 35786) < 350 && e < 0.1) {
    return "GSO · 倾斜地球同步轨道";
  }
  if (e >= 0.25 && apogeeAltKm > 25000 && Math.abs(inclinationDeg - 63.435) < 3.0) {
    return "Molniya / HEO · 临界倾角大椭圆轨道";
  }
  if (e >= 0.2 && perigeeAltKm < 2000 && apogeeAltKm > 20000) {
    return "GTO / HEO · 大椭圆转移轨道";
  }
  if (meanAlt <= 2000 && Math.abs(nodalPrecessionDegPerDay - 0.9856) < 0.08) {
    return "SSO · 太阳同步低地球轨道";
  }
  if (meanAlt <= 2000) {
    return "LEO · 低地球轨道";
  }
  if (meanAlt < 34000) {
    return "MEO · 中地球轨道";
  }
  return "HEO / Super-GEO · 高地球轨道";
}

function numOr(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Full orbital calculation from input parameters.
 * Supports either { mode: 'altitudes', perigeeAltKm, apogeeAltKm } or { mode: 'kepler', semiMajorAxisKm, eccentricity }.
 */
export function calculateOrbit(rawInput = {}) {
  const mode = rawInput.mode === "kepler" ? "kepler" : "altitudes";
  let rPerigeeKm;
  let rApogeeKm;
  let aKm;
  let e;

  if (mode === "kepler") {
    aKm = Math.max(EARTH.R_EQ + 100, numOr(rawInput.semiMajorAxisKm, 6791.137));
    e = clamp(numOr(rawInput.eccentricity, 0), 0, 0.95);
    rPerigeeKm = aKm * (1 - e);
    rApogeeKm = aKm * (1 + e);
    if (rPerigeeKm < EARTH.R_EQ + 80) {
      rPerigeeKm = EARTH.R_EQ + 80;
      e = clamp(1 - rPerigeeKm / aKm, 0, 0.95);
      rApogeeKm = aKm * (1 + e);
    }
  } else {
    const h1 = Math.max(80, numOr(rawInput.perigeeAltKm, 408));
    const h2 = Math.max(80, numOr(rawInput.apogeeAltKm, 418));
    const hp = Math.min(h1, h2);
    const ha = Math.max(h1, h2);
    rPerigeeKm = EARTH.R_EQ + hp;
    rApogeeKm = EARTH.R_EQ + ha;
    aKm = 0.5 * (rPerigeeKm + rApogeeKm);
    e = (rApogeeKm - rPerigeeKm) / (rApogeeKm + rPerigeeKm);
  }

  const perigeeAltKm = rPerigeeKm - EARTH.R_EQ;
  const apogeeAltKm = rApogeeKm - EARTH.R_EQ;
  const semiMinorAxisKm = aKm * Math.sqrt(1 - e * e);
  const semiLatusRectumKm = aKm * (1 - e * e);

  const inclinationDeg = clamp(numOr(rawInput.inclinationDeg, 51.64), 0, 180);
  const raanDeg = normalizeDeg(numOr(rawInput.raanDeg, 45));
  const argPerigeeDeg = normalizeDeg(numOr(rawInput.argPerigeeDeg, 30));
  const trueAnomalyDeg = normalizeDeg(numOr(rawInput.trueAnomalyDeg, 25));
  const targetAltKm = clamp(numOr(rawInput.targetAltKm, 35786), 100, 400000);
  const targetInclinationDeg = clamp(
    numOr(rawInput.targetInclinationDeg, inclinationDeg),
    0,
    180
  );
  const ispSec = clamp(numOr(rawInput.ispSec, 315), 50, 5000);
  const spacecraftMassKg = clamp(numOr(rawInput.spacecraftMassKg, 1000), 5, 500000);
  const thrustMN = clamp(numOr(rawInput.thrustMN, 200), 1, 500000);
  const ballisticCoeffKgM2 = clamp(numOr(rawInput.ballisticCoeffKgM2, 110), 15, 2000);
  const isLowThrust =
    rawInput.propulsionMode === "electric"
      ? true
      : rawInput.propulsionMode === "impulsive"
        ? false
        : ispSec >= 900;

  const incRad = inclinationDeg * DEG2RAD;
  const raanRad = raanDeg * DEG2RAD;
  const argPerigeeRad = argPerigeeDeg * DEG2RAD;
  const nuRad = trueAnomalyDeg * DEG2RAD;

  // Mean motion & orbital period
  const meanMotionRadPerSec = Math.sqrt(EARTH.MU / Math.pow(aKm, 3));
  const periodSec = (2 * Math.PI) / meanMotionRadPerSec;
  const periodMin = periodSec / 60;
  const periodHours = periodSec / 3600;
  const revsPerSolarDay = EARTH.SOLAR_DAY / periodSec;
  const revsPerSiderealDay = EARTH.SIDEREAL_DAY / periodSec;

  // Velocities [km/s]
  const vPerigeeKmS = Math.sqrt(EARTH.MU * (2 / rPerigeeKm - 1 / aKm));
  const vApogeeKmS = Math.sqrt(EARTH.MU * (2 / rApogeeKm - 1 / aKm));
  const vCircularMeanKmS = Math.sqrt(EARTH.MU / aKm);
  const vEscapeAtPerigeeKmS = Math.sqrt((2 * EARTH.MU) / rPerigeeKm);

  // Instantaneous state at nu
  const { rKm, rEci, vEci } = keplerianToECI({
    aKm,
    e,
    incRad,
    raanRad,
    argPerigeeRad,
    nuRad
  });
  const vInstKmS = Math.hypot(vEci[0], vEci[1], vEci[2]);
  const altInstKm = rKm - EARTH.R_EQ;
  const flightPathAngleDeg =
    Math.atan2(e * Math.sin(nuRad), 1 + e * Math.cos(nuRad)) * RAD2DEG;

  const { eccentricAnomalyRad, meanAnomalyRad } = anomaliesFromTrue(nuRad, e);
  const timeSincePerigeeSec = meanAnomalyRad / meanMotionRadPerSec;

  // Specific mechanical energy & angular momentum
  const specificEnergyKm2S2 = -EARTH.MU / (2 * aKm);
  const specificAngularMomentumKm2S = Math.sqrt(EARTH.MU * semiLatusRectumKm);

  // J2 secular perturbations
  const j2Factor =
    1.5 *
    EARTH.J2 *
    Math.pow(EARTH.R_EQ / semiLatusRectumKm, 2) *
    meanMotionRadPerSec;
  const nodalPrecessionRadS = -j2Factor * Math.cos(incRad);
  const apsidalRotationRadS =
    0.5 * j2Factor * (5 * Math.pow(Math.cos(incRad), 2) - 1);

  const nodalPrecessionDegPerDay = nodalPrecessionRadS * RAD2DEG * EARTH.SOLAR_DAY;
  const apsidalRotationDegPerDay = apsidalRotationRadS * RAD2DEG * EARTH.SOLAR_DAY;

  // Sub-satellite point & horizon footprint
  const subSat = eciToSubsatellitePoint(rEci, 0);
  const centralAngleRad = Math.acos(clamp(EARTH.R_EQ / rKm, -1, 1));
  const swathRadiusKm = EARTH.R_EQ * centralAngleRad;
  const slantRangeHorizonKm = Math.sqrt(Math.max(0, rKm * rKm - EARTH.R_EQ * EARTH.R_EQ));
  const earthCoveragePercent = 0.5 * (1 - EARTH.R_EQ / rKm) * 100;
  const eclipseFractionApprox =
    Math.asin(clamp(EARTH.R_EQ / aKm, 0, 1)) / Math.PI;

  // Coplanar & Combined Plane-Change Hohmann Transfer + Tsiolkovsky Propellant Budget
  const G0_MS2 = 9.80665;
  const rInitialTransferKm = rPerigeeKm;
  const rTargetKm = EARTH.R_EQ + targetAltKm;
  const aTransferKm = 0.5 * (rInitialTransferKm + rTargetKm);
  const eTransfer = Math.abs(rTargetKm - rInitialTransferKm) / (rTargetKm + rInitialTransferKm);
  const vInitAtPerigee = vPerigeeKmS;
  const vTransfer1 = Math.sqrt(EARTH.MU * (2 / rInitialTransferKm - 1 / aTransferKm));
  const vTransfer2 = Math.sqrt(EARTH.MU * (2 / rTargetKm - 1 / aTransferKm));
  const vTargetCirc = Math.sqrt(EARTH.MU / rTargetKm);

  const dv1CoplanarKmS = Math.abs(vTransfer1 - vInitAtPerigee);
  const dv2CoplanarKmS = Math.abs(vTargetCirc - vTransfer2);
  const dvCoplanarKmS = dv1CoplanarKmS + dv2CoplanarKmS;

  const planeChangeDeg = Math.abs(targetInclinationDeg - inclinationDeg);
  const deltaIncRad = planeChangeDeg * DEG2RAD;

  let dv1KmS;
  let dv2KmS;
  if (rTargetKm >= rInitialTransferKm) {
    // Ascending transfer: execute plane change at outer apogee where velocity is minimum
    dv1KmS = dv1CoplanarKmS;
    dv2KmS = Math.sqrt(
      Math.max(0, vTransfer2 * vTransfer2 + vTargetCirc * vTargetCirc - 2 * vTransfer2 * vTargetCirc * Math.cos(deltaIncRad))
    );
  } else {
    // Descending transfer: execute plane change at higher initial radius
    dv1KmS = Math.sqrt(
      Math.max(
        0,
        vInitAtPerigee * vInitAtPerigee + vTransfer1 * vTransfer1 - 2 * vInitAtPerigee * vTransfer1 * Math.cos(deltaIncRad)
      )
    );
    dv2KmS = dv2CoplanarKmS;
  }
  const dvTotalKmS = dv1KmS + dv2KmS;

  // Edelbaum Continuous Low-Thrust Spiral Transfer (valid for Hall / Ion electric thrusters)
  const vInitCircEq = Math.sqrt(EARTH.MU / aKm);
  const edelbaumCosArg = Math.min(Math.PI, 0.5 * Math.PI * deltaIncRad);
  const edelbaumDvKmS = Math.sqrt(
    Math.max(
      0,
      vInitCircEq * vInitCircEq +
        vTargetCirc * vTargetCirc -
        2 * vInitCircEq * vTargetCirc * Math.cos(edelbaumCosArg)
    )
  );

  const activeDvKmS = isLowThrust ? edelbaumDvKmS : dvTotalKmS;
  const impulsivePropellantFraction = 1 - Math.exp(-(dvTotalKmS * 1000) / (ispSec * G0_MS2));
  const propellantMassFraction = 1 - Math.exp(-(activeDvKmS * 1000) / (ispSec * G0_MS2));
  const propellantKgPerTon = propellantMassFraction * 1000;
  const propellantMassKg = spacecraftMassKg * propellantMassFraction;
  const thrustNewton = thrustMN / 1000;
  const spiralTransferSec = (propellantMassKg * ispSec * G0_MS2) / Math.max(1e-5, thrustNewton);
  const spiralTransferDays = spiralTransferSec / EARTH.SOLAR_DAY;
  const transferTimeSec = Math.PI * Math.sqrt(Math.pow(aTransferKm, 3) / EARTH.MU);

  const drag = estimateAtmosphericDrag({
    perigeeAltKm,
    semiMajorAxisKm: aKm,
    eccentricity: e,
    periodSec,
    meanMotionRadPerSec,
    ballisticCoeffKgM2,
    spaceWeather: rawInput.spaceWeather
  });

  const regime = classifyOrbit({
    perigeeAltKm,
    apogeeAltKm,
    e,
    inclinationDeg,
    nodalPrecessionDegPerDay
  });

  return {
    regime,
    elements: {
      semiMajorAxisKm: aKm,
      semiMinorAxisKm,
      semiLatusRectumKm,
      eccentricity: e,
      perigeeRadiusKm: rPerigeeKm,
      apogeeRadiusKm: rApogeeKm,
      perigeeAltKm,
      apogeeAltKm,
      inclinationDeg,
      raanDeg,
      argPerigeeDeg,
      trueAnomalyDeg,
      eccentricAnomalyDeg: eccentricAnomalyRad * RAD2DEG,
      meanAnomalyDeg: meanAnomalyRad * RAD2DEG
    },
    kinematics: {
      periodSec,
      periodMin,
      periodHours,
      meanMotionRadPerSec,
      revsPerSolarDay,
      revsPerSiderealDay,
      vPerigeeKmS,
      vApogeeKmS,
      vCircularMeanKmS,
      vEscapeAtPerigeeKmS,
      specificEnergyKm2S2,
      specificAngularMomentumKm2S,
      eclipseMaxMin: (eclipseFractionApprox * periodSec) / 60
    },
    instantaneous: {
      radiusKm: rKm,
      altitudeKm: altInstKm,
      speedKmS: vInstKmS,
      flightPathAngleDeg,
      timeSincePerigeeSec,
      rEciKm: rEci,
      vEciKmS: vEci,
      subSatellite: subSat,
      swathRadiusKm,
      slantRangeHorizonKm,
      earthCoveragePercent
    },
    perturbations: {
      nodalPrecessionDegPerDay,
      apsidalRotationDegPerDay,
      apsidalRotationJ2J3DegPerDay: computeJ2J3ApsidalDriftDegPerDay({
        semiMajorAxisKm: aKm,
        eccentricity: e,
        inclinationDeg,
        argPerigeeDeg
      }),
      frozenOrbit: solveFrozenOrbit({ semiMajorAxisKm: aKm, inclinationDeg }),
      isSunSync: Math.abs(nodalPrecessionDegPerDay - 0.9856) < 0.08
    },
    drag,
    hohmann: {
      isLowThrust,
      propulsionMode: isLowThrust ? "electric" : "impulsive",
      targetAltKm,
      targetInclinationDeg,
      planeChangeDeg,
      ispSec,
      spacecraftMassKg,
      thrustMN,
      targetRadiusKm: rTargetKm,
      transferSemiMajorAxisKm: aTransferKm,
      transferEccentricity: eTransfer,
      transferArgPerigeeDeg:
        rTargetKm >= rInitialTransferKm ? argPerigeeDeg : normalizeDeg(argPerigeeDeg + 180),
      dv1KmS,
      dv2KmS,
      dvTotalKmS,
      edelbaumDvKmS,
      activeDvKmS,
      dvCoplanarKmS,
      planeChangePenaltyKmS: Math.max(0, dvTotalKmS - dvCoplanarKmS),
      impulsivePropellantFraction,
      propellantMassFraction,
      propellantKgPerTon,
      propellantMassKg,
      spiralTransferDays,
      transferTimeMin: transferTimeSec / 60,
      transferTimeHours: transferTimeSec / 3600,
      advancedOpt: optimizeAdvancedManeuver({
        rInitialKm: rInitialTransferKm,
        rTargetKm,
        inclinationDeg,
        targetInclinationDeg,
        vInitialBurnKmS: vInitAtPerigee,
        ispSec
      })
    }
  };
}

/**
 * Sample ground track points across nOrbits (including Earth rotation + J2 secular drift)
 */
export function sampleGroundTrack(orbitResult, numOrbits = 2.2, samplesPerOrbit = 160, startGmstRad = 0) {
  const {
    semiMajorAxisKm: aKm,
    eccentricity: e,
    inclinationDeg,
    raanDeg,
    argPerigeeDeg,
    meanAnomalyDeg
  } = orbitResult.elements;
  const { periodSec, meanMotionRadPerSec } = orbitResult.kinematics;
  const { nodalPrecessionDegPerDay, apsidalRotationDegPerDay } = orbitResult.perturbations;

  const incRad = inclinationDeg * DEG2RAD;
  const raan0 = raanDeg * DEG2RAD;
  const argp0 = argPerigeeDeg * DEG2RAD;
  const M0 = meanAnomalyDeg * DEG2RAD;

  const raanDot = (nodalPrecessionDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;
  const argpDot = (apsidalRotationDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;

  const totalSamples = Math.max(40, Math.round(numOrbits * samplesPerOrbit));
  const totalTimeSec = numOrbits * periodSec;
  const points = [];

  for (let i = 0; i <= totalSamples; i++) {
    const dt = (i / totalSamples) * totalTimeSec;
    const M = M0 + meanMotionRadPerSec * dt;
    const E = solveKepler(M, e);
    const nuRad = trueFromEccentric(E, e);
    const raanRad = raan0 + raanDot * dt;
    const argPerigeeRad = argp0 + argpDot * dt;

    const { rEci } = keplerianToECI({
      aKm,
      e,
      incRad,
      raanRad,
      argPerigeeRad,
      nuRad
    });
    const gmst = startGmstRad + EARTH.OMEGA_E * dt;
    const sub = eciToSubsatellitePoint(rEci, gmst);
    points.push({
      dtSec: dt,
      latDeg: sub.latDeg,
      lonDeg: sub.lonDeg,
      altKm: sub.altKm
    });
  }

  return points;
}

export const WALKER_PRESETS = [
  { id: "single", name: "单星运行模式（关闭星座叠加）", totalSats: 1, planes: 1, phasing: 0 },
  { id: "walker-24-3-1", name: "Walker 24/3/1 · 北斗/Galileo MEO 构型", totalSats: 24, planes: 3, phasing: 1 },
  { id: "walker-24-6-1", name: "Walker 24/6/1 · GPS 六轨道面构型", totalSats: 24, planes: 6, phasing: 1 },
  { id: "walker-36-6-2", name: "Walker 36/6/2 · 低轨宽带互联网壳层", totalSats: 36, planes: 6, phasing: 2 },
  { id: "walker-12-3-1", name: "Walker 12/3/1 · 全球敏捷遥感星座", totalSats: 12, planes: 3, phasing: 1 }
];

/**
 * Generate instantaneous Walker Delta i: T/P/F constellation state and multi-fold station visibility
 */
export function generateWalkerConstellation(
  orbitResult,
  { totalSats = 24, planes = 3, phasing = 1 } = {},
  gmstRad = 0,
  station = null,
  minElevationDeg = 10
) {
  if (totalSats <= 1) {
    return { satellites: [], planeRings: [], visibleAtStationCount: 0, stationDop: null };
  }
  const T = Math.max(2, Math.round(totalSats));
  const P = Math.max(1, Math.min(T, Math.round(planes)));
  const satsPerPlane = Math.max(1, Math.floor(T / P));
  const F = Math.round(phasing);

  const {
    semiMajorAxisKm: aKm,
    eccentricity: e,
    inclinationDeg,
    raanDeg,
    argPerigeeDeg,
    meanAnomalyDeg
  } = orbitResult.elements;

  const incRad = inclinationDeg * DEG2RAD;
  const argPerigeeRad = argPerigeeDeg * DEG2RAD;
  const satellites = [];
  const planeRings = [];
  const visibleLooks = [];
  let visibleAtStationCount = 0;

  for (let p = 0; p < P; p++) {
    const planeRaanDeg = normalizeDeg(raanDeg + (p * 360) / P);
    const planeRaanRad = planeRaanDeg * DEG2RAD;
    planeRings.push({ planeIndex: p, raanRad: planeRaanRad, incRad, argPerigeeRad, aKm, e });

    for (let s = 0; s < satsPerPlane; s++) {
      const Mdeg = normalizeDeg(meanAnomalyDeg + (s * 360) / satsPerPlane + (p * F * 360) / T);
      const E = solveKepler(Mdeg * DEG2RAD, e);
      const nuRad = trueFromEccentric(E, e);
      const { rEci } = keplerianToECI({
        aKm,
        e,
        incRad,
        raanRad: planeRaanRad,
        argPerigeeRad,
        nuRad
      });
      const sub = eciToSubsatellitePoint(rEci, gmstRad);
      let visible = false;
      if (station) {
        const look = computeTopocentricLookAngles(rEci, gmstRad, station, minElevationDeg);
        visible = look.visible;
        if (visible) {
          visibleAtStationCount++;
          visibleLooks.push({ azimuthDeg: look.azimuthDeg, elevationDeg: look.elevationDeg });
        }
      }
      satellites.push({
        planeIndex: p,
        satIndex: s,
        rEciKm: rEci,
        latDeg: sub.latDeg,
        lonDeg: sub.lonDeg,
        altKm: sub.altKm,
        visible
      });
    }
  }

  return {
    satellites,
    planeRings,
    visibleAtStationCount,
    stationDop: station ? computeConstellationDOP(visibleLooks) : null
  };
}

/**
 * Generate downloadable CSV ephemeris across `numOrbits` starting at `startUtcMs`
 */
export function generateEphemerisCSV(orbitResult, startUtcMs = Date.now(), numOrbits = 2.0, steps = 200) {
  const {
    semiMajorAxisKm: aKm,
    eccentricity: e,
    inclinationDeg,
    raanDeg,
    argPerigeeDeg,
    meanAnomalyDeg
  } = orbitResult.elements;
  const { periodSec, meanMotionRadPerSec } = orbitResult.kinematics;
  const { nodalPrecessionDegPerDay, apsidalRotationDegPerDay } = orbitResult.perturbations;

  const incRad = inclinationDeg * DEG2RAD;
  const raan0 = raanDeg * DEG2RAD;
  const argp0 = argPerigeeDeg * DEG2RAD;
  const M0 = meanAnomalyDeg * DEG2RAD;
  const raanDot = (nodalPrecessionDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;
  const argpDot = (apsidalRotationDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;
  const gmst0 = computeGMST(startUtcMs);
  const totalSec = numOrbits * periodSec;

  const lines = [
    "step,utc_iso,elapsed_sec,x_eci_km,y_eci_km,z_eci_km,vx_eci_kms,vy_eci_kms,vz_eci_kms,lat_wgs84_deg,lon_deg,alt_wgs84_km,eclipse_state"
  ];

  for (let i = 0; i <= steps; i++) {
    const dt = (i / steps) * totalSec;
    const curMs = startUtcMs + dt * 1000;
    const M = M0 + meanMotionRadPerSec * dt;
    const E = solveKepler(M, e);
    const nuRad = trueFromEccentric(E, e);
    const { rEci, vEci } = keplerianToECI({
      aKm,
      e,
      incRad,
      raanRad: raan0 + raanDot * dt,
      argPerigeeRad: argp0 + argpDot * dt,
      nuRad
    });
    const gmst = gmst0 + EARTH.OMEGA_E * dt;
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
 * Check whether two ECI positions [km] have unobstructed inter-satellite line-of-sight (ISL) above Earth + tangent Grazing alt
 */
export function checkEarthLineOfSight(r1EciKm, r2EciKm, tangentAltKm = 80) {
  const dx = r2EciKm[0] - r1EciKm[0];
  const dy = r2EciKm[1] - r1EciKm[1];
  const dz = r2EciKm[2] - r1EciKm[2];
  const distSq = dx * dx + dy * dy + dz * dz;
  const rangeKm = Math.sqrt(distSq);
  if (distSq < 1e-6) {
    const minAlt = Math.hypot(...r1EciKm) - EARTH.R_EQ;
    return { rangeKm: 0, distanceKm: 0, unobstructed: true, minTangentAltKm: minAlt, minAltitudeKm: minAlt };
  }

  const t = clamp(-(r1EciKm[0] * dx + r1EciKm[1] * dy + r1EciKm[2] * dz) / distSq, 0, 1);
  const cx = r1EciKm[0] + t * dx;
  const cy = r1EciKm[1] + t * dy;
  const cz = r1EciKm[2] + t * dz;
  const closestRadiusKm = Math.hypot(cx, cy, cz);
  const minTangentAltKm = closestRadiusKm - EARTH.R_EQ;
  return {
    rangeKm,
    distanceKm: rangeKm,
    unobstructed: closestRadiusKm >= EARTH.R_EQ + tangentAltKm,
    minTangentAltKm,
    minAltitudeKm: minTangentAltKm
  };
}

/**
 * Generate CCSDS OEM 2.0 (Orbit Ephemeris Message) standard text from an evaluator or orbitResult
 */
export function generateCCSDS_OEM(
  orbitResult,
  {
    objectName = "EARTH-ORBIT-SAT",
    objectId = "2026-001A",
    refFrame = "EME2000",
    startUtcMs = Date.now(),
    numOrbits = 2.0,
    steps = 160,
    evalStateAt = null
  } = {}
) {
  const {
    semiMajorAxisKm: aKm,
    eccentricity: e,
    inclinationDeg,
    raanDeg,
    argPerigeeDeg,
    meanAnomalyDeg
  } = orbitResult.elements;
  const { periodSec, meanMotionRadPerSec } = orbitResult.kinematics;
  const { nodalPrecessionDegPerDay, apsidalRotationDegPerDay } = orbitResult.perturbations;

  const incRad = inclinationDeg * DEG2RAD;
  const raan0 = raanDeg * DEG2RAD;
  const argp0 = argPerigeeDeg * DEG2RAD;
  const M0 = meanAnomalyDeg * DEG2RAD;
  const raanDot = (nodalPrecessionDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;
  const argpDot = (apsidalRotationDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;

  const totalSec = numOrbits * periodSec;
  const startIso = new Date(startUtcMs).toISOString().replace("Z", "");
  const stopIso = new Date(startUtcMs + totalSec * 1000).toISOString().replace("Z", "");
  const nowIso = new Date().toISOString().replace("Z", "");

  const out = [
    "CCSDS_OEM_VERS = 2.0",
    `CREATION_DATE  = ${nowIso}`,
    "ORIGINATOR     = EARTH_ORBIT_LAB",
    "",
    "META_START",
    `OBJECT_NAME          = ${objectName}`,
    `OBJECT_ID            = ${objectId}`,
    "CENTER_NAME          = EARTH",
    `REF_FRAME            = ${refFrame}`,
    "TIME_SYSTEM          = UTC",
    `START_TIME           = ${startIso}`,
    `STOP_TIME            = ${stopIso}`,
    "META_STOP",
    ""
  ];

  for (let i = 0; i <= steps; i++) {
    const dt = (i / steps) * totalSec;
    const curDate = new Date(startUtcMs + dt * 1000);
    let rEci;
    let vEci;
    if (evalStateAt) {
      const st = evalStateAt(curDate);
      rEci = st.rEciKm;
      vEci = st.vEciKmS;
    } else {
      const M = M0 + meanMotionRadPerSec * dt;
      const E = solveKepler(M, e);
      const nuRad = trueFromEccentric(E, e);
      const pv = keplerianToECI({
        aKm,
        e,
        incRad,
        raanRad: raan0 + raanDot * dt,
        argPerigeeRad: argp0 + argpDot * dt,
        nuRad
      });
      rEci = pv.rEci;
      vEci = pv.vEci;
    }
    const epochStr = curDate.toISOString().replace("Z", "");
    out.push(
      `${epochStr}  ${rEci[0].toFixed(6)}  ${rEci[1].toFixed(6)}  ${rEci[2].toFixed(6)}  ${vEci[0].toFixed(
        6
      )}  ${vEci[1].toFixed(6)}  ${vEci[2].toFixed(6)}`
    );
  }

  return out.join("\n") + "\n";
}

/**
 * Generate iCalendar (.ics) schedule file for predicted ground station passes
 */
export function generatePassCalendarICS(passes, { satName = "卫星", stationName = "地面站" } = {}) {
  const fmtIcsUtc = ms =>
    new Date(ms)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}Z$/, "Z");

  const nowStamp = fmtIcsUtc(Date.now());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Earth Orbit Lab//Pass Prediction//CN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH"
  ];

  passes.forEach((p, idx) => {
    const visTag = p.opticalVisible ? "[肉眼可见] " : "";
    const summary = `${visTag}${satName} 过境 ${stationName} (峰值 ${p.maxElevationDeg.toFixed(1)}°)`;
    const desc =
      `入境方位角: ${Math.round(p.aosAzimuthDeg)}°\\n` +
      `峰值仰角 TCA: ${p.maxElevationDeg.toFixed(1)}° (斜距 ${Math.round(p.minRangeKm)} km)\\n` +
      `出境方位角: ${Math.round(p.losAzimuthDeg)}°\\n` +
      `持续时长: ${p.durationSec} 秒` +
      (p.opticalVisible ? "\\n光学条件: 地面晨昏/夜空且卫星受阳光直射，适合肉眼/望远镜观测" : "");

    lines.push(
      "BEGIN:VEVENT",
      `UID:pass-${p.aosUtcMs}-${idx}@earth-orbit-lab.pages.dev`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART:${fmtIcsUtc(p.aosUtcMs)}`,
      `DTEND:${fmtIcsUtc(p.losUtcMs)}`,
      `SUMMARY:${summary}`,
      `DESCRIPTION:${desc}`,
      `LOCATION:${stationName}`,
      "END:VEVENT"
    );
  });

  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

/**
 * Analytical J2 Sun-Synchronous Orbit (SSO) inclination solver:
 * Solves cos(i_SSO) = -Omega_dot_SSO / [1.5 * J2 * (R_eq / p)^2 * sqrt(mu / a^3)]
 * where Omega_dot_SSO = 360 deg / 365.2421897 days = 1.99106385e-7 rad/s (+0.985647 deg/day).
 */
export function solveSunSyncInclination({ semiMajorAxisKm, eccentricity = 0 } = {}) {
  const aKm = Math.max(EARTH.R_EQ + 80, Number(semiMajorAxisKm) || EARTH.R_EQ + 705);
  const e = clamp(Number(eccentricity) || 0, 0, 0.95);
  const pKm = aKm * (1 - e * e);
  const nRadS = Math.sqrt(EARTH.MU / (aKm * aKm * aKm));
  const j2Factor = 1.5 * EARTH.J2 * Math.pow(EARTH.R_EQ / pKm, 2) * nRadS;
  const targetOmegaDotRadS = (2 * Math.PI) / (365.2421897 * EARTH.SOLAR_DAY);
  const cosI = -targetOmegaDotRadS / Math.max(1e-15, j2Factor);

  if (Math.abs(cosI) > 1) {
    return {
      feasible: false,
      cosI,
      inclinationDeg: null,
      maxSsoAltKm: 5974
    };
  }
  return {
    feasible: true,
    cosI,
    inclinationDeg: Math.acos(cosI) * RAD2DEG,
    maxSsoAltKm: 5974
  };
}

/**
 * Shared parametric point sampler along the 3D orbital transfer curve (`s` in [0, 1]).
 * Used identically by both `scene3d-webgl.js` (dashed transfer line) and `evaluateManeuverTrajectoryAt`
 * so the spacecraft is guaranteed to stay 100.000% flush (0.0 km geometric deviation) on the rendered curve!
 */
export function sampleTransferCurvePoint(orbitResult, sNorm = 0) {
  const s = clamp(Number(sNorm) || 0, 0, 1);
  const el = orbitResult.elements;
  const hoh = orbitResult.hohmann;
  const inc0Rad = el.inclinationDeg * DEG2RAD;
  const targetIncRad = hoh.targetInclinationDeg * DEG2RAD;
  const raanRad = el.raanDeg * DEG2RAD;
  const argpRad = el.argPerigeeDeg * DEG2RAD;

  if (hoh.isLowThrust) {
    const spiralTurns = 9;
    const aStep = el.semiMajorAxisKm + (hoh.targetRadiusKm - el.semiMajorAxisKm) * s;
    const eStep = el.eccentricity * (1 - s);
    const incStep = inc0Rad + (targetIncRad - inc0Rad) * s;
    const nuStep = s * spiralTurns * 2 * Math.PI;
    return keplerianToECI({
      aKm: aStep,
      e: eStep,
      incRad: incStep,
      raanRad,
      argPerigeeRad: argpRad,
      nuRad: nuStep
    });
  }

  const ascending = hoh.targetRadiusKm >= el.perigeeRadiusKm;
  const tArgpRad = (ascending ? el.argPerigeeDeg : normalizeDeg(el.argPerigeeDeg + 180)) * DEG2RAD;
  // Ascending: nu sweeps 0 (perigee = r_init) -> pi (apogee = r_target)
  // Descending: nu sweeps pi (apogee = r_init) -> 2*pi (perigee = r_target)
  const nuRad = ascending ? s * Math.PI : Math.PI + s * Math.PI;
  const interpInc = inc0Rad + (targetIncRad - inc0Rad) * s;
  return keplerianToECI({
    aKm: hoh.transferSemiMajorAxisKm,
    e: hoh.transferEccentricity,
    incRad: interpInc,
    raanRad,
    argPerigeeRad: tArgpRad,
    nuRad
  });
}

/**
 * Continuous 3-Stage Orbital Maneuver Trajectory Evaluator (for live 3D/2D Maneuver Playback):
 *  - Stage 1: Initial orbit coasting to Perigee burn point (nu -> 0)
 *  - Stage 2: Impulsive Hohmann transfer half-ellipse OR 9-turn Edelbaum low-thrust 3D spiral
 *  - Stage 3: Post-circularization Target Circular Orbit cruise
 */
export function evaluateManeuverTrajectoryAt(orbitResult, elapsedSec = 0) {
  const el = orbitResult.elements;
  const kin = orbitResult.kinematics;
  const hoh = orbitResult.hohmann;

  const inc0Rad = el.inclinationDeg * DEG2RAD;
  const targetIncRad = hoh.targetInclinationDeg * DEG2RAD;
  const raanRad = el.raanDeg * DEG2RAD;
  const argpRad = el.argPerigeeDeg * DEG2RAD;

  const coastSec = 0.32 * kin.periodSec;
  const rawHohmannSec = Math.max(600, hoh.transferTimeMin * 60);
  const transferDurSec = hoh.isLowThrust
    ? Math.max(kin.periodSec * 2.4, Math.min(rawHohmannSec * 1.8, 16000))
    : rawHohmannSec;
  const targetPeriodSec = 2 * Math.PI * Math.sqrt(Math.pow(hoh.targetRadiusKm, 3) / EARTH.MU);
  const cruiseSec = 0.55 * targetPeriodSec;
  const cycleSec = coastSec + transferDurSec + cruiseSec;
  const t = ((elapsedSec % cycleSec) + cycleSec) % cycleSec;

  if (t < coastSec) {
    const frac = t / coastSec;
    const M = (frac - 1) * 0.32 * 2 * Math.PI;
    const mPos = ((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const E = solveKepler(mPos, el.eccentricity);
    const nuRad = trueFromEccentric(E, el.eccentricity);
    const pv = keplerianToECI({
      aKm: el.semiMajorAxisKm,
      e: el.eccentricity,
      incRad: inc0Rad,
      raanRad,
      argPerigeeRad: argpRad,
      nuRad
    });
    return {
      stage: 1,
      progress: frac,
      sCurve: 0,
      stageDurSec: coastSec,
      stageElapsedSec: t,
      targetPeriodSec,
      cycleSec,
      burning: frac > 0.92,
      phaseLabel: "阶段 1/3 · 初始轨滑行接近点火点",
      rEciKm: pv.rEci,
      vEciKmS: pv.vEci,
      radiusKm: pv.rKm,
      speedKmS: Math.hypot(pv.vEci[0], pv.vEci[1], pv.vEci[2]),
      nuDeg: nuRad * RAD2DEG
    };
  }

  if (t < coastSec + transferDurSec) {
    const stageElapsedSec = t - coastSec;
    const u = stageElapsedSec / transferDurSec;
    if (hoh.isLowThrust) {
      const pv = sampleTransferCurvePoint(orbitResult, u);
      // Finite-difference curve tangent so 3D attitude & velocity arrow align 100% with spiral arc
      const ds = 0.0015;
      const pvA = sampleTransferCurvePoint(orbitResult, Math.max(0, u - ds));
      const pvB = sampleTransferCurvePoint(orbitResult, Math.min(1, u + ds));
      const tx = pvB.rEci[0] - pvA.rEci[0];
      const ty = pvB.rEci[1] - pvA.rEci[1];
      const tz = pvB.rEci[2] - pvA.rEci[2];
      const tNorm = Math.hypot(tx, ty, tz) || 1;
      const vCirc = Math.sqrt(EARTH.MU / pv.rKm);
      const vAligned = [(tx / tNorm) * vCirc, (ty / tNorm) * vCirc, (tz / tNorm) * vCirc];
      return {
        stage: 2,
        progress: u,
        sCurve: u,
        stageDurSec: transferDurSec,
        stageElapsedSec,
        targetPeriodSec,
        cycleSec,
        burning: true,
        phaseLabel: `阶段 2/3 · 电推三维螺旋升轨 (${Math.round(u * 100)}%)`,
        rEciKm: pv.rEci,
        vEciKmS: vAligned,
        radiusKm: pv.rKm,
        speedKmS: vCirc,
        nuDeg: ((u * 9 * 360) % 360 + 360) % 360
      };
    }

    // Impulsive Hohmann half-ellipse: solve exact Keplerian true anomaly, then map s = nu / pi onto exact transfer curve!
    const ascending = hoh.targetRadiusKm >= el.perigeeRadiusKm;
    let sCurve;
    if (ascending) {
      const mTrans = u * Math.PI;
      const eTrans = solveKepler(mTrans, hoh.transferEccentricity);
      const nuTrans = trueFromEccentric(eTrans, hoh.transferEccentricity);
      sCurve = clamp(nuTrans / Math.PI, 0, 1);
    } else {
      const mTrans = Math.PI + u * Math.PI;
      const eTrans = solveKepler(mTrans, hoh.transferEccentricity);
      let nuTrans = trueFromEccentric(eTrans, hoh.transferEccentricity);
      if (nuTrans < Math.PI && u > 0.5) nuTrans += 2 * Math.PI;
      sCurve = clamp((nuTrans - Math.PI) / Math.PI, 0, 1);
    }

    const pv = sampleTransferCurvePoint(orbitResult, sCurve);
    const vMag = Math.sqrt(Math.max(0, EARTH.MU * (2 / pv.rKm - 1 / hoh.transferSemiMajorAxisKm)));
    const ds = 0.002;
    const pvA = sampleTransferCurvePoint(orbitResult, Math.max(0, sCurve - ds));
    const pvB = sampleTransferCurvePoint(orbitResult, Math.min(1, sCurve + ds));
    const tx = pvB.rEci[0] - pvA.rEci[0];
    const ty = pvB.rEci[1] - pvA.rEci[1];
    const tz = pvB.rEci[2] - pvA.rEci[2];
    const tNorm = Math.hypot(tx, ty, tz) || 1;
    const vAligned = [(tx / tNorm) * vMag, (ty / tNorm) * vMag, (tz / tNorm) * vMag];

    return {
      stage: 2,
      progress: u,
      sCurve,
      stageDurSec: transferDurSec,
      stageElapsedSec,
      targetPeriodSec,
      cycleSec,
      burning: u < 0.05 || u > 0.95,
      phaseLabel: `阶段 2/3 · 霍曼转移椭圆${ascending ? "爬升" : "降轨"} (${Math.round(u * 100)}%)`,
      rEciKm: pv.rEci,
      vEciKmS: vAligned,
      radiusKm: pv.rKm,
      speedKmS: vMag,
      nuDeg: sCurve * 180
    };
  }

  // Stage 3: Post-circularization Target Circular Orbit cruise (starts at exact endpoint of Stage 2!)
  const cruiseElapsed = t - coastSec - transferDurSec;
  const entryArgLatRad = hoh.isLowThrust
    ? argpRad + 9 * 2 * Math.PI
    : (el.argPerigeeDeg * DEG2RAD) + Math.PI;
  const nuTarget = entryArgLatRad + (cruiseElapsed / targetPeriodSec) * 2 * Math.PI;
  const pv = keplerianToECI({
    aKm: hoh.targetRadiusKm,
    e: 0,
    incRad: targetIncRad,
    raanRad,
    argPerigeeRad: 0,
    nuRad: nuTarget
  });
  return {
    stage: 3,
    progress: cruiseElapsed / cruiseSec,
    sCurve: 1,
    stageDurSec: cruiseSec,
    stageElapsedSec: cruiseElapsed,
    targetPeriodSec,
    cycleSec,
    burning: cruiseElapsed < 0.03 * cruiseSec,
    phaseLabel: "阶段 3/3 · 已入轨目标圆轨道巡航",
    rEciKm: pv.rEci,
    vEciKmS: pv.vEci,
    radiusKm: pv.rKm,
    speedKmS: Math.hypot(pv.vEci[0], pv.vEci[1], pv.vEci[2]),
    nuDeg: ((nuTarget * RAD2DEG) % 360 + 360) % 360
  };
}

/**
 * V9.0: Solve RAAN (Ω) from target Local Time of Ascending Node (LTAN) or Descending Node (LTDN) at epoch `utcMs`.
 * - Morning optical imaging satellites typically specify LTDN = 10.5 (10:30 AM)
 * - Afternoon optical/meteorological satellites specify LTAN = 13.5 (13:30 PM)
 * - Dawn-Dusk radar (SAR) satellites specify LTAN = 6.0 (06:00 AM / 18:00 PM terminator-riding)
 */
export function solveRaanFromLocalTime({ utcMs = Date.now(), localHour = 10.5, nodeType = "ltdn" } = {}) {
  const sun = computeSunPositionECI(utcMs);
  const sunRaDeg = normalizeDeg(Math.atan2(sun.rSunEciKm[1], sun.rSunEciKm[0]) * RAD2DEG);
  const h = ((Number(localHour) % 24) + 24) % 24;
  const ltanHours = nodeType === "ltan" ? h : (h + 12) % 24;
  const ltdnHours = (ltanHours + 12) % 24;
  const raanDeg = normalizeDeg(sunRaDeg + (ltanHours - 12) * 15);
  return {
    raanDeg,
    sunRaDeg,
    ltanHours,
    ltdnHours
  };
}

/**
 * V9.0: Exact J2-coupled Repeat Ground-Track (RGT) Orbit Solver.
 * Solves (M_dot + omega_dot) / (omega_E - Omega_dot) = revsN / daysD via coupled Newton-secant iteration.
 * When `sunSync = true`, inclination i(a) is simultaneously locked to exact J2 Sun-Synchronous precession.
 */
export function solveRepeatGroundTrackOrbit({
  revsN = 15,
  daysD = 1,
  eccentricity = 0,
  sunSync = true,
  inclinationDeg = 98.0
} = {}) {
  const N = Math.max(1, Math.round(Number(revsN) || 15));
  const D = Math.max(1, Math.round(Number(daysD) || 1));
  const e = clamp(Number(eccentricity) || 0, 0, 0.75);
  const ratio = N / D;
  if (ratio < 0.5 || ratio > 16.6) {
    return { feasible: false, reason: "回归圈天比超出地球物理轨道范围 (0.5 ~ 16.6 圈/天)" };
  }

  const evalResidual = aKm => {
    const pKm = aKm * (1 - e * e);
    const n = Math.sqrt(EARTH.MU / (aKm * aKm * aKm));
    let incRad = clamp(Number(inclinationDeg) || 98.0, 0, 180) * DEG2RAD;
    if (sunSync) {
      const sso = solveSunSyncInclination({ semiMajorAxisKm: aKm, eccentricity: e });
      if (sso.feasible) incRad = sso.inclinationDeg * DEG2RAD;
    }
    const cosI = Math.cos(incRad);
    const cos2I = cosI * cosI;
    const kJ2 = 1.5 * EARTH.J2 * Math.pow(EARTH.R_EQ / pKm, 2);
    const raanDot = -kJ2 * n * cosI;
    const argpDot = 0.5 * kJ2 * n * (5 * cos2I - 1);
    const mDot = n * (1 + 0.5 * kJ2 * Math.sqrt(1 - e * e) * (3 * cos2I - 1));
    return {
      f: (mDot + argpDot) - ratio * (EARTH.OMEGA_E - raanDot),
      incDeg: incRad * RAD2DEG,
      raanDot
    };
  };

  let a0 = Math.cbrt(EARTH.MU / Math.pow(ratio * EARTH.OMEGA_E, 2));
  let a1 = a0 * 1.002;
  let r0 = evalResidual(a0);
  let r1 = evalResidual(a1);

  for (let iter = 0; iter < 18; iter++) {
    const df = r1.f - r0.f;
    if (Math.abs(df) < 1e-18) break;
    const aNext = clamp(a1 - r1.f * ((a1 - a0) / df), EARTH.R_EQ + 80, 120000);
    a0 = a1;
    r0 = r1;
    a1 = aNext;
    r1 = evalResidual(a1);
    if (Math.abs(a1 - a0) < 1e-7) break;
  }

  const perigeeAltKm = a1 * (1 - e) - EARTH.R_EQ;
  const apogeeAltKm = a1 * (1 + e) - EARTH.R_EQ;
  if (perigeeAltKm < 110) {
    return { feasible: false, reason: "对应回归比轨道近地点低于稠密大气层 (< 110 km)" };
  }
  const ssoCheck = sunSync ? solveSunSyncInclination({ semiMajorAxisKm: a1, eccentricity: e }) : { feasible: false };

  return {
    feasible: true,
    revsN: N,
    daysD: D,
    ratioRevsPerDay: ratio,
    semiMajorAxisKm: a1,
    altitudeKm: a1 - EARTH.R_EQ,
    meanSphereAltKm: a1 - 6371.0088,
    perigeeAltKm,
    apogeeAltKm,
    inclinationDeg: r1.incDeg,
    isSunSync: Boolean(sunSync && ssoCheck.feasible)
  };
}

/**
 * V9.0: High-Speed Zero-GC Walker-Delta Global Latitude Fold-Coverage Analyzer (-90° .. +90°).
 * Computes mean visible satellite multiplicity, 1-fold comms coverage %, and 4-fold GNSS navigation coverage %.
 */
export function evaluateWalkerLatitudeCoverage(
  orbitResult,
  { totalSats = 24, planes = 3, phasing = 1 } = {},
  { minElevationDeg = 10, latStepDeg = 5 } = {}
) {
  const T = Math.max(1, Math.round(totalSats));
  const P = Math.max(1, Math.min(T, Math.round(planes)));
  const satsPerPlane = Math.max(1, Math.floor(T / P));
  const F = Math.round(phasing);
  const actualT = P * satsPerPlane;

  const {
    semiMajorAxisKm: aKm,
    eccentricity: e,
    inclinationDeg,
    raanDeg,
    argPerigeeDeg,
    meanAnomalyDeg
  } = orbitResult.elements;
  const incRad = inclinationDeg * DEG2RAD;
  const argpRad = argPerigeeDeg * DEG2RAD;
  const sinElMin = Math.sin(clamp(minElevationDeg, 0, 85) * DEG2RAD);

  // Exploit intra-plane symmetry: sampling 8 phases across 1/satsPerPlane of an orbit spans the full pattern
  const nPhases = 8;
  const nLons = 12;
  const satPos = new Float64Array(nPhases * actualT * 3);

  for (let ph = 0; ph < nPhases; ph++) {
    const phaseShiftDeg = (ph / nPhases) * (360 / satsPerPlane);
    let idx = ph * actualT * 3;
    for (let p = 0; p < P; p++) {
      const planeRaanRad = normalizeDeg(raanDeg + (p * 360) / P) * DEG2RAD;
      for (let s = 0; s < satsPerPlane; s++) {
        const Mdeg = normalizeDeg(meanAnomalyDeg + phaseShiftDeg + (s * 360) / satsPerPlane + (p * F * 360) / actualT);
        const E = solveKepler(Mdeg * DEG2RAD, e);
        const nuRad = trueFromEccentric(E, e);
        const { rEci } = keplerianToECI({
          aKm,
          e,
          incRad,
          raanRad: planeRaanRad,
          argPerigeeRad: argpRad,
          nuRad
        });
        satPos[idx] = rEci[0];
        satPos[idx + 1] = rEci[1];
        satPos[idx + 2] = rEci[2];
        idx += 3;
      }
    }
  }

  const bands = [];
  let weightSum = 0;
  let global1Acc = 0;
  let global4Acc = 0;
  let globalMeanAcc = 0;
  let pdopAcc = 0;
  let pdopWeightSum = 0;
  const samplesPerLat = nPhases * nLons;

  for (let lat = -90; lat <= 90; lat += latStepDeg) {
    const phi = lat * DEG2RAD;
    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);
    const rEarth = EARTH.R_EQ * (1 - EARTH.FLATTENING * sinPhi * sinPhi);

    let sumVis = 0;
    let cnt1 = 0;
    let cnt4 = 0;
    let repLooks = null;

    for (let li = 0; li < nLons; li++) {
      const lam = (li / nLons) * 2 * Math.PI;
      const cosLam = Math.cos(lam);
      const sinLam = Math.sin(lam);
      const ux = cosPhi * cosLam;
      const uy = cosPhi * sinLam;
      const uz = sinPhi;
      const gx = rEarth * ux;
      const gy = rEarth * uy;
      const gz = rEarth * uz;

      for (let ph = 0; ph < nPhases; ph++) {
        let vis = 0;
        const captureDop = repLooks === null && li === 0 && ph === 0;
        const looksBuf = captureDop ? [] : null;
        const base = ph * actualT * 3;
        for (let k = 0; k < actualT; k++) {
          const off = base + k * 3;
          const dx = satPos[off] - gx;
          const dy = satPos[off + 1] - gy;
          const dz = satPos[off + 2] - gz;
          const upDot = dx * ux + dy * uy + dz * uz;
          if (upDot > 0) {
            const dLen = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (upDot >= sinElMin * dLen) {
              vis++;
              if (looksBuf) {
                const east = -sinLam * dx + cosLam * dy;
                const north = -sinPhi * cosLam * dx - sinPhi * sinLam * dy + cosPhi * dz;
                looksBuf.push({
                  azimuthDeg: normalizeDeg(Math.atan2(east, north) * RAD2DEG),
                  elevationDeg: Math.asin(clamp(upDot / dLen, -1, 1)) * RAD2DEG
                });
              }
            }
          }
        }
        if (looksBuf && looksBuf.length >= 4) repLooks = looksBuf;
        sumVis += vis;
        if (vis >= 1) cnt1++;
        if (vis >= 4) cnt4++;
      }
    }

    const dop = repLooks ? computeConstellationDOP(repLooks) : null;
    const meanVisible = sumVis / samplesPerLat;
    const cov1Pct = (cnt1 / samplesPerLat) * 100;
    const cov4Pct = (cnt4 / samplesPerLat) * 100;
    bands.push({
      latDeg: lat,
      meanVisible,
      cov1Pct,
      cov4Pct,
      pdop: dop?.feasible ? dop.pdop : null,
      gdop: dop?.feasible ? dop.gdop : null
    });

    const areaW = Math.max(0.04, cosPhi);
    weightSum += areaW;
    global1Acc += cov1Pct * areaW;
    global4Acc += cov4Pct * areaW;
    globalMeanAcc += meanVisible * areaW;
    if (dop?.feasible && dop.pdop < 25) {
      pdopAcc += dop.pdop * areaW;
      pdopWeightSum += areaW;
    }
  }

  return {
    totalSats: actualT,
    planes: P,
    global1FoldPct: global1Acc / weightSum,
    global4FoldPct: global4Acc / weightSum,
    globalMeanVisible: globalMeanAcc / weightSum,
    globalMeanPdop: pdopWeightSum > 0 ? pdopAcc / pdopWeightSum : null,
    bands
  };
}

/**
 * V9.0: Compute Hill / Clohessy-Wiltshire LVLH Relative Motion Trajectory (R-I-C [km])
 * of a secondary spacecraft relative to the primary spacecraft over 1 orbital period.
 */
export function computeRelativeTrajectoryLVLH(
  primaryOrbitResult,
  evalSecondaryEciAt,
  { steps = 96, spanOrbits = 1.0 } = {}
) {
  const el = primaryOrbitResult.elements;
  const kin = primaryOrbitResult.kinematics;
  const pert = primaryOrbitResult.perturbations;
  const incRad = el.inclinationDeg * DEG2RAD;
  const raan0 = el.raanDeg * DEG2RAD;
  const argp0 = el.argPerigeeDeg * DEG2RAD;
  const M0 = el.meanAnomalyDeg * DEG2RAD;
  const raanDot = (pert.nodalPrecessionDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;
  const argpDot = (pert.apsidalRotationDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;
  const totalSec = spanOrbits * kin.periodSec;

  const ricPoints = [];
  for (let i = 0; i <= steps; i++) {
    const dt = (i / steps) * totalSec;
    const M = M0 + kin.meanMotionRadPerSec * dt;
    const E = solveKepler(M, el.eccentricity);
    const nuRad = trueFromEccentric(E, el.eccentricity);
    const pri = keplerianToECI({
      aKm: el.semiMajorAxisKm,
      e: el.eccentricity,
      incRad,
      raanRad: raan0 + raanDot * dt,
      argPerigeeRad: argp0 + argpDot * dt,
      nuRad
    });
    const r2 = evalSecondaryEciAt(dt);
    if (!r2) continue;

    const r1 = pri.rEci;
    const v1 = pri.vEci;
    const rNorm = Math.hypot(r1[0], r1[1], r1[2]) || 1;
    const erX = r1[0] / rNorm, erY = r1[1] / rNorm, erZ = r1[2] / rNorm;

    const hx = r1[1] * v1[2] - r1[2] * v1[1];
    const hy = r1[2] * v1[0] - r1[0] * v1[2];
    const hz = r1[0] * v1[1] - r1[1] * v1[0];
    const hNorm = Math.hypot(hx, hy, hz) || 1;
    const ecX = hx / hNorm, ecY = hy / hNorm, ecZ = hz / hNorm;

    // In-track = e_C x e_R
    const eiX = ecY * erZ - ecZ * erY;
    const eiY = ecZ * erX - ecX * erZ;
    const eiZ = ecX * erY - ecY * erX;

    const dx = r2[0] - r1[0];
    const dy = r2[1] - r1[1];
    const dz = r2[2] - r1[2];

    ricPoints.push([
      dx * erX + dy * erY + dz * erZ, // Radial (R) [km]
      dx * eiX + dy * eiY + dz * eiZ, // In-track (I) [km]
      dx * ecX + dy * ecY + dz * ecZ  // Cross-track (C) [km]
    ]);
  }

  return ricPoints;
}
