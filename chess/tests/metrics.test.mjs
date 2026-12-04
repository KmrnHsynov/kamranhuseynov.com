// Node tests for the pure logic. Run: node tests/metrics.test.mjs [path/to/month.json username]
// With a month.json (raw PubAPI month), also runs a real end-to-end analysis with the npm Stockfish build
// if it is installed next to this repo (STOCKFISH_INDEX env var → path to stockfish/index.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parsePgn, phasesOf, phaseOfPly, materialOf, balanceFor, playUci, openingFromEcoUrl } from '../js/pgn.js';
import { winPct, moveAccuracy, gameAccuracy, classify, summarizeGame, aggregate, rolling } from '../js/metrics.js';
import { parseInfo, Engine, analyseGame } from '../js/engine.js';
import { normalizeGame, isPastMonth } from '../js/api.js';

const eco = JSON.parse(readFileSync(new URL('../data/eco.json', import.meta.url)));
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ok', name); };

test('win% is symmetric and bounded', () => {
  assert.equal(winPct(0), 50);
  assert.ok(Math.abs(winPct(300) + winPct(-300) - 100) < 1e-9);
  assert.ok(winPct(99999) < 100 && winPct(99999) === winPct(1000));
});

test('accuracy curve', () => {
  assert.ok(moveAccuracy(0) > 99.9);
  assert.equal(moveAccuracy(100), 0);
  assert.ok(gameAccuracy([90, 90, 0]) < 60, 'one zero drags game accuracy down');
});

test('classification thresholds', () => {
  assert.equal(classify(0, true), 'best');
  assert.equal(classify(4.9, false), 'good');
  assert.equal(classify(5, false), 'inaccuracy');
  assert.equal(classify(10, false), 'mistake');
  assert.equal(classify(25, false), 'blunder');
});

test('material and endgame detection', () => {
  const start = materialOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  assert.deepEqual(start.w, { total: 39, nonPawn: 31 });
  assert.equal(balanceFor('4k3/8/8/8/8/8/8/R3K3 w - - 0 1', 'b'), -5);
  const parsed = parsePgn('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 *');
  const ph = phasesOf(parsed.positions, eco);
  assert.equal(ph.endgameStart, -1);
  assert.match(ph.opening.name, /Ruy Lopez/);
  assert.equal(phaseOfPly(0, ph), 'opening');
});

test('uci line playing and eco url names', () => {
  const fen = playUci('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', ['e2e4', 'e7e5', 'zzzz'], 3);
  assert.ok(fen.startsWith('rnbqkbnr/pppp1ppp/8/4p3/4P3'));
  assert.equal(openingFromEcoUrl('https://www.chess.com/openings/Sicilian-Defense-Najdorf-6.Be3'), 'Sicilian Defense Najdorf');
});

test('UCI info parsing incl. mate', () => {
  assert.deepEqual(parseInfo('info depth 10 multipv 1 score cp -35 nodes 1 pv e2e4 e7e5'), { score: -35, pv: ['e2e4', 'e7e5'] });
  assert.equal(parseInfo('info depth 5 multipv 1 score mate 2 nodes 1 pv a1a8').score, 9980);
  assert.equal(parseInfo('info depth 5 multipv 1 score mate -3 nodes 1 pv a1a8').score, -9970);
});

test('past-month detection', () => {
  const now = new Date(Date.UTC(2026, 11, 5));
  assert.equal(isPastMonth('2026/11', now), true);
  assert.equal(isPastMonth('2026/12', now), false);
});

test('synthetic game: blunder and sacrifice detection', () => {
  // Scholar's-mate style: black blunders with 3...Nf6??, white mates.
  const parsed = parsePgn('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0');
  const n = parsed.positions.length;
  // Hand-made evals (side to move POV): flat until 3...Nf6 which allows mate.
  const evals = Array.from({ length: n }, (_, i) => ({ s1: i % 2 ? -30 : 30, s2: i % 2 ? -40 : 20, best: 'a1a1', pv: [] }));
  evals[5] = { s1: -60, s2: -70, best: 'g7g6', pv: ['g7g6'] }; // black to move before 3...Nf6
  evals[6] = { s1: 9990, s2: 50, best: 'h5f7', pv: ['h5f7'] }; // white to move: mate in 1
  evals[7] = { s1: -10000, s2: null, best: null, pv: [] };
  const sBlack = summarizeGame({ color: 'b', result: 'loss' }, parsed, evals, eco);
  assert.equal(sBlack.classes.blunder, 1);
  assert.ok(sBlack.moments.some((m) => m.type === 'blunder' && m.san === 'Nf6'));
  const sWhite = summarizeGame({ color: 'w', result: 'win' }, parsed, evals, eco);
  assert.equal(sWhite.tactics.total, 1);
  assert.equal(sWhite.tactics.found, 1);
  assert.equal(sWhite.punish.done, 1);
  const agg = aggregate([{ game: { result: 'win' }, summary: sWhite }]);
  assert.equal(agg.scores.tactics, 100);
});

test('rolling mean skips nulls', () => {
  assert.deepEqual(rolling([10, null, 20, 30], 2), [10, 10, 15, 25]);
});

test('rolling mean waits for a minimum sample', () => {
  assert.deepEqual(rolling([10, null, 20, 30, 40], 3, 3), [null, null, null, 20, 30]);
});

console.log(`${passed} unit tests passed`);

// ---- optional end-to-end run against real games + real engine ----
const [monthPath, user] = process.argv.slice(2);
const sfIndex = process.env.STOCKFISH_INDEX;
if (monthPath && user && sfIndex) {
  const require = createRequire(import.meta.url);
  const init = require(sfIndex);
  const sf = await init('lite-single');
  const transport = {
    send: (c) => sf.sendCommand(c),
    onLine: (f) => { sf.listener = f; },
    terminate: () => sf.terminate?.(),
  };
  const engine = await new Engine(transport).init();
  const raw = JSON.parse(readFileSync(monthPath, 'utf8')).games;
  const games = raw.map((g) => normalizeGame(g, user)).filter(Boolean).slice(0, 3);
  const items = [];
  for (const g of games) {
    const parsed = parsePgn(g.pgn);
    const t = Date.now();
    const evals = await analyseGame(engine, parsed.positions, 12);
    const s = summarizeGame(g, parsed, evals, eco);
    items.push({ game: g, summary: s });
    console.log(`${g.url} ${g.color} ${g.result} plies=${s.plies} ${Date.now() - t}ms acc=${s.accuracy?.toFixed(1)} (chess.com ${g.chesscomAccuracy}) opening="${s.opening.name}" tactics=${s.tactics.found}/${s.tactics.total} moments=${s.moments.map((m) => m.type + ':' + m.moveNo + m.san).join(',')}`);
  }
  console.log(JSON.stringify(aggregate(items).scores));
  process.exit(0);
}
