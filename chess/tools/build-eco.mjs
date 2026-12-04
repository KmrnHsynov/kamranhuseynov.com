// Dev-only: converts lichess-org/chess-openings TSV files (CC0) into data/eco.json,
// keyed by EPD (FEN without move counters) so transpositions match.
// Usage: node tools/build-eco.mjs <dir-with-a..e.tsv>
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from '../vendor/chess.js';

const srcDir = process.argv[2];
if (!srcDir) { console.error('usage: node tools/build-eco.mjs <tsv-dir>'); process.exit(1); }
const out = {};
let n = 0;
for (const f of ['a', 'b', 'c', 'd', 'e']) {
  const lines = readFileSync(join(srcDir, `${f}.tsv`), 'utf8').trim().split('\n').slice(1);
  for (const line of lines) {
    const [eco, name, pgn] = line.split('\t');
    const c = new Chess();
    c.loadPgn(pgn);
    const epd = c.fen().split(' ').slice(0, 4).join(' ');
    // Prefer the shortest (first) name for a position, as lichess does.
    if (!out[epd]) { out[epd] = [eco, name]; n++; }
  }
}
const here = dirname(fileURLToPath(import.meta.url));
writeFileSync(join(here, '..', 'data', 'eco.json'), JSON.stringify(out));
console.log(`wrote ${n} positions`);
