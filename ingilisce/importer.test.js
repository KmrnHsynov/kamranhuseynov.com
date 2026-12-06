const test = require('node:test');
const assert = require('node:assert');
const I = require('./importer.js');

test('commas, semicolons, tabs, quotes and the byte order mark are read', () => {
  assert.deepStrictEqual(I.parseTable('﻿a,"b, c","d ""e"""\r\n"two\nlines",f,g'), [['a', 'b, c', 'd "e"'], ['two\nlines', 'f', 'g']]);
  assert.deepStrictEqual(I.parseTable('a;b, c;d'), [['a', 'b, c', 'd']]);
  assert.deepStrictEqual(I.parseTable('a\tb, c; d\te'), [['a', 'b, c; d', 'e']]);
  assert.deepStrictEqual(I.parseTable('She said "hi",x'), [['She said "hi"', 'x']]);
});

test('review questions work with or without a header row', () => {
  const plain = I.reviewQuestions('q1,a,b,c,d,B\nq2,a,b,c,d,e,e\nq3,a,b,c,d,,a,,', { category: 'Nouns' });
  assert.deepStrictEqual(plain.errors, []);
  assert.deepStrictEqual(plain.records.map(r => [r.correct, r.option_e, r.category]), [['b', null, 'Nouns'], ['e', 'e', 'Nouns'], ['a', null, 'Nouns']]);
  const named = I.reviewQuestions('Sual;A;B;C;D;E;Düzgün;Kateqoriya\nq;1;2;3;4;;c;Verbs');
  assert.deepStrictEqual([named.records[0].option_c, named.records[0].correct, named.records[0].category], ['3', 'c', 'Verbs']);
});

test('bad rows are reported with their row number and the good ones are kept', () => {
  const result = I.reviewQuestions('q,a,b,c,d,a\n\nq,a,b,c,d,x\nq,a,b\nq,a,b,c,d,e\nq,a,,c,d,a');
  assert.strictEqual(result.records.length, 1);
  assert.deepStrictEqual(result.errors.map(e => e.split(':')[0]), ['Sətir 3', 'Sətir 4', 'Sətir 5', 'Sətir 6']);
});

test('words need an emoji and a category', () => {
  const ok = I.words('İngiliscə,Azərbaycanca,Emoji\napple,alma,🍎', { category: 'Food' });
  assert.deepStrictEqual(ok.records, [{ emoji: '🍎', english: 'apple', azerbaijani: 'alma', category: 'food', image_url: null }]);
  const bad = I.words('apple\talma\t🍎\n🍐\tpear\tarmud');
  assert.strictEqual(bad.records.length, 0);
  assert.match(bad.errors[0], /emoji/);
  assert.match(bad.errors[1], /kateqoriya/);
});

test('lesson question kind follows from the row', () => {
  const result = I.lessonQuestions('She ___ here.\tis\n"Book" isimdir\tDoğru\nPick\tone\ttwo\tb\nNo blank\tword\nPick\tone\ttwo\tz');
  assert.deepStrictEqual(result.records.map(r => [r.type, r.answer]), [['fill_blank', 'is'], ['true_false', true], ['multiple_choice', 'two']]);
  assert.strictEqual(result.errors.length, 2);
});

test('rows already there or repeated are skipped, same wording with other options is not', () => {
  const q = (question, a) => ({ question, option_a: a, option_b: 'b', option_c: 'c', option_d: 'd' });
  const { fresh, repeated } = I.splitNew([q('Choose', 'x'), q('choose ', 'X'), q('Choose', 'y'), q('Choose', 'z')], [q('Choose', 'z')], I.reviewKey);
  assert.deepStrictEqual([fresh.map(f => f.option_a), repeated], [['x', 'y'], 2]);
});

test('exported CSV reads back unchanged', () => {
  const rows = [['a, b', 'c "d"', 'e;f'], ['two\nlines', 'g', 'h']];
  assert.deepStrictEqual(I.parseTable(I.toCsv(rows)), rows);
});

test('a wrapped-text cell in the first row does not hide the separator', () => {
  assert.deepStrictEqual(I.parseTable('"line1\nline2";b;c\nx;y;z'), [['line1\nline2', 'b', 'c'], ['x', 'y', 'z']]);
  assert.deepStrictEqual(I.parseTable('"a\nb"\tc\nd\te'), [['a\nb', 'c'], ['d', 'e']]);
});
