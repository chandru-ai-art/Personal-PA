/**
 * Lightweight, theme-aware, 100% offline-safe native SVG charting utilities.
 */
import { el } from '../utils/helpers.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = String(text);
  return node;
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

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    height: String(height),
    role: 'img',
  });

  // Grid lines
  for (let i = 0; i <= 4; i++) {
    const y = padT + (plotH * i) / 4;
    const tickVal = Math.round(maxVal * (1 - i / 4));
    svg.appendChild(svgEl('line', { x1: padL, y1: y, x2: width - padR, y2: y, stroke: 'var(--border-subtle)', 'stroke-width': 1 }));
    svg.appendChild(svgEl('text', { x: padL - 6, y: y + 4, 'text-anchor': 'end', fill: 'var(--text-muted)', 'font-size': 10 }, tickVal));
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
      height: Math.max(2, barH),
      rx: 4,
      fill: color,
    });
    const title = svgEl('title', {}, `${lbl}: ${val}`);
    rect.appendChild(title);
    svg.appendChild(rect);

    if (labels.length <= 14 || idx % Math.ceil(labels.length / 10) === 0) {
      svg.appendChild(
        svgEl(
          'text',
          {
            x: x + barW / 2,
            y: height - 10,
            'text-anchor': 'middle',
            fill: 'var(--text-muted)',
            'font-size': 10,
          },
          lbl
        )
      );
    }
  });

  container.appendChild(svg);
}

export function renderLineChart(container, { labels = [], values = [], color = 'var(--accent-primary)', height = 220 } = {}) {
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

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    height: String(height),
    role: 'img',
  });

  for (let i = 0; i <= 4; i++) {
    const y = padT + (plotH * i) / 4;
    const tickVal = Math.round(maxVal * (1 - i / 4));
    svg.appendChild(svgEl('line', { x1: padL, y1: y, x2: width - padR, y2: y, stroke: 'var(--border-subtle)', 'stroke-width': 1 }));
    svg.appendChild(svgEl('text', { x: padL - 6, y: y + 4, 'text-anchor': 'end', fill: 'var(--text-muted)', 'font-size': 10 }, tickVal));
  }

  const pts = values.map((val, idx) => {
    const x = labels.length === 1 ? padL + plotW / 2 : padL + (idx * plotW) / (labels.length - 1);
    const y = padT + plotH - (val / maxVal) * plotH;
    return { x, y, val, label: labels[idx] };
  });

  if (pts.length > 1) {
    const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const areaD = `${d} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
    svg.appendChild(svgEl('path', { d: areaD, fill: color, opacity: '0.14' }));
    svg.appendChild(svgEl('path', { d, fill: 'none', stroke: color, 'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  }

  pts.forEach((p, idx) => {
    const circle = svgEl('circle', { cx: p.x, cy: p.y, r: 4, fill: color });
    circle.appendChild(svgEl('title', {}, `${p.label}: ${p.val}`));
    svg.appendChild(circle);

    if (labels.length <= 12 || idx % Math.ceil(labels.length / 8) === 0) {
      svg.appendChild(
        svgEl('text', { x: p.x, y: height - 10, 'text-anchor': 'middle', fill: 'var(--text-muted)', 'font-size': 10 }, p.label)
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

  const palette = ['#4f46e5', '#059669', '#2563eb', '#d97706', '#e11d48', '#7c3aed', '#0891b2', '#64748b'];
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
    });
    circle.appendChild(svgEl('title', {}, `${seg.label}: ${seg.value}`));
    svg.appendChild(circle);
    offset += len;
  });

  svg.appendChild(svgEl('text', { x: cx, y: cy + 5, 'text-anchor': 'middle', fill: 'var(--text-primary)', 'font-size': 18, 'font-weight': 700 }, total));

  const legend = el('div', { style: 'display:flex;flex-direction:column;gap:6px;flex:1;min-width:140px;' },
    segments.map((seg, idx) =>
      el('div', { style: 'display:flex;align-items:center;justify-content:space-between;font-size:var(--text-xs);gap:8px;' }, [
        el('span', { style: 'display:flex;align-items:center;gap:6px;color:var(--text-secondary);' }, [
          el('span', { style: `width:10px;height:10px;border-radius:3px;background:${seg.color || palette[idx % palette.length]};flex-shrink:0;` }),
          seg.label,
        ]),
        el('strong', { textContent: `${seg.value} (${Math.round((seg.value / total) * 100)}%)` }),
      ])
    )
  );

  container.appendChild(
    el('div', { style: 'display:flex;align-items:center;gap:20px;flex-wrap:wrap;' }, [svg, legend])
  );
}
