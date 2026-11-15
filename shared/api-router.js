import { PRESET_ORBITS, GROUND_STATIONS, calculateOrbit } from "../public/orbit-engine.js";
import { LIVE_TLE_SATELLITES } from "../public/tle-catalog.js";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type"
};

const TLE_HTTP_HEADERS = {
  ...JSON_HEADERS,
  "cache-control": "public, max-age=600, stale-while-revalidate=3600"
};

const MAX_POST_BODY_BYTES = 32 * 1024;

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
 * Fetch live TLE from CelesTrak GP API with Cloudflare Edge Cache (2h TTL) + Browser SWR + resilient fallback.
 */
async function handleTleEndpoint(request, url, ctx) {
  const catnrParam = url.searchParams.get("catnr");
  if (!catnrParam) {
    return Response.json(
      {
        ok: true,
        count: LIVE_TLE_SATELLITES.length,
        satellites: LIVE_TLE_SATELLITES
      },
      { headers: TLE_HTTP_HEADERS }
    );
  }

  const catnr = Number(catnrParam);
  if (!Number.isInteger(catnr) || catnr < 1 || catnr > 999999) {
    return Response.json(
      { ok: false, error: "Invalid NORAD catalog number (catnr)" },
      { status: 400, headers: JSON_HEADERS }
    );
  }

  const edgeCache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request(`https://tle-cache.earth-orbit-lab.internal/catnr/${catnr}`, {
    method: "GET"
  });

  if (edgeCache) {
    try {
      const cachedResp = await edgeCache.match(cacheKey);
      if (cachedResp) {
        const cachedData = await cachedResp.json();
        return Response.json(
          { ...cachedData, cacheHit: true, colo: request.cf?.colo || "EDGE" },
          { headers: TLE_HTTP_HEADERS }
        );
      }
    } catch {
      // Ignore cache lookup errors in local/non-worker runtimes
    }
  }

  const fallbackEntry = LIVE_TLE_SATELLITES.find(s => s.catnr === catnr);
  const upstreamUrl = `https://celestrak.org/NORAD/elements/gp.php?CATNR=${catnr}&FORMAT=TLE`;

  try {
    const resp = await fetch(upstreamUrl, {
      headers: {
        "user-agent": "EarthOrbitLab/3.0 (+https://earth-orbit-lab.pages.dev)"
      },
      signal: AbortSignal.timeout(3500)
    });

    if (resp.ok) {
      const text = (await resp.text()).trim();
      const lines = text
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(Boolean);
      const l1Idx = lines.findIndex(l => l.startsWith("1 "));
      if (l1Idx !== -1 && lines[l1Idx + 1]?.startsWith("2 ")) {
        const payload = {
          ok: true,
          source: "celestrak-live",
          cacheHit: false,
          catnr,
          name: l1Idx > 0 ? lines[l1Idx - 1] : fallbackEntry?.name || `NORAD ${catnr}`,
          line1: lines[l1Idx],
          line2: lines[l1Idx + 1],
          fetchedAt: new Date().toISOString(),
          colo: request.cf?.colo || "EDGE"
        };

        if (edgeCache) {
          const cacheable = new Response(JSON.stringify(payload), {
            headers: {
              "content-type": "application/json; charset=utf-8",
              "cache-control": "public, max-age=7200"
            }
          });
          const putPromise = edgeCache.put(cacheKey, cacheable);
          if (ctx && typeof ctx.waitUntil === "function") {
            ctx.waitUntil(putPromise);
          } else {
            await putPromise.catch(() => {});
          }
        }

        return Response.json(payload, { headers: TLE_HTTP_HEADERS });
      }
    }
  } catch {
    // Fall through to curated fallback TLE when upstream is unreachable or rate-limited
  }

  if (fallbackEntry) {
    return Response.json(
      {
        ok: true,
        source: "curated-reference-tle",
        cacheHit: false,
        catnr,
        name: fallbackEntry.name,
        line1: fallbackEntry.line1,
        line2: fallbackEntry.line2,
        fetchedAt: new Date().toISOString(),
        colo: request.cf?.colo || "EDGE"
      },
      { headers: TLE_HTTP_HEADERS }
    );
  }

  return Response.json(
    { ok: false, error: `未能从 CelesTrak 获取 NORAD ${catnr} 星历，请直接粘贴两行 TLE 文本解算` },
    { status: 502, headers: JSON_HEADERS }
  );
}

/**
 * Safe bounded JSON body parser preventing oversize payload DoS
 */
export async function readBoundedJson(request, maxBytes = MAX_POST_BODY_BYTES) {
  const lenHeader = Number(request.headers.get("content-length") || 0);
  if (lenHeader > maxBytes) {
    const err = new Error(`Payload exceeds ${maxBytes} bytes limit`);
    err.status = 413;
    throw err;
  }
  const rawText = await request.text();
  if (rawText.length > maxBytes) {
    const err = new Error(`Payload exceeds ${maxBytes} bytes limit`);
    err.status = 413;
    throw err;
  }
  return JSON.parse(rawText);
}

/**
 * Shared Edge API request handler for both Cloudflare Workers and Pages Functions.
 */
export async function handleApiRequest(request, { platform = "Cloudflare Edge", env = null, ctx = null } = {}) {
  const url = new URL(request.url);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: JSON_HEADERS });
  }

  if (url.pathname === "/api/health") {
    return Response.json(
      {
        ok: true,
        version: "3.0.0",
        service: "earth-orbit-lab",
        platform,
        kvBound: Boolean(env?.ORBIT_KV),
        colo: request.cf?.colo || "EDGE",
        country: request.cf?.country || "GLOBAL",
        timestamp: new Date().toISOString()
      },
      { headers: JSON_HEADERS }
    );
  }

  if (url.pathname === "/api/openapi.json" && request.method === "GET") {
    return Response.json(
      {
        openapi: "3.1.0",
        info: {
          title: "Earth Orbit Lab Edge Astrodynamics API",
          version: "3.0.0",
          description: "WGS-84 Keplerian/J2 orbital mechanics, Edelbaum electric spiral & impulsive Hohmann maneuvers, atmospheric drag, and CelesTrak TLE proxy."
        },
        paths: {
          "/api/health": { get: { summary: "Edge node health & binding check" } },
          "/api/presets": { get: { summary: "Classical orbit presets and Chinese tracking stations" } },
          "/api/tle": { get: { summary: "Fetch live or cached NORAD 2-line element set by catnr" } },
          "/api/calculate": {
            get: { summary: "Calculate full orbital state, drag & maneuver budget via query params" },
            post: { summary: "Calculate full orbital state, drag & maneuver budget via JSON body" }
          }
        }
      },
      { headers: TLE_HTTP_HEADERS }
    );
  }

  if (url.pathname === "/api/presets" && request.method === "GET") {
    return Response.json(
      {
        ok: true,
        count: PRESET_ORBITS.length,
        presets: PRESET_ORBITS,
        groundStations: GROUND_STATIONS
      },
      { headers: TLE_HTTP_HEADERS }
    );
  }

  if (url.pathname === "/api/tle" && request.method === "GET") {
    return handleTleEndpoint(request, url, ctx);
  }

  if (url.pathname === "/api/calculate") {
    try {
      let params = {};
      if (request.method === "POST") {
        params = await readBoundedJson(request);
      } else if (request.method === "GET") {
        for (const [k, v] of url.searchParams.entries()) {
          params[k] = k === "mode" || k === "propulsionMode" ? v : Number(v);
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
      const status = err?.status || 400;
      return Response.json(
        { ok: false, error: err?.message || "Invalid orbital parameters" },
        { status, headers: JSON_HEADERS }
      );
    }
  }

  return Response.json(
    { ok: false, error: "API route not found" },
    { status: 404, headers: JSON_HEADERS }
  );
}
