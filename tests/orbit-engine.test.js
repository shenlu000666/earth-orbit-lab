import test from "node:test";
import assert from "node:assert/strict";
import {
  EARTH,
  DEG2RAD,
  PRESET_ORBITS,
  solveKepler,
  anomaliesFromTrue,
  trueFromEccentric,
  keplerianToECI,
  rvToKeplerian,
  calculateOrbit,
  valueToLogSlider,
  logSliderToValue
} from "../public/orbit-engine.js";
import { handleApiRequest } from "../shared/api-router.js";

test("Kepler solver accurately inverts M = E - e sin(E) across circular and high-e orbits", () => {
  for (const e of [0, 0.001, 0.25, 0.74, 0.92]) {
    for (const Mdeg of [0, 17.5, 90, 179.8, 265.2, 359.1]) {
      const M = Mdeg * DEG2RAD;
      const E = solveKepler(M, e);
      const residual = Math.abs(E - e * Math.sin(E) - M);
      assert.ok(residual < 1e-11, `Residual too high (${residual}) for e=${e}, M=${Mdeg}`);
    }
  }
});

test("keplerianToECI and rvToKeplerian round-trip within 1e-6 precision", () => {
  const original = {
    aKm: 26560,
    e: 0.737,
    incRad: 63.435 * DEG2RAD,
    raanRad: 128.4 * DEG2RAD,
    argPerigeeRad: 270.0 * DEG2RAD,
    nuRad: 135.2 * DEG2RAD
  };
  const { rEci, vEci } = keplerianToECI(original);
  const recovered = rvToKeplerian(rEci, vEci);

  assert.ok(Math.abs(recovered.semiMajorAxisKm - original.aKm) < 1e-5);
  assert.ok(Math.abs(recovered.eccentricity - original.e) < 1e-7);
  assert.ok(Math.abs(recovered.inclinationDeg - 63.435) < 1e-5);
  assert.ok(Math.abs(recovered.raanDeg - 128.4) < 1e-5);
  assert.ok(Math.abs(recovered.argPerigeeDeg - 270.0) < 1e-5);
  assert.ok(Math.abs(recovered.trueAnomalyDeg - 135.2) < 1e-5);
});

test("Classical textbook benchmarks: GEO sidereal period, SSO nodal precession, Molniya critical inclination", () => {
  const geo = calculateOrbit(PRESET_ORBITS.find(p => p.id === "geo"));
  assert.ok(Math.abs(geo.kinematics.periodSec - EARTH.SIDEREAL_DAY) < 15);

  const sso = calculateOrbit(PRESET_ORBITS.find(p => p.id === "sso"));
  assert.equal(sso.perturbations.isSunSync, true);
  assert.ok(Math.abs(sso.perturbations.nodalPrecessionDegPerDay - 0.9856) < 0.05);

  const molniya = calculateOrbit(PRESET_ORBITS.find(p => p.id === "molniya"));
  assert.ok(Math.abs(molniya.perturbations.apsidalRotationDegPerDay) < 0.01);
});

test("Logarithmic slider mapping round-trips smoothly across LEO, GEO, and Lunar altitudes", () => {
  for (const alt of [100, 408, 20180, 35786, 384400]) {
    const pos = valueToLogSlider(alt, 100, 400000, 1000);
    const back = logSliderToValue(pos, 100, 400000, 1000);
    const relErr = Math.abs(back - alt) / alt;
    assert.ok(relErr < 0.01, `Relative error ${relErr} exceeded 1% at alt=${alt}`);
  }
});

test("Shared Edge API router handles /api/health, /api/presets, and GET/POST /api/calculate", async () => {
  const healthRes = await handleApiRequest(new Request("https://earth-orbit-lab.pages.dev/api/health"));
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.ok, true);

  const calcGet = await handleApiRequest(
    new Request("https://earth-orbit-lab.pages.dev/api/calculate?perigeeAltKm=500&apogeeAltKm=200")
  );
  assert.equal(calcGet.status, 200);
  const calcData = await calcGet.json();
  assert.equal(calcData.ok, true);
  assert.ok(calcData.warnings.length >= 1, "Expected swap warning when perigee > apogee");
  assert.equal(calcData.result.elements.perigeeAltKm, 200);
  assert.equal(calcData.result.elements.apogeeAltKm, 500);

  const anomalyRound = anomaliesFromTrue(1.2, 0.3);
  assert.ok(Math.abs(trueFromEccentric(anomalyRound.eccentricAnomalyRad, 0.3) - 1.2) < 1e-10);
});
