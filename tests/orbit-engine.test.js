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
  evaluateGroundNetworkCoverage,
  sampleOrbitProfile,
  generateWalkerConstellation,
  generateEphemerisCSV,
  generateCCSDS_OEM,
  generatePassCalendarICS,
  checkEarthLineOfSight,
  solveSunSyncInclination,
  sampleTransferCurvePoint,
  evaluateManeuverTrajectoryAt,
  solveRaanFromLocalTime,
  solveRepeatGroundTrackOrbit,
  evaluateWalkerLatitudeCoverage,
  computeRelativeTrajectoryLVLH,
  solveFrozenOrbit,
  computeJ2J3ApsidalDriftDegPerDay,
  optimizeAdvancedManeuver,
  propagateUniversalKepler,
  solveLambertUniversal,
  evaluateConjunctionRiskPc,
  evaluateRfLinkBudget,
  estimatePassDataVolumeGB,
  enrichProfileWithRfAndEps,
  computeConstellationDOP
} from "../public/orbit-engine.js";
import { executeAstrodynamicsJob } from "../public/orbit-worker.js";
import { LIVE_TLE_SATELLITES } from "../public/tle-catalog.js";
import {
  propagateTLEToState,
  sampleTLEGroundTrack,
  predictTLEGroundPasses,
  sampleTLEOrbitProfile,
  generateTLEEphemerisCSV,
  scanTLEConjunction24h
} from "../public/tle-propagator.js";
import {
  handleApiRequest,
  parseBulkTleFeed,
  refreshSatelliteCatalogKV,
  readBoundedJson
} from "../shared/api-router.js";
import { generateAcademicVectorSVG } from "../public/modules/exporters.js";
import { iconSvg, statusLed } from "../public/modules/icons.js";
import {
  WORKSPACE_CARDS,
  CARD_SCENE_PRESETS,
  normalizeVisualFxMode,
  normalizeCardVisibility,
  countActiveCards
} from "../public/modules/cards-config.js";
import { readFileSync } from "node:fs";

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

test("V3-P0: Full-chain SGP4 TLE propagation, Edelbaum electric spiral transfer, atmospheric drag & OEM/ICS exports", async () => {
  // 1) Full-chain native SGP4 ground track, pass prediction & profile
  const iss = LIVE_TLE_SATELLITES.find(s => s.id === "iss");
  const rawTle = `${iss.name}\n${iss.line1}\n${iss.line2}`;
  const startMs = Date.UTC(2025, 2, 2, 12, 0, 0);

  const prop = propagateTLEToState(rawTle, new Date(startMs));
  assert.ok(prop.meanElements.semiMajorAxisKm > 6700 && prop.meanElements.semiMajorAxisKm < 6850);

  const tleTrack = sampleTLEGroundTrack(rawTle, startMs, 1.0, 40);
  assert.equal(tleTrack.length, 41);

  const tleProfile = sampleTLEOrbitProfile(rawTle, startMs, 60);
  assert.equal(tleProfile.samples.length, 61);

  const tlePasses = predictTLEGroundPasses(rawTle, GROUND_STATIONS[0], {
    startUtcMs: startMs,
    hours: 24,
    minElevationDeg: 10
  });
  assert.ok(tlePasses.length >= 2);
  assert.ok(Array.isArray(tlePasses[0].skyArc) && tlePasses[0].skyArc.length >= 20);
  assert.equal(typeof tlePasses[0].opticalVisible, "boolean");

  const tleCsv = generateTLEEphemerisCSV(rawTle, startMs, 1.0, 15);
  assert.equal(tleCsv.trim().split("\n").length, 17);

  // 2) Edelbaum continuous low-thrust electric propulsion (LEO 400km i=28.5° -> GEO 35786km i=0°, Isp=1650s)
  const elecTransfer = calculateOrbit({
    mode: "altitudes",
    perigeeAltKm: 400,
    apogeeAltKm: 400,
    inclinationDeg: 28.5,
    targetAltKm: 35786,
    targetInclinationDeg: 0,
    ispSec: 1650,
    spacecraftMassKg: 1200,
    thrustMN: 250
  });
  assert.equal(elecTransfer.hohmann.isLowThrust, true);
  // Edelbaum Δv for 400km@28.5° -> GEO@0° is ~5.75 km/s, larger than impulsive Hohmann (~4.25 km/s)
  assert.ok(elecTransfer.hohmann.edelbaumDvKmS > elecTransfer.hohmann.dvTotalKmS);
  assert.ok(elecTransfer.hohmann.edelbaumDvKmS > 5.4 && elecTransfer.hohmann.edelbaumDvKmS < 6.1);
  assert.ok(elecTransfer.hohmann.spiralTransferDays > 150 && elecTransfer.hohmann.spiralTransferDays < 320);

  // 3) Atmospheric drag: ISS (~408km) decays tens of meters/day; GEO (35786km) has zero drag
  assert.equal(elecTransfer.drag.negligible, false);
  assert.ok(elecTransfer.drag.decayMetersPerDay > 15 && elecTransfer.drag.decayMetersPerDay < 250);
  const geo = calculateOrbit(PRESET_ORBITS.find(p => p.id === "geo"));
  assert.equal(geo.drag.negligible, true);
  assert.equal(geo.drag.decayMetersPerDay, 0);

  // 4) CCSDS OEM 2.0, iCal .ics, ISL LOS & bounded API payload check
  const oem = generateCCSDS_OEM(elecTransfer, { startUtcMs: startMs, numOrbits: 0.5, steps: 10 });
  assert.ok(oem.includes("CCSDS_OEM_VERS = 2.0"));
  const ics = generatePassCalendarICS(tlePasses, { satName: "ISS", stationName: "北京站" });
  assert.ok(ics.includes("BEGIN:VCALENDAR") && ics.includes("BEGIN:VEVENT"));

  const losBlocked = checkEarthLineOfSight([6800, 0, 0], [-6800, 0, 0]);
  const losClear = checkEarthLineOfSight([42164, 0, 0], [0, 42164, 0]);
  assert.equal(losBlocked.unobstructed, false);
  assert.equal(losClear.unobstructed, true);

  const openApiRes = await handleApiRequest(new Request("https://earth-orbit-lab.pages.dev/api/openapi.json"));
  assert.equal(openApiRes.status, 200);
  const bigBody = "x".repeat(40000);
  const oversizeRes = await handleApiRequest(
    new Request("https://earth-orbit-lab.pages.dev/api/calculate", { method: "POST", body: bigBody })
  );
  assert.equal(oversizeRes.status, 413);
});

test("V3-P1: Polar Az-El Skyplot arc sampling, TCA jump alignment & twilight naked-eye optical visibility", () => {
  const sso = calculateOrbit(PRESET_ORBITS.find(p => p.id === "sso"));
  const kashi = GROUND_STATIONS.find(s => s.id === "kashi");
  const startUtcMs = Date.UTC(2026, 2, 20, 0, 0, 0); // Equinox
  const passes = predictGroundPasses(sso, kashi, {
    startUtcMs,
    hours: 48,
    minElevationDeg: 10,
    maxPasses: 12
  });

  assert.ok(passes.length >= 3, `Expected >=3 SSO passes over Kashi in 48h, got ${passes.length}`);
  for (const p of passes) {
    assert.ok(p.tcaUtcMs >= p.aosUtcMs && p.tcaUtcMs <= p.losUtcMs);
    assert.equal(p.skyArc.length, 25);
    let maxArcEl = -90;
    for (const pt of p.skyArc) {
      assert.ok(pt.azDeg >= 0 && pt.azDeg <= 360);
      assert.ok(pt.elDeg >= -2 && pt.elDeg <= 90.01);
      assert.equal(typeof pt.sunlit, "boolean");
      if (pt.elDeg > maxArcEl) maxArcEl = pt.elDeg;
    }
    assert.ok(Math.abs(maxArcEl - p.maxElevationDeg) < 2.0);
    if (p.opticalVisible) {
      assert.equal(p.satSunlitAtTca, true);
      assert.ok(p.sunElevationAtTcaDeg <= -6.0);
    }
  }
});

test("V3-P2: Cloudflare KV satellite catalog bilingual search, short-link snapshots & dynamic Edge SVG OG card", async () => {
  const kvMap = new Map();
  const mockEnv = {
    ORBIT_KV: {
      async get(key, type) {
        const raw = kvMap.get(key);
        if (raw === undefined) return null;
        return type === "json" ? JSON.parse(raw) : raw;
      },
      async put(key, value) {
        kvMap.set(key, String(value));
      }
    }
  };

  const sampleFeed = [
    "CSS (TIANHE)",
    "1 48274U 21035A   25061.48120311  .00021540  00000+0  25120-3 0  9994",
    "2 48274  41.4742 291.2015 0005112 318.4210  41.6184 15.60124120218946",
    "CALSPHERE 1",
    "1 00900U 64063C   25061.12345678  .00000210  00000+0  21000-3 0  9991",
    "2 00900  90.1700 120.4500 0025000 180.0000 180.0000 13.74000000999991"
  ].join("\n");

  const parsed = parseBulkTleFeed(sampleFeed);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].catnr, 48274);
  assert.equal(parsed[1].catnr, 900);

  const refreshed = await refreshSatelliteCatalogKV(mockEnv, async () => new Response(sampleFeed, { status: 200 }));
  assert.equal(refreshed.source, "celestrak-kv-merged");
  assert.ok(refreshed.count >= 10);
  assert.ok(kvMap.has("catalog:v2"));

  // Health reports kvBound: true & version 7.0.0
  const healthRes = await handleApiRequest(new Request("https://earth-orbit-lab.pages.dev/api/health"), {
    env: mockEnv
  });
  const healthJson = await healthRes.json();
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.version, "10.0.0");
  assert.equal(healthJson.kvBound, true);

  // Bilingual fuzzy search ("天和") hits KV catalog & expands to CSS / 48274
  const zhSearchRes = await handleApiRequest(
    new Request("https://earth-orbit-lab.pages.dev/api/satellites?q=%E5%A4%A9%E5%92%8C&limit=5"),
    { env: mockEnv }
  );
  assert.equal(zhSearchRes.status, 200);
  const zhSearchJson = await zhSearchRes.json();
  assert.equal(zhSearchJson.ok, true);
  assert.equal(zhSearchJson.kvHit, true);
  assert.ok(zhSearchJson.results.some(s => s.catnr === 48274));

  // Exact NORAD search ("25544") returns ISS with ready-to-propagate TLE lines
  const noradRes = await handleApiRequest(
    new Request("https://earth-orbit-lab.pages.dev/api/satellites?q=25544"),
    { env: mockEnv }
  );
  const noradJson = await noradRes.json();
  assert.equal(noradJson.results[0].catnr, 25544);
  assert.ok(noradJson.results[0].line1.startsWith("1 25544"));

  // Short-link engineering snapshot round-trip via Cloudflare KV
  const snapshotPayload = {
    v: 3,
    mode: "altitudes",
    hp: 392,
    ha: 398,
    inc: 41.47,
    secondarySatIds: ["iss", "fy4b"],
    station: { id: "custom", name: "自定义南海船站", latDeg: 18.25, lonDeg: 114.52, altKm: 0.01 }
  };
  const createShareRes = await handleApiRequest(
    new Request("https://earth-orbit-lab.pages.dev/api/share", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ snapshot: snapshotPayload })
    }),
    { env: mockEnv }
  );
  assert.equal(createShareRes.status, 201);
  const createShareJson = await createShareRes.json();
  assert.equal(createShareJson.ok, true);
  assert.equal(createShareJson.persistedIn, "cloudflare-kv");
  assert.match(createShareJson.id, /^[A-Za-z0-9]{8}$/);

  const loadShareRes = await handleApiRequest(
    new Request(`https://earth-orbit-lab.pages.dev/api/share?id=${createShareJson.id}`),
    { env: mockEnv }
  );
  assert.equal(loadShareRes.status, 200);
  const loadShareJson = await loadShareRes.json();
  assert.deepEqual(loadShareJson.snapshot, snapshotPayload);

  const missingShareRes = await handleApiRequest(
    new Request("https://earth-orbit-lab.pages.dev/api/share?id=AbCd2345"),
    { env: mockEnv }
  );
  assert.equal(missingShareRes.status, 404);

  // Dynamic 1200x630 Edge SVG OpenGraph card
  const ogRes = await handleApiRequest(
    new Request("https://earth-orbit-lab.pages.dev/api/og?hp=500&ha=1200&inc=63.4")
  );
  assert.equal(ogRes.status, 200);
  assert.match(ogRes.headers.get("content-type") || "", /image\/svg\+xml/);
  const ogSvg = await ogRes.text();
  assert.ok(ogSvg.includes('width="1200" height="630"'));
  assert.ok(ogSvg.includes("500 × 1200 km"));
});

test("V4-P0: Pure-orbit station-disabled mode (station=null) & unified ISL rangeKm/distanceKm fields", () => {
  const geo = calculateOrbit(PRESET_ORBITS.find(p => p.id === "meo-nav"));
  const pureWalker = generateWalkerConstellation(
    geo,
    { totalSats: 24, planes: 3, phasing: 1 },
    0.5,
    null,
    10
  );
  assert.equal(pureWalker.satellites.length, 24);
  assert.equal(pureWalker.visibleAtStationCount, 0);
  assert.ok(pureWalker.satellites.every(s => s.visible === false));

  const los = checkEarthLineOfSight([7000, 0, 0], [0, 7000, 0], 50);
  assert.ok(Math.abs(los.rangeKm - Math.SQRT2 * 7000) < 1e-6);
  assert.equal(los.rangeKm, los.distanceKm);
  assert.equal(los.minTangentAltKm, los.minAltitudeKm);
});

test("V4-P1: Exact ECEF Earth-rotation RF Doppler shift, FSPL link budget & multi-station TT&C network coverage", () => {
  // 1) Equatorial GEO stationary above (0°N, 0°E): v_ECI = [0, OMEGA_E * r_GEO, 0] => zero range-rate & zero Doppler!
  const rGeo = 42164.17;
  const zeroStation = { id: "eq0", name: "赤道零度站", latDeg: 0, lonDeg: 0, altKm: 0 };
  const geoLook = computeTopocentricLookAngles(
    [rGeo, 0, 0],
    0,
    zeroStation,
    10,
    [0, EARTH.OMEGA_E * rGeo, 0],
    2250
  );
  assert.ok(Math.abs(geoLook.rangeRateKmS) < 1e-7, `GEO range-rate should be 0, got ${geoLook.rangeRateKmS}`);
  assert.ok(Math.abs(geoLook.dopplerHz) < 1e-2, `GEO Doppler should be 0 Hz, got ${geoLook.dopplerHz}`);

  // 2) Approaching LEO satellite directly toward station along +X -> negative range-rate & positive Doppler
  const sBand1000 = computeTopocentricLookAngles(
    [EARTH.R_EQ + 1000, 0, 0],
    0,
    zeroStation,
    10,
    [-5.0, EARTH.OMEGA_E * (EARTH.R_EQ + 1000), 0],
    2250
  );
  assert.ok(Math.abs(sBand1000.rangeRateKmS - (-5.0)) < 1e-4);
  assert.ok(sBand1000.dopplerHz > 37000 && sBand1000.dopplerHz < 38000); // +37.53 kHz at 2.25 GHz
  assert.ok(Math.abs(sBand1000.fsplDb - 159.49) < 0.05);

  // 3) Multi-station 6-site network achieves higher 24h LEO coverage & smaller blackout gap than a single station
  const iss = calculateOrbit(PRESET_ORBITS.find(p => p.id === "iss"));
  const startUtcMs = Date.UTC(2026, 10, 16, 0, 0, 0);
  const singleCov = evaluateGroundNetworkCoverage(iss, [GROUND_STATIONS[0]], { startUtcMs, hours: 24, stepSec: 60 });
  const netCov = evaluateGroundNetworkCoverage(iss, GROUND_STATIONS, { startUtcMs, hours: 24, stepSec: 60 });
  assert.ok(netCov.coveragePercent > singleCov.coveragePercent, "6-station network must exceed single-station coverage");
  assert.ok(netCov.maxGapSec <= singleCov.maxGapSec);
});

test("V4-P2: Publication vector SVG export, GNSS/Amateur bilingual search & /api/share sliding-window rate limit", async () => {
  const sso = calculateOrbit(PRESET_ORBITS.find(p => p.id === "sso"));
  const profile = sampleOrbitProfile(sso, [149597870.7, 0, 0], 60);
  const passes = predictGroundPasses(sso, GROUND_STATIONS[0], {
    startUtcMs: Date.UTC(2026, 10, 16, 0, 0, 0),
    hours: 24,
    minElevationDeg: 10
  });

  const paperSvg = generateAcademicVectorSVG({
    state: {
      theme: "paper",
      stationEnabled: true,
      minElevationDeg: 10,
      orbitResult: sso,
      orbitProfile: profile,
      passes,
      selectedPassIndex: 0
    },
    station: GROUND_STATIONS[0]
  });
  assert.ok(paperSvg.includes('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="440"'));
  assert.ok(paperSvg.includes('fill="#ffffff"'));

  const pureOrbitSvg = generateAcademicVectorSVG({
    state: {
      theme: "dark",
      stationEnabled: false,
      minElevationDeg: 10,
      orbitResult: sso,
      orbitProfile: profile,
      passes: [],
      selectedPassIndex: 0
    },
    station: null
  });
  assert.ok(pureOrbitSvg.includes("纯轨道模式（地面测站已关闭）"));

  // GNSS / Amateur bilingual catalog expansion check
  const kvMap = new Map();
  const mockEnv = {
    ORBIT_KV: {
      async get(k, t) {
        const v = kvMap.get(k);
        return v === undefined ? null : t === "json" ? JSON.parse(v) : v;
      },
      async put(k, v) {
        kvMap.set(k, String(v));
      }
    }
  };
  const gnssAmateurFeed = [
    "GSAT0223 (GALILEO 27)",
    "1 49809U 21116A   25061.10000000 -.00000035  00000+0  00000+0 0  9992",
    "2 49809  55.8200 124.5100 0002400 180.0000 180.0000  1.70475120 19821",
    "LILACSAT-2 (CAS-3H)",
    "1 40908U 15049K   25061.20000000  .00008120  00000+0  41200-3 0  9995",
    "2 40908  97.4510  45.1200 0011200  95.1200 265.1100 15.18241000512341"
  ].join("\n");
  await refreshSatelliteCatalogKV(mockEnv, async () => new Response(gnssAmateurFeed, { status: 200 }));

  const galRes = await handleApiRequest(
    new Request("https://earth-orbit-lab.pages.dev/api/satellites?q=%E4%BC%BD%E5%88%A9%E7%95%A5"),
    { env: mockEnv }
  );
  const galJson = await galRes.json();
  assert.ok(galJson.results.some(s => s.catnr === 49809));

  const hamRes = await handleApiRequest(
    new Request("https://earth-orbit-lab.pages.dev/api/satellites?q=%E7%B4%AB%E4%B8%81%E9%A6%99"),
    { env: mockEnv }
  );
  const hamJson = await hamRes.json();
  assert.ok(hamJson.results.some(s => s.catnr === 40908));

  // Per-IP sliding-window rate limit on POST /api/share (15 allowed, 16th -> 429)
  let lastStatus = 201;
  for (let i = 0; i < 16; i++) {
    const r = await handleApiRequest(
      new Request("https://earth-orbit-lab.pages.dev/api/share", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "203.0.113.88"
        },
        body: JSON.stringify({ snapshot: { v: 4, seq: i } })
      }),
      { env: mockEnv }
    );
    lastStatus = r.status;
    if (i < 15) assert.equal(r.status, 201);
  }
  assert.equal(lastStatus, 429);
});

test("V5: Zero-emoji aerospace labels/icons, cross-view 3D/2D holographic ghost samples & v5.0 vector SVG", () => {
  const sunVec = [149597870.7, 0, 0];
  const sunlit = evaluateSolarEclipse([7000, 0, 0], sunVec);
  const umbra = evaluateSolarEclipse([-7000, 0, 0], sunVec);
  assert.equal(sunlit.label, "阳照区");
  assert.equal(umbra.label, "本影食区");
  assert.doesNotMatch(sunlit.label + umbra.label, /[\uD800-\uDBFF][\uDC00-\uDFFF]/);

  const svgIcon = iconSvg("orbit", 16);
  const ledHtml = statusLed("ok");
  assert.ok(svgIcon.includes('stroke-width="1.65"'));
  assert.ok(ledHtml.includes('class="led led-ok"'));

  // Keplerian 1-orbit profile includes 3D ECI vector & sub-satellite lat/lon for cross-view holographic ghost
  const sso = calculateOrbit(PRESET_ORBITS.find(p => p.id === "sso"));
  const kepProfile = sampleOrbitProfile(sso, sunVec, 48, 0.52);
  assert.equal(kepProfile.samples.length, 49);
  for (const s of kepProfile.samples) {
    assert.ok(Array.isArray(s.rEciKm) && s.rEciKm.length === 3);
    assert.ok(s.rEciKm.every(Number.isFinite));
    assert.ok(Number.isFinite(s.latDeg) && s.latDeg >= -90 && s.latDeg <= 90);
    assert.ok(Number.isFinite(s.lonDeg) && s.lonDeg >= -180 && s.lonDeg <= 180);
  }

  // SGP4 TLE 1-orbit profile also includes rEciKm & lonDeg/latDeg
  const issSat = LIVE_TLE_SATELLITES.find(s => s.id === "iss");
  const tleProfile = sampleTLEOrbitProfile(
    `${issSat.name}\n${issSat.line1}\n${issSat.line2}`,
    Date.UTC(2026, 10, 16, 12, 0, 0),
    36
  );
  assert.equal(tleProfile.samples.length, 37);
  for (const s of tleProfile.samples) {
    assert.ok(Array.isArray(s.rEciKm) && s.rEciKm.length === 3);
    assert.ok(s.rEciKm.every(Number.isFinite));
    assert.ok(Number.isFinite(s.latDeg) && Number.isFinite(s.lonDeg));
  }

  const v5Svg = generateAcademicVectorSVG({
    state: {
      theme: "dark",
      stationEnabled: true,
      minElevationDeg: 10,
      orbitResult: sso,
      orbitProfile: kepProfile,
      passes: [],
      selectedPassIndex: 0
    },
    station: GROUND_STATIONS[0]
  });
  assert.ok(v5Svg.includes("Earth Orbit Lab v10.0"));
});

test("V6: Two-tier hot catalog index + ETag/304, streaming 413 guard, SHA-256 idempotent immutable share, batch TLE & 24h CPA conjunction API", async () => {
  let kvGetCalls = 0;
  let kvPutCalls = 0;
  const kvStore = new Map();
  const mockEnv = {
    ORBIT_KV: {
      async get(k, t) {
        kvGetCalls++;
        const v = kvStore.get(k);
        return v === undefined ? null : t === "json" ? JSON.parse(v) : v;
      },
      async put(k, v) {
        kvPutCalls++;
        kvStore.set(k, String(v));
      }
    }
  };

  await refreshSatelliteCatalogKV(mockEnv, async () => new Response("", { status: 200 }));
  const getsBeforeSearch = kvGetCalls;

  // 1) Hot isolate index serves search with 0 KV reads & returns ETag -> 304 Not Modified
  const s1 = await handleApiRequest(new Request("https://earth-orbit-lab.pages.dev/api/satellites?q=iss&limit=3"), {
    env: mockEnv
  });
  assert.equal(s1.status, 200);
  const etag = s1.headers.get("etag");
  assert.ok(etag && etag.startsWith('W/"'));
  const s1Body = await s1.json();
  assert.equal(s1Body.memoryHit, true);
  assert.equal(kvGetCalls, getsBeforeSearch, "Hot memory index must avoid redundant KV.get()");

  const s304 = await handleApiRequest(
    new Request("https://earth-orbit-lab.pages.dev/api/satellites?q=iss&limit=3", {
      headers: { "if-none-match": etag }
    }),
    { env: mockEnv }
  );
  assert.equal(s304.status, 304);

  // 2) Batch multi-satellite TLE endpoint resolves multiple NORAD IDs in one round-trip
  const batchRes = await handleApiRequest(
    new Request("https://earth-orbit-lab.pages.dev/api/tle?catnrs=25544,48274"),
    { env: mockEnv }
  );
  assert.equal(batchRes.status, 200);
  const batchJson = await batchRes.json();
  assert.equal(batchJson.ok, true);
  assert.equal(batchJson.count, 2);
  assert.deepEqual(
    batchJson.satellites.map(s => s.catnr),
    [25544, 48274]
  );

  // 3) Streaming readBoundedJson cancels chunked streams exceeding maxBytes with HTTP 413
  const oversizeStream = new ReadableStream({
    start(ctrl) {
      ctrl.enqueue(new Uint8Array(600));
      ctrl.enqueue(new Uint8Array(600));
      ctrl.close();
    }
  });
  await assert.rejects(
    () =>
      readBoundedJson(
        new Request("https://earth-orbit-lab.pages.dev/api/share", {
          method: "POST",
          body: oversizeStream,
          duplex: "half"
        }),
        1024
      ),
    err => err && err.status === 413
  );

  // 4) SHA-256 content-addressed idempotent /api/share + prototype key stripping + immutable ETag 304
  const snapA = { mode: "altitudes", hp: 520, ha: 540, inc: 97.5 };
  const snapSameDiffOrder = { inc: 97.5, ha: 540, hp: 520, mode: "altitudes" };
  const putsBefore = kvPutCalls;
  const share1 = await (
    await handleApiRequest(
      new Request("https://earth-orbit-lab.pages.dev/api/share", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.42" },
        body: JSON.stringify({ snapshot: snapA })
      }),
      { env: mockEnv }
    )
  ).json();
  assert.equal(share1.deduplicated, false);

  const share2 = await (
    await handleApiRequest(
      new Request("https://earth-orbit-lab.pages.dev/api/share", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.42" },
        body: JSON.stringify({ snapshot: snapSameDiffOrder })
      }),
      { env: mockEnv }
    )
  ).json();
  assert.equal(share2.id, share1.id, "Identical canonical snapshot must produce identical SHA-256 ID");
  assert.equal(share2.deduplicated, true);
  assert.equal(kvPutCalls, putsBefore + 1, "Deduplicated share must not re-write KV");

  const getShare = await handleApiRequest(
    new Request(`https://earth-orbit-lab.pages.dev/api/share?id=${share1.id}`),
    { env: mockEnv }
  );
  assert.equal(getShare.status, 200);
  assert.match(getShare.headers.get("cache-control") || "", /immutable/);
  const shareEtag = getShare.headers.get("etag");
  const getShare304 = await handleApiRequest(
    new Request(`https://earth-orbit-lab.pages.dev/api/share?id=${share1.id}`, {
      headers: { "if-none-match": shareEtag }
    }),
    { env: mockEnv }
  );
  assert.equal(getShare304.status, 304);

  // 5) 24h SGP4 Conjunction / Closest-Point-of-Approach (CPA) screening endpoint
  const cpaRes = await handleApiRequest(
    new Request("https://earth-orbit-lab.pages.dev/api/conjunction", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        catnrA: 25544,
        catnrB: 48274,
        startUtcMs: Date.UTC(2026, 10, 16, 0, 0, 0),
        hours: 12
      })
    }),
    { env: mockEnv }
  );
  assert.equal(cpaRes.status, 200);
  const cpaJson = await cpaRes.json();
  assert.equal(cpaJson.ok, true);
  assert.ok(cpaJson.cpa.minRangeKm > 0 && cpaJson.cpa.minRangeKm < 15000);
  assert.ok(cpaJson.cpa.relSpeedKmS > 0 && cpaJson.cpa.relSpeedKmS < 18);

  // Identical TLE pair has 0.0 km CPA separation
  const iss = LIVE_TLE_SATELLITES.find(s => s.catnr === 25544);
  const selfCpa = scanTLEConjunction24h(
    `${iss.name}\n${iss.line1}\n${iss.line2}`,
    `${iss.name}\n${iss.line1}\n${iss.line2}`,
    { startUtcMs: Date.UTC(2026, 10, 16, 0, 0, 0), hours: 2 }
  );
  assert.ok(selfCpa.minRangeKm < 1e-6);
});

test("V7: Liquid Glass vs Minimalist FX engine, 10-card modular widget registry, DOM parity & KV snapshot sync", async () => {
  // 1) Visual FX engine normalization ("liquid" default vs "minimal")
  assert.equal(normalizeVisualFxMode("liquid"), "liquid");
  assert.equal(normalizeVisualFxMode("minimal"), "minimal");
  assert.equal(normalizeVisualFxMode("unknown"), "liquid");
  assert.equal(normalizeVisualFxMode(null), "liquid");

  // 2) 10-card registry & 4 scene presets ("standard", "pureCinema", "ttcOps", "fullLab")
  assert.equal(WORKSPACE_CARDS.length, 10);
  const defaultVis = normalizeCardVisibility(null);
  assert.equal(countActiveCards(defaultVis), 10);

  const purePreset = CARD_SCENE_PRESETS.find(p => p.id === "pureCinema");
  assert.equal(countActiveCards(purePreset.cards), 0);

  const ttcPreset = CARD_SCENE_PRESETS.find(p => p.id === "ttcOps");
  assert.equal(countActiveCards(ttcPreset.cards), 4);
  assert.equal(ttcPreset.cards.passRadar, true);
  assert.equal(ttcPreset.cards.console, false);

  // 3) Every registered card has a matching data-card-id="<id>" container in public/index.html
  const html = readFileSync("public/index.html", "utf8");
  assert.ok(html.includes('data-fx="liquid"'));
  assert.ok(html.includes('id="cardCenterPopover"'));
  for (const card of WORKSPACE_CARDS) {
    assert.ok(html.includes(`data-card-id="${card.id}"`), `Missing DOM card container for ${card.id}`);
  }

  // 4) Cloud /api/share persists & restores fxMode + visibleCards cleanly
  const snapV7 = {
    v: 7,
    fxMode: "minimal",
    layoutMode: "hud",
    visibleCards: normalizeCardVisibility({ console: false, map2d: true, kpi: false })
  };
  const createRes = await handleApiRequest(
    new Request("https://earth-orbit-lab.pages.dev/api/share", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.77" },
      body: JSON.stringify({ snapshot: snapV7 })
    })
  );
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  const loaded = await (
    await handleApiRequest(new Request(`https://earth-orbit-lab.pages.dev/api/share?id=${created.id}`))
  ).json();
  assert.equal(loaded.snapshot.fxMode, "minimal");
  assert.equal(loaded.snapshot.visibleCards.console, false);
  assert.equal(loaded.snapshot.visibleCards.kpi, false);
  assert.equal(loaded.snapshot.visibleCards.map2d, true);
});

test("V7.1: Kinematic adaptive SGP4 CPA accuracy, 3-tier zero-KV share LRU, partial-outage catalog preservation & ETag/304", async () => {
  // 1) Adaptive kinematic leapfrog + vector refinement matches brute-force dense scan within sub-km precision
  const iss = LIVE_TLE_SATELLITES.find(s => s.catnr === 25544);
  const css = LIVE_TLE_SATELLITES.find(s => s.catnr === 48274);
  const issTle = `${iss.name}\n${iss.line1}\n${iss.line2}`;
  const cssTle = `${css.name}\n${css.line1}\n${css.line2}`;
  const t0 = Date.UTC(2026, 10, 16, 0, 0, 0);

  const fastCpa = scanTLEConjunction24h(issTle, cssTle, { startUtcMs: t0, hours: 12, coarseStepSec: 60 });
  const denseCpa = scanTLEConjunction24h(issTle, cssTle, { startUtcMs: t0, hours: 12, coarseStepSec: 15 });
  assert.ok(Math.abs(fastCpa.minRangeKm - denseCpa.minRangeKm) < 0.05, "Adaptive CPA must match dense scan");
  assert.ok(Math.abs(fastCpa.cpaOffsetSec - denseCpa.cpaOffsetSec) < 0.5);

  // 2) Three-tier /api/share Isolate LRU serves duplicate POST & subsequent GET with ZERO extra KV I/O
  let kvGets = 0;
  let kvPuts = 0;
  const kvMap = new Map();
  const mockEnv = {
    ORBIT_KV: {
      async get(k, t) {
        kvGets++;
        const v = kvMap.get(k);
        return v === undefined ? null : t === "json" ? JSON.parse(v) : v;
      },
      async put(k, v) {
        kvPuts++;
        kvMap.set(k, String(v));
      }
    }
  };

  const snap = { v: 71, mode: "altitudes", hp: 615, ha: 620, inc: 97.8 };
  const p1 = await (
    await handleApiRequest(
      new Request("https://earth-orbit-lab.pages.dev/api/share", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.120" },
        body: JSON.stringify({ snapshot: snap })
      }),
      { env: mockEnv }
    )
  ).json();
  assert.equal(p1.deduplicated, false);
  const getsAfterCreate = kvGets;
  const putsAfterCreate = kvPuts;

  // Duplicate POST hits Isolate LRU -> 0 KV.get & 0 KV.put!
  const p2 = await (
    await handleApiRequest(
      new Request("https://earth-orbit-lab.pages.dev/api/share", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.120" },
        body: JSON.stringify({ snapshot: snap })
      }),
      { env: mockEnv }
    )
  ).json();
  assert.equal(p2.deduplicated, true);
  assert.equal(kvGets, getsAfterCreate, "Isolate LRU dedup must skip KV.get");
  assert.equal(kvPuts, putsAfterCreate, "Isolate LRU dedup must skip KV.put");

  // Subsequent GET hits Isolate LRU -> 0 KV.get!
  const g1 = await handleApiRequest(new Request(`https://earth-orbit-lab.pages.dev/api/share?id=${p1.id}`), {
    env: mockEnv
  });
  assert.equal(g1.status, 200);
  assert.equal(kvGets, getsAfterCreate, "Isolate LRU GET must skip KV.get");

  // 3) Partial CelesTrak outage preserves previously cached KV satellites instead of shrinking catalog
  const feedInitial = [
    "SAT-ALPHA-59991",
    "1 59991U 24001A   25061.10000000  .00001200  00000+0  12000-3 0  9991",
    "2 59991  97.4000  30.0000 0010000  90.0000 270.0000 15.15000000 10001"
  ].join("\n");
  await refreshSatelliteCatalogKV(mockEnv, async () => new Response(feedInitial, { status: 200 }));

  let groupCall = 0;
  const feedPartial = [
    "SAT-BETA-59992",
    "1 59992U 24002A   25061.20000000  .00001500  00000+0  13000-3 0  9994",
    "2 59992  53.0000 110.0000 0005000  45.0000 315.0000 15.05000000 10008"
  ].join("\n");
  await refreshSatelliteCatalogKV(mockEnv, async () => {
    groupCall++;
    return groupCall === 1 ? new Response(feedPartial, { status: 200 }) : new Response("Unavailable", { status: 503 });
  });

  const searchAlpha = await (
    await handleApiRequest(new Request("https://earth-orbit-lab.pages.dev/api/satellites?q=59991"), { env: mockEnv })
  ).json();
  const searchBeta = await (
    await handleApiRequest(new Request("https://earth-orbit-lab.pages.dev/api/satellites?q=59992"), { env: mockEnv })
  ).json();
  assert.ok(searchAlpha.results.some(s => s.catnr === 59991), "Previous catalog satellite must survive partial outage");
  assert.ok(searchBeta.results.some(s => s.catnr === 59992), "Newly fetched group satellite must be merged");

  // 4) ETag / 304 negotiation on /api/presets, /api/openapi.json, /api/tle & /api/og
  for (const path of ["/api/presets", "/api/openapi.json", "/api/tle?catnr=25544", "/api/og?hp=408&ha=418&inc=51.64"]) {
    const first = await handleApiRequest(new Request(`https://earth-orbit-lab.pages.dev${path}`), { env: mockEnv });
    assert.equal(first.status, 200, `${path} should return 200`);
    const tag = first.headers.get("etag");
    assert.ok(tag, `${path} must emit ETag header`);
    const second = await handleApiRequest(
      new Request(`https://earth-orbit-lab.pages.dev${path}`, { headers: { "if-none-match": tag } }),
      { env: mockEnv }
    );
    assert.equal(second.status, 304, `${path} must return 304 Not Modified on matching ETag`);
  }
});

test("V7.2: Compact KV tuple codec byte savings, cold-isolate hydration & pre-baked GPU shader / compositor footprint", async () => {
  // 1) Compact KV tuple codec cuts JSON payload size & hydrates losslessly on a cold isolate
  const kvStore = new Map();
  const writerEnv = {
    ORBIT_KV: {
      async get(k, t) {
        const v = kvStore.get(k);
        return v === undefined ? null : t === "json" ? JSON.parse(v) : v;
      },
      async put(k, v) {
        kvStore.set(k, String(v));
      }
    }
  };

  const bulkLines = [];
  for (let n = 60100; n < 60220; n++) {
    bulkLines.push(
      `STARLINK-TEST-${n}`,
      `1 ${n}U 24099A   25061.25000000  .00002100  00000+0  15000-3 0  9991`,
      `2 ${n}  53.1500 120.2500 0001400  85.0000 275.0000 15.06400000 12345`
    );
  }
  const fullPayload = await refreshSatelliteCatalogKV(writerEnv, async () => new Response(bulkLines.join("\n"), { status: 200 }));
  const rawKvJson = kvStore.get("catalog:v2");
  const fullObjJson = JSON.stringify(fullPayload);
  assert.ok(rawKvJson.length < fullObjJson.length * 0.78, `Expected >22% KV byte savings: ${rawKvJson.length} vs ${fullObjJson.length}`);

  // Simulate a cold isolate reading `catalog:v2` from KV via a distinct KV binding object
  const coldEnv = {
    ORBIT_KV: {
      async get(k, t) {
        const v = kvStore.get(k);
        return v === undefined ? null : t === "json" ? JSON.parse(v) : v;
      },
      async put() {}
    }
  };
  const coldSearch = await (
    await handleApiRequest(new Request("https://earth-orbit-lab.pages.dev/api/satellites?q=60155"), { env: coldEnv })
  ).json();
  assert.equal(coldSearch.kvHit, true);
  assert.equal(coldSearch.memoryHit, false);
  assert.equal(coldSearch.results[0].catnr, 60155);

  const coldAliasSearch = await (
    await handleApiRequest(new Request("https://earth-orbit-lab.pages.dev/api/satellites?q=%E5%A4%A9%E5%AE%AB"), { env: coldEnv })
  ).json();
  assert.ok(coldAliasSearch.results.some(s => s.catnr === 48274), "Curated aliases must survive compact tuple round-trip");

  // 2) Verify GPU relief/cloud pre-bake & zero real-time aurora blur filter
  const webglSrc = readFileSync("public/scene3d-webgl.js", "utf8");
  assert.ok(webglSrc.includes("bakedReliefCloudTarget"), "3D Earth/cloud static noise must be pre-baked once on GPU");
  assert.ok(webglSrc.includes("createDynamicLineGeom"), "Per-frame 3D lines must reuse DynamicDrawUsage buffers");

  const cssSrc = readFileSync("public/styles.css", "utf8");
  const auroraBlock = cssSrc.slice(cssSrc.indexOf(".aurora-ambient {"), cssSrc.indexOf("[data-theme=\"paper\"] .aurora-ambient"));
  assert.ok(!auroraBlock.includes("filter: blur("), ".aurora-ambient must not trigger real-time fullscreen Gaussian blur");
});

test("V8.0: Analytical SSO solver, 3-stage maneuver flight playback, batch 48h Edge CPA screening & single-row HUD decluttering", async () => {
  // 1) Analytical J2 Sun-Synchronous inclination solver matches +0.9856 deg/day solar rate
  const sso705 = solveSunSyncInclination({ semiMajorAxisKm: EARTH.R_EQ + 705, eccentricity: 0 });
  assert.equal(sso705.feasible, true);
  assert.ok(sso705.inclinationDeg > 98.0 && sso705.inclinationDeg < 98.4, `Expected ~98.2 deg, got ${sso705.inclinationDeg}`);
  const verifyOrb = calculateOrbit({
    mode: "altitudes",
    perigeeAltKm: 705,
    apogeeAltKm: 705,
    inclinationDeg: sso705.inclinationDeg
  });
  assert.equal(verifyOrb.perturbations.isSunSync, true);
  assert.ok(Math.abs(verifyOrb.perturbations.nodalPrecessionDegPerDay - 0.985647) < 0.003);

  const ssoGeo = solveSunSyncInclination({ semiMajorAxisKm: EARTH.R_EQ + 35786, eccentricity: 0 });
  assert.equal(ssoGeo.feasible, false);
  assert.equal(ssoGeo.inclinationDeg, null);

  // 2) 3-Stage continuous maneuver trajectory evaluator (Impulsive Hohmann & Edelbaum 3D Spiral)
  const gtoTransferOrb = calculateOrbit({
    mode: "altitudes",
    perigeeAltKm: 400,
    apogeeAltKm: 400,
    inclinationDeg: 28.5,
    targetAltKm: 35786,
    targetInclinationDeg: 0,
    ispSec: 445
  });
  const st1 = evaluateManeuverTrajectoryAt(gtoTransferOrb, 100);
  assert.equal(st1.stage, 1);
  assert.ok(Math.abs(st1.radiusKm - (EARTH.R_EQ + 400)) < 5);

  const coastSec = 0.32 * gtoTransferOrb.kinematics.periodSec;
  const halfHohSec = 0.5 * gtoTransferOrb.hohmann.transferTimeMin * 60;
  const st2 = evaluateManeuverTrajectoryAt(gtoTransferOrb, coastSec + halfHohSec);
  assert.equal(st2.stage, 2);
  assert.ok(st2.radiusKm > EARTH.R_EQ + 5000 && st2.radiusKm < EARTH.R_EQ + 35786);

  const fullHohSec = gtoTransferOrb.hohmann.transferTimeMin * 60;
  const st3 = evaluateManeuverTrajectoryAt(gtoTransferOrb, coastSec + fullHohSec + 600);
  assert.equal(st3.stage, 3);
  assert.ok(Math.abs(st3.radiusKm - gtoTransferOrb.hohmann.targetRadiusKm) < 1.0);

  const spiralOrb = calculateOrbit({
    mode: "altitudes",
    perigeeAltKm: 500,
    apogeeAltKm: 500,
    inclinationDeg: 51.6,
    targetAltKm: 1200,
    targetInclinationDeg: 53.0,
    ispSec: 1650,
    spacecraftMassKg: 1000,
    thrustMN: 200
  });
  const sp2 = evaluateManeuverTrajectoryAt(spiralOrb, 0.32 * spiralOrb.kinematics.periodSec + 2000);
  assert.equal(sp2.stage, 2);
  assert.equal(sp2.burning, true);

  // 3) Batch 48h Edge Orbital-Shell Conjunction Screening (`POST /api/conjunction` with `screenCatalog: true`)
  const batchRes = await handleApiRequest(
    new Request("https://earth-orbit-lab.pages.dev/api/conjunction", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        screenCatalog: true,
        hours: 24,
        startUtcMs: Date.UTC(2026, 10, 18, 0, 0, 0),
        primaryOrbit: {
          mode: "altitudes",
          perigeeAltKm: 408,
          apogeeAltKm: 418,
          inclinationDeg: 51.64,
          raanDeg: 45,
          argPerigeeDeg: 30,
          trueAnomalyDeg: 25
        }
      })
    })
  );
  assert.equal(batchRes.status, 200);
  const batchJson = await batchRes.json();
  assert.equal(batchJson.ok, true);
  assert.equal(batchJson.mode, "batch");
  assert.ok(Array.isArray(batchJson.results) && batchJson.results.length >= 2);
  assert.ok(batchJson.results[0].minRangeKm <= batchJson.results[1].minRangeKm);
  assert.equal(batchJson.results[0].primaryEciKm.length, 3);
  assert.equal(batchJson.results[0].secondaryEciKm.length, 3);

  // 4) Daytime remote-sensing pass flag + single-row topbar / 3D globe raycast integrity
  const ssoPasses = predictGroundPasses(verifyOrb, GROUND_STATIONS[0], {
    startUtcMs: Date.UTC(2026, 5, 21, 0, 0, 0),
    hours: 24,
    minElevationDeg: 10
  });
  assert.ok(ssoPasses.length >= 1);
  assert.equal(typeof ssoPasses[0].daylitImaging, "boolean");

  const html = readFileSync("public/index.html", "utf8");
  assert.ok(!html.includes('id="pipCollapseBtn"'), "Duplicate PiP collapse button must be removed");
  assert.ok(html.includes('id="autoSsoIncBtn"'));
  assert.ok(html.includes('id="toggleManeuverDemoBtn"'));
  assert.ok(html.includes('id="scanEdgeCpaBtn"'));

  const css = readFileSync("public/styles.css", "utf8");
  const topbarStart = css.indexOf("\n.topbar {");
  const topbarBlock = css.slice(topbarStart, css.indexOf("}", topbarStart));
  assert.ok(topbarBlock.includes("flex-wrap: nowrap"), ".topbar must be strictly single-row nowrap");

  const webgl = readFileSync("public/scene3d-webgl.js", "utf8");
  assert.ok(webgl.includes("pickGlobeLatLonAtClientXY"), "3D globe direct station raycast must be exported");
});

test("V9.0: LTAN/LTDN terminator solver, J2 repeat ground-track solver, space-weather drag, Walker latitude coverage, LVLH & Worker", async () => {
  // 1) Dawn-Dusk LTAN 06:00 SSO orbit rides the solar terminator with 0.0 min Earth umbra shadow at equinox!
  const equinoxUtc = Date.UTC(2026, 2, 20, 12, 0, 0);
  const ltDawn = solveRaanFromLocalTime({ utcMs: equinoxUtc, localHour: 6.0, nodeType: "ltan" });
  assert.equal(ltDawn.ltanHours, 6);
  assert.equal(ltDawn.ltdnHours, 18);
  const sso600 = solveSunSyncInclination({ semiMajorAxisKm: EARTH.R_EQ + 600, eccentricity: 0 });
  const dawnOrb = calculateOrbit({
    mode: "altitudes",
    perigeeAltKm: 600,
    apogeeAltKm: 600,
    inclinationDeg: sso600.inclinationDeg,
    raanDeg: ltDawn.raanDeg
  });
  const sunEq = computeSunPositionECI(equinoxUtc);
  const profDawn = sampleOrbitProfile(dawnOrb, sunEq.rSunEciKm, 120, 0);
  assert.equal(profDawn.exactEclipseMin, 0, "Dawn-Dusk LTAN 06:00 SSO must ride terminator with 0% umbra");

  const ltMorning = solveRaanFromLocalTime({ utcMs: equinoxUtc, localHour: 10.5, nodeType: "ltdn" });
  assert.equal(ltMorning.ltdnHours, 10.5);
  assert.equal(ltMorning.ltanHours, 22.5);

  // 2) Exact J2-coupled Repeat Ground-Track Solver (NASA WRS-2 Landsat 233 revs / 16 days: a = 7077.72 km)
  const rgtLandsat = solveRepeatGroundTrackOrbit({ revsN: 233, daysD: 16, eccentricity: 0, sunSync: true });
  assert.equal(rgtLandsat.feasible, true);
  assert.equal(rgtLandsat.isSunSync, true);
  assert.ok(
    Math.abs(rgtLandsat.semiMajorAxisKm - 7077.72) < 0.5,
    `Expected NASA WRS-2 semi-major axis ~7077.72 km, got ${rgtLandsat.semiMajorAxisKm}`
  );
  assert.ok(rgtLandsat.meanSphereAltKm > 705 && rgtLandsat.meanSphereAltKm < 708);

  const rgt15 = solveRepeatGroundTrackOrbit({ revsN: 15, daysD: 1, eccentricity: 0, sunSync: true });
  assert.equal(rgt15.feasible, true);
  assert.ok(rgt15.altitudeKm > 560 && rgt15.altitudeKm < 575, `Expected ~567 km 15/1 RGT, got ${rgt15.altitudeKm}`);

  // 3) 3-Tier Space Weather Thermospheric Drag (`quiet` < `nominal` < `storm` with >4.5x storm surge at 420 km)
  const quietOrb = calculateOrbit({ mode: "altitudes", perigeeAltKm: 420, apogeeAltKm: 420, spaceWeather: "quiet" });
  const nomOrb = calculateOrbit({ mode: "altitudes", perigeeAltKm: 420, apogeeAltKm: 420, spaceWeather: "nominal" });
  const stormOrb = calculateOrbit({ mode: "altitudes", perigeeAltKm: 420, apogeeAltKm: 420, spaceWeather: "storm" });
  assert.ok(quietOrb.drag.decayMetersPerDay < nomOrb.drag.decayMetersPerDay * 0.5);
  assert.ok(stormOrb.drag.decayMetersPerDay > nomOrb.drag.decayMetersPerDay * 4.5);

  const edgeStormRes = await (
    await handleApiRequest(new Request("https://earth-orbit-lab.pages.dev/api/calculate?hp=420&ha=420&spaceWeather=storm"))
  ).json();
  assert.equal(edgeStormRes.ok, true);
  assert.equal(edgeStormRes.result.drag.spaceWeather, "storm");

  // 4) Walker-Delta 24/3/1 MEO Global Latitude Coverage & Worker Pipeline
  const meoNav = calculateOrbit({ mode: "altitudes", perigeeAltKm: 21528, apogeeAltKm: 21528, inclinationDeg: 55 });
  const walkerCov = executeAstrodynamicsJob("walkerLatCoverage", {
    orbitResult: meoNav,
    walkerConfig: { totalSats: 24, planes: 3, phasing: 1 },
    opts: { minElevationDeg: 10, latStepDeg: 10 }
  });
  assert.equal(walkerCov.totalSats, 24);
  assert.ok(walkerCov.global1FoldPct > 99.9);
  assert.ok(walkerCov.global4FoldPct > 95.0, `Expected >95% global 4-fold GNSS coverage, got ${walkerCov.global4FoldPct}`);

  // 5) Hill / Clohessy-Wiltshire 2:1 Relative Motion Ellipse in LVLH R-I-C Frame
  const chief = calculateOrbit({
    mode: "kepler",
    semiMajorAxisKm: 6878,
    eccentricity: 0,
    inclinationDeg: 51.6,
    raanDeg: 30,
    argPerigeeDeg: 0,
    trueAnomalyDeg: 0
  });
  const nChief = chief.kinematics.meanMotionRadPerSec;
  const raanDotChief = (chief.perturbations.nodalPrecessionDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;
  const argpDotChief = (chief.perturbations.apsidalRotationDegPerDay * DEG2RAD) / EARTH.SOLAR_DAY;
  const eDep = 0.001; // ~6.88 km radial amplitude -> ~13.76 km in-track 2:1 natural fly-around ellipse!
  const ricLoop = computeRelativeTrajectoryLVLH(
    chief,
    dtSec => {
      const M = nChief * dtSec;
      const E = solveKepler(M, eDep);
      const nu = trueFromEccentric(E, eDep);
      return keplerianToECI({
        aKm: 6878,
        e: eDep,
        incRad: 51.6 * DEG2RAD,
        raanRad: 30 * DEG2RAD + raanDotChief * dtSec,
        argPerigeeRad: argpDotChief * dtSec,
        nuRad: nu
      }).rEci;
    },
    { steps: 64, spanOrbits: 1.0 }
  );
  const maxR = Math.max(...ricLoop.map(p => Math.abs(p[0])));
  const maxI = Math.max(...ricLoop.map(p => Math.abs(p[1])));
  assert.ok(Math.abs(maxI / maxR - 2.0) < 0.05, `CW natural fly-around must satisfy 2:1 I/R ratio, got ${maxI / maxR}`);

  // 6) Exact 0.000 km maneuver transfer curve flushness & C0 boundary continuity across Ascending, Descending & Spiral
  const ascGto = calculateOrbit({
    mode: "altitudes",
    perigeeAltKm: 250,
    apogeeAltKm: 35786,
    inclinationDeg: 27.0,
    raanDeg: 40,
    argPerigeeDeg: 180,
    targetAltKm: 35786,
    targetInclinationDeg: 0,
    ispSec: 315
  });
  const descSso = calculateOrbit({
    mode: "altitudes",
    perigeeAltKm: 705,
    apogeeAltKm: 705,
    inclinationDeg: 98.21,
    raanDeg: 20,
    argPerigeeDeg: 90,
    targetAltKm: 500,
    targetInclinationDeg: 97.4,
    ispSec: 315
  });
  const elecSpiral = calculateOrbit({
    mode: "altitudes",
    perigeeAltKm: 500,
    apogeeAltKm: 500,
    inclinationDeg: 51.6,
    raanDeg: 110,
    argPerigeeDeg: 35,
    targetAltKm: 1200,
    targetInclinationDeg: 98.0,
    ispSec: 1650,
    spacecraftMassKg: 1000,
    thrustMN: 200
  });

  for (const [label, orb] of [
    ["ascending-inclined-GTO", ascGto],
    ["descending-inclined-SSO", descSso],
    ["edelbaum-inclined-spiral", elecSpiral]
  ]) {
    const mStart = evaluateManeuverTrajectoryAt(orb, 0);
    const coastEndSec = mStart.stageDurSec;
    const preBurn = evaluateManeuverTrajectoryAt(orb, coastEndSec - 1e-5);
    const postBurn = evaluateManeuverTrajectoryAt(orb, coastEndSec + 1e-5);
    const jump12Km = Math.hypot(
      postBurn.rEciKm[0] - preBurn.rEciKm[0],
      postBurn.rEciKm[1] - preBurn.rEciKm[1],
      postBurn.rEciKm[2] - preBurn.rEciKm[2]
    );
    assert.ok(jump12Km < 0.05, `${label} Stage 1->2 boundary jump too large: ${jump12Km} km`);

    const transferDurSec = postBurn.stageDurSec;
    for (let k = 1; k < 20; k++) {
      const tMid = coastEndSec + (k / 20) * transferDurSec;
      const mMid = evaluateManeuverTrajectoryAt(orb, tMid);
      assert.equal(mMid.stage, 2);
      const curvePt = sampleTransferCurvePoint(orb, mMid.sCurve);
      const devKm = Math.hypot(
        mMid.rEciKm[0] - curvePt.rEci[0],
        mMid.rEciKm[1] - curvePt.rEci[1],
        mMid.rEciKm[2] - curvePt.rEci[2]
      );
      assert.ok(devKm < 1e-6, `${label} Stage 2 deviated from dashed transfer curve by ${devKm} km at k=${k}`);
    }

    const preCirc = evaluateManeuverTrajectoryAt(orb, coastEndSec + transferDurSec - 1e-5);
    const postCirc = evaluateManeuverTrajectoryAt(orb, coastEndSec + transferDurSec + 1e-5);
    const jump23Km = Math.hypot(
      postCirc.rEciKm[0] - preCirc.rEciKm[0],
      postCirc.rEciKm[1] - preCirc.rEciKm[1],
      postCirc.rEciKm[2] - preCirc.rEciKm[2]
    );
    assert.ok(jump23Km < 0.05, `${label} Stage 2->3 boundary jump too large: ${jump23Km} km`);
  }

  // 7) PWA manifest, Worker bundle & Mobile Bottom-Sheet DOM parity
  const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
  assert.ok(manifest.name.includes("v10.0"));
  const swSrc = readFileSync("public/sw.js", "utf8");
  assert.ok(swSrc.includes("earth-orbit-lab-v10.0.0") && swSrc.includes("/dist/orbit-worker.js"));
  const html = readFileSync("public/index.html", "utf8");
  assert.ok(html.includes('id="mobileSheetTabs"'));
  assert.ok(html.includes('id="rgtSolverDetails"'));
  assert.ok(html.includes('id="toggleLvlhBtn"'));
});

test("V10.0: J2+J3 frozen orbit, split-plane & bi-elliptic maneuvers, Universal Lambert rendezvous, B-Plane Pc/CAM, RF link budget & GNSS DOP", async () => {
  // 1) Cook (1966) / Vallado J2+J3 Frozen Orbit equilibrium (Envisat-class 800 km SSO: e_frozen ~ 0.001028, omega = 90°)
  const frozen = solveFrozenOrbit({ semiMajorAxisKm: 7178.137, inclinationDeg: 98.55 });
  assert.equal(frozen.feasible, true);
  assert.equal(frozen.argPerigeeDeg, 90.0);
  assert.ok(frozen.eccentricity > 0.00095 && frozen.eccentricity < 0.00112);

  const driftAtFrozen = computeJ2J3ApsidalDriftDegPerDay({
    semiMajorAxisKm: 7178.137,
    eccentricity: frozen.eccentricity,
    inclinationDeg: 98.55,
    argPerigeeDeg: 90.0
  });
  const driftOpposite = computeJ2J3ApsidalDriftDegPerDay({
    semiMajorAxisKm: 7178.137,
    eccentricity: frozen.eccentricity,
    inclinationDeg: 98.55,
    argPerigeeDeg: 270.0
  });
  assert.ok(Math.abs(driftAtFrozen) < 1e-4, `Expected zero J2+J3 drift at frozen point, got ${driftAtFrozen}`);
  assert.ok(Math.abs(driftOpposite) > 4.0, `Expected non-zero drift at anti-frozen point, got ${driftOpposite}`);

  // 2) Optimal Dual-Node Split-Plane Change Hohmann & 3-Burn Bi-Elliptic Transfer
  const leoToGeoOpt = optimizeAdvancedManeuver({
    rInitialKm: EARTH.R_EQ + 400,
    rTargetKm: EARTH.R_EQ + 35786,
    inclinationDeg: 28.5,
    targetInclinationDeg: 0.0,
    ispSec: 315
  });
  // Textbook LEO(28.5°) -> GEO(0°) optimal split puts ~2.2° at perigee and ~26.3° at apogee, saving ~24.2 m/s!
  assert.ok(leoToGeoOpt.splitDi1Deg > 1.5 && leoToGeoOpt.splitDi1Deg < 3.2);
  assert.ok(leoToGeoOpt.splitSavingsMps > 20 && leoToGeoOpt.splitSavingsMps < 35);

  const largeFlipOpt = optimizeAdvancedManeuver({
    rInitialKm: EARTH.R_EQ + 400,
    rTargetKm: EARTH.R_EQ + 400,
    inclinationDeg: 0,
    targetInclinationDeg: 75,
    ispSec: 315
  });
  assert.equal(largeFlipOpt.biElliptic.beatsSingleHohmann, true);
  assert.ok(largeFlipOpt.biElliptic.savingsVsHohmannMps > 800);

  // 3) Universal-Variable Stumpff Lambert Solver (< 1 cm endpoint accuracy!) & Edge POST /api/lambert
  const r1 = [7000, 0, 0];
  const r2 = [-2500, 6800, 1800];
  const tofSec = 2400;
  const lam = solveLambertUniversal(r1, r2, tofSec, { longWay: false, arcSteps: 48 });
  assert.equal(lam.feasible, true);
  assert.equal(lam.safePerigee, true);
  const checkEnd = propagateUniversalKepler(r1, lam.v1TransKmS, tofSec);
  const endErrKm = Math.hypot(
    checkEnd.rEciKm[0] - r2[0],
    checkEnd.rEciKm[1] - r2[1],
    checkEnd.rEciKm[2] - r2[2]
  );
  assert.ok(endErrKm < 1e-5, `Lambert endpoint error too high: ${endErrKm} km`);

  const edgeLamRes = await handleApiRequest(
    new Request("https://earth-orbit-lab.pages.dev/api/lambert", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        r1Km: [6786, 0, 0],
        v1KmS: [0, 4.75, 6.0],
        catnrB: 48274, // CSS Tianhe
        startUtcMs: Date.UTC(2026, 10, 18, 12, 0, 0),
        autoOptimize: true,
        periodHintSec: 5560,
        ispSec: 315
      })
    })
  );
  assert.equal(edgeLamRes.status, 200);
  const edgeLamJson = await edgeLamRes.json();
  assert.equal(edgeLamJson.ok, true);
  assert.equal(edgeLamJson.plan.feasible, true);
  assert.equal(edgeLamJson.plan.safePerigee, true);
  assert.ok(edgeLamJson.plan.arcEciKm.length > 50);

  // 4) 2D Encounter B-Plane Covariance Collision Probability (Pc) & 1-Click CAM Impulse
  const closeRisk = evaluateConjunctionRiskPc({
    r1Km: [6800, 0, 0],
    v1KmS: [0, 7.6, 0],
    r2Km: [6800.008, 0, 0], // 8 meters miss distance!
    v2KmS: [0, -5.2, 5.5],
    cpaOffsetSec: 7200,
    hardBodyRadiusKm: 0.03
  });
  assert.equal(closeRisk.riskLevel, "red");
  assert.ok(closeRisk.pc > 1e-4);
  assert.ok(closeRisk.cam.dvCmS >= 0.5 && closeRisk.cam.postMissKm >= 5.0);

  const safeRisk = evaluateConjunctionRiskPc({
    r1Km: [6800, 0, 0],
    v1KmS: [0, 7.6, 0],
    r2Km: [6850, 40, 0],
    v2KmS: [0, -5.2, 5.5],
    cpaOffsetSec: 7200
  });
  assert.equal(safeRisk.riskLevel, "green");
  assert.equal(safeRisk.pc, 0);

  // 5) End-to-End RF Link Budget, Deliverable Pass Volume & Profile Enrichment
  const sLow = evaluateRfLinkBudget({ freqMhz: 2250, rangeKm: 1400, elevationDeg: 10, visible: true });
  const kaLow = evaluateRfLinkBudget({ freqMhz: 26000, rangeKm: 1400, elevationDeg: 10, visible: true });
  assert.ok(kaLow.atmLossDb > sLow.atmLossDb * 5, "Ka-band low-elevation atmospheric loss must far exceed S-band");

  const ssoOrb = calculateOrbit(PRESET_ORBITS.find(p => p.id === "sso"));
  const passes = predictGroundPasses(ssoOrb, GROUND_STATIONS[0], {
    startUtcMs: Date.UTC(2026, 5, 21, 0, 0, 0),
    hours: 24,
    minElevationDeg: 10
  });
  const kaVolGb = estimatePassDataVolumeGB(passes[0], 26000);
  const uhfVolGb = estimatePassDataVolumeGB(passes[0], 437);
  assert.ok(kaVolGb > 5.0 && uhfVolGb < 0.01);

  const prof = sampleOrbitProfile(ssoOrb, [149597870.7, 0, 0], 60, 0);
  enrichProfileWithRfAndEps(prof.samples, ssoOrb, { freqMhz: 8400 });
  assert.equal(typeof prof.samples[10].batterySocPct, "number");
  assert.equal(typeof prof.samples[10].solarPowerW, "number");

  // 6) GNSS Constellation GDOP / PDOP / HDOP / VDOP
  const meoOrb = calculateOrbit(PRESET_ORBITS.find(p => p.id === "meo-nav"));
  const walker = generateWalkerConstellation(meoOrb, { totalSats: 24, planes: 3, phasing: 1 }, 0, GROUND_STATIONS[0], 10);
  assert.equal(walker.stationDop.feasible, true);
  assert.ok(walker.stationDop.gdop > 1.0 && walker.stationDop.gdop < 5.0);
  assert.ok(walker.stationDop.pdop < walker.stationDop.gdop);

  const walkerCov = evaluateWalkerLatitudeCoverage(meoOrb, { totalSats: 24, planes: 3, phasing: 1 }, { minElevationDeg: 10, latStepDeg: 15 });
  assert.ok(Number.isFinite(walkerCov.globalMeanPdop) && walkerCov.globalMeanPdop < 4.0);

  const html = readFileSync("public/index.html", "utf8");
  assert.ok(html.includes('id="autoFrozenOrbitBtn"'));
  assert.ok(html.includes('id="lambertPlannerDetails"'));
  assert.ok(html.includes('id="profileModeSwitch"'));
});
