import { twoline2satrec, propagate, jday } from "./vendor/satellite-sgp4.js";
import { rvToKeplerian } from "./orbit-engine.js";

/**
 * Extract name (optional) and Lines 1 & 2 from raw 2-line or 3-line TLE text.
 */
export function parseTLEText(rawText) {
  if (!rawText || typeof rawText !== "string") {
    throw new Error("TLE 文本不能为空");
  }
  const lines = rawText
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  let satName = "自定义 TLE 卫星";
  let line1 = "";
  let line2 = "";

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith("1 ") && lines[i + 1]?.startsWith("2 ")) {
      line1 = lines[i];
      line2 = lines[i + 1];
      if (i > 0 && !lines[i - 1].startsWith("1 ") && !lines[i - 1].startsWith("2 ")) {
        satName = lines[i - 1];
      }
      break;
    }
  }

  if (!line1 || !line2 || line1.length < 68 || line2.length < 68) {
    throw new Error("未识别到合法的两行轨道根数（Line 1 需以 '1 ' 开头，Line 2 需以 '2 ' 开头）");
  }

  return { satName, line1, line2 };
}

/**
 * Parse TLE epoch year & day-of-year into a UTC Date.
 */
export function getTLEEpochDate(satrec) {
  const year = satrec.epochyr < 57 ? 2000 + satrec.epochyr : 1900 + satrec.epochyr;
  const jan1UtcMs = Date.UTC(year, 0, 1, 0, 0, 0, 0);
  const epochMs = jan1UtcMs + (satrec.epochdays - 1) * 86400000;
  return new Date(epochMs);
}

/**
 * Propagate a TLE to targetDate via SGP4/SDP4 and derive osculating Keplerian elements.
 */
export function propagateTLEToState(rawText, targetDate = new Date()) {
  const { satName, line1, line2 } = parseTLEText(rawText);
  const satrec = twoline2satrec(line1, line2);
  if (satrec.error) {
    throw new Error(`SGP4 初始化错误 (code ${satrec.error})`);
  }

  const pv = propagate(satrec, targetDate);
  if (!pv || !pv.position || !pv.velocity) {
    throw new Error("SGP4 外推失败（可能轨道已再入大气衰减或历元跨度过大）");
  }

  const rEciKm = [pv.position.x, pv.position.y, pv.position.z];
  const vEciKmS = [pv.velocity.x, pv.velocity.y, pv.velocity.z];
  const osculating = rvToKeplerian(rEciKm, vEciKmS);
  const epochDate = getTLEEpochDate(satrec);
  const epochAgeHours = (targetDate.getTime() - epochDate.getTime()) / 3600000;

  return {
    satName,
    noradId: String(satrec.satnum || "").trim(),
    line1,
    line2,
    epochIso: epochDate.toISOString(),
    epochAgeHours,
    jd: jday(targetDate),
    rEciKm,
    vEciKmS,
    elements: osculating
  };
}
