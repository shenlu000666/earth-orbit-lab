/**
 * Background Web Worker for Heavy Astrodynamics & Constellation Computations (`v9.0`)
 * Keeps the 60fps UI/WebGL main thread 100% non-blocking during:
 *  - Walker-Delta Global Latitude Fold-Coverage integration
 *  - 24h Multi-Station TT&C Ground Network Coverage evaluation
 *  - 48h Offline SGP4/Keplerian Conjunction (CPA) Batch Screening
 */
import {
  EARTH,
  DEG2RAD,
  solveKepler,
  trueFromEccentric,
  keplerianToECI,
  evaluateGroundNetworkCoverage,
  evaluateWalkerLatitudeCoverage,
  planLambertRendezvous
} from "./orbit-engine.js";
import {
  propagateTLEToState,
  evaluateTLEGroundNetworkCoverage,
  findClosestApproach,
  scanTLEConjunction24h
} from "./tle-propagator.js";

export function executeAstrodynamicsJob(cmd, payload = {}) {
  if (cmd === "walkerLatCoverage") {
    return evaluateWalkerLatitudeCoverage(payload.orbitResult, payload.walkerConfig, payload.opts || {});
  }

  if (cmd === "networkCoverage") {
    const { isTle, activeTleRaw, orbitResult, stations, opts } = payload;
    return isTle && activeTleRaw
      ? evaluateTLEGroundNetworkCoverage(activeTleRaw, stations, opts)
      : evaluateGroundNetworkCoverage(orbitResult, stations, opts);
  }

  if (cmd === "offlineCpaScreen") {
    const { isTle, activeTleRaw, activeCatnr, orbitResult, candidates = [], startUtcMs, hours = 48 } = payload;
    const el = orbitResult.elements;
    const kin = orbitResult.kinematics;
    const pert = orbitResult.perturbations;
    const incRad = el.inclinationDeg * DEG2RAD;
    const raan0 = el.raanDeg * DEG2RAD;
    const argp0 = el.argPerigeeDeg * DEG2RAD;
    const M0 = el.meanAnomalyDeg * DEG2RAD;
    const raanDot = (pert.nodalPrecessionDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;
    const argpDot = (pert.apsidalRotationDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;

    const evalPrimaryStateAt = dtSec => {
      if (isTle && activeTleRaw) {
        const st = propagateTLEToState(activeTleRaw, new Date(startUtcMs + dtSec * 1000));
        return { rEciKm: st.rEciKm, vEciKmS: st.vEciKmS };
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

    const results = [];
    for (let i = 0; i < candidates.length; i++) {
      const sat = candidates[i];
      if (!sat || (isTle && Number(sat.catnr) === Number(activeCatnr))) continue;
      const candRaw = `${sat.name}\n${sat.line1}\n${sat.line2}`;
      try {
        const cpa =
          isTle && activeTleRaw
            ? scanTLEConjunction24h(activeTleRaw, candRaw, { startUtcMs, hours, coarseStepSec: 90 })
            : findClosestApproach({
                evalPrimaryStateAt,
                secondaryTleRaw: candRaw,
                startUtcMs,
                hours,
                coarseStepSec: 90
              });
        if (cpa && cpa.minRangeKm > 0.001) {
          results.push({ catnr: sat.catnr, name: sat.name, line1: sat.line1, line2: sat.line2, ...cpa });
        }
      } catch {
        // Ignore unpropagatable TLE
      }
    }
    results.sort((a, b) => a.minRangeKm - b.minRangeKm);
    return results.slice(0, 6);
  }

  if (cmd === "lambertRendezvous") {
    const {
      r1Km,
      v1KmS,
      targetTleRaw,
      startUtcMs,
      tofSec,
      autoOptimize = false,
      periodHintSec = 5600,
      ispSec = 315
    } = payload;
    return planLambertRendezvous({
      r1Km,
      v1KmS,
      evalTargetStateAt: dtSec => {
        const st = propagateTLEToState(targetTleRaw, new Date(startUtcMs + dtSec * 1000));
        return { rEciKm: st.rEciKm, vEciKmS: st.vEciKmS };
      },
      tofSec,
      autoOptimize,
      periodHintSec,
      ispSec
    });
  }

  throw new Error(`Unknown worker command: ${cmd}`);
}

if (typeof self !== "undefined" && typeof self.postMessage === "function" && typeof document === "undefined") {
  self.addEventListener("message", e => {
    const { id, cmd, payload } = e.data || {};
    try {
      const result = executeAstrodynamicsJob(cmd, payload);
      self.postMessage({ id, ok: true, result });
    } catch (err) {
      self.postMessage({ id, ok: false, error: err?.message || "Worker execution error" });
    }
  });
}
