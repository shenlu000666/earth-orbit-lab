import test from "node:test";
import assert from "node:assert/strict";
import {
  EARTH,
  DEG2RAD,
  PRESET_ORBITS,
  GROUND_STATIONS,
  solveKepler,
  anomaliesFromTrue,
  trueFromEccentric,
  keplerianToECI,
  rvToKeplerian,
  calculateOrbit,
  valueToLogSlider,
  logSliderToValue,
  geodeticToECEF,
  eciToSubsatellitePoint,
  computeSunPositionECI,
  evaluateSolarEclipse,
  computeTopocentricLookAngles,
  predictGroundPasses,
  sampleOrbitProfile,
  generateWalkerConstellation,
  generateEphemerisCSV
} from "../public/orbit-engine.js";
import { LIVE_TLE_SATELLITES } from "../public/tle-catalog.js";
import { propagateTLEToState } from "../public/tle-propagator.js";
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

test("keplerianToECI and rvToKeplerian round-trip within 1e-5 precision", () => {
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

test("WGS-84 Bowring geodetic coordinates accurately round-trip and correct mid-latitude oblateness", () => {
  for (const [lat, lon, alt] of [
    [0, 110.95, 400],
    [45.0, 116.3, 500],
    [-68.5, -42.1, 705],
    [89.8, 15.0, 600]
  ]) {
    const ecef = geodeticToECEF(lat, lon, alt);
    const sub = eciToSubsatellitePoint(ecef, 0);
    assert.ok(Math.abs(sub.latDeg - lat) < 1e-6, `Lat mismatch: ${sub.latDeg} vs ${lat}`);
    assert.ok(Math.abs(sub.lonDeg - lon) < 1e-6, `Lon mismatch: ${sub.lonDeg} vs ${lon}`);
    assert.ok(Math.abs(sub.altKm - alt) < 1e-5, `Alt mismatch: ${sub.altKm} vs ${alt}`);
  }

  // At 45 deg geodetic latitude on surface, geodetic exceeds geocentric by ~0.192 deg
  const midSurface = eciToSubsatellitePoint(geodeticToECEF(45.0, 0, 0), 0);
  assert.ok(midSurface.latDeg - midSurface.geocentricLatDeg > 0.18);
});

test("Solar ECI vector, solstice declination, and conical Earth shadow umbra detection", () => {
  const summerSolstice = Date.UTC(2026, 5, 21, 12, 0, 0);
  const sunSummer = computeSunPositionECI(summerSolstice);
  assert.ok(Math.abs(sunSummer.subsolarLatDeg - 23.44) < 0.25);

  const rSun = [149597870.7, 0, 0];
  const daySide = evaluateSolarEclipse([6800, 0, 0], rSun);
  const nightUmbra = evaluateSolarEclipse([-6800, 0, 0], rSun);
  assert.equal(daySide.state, "sunlight");
  assert.equal(nightUmbra.state, "umbra");
  assert.equal(nightUmbra.inShadow, true);
});

test("Ground station topocentric zenith look angles and 24-hour ISS pass prediction", () => {
  const beijing = GROUND_STATIONS[0];
  const overheadEcef = geodeticToECEF(beijing.latDeg, beijing.lonDeg, 420);
  const look = computeTopocentricLookAngles(overheadEcef, 0, beijing, 10);
  assert.ok(look.elevationDeg > 89.9);
  assert.equal(look.visible, true);

  const iss = calculateOrbit(PRESET_ORBITS.find(p => p.id === "iss"));
  const passes = predictGroundPasses(iss, beijing, {
    startUtcMs: Date.UTC(2026, 10, 15, 0, 0, 0),
    hours: 24,
    minElevationDeg: 10
  });
  assert.ok(passes.length >= 2, `Expected multiple ISS passes over Beijing in 24h, got ${passes.length}`);
  assert.ok(passes[0].maxElevationDeg >= 10);

  const profile = sampleOrbitProfile(iss, [149597870.7, 0, 0], 90);
  assert.equal(profile.samples.length, 91);
  assert.ok(profile.exactEclipseMin > 15 && profile.exactEclipseMin < 45);
});

test("SGP4 TLE propagator and shared Edge API /api/tle + /api/calculate", async () => {
  const css = LIVE_TLE_SATELLITES.find(s => s.id === "css");
  const state = propagateTLEToState(`${css.name}\n${css.line1}\n${css.line2}`, new Date("2025-03-02T00:00:00Z"));
  assert.ok(state.elements.inclinationDeg > 40 && state.elements.inclinationDeg < 43);
  assert.ok(state.elements.perigeeAltKm > 330 && state.elements.apogeeAltKm < 460);

  const tleListRes = await handleApiRequest(new Request("https://earth-orbit-lab.pages.dev/api/tle"));
  assert.equal(tleListRes.status, 200);
  const tleListJson = await tleListRes.json();
  assert.equal(tleListJson.ok, true);
  assert.ok(tleListJson.count >= 6);

  const anomalyRound = anomaliesFromTrue(1.2, 0.3);
  assert.ok(Math.abs(trueFromEccentric(anomalyRound.eccentricAnomalyRad, 0.3) - 1.2) < 1e-10);

  const pos = valueToLogSlider(35786, 100, 400000, 1000);
  assert.ok(Math.abs(logSliderToValue(pos, 100, 400000, 1000) - 35786) / 35786 < 0.01);
});

test("Combined plane-change Hohmann transfer, propellant mass fraction, Walker constellation & CSV export", () => {
  // GTO (250 x 35786 km, i=27 deg) circularizing into equatorial GEO (35786 km, i=0 deg)
  // At GEO apogee, v_t2 ≈ 1.602 km/s, v_GEO ≈ 3.075 km/s, Δi = 27 deg => combined Δv2 ≈ 1.83 km/s
  const gtoToGeo = calculateOrbit({
    mode: "altitudes",
    perigeeAltKm: 250,
    apogeeAltKm: 35786,
    inclinationDeg: 27.0,
    targetAltKm: 35786,
    targetInclinationDeg: 0.0,
    ispSec: 315
  });
  assert.ok(Math.abs(gtoToGeo.hohmann.dv1KmS) < 1e-6, "Already at GTO apogee=35786, dv1 at perigee should be 0");
  assert.ok(gtoToGeo.hohmann.dv2KmS > 1.78 && gtoToGeo.hohmann.dv2KmS < 1.88);
  assert.ok(gtoToGeo.hohmann.planeChangePenaltyKmS > 0.3);
  assert.ok(gtoToGeo.hohmann.propellantMassFraction > 0.4 && gtoToGeo.hohmann.propellantMassFraction < 0.5);

  const meo = calculateOrbit(PRESET_ORBITS.find(p => p.id === "meo-nav"));
  const walker = generateWalkerConstellation(
    meo,
    { totalSats: 24, planes: 3, phasing: 1 },
    0,
    GROUND_STATIONS[0],
    10
  );
  assert.equal(walker.satellites.length, 24);
  assert.equal(walker.planeRings.length, 3);
  assert.ok(walker.visibleAtStationCount >= 4, `Expected >=4 MEO nav sats visible, got ${walker.visibleAtStationCount}`);

  const csv = generateEphemerisCSV(meo, Date.UTC(2026, 10, 15, 0, 0, 0), 1.0, 20);
  const rows = csv.trim().split("\n");
  assert.equal(rows.length, 22);
  assert.ok(rows[0].startsWith("step,utc_iso,elapsed_sec"));
});
