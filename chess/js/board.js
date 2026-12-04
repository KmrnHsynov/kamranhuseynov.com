// Read-only board with move arrows. Unicode pieces, site colors (no third-party piece art).
import { h, s } from './dom.js?v=20261205b';

const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const FILES = 'abcdefgh';

/** arrows: [{ uci, kind: 'played'|'best' }] */
export function renderBoard(fen, { flip = false, arrows = [] } = {}) {
  const rows = fen.split(' ')[0].split('/');
  const grid = [];
  rows.forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { for (let i = 0; i < +ch; i++) grid.push({ r, f: f++, piece: null }); }
      else grid.push({ r, f: f++, piece: ch });
    }
  });
  const board = h('div', { class: 'board', role: 'img', 'aria-label': `Chess position ${fen}` });
  const cells = flip ? [...grid].reverse() : grid;
  const marked = new Set(arrows.flatMap((a) => [a.uci.slice(0, 2), a.uci.slice(2, 4)]));
  for (const c of cells) {
    const sq = FILES[c.f] + (8 - c.r);
    const dark = (c.r + c.f) % 2 === 1;
    const cell = h('div', { class: `sq ${dark ? 'dark' : 'light'}${marked.has(sq) ? ' marked' : ''}` });
    if (c.piece) {
      const white = c.piece === c.piece.toUpperCase();
      cell.append(h('span', { class: `pc ${white ? 'w' : 'b'}`, text: GLYPH[c.piece.toLowerCase()] }));
    }
    const showFile = (flip ? c.r === 0 : c.r === 7), showRank = (flip ? c.f === 7 : c.f === 0);
    if (showFile) cell.append(h('span', { class: 'coord file', text: FILES[c.f] }));
    if (showRank) cell.append(h('span', { class: 'coord rank', text: String(8 - c.r) }));
    board.append(cell);
  }
  const svg = s('svg', { viewBox: '0 0 8 8', class: 'arrows', 'aria-hidden': 'true' });
  const defs = s('defs');
  for (const kind of ['played', 'best']) {
    defs.append(s('marker', { id: `ah-${kind}`, viewBox: '0 0 10 10', refX: 5, refY: 5, markerWidth: 3, markerHeight: 3, orient: 'auto-start-reverse' },
      s('path', { d: 'M0,0 L10,5 L0,10 z', class: `arrow-head ${kind}` })));
  }
  svg.append(defs);
  const center = (sq) => {
    const f = FILES.indexOf(sq[0]), r = 8 - +sq[1];
    return flip ? [7 - f + 0.5, 7 - r + 0.5] : [f + 0.5, r + 0.5];
  };
  for (const a of arrows) {
    if (!a.uci || a.uci.length < 4) continue;
    const [x1, y1] = center(a.uci.slice(0, 2)), [x2, y2] = center(a.uci.slice(2, 4));
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const shorten = 0.35;
    svg.append(s('line', { x1, y1, x2: x2 - ((x2 - x1) / len) * shorten, y2: y2 - ((y2 - y1) / len) * shorten, class: `arrow ${a.kind}`, 'marker-end': `url(#ah-${a.kind})` }));
  }
  return h('div', { class: 'board-wrap' }, board, svg);
}
