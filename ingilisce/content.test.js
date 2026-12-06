const test = require('node:test');
const assert = require('node:assert');
const Content = require('./content.js');
const { parseLesson, splitTitle, mergeCurriculum, cleanQuestions } = Content;
const normal = require('./curriculum.json');

test('lesson text becomes headings, lists and paragraphs', () => {
  assert.deepStrictEqual(parseLesson('SİFƏT\nGiriş cümləsi.\n܀ long – uzun\n- Less: homeless\n\n1) Bir\n2) İki\n-s əlavə olunur'), [
    { type: 'h', text: 'SİFƏT' },
    { type: 'p', text: 'Giriş cümləsi.' },
    { type: 'ul', items: ['long – uzun', 'Less: homeless'] },
    { type: 'ol', start: 1, items: ['Bir', 'İki'] },
    { type: 'p', text: '-s əlavə olunur' }
  ]);
});

test('section titles split into Azerbaijani and English only when unambiguous', () => {
  assert.deepStrictEqual(splitTitle('The Noun - İsim'), { az: 'İsim', en: 'The Noun' });
  assert.strictEqual(splitTitle('The Article - Artikl / The Preposition - Sözönləri').en, '');
  assert.strictEqual(splitTitle('There + To Be').az, 'There + To Be');
});

test('empty topics and sections are hidden until the admin writes them', () => {
  const base = { sections: [
    { id: 'a', title: 'A', nodes: [{ id: 'a1', title: 'x', lesson: 'text' }, { id: 'a2', title: 'y' }] },
    { id: 'b', title: 'B', nodes: [{ id: 'b1', title: 'z', lesson: '  ' }] }
  ] };
  assert.deepStrictEqual(mergeCurriculum(base, []).sections.map(s => s.nodes.map(n => n.id)), [['a1']]);
  const merged = mergeCurriculum(base, [{ node_id: 'b1', lesson: '', audio_url: 'https://x/a.mp3', questions: [] }]);
  assert.deepStrictEqual(merged.sections.map(s => s.id), ['a', 'b']);
  assert.strictEqual(merged.sections[1].nodes[0].audio, 'https://x/a.mp3');
});

test('a saved row replaces the file version of a topic', () => {
  const base = { sections: [{ id: 'a', title: 'A', nodes: [{ id: 'a1', title: 'x', lesson: 'old', audio: 'a.mp3', questions: [1] }] }] };
  const node = mergeCurriculum(base, [{ node_id: 'a1', lesson: 'new', audio_url: null, questions: [] }]).sections[0].nodes[0];
  assert.deepStrictEqual([node.lesson, node.audio, node.questions, node.title], ['new', '', [], 'x']);
});

test('every question already in the course file passes validation', () => {
  for (const s of normal.sections) for (const n of s.nodes) cleanQuestions(n.questions || []);
});

test('bad questions are rejected with the question number', () => {
  assert.throws(() => cleanQuestions([{ type: 'multiple_choice', question: 'q', options: ['a', ''], answer: 'a' }]), /Sual 1/);
  assert.throws(() => cleanQuestions([{ type: 'multiple_choice', question: 'q', options: ['a', 'b'], answer: 'c' }]), /düzgün variant/);
  assert.throws(() => cleanQuestions([{ type: 'true_false', question: 'q' }]), /Sual 1/);
  assert.throws(() => cleanQuestions([{ type: 'fill_blank', question: 'q', answer: ' ' }]), /cavab/);
});

test('a chosen level opens earlier topics without completing them', () => {
  const { placement, topicStatus, LEVELS } = require('./content.js');
  const order = normal.sections.map(s => s.id);
  for (const level of LEVELS) assert.ok(order.includes(level.section), level.section);

  const sections = [{ id: 'a', nodes: [{ id: 'a1' }, { id: 'a2' }] }, { id: 'c', nodes: [{ id: 'c1' }, { id: 'c2' }] }];
  const statuses = info => ['a1', 'a2', 'c1', 'c2'].map(id => topicStatus(id, info));
  const all = ['a', 'b', 'c', 'd'];

  assert.deepStrictEqual(statuses(placement(sections, all, null, [])), ['current', 'locked', 'locked', 'locked']);
  // "b" has nothing published, so the learner lands on the next section that has.
  const placed = placement(sections, all, 'b', []);
  assert.deepStrictEqual(statuses(placed), ['open', 'open', 'current', 'locked']);
  assert.strictEqual(placed.completed, 0);
  // Nothing at or after the start is published: begin at the beginning.
  assert.deepStrictEqual(statuses(placement(sections, all, 'd', [])), ['current', 'locked', 'locked', 'locked']);
  // Everything from the start is done, the earlier ones stay open.
  const finished = placement(sections, all, 'c', ['c1', 'c2']);
  assert.deepStrictEqual([statuses(finished), finished.next], [['open', 'open', 'done', 'done'], null]);
});

test('a saved outline reorders, renames and adds topics without touching their content', () => {
  const file = { sections: [
    { id: 'a', title: 'A', nodes: [{ id: 'a1', title: 'x', lesson: 'text' }, { id: 'a2', title: 'y', lesson: 'more' }] },
    { id: 'b', title: 'B', nodes: [] }
  ] };
  const { applyOutline, outlineOf, isOutline } = require('./content.js');
  assert.strictEqual(applyOutline(file, null), file);
  assert.strictEqual(applyOutline(file, { sections: [{ id: 'a' }] }), file);
  const saved = { sections: [
    { id: 'b', title: 'B2', nodes: [{ id: 'a2', title: 'y2' }, { id: 'new', title: 'N' }] },
    { id: 'c', title: 'C', nodes: [] }
  ] };
  assert.ok(isOutline(saved));
  const merged = applyOutline(file, saved);
  assert.deepStrictEqual(merged.sections.map(s => s.id), ['b', 'c']);
  assert.deepStrictEqual(merged.sections[0].nodes, [{ id: 'a2', title: 'y2', lesson: 'more' }, { id: 'new', title: 'N' }]);
  assert.deepStrictEqual(outlineOf(merged), saved);
});

test('progress saved on this device but not yet on the server is kept when signing in', () => {
  assert.deepStrictEqual(Content.mergeProgress(['a', 'b'], ['b', 'c']), ['a', 'b', 'c']);
  assert.deepStrictEqual(Content.mergeProgress(null, ['x']), ['x']);
  assert.deepStrictEqual(Content.mergeProgress(['a'], undefined), ['a']);
});

test('queued tasks run one after another, each seeing the result of the one before', async () => {
  const run = Content.serialQueue();
  let value = 0;
  const slow = run(async () => { const seen = value; await new Promise(r => setTimeout(r, 20)); value = seen + 1; });
  const fast = run(async () => { value += 10; });
  await Promise.all([slow, fast]);
  assert.strictEqual(value, 11);
  // a failing task does not block the ones after it
  await assert.rejects(run(async () => { throw new Error('boom'); }), /boom/);
  assert.strictEqual(await run(async () => 'ok'), 'ok');
});
