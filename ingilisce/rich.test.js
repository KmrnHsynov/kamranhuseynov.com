const test = require('node:test');
const assert = require('node:assert');
const { MARKER, isRich, textColor, highlight, safeImageUrl } = require('./rich.js');

test('only marked text is treated as formatted', () => {
  assert.ok(isRich(`${MARKER}<p>a</p>`));
  assert.ok(!isRich('<p> teqi abzas deməkdir'));
  assert.ok(!isRich(''));
});

test('pasted colors snap to the lesson palette', () => {
  assert.deepStrictEqual(['#ff0000', 'rgb(0, 0, 255)', '#00b050', '#1d4ed8'].map(textColor), ['red', 'blue', 'green', 'blue']);
  assert.deepStrictEqual(['#000000', '#ffffff', 'inherit', ''].map(textColor), [null, null, null, null]);
  assert.strictEqual(highlight('yellow'), 'yellow');
  assert.deepStrictEqual(['transparent', 'rgba(0, 0, 0, 0)', '#fff', '#000'].map(highlight), [null, null, null, null]);
});

test('only https pictures are kept, and unsaved ones in the editor', () => {
  assert.strictEqual(safeImageUrl('https://x.test/a.png'), 'https://x.test/a.png');
  for (const url of ['javascript:alert(1)', 'data:image/png;base64,AA', 'http://x.test/a.png', 'blob:https://x/1']) {
    assert.strictEqual(safeImageUrl(url), null);
  }
  assert.strictEqual(safeImageUrl('blob:https://x/1', true), 'blob:https://x/1');
});
