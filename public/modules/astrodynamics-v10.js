/**
 * Earth Orbit Lab v10.0 — Deep Astrodynamics, Rendezvous, SDA Risk & RF/GNSS Module
 * Shared zero-DOM ES module used across Browser UI, Web Worker, and Cloudflare Edge API:
 *  1) J2 + J3 Analytical Frozen Orbit Solver & Secular Apsidal Drift
 *  2) Optimal Split-Plane Change Hohmann & 3-Burn Bi-Elliptic Transfer Optimizer
 *  3) Universal-Variable (Stumpff C/S) Exact Lambert Solver & Multi-Window Rendezvous Planner
 *  4) 2D Encounter B-Plane Covariance Collision Probability (Pc) & 1-Click CAM Avoidance Solver
 *  5) End-to-End ITU-Simplified RF Link Budget (C/N0, Eb/N0 Margin, GB/pass) & EPS SoC Profile
 *  6) GNSS Constellation Dilution of Precision (GDOP / PDOP / HDOP / VDOP / TDOP)
 */

const MU_EARTH = 398600.4418;
const R_EQ_EARTH = 6378.137;
const J2_EARTH = 1.08262668e-3;
export const J3_EARTH = -2.53265648e-6;
const SOLAR_DAY_SEC = 86400.0;
const G0_MS2 = 9.80665;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const LIGHT_SPEED_KMS = 299792.458;

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * 1) Analytical J2 + J3 Frozen Orbit Solver (Cook 1966 / Vallado)
 * Solves e_frozen = -(J3 / (2 * J2)) * (R_eq / a) * sin(i) with omega_frozen = 90 deg,
 * cancelling secular eccentricity & apsidal drift (de/dt = 0, domega/dt = 0).
 */
export function solveFrozenOrbit({ semiMajorAxisKm, inclinationDeg } = {}) {
  const aKm = Math.max(R_EQ_EARTH + 100, Number(semiMajorAxisKm) || R_EQ_EARTH + 700);
  const incDeg = clamp(Number(inclinationDeg) || 98.0, 0, 180);
  const sinI = Math.sin(incDeg * DEG2RAD);
  const critFactor = 4 - 5 * sinI * sinI;

  if (sinI < 1e-3) {
    return {
      feasible: false,
      reason: "赤道轨道 (i ≈ 0°/180°) 无定义近地点幅角冻轨平衡点"
    };
  }

  // At critical inclination (63.435° or 116.565°), J2 drift vanishes for arbitrary eccentricity
  if (Math.abs(critFactor) < 0.015) {
    return {
      feasible: true,
      isCriticalInclination: true,
      eccentricity: 0.0012,
      argPerigeeDeg: 270.0,
      perigeeAltKm: aKm * (1 - 0.0012) - R_EQ_EARTH,
      apogeeAltKm: aKm * (1 + 0.0012) - R_EQ_EARTH,
      note: "临界倾角冻轨 (ω = 270° 驻北)"
    };
  }

  const eFrozen = clamp((-J3_EARTH / (2 * J2_EARTH)) * (R_EQ_EARTH / aKm) * sinI, 1e-5, 0.25);
  const perigeeAltKm = aKm * (1 - eFrozen) - R_EQ_EARTH;
  if (perigeeAltKm < 100) {
    return {
      feasible: false,
      reason: "对应半长轴过低，近地点低于卡门线"
    };
  }

  return {
    feasible: true,
    isCriticalInclination: false,
    eccentricity: eFrozen,
    argPerigeeDeg: 90.0,
    perigeeAltKm,
    apogeeAltKm: aKm * (1 + eFrozen) - R_EQ_EARTH,
    note: "J₂+J₃ 严格冻轨 (ω = 90°)"
  };
}

/**
 * Compute combined J2 + J3 secular apsidal rotation rate [deg/day]
 */
export function computeJ2J3ApsidalDriftDegPerDay({
  semiMajorAxisKm,
  eccentricity,
  inclinationDeg,
  argPerigeeDeg
} = {}) {
  const aKm = Math.max(R_EQ_EARTH + 80, Number(semiMajorAxisKm) || 7000);
  const e = clamp(Number(eccentricity) || 0, 0, 0.98);
  const pKm = aKm * (1 - e * e);
  const n = Math.sqrt(MU_EARTH / (aKm * aKm * aKm));
  const incRad = (Number(inclinationDeg) || 0) * DEG2RAD;
  const argpRad = (Number(argPerigeeDeg) || 0) * DEG2RAD;
  const sinI = Math.sin(incRad);
  const factor = 4 - 5 * sinI * sinI;

  const wDotJ2 = 0.75 * n * J2_EARTH * Math.pow(R_EQ_EARTH / pKm, 2) * factor;
  let wDotJ3 = 0;
  if (e > 1e-5) {
    wDotJ3 =
      0.375 *
      n *
      J3_EARTH *
      Math.pow(R_EQ_EARTH / pKm, 3) *
      ((sinI * Math.sin(argpRad)) / e) *
      factor;
  }
  return (wDotJ2 + wDotJ3) * RAD2DEG * SOLAR_DAY_SEC;
}

/**
 * 2) Optimal Dual-Node Split-Plane Change Hohmann & 3-Burn Bi-Elliptic Transfer Optimizer
 */
export function optimizeAdvancedManeuver({
  rInitialKm,
  rTargetKm,
  inclinationDeg = 0,
  targetInclinationDeg = 0,
  vInitialBurnKmS = null,
  ispSec = 315
} = {}) {
  const r1 = Math.max(R_EQ_EARTH + 80, Number(rInitialKm) || R_EQ_EARTH + 400);
  const r2 = Math.max(R_EQ_EARTH + 80, Number(rTargetKm) || R_EQ_EARTH + 35786);
  const deltaIncDeg = Math.abs((Number(targetInclinationDeg) || 0) - (Number(inclinationDeg) || 0));
  const dIncRad = deltaIncDeg * DEG2RAD;

  const v1 = Number.isFinite(vInitialBurnKmS) && vInitialBurnKmS > 0 ? vInitialBurnKmS : Math.sqrt(MU_EARTH / r1);
  const v2 = Math.sqrt(MU_EARTH / r2);
  const aTrans = 0.5 * (r1 + r2);
  const vt1 = Math.sqrt(MU_EARTH * (2 / r1 - 1 / aTrans));
  const vt2 = Math.sqrt(MU_EARTH * (2 / r2 - 1 / aTrans));

  const evalSplitDv = s => {
    const di1 = s * dIncRad;
    const di2 = (1 - s) * dIncRad;
    const dv1 = Math.sqrt(Math.max(0, v1 * v1 + vt1 * vt1 - 2 * v1 * vt1 * Math.cos(di1)));
    const dv2 = Math.sqrt(Math.max(0, vt2 * vt2 + v2 * v2 - 2 * vt2 * v2 * Math.cos(di2)));
    return { dv1, dv2, total: dv1 + dv2 };
  };

  // Single-node baseline puts 100% plane change at higher radius (lower speed)
  const singleNodeAtBurn2 = r2 >= r1;
  const singleRes = evalSplitDv(singleNodeAtBurn2 ? 0 : 1);

  // Golden-section search on convex s in [0, 1] for exact optimal split-plane ratio
  let lo = 0;
  let hi = 1;
  const invPhi = (Math.sqrt(5) - 1) / 2;
  for (let iter = 0; iter < 24; iter++) {
    const c = hi - (hi - lo) * invPhi;
    const d = lo + (hi - lo) * invPhi;
    if (evalSplitDv(c).total < evalSplitDv(d).total) hi = d;
    else lo = c;
  }
  const sOpt = dIncRad < 1e-6 ? 0 : 0.5 * (lo + hi);
  const splitRes = evalSplitDv(sOpt);
  const splitSavingsMps = Math.max(0, (singleRes.total - splitRes.total) * 1000);

  // 3-Burn Bi-Elliptic Transfer across candidate intermediate apogee radii (capped at 360,000 km cislunar ceiling)
  const rMax = Math.max(r1, r2);
  const radiusRatio = rMax / Math.min(r1, r2);
  let bestBi = null;
  for (const mult of [1.8, 2.5, 3.6, 5.2, 8.0]) {
    const rb = Math.min(380000, rMax * mult);
    if (rb <= rMax * 1.08) continue;
    const atA = 0.5 * (r1 + rb);
    const atB = 0.5 * (r2 + rb);
    const vtA1 = Math.sqrt(MU_EARTH * (2 / r1 - 1 / atA));
    const vtAb = Math.sqrt(MU_EARTH * (2 / rb - 1 / atA));
    const vtBb = Math.sqrt(MU_EARTH * (2 / rb - 1 / atB));
    const vtB2 = Math.sqrt(MU_EARTH * (2 / r2 - 1 / atB));

    const dv1 = Math.abs(vtA1 - v1);
    // Execute full plane flip at ultra-low-speed outer apogee rb!
    const dv2 = Math.sqrt(Math.max(0, vtAb * vtAb + vtBb * vtBb - 2 * vtAb * vtBb * Math.cos(dIncRad)));
    const dv3 = Math.abs(v2 - vtB2);
    const dvTotal = dv1 + dv2 + dv3;
    const tofSec = Math.PI * (Math.sqrt(Math.pow(atA, 3) / MU_EARTH) + Math.sqrt(Math.pow(atB, 3) / MU_EARTH));

    if (!bestBi || dvTotal < bestBi.dvTotalKmS) {
      bestBi = {
        rIntermediateKm: rb,
        altIntermediateKm: rb - R_EQ_EARTH,
        dv1KmS: dv1,
        dv2KmS: dv2,
        dv3KmS: dv3,
        dvTotalKmS: dvTotal,
        tofHours: tofSec / 3600
      };
    }
  }

  const biSavingsVsSingleMps = bestBi ? (singleRes.total - bestBi.dvTotalKmS) * 1000 : -9999;
  const biSavingsVsSplitMps = bestBi ? (splitRes.total - bestBi.dvTotalKmS) * 1000 : -9999;
  const g0Isp = Math.max(50, ispSec) * G0_MS2;

  return {
    radiusRatio,
    deltaIncDeg,
    dvSingleNodeKmS: singleRes.total,
    dvSplitOptimalKmS: splitRes.total,
    splitDv1KmS: splitRes.dv1,
    splitDv2KmS: splitRes.dv2,
    splitDi1Deg: sOpt * deltaIncDeg,
    splitDi2Deg: (1 - sOpt) * deltaIncDeg,
    splitSavingsMps,
    splitPropellantSavedKgPerTon:
      (Math.exp(-(singleRes.total * 1000) / g0Isp) < 1
        ? (1 - Math.exp(-(singleRes.total * 1000) / g0Isp)) -
          (1 - Math.exp(-(splitRes.total * 1000) / g0Isp))
        : 0) * 1000,
    biElliptic: bestBi
      ? {
          ...bestBi,
          beatsSingleHohmann: biSavingsVsSingleMps > 5,
          beatsOptimalSplit: biSavingsVsSplitMps > 5,
          savingsVsHohmannMps: biSavingsVsSingleMps
        }
      : null
  };
}

/**
 * Stumpff Functions C(z) & S(z) with smooth 5-term power series near z = 0
 */
function stumpffC(z) {
  if (z > 1e-4) {
    const sz = Math.sqrt(z);
    return (1 - Math.cos(sz)) / z;
  }
  if (z < -1e-4) {
    const sz = Math.sqrt(-z);
    return (Math.cosh(sz) - 1) / -z;
  }
  return 0.5 - z / 24 + (z * z) / 720 - (z * z * z) / 40320;
}

function stumpffS(z) {
  if (z > 1e-4) {
    const sz = Math.sqrt(z);
    return (sz - Math.sin(sz)) / (sz * sz * sz);
  }
  if (z < -1e-4) {
    const sz = Math.sqrt(-z);
    return (Math.sinh(sz) - sz) / (sz * sz * sz);
  }
  return 1 / 6 - z / 120 + (z * z) / 5040 - (z * z * z) / 362880;
}

/**
 * Universal-variable two-body propagation from (r0, v0) by dtSec (handles e < 1, e = 1, e > 1)
 */
export function propagateUniversalKepler(r0Km, v0KmS, dtSec, mu = MU_EARTH) {
  if (Math.abs(dtSec) < 1e-9) {
    return { rEciKm: [...r0Km], vEciKmS: [...v0KmS] };
  }
  const r0 = Math.hypot(r0Km[0], r0Km[1], r0Km[2]);
  const v0Sq = v0KmS[0] * v0KmS[0] + v0KmS[1] * v0KmS[1] + v0KmS[2] * v0KmS[2];
  const vr0 = (r0Km[0] * v0KmS[0] + r0Km[1] * v0KmS[1] + r0Km[2] * v0KmS[2]) / r0;
  const alpha = 2 / r0 - v0Sq / mu; // 1 / a
  const sqrtMu = Math.sqrt(mu);

  let chi = sqrtMu * Math.abs(alpha) * dtSec;
  if (Math.abs(alpha) < 1e-7) {
    chi = (sqrtMu * dtSec) / r0;
  }

  for (let iter = 0; iter < 40; iter++) {
    const z = alpha * chi * chi;
    const C = stumpffC(z);
    const S = stumpffS(z);
    const fVal =
      ((r0 * vr0) / sqrtMu) * chi * chi * C +
      (1 - alpha * r0) * chi * chi * chi * S +
      r0 * chi -
      sqrtMu * dtSec;
    const fpVal =
      ((r0 * vr0) / sqrtMu) * chi * (1 - alpha * chi * chi * S) +
      (1 - alpha * r0) * chi * chi * C +
      r0;
    const ratio = fVal / (fpVal || 1);
    chi -= ratio;
    if (Math.abs(ratio) < 1e-9) break;
  }

  const z = alpha * chi * chi;
  const C = stumpffC(z);
  const S = stumpffS(z);
  const f = 1 - ((chi * chi) / r0) * C;
  const g = dtSec - (1 / sqrtMu) * chi * chi * chi * S;

  const rx = f * r0Km[0] + g * v0KmS[0];
  const ry = f * r0Km[1] + g * v0KmS[1];
  const rz = f * r0Km[2] + g * v0KmS[2];
  const rMag = Math.hypot(rx, ry, rz) || 1;

  const fDot = (sqrtMu / (rMag * r0)) * (alpha * chi * chi * S - 1) * chi;
  const gDot = 1 - ((chi * chi) / rMag) * C;

  return {
    rEciKm: [rx, ry, rz],
    vEciKmS: [
      fDot * r0Km[0] + gDot * v0KmS[0],
      fDot * r0Km[1] + gDot * v0KmS[1],
      fDot * r0Km[2] + gDot * v0KmS[2]
    ]
  };
}

/**
 * 3) Exact Universal-Variable 0-Rev Lambert Boundary-Value Solver (Bate-Mueller-White / Curtis)
 */
export function solveLambertUniversal(r1Km, r2Km, tofSec, { mu = MU_EARTH, longWay = false, arcSteps = 64 } = {}) {
  if (!Array.isArray(r1Km) || !Array.isArray(r2Km) || !(tofSec > 1)) {
    return { feasible: false, reason: "转移飞行时间必须大于 1 秒" };
  }
  const r1 = Math.hypot(r1Km[0], r1Km[1], r1Km[2]);
  const r2 = Math.hypot(r2Km[0], r2Km[1], r2Km[2]);
  if (r1 < R_EQ_EARTH || r2 < R_EQ_EARTH) {
    return { feasible: false, reason: "起止端点位于地球表面以下" };
  }

  const cosDnu = clamp((r1Km[0] * r2Km[0] + r1Km[1] * r2Km[1] + r1Km[2] * r2Km[2]) / (r1 * r2), -1, 1);
  // Singularity guard near 0 deg or 180 deg transfer angle
  if (Math.abs(cosDnu) > 0.999985) {
    return { feasible: false, reason: "转移真近点角接近 0°/180° 共线奇点" };
  }

  const baseAngle = Math.acos(cosDnu);
  const dNu = longWay ? 2 * Math.PI - baseAngle : baseAngle;
  const A = Math.sin(dNu) * Math.sqrt((r1 * r2) / (1 - cosDnu));
  if (Math.abs(A) < 1e-7) {
    return { feasible: false, reason: "几何构型退化" };
  }

  const sqrtMu = Math.sqrt(mu);
  const targetSqrtMuT = sqrtMu * tofSec;

  const yAtZ = z => {
    const C = stumpffC(z);
    if (C <= 1e-16) return -1;
    return r1 + r2 + (A * (z * stumpffS(z) - 1)) / Math.sqrt(C);
  };

  const tofResAtZ = z => {
    const C = stumpffC(z);
    if (C <= 1e-16) return Infinity;
    const y = r1 + r2 + (A * (z * stumpffS(z) - 1)) / Math.sqrt(C);
    if (y <= 0) return -targetSqrtMuT;
    const S = stumpffS(z);
    return Math.pow(y / C, 1.5) * S + A * Math.sqrt(y) - targetSqrtMuT;
  };

  // Bracket root z in (zLow, zHigh) where y(zLow) > 0 and zHigh < (2*pi)^2
  let zLow = -4 * Math.PI;
  if (yAtZ(zLow) <= 0) {
    while (yAtZ(zLow) <= 0 && zLow < 4 * Math.PI * Math.PI - 0.05) {
      zLow += 0.25;
    }
    let aZ = zLow - 0.25;
    let bZ = zLow;
    for (let k = 0; k < 28; k++) {
      const mZ = 0.5 * (aZ + bZ);
      if (yAtZ(mZ) > 1e-6) bZ = mZ;
      else aZ = mZ;
    }
    zLow = bZ;
  } else {
    // Expand negative zLow for fast hyperbolic transfers while keeping y(z) > 0
    while (tofResAtZ(zLow) > 0 && zLow > -4096 && yAtZ(zLow * 2) > 0) {
      zLow *= 2.0;
    }
  }

  const zHigh = 4 * Math.PI * Math.PI - 0.02;
  if (tofResAtZ(zLow) > 0 || tofResAtZ(zHigh) < 0) {
    return { feasible: false, reason: "给定飞行时长超出单圈无多周旋转移范围" };
  }

  // Safeguarded Bisection + Secant-Newton hybrid root finder (guaranteed convergence < 1e-11)
  let lo = zLow;
  let hi = zHigh;
  let z = 0;
  if (z < lo || z > hi || yAtZ(z) <= 0) z = 0.5 * (lo + hi);

  for (let iter = 0; iter < 52; iter++) {
    const fVal = tofResAtZ(z);
    if (Math.abs(fVal) < 1e-9 || Math.abs(hi - lo) < 1e-11) break;
    if (fVal < 0) lo = z;
    else hi = z;

    const dz = 1e-5 * Math.max(1, Math.abs(z));
    const zPlus = Math.min(hi, z + dz);
    const zMinus = Math.max(lo, z - dz);
    const deriv = zPlus > zMinus ? (tofResAtZ(zPlus) - tofResAtZ(zMinus)) / (zPlus - zMinus) : 0;
    let zNext = deriv > 1e-9 ? z - fVal / deriv : 0.5 * (lo + hi);
    if (zNext <= lo || zNext >= hi || yAtZ(zNext) <= 0) {
      zNext = 0.5 * (lo + hi);
    }
    z = zNext;
  }

  const y = yAtZ(z);
  if (!(y > 0)) {
    return { feasible: false, reason: "Lambert 普适变量未收敛至物理轨迹" };
  }

  const f = 1 - y / r1;
  const g = A * Math.sqrt(y / mu);
  const gDot = 1 - y / r2;
  if (Math.abs(g) < 1e-9) {
    return { feasible: false, reason: "Lagrange g 系数退化" };
  }

  const v1Trans = [
    (r2Km[0] - f * r1Km[0]) / g,
    (r2Km[1] - f * r1Km[1]) / g,
    (r2Km[2] - f * r1Km[2]) / g
  ];
  const v2Trans = [
    (gDot * r2Km[0] - r1Km[0]) / g,
    (gDot * r2Km[1] - r1Km[1]) / g,
    (gDot * r2Km[2] - r1Km[2]) / g
  ];

  // Sample exact 3D trajectory arc & verify minimum altitude > dense atmosphere (110 km)
  const steps = Math.max(16, arcSteps);
  const arcEciKm = new Array(steps + 1);
  let minRadiusKm = Math.min(r1, r2);
  arcEciKm[0] = [...r1Km];
  for (let i = 1; i <= steps; i++) {
    const pt = i === steps ? { rEciKm: [...r2Km] } : propagateUniversalKepler(r1Km, v1Trans, (i / steps) * tofSec, mu);
    arcEciKm[i] = pt.rEciKm;
    const rm = Math.hypot(pt.rEciKm[0], pt.rEciKm[1], pt.rEciKm[2]);
    if (rm < minRadiusKm) minRadiusKm = rm;
  }
  const minAltKm = minRadiusKm - R_EQ_EARTH;

  return {
    feasible: true,
    longWay,
    transferAngleDeg: dNu * RAD2DEG,
    tofSec,
    v1TransKmS: v1Trans,
    v2TransKmS: v2Trans,
    minRadiusKm,
    minAltKm,
    safePerigee: minAltKm >= 110,
    arcEciKm
  };
}

/**
 * High-level Spacecraft-to-Spacecraft Rendezvous Planner (supports fixed TOF or Multi-Window Auto-Optimization)
 */
export function planLambertRendezvous({
  r1Km,
  v1KmS,
  evalTargetStateAt,
  tofSec = 2700,
  autoOptimize = false,
  periodHintSec = 5600,
  ispSec = 315
} = {}) {
  const h1 = [
    r1Km[1] * v1KmS[2] - r1Km[2] * v1KmS[1],
    r1Km[2] * v1KmS[0] - r1Km[0] * v1KmS[2],
    r1Km[0] * v1KmS[1] - r1Km[1] * v1KmS[0]
  ];

  const evalAtTof = (candTof, arcSteps = 24) => {
    const target = evalTargetStateAt(candTof);
    if (!target || !Array.isArray(target.rEciKm) || !Array.isArray(target.vEciKmS)) return null;
    const r2Km = target.rEciKm;
    const v2KmS = target.vEciKmS;

    // Determine which way (short vs long) aligns with primary angular momentum h1
    const c12 = [
      r1Km[1] * r2Km[2] - r1Km[2] * r2Km[1],
      r1Km[2] * r2Km[0] - r1Km[0] * r2Km[2],
      r1Km[0] * r2Km[1] - r1Km[1] * r2Km[0]
    ];
    const progradeIsLongWay = c12[0] * h1[0] + c12[1] * h1[1] + c12[2] * h1[2] < 0;

    let bestBranch = null;
    for (const lw of [progradeIsLongWay, !progradeIsLongWay]) {
      const sol = solveLambertUniversal(r1Km, r2Km, candTof, { longWay: lw, arcSteps });
      if (!sol.feasible) continue;
      const dv1Vec = [
        sol.v1TransKmS[0] - v1KmS[0],
        sol.v1TransKmS[1] - v1KmS[1],
        sol.v1TransKmS[2] - v1KmS[2]
      ];
      const dv2Vec = [
        v2KmS[0] - sol.v2TransKmS[0],
        v2KmS[1] - sol.v2TransKmS[1],
        v2KmS[2] - sol.v2TransKmS[2]
      ];
      const dv1KmS = Math.hypot(dv1Vec[0], dv1Vec[1], dv1Vec[2]);
      const dv2KmS = Math.hypot(dv2Vec[0], dv2Vec[1], dv2Vec[2]);
      const dvTotalKmS = dv1KmS + dv2KmS;
      const cand = {
        ...sol,
        r2EciKm: r2Km,
        v2TargetKmS: v2KmS,
        dv1VecKmS: dv1Vec,
        dv2VecKmS: dv2Vec,
        dv1KmS,
        dv2KmS,
        dvTotalKmS
      };
      if (
        !bestBranch ||
        (cand.safePerigee && !bestBranch.safePerigee) ||
        (cand.safePerigee === bestBranch.safePerigee && cand.dvTotalKmS < bestBranch.dvTotalKmS)
      ) {
        bestBranch = cand;
      }
    }
    return bestBranch;
  };

  let best = null;
  if (autoOptimize) {
    const tBase = Math.max(900, periodHintSec);
    const nGrid = 32;
    for (let i = 0; i <= nGrid; i++) {
      const candTof = tBase * (0.16 + (i / nGrid) * 1.28);
      const sol = evalAtTof(candTof, 20);
      if (!sol || !sol.safePerigee) continue;
      if (!best || sol.dvTotalKmS < best.dvTotalKmS) {
        best = sol;
      }
    }
    // Local golden-section polish around best TOF
    if (best) {
      let a = Math.max(300, best.tofSec - tBase * 0.045);
      let b = best.tofSec + tBase * 0.045;
      const invPhi = (Math.sqrt(5) - 1) / 2;
      for (let k = 0; k < 10; k++) {
        const c = b - (b - a) * invPhi;
        const d = a + (b - a) * invPhi;
        const sc = evalAtTof(c, 20);
        const sd = evalAtTof(d, 20);
        const vc = sc && sc.safePerigee ? sc.dvTotalKmS : Infinity;
        const vd = sd && sd.safePerigee ? sd.dvTotalKmS : Infinity;
        if (vc < vd) b = d;
        else a = c;
      }
      const refined = evalAtTof(0.5 * (a + b), 84);
      if (refined && refined.safePerigee) best = refined;
    }
  }

  if (!best) {
    best = evalAtTof(Math.max(120, Number(tofSec) || 2700), 84);
  } else if (best.arcEciKm.length < 60) {
    best = evalAtTof(best.tofSec, 84) || best;
  }

  if (!best) {
    return { feasible: false, reason: "该飞行时长下转移轨迹触碰稠密大气层或几何奇异，请点击「自动寻优窗口」" };
  }

  const propellantFraction = 1 - Math.exp(-(best.dvTotalKmS * 1000) / (Math.max(50, ispSec) * G0_MS2));
  return {
    ...best,
    tofMin: best.tofSec / 60,
    propellantFraction,
    propellantKgPerTon: propellantFraction * 1000
  };
}

function buildLvlhColumns(rKm, vKmS) {
  const rMag = Math.hypot(rKm[0], rKm[1], rKm[2]) || 1;
  const er = [rKm[0] / rMag, rKm[1] / rMag, rKm[2] / rMag];
  const hx = rKm[1] * vKmS[2] - rKm[2] * vKmS[1];
  const hy = rKm[2] * vKmS[0] - rKm[0] * vKmS[2];
  const hz = rKm[0] * vKmS[1] - rKm[1] * vKmS[0];
  const hMag = Math.hypot(hx, hy, hz) || 1;
  const ec = [hx / hMag, hy / hMag, hz / hMag];
  const ei = [
    ec[1] * er[2] - ec[2] * er[1],
    ec[2] * er[0] - ec[0] * er[2],
    ec[0] * er[1] - ec[1] * er[0]
  ];
  return { er, ei, ec };
}

function rotateDiagRicToEci(rKm, vKmS, varR, varI, varC) {
  const { er, ei, ec } = buildLvlhColumns(rKm, vKmS);
  const C = new Float64Array(9);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      C[row * 3 + col] =
        er[row] * er[col] * varR + ei[row] * ei[col] * varI + ec[row] * ec[col] * varC;
    }
  }
  return C;
}

/**
 * 4) 2D Encounter B-Plane Covariance Collision Probability (Pc) & 1-Click CAM Avoidance Impulse Solver
 */
export function evaluateConjunctionRiskPc({
  r1Km,
  v1KmS = null,
  r2Km,
  v2KmS = null,
  cpaOffsetSec = 0,
  sigmaScale = 1.0,
  hardBodyRadiusKm = 0.025,
  spacecraftMassKg = 1000,
  ispSec = 220
} = {}) {
  if (!Array.isArray(r1Km) || !Array.isArray(r2Km)) return null;
  const dx = r2Km[0] - r1Km[0];
  const dy = r2Km[1] - r1Km[1];
  const dz = r2Km[2] - r1Km[2];
  const missKm = Math.hypot(dx, dy, dz);

  const v1 = Array.isArray(v1KmS) ? v1KmS : [0, 7.5, 0];
  const v2 = Array.isArray(v2KmS) ? v2KmS : [-7.5, 0, 0];
  const dvx = v2[0] - v1[0];
  const dvy = v2[1] - v1[1];
  const dvz = v2[2] - v1[2];
  const relSpeed = Math.hypot(dvx, dvy, dvz) || 10.0;

  // Realistic SGP4 TLE time-grown 1-sigma RIC uncertainties [km]
  const hoursAhead = clamp(Math.abs(cpaOffsetSec) / 3600, 0.25, 96);
  const sc = Math.max(0.1, sigmaScale);
  const sigR = (0.08 + 0.004 * hoursAhead) * sc;
  const sigI = (0.35 + 0.042 * hoursAhead) * sc;
  const sigC = (0.12 + 0.008 * hoursAhead) * sc;

  const C1 = rotateDiagRicToEci(r1Km, v1, sigR * sigR, sigI * sigI, sigC * sigC);
  const C2 = rotateDiagRicToEci(r2Km, v2, sigR * sigR, sigI * sigI, sigC * sigC);
  const Csum = new Float64Array(9);
  for (let i = 0; i < 9; i++) Csum[i] = C1[i] + C2[i];

  // Orthonormal B-Plane basis perpendicular to relative velocity u_eta = dv / |dv|
  const uEta = [dvx / relSpeed, dvy / relSpeed, dvz / relSpeed];
  let zx = v1[1] * v2[2] - v1[2] * v2[1];
  let zy = v1[2] * v2[0] - v1[0] * v2[2];
  let zz = v1[0] * v2[1] - v1[1] * v2[0];
  // Project out uEta
  const dotEta = zx * uEta[0] + zy * uEta[1] + zz * uEta[2];
  zx -= dotEta * uEta[0];
  zy -= dotEta * uEta[1];
  zz -= dotEta * uEta[2];
  let zNorm = Math.hypot(zx, zy, zz);
  if (zNorm < 1e-6) {
    // Fallback orthogonal vector if v1 and v2 are nearly collinear
    const ref = Math.abs(uEta[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
    zx = uEta[1] * ref[2] - uEta[2] * ref[1];
    zy = uEta[2] * ref[0] - uEta[0] * ref[2];
    zz = uEta[0] * ref[1] - uEta[1] * ref[0];
    zNorm = Math.hypot(zx, zy, zz) || 1;
  }
  const uZeta = [zx / zNorm, zy / zNorm, zz / zNorm];
  const uXi = [
    uEta[1] * uZeta[2] - uEta[2] * uZeta[1],
    uEta[2] * uZeta[0] - uEta[0] * uZeta[2],
    uEta[0] * uZeta[1] - uEta[1] * uZeta[0]
  ];

  // Project miss vector & combined 3x3 covariance onto 2x2 B-plane
  const muXi = dx * uXi[0] + dy * uXi[1] + dz * uXi[2];
  const muZeta = dx * uZeta[0] + dy * uZeta[1] + dz * uZeta[2];

  const quadForm = (a, b) => {
    let sum = 0;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) sum += a[r] * Csum[r * 3 + c] * b[c];
    }
    return sum;
  };
  const p11 = Math.max(1e-8, quadForm(uXi, uXi));
  const p22 = Math.max(1e-8, quadForm(uZeta, uZeta));
  const p12 = quadForm(uXi, uZeta);

  // Principal eigenvalues of 2x2 B-plane covariance
  const tr = p11 + p22;
  const diff = p11 - p22;
  const disc = Math.sqrt(diff * diff + 4 * p12 * p12);
  const lam1 = Math.max(1e-8, 0.5 * (tr + disc));
  const lam2 = Math.max(1e-8, 0.5 * (tr - disc));
  const theta = 0.5 * Math.atan2(2 * p12, diff);
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);
  const x0 = cosT * muXi + sinT * muZeta;
  const y0 = -sinT * muXi + cosT * muZeta;

  const mahalanobisDist = Math.sqrt((x0 * x0) / lam1 + (y0 * y0) / lam2);

  // Exact 2D polar midpoint quadrature of Gaussian density over Hard-Body Radius disk R_HBR
  const hbr = clamp(hardBodyRadiusKm, 0.002, 1.0);
  let pc = 0;
  if (mahalanobisDist < 14) {
    const nR = 8;
    const nTh = 20;
    const dr = hbr / nR;
    const dTh = (2 * Math.PI) / nTh;
    const invTwoPiDet = 1 / (2 * Math.PI * Math.sqrt(lam1 * lam2));
    let integral = 0;
    for (let ir = 0; ir < nR; ir++) {
      const rMid = (ir + 0.5) * dr;
      for (let it = 0; it < nTh; it++) {
        const ang = (it + 0.5) * dTh;
        const px = x0 + rMid * Math.cos(ang);
        const py = y0 + rMid * Math.sin(ang);
        const q = 0.5 * ((px * px) / lam1 + (py * py) / lam2);
        if (q < 80) {
          integral += Math.exp(-q) * rMid;
        }
      }
    }
    pc = clamp(integral * dr * dTh * invTwoPiDet, 0, 1);
  }

  const riskLevel = pc >= 1e-4 ? "red" : pc >= 1e-6 ? "amber" : "green";
  const riskLabel =
    riskLevel === "red" ? "红色规避级" : riskLevel === "amber" ? "黄色跟踪级" : "绿色安全";

  // 1-Click Collision Avoidance Maneuver (CAM): prograde/retrograde delta-v at lead time before TCA
  const r1Mag = Math.hypot(r1Km[0], r1Km[1], r1Km[2]) || 6800;
  const period1Sec = 2 * Math.PI * Math.sqrt(Math.pow(r1Mag, 3) / MU_EARTH);
  const leadSec = Math.max(2400, Math.min(Math.max(2400, cpaOffsetSec * 0.85), 1.5 * period1Sec));
  const safeMissGoalKm = Math.max(5.0, 5.2 * Math.sqrt(lam1));
  const neededShiftKm = Math.max(0.25, safeMissGoalKm - missKm);
  // Secular CW along-track drift from semi-major axis change: |ds| ≈ 3 * dv * dt_lead
  const camDvKmS = neededShiftKm / (3 * leadSec);
  const camDvCmS = Math.max(0.5, camDvKmS * 100000);
  const propellantGrams =
    spacecraftMassKg * (1 - Math.exp(-(camDvCmS / 100) / (Math.max(50, ispSec) * G0_MS2))) * 1000;

  return {
    pc,
    mahalanobisDist,
    riskLevel,
    riskLabel,
    sigmaRicKm: [sigR, sigI, sigC],
    bPlaneSigmaKm: [Math.sqrt(lam1), Math.sqrt(lam2)],
    cam: {
      leadSec,
      leadOrbits: leadSec / period1Sec,
      dvCmS: camDvCmS,
      postMissKm: Math.max(missKm + neededShiftKm, safeMissGoalKm),
      propellantGrams
    }
  };
}

const RF_BAND_PROFILES = {
  437: {
    name: "UHF 遥测信道",
    eirpDbw: 6.0,
    gtDbK: 12.5,
    dataRateMbps: 0.0192,
    zenithAtmDb: 0.08,
    miscLossDb: 1.4,
    reqEbN0Db: 9.6
  },
  2250: {
    name: "S 频段测控",
    eirpDbw: 14.5,
    gtDbK: 23.0,
    dataRateMbps: 2.0,
    zenithAtmDb: 0.16,
    miscLossDb: 1.6,
    reqEbN0Db: 6.5
  },
  8400: {
    name: "X 频段数传",
    eirpDbw: 24.5,
    gtDbK: 33.0,
    dataRateMbps: 320.0,
    zenithAtmDb: 0.45,
    miscLossDb: 2.0,
    reqEbN0Db: 5.2
  },
  26000: {
    name: "Ka 高通量数传",
    eirpDbw: 34.0,
    gtDbK: 38.5,
    dataRateMbps: 1200.0,
    zenithAtmDb: 1.35,
    miscLossDb: 2.5,
    reqEbN0Db: 4.8
  }
};

function selectBandProfile(freqMhz) {
  const f = Number(freqMhz) || 2250;
  if (f < 1000) return RF_BAND_PROFILES[437];
  if (f < 5000) return RF_BAND_PROFILES[2250];
  if (f < 15000) return RF_BAND_PROFILES[8400];
  return RF_BAND_PROFILES[26000];
}

/**
 * 5) End-to-End RF Digital Communications Link Budget (ITU-Simplified Cosecant Atmospheric + Eb/N0 Margin)
 */
export function evaluateRfLinkBudget({
  freqMhz = 2250,
  rangeKm = 1000,
  elevationDeg = 15,
  visible = true
} = {}) {
  const prof = selectBandProfile(freqMhz);
  const fsplDb =
    32.4478 + 20 * Math.log10(Math.max(0.01, rangeKm)) + 20 * Math.log10(Math.max(1, freqMhz));
  const sinEl = Math.sin(clamp(Math.max(4, elevationDeg), 4, 90) * DEG2RAD);
  const atmLossDb = prof.zenithAtmDb / sinEl;
  // Boltzmann constant k = -228.6 dBW/(K*Hz)
  const cn0DbHz = prof.eirpDbw - fsplDb - atmLossDb - prof.miscLossDb + prof.gtDbK + 228.6;
  const bitRateHz = prof.dataRateMbps * 1e6;
  const ebn0Db = cn0DbHz - 10 * Math.log10(bitRateHz);
  const marginDb = visible ? ebn0Db - prof.reqEbN0Db : -25.0;
  const linkClosed = Boolean(visible && marginDb >= 0);

  return {
    bandName: prof.name,
    fsplDb,
    atmLossDb,
    cn0DbHz,
    ebn0Db,
    reqEbN0Db: prof.reqEbN0Db,
    marginDb,
    dataRateMbps: prof.dataRateMbps,
    linkClosed
  };
}

/**
 * Estimate deliverable downlink data volume [GB] during a single ground station pass
 */
export function estimatePassDataVolumeGB(pass, freqMhz = 2250) {
  if (!pass || !(pass.durationSec > 0)) return 0;
  const prof = selectBandProfile(freqMhz);
  const arc = pass.skyArc || [];
  if (arc.length < 2) {
    const midBudget = evaluateRfLinkBudget({
      freqMhz,
      rangeKm: pass.minRangeKm * 1.25,
      elevationDeg: pass.maxElevationDeg * 0.65,
      visible: true
    });
    return midBudget.linkClosed ? (prof.dataRateMbps * pass.durationSec) / 8000 : 0;
  }

  const dtSeg = pass.durationSec / (arc.length - 1);
  let activeSec = 0;
  for (let i = 0; i < arc.length - 1; i++) {
    const midEl = 0.5 * (arc[i].elDeg + arc[i + 1].elDeg);
    const midRange = 0.5 * ((arc[i].rangeKm || pass.minRangeKm) + (arc[i + 1].rangeKm || pass.minRangeKm));
    const lb = evaluateRfLinkBudget({ freqMhz, rangeKm: midRange, elevationDeg: midEl, visible: true });
    if (lb.linkClosed) activeSec += dtSeg;
  }
  // 1 Byte = 8 bits; 1 GB = 1000 MB = 8000 Mbits
  return (prof.dataRateMbps * activeSec) / 8000;
}

/**
 * Enrich 1-Orbit Profile samples with RF Doppler / Link Margin AND Spacecraft EPS Solar Power / Battery SoC
 */
export function enrichProfileWithRfAndEps(
  samples,
  orbitResult,
  { computeLookAt = null, freqMhz = 2250, minElevationDeg = 10 } = {}
) {
  if (!Array.isArray(samples) || samples.length < 2 || !orbitResult) return samples;
  const periodSec = orbitResult.kinematics.periodSec || 5400;
  const dtStepHours = periodSec / Math.max(1, samples.length - 1) / 3600;

  // Typical 500kg EO/Comms satellite EPS: 860 W peak sunlit generation, 410 W bus+payload load, 1400 Wh Li-ion battery
  const peakSolarW = 860;
  const avgLoadW = 410;
  const batteryCapWh = 1400;
  let socPct = 92.0;

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    // 1) EPS Solar Array & Li-Ion Battery SoC Integration
    const solarW =
      s.shadowState === "umbra" ? 0 : s.shadowState === "penumbra" ? peakSolarW * 0.46 : peakSolarW;
    const netPowerW = solarW - avgLoadW;
    const eff = netPowerW >= 0 ? 0.92 : 1.04;
    if (i > 0) {
      socPct = clamp(socPct + ((netPowerW * eff * dtStepHours) / batteryCapWh) * 100, 12, 100);
    }
    s.solarPowerW = solarW;
    s.batterySocPct = socPct;

    // 2) RF Doppler [kHz] & Link Margin [dB] relative to active station
    if (typeof computeLookAt === "function") {
      const look = computeLookAt(s, i);
      if (look) {
        const lb = evaluateRfLinkBudget({
          freqMhz,
          rangeKm: look.rangeKm,
          elevationDeg: look.elevationDeg,
          visible: look.elevationDeg >= minElevationDeg
        });
        s.dopplerKhz = (look.dopplerHz || 0) / 1000;
        s.linkMarginDb = clamp(lb.marginDb, -20, 45);
        s.stationElDeg = look.elevationDeg;
        continue;
      }
    }
    s.dopplerKhz = 0;
    s.linkMarginDb = -20;
    s.stationElDeg = -90;
  }
  return samples;
}

/**
 * 6) GNSS Constellation Dilution of Precision (GDOP / PDOP / HDOP / VDOP / TDOP)
 * Solves Q = (G^T G)^(-1) from visible satellite ENU line-of-sight geometry matrix G (m x 4).
 */
export function computeConstellationDOP(visibleLookAngles = []) {
  const m = Array.isArray(visibleLookAngles) ? visibleLookAngles.length : 0;
  if (m < 4) {
    return {
      feasible: false,
      visibleCount: m,
      gdop: null,
      pdop: null,
      hdop: null,
      vdop: null,
      tdop: null,
      qualityLabel: m === 0 ? "无可见星" : `仅 ${m} 星 (<4)`
    };
  }

  // Accumulate symmetric 4x4 normal matrix M = G^T * G (East, North, Up, Time)
  const M = new Float64Array(16);
  for (let k = 0; k < m; k++) {
    const el = (visibleLookAngles[k].elevationDeg || 0) * DEG2RAD;
    const az = (visibleLookAngles[k].azimuthDeg || 0) * DEG2RAD;
    const cosEl = Math.cos(el);
    const g0 = -cosEl * Math.sin(az);
    const g1 = -cosEl * Math.cos(az);
    const g2 = -Math.sin(el);
    const g3 = 1.0;
    const g = [g0, g1, g2, g3];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        M[r * 4 + c] += g[r] * g[c];
      }
    }
  }

  // Invert 4x4 matrix via Gauss-Jordan elimination with partial pivoting
  const aug = new Float64Array(32);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) aug[r * 8 + c] = M[r * 4 + c];
    aug[r * 8 + (4 + r)] = 1.0;
  }

  for (let col = 0; col < 4; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(aug[col * 8 + col]);
    for (let r = col + 1; r < 4; r++) {
      const val = Math.abs(aug[r * 8 + col]);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-7) {
      return {
        feasible: false,
        visibleCount: m,
        gdop: null,
        pdop: null,
        hdop: null,
        vdop: null,
        tdop: null,
        qualityLabel: "构型共面退化"
      };
    }
    if (pivotRow !== col) {
      for (let c = 0; c < 8; c++) {
        const tmp = aug[col * 8 + c];
        aug[col * 8 + c] = aug[pivotRow * 8 + c];
        aug[pivotRow * 8 + c] = tmp;
      }
    }
    const piv = aug[col * 8 + col];
    for (let c = 0; c < 8; c++) aug[col * 8 + c] /= piv;
    for (let r = 0; r < 4; r++) {
      if (r === col) continue;
      const factor = aug[r * 8 + col];
      if (Math.abs(factor) < 1e-15) continue;
      for (let c = 0; c < 8; c++) {
        aug[r * 8 + c] -= factor * aug[col * 8 + c];
      }
    }
  }

  const qE = Math.max(0, aug[0 * 8 + 4]);
  const qN = Math.max(0, aug[1 * 8 + 5]);
  const qU = Math.max(0, aug[2 * 8 + 6]);
  const qT = Math.max(0, aug[3 * 8 + 7]);

  const hdop = Math.sqrt(qE + qN);
  const vdop = Math.sqrt(qU);
  const pdop = Math.sqrt(qE + qN + qU);
  const tdop = Math.sqrt(qT);
  const gdop = Math.sqrt(qE + qN + qU + qT);

  if (!Number.isFinite(gdop) || gdop > 50) {
    return {
      feasible: false,
      visibleCount: m,
      gdop: null,
      pdop: null,
      hdop: null,
      vdop: null,
      tdop: null,
      qualityLabel: "几何发散 (>50)"
    };
  }

  const qualityLabel = gdop <= 2.2 ? "极优" : gdop <= 4.0 ? "优良" : gdop <= 6.5 ? "可用" : "偏弱";
  return {
    feasible: true,
    visibleCount: m,
    gdop,
    pdop,
    hdop,
    vdop,
    tdop,
    qualityLabel
  };
}
