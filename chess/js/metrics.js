// Win%, accuracy, move classification, per-game summaries and aggregation.
// Pure module: runs in the browser and in node (tests).
import { phasesOf, phaseOfPly, balanceFor, playUci, openingFromEcoUrl } from './pgn.js?v=20261205b';

export const METRICS_VERSION = 4;
export const MATE = 10000;
const CP_CLAMP = 1000;

export const T = {
  inaccuracy: 5, mistake: 10, blunder: 20,       // Win% loss thresholds
  tacticGap: 15, tacticSecondMax: 85,            // tactical position
  found: 5, greatFind: 2, greatGap: 25,          // tactic outcomes
  missed: 10, punishOpp: 20, punishKeep: 10,     // missed / punished
  sacTolerance: 2, sacMaxBefore: 85, sacMinAfter: 40, sacMaterial: 2,
  exitOk: -50, convert: 200,
};

const clampCp = (cp) => Math.max(-CP_CLAMP, Math.min(CP_CLAMP, cp));
export const winPct = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clampCp(cp))) - 1);
export const moveAccuracy = (winLoss) =>
  Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * winLoss) - 3.1669));

/** Mean of the arithmetic and (floored) harmonic means: one blunder still hurts. */
export function gameAccuracy(accs) {
  if (!accs.length) return null;
  const mean = accs.reduce((a, b) => a + b, 0) / accs.length;
  const harm = accs.length / accs.reduce((a, b) => a + 1 / Math.max(10, b), 0);
  return (mean + harm) / 2;
}

export function classify(winLoss, isBest) {
  if (isBest) return 'best';
  if (winLoss >= T.blunder) return 'blunder';
  if (winLoss >= T.mistake) return 'mistake';
  if (winLoss >= T.inaccuracy) return 'inaccuracy';
  return 'good';
}

const familyOf = (name) => (name ? name.split(':')[0].trim() : 'Unknown');

/**
 * game: { color: 'w'|'b', result: 'win'|'draw'|'loss', ecoUrl }
 * parsed: output of parsePgn
 * evals: per position { s1, s2, best, pv } from the side to move's perspective (cp, mate mapped to ±MATE∓10n)
 * eco: EPD → [code, name]
 */
export function summarizeGame(game, parsed, evals, eco) {
  const { positions, moves } = parsed;
  const me = game.color;
  const ph = phasesOf(positions, eco);
  const name = ph.opening?.name || openingFromEcoUrl(game.ecoUrl) || 'Unknown';

  const s = {
    version: METRICS_VERSION,
    plies: moves.length,
    opening: { eco: ph.opening?.eco || '', name, family: familyOf(name) },
    phase: { opening: acc0(), middlegame: acc0(), endgame: acc0() },
    quiet: acc0(),
    counts: { opening: cnt0(), middlegame: cnt0(), endgame: cnt0() },
    classes: { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
    tactics: { total: 0, found: 0 },
    punish: { total: 0, done: 0 },
    accuracy: null, oppAccuracy: null, acpl: null,
    openingExitCp: null, endgameEntryCp: null,
    moments: [],
  };

  const myAccs = [], oppAccs = [];
  let cplSum = 0, cplN = 0;
  let prevOppLoss = 0;

  for (let i = 0; i < moves.length; i++) {
    const before = evals[i], after = evals[i + 1];
    if (!before || !after) break;
    const mover = moves[i].color;
    const winBefore = winPct(before.s1);
    const winAfter = 100 - winPct(after.s1);
    const winLoss = Math.max(0, winBefore - winAfter);
    const acc = moveAccuracy(winLoss);

    if (mover !== me) { oppAccs.push(acc); prevOppLoss = winLoss; continue; }

    const isBest = moves[i].uci === before.best;
    const cls = classify(winLoss, isBest);
    const phase = phaseOfPly(i, ph);
    myAccs.push(acc);
    cplSum += Math.max(0, clampCp(before.s1) + clampCp(after.s1)); cplN++;
    s.classes[cls]++;
    add(s.phase[phase], acc);
    if (cls === 'inaccuracy' || cls === 'mistake' || cls === 'blunder') s.counts[phase][cls]++;

    // Tactics: a clear gap between the best and second-best move, and the second-best isn't already winning.
    let tactical = false, gap = 0;
    // Plain recaptures (best move takes back on the square the opponent just captured on) don't count.
    const prev = moves[i - 1];
    const recapture = prev?.capture && before.best?.slice(2, 4) === prev.uci.slice(2, 4);
    if (before.s2 != null && !recapture) {
      const w2 = winPct(before.s2);
      gap = winBefore - w2;
      tactical = gap >= T.tacticGap && w2 <= T.tacticSecondMax;
    }
    if (tactical) {
      s.tactics.total++;
      if (winLoss < T.found) s.tactics.found++;
    } else if (phase === 'middlegame') {
      add(s.quiet, acc);
    }

    // Punishing the opponent's blunder.
    if (prevOppLoss >= T.punishOpp) {
      s.punish.total++;
      if (winLoss < T.punishKeep) s.punish.done++;
    }

    const base = {
      ply: i, moveNo: Math.floor(i / 2) + 1, color: mover, fen: positions[i].fen,
      san: moves[i].san, uci: moves[i].uci, best: before.best, pv: before.pv?.slice(0, 6) || [],
      winBefore: round1(winBefore), winAfter: round1(winAfter), cpBefore: before.s1, cpAfter: -after.s1, phase,
    };

    if (tactical && winLoss < T.greatFind && gap >= T.greatGap) {
      s.moments.push({ ...base, type: 'great' });
    } else if (cls === 'blunder') {
      s.moments.push({ ...base, type: tactical ? 'missed' : 'blunder' });
    } else if (tactical && winLoss >= T.missed) {
      s.moments.push({ ...base, type: 'missed' });
    }

    // Brilliant-style sacrifice: near-best move, not already winning, not losing afterwards,
    // and the engine line (opponent's reply + our follow-up) leaves us ≥ 2 points down.
    if (winLoss <= T.sacTolerance && winBefore <= T.sacMaxBefore && winAfter >= T.sacMinAfter && after.pv?.length >= 2) {
      const balBefore = balanceFor(positions[i].fen, me);
      const balLine = balanceFor(playUci(positions[i + 1].fen, after.pv, 2), me);
      if (balBefore - balLine >= T.sacMaterial) s.moments.push({ ...base, type: 'brilliant' });
    }
  }

  s.accuracy = gameAccuracy(myAccs);
  s.oppAccuracy = gameAccuracy(oppAccs);
  s.acpl = cplN ? cplSum / cplN : null;

  const pov = (idx) => (evals[idx] ? (positions[idx].fen.split(' ')[1] === me ? 1 : -1) * evals[idx].s1 : null);
  s.openingExitCp = pov(ph.openingEnd);
  if (ph.endgameStart >= 0 && ph.endgameStart < positions.length - 1) s.endgameEntryCp = pov(Math.max(ph.endgameStart, ph.openingEnd));
  return s;
}

function acc0() { return { sum: 0, n: 0 }; }
function cnt0() { return { inaccuracy: 0, mistake: 0, blunder: 0 }; }
function add(a, v) { a.sum += v; a.n++; }
function round1(x) { return Math.round(x * 10) / 10; }
const mean = (a) => (a.n ? a.sum / a.n : null);

/**
 * Aggregate summaries. items: [{ game, summary }] sorted by end_time ascending.
 */
export function aggregate(items) {
  const tot = {
    games: items.length,
    phase: { opening: acc0(), middlegame: acc0(), endgame: acc0() },
    quiet: acc0(), accuracy: acc0(), acpl: acc0(),
    tactics: { total: 0, found: 0 }, punish: { total: 0, done: 0 },
    exit: { total: 0, ok: 0 }, convert: { total: 0, won: 0 }, save: { total: 0, held: 0 },
    counts: { opening: cnt0(), middlegame: cnt0(), endgame: cnt0() },
    results: { win: 0, draw: 0, loss: 0 },
  };
  const openings = new Map();
  for (const { game, summary: s } of items) {
    tot.results[game.result]++;
    for (const p of ['opening', 'middlegame', 'endgame']) {
      tot.phase[p].sum += s.phase[p].sum; tot.phase[p].n += s.phase[p].n;
      for (const k of ['inaccuracy', 'mistake', 'blunder']) tot.counts[p][k] += s.counts[p][k];
    }
    tot.quiet.sum += s.quiet.sum; tot.quiet.n += s.quiet.n;
    if (s.accuracy != null) add(tot.accuracy, s.accuracy);
    if (s.acpl != null) add(tot.acpl, s.acpl);
    tot.tactics.total += s.tactics.total; tot.tactics.found += s.tactics.found;
    tot.punish.total += s.punish.total; tot.punish.done += s.punish.done;
    if (s.openingExitCp != null) { tot.exit.total++; if (s.openingExitCp >= T.exitOk) tot.exit.ok++; }
    if (s.endgameEntryCp != null) {
      if (s.endgameEntryCp >= T.convert) { tot.convert.total++; if (game.result === 'win') tot.convert.won++; }
      if (s.endgameEntryCp <= -T.convert) { tot.save.total++; if (game.result !== 'loss') tot.save.held++; }
    }
    const key = s.opening.family;
    if (!openings.has(key)) openings.set(key, { family: key, games: 0, win: 0, draw: 0, loss: 0, acc: acc0(), exit: acc0() });
    const o = openings.get(key);
    o.games++; o[game.result]++;
    if (s.phase.opening.n) add(o.acc, s.phase.opening.sum / s.phase.opening.n);
    if (s.openingExitCp != null) add(o.exit, Math.max(-CP_CLAMP, Math.min(CP_CLAMP, s.openingExitCp)));
  }
  const pct = (a, b) => (b ? (100 * a) / b : null);
  return {
    games: tot.games,
    results: tot.results,
    scores: {
      openings: mean(tot.phase.opening),
      tactics: pct(tot.tactics.found, tot.tactics.total),
      strategy: mean(tot.quiet),
      endgames: mean(tot.phase.endgame),
      accuracy: mean(tot.accuracy),
    },
    acpl: mean(tot.acpl),
    middlegame: mean(tot.phase.middlegame),
    tactics: tot.tactics, punish: tot.punish,
    exitRate: pct(tot.exit.ok, tot.exit.total), exit: tot.exit,
    convertRate: pct(tot.convert.won, tot.convert.total), convert: tot.convert,
    saveRate: pct(tot.save.held, tot.save.total), save: tot.save,
    counts: tot.counts,
    openings: [...openings.values()].map((o) => ({
      family: o.family, games: o.games, win: o.win, draw: o.draw, loss: o.loss,
      score: (100 * (o.win + 0.5 * o.draw)) / o.games,
      accuracy: mean(o.acc), exitCp: mean(o.exit),
    })).sort((a, b) => b.games - a.games),
  };
}

/** Per-game score series for trend charts (null where a game has no moves in that bucket). */
export function gameSeries(s) {
  return {
    openings: mean(s.phase.opening),
    tactics: s.tactics.total ? (100 * s.tactics.found) / s.tactics.total : null,
    strategy: mean(s.quiet),
    endgames: mean(s.phase.endgame),
    accuracy: s.accuracy,
  };
}

/**
 * Rolling mean over the last `w` non-null values. Stays null until `minN` values have been seen,
 * so a line doesn't start from a single noisy game.
 */
export function rolling(values, w = 10, minN = 1) {
  const out = [];
  const buf = [];
  for (const v of values) {
    if (v != null) { buf.push(v); if (buf.length > w) buf.shift(); }
    out.push(buf.length >= minN ? buf.reduce((a, b) => a + b, 0) / buf.length : null);
  }
  return out;
}
