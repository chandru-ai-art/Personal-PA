/**
 * Lightweight inline Lucide-compatible SVG icon registry (100% offline-safe).
 */
const SVG_NS = 'http://www.w3.org/2000/svg';

const ICON_PATHS = {
  layoutDashboard: ['<rect width="7" height="9" x="3" y="3" rx="1"/>', '<rect width="7" height="5" x="14" y="3" rx="1"/>', '<rect width="7" height="9" x="14" y="12" rx="1"/>', '<rect width="7" height="5" x="3" y="16" rx="1"/>'],
  sun: ['<circle cx="12" cy="12" r="4"/>', '<path d="M12 2v2"/>', '<path d="M12 20v2"/>', '<path d="m4.93 4.93 1.41 1.41"/>', '<path d="m17.66 17.66 1.41 1.41"/>', '<path d="M2 12h2"/>', '<path d="M20 12h2"/>', '<path d="m6.34 17.66-1.41 1.41"/>', '<path d="m19.07 4.93-1.41 1.41"/>'],
  moon: ['<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>'],
  monitor: ['<rect width="20" height="14" x="2" y="3" rx="2"/>', '<line x1="8" x2="16" y1="21" y2="21"/>', '<line x1="12" x2="12" y1="17" y2="21"/>'],
  calendarDays: ['<path d="M8 2v4"/>', '<path d="M16 2v4"/>', '<rect width="18" height="18" x="3" y="4" rx="2"/>', '<path d="M3 10h18"/>', '<path d="M8 14h.01"/>', '<path d="M12 14h.01"/>', '<path d="M16 14h.01"/>', '<path d="M8 18h.01"/>', '<path d="M12 18h.01"/>', '<path d="M16 18h.01"/>'],
  calendarRange: ['<rect width="18" height="18" x="3" y="4" rx="2"/>', '<path d="M16 2v4"/>', '<path d="M8 2v4"/>', '<path d="M3 10h18"/>', '<path d="M17 14h-6"/>', '<path d="M13 18H7"/>'],
  clock: ['<circle cx="12" cy="12" r="10"/>', '<polyline points="12 6 12 12 16 14"/>'],
  checkSquare: ['<path d="m9 11 3 3L22 4"/>', '<path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>'],
  folderKanban: ['<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>', '<path d="M8 10v4"/>', '<path d="M12 10v2"/>', '<path d="M16 10v6"/>'],
  fileText: ['<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/>', '<path d="M14 2v4a2 2 0 0 0 2 2h4"/>', '<path d="M10 9H8"/>', '<path d="M16 13H8"/>', '<path d="M16 17H8"/>'],
  flame: ['<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>'],
  barChart3: ['<path d="M3 3v18h18"/>', '<path d="M18 17V9"/>', '<path d="M13 17V5"/>', '<path d="M8 17v-3"/>'],
  settings: ['<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>', '<circle cx="12" cy="12" r="3"/>'],
  panelLeftClose: ['<rect width="18" height="18" x="3" y="3" rx="2"/>', '<path d="M9 3v18"/>', '<path d="m16 15-3-3 3-3"/>'],
  panelLeftOpen: ['<rect width="18" height="18" x="3" y="3" rx="2"/>', '<path d="M9 3v18"/>', '<path d="m14 9 3 3-3 3"/>'],
  menu: ['<line x1="4" x2="20" y1="12" y2="12"/>', '<line x1="4" x2="20" y1="6" y2="6"/>', '<line x1="4" x2="20" y1="18" y2="18"/>'],
  search: ['<circle cx="11" cy="11" r="8"/>', '<path d="m21 21-4.3-4.3"/>'],
  plus: ['<path d="M5 12h14"/>', '<path d="M12 5v14"/>'],
  bell: ['<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/>', '<path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>'],
  user: ['<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/>', '<circle cx="12" cy="7" r="4"/>'],
  logIn: ['<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/>', '<polyline points="10 17 15 12 10 7"/>', '<line x1="15" x2="3" y1="12" y2="12"/>'],
  logOut: ['<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>', '<polyline points="16 17 21 12 16 7"/>', '<line x1="21" x2="9" y1="12" y2="12"/>'],
  edit: ['<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>'],
  trash: ['<path d="M3 6h18"/>', '<path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/>', '<path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>'],
  pin: ['<line x1="12" x2="12" y1="17" y2="22"/>', '<path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/>'],
  star: ['<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>'],
  chevronLeft: ['<path d="m15 18-6-6 6-6"/>'],
  chevronRight: ['<path d="m9 18 6-6-6-6"/>'],
  chevronDown: ['<path d="m6 9 6 6 6-6"/>'],
  home: ['<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', '<polyline points="9 22 9 12 15 12 15 22"/>'],
  refresh: ['<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>', '<path d="M21 3v5h-5"/>', '<path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>', '<path d="M8 16H3v5"/>'],
  cloud: ['<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>'],
  download: ['<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>', '<polyline points="7 10 12 15 17 10"/>', '<line x1="12" x2="12" y1="15" y2="3"/>'],
  upload: ['<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>', '<polyline points="17 8 12 3 7 8"/>', '<line x1="12" x2="12" y1="3" y2="15"/>'],
  x: ['<path d="M18 6 6 18"/>', '<path d="m6 6 12 12"/>'],
  check: ['<path d="M20 6 9 17l-5-5"/>'],
  alertTriangle: ['<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>', '<path d="M12 9v4"/>', '<path d="M12 17h.01"/>'],
  alertCircle: ['<circle cx="12" cy="12" r="10"/>', '<line x1="12" x2="12" y1="8" y2="12"/>', '<line x1="12" x2="12.01" y1="16" y2="16"/>'],
  wifiOff: ['<path d="M12 20h.01"/>', '<path d="M8.5 16.429a5 5 0 0 1 7 0"/>', '<path d="M5 12.859a10 10 0 0 1 5.17-2.69"/>', '<path d="M19 12.859a10 10 0 0 0-2.007-1.523"/>', '<path d="M2 8.82a15 15 0 0 1 4.177-2.643"/>', '<path d="M22 8.82a15 15 0 0 0-11.288-3.764"/>', '<path d="m2 2 20 20"/>'],
  mapPin: ['<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/>', '<circle cx="12" cy="10" r="3"/>'],
  archive: ['<rect width="20" height="5" x="2" y="3" rx="1"/>', '<path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/>', '<path d="M10 12h4"/>'],
  shield: ['<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>'],
  database: ['<ellipse cx="12" cy="5" rx="9" ry="3"/>', '<path d="M3 5V19A9 3 0 0 0 21 19V5"/>', '<path d="M3 12A9 3 0 0 0 21 12"/>'],
  table: ['<path d="M12 3v18"/>', '<rect width="18" height="18" x="3" y="3" rx="2"/>', '<path d="M3 9h18"/>', '<path d="M3 15h18"/>'],
  fileSpreadsheet: ['<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/>', '<path d="M14 2v4a2 2 0 0 0 2 2h4"/>', '<path d="M8 13h2"/>', '<path d="M14 13h2"/>', '<path d="M8 17h2"/>', '<path d="M14 17h2"/>'],
  timer: ['<line x1="10" x2="14" y1="2" y2="2"/>', '<line x1="12" x2="15" y1="14" y2="11"/>', '<circle cx="12" cy="14" r="8"/>'],
  play: ['<polygon points="6 3 20 12 6 21 6 3"/>'],
  pause: ['<rect x="14" y="4" width="4" height="16" rx="1"/>', '<rect x="6" y="4" width="4" height="16" rx="1"/>'],
  square: ['<rect width="14" height="14" x="5" y="5" rx="2"/>'],
  target: ['<circle cx="12" cy="12" r="10"/>', '<circle cx="12" cy="12" r="6"/>', '<circle cx="12" cy="12" r="2"/>'],
  repeat: ['<path d="m17 2 4 4-4 4"/>', '<path d="M3 11v-1a4 4 0 0 1 4-4h14"/>', '<path d="m7 22-4-4 4-4"/>', '<path d="M21 13v1a4 4 0 0 1-4 4H3"/>'],
  copy: ['<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/>', '<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>'],
  moreHorizontal: ['<circle cx="12" cy="12" r="1"/>', '<circle cx="19" cy="12" r="1"/>', '<circle cx="5" cy="12" r="1"/>'],
  move: ['<polyline points="5 9 2 12 5 15"/>', '<polyline points="9 5 12 2 15 5"/>', '<polyline points="15 19 12 22 9 19"/>', '<polyline points="19 9 22 12 19 15"/>', '<line x1="2" x2="22" y1="12" y2="12"/>', '<line x1="12" x2="12" y1="2" y2="22"/>'],
  bookOpen: ['<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/>', '<path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>'],
  graduationCap: ['<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/>', '<path d="M22 10v6"/>', '<path d="M6 12.5V16a6 6 0 0 0 12 0v-3.5"/>'],
  sparkles: ['<path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/>', '<path d="M5 3v4"/>', '<path d="M19 17v4"/>', '<path d="M3 5h4"/>', '<path d="M17 19h4"/>'],
  activity: ['<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>'],
  undo: ['<path d="M3 7v6h6"/>', '<path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>'],
  sliders: ['<line x1="4" x2="4" y1="21" y2="14"/>', '<line x1="4" x2="4" y1="10" y2="3"/>', '<line x1="12" x2="12" y1="21" y2="12"/>', '<line x1="12" x2="12" y1="8" y2="3"/>', '<line x1="20" x2="20" y1="21" y2="16"/>', '<line x1="20" x2="20" y1="12" y2="3"/>', '<line x1="2" x2="6" y1="14" y2="14"/>', '<line x1="10" x2="14" y1="8" y2="8"/>', '<line x1="18" x2="22" y1="16" y2="16"/>'],
  award: ['<circle cx="12" cy="8" r="6"/>', '<path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/>'],
  messageSquare: ['<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'],
  mic: ['<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/>', '<path d="M19 10v2a7 7 0 0 1-14 0v-2"/>', '<line x1="12" x2="12" y1="19" y2="22"/>'],
  checkCircle: ['<circle cx="12" cy="12" r="10"/>', '<path d="m9 12 2 2 4-4"/>'],
  arrowRight: ['<path d="M5 12h14"/>', '<path d="m12 5 7 7-7 7"/>'],
  arrowLeft: ['<path d="m12 19-7-7 7-7"/>', '<path d="M19 12H5"/>'],
  chevronUp: ['<path d="m18 15-6-6-6 6"/>'],
  moreVertical: ['<circle cx="12" cy="12" r="1"/>', '<circle cx="12" cy="5" r="1"/>', '<circle cx="12" cy="19" r="1"/>'],
  zap: ['<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>'],
  layers: ['<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/>', '<path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/>', '<path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>'],
};

const ICON_CACHE = new Map();

export function createIcon(name, size = 16) {
  let templateSvg = ICON_CACHE.get(name);
  if (!templateSvg) {
    const shapes = ICON_PATHS[name] || ICON_PATHS.check;
    const tpl = document.createElement('template');
    tpl.innerHTML = `<svg xmlns="${SVG_NS}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes.join('')}</svg>`;
    templateSvg = tpl.content.firstElementChild;
    ICON_CACHE.set(name, templateSvg);
  }
  const svg = templateSvg.cloneNode(true);
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  return svg;
}

export function hydrateIcons(root = document) {
  const nodes = root.querySelectorAll('[data-icon]');
  for (const holder of nodes) {
    const name = holder.getAttribute('data-icon');
    if (!name) continue;
    holder.replaceChildren(createIcon(name, Number(holder.getAttribute('data-icon-size') || 16)));
  }
}
