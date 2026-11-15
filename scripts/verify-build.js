import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as esbuild from "esbuild";
import { feature } from "topojson-client";
import { PRESET_ORBITS, calculateOrbit } from "../public/orbit-engine.js";
import { LIVE_TLE_SATELLITES } from "../public/tle-catalog.js";

mkdirSync("public/vendor", { recursive: true });

// 1) Bundle SGP4 pure-JS propagator
await esbuild.build({
  entryPoints: ["scripts/vendor-entries/satellite-sgp4-entry.js"],
  outfile: "public/vendor/satellite-sgp4.js",
  bundle: true,
  minify: true,
  format: "esm",
  target: ["es2022"]
});

// 2) Bundle Three.js + OrbitControls
await esbuild.build({
  entryPoints: ["scripts/vendor-entries/three-entry.js"],
  outfile: "public/vendor/three-core.js",
  bundle: true,
  minify: true,
  format: "esm",
  target: ["es2022"]
});

// 3) Compile Natural Earth 110m land polygons into compact ESM module
const landTopo = JSON.parse(readFileSync("node_modules/world-atlas/land-110m.json", "utf8"));
const landGeo = feature(landTopo, landTopo.objects.land);
const rings = [];
const pushCoords = polyCoords => {
  for (const ring of polyCoords) {
    if (ring.length < 4) continue;
    const quantized = ring.map(([lon, lat]) => [
      Math.round(lon * 10) / 10,
      Math.round(lat * 10) / 10
    ]);
    rings.push(quantized);
  }
};
for (const geom of landGeo.features ? landGeo.features.map(f => f.geometry) : [landGeo.geometry || landGeo]) {
  if (geom.type === "Polygon") {
    pushCoords(geom.coordinates);
  } else if (geom.type === "MultiPolygon") {
    for (const poly of geom.coordinates) pushCoords(poly);
  }
}
writeFileSync(
  "public/vendor/world-land.js",
  `// Auto-generated from Natural Earth 110m (public domain)\nexport const WORLD_LAND_RINGS = ${JSON.stringify(rings)};\n`,
  "utf8"
);

const requiredFiles = [
  "public/index.html",
  "public/styles.css",
  "public/app.js",
  "public/orbit-engine.js",
  "public/tle-catalog.js",
  "public/tle-propagator.js",
  "public/scene3d-webgl.js",
  "public/vendor/satellite-sgp4.js",
  "public/vendor/three-core.js",
  "public/vendor/world-land.js",
  "public/favicon.svg",
  "shared/api-router.js",
  "src/worker.js",
  "functions/api/[[route]].js",
  "wrangler.jsonc"
];

for (const file of requiredFiles) {
  if (!existsSync(file)) {
    throw new Error(`Missing required file: ${file}`);
  }
}

for (const preset of PRESET_ORBITS) {
  const res = calculateOrbit(preset);
  if (!Number.isFinite(res.kinematics.periodMin) || res.kinematics.periodMin <= 0) {
    throw new Error(`Invalid orbital period for preset ${preset.id}`);
  }
}

const { propagateTLEToState } = await import("../public/tle-propagator.js");
for (const sat of LIVE_TLE_SATELLITES) {
  const state = propagateTLEToState(`${sat.name}\n${sat.line1}\n${sat.line2}`, new Date());
  if (!Number.isFinite(state.elements.semiMajorAxisKm)) {
    throw new Error(`Failed SGP4 propagation for catalog satellite ${sat.id}`);
  }
}

const geo = calculateOrbit(PRESET_ORBITS.find(p => p.id === "geo"));
console.log(
  `[verify-build] Built SGP4 + Three.js + ${rings.length} Natural Earth coastline rings. GEO period = ${geo.kinematics.periodMin.toFixed(2)} min.`
);
