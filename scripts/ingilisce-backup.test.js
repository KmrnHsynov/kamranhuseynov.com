const test = require('node:test');
const assert = require('node:assert');
const { storedFiles } = require('./ingilisce-backup.js');
const { restoreSql } = require('./ingilisce-restore.js');

const base = 'https://x.supabase.co/storage/v1/object/public';

test('finds the audio and pictures lessons point to, once each', () => {
  const rows = [
    { audio_url: `${base}/lesson-audio/say-1/a.mp3`, lesson: `<!--rich--><img src="${base}/lesson-images/b.png">` },
    { audio_url: `${base}/lesson-audio/say-1/a.mp3`, lesson: `${base}/lesson-images/../secret` }
  ];
  assert.deepStrictEqual(storedFiles(rows), ['lesson-audio/say-1/a.mp3', 'lesson-images/b.png']);
});

test('restore adds only missing rows unless rows are named', () => {
  const rows = [{ node_id: 'a', lesson: 'x' }, { node_id: 'b', lesson: 'y $backup$' }];
  const all = restoreSql('lesson_content', rows);
  assert.match(all, /do nothing;/);
  assert.match(all, /\$backup1\$\[/);

  const one = restoreSql('lesson_content', rows, ['a']);
  assert.match(one, /do update set "lesson" = excluded\."lesson";/);
  assert.ok(!one.includes('"b"'));

  assert.throws(() => restoreSql('lesson_content', rows, ['c']), /Not in this backup: c/);
  assert.throws(() => restoreSql('profiles', rows), /Unknown table/);
});
