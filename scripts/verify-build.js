import { existsSync, mkdirSync } from "node:fs";
import * as esbuild from "esbuild";
import { PRESET_ORBITS, calculateOrbit } from "../public/orbit-engine.js";
import { LIVE_TLE_SATELLITES } from "../public/tle-catalog.js";

mkdirSync("public/vendor", { recursive: true });

await esbuild.build({
  entryPoints: ["scripts/vendor-entries/satellite-sgp4-entry.js"],
  outfile: "public/vendor/satellite-sgp4.js",
  bundle: true,
  minify: true,
  format: "esm",
  target: ["es2022"]
});

const requiredFiles = [
  "public/index.html",
  "public/styles.css",
  "public/app.js",
  "public/orbit-engine.js",
  "public/tle-catalog.js",
  "public/tle-propagator.js",
  "public/vendor/satellite-sgp4.js",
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
  `[verify-build] Bundled SGP4 vendor, verified ${PRESET_ORBITS.length} presets & ${LIVE_TLE_SATELLITES.length} TLE spacecraft. GEO period = ${geo.kinematics.periodMin.toFixed(2)} min.`
);
