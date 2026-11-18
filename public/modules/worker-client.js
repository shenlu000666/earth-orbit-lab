/**
 * Async Web Worker Client Bridge + Walker Latitude Coverage Mini-Chart Renderer (`v9.0`)
 * Offloads heavy constellation/network/CPA jobs to `/dist/orbit-worker.js` with resilient fallback.
 */
import { executeAstrodynamicsJob } from "../orbit-worker.js";

let workerInstance = null;
let workerDisabled = false;
let nextJobId = 1;
const pendingJobs = new Map();

function ensureWorker() {
  if (workerDisabled || typeof Worker === "undefined") return null;
  if (workerInstance) return workerInstance;
  try {
    workerInstance = new Worker("/dist/orbit-worker.js", { type: "module" });
    workerInstance.addEventListener("message", e => {
      const { id, ok, result, error } = e.data || {};
      const slot = pendingJobs.get(id);
      if (!slot) return;
      pendingJobs.delete(id);
      if (ok) slot.resolve(result);
      else slot.reject(new Error(error || "Worker error"));
    });
    workerInstance.addEventListener("error", () => {
      workerDisabled = true;
      workerInstance = null;
      for (const [, slot] of pendingJobs) {
        try {
          slot.resolve(executeAstrodynamicsJob(slot.cmd, slot.payload));
        } catch (err) {
          slot.reject(err);
        }
      }
      pendingJobs.clear();
    });
    return workerInstance;
  } catch {
    workerDisabled = true;
    return null;
  }
}

export function runWorkerJob(cmd, payload) {
  const wk = ensureWorker();
  if (!wk) {
    return Promise.resolve().then(() => executeAstrodynamicsJob(cmd, payload));
  }
  const id = nextJobId++;
  return new Promise((resolve, reject) => {
    pendingJobs.set(id, { cmd, payload, resolve, reject });
    wk.postMessage({ id, cmd, payload });
  });
}

/**
 * Render Walker-Delta Global Latitude Coverage Distribution (-90°..+90°)
 */
export function drawWalkerLatitudeChart(canvas, prepareHiDPICanvas, { theme = "dark", coverage = null } = {}) {
  if (!canvas || !coverage || !Array.isArray(coverage.bands) || coverage.bands.length < 3) return;
  const { ctx, W, H } = prepareHiDPICanvas(canvas, 300 / 92);
  ctx.clearRect(0, 0, W, H);

  const isPaper = theme === "paper";
  const padL = 28;
  const padR = 26;
  const padT = 10;
  const padB = 18;
  const plotW = Math.max(40, W - padL - padR);
  const plotH = Math.max(28, H - padT - padB);

  // Subtle horizontal gridlines (0%, 50%, 100%)
  ctx.strokeStyle = isPaper ? "rgba(15, 23, 42, 0.08)" : "rgba(148, 163, 184, 0.14)";
  ctx.lineWidth = 1;
  for (const frac of [0, 0.5, 1]) {
    const y = padT + (1 - frac) * plotH;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
  }

  const bands = coverage.bands;
  const maxMult = Math.max(4, ...bands.map(b => b.meanVisible));

  // 1) Shaded 4-fold GNSS Navigation Coverage % Fill (Emerald)
  ctx.beginPath();
  for (let i = 0; i < bands.length; i++) {
    const x = padL + ((bands[i].latDeg + 90) / 180) * plotW;
    const y = padT + (1 - bands[i].cov4Pct / 100) * plotH;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.lineTo(padL + plotW, padT + plotH);
  ctx.lineTo(padL, padT + plotH);
  ctx.closePath();
  ctx.fillStyle = isPaper ? "rgba(5, 150, 105, 0.18)" : "rgba(16, 185, 129, 0.22)";
  ctx.fill();

  // 2) 1-Fold Comms Coverage % Dashed Line (Amber)
  ctx.beginPath();
  ctx.setLineDash([3, 2]);
  for (let i = 0; i < bands.length; i++) {
    const x = padL + ((bands[i].latDeg + 90) / 180) * plotW;
    const y = padT + (1 - bands[i].cov1Pct / 100) * plotH;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = isPaper ? "#d97706" : "#fbbf24";
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.setLineDash([]);

  // 3) Mean Visible Multiplicity Curve (Cyan)
  ctx.beginPath();
  for (let i = 0; i < bands.length; i++) {
    const x = padL + ((bands[i].latDeg + 90) / 180) * plotW;
    const y = padT + (1 - Math.min(1, bands[i].meanVisible / maxMult)) * plotH;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = isPaper ? "#0284c7" : "#38bdf8";
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Axes Labels
  ctx.font = "10px 'JetBrains Mono', monospace";
  ctx.fillStyle = isPaper ? "#475569" : "#94a3b8";
  ctx.textAlign = "center";
  for (const latTick of [-90, -45, 0, 45, 90]) {
    const x = padL + ((latTick + 90) / 180) * plotW;
    ctx.fillText(`${latTick}°`, x, H - 4);
  }
  ctx.textAlign = "right";
  ctx.fillStyle = isPaper ? "#059669" : "#34d399";
  ctx.fillText("100%", padL - 3, padT + 7);
  ctx.textAlign = "left";
  ctx.fillStyle = isPaper ? "#0284c7" : "#7dd3fc";
  ctx.fillText(`${maxMult.toFixed(0)}星`, padL + plotW + 3, padT + 7);
}
