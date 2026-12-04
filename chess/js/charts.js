// Hand-rolled SVG charts: a multi-series time line chart with crosshair tooltip + table fallback.
import { h, s, fmt } from './dom.js?v=20261205b';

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
 * opts: { yFormat, yDomain: [min,max] | undefined, title (for aria), emptyText, width,
 *         breakGap: ms — don't draw a line between points further apart than this (inactive periods) }
 */
export function lineChart(series, opts = {}) {
  const yFormat = opts.yFormat || ((v) => fmt.int(v));
  // Chart is drawn at its real pixel width so text stays legible on small screens.
  const W = Math.max(300, Math.round(opts.width || 760));
  const narrow = W < 520;
  const M = { t: 16, r: 16, b: 30, l: 44 };
  const all = series.flatMap((sr) => sr.points.filter((p) => p.y != null));
  const wrap = h('div', { class: 'chart' });
  if (all.length < 2) { wrap.append(h('p', { class: 'chart-empty', text: opts.emptyText || 'Not enough data for this filter yet.' })); return wrap; }

  let x0 = Infinity, x1 = -Infinity, ymin = Infinity, ymax = -Infinity;
  for (const p of all) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); ymin = Math.min(ymin, p.y); ymax = Math.max(ymax, p.y); }
  if (x0 === x1) { x0 -= 864e5; x1 += 864e5; }
  let [y0, y1] = opts.yDomain || [ymin, ymax];
  const ticks = niceTicks(y0, y1, 4);
  y0 = ticks[0]; y1 = ticks[ticks.length - 1];
  if (opts.yDomain) { y0 = Math.max(y0, opts.yDomain[0]); y1 = Math.min(y1, opts.yDomain[1]); }
  const py = (y) => M.t + (1 - (y - y0) / (y1 - y0 || 1)) * (H - M.t - M.b);

  // Per-series extent (first/last real point) for end markers, labels and the tooltip.
  const info = series.map((sr) => {
    const real = sr.points.filter((p) => p.y != null);
    return { sr, real, first: real[0], last: real[real.length - 1] };
  });

  // Direct end labels: spread vertically so they never overlap; the right margin is sized to fit them.
  const ends = info.filter((e) => e.last).map((e) => ({ e, y: py(e.last.y), text: `${e.sr.label} ${yFormat(e.last.y)}` }));
  const GAP = 15;
  let showLabels = !narrow && ends.length > 0 && ends.length <= 4 && ends.length * GAP <= H - M.t - M.b;
  if (showLabels) {
    ends.sort((a, b) => a.y - b.y);
    ends.forEach((l, i) => { l.ly = i ? Math.max(l.y, ends[i - 1].ly + GAP) : Math.max(l.y, M.t + 4); });
    for (let i = ends.length - 1; i >= 0; i--) {
      const limit = i === ends.length - 1 ? H - M.b : ends[i + 1].ly - GAP;
      ends[i].ly = Math.min(ends[i].ly, limit);
    }
    const widest = Math.max(...ends.map((l) => l.text.length)) * 6.6 + 16;
    M.r = Math.min(130, Math.ceil(widest));
  }
  const px = (x) => M.l + ((x - x0) / (x1 - x0)) * (W - M.l - M.r);

  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg', role: 'img', 'aria-label': opts.title || 'Line chart' });
  // grid + y ticks
  for (const t of ticks.filter((t) => t >= y0 && t <= y1)) {
    svg.append(s('line', { x1: M.l, x2: W - M.r, y1: py(t), y2: py(t), class: 'grid' }));
    svg.append(s('text', { x: M.l - 8, y: py(t) + 4, class: 'tick', 'text-anchor': 'end', text: yFormat(t) }));
  }
  // x ticks: evenly spaced dates, skipping labels that would repeat
  const xticks = narrow ? 3 : 5;
  const span = x1 - x0;
  const xFmt = span < 2 * 864e5 ? fmt.time : span < 120 * 864e5 ? fmt.dayMonth : fmt.shortDate;
  let prevLabel = null;
  for (let i = 0; i <= xticks; i++) {
    const x = x0 + (span * i) / xticks;
    const label = xFmt(x);
    if (label === prevLabel) continue;
    prevLabel = label;
    svg.append(s('text', { x: px(x), y: H - 8, class: 'tick', 'text-anchor': i === 0 ? 'start' : i === xticks ? 'end' : 'middle', text: label }));
  }
  // lines
  for (const { sr, real, last } of info) {
    let d = '', pen = false, prevX = null;
    for (const p of sr.points) {
      if (p.y == null) { pen = false; continue; }
      if (opts.breakGap && prevX != null && p.x - prevX > opts.breakGap) pen = false;
      d += `${pen ? 'L' : 'M'}${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`;
      pen = true; prevX = p.x;
    }
    if (!d) continue;
    svg.append(s('path', { d, class: 'line', stroke: sr.color }));
    // A series with one point has no line to carry it: draw it as a dot.
    svg.append(s('circle', { cx: px(last.x), cy: py(last.y), r: real.length === 1 ? 4.5 : 4, fill: sr.color, class: 'end-dot' }));
  }
  if (showLabels) {
    for (const l of ends) {
      if (Math.abs(l.ly - l.y) > 3) {
        svg.append(s('line', { x1: px(l.e.last.x) + 5, y1: l.y, x2: W - M.r + 6, y2: l.ly - 4, class: 'leader' }));
      }
      svg.append(s('text', { x: W - M.r + 8, y: l.ly, class: 'end-label', text: l.text }));
    }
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

  /** Last real point at or before x, only while the series is running (no stale values after it ends). */
  const valueAt = ({ real, first, last }, x) => {
    if (!first || x < first.x || x > last.x) return null;
    let lo = 0, hi = real.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (real[mid].x <= x) lo = mid; else hi = mid - 1; }
    return real[lo];
  };

  const show = (x) => {
    cross.setAttribute('x1', px(x)); cross.setAttribute('x2', px(x)); cross.setAttribute('visibility', 'visible');
    tip.replaceChildren(h('div', { class: 'tip-date', text: fmt.dateTime(x) }));
    info.forEach((e, i) => {
      const p = valueAt(e, x);
      if (!p) { marks[i].setAttribute('visibility', 'hidden'); return; }
      marks[i].setAttribute('cx', px(p.x)); marks[i].setAttribute('cy', py(p.y)); marks[i].setAttribute('visibility', 'visible');
      tip.append(h('div', { class: 'tip-row' },
        h('span', { class: 'tip-key', style: { background: e.sr.color } }),
        h('strong', { text: yFormat(p.y) }), h('span', { class: 'tip-label', text: e.sr.label })));
    });
    tip.hidden = false;
    const rect = svg.getBoundingClientRect();
    const left = (px(x) / W) * rect.width;
    // Flip to the left of the crosshair near the right edge.
    tip.style.left = `${left + 182 > rect.width ? Math.max(0, left - 172) : left + 12}px`;
  };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); marks.forEach((m) => m.setAttribute('visibility', 'hidden')); tip.hidden = true; };
  const nearest = (x) => {
    let lo = 0, hi = allX.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (allX[mid] < x) lo = mid + 1; else hi = mid; }
    return lo > 0 && Math.abs(allX[lo - 1] - x) <= Math.abs(allX[lo] - x) ? lo - 1 : lo;
  };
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

  // table fallback (most recent 60 dates)
  const rows = allX.slice(-60).reverse();
  const byX = info.map((e) => new Map(e.real.map((p) => [p.x, p.y])));
  wrap.append(h('details', { class: 'chart-table' }, h('summary', { text: 'Show data table' }),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: 'Date' }), series.map((sr) => h('th', { text: sr.label })))),
      h('tbody', {}, rows.map((x) => h('tr', {}, h('td', { text: fmt.date(x) }),
        byX.map((m) => h('td', { text: m.has(x) ? yFormat(m.get(x)) : '' }))))))));
  return wrap;
}

/** Inline single-hue bar for tables. */
export function inlineBar(value, max, label) {
  const w = max ? Math.max(0, Math.min(100, (100 * value) / max)) : 0;
  return h('span', { class: 'ibar' }, h('span', { class: 'ibar-track' }, h('span', { class: 'ibar-fill', style: { width: `${w}%` } })), h('span', { class: 'ibar-val', text: label }));
}
