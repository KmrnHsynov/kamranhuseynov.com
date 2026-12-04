// Turns a backup file into SQL to paste into Supabase → SQL Editor.
//
//   node scripts/ingilisce-restore.js lesson_content.json > restore.sql
//       adds back rows that were deleted; existing rows are not touched
//
//   node scripts/ingilisce-restore.js lesson_content.json say-2 > restore.sql
//       puts the named rows back as they were, replacing the current ones
//       (the name is node_id for lessons, id for questions and words)
const fs = require('node:fs');
const path = require('node:path');
const { TABLES } = require('./ingilisce-backup.js');

function restoreSql(table, rows, ids = []) {
  const key = TABLES[table];
  if (!key) throw new Error(`Unknown table "${table}". Expected: ${Object.keys(TABLES).join(', ')}.`);

  let chosen = rows;
  if (ids.length) {
    chosen = rows.filter(row => ids.includes(String(row[key])));
    const missing = ids.filter(id => !chosen.some(row => String(row[key]) === id));
    if (missing.length) throw new Error(`Not in this backup: ${missing.join(', ')}`);
  }
  if (!chosen.length) throw new Error('The backup file has no rows.');

  const quote = name => `"${name.replace(/"/g, '""')}"`;
  const names = Object.keys(chosen[0]);
  const columns = names.map(quote).join(', ');
  const json = JSON.stringify(chosen);
  let tag = '$backup$';
  for (let i = 1; json.includes(tag.slice(0, -1)); i++) tag = `$backup${i}$`;

  const action = ids.length
    ? `do update set ${names.filter(n => n !== key).map(n => `${quote(n)} = excluded.${quote(n)}`).join(', ')}`
    : 'do nothing';

  return `insert into public.${table} (${columns})
select ${columns} from jsonb_populate_recordset(null::public.${table}, ${tag}${json}${tag}::jsonb)
on conflict (${quote(key)}) ${action};
`;
}

module.exports = { restoreSql };

if (require.main === module) {
  const [file, ...ids] = process.argv.slice(2);
  try {
    if (!file) throw new Error('Usage: node scripts/ingilisce-restore.js <table>.json [name …] > restore.sql');
    const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
    process.stdout.write(restoreSql(path.basename(file, '.json'), rows, ids));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
