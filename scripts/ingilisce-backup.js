// Saves the İngiliscə Öyrən lessons, review questions and words to a folder.
//   node scripts/ingilisce-backup.js <folder>
//
// It reads with the public key from config.js, so it sees only what any visitor
// can see. Accounts and progress are NOT included: the folder ends up in a
// public repository.
const fs = require('node:fs');
const path = require('node:path');

const TABLES = { lesson_content: 'node_id', review_questions: 'id', vocab_items: 'id' };
const PAGE = 1000;
const FILE_URL = /\/storage\/v1\/object\/public\/([\w./%-]+)/g;

function readConfig() {
  const text = fs.readFileSync(path.join(__dirname, '../ingilisce/config.js'), 'utf8');
  const value = name => text.match(new RegExp(`${name}\\s*=\\s*'([^']+)'`))[1];
  return { url: value('SUPABASE_URL'), key: value('SUPABASE_ANON') };
}

async function get(url, headers) {
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response;
}

async function readTable({ url, key }, table, order) {
  const rows = [];
  for (;;) {
    const query = `${url}/rest/v1/${table}?select=*&order=${order}&limit=${PAGE}&offset=${rows.length}`;
    const page = await (await get(query, { apikey: key })).json();
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

// Paths ("bucket/name") of the audio and pictures the lessons point to.
function storedFiles(rows) {
  const found = new Set();
  for (const match of JSON.stringify(rows).matchAll(FILE_URL)) {
    if (!match[1].split('/').includes('..')) found.add(match[1]);
  }
  return [...found];
}

async function backup(folder) {
  const config = readConfig();
  // Read everything before writing, so a failure leaves the last backup whole.
  const tables = {};
  for (const [table, order] of Object.entries(TABLES)) tables[table] = await readTable(config, table, order);

  fs.mkdirSync(folder, { recursive: true });
  for (const [table, rows] of Object.entries(tables)) {
    fs.writeFileSync(path.join(folder, `${table}.json`), JSON.stringify(rows, null, 2) + '\n');
    console.log(`${table}: ${rows.length}`);
  }

  // Files already saved are kept, including ones no lesson uses any more.
  let failed = 0;
  for (const name of storedFiles(tables.lesson_content)) {
    const target = path.join(folder, 'files', decodeURIComponent(name));
    if (fs.existsSync(target)) continue;
    try {
      const response = await get(`${config.url}/storage/v1/object/public/${name}`);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.from(await response.arrayBuffer()));
      console.log(`file: ${name}`);
    } catch (e) {
      failed++;
      console.error(`file not saved: ${e.message}`);
    }
  }
  if (failed) throw new Error(`${failed} file(s) could not be saved.`);
}

module.exports = { TABLES, storedFiles };

if (require.main === module) {
  const folder = process.argv[2];
  if (!folder) {
    console.error('Usage: node scripts/ingilisce-backup.js <folder>');
    process.exit(1);
  }
  backup(folder).catch(e => {
    console.error(e.message);
    process.exit(1);
  });
}
