import { PRESET_ORBITS, GROUND_STATIONS, calculateOrbit } from "../public/orbit-engine.js";
import { LIVE_TLE_SATELLITES, BILINGUAL_SAT_KEYWORDS } from "../public/tle-catalog.js";
import { scanTLEConjunction24h } from "../public/tle-propagator.js";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, if-none-match"
};

const TLE_HTTP_HEADERS = {
  ...JSON_HEADERS,
  "cache-control": "public, max-age=600, stale-while-revalidate=3600"
};

const IMMUTABLE_SHARE_HEADERS = {
  ...JSON_HEADERS,
  "cache-control": "public, max-age=86400, immutable"
};

const MAX_POST_BODY_BYTES = 32 * 1024;
const MAX_SHARE_BYTES = 16 * 1024;
const KV_CATALOG_KEY = "catalog:v2";
const KV_CATALOG_TTL_SEC = 4 * 3600;
const KV_SHARE_TTL_SEC = 90 * 86400;
const HOT_CACHE_FRESH_MS = 5 * 60 * 1000;
const HOT_CACHE_SWR_MS = 4 * 3600 * 1000;
const SHARE_RATE_WINDOW_MS = 60 * 1000;
const MAX_SHARE_WRITES_PER_MIN = 15;
const BASE62_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

const CELESTRAK_GROUPS = ["stations", "visual", "weather", "beidou", "gnss", "amateur", "science"];

// Ephemeral fallback store & two-tier in-isolate hot catalog index
const memoryShareFallback = new Map();
const shareWriteRateMap = new Map();
let isolateCatalogSlot = null;
let swrRefreshInFlight = false;

/**
 * Privacy-safe structured JSON operational log (strictly zero client IP / PII)
 */
function logEdgeEvent(event, fields = {}) {
  if (typeof process !== "undefined" && process.env?.NODE_TEST_CONTEXT) return;
  try {
    console.log(
      JSON.stringify({
        service: "earth-orbit-lab",
        version: "7.0.0",
        event,
        ts: new Date().toISOString(),
        ...fields
      })
    );
  } catch {
    // Ignore logging serialization errors
  }
}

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

/**
 * Sanitize snapshot payload against prototype pollution, deep nesting, or oversized strings
 */
export function sanitizeShareSnapshot(value, depth = 0) {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") return value.length > 4096 ? value.slice(0, 4096) : value;
  if (depth > 4) return undefined;

  if (Array.isArray(value)) {
    const out = [];
    const maxLen = Math.min(value.length, 32);
    for (let i = 0; i < maxLen; i++) {
      const cleaned = sanitizeShareSnapshot(value[i], depth + 1);
      if (cleaned !== undefined) out.push(cleaned);
    }
    return out;
  }

  if (typeof value === "object") {
    const out = {};
    const keys = Object.keys(value).slice(0, 48);
    for (const k of keys) {
      if (k === "__proto__" || k === "constructor" || k === "prototype" || k.length > 64) continue;
      const cleaned = sanitizeShareSnapshot(value[k], depth + 1);
      if (cleaned !== undefined) out[k] = cleaned;
    }
    return out;
  }

  return undefined;
}

function canonicalJsonStringify(val) {
  if (val === null || typeof val !== "object") return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(canonicalJsonStringify).join(",")}]`;
  const keys = Object.keys(val).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJsonStringify(val[k])}`).join(",")}}`;
}

/**
 * Deterministic 8-char Base62 SHA-256 content-addressed snapshot ID (idempotent deduplication)
 */
async function computeDeterministicShareId(sanitizedSnapshot, len = 8) {
  const canonical = canonicalJsonStringify(sanitizedSnapshot);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical)));
  let out = "";
  for (let i = 0; i < len; i++) {
    const combined = ((digest[i * 2] << 8) | digest[i * 2 + 1]) % BASE62_ALPHABET.length;
    out += BASE62_ALPHABET[combined];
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
 * Build O(1) NORAD Map + pre-lowercased search tokens once per isolate refresh
 */
function buildIndexedCatalog(catalogPayload, kvRef = null) {
  const satellites = catalogPayload.satellites || [];
  const byCatnr = new Map();
  const searchEntries = new Array(satellites.length);

  for (let i = 0; i < satellites.length; i++) {
    const sat = satellites[i];
    byCatnr.set(sat.catnr, sat);
    searchEntries[i] = {
      sat,
      catStr: String(sat.catnr),
      nameLower: sat.name.toLowerCase(),
      aliasLower: Array.isArray(sat.aliases) && sat.aliases.length ? sat.aliases.join(" ").toLowerCase() : ""
    };
  }

  const isPlainMock = Boolean(kvRef && Object.getPrototypeOf(kvRef) === Object.prototype);
  const stamp = String(catalogPayload.updatedAt || "").replace(/[^0-9A-Za-z]/g, "").slice(-14);
  return {
    kvRef,
    isPlainMock,
    loadedAtMs: Date.now(),
    etagBase: `${satellites.length}-${stamp}`,
    payload: catalogPayload,
    byCatnr,
    searchEntries
  };
}

function matchesIsolateSlot(slot, kvBinding) {
  if (!slot || !kvBinding) return false;
  const incomingIsMock = Object.getPrototypeOf(kvBinding) === Object.prototype;
  if (incomingIsMock || slot.isPlainMock) {
    return slot.kvRef === kvBinding;
  }
  return true;
}

/**
 * Fetch & merge CelesTrak active GP groups into Cloudflare KV (`ORBIT_KV`) + warm isolate index.
 * Invoked automatically by Cron Trigger (`0 *\/4 * * *`) and lazily via SWR / cold KV miss.
 */
export async function refreshSatelliteCatalogKV(env, fetchImpl = fetch) {
  const t0 = Date.now();
  const merged = buildCuratedBaseMap();
  let upstreamGroupsOk = 0;

  const fetches = CELESTRAK_GROUPS.map(async group => {
    try {
      const url = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=TLE`;
      const resp = await fetchImpl(url, {
        headers: { "user-agent": "EarthOrbitLab/6.0 (+https://earth-orbit-lab.pages.dev)" },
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

  if (env?.ORBIT_KV) {
    isolateCatalogSlot = buildIndexedCatalog(catalogPayload, env.ORBIT_KV);
    if (upstreamGroupsOk > 0) {
      try {
        await env.ORBIT_KV.put(KV_CATALOG_KEY, JSON.stringify(catalogPayload), {
          expirationTtl: KV_CATALOG_TTL_SEC
        });
      } catch {
        // Ignore KV write quota/transient errors
      }
    }
  }

  logEdgeEvent("catalog_refresh", {
    source: catalogPayload.source,
    upstreamGroupsOk,
    count: catalogPayload.count,
    durationMs: Date.now() - t0
  });

  return catalogPayload;
}

async function getOrLoadIndexedCatalog(env, ctx) {
  if (!env?.ORBIT_KV) {
    const base = Array.from(buildCuratedBaseMap().values());
    const localPayload = {
      updatedAt: new Date().toISOString(),
      source: "curated-local",
      count: base.length,
      satellites: base
    };
    return { ...buildIndexedCatalog(localPayload, null), kvHit: false, memoryHit: false };
  }

  // Tier 1: Zero-IO In-Isolate Hot Memory Index (+ non-blocking SWR background refresh)
  if (matchesIsolateSlot(isolateCatalogSlot, env.ORBIT_KV)) {
    const ageMs = Date.now() - isolateCatalogSlot.loadedAtMs;
    if (ageMs <= HOT_CACHE_FRESH_MS) {
      return { ...isolateCatalogSlot, kvHit: true, memoryHit: true };
    }
    if (ageMs <= HOT_CACHE_SWR_MS) {
      if (ctx && typeof ctx.waitUntil === "function" && !swrRefreshInFlight) {
        swrRefreshInFlight = true;
        ctx.waitUntil(
          refreshSatelliteCatalogKV(env).finally(() => {
            swrRefreshInFlight = false;
          })
        );
      }
      return { ...isolateCatalogSlot, kvHit: true, memoryHit: true };
    }
  }

  // Tier 2: Cloudflare KV Global Edge Read -> Populate Isolate Index
  try {
    const cached = await env.ORBIT_KV.get(KV_CATALOG_KEY, "json");
    if (cached && Array.isArray(cached.satellites) && cached.satellites.length > 0) {
      isolateCatalogSlot = buildIndexedCatalog(cached, env.ORBIT_KV);
      return { ...isolateCatalogSlot, kvHit: true, memoryHit: false };
    }
  } catch {
    // Fall through to live refresh
  }

  // Cold miss: refresh from CelesTrak & populate KV + Isolate Index
  const fresh = await refreshSatelliteCatalogKV(env);
  if (!matchesIsolateSlot(isolateCatalogSlot, env.ORBIT_KV)) {
    isolateCatalogSlot = buildIndexedCatalog(fresh, env.ORBIT_KV);
  }
  return { ...isolateCatalogSlot, kvHit: false, memoryHit: false };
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
  const indexed = await getOrLoadIndexedCatalog(env, ctx);
  const { payload: catalog, searchEntries } = indexed;
  const sats = catalog.satellites || [];

  const etag = `W/"${indexed.etagBase}-${encodeURIComponent(qRaw.toLowerCase())}-${limit}"`;
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { ...TLE_HTTP_HEADERS, etag } });
  }

  if (!qRaw) {
    return Response.json(
      {
        ok: true,
        source: catalog.source,
        kvHit: Boolean(indexed.kvHit),
        memoryHit: Boolean(indexed.memoryHit),
        totalCatalogSize: sats.length,
        updatedAt: catalog.updatedAt,
        results: sats.slice(0, limit)
      },
      { headers: { ...TLE_HTTP_HEADERS, etag } }
    );
  }

  const tokens = expandSearchTokens(qRaw);
  const qLower = qRaw.toLowerCase();
  const scored = [];

  for (let i = 0; i < searchEntries.length; i++) {
    const { sat, catStr, nameLower, aliasLower } = searchEntries[i];
    let score = 0;
    if (catStr === qLower) score = 100;
    else if (catStr.startsWith(qLower)) score = 85;
    else if (nameLower.startsWith(qLower)) score = 80;
    else {
      for (let t = 0; t < tokens.length; t++) {
        const tok = tokens[t];
        if (catStr === tok) score = Math.max(score, 95);
        else if (nameLower.includes(tok)) score = Math.max(score, sat.curated ? 76 : 65);
        else if (aliasLower && aliasLower.includes(tok)) score = Math.max(score, 78);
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
      kvHit: Boolean(indexed.kvHit),
      memoryHit: Boolean(indexed.memoryHit),
      totalCatalogSize: sats.length,
      count: Math.min(limit, scored.length),
      results: scored.slice(0, limit).map(item => item.sat)
    },
    { headers: { ...TLE_HTTP_HEADERS, etag } }
  );
}

/**
 * Cloudflare KV Content-Addressed Short-URL Engineering Snapshot (`POST /api/share` & `GET /api/share?id=<code>`)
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

    const etag = `W/"share-${id}"`;
    if (request.headers.get("if-none-match") === etag) {
      return new Response(null, { status: 304, headers: { ...IMMUTABLE_SHARE_HEADERS, etag } });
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
      { headers: { ...IMMUTABLE_SHARE_HEADERS, etag } }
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
      const rawSnapshot = body?.snapshot && typeof body.snapshot === "object" ? body.snapshot : body;
      if (!rawSnapshot || typeof rawSnapshot !== "object" || Array.isArray(rawSnapshot)) {
        return Response.json(
          { ok: false, error: "Invalid snapshot object" },
          { status: 400, headers: JSON_HEADERS }
        );
      }

      const snapshot = sanitizeShareSnapshot(rawSnapshot);
      const id = await computeDeterministicShareId(snapshot, 8);

      let persistedIn = "memory-ephemeral";
      let deduplicated = false;
      if (env?.ORBIT_KV) {
        const existing = await env.ORBIT_KV.get(`share:${id}`, "json");
        if (existing && existing.snapshot) {
          deduplicated = true;
        } else {
          await env.ORBIT_KV.put(
            `share:${id}`,
            JSON.stringify({
              id,
              createdAt: new Date().toISOString(),
              snapshot
            }),
            { expirationTtl: KV_SHARE_TTL_SEC }
          );
        }
        persistedIn = "cloudflare-kv";
      } else {
        if (memoryShareFallback.has(id)) {
          deduplicated = true;
        } else {
          if (memoryShareFallback.size >= 200) {
            const oldestKey = memoryShareFallback.keys().next().value;
            memoryShareFallback.delete(oldestKey);
          }
          memoryShareFallback.set(id, {
            id,
            createdAt: new Date().toISOString(),
            snapshot
          });
        }
      }

      return Response.json(
        {
          ok: true,
          id,
          shortUrl: `${url.origin}/?s=${id}`,
          persistedIn,
          deduplicated,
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
  <g transform="translate(885, 315)">
    <circle r="112" fill="rgba(56,189,248,0.12)"/>
    <circle r="96" fill="url(#earth)" stroke="#38bdf8" stroke-width="2"/>
    <ellipse rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" transform="rotate(${tilt.toFixed(1)})" fill="none" stroke="#38bdf8" stroke-width="3.5"/>
    <g transform="rotate(${tilt.toFixed(1)})">
      <circle cx="${rx.toFixed(1)}" cy="0" r="9.5" fill="#facc15"/>
      <circle cx="${(-rx).toFixed(1)}" cy="0" r="6" fill="#34d399"/>
    </g>
  </g>
  <rect x="64" y="62" width="218" height="36" rx="18" fill="rgba(56,189,248,0.15)" stroke="#38bdf8"/>
  <text x="173" y="85" text-anchor="middle" fill="#7dd3fc" font-family="monospace" font-size="16" font-weight="bold">EARTH ORBIT LAB v7.0</text>
  <text x="64" y="158" fill="#f8fafc" font-family="sans-serif" font-size="42" font-weight="bold">${escapeXml(title)}</text>
  <text x="64" y="204" fill="#94a3b8" font-family="sans-serif" font-size="22">无界三维地球座舱 · 全链路 SGP4 · 多星 CPA 交会预警 · Cloudflare KV</text>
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

async function resolveSingleCatnrTle(catnr, indexedCatalog, request, ctx) {
  // 1) O(1) lookup in Isolate/KV indexed catalog
  const kvHitSat = indexedCatalog?.byCatnr?.get(catnr);
  if (kvHitSat && kvCharValid(kvHitSat)) {
    return {
      ok: true,
      source: "celestrak-live",
      cacheHit: true,
      kvCatalogHit: true,
      catnr,
      name: kvHitSat.name,
      line1: kvHitSat.line1,
      line2: kvHitSat.line2,
      fetchedAt: indexedCatalog.payload.updatedAt,
      colo: request.cf?.colo || "EDGE"
    };
  }

  // 2) Cloudflare Edge Cache API
  const edgeCache = typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = new Request(`https://tle-cache.earth-orbit-lab.internal/catnr/${catnr}`, {
    method: "GET"
  });
  if (edgeCache) {
    try {
      const cachedResp = await edgeCache.match(cacheKey);
      if (cachedResp) {
        const cachedData = await cachedResp.json();
        return { ...cachedData, cacheHit: true, colo: request.cf?.colo || "EDGE" };
      }
    } catch {
      // Ignore cache lookup errors in non-worker runtimes
    }
  }

  // 3) Live CelesTrak upstream with resilient curated fallback
  const fallbackEntry = LIVE_TLE_SATELLITES.find(s => s.catnr === catnr);
  const upstreamUrl = `https://celestrak.org/NORAD/elements/gp.php?CATNR=${catnr}&FORMAT=TLE`;

  try {
    const resp = await fetch(upstreamUrl, {
      headers: { "user-agent": "EarthOrbitLab/6.0 (+https://earth-orbit-lab.pages.dev)" },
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
        return payload;
      }
    }
  } catch {
    logEdgeEvent("tle_upstream_fallback", { catnr });
  }

  if (fallbackEntry) {
    return {
      ok: true,
      source: "curated-reference-tle",
      cacheHit: false,
      catnr,
      name: fallbackEntry.name,
      line1: fallbackEntry.line1,
      line2: fallbackEntry.line2,
      fetchedAt: new Date().toISOString(),
      colo: request.cf?.colo || "EDGE"
    };
  }

  return null;
}

/**
 * Single & Batch Multi-Satellite TLE Endpoint (`GET /api/tle?catnr=25544` or `GET /api/tle?catnrs=25544,48274`)
 */
async function handleTleEndpoint(request, url, env, ctx) {
  const batchParam = url.searchParams.get("catnrs");
  if (batchParam) {
    const ids = Array.from(
      new Set(
        batchParam
          .split(",")
          .map(s => Number(s.trim()))
          .filter(n => Number.isInteger(n) && n >= 1 && n <= 999999)
      )
    ).slice(0, 12);

    if (!ids.length) {
      return Response.json(
        { ok: false, error: "Invalid catnrs list" },
        { status: 400, headers: JSON_HEADERS }
      );
    }

    const indexed = env?.ORBIT_KV ? await getOrLoadIndexedCatalog(env, ctx) : null;
    const resolved = await Promise.all(ids.map(id => resolveSingleCatnrTle(id, indexed, request, ctx)));
    const items = resolved.filter(Boolean);
    return Response.json(
      {
        ok: true,
        count: items.length,
        colo: request.cf?.colo || "EDGE",
        satellites: items
      },
      { headers: TLE_HTTP_HEADERS }
    );
  }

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

  const indexed = env?.ORBIT_KV ? await getOrLoadIndexedCatalog(env, ctx) : null;
  const hit = await resolveSingleCatnrTle(catnr, indexed, request, ctx);
  if (hit) {
    return Response.json(hit, { headers: TLE_HTTP_HEADERS });
  }

  return Response.json(
    { ok: false, error: `未能从 CelesTrak 获取 NORAD ${catnr} 星历，请直接粘贴两行 TLE 文本解算` },
    { status: 502, headers: JSON_HEADERS }
  );
}

/**
 * 24-Hour Orbital Conjunction / Closest-Point-of-Approach (CPA) Edge Screening (`POST /api/conjunction`)
 */
async function handleConjunctionEndpoint(request, env, ctx) {
  if (request.method !== "POST") {
    return Response.json({ ok: false, error: "Method not allowed" }, { status: 405, headers: JSON_HEADERS });
  }
  try {
    const body = await readBoundedJson(request, MAX_POST_BODY_BYTES);
    let primaryTle = typeof body?.primaryTle === "string" ? body.primaryTle.trim() : "";
    let secondaryTle = typeof body?.secondaryTle === "string" ? body.secondaryTle.trim() : "";

    if ((!primaryTle && body?.catnrA) || (!secondaryTle && body?.catnrB)) {
      const indexed = await getOrLoadIndexedCatalog(env, ctx);
      if (!primaryTle && body?.catnrA) {
        const satA = await resolveSingleCatnrTle(Number(body.catnrA), indexed, request, ctx);
        if (satA) primaryTle = `${satA.name}\n${satA.line1}\n${satA.line2}`;
      }
      if (!secondaryTle && body?.catnrB) {
        const satB = await resolveSingleCatnrTle(Number(body.catnrB), indexed, request, ctx);
        if (satB) secondaryTle = `${satB.name}\n${satB.line1}\n${satB.line2}`;
      }
    }

    if (!primaryTle || !secondaryTle) {
      return Response.json(
        { ok: false, error: "primaryTle/secondaryTle or catnrA/catnrB required" },
        { status: 400, headers: JSON_HEADERS }
      );
    }

    const startUtcMs = Number.isFinite(Number(body.startUtcMs)) ? Number(body.startUtcMs) : Date.now();
    const hours = Math.max(1, Math.min(48, Number(body.hours) || 24));
    const cpa = scanTLEConjunction24h(primaryTle, secondaryTle, { startUtcMs, hours, coarseStepSec: 60 });
    if (!cpa) {
      return Response.json({ ok: false, error: "Failed to propagate TLE pair" }, { status: 400, headers: JSON_HEADERS });
    }

    return Response.json(
      {
        ok: true,
        colo: request.cf?.colo || "EDGE",
        hours,
        cpa
      },
      { headers: JSON_HEADERS }
    );
  } catch (err) {
    return Response.json(
      { ok: false, error: err?.message || "Invalid conjunction screening payload" },
      { status: err?.status || 400, headers: JSON_HEADERS }
    );
  }
}

function kvCharValid(sat) {
  return typeof sat.line1 === "string" && sat.line1.startsWith("1 ") && typeof sat.line2 === "string" && sat.line2.startsWith("2 ");
}

/**
 * Streaming byte-bounded JSON body parser (prevents unbounded buffering memory DoS on chunked bodies)
 */
export async function readBoundedJson(request, maxBytes = MAX_POST_BODY_BYTES) {
  const lenHeader = Number(request.headers.get("content-length") || 0);
  if (lenHeader > maxBytes) {
    const err = new Error(`Payload exceeds ${maxBytes} bytes limit`);
    err.status = 413;
    throw err;
  }

  if (!request.body || typeof request.body.getReader !== "function") {
    const rawText = await request.text();
    if (new TextEncoder().encode(rawText).byteLength > maxBytes) {
      const err = new Error(`Payload exceeds ${maxBytes} bytes limit`);
      err.status = 413;
      throw err;
    }
    return JSON.parse(rawText);
  }

  const reader = request.body.getReader();
  const chunks = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = value instanceof Uint8Array ? value : new TextEncoder().encode(String(value));
    totalBytes += chunk.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel().catch(() => {});
      const err = new Error(`Payload exceeds ${maxBytes} bytes limit`);
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return JSON.parse(new TextDecoder("utf-8").decode(merged));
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
        version: "7.0.0",
        service: "earth-orbit-lab",
        platform,
        kvBound: Boolean(env?.ORBIT_KV),
        hotCatalogWarm: Boolean(isolateCatalogSlot),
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
          title: "Earth Orbit Lab v7.0 Edge Astrodynamics, SDA Conjunction & KV API",
          version: "7.0.0",
          description:
            "WGS-84 Keplerian/J2 orbital mechanics, Edelbaum electric spiral & impulsive Hohmann maneuvers, 24h SGP4 CPA conjunction screening, two-tier Isolate+KV satellite search with ETag/SWR, SHA-256 content-addressed mission snapshots, and dynamic SVG OG cards."
        },
        paths: {
          "/api/health": { get: { summary: "Edge node health, ORBIT_KV & hot index status" } },
          "/api/presets": { get: { summary: "Classical orbit presets and Chinese tracking stations" } },
          "/api/tle": { get: { summary: "Fetch single (?catnr=) or batch (?catnrs=a,b,c) NORAD 2-line element sets" } },
          "/api/satellites": { get: { summary: "O(1)-indexed bilingual fuzzy search across KV-cached CelesTrak satellites (ETag/304)" } },
          "/api/conjunction": { post: { summary: "Screen 24h Closest Point of Approach (CPA) between two satellites" } },
          "/api/share": {
            get: { summary: "Load an immutable edge-cached mission snapshot by content-addressed short ID" },
            post: { summary: "Sanitize & idempotently persist mission state in Cloudflare KV via SHA-256 short ID" }
          },
          "/api/og": { get: { summary: "Dynamic 1200x630 Edge SVG social preview card" } },
          "/api/calculate": {
            get: { summary: "Calculate full orbital state, drag & maneuver budget via query params" },
            post: { summary: "Calculate full orbital state, drag & maneuver budget via streaming bounded JSON" }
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

  if (url.pathname === "/api/conjunction") {
    return handleConjunctionEndpoint(request, env, ctx);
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
