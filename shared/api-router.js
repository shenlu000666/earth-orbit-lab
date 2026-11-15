import { PRESET_ORBITS, calculateOrbit } from "../public/orbit-engine.js";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type"
};

/**
 * Validate raw orbital request parameters and collect human-readable boundary warnings.
 */
export function validateCalculateParams(params) {
  const warnings = [];
  if (!params || typeof params !== "object" || Array.isArray(params)) {
    throw new Error("Request body must be a JSON object");
  }

  const mode = params.mode === "kepler" ? "kepler" : "altitudes";
  if (mode === "kepler") {
    if (params.eccentricity !== undefined) {
      const e = Number(params.eccentricity);
      if (!Number.isFinite(e)) throw new Error("eccentricity must be a finite number");
      if (e < 0 || e >= 0.98) {
        warnings.push("偏心率超出闭合椭圆常规范围 [0, 0.95]，已自动截断保护");
      }
    }
    if (params.semiMajorAxisKm !== undefined) {
      const a = Number(params.semiMajorAxisKm);
      if (!Number.isFinite(a)) throw new Error("semiMajorAxisKm must be a finite number");
      if (a < 6478.137) {
        warnings.push("半长轴低于大气再入安全高度，已修正至 ≥ 6478.1 km");
      }
    }
  } else {
    for (const key of ["perigeeAltKm", "apogeeAltKm"]) {
      if (params[key] !== undefined) {
        const h = Number(params[key]);
        if (!Number.isFinite(h)) throw new Error(`${key} must be a finite number`);
        if (h < 80) {
          warnings.push(`${key} 低于卡门线/稠密大气层 (80 km)，已自动抬升保护`);
        }
      }
    }
    if (
      params.perigeeAltKm !== undefined &&
      params.apogeeAltKm !== undefined &&
      Number(params.perigeeAltKm) > Number(params.apogeeAltKm)
    ) {
      warnings.push("输入的近地点高度大于远地点高度，已自动交换近/远地点");
    }
  }

  return warnings;
}

/**
 * Shared Edge API request handler for both Cloudflare Workers and Pages Functions.
 */
export async function handleApiRequest(request, { platform = "Cloudflare Edge" } = {}) {
  const url = new URL(request.url);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: JSON_HEADERS });
  }

  if (url.pathname === "/api/health") {
    return Response.json(
      {
        ok: true,
        service: "earth-orbit-lab",
        platform,
        colo: request.cf?.colo || "EDGE",
        country: request.cf?.country || "GLOBAL",
        timestamp: new Date().toISOString()
      },
      { headers: JSON_HEADERS }
    );
  }

  if (url.pathname === "/api/presets" && request.method === "GET") {
    return Response.json(
      {
        ok: true,
        count: PRESET_ORBITS.length,
        presets: PRESET_ORBITS
      },
      { headers: JSON_HEADERS }
    );
  }

  if (url.pathname === "/api/calculate") {
    try {
      let params = {};
      if (request.method === "POST") {
        params = await request.json();
      } else if (request.method === "GET") {
        for (const [k, v] of url.searchParams.entries()) {
          params[k] = k === "mode" ? v : Number(v);
        }
      } else {
        return Response.json(
          { ok: false, error: "Method not allowed" },
          { status: 405, headers: JSON_HEADERS }
        );
      }

      const warnings = validateCalculateParams(params);
      const result = calculateOrbit(params);
      return Response.json(
        {
          ok: true,
          colo: request.cf?.colo || "EDGE",
          warnings,
          result
        },
        { headers: JSON_HEADERS }
      );
    } catch (err) {
      console.error(JSON.stringify({ event: "calculate_error", message: String(err?.message || err) }));
      return Response.json(
        { ok: false, error: err?.message || "Invalid orbital parameters" },
        { status: 400, headers: JSON_HEADERS }
      );
    }
  }

  return Response.json(
    { ok: false, error: "API route not found" },
    { status: 404, headers: JSON_HEADERS }
  );
}
