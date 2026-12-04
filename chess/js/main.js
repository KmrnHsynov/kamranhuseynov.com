// UI controller: sync, filters, rendering.
import { Chess } from '../vendor/chess.js';
import * as db from './db.js';
import { fetchArchives, fetchMonth, monthKey, isPastMonth, normalizeGame, ApiError } from './api.js';
import { parsePgn } from './pgn.js';
import { summarizeGame, aggregate, gameSeries, rolling, METRICS_VERSION } from './metrics.js';
import { EnginePool } from './engine.js';
import { lineChart, inlineBar } from './charts.js';
import { renderBoard } from './board.js';
import { h, fmt, safeGameUrl } from './dom.js';

// Categorical slots, validated for CVD separation on the white card surface (legend + table view give contrast relief).
const C = ['#257de0', '#f47230', '#00b894', '#f2a600'];
const TIME_CLASS_COLOR = { bullet: C[0], blitz: C[1], rapid: C[2], daily: C[3] };
const SCORE_SERIES = [
  { key: 'openings', label: 'Openings', color: C[0] },
  { key: 'tactics', label: 'Tactics', color: C[1] },
  { key: 'strategy', label: 'Strategy', color: C[2] },
  { key: 'endgames', label: 'Endgames', color: C[3] },
];
const MOMENT_LABEL = { brilliant: 'Sacrifice', great: 'Great find', missed: 'Missed tactic', blunder: 'Blunder' };
const LS_USER = 'chess-analytics:lastUser';

const $ = (id) => document.getElementById(id);
const state = {
  username: null,
  games: [],
  analyses: new Map(),
  filters: { timeClass: 'all', period: 'all', color: 'all', rated: true },
  momentType: 'all',
  selectedMoment: null,
  openingSort: { key: 'games', dir: -1 },
  pool: null,
  busy: false,
};
let eco = null;

// ---------- loading ----------

async function loadEco() {
  if (!eco) eco = await (await fetch('data/eco.json')).json();
  return eco;
}

async function loadUser(username) {
  state.username = username;
  state.games = await db.allByUser('games', username);
  const recs = await db.allByUser('analyses', username);
  state.analyses = new Map(recs.map((r) => [r.url, r]));
  // Recompute summaries if the metric definitions changed (engine output is reused).
  const stale = recs.filter((r) => r.summary?.version !== METRICS_VERSION);
  if (stale.length) {
    await loadEco();
    const byUrl = new Map(state.games.map((g) => [g.url, g]));
    for (const r of stale) {
      const g = byUrl.get(r.url);
      const parsed = g && parsePgn(g.pgn);
      if (parsed) r.summary = summarizeGame(g, parsed, r.evals, eco);
    }
    await db.putMany('analyses', stale);
  }
}

// ---------- sync ----------

function poolSize() {
  return Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
}

async function sync(username, count, depth) {
  setError(null);
  setBusy(true);
  try {
    if (location.protocol === 'file:') throw new Error('Open this page through a web server (e.g. "python3 -m http.server"); browsers block the engine on file:// URLs.');
    await loadEco();
    setProgress('Fetching game archive list…', 0);
    const archives = await fetchArchives(username);
    if (!archives.length) throw new ApiError('This player has no games on Chess.com yet.');

    let collected = 0;
    for (const url of [...archives].reverse()) {
      if (collected >= count) break;
      const key = monthKey(url);
      const cacheKey = `${username}/${key}`;
      const cached = await db.get('archives', cacheKey);
      if (cached?.complete) { collected += cached.count; continue; }
      setProgress(`Downloading games from ${key}…`, 0);
      const games = (await fetchMonth(url)).map((g) => normalizeGame(g, username)).filter(Boolean);
      await db.putMany('games', games);
      await db.put('archives', { key: cacheKey, count: games.length, complete: isPastMonth(key), fetchedAt: Date.now() });
      collected += games.length;
    }
    await loadUser(username);
    localStorage.setItem(LS_USER, username);
    showDashboard();

    const recent = [...state.games].sort((a, b) => b.endTime - a.endTime).slice(0, count);
    const jobs = [];
    for (const game of recent) {
      if (state.analyses.has(game.url)) continue;
      try {
        const parsed = parsePgn(game.pgn);
        if (parsed) jobs.push({ game, parsed, positions: parsed.positions });
      } catch { /* unparsable PGN: skip */ }
    }
    if (!jobs.length) { setProgress('Everything is already analysed.', 1); return; }

    state.pool ??= new EnginePool(poolSize());
    setProgress(`Starting ${state.pool.size} Stockfish engine${state.pool.size > 1 ? 's' : ''}…`, 0);
    await withTimeout(state.pool.start(), 30000, 'The chess engine failed to start in this browser.');

    let done = 0, lastRender = 0;
    const total = jobs.length;
    await state.pool.run(jobs, depth, {
      onProgress: (partial) => setProgress(`Analysed ${done} / ${total} games`, (done + partial) / total),
      onJobDone: async (job, evals) => {
        const summary = summarizeGame(job.game, job.parsed, evals, eco);
        const rec = { url: job.game.url, username, depth, evals, summary, analysedAt: Date.now() };
        await db.put('analyses', rec);
        state.analyses.set(rec.url, rec);
        done++;
        setProgress(`Analysed ${done} / ${total} games`, done / total);
        if (Date.now() - lastRender > 1500) { lastRender = Date.now(); render(); }
      },
    });
    setProgress(state.pool.cancelled ? `Stopped after ${done} / ${total} games.` : `Done: analysed ${done} new game${done === 1 ? '' : 's'}.`, 1);
  } catch (err) {
    setError(err instanceof ApiError || err instanceof Error ? err.message : String(err));
  } finally {
    setBusy(false);
    if (state.username) render();
  }
}

function withTimeout(p, ms, msg) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);
}

// ---------- UI state ----------

function setBusy(b) {
  state.busy = b;
  for (const el of $('syncForm').elements) el.disabled = b;
  $('cancelBtn').hidden = !b;
  if (b) $('progress').hidden = false;
}

function setProgress(text, frac) {
  $('progress').hidden = false;
  $('progressText').textContent = text;
  $('progressFill').style.width = `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%`;
}

function setError(msg) {
  $('error').hidden = !msg;
  $('error').textContent = msg || '';
}

function showDashboard() {
  $('empty').hidden = true;
  $('dashboard').hidden = false;
}

// ---------- filtering ----------

function filteredGames() {
  const f = state.filters;
  const since = f.period === 'all' ? 0 : Date.now() - +f.period * 864e5;
  return state.games
    .filter((g) => (f.timeClass === 'all' || g.timeClass === f.timeClass)
      && (f.color === 'all' || g.color === f.color)
      && (!f.rated || g.rated)
      && g.endTime >= since)
    .sort((a, b) => a.endTime - b.endTime);
}

// ---------- render ----------

function render() {
  if (!state.username) return;
  const games = filteredGames();
  const items = games.filter((g) => state.analyses.has(g.url)).map((g) => ({ game: g, summary: state.analyses.get(g.url).summary }));
  const agg = aggregate(items);
  $('filterSummary').textContent = `${state.username} · ${items.length} analysed of ${games.length} games`;
  renderTiles(agg, items);
  renderRating(games);
  renderTrend(items);
  renderErrors(agg);
  renderConversion(agg);
  renderOpenings(agg);
  renderMoments(items);
  renderGames(items);
}

function renderTiles(agg, items) {
  const half = Math.floor(items.length / 2);
  const earlier = items.length >= 10 ? aggregate(items.slice(0, half)).scores : null;
  const later = items.length >= 10 ? aggregate(items.slice(half)).scores : null;
  const t = agg.tactics, c = agg.convert;
  const tiles = [
    ['Openings', 'openings', agg.exitRate != null ? `Left the book at ≥ −0.5 in ${fmt.pct(agg.exitRate)} of games` : 'Opening-phase accuracy'],
    ['Tactics', 'tactics', t.total ? `${t.found} of ${t.total} tactical shots found` : 'No tactical positions yet'],
    ['Strategy', 'strategy', 'Accuracy in quiet middlegame positions'],
    ['Endgames', 'endgames', c.total ? `Converted ${c.won} of ${c.total} winning endgames` : 'Endgame-phase accuracy'],
    ['Accuracy', 'accuracy', agg.acpl != null ? `Average centipawn loss ${fmt.num(agg.acpl, 0)}` : 'All your moves'],
  ];
  $('tiles').replaceChildren(...tiles.map(([label, key, sub]) => {
    const v = agg.scores[key];
    const delta = earlier && later && earlier[key] != null && later[key] != null ? later[key] - earlier[key] : null;
    return h('div', { class: `tile${key === 'accuracy' ? ' tile-accent' : ''}` },
      h('div', { class: 'tile-label', text: label }),
      h('div', { class: 'tile-value' }, v == null ? '—' : v.toFixed(key === 'tactics' ? 0 : 1), v != null && key === 'tactics' ? h('small', { text: '%' }) : null),
      delta != null ? h('div', { class: `tile-delta ${delta >= 0.05 ? 'up' : delta <= -0.05 ? 'down' : 'flat'}`, title: 'Later half vs earlier half of the analysed games in this period' },
        h('span', { 'aria-hidden': 'true', text: delta >= 0.05 ? '▲' : delta <= -0.05 ? '▼' : '■' }),
        ` ${delta >= 0 ? '+' : '−'}${Math.abs(delta).toFixed(1)} vs earlier games`) : null,
      h('div', { class: 'tile-sub', text: sub }));
  }));
}

function renderRating(games) {
  const classes = ['bullet', 'blitz', 'rapid', 'daily'].filter((tc) => games.some((g) => g.timeClass === tc && g.rating));
  const series = classes.map((tc) => ({
    label: tc[0].toUpperCase() + tc.slice(1),
    color: TIME_CLASS_COLOR[tc],
    points: games.filter((g) => g.timeClass === tc && g.rating).map((g) => ({ x: g.endTime, y: g.rating })),
  }));
  $('ratingChart').replaceChildren(lineChart(series, { width: $('ratingChart').clientWidth, title: 'Rating over time by time control', emptyText: 'Need at least two games in this filter.' }));
}

function renderTrend(items) {
  const per = items.map((it) => gameSeries(it.summary));
  const series = SCORE_SERIES.map((sr) => {
    const vals = rolling(per.map((p) => p[sr.key]), 10);
    return { label: sr.label, color: sr.color, points: items.map((it, i) => ({ x: it.game.endTime, y: vals[i] })) };
  });
  $('trendChart').replaceChildren(lineChart(series, { width: $('trendChart').clientWidth, yFormat: (v) => v.toFixed(0), title: 'Scores over time', emptyText: 'Analyse at least two games to see trends.' }));
}

function renderErrors(agg) {
  const n = agg.games || 1;
  const phases = [['opening', 'Opening'], ['middlegame', 'Middlegame'], ['endgame', 'Endgame']];
  const kinds = [['inaccuracy', 'Inaccuracies'], ['mistake', 'Mistakes'], ['blunder', 'Blunders']];
  const max = Math.max(0.01, ...phases.flatMap(([p]) => kinds.map(([k]) => agg.counts[p][k] / n)));
  $('errorsTable').replaceChildren(h('div', { class: 'table-scroll' }, h('table', { class: 'data' },
    h('thead', {}, h('tr', {}, h('th', { text: 'Phase' }), kinds.map(([, l]) => h('th', { text: l })))),
    h('tbody', {}, phases.map(([p, label]) => h('tr', {}, h('th', { scope: 'row', text: label }),
      kinds.map(([k]) => { const v = agg.counts[p][k] / n; return h('td', {}, inlineBar(v, max, agg.games ? v.toFixed(2) : '—')); })))))));
}

function renderConversion(agg) {
  const r = agg.results, n = agg.games;
  const row = (label, value, detail) => h('div', { class: 'stat-row' }, h('span', { class: 'stat-label', text: label }), h('strong', { text: value }), h('span', { class: 'stat-detail', text: detail }));
  $('conversion').replaceChildren(
    n ? h('div', { class: 'wdl', role: 'img', 'aria-label': `${r.win} wins, ${r.draw} draws, ${r.loss} losses` },
      h('span', { class: 'wdl-w', style: { flexGrow: r.win } }), h('span', { class: 'wdl-d', style: { flexGrow: r.draw } }), h('span', { class: 'wdl-l', style: { flexGrow: r.loss } })) : null,
    h('div', { class: 'wdl-legend' },
      h('span', {}, h('i', { class: 'wdl-w' }), `${r.win} won`), h('span', {}, h('i', { class: 'wdl-d' }), `${r.draw} drawn`), h('span', {}, h('i', { class: 'wdl-l' }), `${r.loss} lost`)),
    row('Winning endgames converted', fmt.pct(agg.convertRate), agg.convert.total ? `${agg.convert.won} / ${agg.convert.total} (entered at ≥ +2.0)` : 'none yet'),
    row('Losing endgames saved', fmt.pct(agg.saveRate), agg.save.total ? `${agg.save.held} / ${agg.save.total} (entered at ≤ −2.0)` : 'none yet'),
    row('Opponent blunders punished', fmt.pct(agg.punish.total ? (100 * agg.punish.done) / agg.punish.total : null), agg.punish.total ? `${agg.punish.done} / ${agg.punish.total}` : 'none yet'),
    row('Middlegame accuracy (all)', fmt.num(agg.middlegame), 'tactical + quiet moves'),
  );
}

function renderOpenings(agg) {
  const cols = [
    ['family', 'Opening', (o) => o.family],
    ['games', 'Games', (o) => String(o.games)],
    ['score', 'Score', (o) => fmt.pct(o.score)],
    ['wdl', 'W / D / L', (o) => `${o.win} / ${o.draw} / ${o.loss}`],
    ['accuracy', 'Opening accuracy', (o) => fmt.num(o.accuracy)],
    ['exitCp', 'Eval leaving book', (o) => fmt.pawns(o.exitCp)],
  ];
  const { key, dir } = state.openingSort;
  const rows = [...agg.openings].sort((a, b) => {
    const av = key === 'wdl' ? a.win : a[key], bv = key === 'wdl' ? b.win : b[key];
    if (typeof av === 'string') return dir * av.localeCompare(bv);
    return dir * ((av ?? -Infinity) - (bv ?? -Infinity));
  }).slice(0, 30);
  if (!rows.length) { $('openings').replaceChildren(h('p', { class: 'muted', text: 'No analysed games in this filter.' })); return; }
  const maxGames = Math.max(...rows.map((o) => o.games));
  $('openings').replaceChildren(h('table', { class: 'data' },
    h('thead', {}, h('tr', {}, cols.map(([k, label]) => h('th', { 'aria-sort': k === key ? (dir > 0 ? 'ascending' : 'descending') : 'none' },
      h('button', { class: 'sort', text: label + (k === key ? (dir > 0 ? ' ↑' : ' ↓') : ''), onclick: () => {
        state.openingSort = { key: k, dir: k === key ? -dir : k === 'family' ? 1 : -1 }; renderOpenings(agg);
      } }))))),
    h('tbody', {}, rows.map((o) => h('tr', {}, cols.map(([k, , f]) => h('td', { class: k === 'family' ? 'name' : 'num' },
      k === 'games' ? inlineBar(o.games, maxGames, String(o.games)) : f(o))))))));
}

function sanOf(fen, uci) {
  if (!uci) return '—';
  try { return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san; } catch { return uci; }
}

function renderMoments(items) {
  const all = items.flatMap((it) => it.summary.moments.map((m) => ({ ...m, game: it.game }))).reverse();
  const counts = all.reduce((a, m) => ((a[m.type] = (a[m.type] || 0) + 1), a), {});
  for (const b of $('momentFilter').querySelectorAll('button')) {
    const v = b.dataset.v;
    b.textContent = `${v === 'all' ? 'All' : MOMENT_LABEL[v] + 's'} ${v === 'all' ? all.length : counts[v] || 0}`;
  }
  const list = all.filter((m) => state.momentType === 'all' || m.type === state.momentType).slice(0, 80);
  if (!list.length) {
    $('momentList').replaceChildren(h('li', { class: 'muted', text: 'No moments of this kind in the current filter.' }));
    $('momentBoard').replaceChildren();
    return;
  }
  const id = (m) => `${m.game.url}#${m.ply}`;
  if (!state.selectedMoment || !list.some((m) => id(m) === state.selectedMoment)) state.selectedMoment = id(list[0]);
  $('momentList').replaceChildren(...list.map((m) => h('li', {},
    h('button', { class: `moment${id(m) === state.selectedMoment ? ' on' : ''}`, onclick: () => { state.selectedMoment = id(m); renderMoments(items); } },
      h('span', { class: `badge ${m.type}`, text: MOMENT_LABEL[m.type] }),
      h('span', { class: 'moment-move', text: `${m.moveNo}${m.color === 'w' ? '.' : '…'} ${m.san}` }),
      h('span', { class: 'moment-meta', text: `vs ${m.game.opponent} · ${fmt.date(m.game.endTime)}` })))));
  const m = list.find((x) => id(x) === state.selectedMoment);
  const arrows = [{ uci: m.uci, kind: 'played' }];
  if (m.best && m.best !== m.uci) arrows.push({ uci: m.best, kind: 'best' });
  const link = safeGameUrl(m.game.url);
  $('momentBoard').replaceChildren(
    renderBoard(m.fen, { flip: m.game.color === 'b', arrows }),
    h('div', { class: 'moment-info' },
      h('div', { class: 'moment-title' }, h('span', { class: `badge ${m.type}`, text: MOMENT_LABEL[m.type] }), ` Move ${m.moveNo}${m.color === 'w' ? '.' : '…'} ${m.san}`),
      h('dl', {},
        h('dt', { text: 'You played' }), h('dd', { text: m.san }),
        h('dt', { text: 'Engine best' }), h('dd', { text: m.best === m.uci ? `${m.san} (same)` : sanOf(m.fen, m.best) }),
        h('dt', { text: 'Engine line' }), h('dd', { class: 'mono', text: lineSan(m.fen, m.pv) }),
        h('dt', { text: 'Win chance' }), h('dd', { text: `${m.winBefore.toFixed(0)}% → ${m.winAfter.toFixed(0)}%` }),
        h('dt', { text: 'Eval' }), h('dd', { text: `${fmt.pawns(m.cpBefore)} → ${fmt.pawns(m.cpAfter)}` }),
        h('dt', { text: 'Phase' }), h('dd', { text: m.phase })),
      link ? h('a', { href: link, target: '_blank', rel: 'noopener', class: 'btn-link', text: `Open game vs ${m.game.opponent} ↗` }) : null));
}

function lineSan(fen, pv) {
  if (!pv?.length) return '—';
  const c = new Chess(fen);
  const out = [];
  for (const u of pv.slice(0, 6)) {
    try { out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; }
  }
  return out.join(' ');
}

function renderGames(items) {
  const rows = [...items].reverse().slice(0, 100);
  if (!rows.length) { $('games').replaceChildren(h('p', { class: 'muted', text: 'No analysed games in this filter.' })); return; }
  $('games').replaceChildren(h('table', { class: 'data' },
    h('thead', {}, h('tr', {}, ['Date', 'Type', 'Color', 'Opponent', 'Result', 'Accuracy', 'Chess.com', 'Opening', ''].map((t) => h('th', { text: t })))),
    h('tbody', {}, rows.map(({ game: g, summary: s }) => {
      const link = safeGameUrl(g.url);
      return h('tr', {},
        h('td', { text: fmt.date(g.endTime) }),
        h('td', { text: g.timeClass }),
        h('td', {}, h('span', { class: `color-dot ${g.color}`, 'aria-hidden': 'true' }), g.color === 'w' ? 'White' : 'Black'),
        h('td', { class: 'name', text: `${g.opponent} (${g.opponentRating ?? '?'})` }),
        h('td', {}, h('span', { class: `result ${g.result}`, text: g.result })),
        h('td', { class: 'num', text: fmt.num(s.accuracy) }),
        h('td', { class: 'num muted', text: g.chesscomAccuracy != null ? fmt.num(g.chesscomAccuracy) : '—' }),
        h('td', { class: 'name', text: s.opening.name }),
        h('td', {}, link ? h('a', { href: link, target: '_blank', rel: 'noopener', 'aria-label': `Open game vs ${g.opponent} on Chess.com`, text: '↗' }) : null));
    }))));
}

// ---------- events ----------

function wireSeg(container, onPick) {
  container.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    for (const x of container.querySelectorAll('button')) x.classList.toggle('on', x === b);
    onPick(b.dataset.v);
  });
}

for (const seg of document.querySelectorAll('.filters .seg')) {
  wireSeg(seg, (v) => { state.filters[seg.dataset.filter] = v; render(); });
}
wireSeg($('momentFilter'), (v) => { state.momentType = v; state.selectedMoment = null; render(); });
$('ratedOnly').addEventListener('change', (e) => { state.filters.rated = e.target.checked; render(); });

$('syncForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (state.busy) return;
  const username = $('username').value.trim().toLowerCase();
  sync(username, +$('gameCount').value, +$('depth').value);
});
$('cancelBtn').addEventListener('click', () => state.pool?.cancel());

$('exportBtn').addEventListener('click', () => {
  const data = state.games.map((g) => ({ ...g, analysis: state.analyses.get(g.url)?.summary || null }));
  const blob = new Blob([JSON.stringify({ username: state.username, exportedAt: new Date().toISOString(), games: data }, null, 1)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `chess-analytics-${state.username}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('clearBtn').addEventListener('click', async () => {
  if (!state.username || state.busy) return;
  if (!confirm(`Delete all cached games and analyses for "${state.username}" from this browser?`)) return;
  await db.clearUser(state.username);
  localStorage.removeItem(LS_USER);
  state.username = null; state.games = []; state.analyses = new Map();
  $('dashboard').hidden = true; $('empty').hidden = false; $('progress').hidden = true;
});

let resizeTimer = 0, lastWidth = innerWidth;
addEventListener('resize', () => {
  if (innerWidth === lastWidth) return;
  lastWidth = innerWidth;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (state.username && !$('dashboard').hidden) render(); }, 200);
});

// ---------- boot ----------

(async function boot() {
  const param = new URLSearchParams(location.search).get('u');
  const last = (param || localStorage.getItem(LS_USER) || '').toLowerCase();
  if (!last) return;
  $('username').value = last;
  try {
    await loadUser(last);
    if (state.games.length) { showDashboard(); render(); }
  } catch (err) {
    setError(`Couldn't open local storage: ${err.message}`);
  }
})();
