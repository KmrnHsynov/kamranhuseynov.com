// Hand-rolled SVG charts: a multi-series time line chart with crosshair tooltip + table fallback.
import { h, s, fmt } from './dom.js';

const H = 260;

function niceTicks(min, max, count = 5) {
  const span = max - min || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((st) => span / st <= count) || 10 * mag;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(+v.toFixed(6));
  return out;
}

/**
 * series: [{ label, color, points: [{ x: ms, y }] }] (points sorted by x; y may be null → gap)
 * opts: { yFormat, yDomain: [min,max] | undefined, title (for aria), emptyText }
 */
export function lineChart(series, opts = {}) {
  const yFormat = opts.yFormat || ((v) => fmt.int(v));
  // Chart is drawn at its real pixel width so text stays legible on small screens.
  const W = Math.max(300, Math.round(opts.width || 760));
  const narrow = W < 520;
  const M = { t: 16, r: narrow || series.length > 4 ? 16 : 92, b: 30, l: 44 };
  const all = series.flatMap((sr) => sr.points.filter((p) => p.y != null));
  const wrap = h('div', { class: 'chart' });
  if (all.length < 2) { wrap.append(h('p', { class: 'chart-empty', text: opts.emptyText || 'Not enough data for this filter yet.' })); return wrap; }

  const xs = all.map((p) => p.x), ys = all.map((p) => p.y);
  let [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  if (x0 === x1) { x0 -= 864e5; x1 += 864e5; }
  let [y0, y1] = opts.yDomain || [Math.min(...ys), Math.max(...ys)];
  const ticks = niceTicks(y0, y1, 4);
  y0 = ticks[0]; y1 = ticks[ticks.length - 1];
  if (opts.yDomain) { y0 = Math.max(y0, opts.yDomain[0]); y1 = Math.min(y1, opts.yDomain[1]); }

  const px = (x) => M.l + ((x - x0) / (x1 - x0)) * (W - M.l - M.r);
  const py = (y) => M.t + (1 - (y - y0) / (y1 - y0 || 1)) * (H - M.t - M.b);

  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg', role: 'img', 'aria-label': opts.title || 'Line chart' });
  // grid + y ticks
  for (const t of ticks.filter((t) => t >= y0 && t <= y1)) {
    svg.append(s('line', { x1: M.l, x2: W - M.r, y1: py(t), y2: py(t), class: 'grid' }));
    svg.append(s('text', { x: M.l - 8, y: py(t) + 4, class: 'tick', 'text-anchor': 'end', text: yFormat(t) }));
  }
  // x ticks: ~5 dates
  const xticks = narrow ? 3 : 5;
  const span = x1 - x0;
  const xFmt = span < 2 * 864e5 ? fmt.time : span < 120 * 864e5 ? fmt.dayMonth : fmt.shortDate;
  for (let i = 0; i <= xticks; i++) {
    const x = x0 + (span * i) / xticks;
    svg.append(s('text', { x: px(x), y: H - 8, class: 'tick', 'text-anchor': i === 0 ? 'start' : i === xticks ? 'end' : 'middle', text: xFmt(x) }));
  }
  // lines
  const ends = [];
  for (const sr of series) {
    let d = '', pen = false;
    for (const p of sr.points) {
      if (p.y == null) { pen = false; continue; }
      d += `${pen ? 'L' : 'M'}${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`;
      pen = true;
    }
    if (!d) continue;
    svg.append(s('path', { d, class: 'line', stroke: sr.color }));
    const last = [...sr.points].reverse().find((p) => p.y != null);
    svg.append(s('circle', { cx: px(last.x), cy: py(last.y), r: 4, fill: sr.color, class: 'end-dot' }));
    ends.push({ sr, y: py(last.y), x: px(last.x), v: last.y });
  }
  // direct end labels (≤ 4 series, only when they don't collide)
  ends.sort((a, b) => a.y - b.y);
  const collide = ends.some((e, i) => i && e.y - ends[i - 1].y < 14);
  if (!narrow && series.length <= 4 && !collide) {
    for (const e of ends) svg.append(s('text', { x: W - M.r + 10, y: e.y + 4, class: 'end-label', text: `${e.sr.label} ${yFormat(e.v)}` }));
  }

  // crosshair + tooltip
  const cross = s('line', { y1: M.t, y2: H - M.b, class: 'crosshair', visibility: 'hidden' });
  const marks = series.map((sr) => s('circle', { r: 5, fill: sr.color, class: 'hover-dot', visibility: 'hidden' }));
  svg.append(cross, ...marks);
  const tip = h('div', { class: 'tooltip', hidden: true });
  const hit = s('rect', { x: M.l, y: M.t, width: W - M.l - M.r, height: H - M.t - M.b, fill: 'transparent', tabindex: 0 });
  svg.append(hit);
  const allX = [...new Set(all.map((p) => p.x))].sort((a, b) => a - b);
  let focusIdx = allX.length - 1;

  const show = (x) => {
    cross.setAttribute('x1', px(x)); cross.setAttribute('x2', px(x)); cross.setAttribute('visibility', 'visible');
    tip.replaceChildren(h('div', { class: 'tip-date', text: fmt.dateTime(x) }));
    series.forEach((sr, i) => {
      const p = [...sr.points].reverse().find((q) => q.x <= x && q.y != null);
      if (!p) { marks[i].setAttribute('visibility', 'hidden'); return; }
      marks[i].setAttribute('cx', px(p.x)); marks[i].setAttribute('cy', py(p.y)); marks[i].setAttribute('visibility', 'visible');
      tip.append(h('div', { class: 'tip-row' },
        h('span', { class: 'tip-key', style: { background: sr.color } }),
        h('strong', { text: yFormat(p.y) }), h('span', { class: 'tip-label', text: sr.label })));
    });
    tip.hidden = false;
    const rect = svg.getBoundingClientRect();
    const left = (px(x) / W) * rect.width;
    tip.style.left = `${Math.min(left + 12, rect.width - 170)}px`;
  };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); marks.forEach((m) => m.setAttribute('visibility', 'hidden')); tip.hidden = true; };
  const nearest = (x) => allX.reduce((best, v, i) => (Math.abs(v - x) < Math.abs(allX[best] - x) ? i : best), 0);
  hit.addEventListener('pointermove', (e) => {
    const rect = svg.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * W;
    focusIdx = nearest(x0 + ((sx - M.l) / (W - M.l - M.r)) * (x1 - x0));
    show(allX[focusIdx]);
  });
  hit.addEventListener('pointerleave', hide);
  hit.addEventListener('focus', () => show(allX[focusIdx]));
  hit.addEventListener('blur', hide);
  hit.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') focusIdx = Math.max(0, focusIdx - 1);
    else if (e.key === 'ArrowRight') focusIdx = Math.min(allX.length - 1, focusIdx + 1);
    else return;
    e.preventDefault(); show(allX[focusIdx]);
  });

  // legend (≥ 2 series)
  if (series.length > 1) {
    wrap.append(h('div', { class: 'legend' }, series.map((sr) =>
      h('span', { class: 'legend-item' }, h('span', { class: 'legend-key', style: { background: sr.color } }), sr.label))));
  }
  wrap.append(h('div', { class: 'chart-plot' }, svg, tip));

  // table fallback
  const rows = allX.slice(-60).reverse();
  wrap.append(h('details', { class: 'chart-table' }, h('summary', { text: 'Show data table' }),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: 'Date' }), series.map((sr) => h('th', { text: sr.label })))),
      h('tbody', {}, rows.map((x) => h('tr', {}, h('td', { text: fmt.date(x) }),
        series.map((sr) => { const p = sr.points.find((q) => q.x === x); return h('td', { text: p && p.y != null ? yFormat(p.y) : '' }); })))))));
  return wrap;
}

/** Inline single-hue bar for tables. */
export function inlineBar(value, max, label) {
  const w = max ? Math.max(0, Math.min(100, (100 * value) / max)) : 0;
  return h('span', { class: 'ibar' }, h('span', { class: 'ibar-track' }, h('span', { class: 'ibar-fill', style: { width: `${w}%` } })), h('span', { class: 'ibar-val', text: label }));
}
