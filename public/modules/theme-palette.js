/**
 * Dual-theme visual palettes for Canvas / WebGL / Snapshot Export:
 * - "dark": Deep Aerospace Mission-Control Cockpit
 * - "paper": High-Contrast Academic Print / Paper Publication
 */

export const THEME_PALETTES = {
  dark: {
    id: "dark",
    snapshotBg: "#050914",
    snapshotCardBg: "#0b1326",
    snapshotBorder: "rgba(94, 142, 212, 0.28)",
    snapshotTitle: "#f8fafc",
    snapshotSubtitle: "#7dd3fc",
    oceanTop: "#07132c",
    oceanMid: "#0c1f44",
    oceanBottom: "#07132c",
    graticule: "rgba(94, 142, 212, 0.14)",
    equator: "rgba(56, 189, 248, 0.34)",
    landFill: "rgba(26, 65, 99, 0.68)",
    landStroke: "rgba(52, 211, 153, 0.48)",
    nightShade: "rgba(2, 5, 16, 0.54)",
    terminatorStroke: "rgba(129, 140, 248, 0.52)",
    trackPrimary: "#c084fc",
    footprintMask: "rgba(56, 189, 248, 0.9)",
    footprintHorizon: "rgba(56, 189, 248, 0.34)",
    stationActive: "#34d399",
    stationInactive: "rgba(148, 163, 184, 0.65)",
    stationLabel: "#a7f3d0",
    satCore: "#facc15",
    satHalo: "rgba(250, 204, 21, 0.28)",
    axisLabel: "rgba(148, 163, 184, 0.82)",
    chartBg: "#050b18",
    chartGrid: "rgba(94, 142, 212, 0.15)",
    chartAltLine: "#38bdf8",
    chartSpdLine: "#facc15",
    chartShadowFill: "rgba(99, 102, 241, 0.24)",
    chartCursor: "rgba(255, 255, 255, 0.78)",
    skyBg: "#060e21",
    skyRing: "rgba(94, 142, 212, 0.24)",
    skyMaskFill: "rgba(52, 211, 153, 0.07)",
    skySunlitArc: "#facc15",
    skyShadowArc: "#818cf8"
  },
  paper: {
    id: "paper",
    snapshotBg: "#ffffff",
    snapshotCardBg: "#f8fafc",
    snapshotBorder: "#cbd5e1",
    snapshotTitle: "#0f172a",
    snapshotSubtitle: "#0369a1",
    oceanTop: "#e8f2fc",
    oceanMid: "#f0f7ff",
    oceanBottom: "#e8f2fc",
    graticule: "rgba(71, 85, 105, 0.18)",
    equator: "rgba(2, 132, 199, 0.45)",
    landFill: "#dce7df",
    landStroke: "#476b59",
    nightShade: "rgba(15, 23, 42, 0.17)",
    terminatorStroke: "rgba(67, 56, 202, 0.55)",
    trackPrimary: "#6d28d9",
    footprintMask: "#0284c7",
    footprintHorizon: "rgba(2, 132, 199, 0.42)",
    stationActive: "#059669",
    stationInactive: "#64748b",
    stationLabel: "#065f46",
    satCore: "#d97706",
    satHalo: "rgba(217, 119, 6, 0.22)",
    axisLabel: "#334155",
    chartBg: "#ffffff",
    chartGrid: "rgba(100, 116, 139, 0.22)",
    chartAltLine: "#0284c7",
    chartSpdLine: "#d97706",
    chartShadowFill: "rgba(79, 70, 229, 0.13)",
    chartCursor: "#0f172a",
    skyBg: "#f8fafc",
    skyRing: "rgba(71, 85, 105, 0.28)",
    skyMaskFill: "rgba(5, 150, 105, 0.08)",
    skySunlitArc: "#d97706",
    skyShadowArc: "#4f46e5"
  }
};

export function getThemePalette(theme = "dark") {
  return THEME_PALETTES[theme] || THEME_PALETTES.dark;
}
