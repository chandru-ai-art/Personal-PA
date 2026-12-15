/**
 * Lightweight, theme-aware, 100% offline-safe native SVG charting utilities
 * with futuristic gradient fills and smooth animated progress rings.
 */
import { el } from '../utils/helpers.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
let gradSeq = 0;

function svgEl(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = String(text);
  return node;
}

function nextGradId(prefix) {
  gradSeq += 1;
  return `${prefix}_${gradSeq}`;
}

export function renderProgressRing(container, { percent = 0, size = 76, strokeWidth = 7, label = '' } = {}) {
  container.replaceChildren();
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  const r = (size - strokeWidth) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (clamped / 100) * circ;
  const gradId = nextGradId('ring_grad');

  const svg = svgEl('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': `${clamped}% ${label}`.trim() });
  const defs = svgEl('defs');
  const grad = svgEl('linearGradient', { id: gradId, x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
  grad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': 'var(--accent-primary)' }));
  grad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': 'var(--secondary-brand)' }));
  defs.appendChild(grad);
  svg.appendChild(defs);

  svg.appendChild(svgEl('circle', {
    cx, cy, r, fill: 'none', stroke: 'var(--bg-active)', 'stroke-width': strokeWidth,
  }));

  const progressCircle = svgEl('circle', {
    cx,
    cy,
    r,
    fill: 'none',
    stroke: `url(#${gradId})`,
    'stroke-width': strokeWidth,
    'stroke-linecap': 'round',
    'stroke-dasharray': circ,
    'stroke-dashoffset': offset,
    transform: `rotate(-90 ${cx} ${cy})`,
    style: 'transition: stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1);',
  });
  svg.appendChild(progressCircle);

  svg.appendChild(
    svgEl(
      'text',
      { x: cx, y: cy + 5, 'text-anchor': 'middle', fill: 'var(--text-primary)', 'font-size': 15, 'font-weight': 700 },
      `${clamped}%`
    )
  );

  container.appendChild(svg);
}

export function renderBarChart(container, { labels = [], values = [], color = 'var(--accent-primary)', height = 220 } = {}) {
  container.replaceChildren();
  if (!labels.length) return;

  const width = 560;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxVal = Math.max(1, ...values);
  const gradId = nextGradId('bar_grad');

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    height: String(height),
    role: 'img',
  });

  const defs = svgEl('defs');
  const grad = svgEl('linearGradient', { id: gradId, x1: '0%', y1: '0%', x2: '0%', y2: '100%' });
  grad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': '0.95' }));
  grad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': '0.45' }));
  defs.appendChild(grad);
  svg.appendChild(defs);

  for (let i = 0; i <= 4; i++) {
    const y = padT + (plotH * i) / 4;
    const tickVal = Math.round(maxVal * (1 - i / 4));
    svg.appendChild(svgEl('line', { x1: padL, y1: y, x2: width - padR, y2: y, stroke: 'var(--chart-grid)', 'stroke-width': 1 }));
    svg.appendChild(svgEl('text', { x: padL - 6, y: y + 4, 'text-anchor': 'end', fill: 'var(--chart-axis)', 'font-size': 10 }, tickVal));
  }

  const slotW = plotW / labels.length;
  const barW = Math.min(34, Math.max(8, slotW * 0.56));

  labels.forEach((lbl, idx) => {
    const val = values[idx] || 0;
    const barH = (val / maxVal) * plotH;
    const x = padL + idx * slotW + (slotW - barW) / 2;
    const y = padT + plotH - barH;

    const rect = svgEl('rect', {
      x,
      y,
      width: barW,
      height: Math.max(3, barH),
      rx: 6,
      fill: `url(#${gradId})`,
      style: 'transition: opacity 180ms ease;',
    });
    rect.appendChild(svgEl('title', {}, `${lbl}: ${val}`));
    svg.appendChild(rect);

    if (labels.length <= 14 || idx % Math.ceil(labels.length / 10) === 0) {
      svg.appendChild(
        svgEl(
          'text',
          {
            x: x + barW / 2,
            y: height - 10,
            'text-anchor': 'middle',
            fill: 'var(--chart-axis)',
            'font-size': 10,
          },
          lbl
        )
      );
    }
  });

  container.appendChild(svg);
}

export function renderLineChart(container, { labels = [], values = [], color = 'var(--secondary-brand)', height = 220 } = {}) {
  container.replaceChildren();
  if (!labels.length) return;

  const width = 560;
  const padL = 36;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxVal = Math.max(1, ...values);
  const gradId = nextGradId('area_grad');

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    height: String(height),
    role: 'img',
  });

  const defs = svgEl('defs');
  const grad = svgEl('linearGradient', { id: gradId, x1: '0%', y1: '0%', x2: '0%', y2: '100%' });
  grad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': '0.32' }));
  grad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': '0.02' }));
  defs.appendChild(grad);
  svg.appendChild(defs);

  for (let i = 0; i <= 4; i++) {
    const y = padT + (plotH * i) / 4;
    const tickVal = Math.round(maxVal * (1 - i / 4));
    svg.appendChild(svgEl('line', { x1: padL, y1: y, x2: width - padR, y2: y, stroke: 'var(--chart-grid)', 'stroke-width': 1 }));
    svg.appendChild(svgEl('text', { x: padL - 6, y: y + 4, 'text-anchor': 'end', fill: 'var(--chart-axis)', 'font-size': 10 }, tickVal));
  }

  const pts = values.map((val, idx) => {
    const x = labels.length === 1 ? padL + plotW / 2 : padL + (idx * plotW) / (labels.length - 1);
    const y = padT + plotH - (val / maxVal) * plotH;
    return { x, y, val, label: labels[idx] };
  });

  if (pts.length > 1) {
    const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const areaD = `${d} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
    svg.appendChild(svgEl('path', { d: areaD, fill: `url(#${gradId})` }));
    svg.appendChild(svgEl('path', { d, fill: 'none', stroke: color, 'stroke-width': 2.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  }

  pts.forEach((p, idx) => {
    const circle = svgEl('circle', { cx: p.x, cy: p.y, r: 4.5, fill: 'var(--bg-surface)', stroke: color, 'stroke-width': 2.5 });
    circle.appendChild(svgEl('title', {}, `${p.label}: ${p.val}`));
    svg.appendChild(circle);

    if (labels.length <= 12 || idx % Math.ceil(labels.length / 8) === 0) {
      svg.appendChild(
        svgEl('text', { x: p.x, y: height - 10, 'text-anchor': 'middle', fill: 'var(--chart-axis)', 'font-size': 10 }, p.label)
      );
    }
  });

  container.appendChild(svg);
}

export function renderDonutChart(container, segments = []) {
  container.replaceChildren();
  const total = segments.reduce((acc, s) => acc + s.value, 0);
  if (total === 0) {
    container.appendChild(el('div', { style: 'padding:40px;text-align:center;color:var(--text-muted);font-size:var(--text-xs);', textContent: 'No data available for distribution.' }));
    return;
  }

  const palette = [
    'var(--chart-indigo)',
    'var(--chart-sky)',
    'var(--chart-violet)',
    'var(--chart-emerald)',
    'var(--chart-amber)',
    'var(--chart-rose)',
    'var(--status-info)',
    'var(--chart-slate)',
  ];
  const size = 170;
  const r = 62;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;

  const svg = svgEl('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}`, style: 'flex-shrink:0;' });
  let offset = 0;

  segments.forEach((seg, idx) => {
    const frac = seg.value / total;
    const len = frac * circ;
    const color = seg.color || palette[idx % palette.length];
    const circle = svgEl('circle', {
      cx,
      cy,
      r,
      fill: 'none',
      stroke: color,
      'stroke-width': 22,
      'stroke-dasharray': `${len} ${circ - len}`,
      'stroke-dashoffset': -offset,
      transform: `rotate(-90 ${cx} ${cy})`,
      style: 'transition: stroke-dasharray 450ms ease;',
    });
    circle.appendChild(svgEl('title', {}, `${seg.label}: ${seg.value}`));
    svg.appendChild(circle);
    offset += len;
  });

  svg.appendChild(svgEl('text', { x: cx, y: cy + 5, 'text-anchor': 'middle', fill: 'var(--text-primary)', 'font-size': 18, 'font-weight': 700 }, total));

  const legend = el('div', { style: 'display:flex;flex-direction:column;gap:6px;flex:1;min-width:140px;' },
    segments.map((seg, idx) =>
      el('div', { style: 'display:flex;align-items:center;justify-content:space-between;font-size:var(--text-xs);gap:8px;' }, [
        el('span', { style: 'display:flex;align-items:center;gap:6px;color:var(--text-secondary);min-width:0;' }, [
          el('span', { style: `width:10px;height:10px;border-radius:3px;background:${seg.color || palette[idx % palette.length]};flex-shrink:0;` }),
          el('span', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', textContent: seg.label }),
        ]),
        el('strong', { style: 'flex-shrink:0;', textContent: `${seg.value} (${Math.round((seg.value / total) * 100)}%)` }),
      ])
    )
  );

  container.appendChild(
    el('div', { style: 'display:flex;align-items:center;gap:20px;flex-wrap:wrap;' }, [svg, legend])
  );
}
