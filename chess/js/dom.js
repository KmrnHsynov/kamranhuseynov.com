// Tiny DOM helpers. All text goes through textContent (API data is untrusted).
export function h(tag, attrs = {}, ...children) {
  const el = document.createElementNS(attrs.svg ? 'http://www.w3.org/2000/svg' : 'http://www.w3.org/1999/xhtml', tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'svg' || v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

export const s = (tag, attrs = {}, ...children) => h(tag, { ...attrs, svg: true }, ...children);

export const fmt = {
  num: (v, d = 1) => (v == null || Number.isNaN(v) ? '—' : v.toFixed(d)),
  int: (v) => (v == null ? '—' : Math.round(v).toLocaleString('en-US')),
  pct: (v, d = 0) => (v == null ? '—' : `${v.toFixed(d)}%`),
  pawns: (cp) => (cp == null ? '—' : Math.abs(cp) >= 9000 ? (cp > 0 ? '+M' : '−M') : `${cp >= 0 ? '+' : '−'}${Math.abs(cp / 100).toFixed(1)}`),
  date: (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
  dayMonth: (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
  time: (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
  dateTime: (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
  shortDate: (t) => new Date(t).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }),
};

/** Only link to chess.com game pages. */
export const safeGameUrl = (u) => (typeof u === 'string' && /^https:\/\/www\.chess\.com\//.test(u) ? u : null);
