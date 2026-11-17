/**
 * Precision 1.5px Monoline Technical Aerospace SVG Icon Set & Status LEDs
 * 100% Zero-Emoji consistent cross-platform rendering (SpaceX / Anduril HUD aesthetic).
 */

const PATHS = {
  orbit:
    '<circle cx="12" cy="12" r="3.2"/><ellipse cx="12" cy="12" rx="9.5" ry="4.2" transform="rotate(-28 12 12)"/><circle cx="19.2" cy="8.2" r="1.5" fill="currentColor" stroke="none"/>',
  dish:
    '<path d="M4.5 19.5l4-4"/><path d="M6.2 9.8a6.8 6.8 0 0 0 8 8l-8-8z"/><path d="M12.5 11.5l4-4"/><circle cx="17.2" cy="6.8" r="1.2"/><path d="M14.5 4.2a6.5 6.5 0 0 1 5.3 5.3"/>',
  thruster:
    '<path d="M5 9.5l6.5-3.5v12L5 14.5z"/><path d="M11.5 10h4.5m-4.5 4h6.5m-6.5-2h8.5"/>',
  sun:
    '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2m0 14.6v2.2M2.5 12h2.2m14.6 0h2.2M5.3 5.3l1.6 1.6m10.2 10.2l1.6 1.6m0-13.4l-1.6 1.6M6.9 17.1l-1.6 1.6"/>',
  moon:
    '<path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z"/>',
  export:
    '<path d="M12 3.5v11m0-11l-3.8 3.8M12 3.5l3.8 3.8"/><path d="M4.5 14.5v4a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-4"/>',
  cloud:
    '<path d="M6.8 18.5h10.7a3.8 3.8 0 0 0 .4-7.6 5.2 5.2 0 0 0-10-1.4A4.2 4.2 0 0 0 6.8 18.5z"/>',
  link:
    '<path d="M10 13a4.2 4.2 0 0 0 6 .4l2.2-2.2a4.2 4.2 0 0 0-6-6L10.8 6.6"/><path d="M14 11a4.2 4.2 0 0 0-6-.4l-2.2 2.2a4.2 4.2 0 0 0 6 6l1.4-1.4"/>',
  camera:
    '<rect x="3.5" y="6.5" width="17" height="12" rx="2"/><circle cx="12" cy="12.5" r="3"/><path d="M8.5 6.5l1.2-2h4.6l1.2 2"/>',
  vector:
    '<path d="M4 18C8 6 16 6 20 18"/><circle cx="4" cy="18" r="1.6"/><circle cx="20" cy="18" r="1.6"/><circle cx="12" cy="7" r="1.6"/><path d="M5.5 7h13" stroke-dasharray="2 2"/>',
  table:
    '<rect x="3.5" y="4.5" width="17" height="15" rx="1.8"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 4.5v15"/>',
  doc:
    '<path d="M6.5 3.5h7.5l4 4v13h-11.5z"/><path d="M14 3.5v4h4M8.5 12h7M8.5 15.5h5"/>',
  calendar:
    '<rect x="3.5" y="5" width="17" height="15.5" rx="1.8"/><path d="M3.5 9.5h17M8 3v3.5M16 3v3.5"/>',
  crosshair:
    '<circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
  sliders:
    '<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="var(--bg-panel)"/><circle cx="15" cy="12" r="2" fill="var(--bg-panel)"/><circle cx="10" cy="17" r="2" fill="var(--bg-panel)"/>',
  save:
    '<path d="M5 4h11.5L20 7.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M8 4v5h7V4M7.5 20v-6.5h9V20"/>',
  trash:
    '<path d="M4.5 6.5h15M9 6.5V4.5h6v2M6.5 6.5l1 13h9l1-13"/>',
  bolt:
    '<path d="M13 2.5L5.5 13h5.5l-1 8.5L18.5 11H13z"/>',
  play:
    '<polygon points="7,5 19,12 7,19" fill="currentColor" stroke="none"/>',
  pause:
    '<rect x="6.5" y="5" width="3.5" height="14" rx="0.8" fill="currentColor" stroke="none"/><rect x="14" y="5" width="3.5" height="14" rx="0.8" fill="currentColor" stroke="none"/>',
  expand:
    '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  collapse:
    '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  stepBack:
    '<path d="M6 6v12M18 6l-8.5 6 8.5 6z"/>',
  stepFwd:
    '<path d="M18 6v12M6 6l8.5 6L6 18z"/>',
  sync:
    '<path d="M19.5 8.5A8 8 0 0 0 5.6 7.2L4 9m16-4v4h-4"/><path d="M4.5 15.5a8 8 0 0 0 13.9 1.3L20 15M4 19v-4h4"/>',
  pin:
    '<path d="M9 4h6l-1 6 3 2.5v1.5H7v-1.5L10 10zM12 14v6.5"/>',
  close:
    '<path d="M6 6l12 12M18 6L6 18"/>',
  layoutHud:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7.5 4v16M15.5 9.5h5.5M7.5 15.5h13.5"/>',
  layoutSplit:
    '<rect x="3" y="4" width="7" height="16" rx="1.5"/><rect x="13" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="13" width="8" height="7" rx="1.5"/>',
  cmd:
    '<path d="M18 6a2 2 0 1 0-2 2h2V6zm-12 0a2 2 0 1 1 2 2H6V6zm0 12a2 2 0 1 0 2-2H6v2zm12 0a2 2 0 1 1-2-2h2v2zM8 8h8v8H8z"/>',
  eye:
    '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.6"/>',
  eyeOff:
    '<path d="M3 3l18 18M10.6 6.2A9.8 9.8 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-3.2 3.9M6.5 6.6C4 8.3 2.5 12 2.5 12s3.5 6 9.5 6c1.8 0 3.4-.5 4.8-1.3"/>',
  chevronUp:
    '<path d="M6 15l6-6 6 6"/>',
  chevronDown:
    '<path d="M6 9l6 6 6-6"/>',
  chevronLeft:
    '<path d="M15 6l-6 6 6 6"/>',
  chevronRight:
    '<path d="M9 6l6 6-6 6"/>',
  sparkle:
    '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16z"/>',
  cards:
    '<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="2"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="2"/><rect x="13" y="13" width="7.5" height="7.5" rx="2"/>',
  minus:
    '<path d="M5 12h14"/>'
};

export function iconSvg(name, size = 14) {
  const inner = PATHS[name] || PATHS.orbit;
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

export function statusLed(tone = "ok") {
  return `<i class="led led-${tone}" aria-hidden="true"></i>`;
}
