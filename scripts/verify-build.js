import { rmSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import * as esbuild from "esbuild";
import { feature } from "topojson-client";
import { PRESET_ORBITS, calculateOrbit } from "../public/orbit-engine.js";
import { LIVE_TLE_SATELLITES } from "../public/tle-catalog.js";

mkdirSync("public/vendor", { recursive: true });
if (existsSync("public/dist")) {
  rmSync("public/dist", { recursive: true, force: true });
}
mkdirSync("public/dist", { recursive: true });

// 1) Bundle SGP4 pure-JS propagator (used by both Node tests & browser app)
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

// 4) Build code-split, minified frontend + Web Worker bundles with shared ESM chunks!
await esbuild.build({
  entryPoints: ["public/app.js", "public/orbit-worker.js"],
  outdir: "public/dist",
  bundle: true,
  splitting: true,
  minify: true,
  format: "esm",
  target: ["es2022"],
  entryNames: "[name]",
  chunkNames: "chunks/[name]-[hash]"
});

const requiredFiles = [
  "public/index.html",
  "public/styles.css",
  "public/_headers",
  "public/fonts/space-grotesk-latin.woff2",
  "public/fonts/jetbrains-mono-latin.woff2",
  "public/modules/icons.js",
  "public/modules/cards-config.js",
  "public/modules/url-snapshot.js",
  "public/modules/worker-client.js",
  "public/modules/astrodynamics-v10.js",
  "public/app.js",
  "public/orbit-worker.js",
  "public/dist/app.js",
  "public/dist/orbit-worker.js",
  "public/orbit-engine.js",
  "public/tle-catalog.js",
  "public/tle-propagator.js",
  "public/scene3d-webgl.js",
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
  const st = propagateTLEToState(`${sat.name}\n${sat.line1}\n${sat.line2}`, new Date());
  if (!Number.isFinite(st.meanElements.semiMajorAxisKm)) {
    throw new Error(`Failed SGP4 propagation for catalog satellite ${sat.id}`);
  }
}

const appEntryBytes = statSync("public/dist/app.js").size;
const chunkCount = existsSync("public/dist/chunks") ? readdirSync("public/dist/chunks").length : 0;
const geo = calculateOrbit(PRESET_ORBITS.find(p => p.id === "geo"));
console.log(
  `[verify-build] Code-split entry app.js = ${(appEntryBytes / 1024).toFixed(1)} KB (+ ${chunkCount} immutable chunks), ${rings.length} coastlines. GEO T = ${geo.kinematics.periodMin.toFixed(2)} min.`
);
