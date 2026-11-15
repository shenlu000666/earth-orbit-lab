import { existsSync } from "node:fs";
import { PRESET_ORBITS, calculateOrbit } from "../public/orbit-engine.js";

const requiredFiles = [
  "public/index.html",
  "public/styles.css",
  "public/app.js",
  "public/orbit-engine.js",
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

const geo = calculateOrbit(PRESET_ORBITS.find(p => p.id === "geo"));
console.log(
  `[verify-build] Verified ${PRESET_ORBITS.length} presets & shared Edge API router. GEO period = ${geo.kinematics.periodMin.toFixed(2)} min.`
);
