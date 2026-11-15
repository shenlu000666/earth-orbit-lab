import { PRESET_ORBITS, calculateOrbit } from "../../public/orbit-engine.js";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);

  if (url.pathname === "/api/health") {
    return Response.json(
      {
        ok: true,
        service: "earth-orbit-lab",
        platform: "Cloudflare Pages Functions + Git Integration",
        colo: request.cf?.colo || "EDGE",
        country: request.cf?.country || "GLOBAL",
        timestamp: new Date().toISOString()
      },
      { headers: JSON_HEADERS }
    );
  }

  if (url.pathname === "/api/presets" && request.method === "GET") {
    return Response.json(
      { ok: true, count: PRESET_ORBITS.length, presets: PRESET_ORBITS },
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
        return Response.json({ ok: false, error: "Method not allowed" }, { status: 405, headers: JSON_HEADERS });
      }
      const result = calculateOrbit(params);
      return Response.json({ ok: true, colo: request.cf?.colo || "EDGE", result }, { headers: JSON_HEADERS });
    } catch {
      return Response.json({ ok: false, error: "Invalid orbital parameters" }, { status: 400, headers: JSON_HEADERS });
    }
  }

  return Response.json({ ok: false, error: "API route not found" }, { status: 404, headers: JSON_HEADERS });
}
