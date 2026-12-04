// UCI wrapper around a Stockfish transport, plus a pool that analyses whole games.
// Transport: { send(cmd), onLine(cb), terminate() }. Browser: Web Worker. Node tests: stockfish npm build.
import { MATE } from './metrics.js?v=20261205b';

export const ENGINE_PATH = 'engine/stockfish-18-lite-single.js';

export function workerTransport(path = ENGINE_PATH) {
  const w = new Worker(path);
  let cb = () => {};
  w.onmessage = (e) => cb(String(e.data));
  return { send: (c) => w.postMessage(c), onLine: (f) => { cb = f; }, terminate: () => w.terminate() };
}

export class Engine {
  constructor(transport) {
    this.t = transport;
    this.waiters = [];
    this.lines = {};
    this.t.onLine((line) => this._line(line));
  }

  _line(line) {
    if (line.startsWith('info') && line.includes(' pv ') && !/ (lower|upper)bound /.test(line)) {
      const mpv = +(line.match(/ multipv (\d+)/)?.[1] || 1);
      this.lines[mpv] = line;
    }
    for (const w of [...this.waiters]) {
      if (w.test(line)) { this.waiters.splice(this.waiters.indexOf(w), 1); w.resolve(line); }
    }
  }

  _wait(test) { return new Promise((resolve) => this.waiters.push({ test, resolve })); }

  async init() {
    const ok = this._wait((l) => l === 'uciok');
    this.t.send('uci');
    await ok;
    this.t.send('setoption name MultiPV value 2');
    this.t.send('setoption name Hash value 16');
    await this.ready();
    return this;
  }

  async ready() {
    const r = this._wait((l) => l === 'readyok');
    this.t.send('isready');
    await r;
  }

  async newGame() { this.t.send('ucinewgame'); await this.ready(); }

  /** Analyse one FEN. Returns { s1, s2, best, pv } from the side to move's perspective. */
  async analyse(fen, depth) {
    this.lines = {};
    const done = this._wait((l) => l.startsWith('bestmove'));
    this.t.send(`position fen ${fen}`);
    this.t.send(`go depth ${depth}`);
    const bm = await done;
    const p1 = parseInfo(this.lines[1]);
    const p2 = parseInfo(this.lines[2]);
    const best = bm.split(' ')[1];
    return {
      s1: p1 ? p1.score : 0,
      s2: p2 ? p2.score : null,
      best: best && best !== '(none)' ? best : null,
      pv: p1 ? p1.pv.slice(0, 6) : [],
    };
  }

  stop() { this.t.send('stop'); }
  terminate() { this.t.terminate(); }
}

export function parseInfo(line) {
  if (!line) return null;
  const m = line.match(/ score (cp|mate) (-?\d+)/);
  if (!m) return null;
  const v = +m[2];
  const score = m[1] === 'cp' ? v : v > 0 ? MATE - 10 * v : -MATE - 10 * v;
  const pv = (line.split(' pv ')[1] || '').trim().split(/\s+/).filter(Boolean);
  return { score, pv };
}

/** Evaluate every position of a parsed game. onPly(i, total) for progress. */
export async function analyseGame(engine, positions, depth, { onPly, isCancelled } = {}) {
  await engine.newGame();
  const evals = [];
  for (let i = 0; i < positions.length; i++) {
    if (isCancelled?.()) return null;
    const p = positions[i];
    if (p.checkmate) evals.push({ s1: -MATE, s2: null, best: null, pv: [] });
    else if (p.stalemate) evals.push({ s1: 0, s2: null, best: null, pv: [] });
    else evals.push(await engine.analyse(p.fen, depth));
    onPly?.(i + 1, positions.length);
  }
  return evals;
}

/** A pool of engines pulling jobs from a shared queue. */
export class EnginePool {
  constructor(size, makeTransport = workerTransport) {
    this.size = size;
    this.makeTransport = makeTransport;
    this.engines = null;
    this.cancelled = false;
  }

  async start() {
    if (!this.engines) {
      this.engines = await Promise.all(Array.from({ length: this.size }, () => new Engine(this.makeTransport()).init()));
    }
  }

  /**
   * jobs: array of { positions } or { load() → positions | null } (parsed lazily, so a long queue doesn't
   * block the page up front). Runs until the queue is drained or cancelled.
   */
  async run(jobs, depth, { onJobDone, onJobSkipped, onProgress } = {}) {
    await this.start();
    this.cancelled = false;
    const queue = [...jobs];
    const partial = new Map();
    const worker = async (engine) => {
      while (queue.length && !this.cancelled) {
        const job = queue.shift();
        if (!job.positions) job.positions = job.load?.() || null;
        if (!job.positions) { await onJobSkipped?.(job); continue; }
        const evals = await analyseGame(engine, job.positions, depth, {
          isCancelled: () => this.cancelled,
          onPly: (i, n) => { partial.set(job, i / n); onProgress?.(sumPartial(partial)); },
        });
        partial.delete(job);
        if (evals) await onJobDone?.(job, evals);
      }
    };
    await Promise.all(this.engines.map(worker));
  }

  cancel() { this.cancelled = true; }
  terminate() { this.engines?.forEach((e) => e.terminate()); this.engines = null; }
}

const sumPartial = (m) => { let s = 0; for (const v of m.values()) s += v; return s; };
