import { PRESET_ORBITS, GROUND_STATIONS, calculateOrbit } from "../public/orbit-engine.js";
import { LIVE_TLE_SATELLITES, BILINGUAL_SAT_KEYWORDS } from "../public/tle-catalog.js";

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
const MAX_SHARE_BYTES = 16 * 1024;
const KV_CATALOG_KEY = "catalog:v2";
const KV_CATALOG_TTL_SEC = 4 * 3600;
const KV_SHARE_TTL_SEC = 90 * 86400;
const SHARE_RATE_WINDOW_MS = 60 * 1000;
const MAX_SHARE_WRITES_PER_MIN = 15;

const CELESTRAK_GROUPS = ["stations", "visual", "weather", "beidou", "gnss", "amateur", "science"];

// Ephemeral fallback store for local dev / unit tests when ORBIT_KV is not injected
const memoryShareFallback = new Map();
const shareWriteRateMap = new Map();

function checkShareWriteRateLimit(request, maxPerMin = MAX_SHARE_WRITES_PER_MIN) {
  const clientIp =
    request.headers.get("cf-connecting-ip") ||
    (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "anonymous-edge";
  const now = Date.now();
  if (shareWriteRateMap.size > 1000) {
    for (const [k, stamps] of shareWriteRateMap.entries()) {
      if (!stamps.length || now - stamps[stamps.length - 1] > SHARE_RATE_WINDOW_MS) {
        shareWriteRateMap.delete(k);
      }
    }
  }
  const recent = (shareWriteRateMap.get(clientIp) || []).filter(ts => now - ts < SHARE_RATE_WINDOW_MS);
  if (recent.length >= maxPerMin) {
    const retryAfterSec = Math.max(1, Math.ceil((SHARE_RATE_WINDOW_MS - (now - recent[0])) / 1000));
    return { allowed: false, retryAfterSec };
  }
  recent.push(now);
  shareWriteRateMap.set(clientIp, recent);
  return { allowed: true, retryAfterSec: 0 };
}

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function generateShortId(len = 8) {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < len; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

/**
 * Parse raw multi-satellite 3-line TLE text from CelesTrak into compact catalog records.
 */
export function parseBulkTleFeed(rawText) {
  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);
  const items = [];
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i].startsWith("1 ") && lines[i + 1].startsWith("2 ")) {
      const line1 = lines[i];
      const line2 = lines[i + 1];
      const catnr = Number(line1.slice(2, 7).trim());
      if (!Number.isInteger(catnr) || catnr <= 0) continue;
      const prevLine = i > 0 && !lines[i - 1].startsWith("1 ") && !lines[i - 1].startsWith("2 ") ? lines[i - 1] : "";
      const name = prevLine || `NORAD ${catnr}`;
      const incDeg = Number(line2.slice(8, 16).trim()) || 0;
      const revPerDay = Number(line2.slice(52, 63).trim()) || 0;
      items.push({
        catnr,
        name,
        incDeg: Number(incDeg.toFixed(2)),
        revPerDay: Number(revPerDay.toFixed(2)),
        line1,
        line2
      });
      i += 1;
    }
  }
  return items;
}

function buildCuratedBaseMap() {
  const byCatnr = new Map();
  for (const s of LIVE_TLE_SATELLITES) {
    const incDeg = Number(s.line2.slice(8, 16).trim()) || 0;
    const revPerDay = Number(s.line2.slice(52, 63).trim()) || 0;
    byCatnr.set(s.catnr, {
      catnr: s.catnr,
      name: s.name,
      incDeg: Number(incDeg.toFixed(2)),
      revPerDay: Number(revPerDay.toFixed(2)),
      aliases: s.aliases || [],
      curated: true,
      line1: s.line1,
      line2: s.line2
    });
  }
  return byCatnr;
}

/**
 * Fetch & merge CelesTrak active GP groups into Cloudflare KV (`ORBIT_KV`).
 * Invoked automatically by Cron Trigger (`0 *\/4 * * *`) and lazily on cold KV miss.
 */
export async function refreshSatelliteCatalogKV(env, fetchImpl = fetch) {
  const merged = buildCuratedBaseMap();
  let upstreamGroupsOk = 0;

  const fetches = CELESTRAK_GROUPS.map(async group => {
    try {
      const url = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=TLE`;
      const resp = await fetchImpl(url, {
        headers: { "user-agent": "EarthOrbitLab/3.0 (+https://earth-orbit-lab.pages.dev)" },
        signal: AbortSignal.timeout(4000)
      });
      if (!resp.ok) return [];
      const text = await resp.text();
      const parsed = parseBulkTleFeed(text);
      if (parsed.length > 0) upstreamGroupsOk += 1;
      return parsed;
    } catch {
      return [];
    }
  });

  const groupResults = await Promise.all(fetches);
  for (const list of groupResults) {
    for (const sat of list) {
      const existing = merged.get(sat.catnr);
      if (existing) {
        // Keep bilingual curated display name & aliases while updating fresh TLE lines!
        existing.line1 = sat.line1;
        existing.line2 = sat.line2;
        existing.incDeg = sat.incDeg;
        existing.revPerDay = sat.revPerDay;
      } else if (merged.size < 3500) {
        merged.set(sat.catnr, sat);
      }
    }
  }

  const catalogPayload = {
    updatedAt: new Date().toISOString(),
    source: upstreamGroupsOk > 0 ? "celestrak-kv-merged" : "curated-fallback",
    count: merged.size,
    satellites: Array.from(merged.values())
  };

  if (env?.ORBIT_KV && upstreamGroupsOk > 0) {
    try {
      await env.ORBIT_KV.put(KV_CATALOG_KEY, JSON.stringify(catalogPayload), {
        expirationTtl: KV_CATALOG_TTL_SEC
      });
    } catch {
      // Ignore KV write quota/transient errors
    }
  }

  return catalogPayload;
}

async function getOrLoadCatalog(env, ctx) {
  if (env?.ORBIT_KV) {
    try {
      const cached = await env.ORBIT_KV.get(KV_CATALOG_KEY, "json");
      if (cached && Array.isArray(cached.satellites) && cached.satellites.length > 0) {
        return { ...cached, kvHit: true };
      }
    } catch {
      // Fall through to refresh
    }
  }

  // If no KV binding (e.g. unit test without network), avoid slow upstream calls unless KV is bound
  if (!env?.ORBIT_KV) {
    const base = Array.from(buildCuratedBaseMap().values());
    return {
      updatedAt: new Date().toISOString(),
      source: "curated-local",
      kvHit: false,
      count: base.length,
      satellites: base
    };
  }

  const fresh = await refreshSatelliteCatalogKV(env);
  if (ctx && typeof ctx.waitUntil === "function" && env?.ORBIT_KV) {
    // Already persisted inside refreshSatelliteCatalogKV
  }
  return { ...fresh, kvHit: false };
}

function expandSearchTokens(rawQuery) {
  const q = String(rawQuery || "").trim().toLowerCase();
  if (!q) return [];
  const tokens = new Set([q]);
  for (const [zhKey, mappedList] of Object.entries(BILINGUAL_SAT_KEYWORDS)) {
    if (q.includes(zhKey) || zhKey.includes(q)) {
      for (const m of mappedList) tokens.add(m.toLowerCase());
    }
  }
  return Array.from(tokens);
}

async function handleSatelliteSearchEndpoint(request, url, env, ctx) {
  const qRaw = (url.searchParams.get("q") || "").trim();
  const limit = Math.max(1, Math.min(40, Number(url.searchParams.get("limit")) || 20));
  const catalog = await getOrLoadCatalog(env, ctx);
  const sats = catalog.satellites || [];

  if (!qRaw) {
    return Response.json(
      {
        ok: true,
        source: catalog.source,
        kvHit: Boolean(catalog.kvHit),
        totalCatalogSize: sats.length,
        updatedAt: catalog.updatedAt,
        results: sats.slice(0, limit)
      },
      { headers: TLE_HTTP_HEADERS }
    );
  }

  const tokens = expandSearchTokens(qRaw);
  const qLower = qRaw.toLowerCase();
  const scored = [];

  for (const sat of sats) {
    const catStr = String(sat.catnr);
    const nameLower = sat.name.toLowerCase();
    const aliasText = Array.isArray(sat.aliases) ? sat.aliases.join(" ").toLowerCase() : "";

    let score = 0;
    if (catStr === qLower) score = 100;
    else if (catStr.startsWith(qLower)) score = 85;
    else if (nameLower.startsWith(qLower)) score = 80;
    else {
      for (const tok of tokens) {
        if (catStr === tok) score = Math.max(score, 95);
        else if (nameLower.includes(tok)) score = Math.max(score, sat.curated ? 76 : 65);
        else if (aliasText && aliasText.includes(tok)) score = Math.max(score, 78);
      }
    }

    if (score > 0) {
      scored.push({ score, sat });
    }
  }

  scored.sort((a, b) => b.score - a.score || (b.sat.curated ? 1 : 0) - (a.sat.curated ? 1 : 0) || a.sat.catnr - b.sat.catnr);

  return Response.json(
    {
      ok: true,
      query: qRaw,
      source: catalog.source,
      kvHit: Boolean(catalog.kvHit),
      totalCatalogSize: sats.length,
      count: Math.min(limit, scored.length),
      results: scored.slice(0, limit).map(item => item.sat)
    },
    { headers: TLE_HTTP_HEADERS }
  );
}

/**
 * Cloudflare KV Short-URL Engineering Snapshot (`POST /api/share` & `GET /api/share?id=<code>`)
 */
async function handleShareEndpoint(request, url, env) {
  if (request.method === "GET") {
    const id = (url.searchParams.get("id") || "").trim();
    if (!/^[A-Za-z0-9]{6,16}$/.test(id)) {
      return Response.json(
        { ok: false, error: "Invalid snapshot share ID" },
        { status: 400, headers: JSON_HEADERS }
      );
    }

    let record = null;
    if (env?.ORBIT_KV) {
      record = await env.ORBIT_KV.get(`share:${id}`, "json");
    }
    if (!record && memoryShareFallback.has(id)) {
      record = memoryShareFallback.get(id);
    }

    if (!record || !record.snapshot) {
      return Response.json(
        { ok: false, error: "分享短链不存在或已过期" },
        { status: 404, headers: JSON_HEADERS }
      );
    }

    return Response.json(
      {
        ok: true,
        id,
        createdAt: record.createdAt,
        snapshot: record.snapshot
      },
      { headers: JSON_HEADERS }
    );
  }

  if (request.method === "POST") {
    const rate = checkShareWriteRateLimit(request);
    if (!rate.allowed) {
      return Response.json(
        {
          ok: false,
          error: `短链创建过于频繁，请 ${rate.retryAfterSec} 秒后再试`,
          retryAfterSec: rate.retryAfterSec
        },
        {
          status: 429,
          headers: { ...JSON_HEADERS, "retry-after": String(rate.retryAfterSec) }
        }
      );
    }
    try {
      const body = await readBoundedJson(request, MAX_SHARE_BYTES);
      const snapshot = body?.snapshot && typeof body.snapshot === "object" ? body.snapshot : body;
      if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
        return Response.json(
          { ok: false, error: "Invalid snapshot object" },
          { status: 400, headers: JSON_HEADERS }
        );
      }

      const id = generateShortId(8);
      const record = {
        id,
        createdAt: new Date().toISOString(),
        snapshot
      };

      let persistedIn = "memory-ephemeral";
      if (env?.ORBIT_KV) {
        await env.ORBIT_KV.put(`share:${id}`, JSON.stringify(record), {
          expirationTtl: KV_SHARE_TTL_SEC
        });
        persistedIn = "cloudflare-kv";
      } else {
        if (memoryShareFallback.size >= 200) {
          const oldestKey = memoryShareFallback.keys().next().value;
          memoryShareFallback.delete(oldestKey);
        }
        memoryShareFallback.set(id, record);
      }

      return Response.json(
        {
          ok: true,
          id,
          shortUrl: `${url.origin}/?s=${id}`,
          persistedIn,
          ttlDays: 90
        },
        { status: 201, headers: JSON_HEADERS }
      );
    } catch (err) {
      return Response.json(
        { ok: false, error: err?.message || "Failed to store snapshot" },
        { status: err?.status || 400, headers: JSON_HEADERS }
      );
    }
  }

  return Response.json({ ok: false, error: "Method not allowed" }, { status: 405, headers: JSON_HEADERS });
}

/**
 * Dynamic 1200x630 Edge SVG OpenGraph Social Preview Card (`GET /api/og`)
 */
function handleOgCardEndpoint(url) {
  const hp = Math.max(80, Math.min(400000, Number(url.searchParams.get("hp")) || 408));
  const ha = Math.max(hp, Math.min(400000, Number(url.searchParams.get("ha")) || 418));
  const inc = Math.max(0, Math.min(180, Number(url.searchParams.get("inc")) || 51.64));
  const title = (url.searchParams.get("name") || "地球卫星轨道计算与测控可视化平台").slice(0, 40);

  const calc = calculateOrbit({
    mode: "altitudes",
    perigeeAltKm: hp,
    apogeeAltKm: ha,
    inclinationDeg: inc
  });

  const periodMin = calc.kinematics.periodMin.toFixed(2);
  const vp = calc.kinematics.vPerigeeKmS.toFixed(2);
  const raanDot = calc.perturbations.nodalPrecessionDegPerDay.toFixed(3);
  const rx = Math.min(230, Math.max(135, 125 + Math.log10(1 + ha / 500) * 48));
  const ry = Math.max(58, rx * (1 - Math.min(0.68, calc.elements.eccentricity * 0.75)) * 0.56);
  const tilt = -Math.min(58, Math.max(12, inc * 0.55));

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#061229"/>
      <stop offset="55%" stop-color="#040917"/>
      <stop offset="100%" stop-color="#09152e"/>
    </linearGradient>
    <radialGradient id="earth" cx="38%" cy="35%" r="65%">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="52%" stop-color="#1d4ed8"/>
      <stop offset="100%" stop-color="#06102b"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <g stroke="rgba(56,189,248,0.08)" stroke-width="1">
    <line x1="0" y1="126" x2="1200" y2="126"/>
    <line x1="0" y1="252" x2="1200" y2="252"/>
    <line x1="0" y1="378" x2="1200" y2="378"/>
    <line x1="0" y1="504" x2="1200" y2="504"/>
    <line x1="240" y1="0" x2="240" y2="630"/>
    <line x1="480" y1="0" x2="480" y2="630"/>
    <line x1="720" y1="0" x2="720" y2="630"/>
    <line x1="960" y1="0" x2="960" y2="630"/>
  </g>
  <!-- 3D Earth & Orbit Illustration -->
  <g transform="translate(885, 315)">
    <circle r="112" fill="rgba(56,189,248,0.12)"/>
    <circle r="96" fill="url(#earth)" stroke="#38bdf8" stroke-width="2"/>
    <ellipse rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" transform="rotate(${tilt.toFixed(1)})" fill="none" stroke="#c084fc" stroke-width="4"/>
    <g transform="rotate(${tilt.toFixed(1)})">
      <circle cx="${rx.toFixed(1)}" cy="0" r="10" fill="#facc15"/>
      <circle cx="${(-rx).toFixed(1)}" cy="0" r="6" fill="#34d399"/>
    </g>
  </g>
  <!-- Telemetry Copy -->
  <rect x="64" y="62" width="218" height="36" rx="18" fill="rgba(56,189,248,0.15)" stroke="#38bdf8"/>
  <text x="173" y="85" text-anchor="middle" fill="#7dd3fc" font-family="monospace" font-size="16" font-weight="bold">EARTH ORBIT LAB v5.0</text>
  <text x="64" y="158" fill="#f8fafc" font-family="sans-serif" font-size="42" font-weight="bold">${escapeXml(title)}</text>
  <text x="64" y="204" fill="#94a3b8" font-family="sans-serif" font-size="22">WebGL 日夜地球 · 全链路 SGP4 · 脉冲/电推异面机动 · Cloudflare KV</text>
  <!-- KPI Cards -->
  <g transform="translate(64, 260)">
    <rect width="260" height="110" rx="14" fill="rgba(15,26,50,0.86)" stroke="rgba(94,142,212,0.35)"/>
    <text x="22" y="36" fill="#8ca3c7" font-family="sans-serif" font-size="17">近/远地点高度</text>
    <text x="22" y="80" fill="#38bdf8" font-family="monospace" font-size="28" font-weight="bold">${Math.round(hp)} × ${Math.round(ha)} km</text>
  </g>
  <g transform="translate(346, 260)">
    <rect width="240" height="110" rx="14" fill="rgba(15,26,50,0.86)" stroke="rgba(94,142,212,0.35)"/>
    <text x="22" y="36" fill="#8ca3c7" font-family="sans-serif" font-size="17">轨道周期 T</text>
    <text x="22" y="80" fill="#facc15" font-family="monospace" font-size="28" font-weight="bold">${periodMin} min</text>
  </g>
  <g transform="translate(64, 392)">
    <rect width="260" height="110" rx="14" fill="rgba(15,26,50,0.86)" stroke="rgba(94,142,212,0.35)"/>
    <text x="22" y="36" fill="#8ca3c7" font-family="sans-serif" font-size="17">轨道倾角 / 速度</text>
    <text x="22" y="80" fill="#34d399" font-family="monospace" font-size="26" font-weight="bold">${inc.toFixed(2)}° · ${vp} km/s</text>
  </g>
  <g transform="translate(346, 392)">
    <rect width="240" height="110" rx="14" fill="rgba(15,26,50,0.86)" stroke="rgba(94,142,212,0.35)"/>
    <text x="22" y="36" fill="#8ca3c7" font-family="sans-serif" font-size="17">J₂ 升交点进动率</text>
    <text x="22" y="80" fill="#c084fc" font-family="monospace" font-size="26" font-weight="bold">${raanDot} °/d</text>
  </g>
  <text x="64" y="568" fill="#64748b" font-family="monospace" font-size="17">earth-orbit-lab.pages.dev · Powered by Cloudflare Pages, Workers &amp; KV</text>
</svg>`;

  return new Response(svg, {
    status: 200,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=3600",
      "x-content-type-options": "nosniff",
      "access-control-allow-origin": "*"
    }
  });
}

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
 * Fetch live TLE from CelesTrak GP API with Cloudflare Edge Cache (2h TTL) + KV Catalog + resilient fallback.
 */
async function handleTleEndpoint(request, url, env, ctx) {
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

  // Also check KV catalog if already populated
  if (env?.ORBIT_KV) {
    try {
      const kvCat = await env.ORBIT_KV.get(KV_CATALOG_KEY, "json");
      const kvHitSat = kvCat?.satellites?.find(s => s.catnr === catnr);
      if (kvHitSat && kvCharValid(kvHitSat)) {
        return Response.json(
          {
            ok: true,
            source: "celestrak-live",
            cacheHit: true,
            kvCatalogHit: true,
            catnr,
            name: kvHitSat.name,
            line1: kvHitSat.line1,
            line2: kvHitSat.line2,
            fetchedAt: kvCat.updatedAt,
            colo: request.cf?.colo || "EDGE"
          },
          { headers: TLE_HTTP_HEADERS }
        );
      }
    } catch {
      // Ignore KV lookup errors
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

function kvCharValid(sat) {
  return typeof sat.line1 === "string" && sat.line1.startsWith("1 ") && typeof sat.line2 === "string" && sat.line2.startsWith("2 ");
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
        version: "5.0.0",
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
          title: "Earth Orbit Lab v5.0 Edge Astrodynamics & KV API",
          version: "5.0.0",
          description:
            "WGS-84 Keplerian/J2 orbital mechanics, Edelbaum electric spiral & impulsive Hohmann maneuvers, atmospheric drag, KV-backed CelesTrak global satellite search, engineering short-link snapshots, and dynamic SVG OG cards."
        },
        paths: {
          "/api/health": { get: { summary: "Edge node health & ORBIT_KV binding status" } },
          "/api/presets": { get: { summary: "Classical orbit presets and Chinese tracking stations" } },
          "/api/tle": { get: { summary: "Fetch live or cached NORAD 2-line element set by catnr" } },
          "/api/satellites": { get: { summary: "Bilingual fuzzy search across KV-cached CelesTrak active satellites" } },
          "/api/share": {
            get: { summary: "Load a saved engineering mission snapshot by short ID" },
            post: { summary: "Persist full mission state (TLE, multi-sat, custom station) in Cloudflare KV" }
          },
          "/api/og": { get: { summary: "Dynamic 1200x630 Edge SVG social preview card" } },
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
    return handleTleEndpoint(request, url, env, ctx);
  }

  if (url.pathname === "/api/satellites" && request.method === "GET") {
    return handleSatelliteSearchEndpoint(request, url, env, ctx);
  }

  if (url.pathname === "/api/share") {
    return handleShareEndpoint(request, url, env);
  }

  if (url.pathname === "/api/og" && request.method === "GET") {
    return handleOgCardEndpoint(url);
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
