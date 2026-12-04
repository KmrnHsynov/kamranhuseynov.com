// PGN → positions with material counts and phase boundaries.
// Pure module: runs in the browser and in node (tests).
import { Chess } from '../vendor/chess.js?v=20261205b';

const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const OPENING_PLY_CAP = 30;
export const OPENING_FALLBACK_PLIES = 8;
export const ENDGAME_NONPAWN_LIMIT = 13;

export const epdOf = (fen) => fen.split(' ').slice(0, 4).join(' ');

/** Material from a FEN: { w: {total, nonPawn}, b: {total, nonPawn} } */
export function materialOf(fen) {
  const m = { w: { total: 0, nonPawn: 0 }, b: { total: 0, nonPawn: 0 } };
  for (const ch of fen.split(' ')[0]) {
    const lower = ch.toLowerCase();
    if (!(lower in VALUES)) continue;
    const side = ch === lower ? 'b' : 'w';
    const v = VALUES[lower];
    m[side].total += v;
    if (lower !== 'p') m[side].nonPawn += v;
  }
  return m;
}

/** Material balance (player − opponent, pawns included) for `color` ('w'|'b'). */
export function balanceFor(fen, color) {
  const m = materialOf(fen);
  const opp = color === 'w' ? 'b' : 'w';
  return m[color].total - m[opp].total;
}

/**
 * Parse a PGN into positions. positions[i] is the position before ply i;
 * positions[n] is the final position. moves[i] goes from positions[i] to positions[i+1].
 */
export function parsePgn(pgn) {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const hist = chess.history({ verbose: true });
  if (!hist.length) return null;
  const positions = [hist[0].before, ...hist.map((m) => m.after)].map((fen) => ({ fen }));
  const moves = hist.map((m) => ({
    san: m.san,
    uci: m.from + m.to + (m.promotion || ''),
    color: m.color,
    capture: !!m.captured,
  }));
  const last = positions[positions.length - 1];
  last.checkmate = chess.isCheckmate();
  last.stalemate = chess.isStalemate() || chess.isInsufficientMaterial();
  return { positions, moves, headers: chess.getHeaders() };
}

/** Phase boundaries. eco: map EPD → [code, name]. */
export function phasesOf(positions, eco) {
  let openingEnd = 0;
  let opening = null;
  const cap = Math.min(OPENING_PLY_CAP, positions.length - 1);
  for (let i = 1; i <= cap; i++) {
    const hit = eco[epdOf(positions[i].fen)];
    if (hit) { openingEnd = i; opening = { eco: hit[0], name: hit[1] }; }
  }
  if (!openingEnd) openingEnd = Math.min(OPENING_FALLBACK_PLIES, positions.length - 1);

  let endgameStart = -1;
  for (let i = 0; i < positions.length; i++) {
    const m = materialOf(positions[i].fen);
    if (m.w.nonPawn <= ENDGAME_NONPAWN_LIMIT && m.b.nonPawn <= ENDGAME_NONPAWN_LIMIT) { endgameStart = i; break; }
  }
  return { openingEnd, endgameStart, opening };
}

/** Phase of the move played from positions[ply]. */
export function phaseOfPly(ply, { openingEnd, endgameStart }) {
  if (ply < openingEnd) return 'opening';
  if (endgameStart >= 0 && ply >= endgameStart) return 'endgame';
  return 'middlegame';
}

/** Play up to `count` UCI moves from `fen`; returns the resulting FEN (stops at an illegal move). */
export function playUci(fen, ucis, count) {
  const c = new Chess(fen);
  for (const u of ucis.slice(0, count)) {
    try {
      c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    } catch { break; }
  }
  return c.fen();
}

/** "https://www.chess.com/openings/Sicilian-Defense-Najdorf-6.Be3" → "Sicilian Defense Najdorf" */
export function openingFromEcoUrl(url) {
  if (!url) return null;
  const slug = decodeURIComponent(url.split('/openings/')[1] || '');
  if (!slug) return null;
  return slug.replace(/-\d.*$/, '').replace(/-/g, ' ').trim() || null;
}
