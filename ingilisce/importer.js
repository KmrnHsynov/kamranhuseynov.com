// Reading and writing CSV / pasted spreadsheet rows for the admin page.
// Pure functions (no DOM, no network) so they can run under `node --test`.
(function (root) {
  const Content = root.Content || require('./content.js');
  const LETTERS = ['a', 'b', 'c', 'd', 'e', 'f'];

  // Excel in many locales separates with ";", Google Sheets exports ",",
  // and cells copied from either arrive tab separated.
  function delimiterOf(text) {
    // The first line outside quotes: a wrapped cell may span several text lines.
    let first = '';
    let quoted = false;
    for (const ch of text) {
      if (ch === '"') quoted = !quoted;
      else if (!quoted) { if (ch === '\n') break; first += ch; }
    }
    if (first.includes('\t')) return '\t';
    return first.split(';').length > first.split(',').length ? ';' : ',';
  }

  // Quote aware, so a cell with a line break (wrapped text in Sheets) stays whole.
  function parseTable(input) {
    const text = String(input || '').replace(/^\uFEFF/, '');
    const delimiter = delimiterOf(text);
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    const endCell = () => { row.push(cell.trim()); cell = ''; };
    const endRow = () => { endCell(); rows.push(row); row = []; };

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch !== '"') cell += ch;
        else if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else if (ch === '"' && !cell.trim()) { quoted = true; cell = ''; }
      else if (ch === delimiter) endCell();
      else if (ch === '\n') endRow();
      else if (ch !== '\r') cell += ch;
    }
    if (cell.length || row.length) endRow();
    return rows;
  }

  // "İngiliscə" and "ingiliscə" are the same header.
  const plain = value => String(value || '').replace(/İ/g, 'i').toLowerCase().replace(/\s+/g, ' ').trim();

  // Returns { column name → index } when the first row names its columns, else null.
  function headerOf(row, aliases, required) {
    const map = {};
    row.forEach((cell, i) => {
      const name = Object.keys(aliases).find(key => aliases[key].includes(plain(cell)));
      if (name && !(name in map)) map[name] = i;
    });
    return required.every(name => name in map) ? map : null;
  }

  // Runs `convert` over the data rows. A thrown message becomes an error for that row.
  function convertRows(text, aliases, required, convert) {
    const rows = parseTable(text);
    const first = rows.findIndex(cells => cells.some(Boolean));
    const header = first >= 0 && aliases ? headerOf(rows[first], aliases, required) : null;
    const records = [];
    const errors = [];
    rows.forEach((cells, i) => {
      if (!cells.some(Boolean) || (header && i === first)) return;
      let end = cells.length;
      while (end && !cells[end - 1]) end--;
      const trimmed = cells.slice(0, end);
      try {
        records.push(convert(trimmed, header && (name => cells[header[name]] || '')));
      } catch (e) {
        errors.push(`Sətir ${i + 1}: ${e.message}`);
      }
    });
    return { records, errors };
  }

  const fail = message => { throw new Error(message); };

  const QUESTION_HEADERS = {
    question: ['sual', 'question'],
    a: ['a', 'a variantı'], b: ['b', 'b variantı'], c: ['c', 'c variantı'], d: ['d', 'd variantı'], e: ['e', 'e variantı'],
    correct: ['düzgün', 'düzgün cavab', 'cavab', 'correct', 'answer'],
    category: ['kateqoriya', 'category']
  };

  // Review questions → rows of the review_questions table.
  function reviewQuestions(text, { category = '' } = {}) {
    return convertRows(text, QUESTION_HEADERS, ['question', 'correct'], (cells, get) => {
      let question, options, correct, own = '';
      if (get) {
        question = get('question');
        options = LETTERS.slice(0, 5).map(get);
        correct = get('correct');
        own = get('category');
      } else {
        // Without a header: question, A, B, C, D, (E), correct letter.
        if (cells.length < 6) fail('sual, A, B, C, D və düzgün hərf lazımdır.');
        if (cells.length > 7) fail('sütun çoxdur. Kateqoriya sütunu üçün birinci sətirdə başlıqlar yazın.');
        question = cells[0];
        options = cells.slice(1, -1);
        correct = cells[cells.length - 1];
      }
      correct = correct.toLowerCase();
      if (!question) fail('sual boşdur.');
      if (options.slice(0, 4).filter(Boolean).length < 4) fail('A, B, C və D variantları mütləqdir.');
      if (!LETTERS.slice(0, 5).includes(correct)) fail(`düzgün cavab a, b, c, d və ya e olmalıdır, "${correct}" yox.`);
      if (!options[LETTERS.indexOf(correct)]) fail(`düzgün cavab ${correct.toUpperCase()} seçilib, amma o variant boşdur.`);
      return {
        question,
        option_a: options[0], option_b: options[1], option_c: options[2], option_d: options[3],
        option_e: options[4] || null,
        correct,
        category: own || category.trim() || null
      };
    });
  }

  const WORD_HEADERS = {
    emoji: ['emoji', 'smaylik'],
    english: ['ingiliscə', 'ingilis', 'english'],
    azerbaijani: ['azərbaycanca', 'azərbaycan', 'tərcümə', 'azerbaijani'],
    category: ['kateqoriya', 'category'],
    image_url: ['şəkil', 'şəkil url', 'image_url']
  };

  // Words → rows of the vocab_items table. The word game shows the emoji as the
  // picture of a word, so every word needs its own.
  function words(text, { category = '' } = {}) {
    return convertRows(text, WORD_HEADERS, ['emoji', 'english', 'azerbaijani'], (cells, get) => {
      const value = (name, index) => (get ? get(name) : cells[index] || '').trim();
      const record = {
        emoji: value('emoji', 0),
        english: value('english', 1),
        azerbaijani: value('azerbaijani', 2),
        category: (value('category', 3) || category).trim().toLowerCase(),
        image_url: value('image_url', 4) || null
      };
      if (!record.emoji || !record.english || !record.azerbaijani) fail('emoji, ingiliscə və azərbaycanca mütləqdir.');
      if (/\p{L}/u.test(record.emoji)) fail(`birinci sütunda emoji olmalıdır, "${record.emoji}" yox.`);
      if (!record.category) fail('kateqoriya yoxdur. Sütuna və ya yuxarıdakı xanaya yazın.');
      if (record.image_url && !/^https:\/\/\S+$/.test(record.image_url)) fail('şəkil ünvanı https:// ilə başlamalıdır.');
      return record;
    });
  }

  const TRUE_WORDS = ['doğru', 'doğrudur', 'true'];
  const FALSE_WORDS = ['yanlış', 'yanlışdır', 'false'];

  // A topic's own questions. The kind follows from the shape of the row:
  //   question, option, option, …, correct letter   → multiple choice
  //   statement, doğru | yanlış                     → true / false
  //   sentence with ___, answer                     → fill the blank
  function lessonQuestions(text) {
    return convertRows(text, null, [], cells => {
      const [question] = cells;
      let draft;
      if (cells.length === 2) {
        const answer = plain(cells[1]);
        if (question.includes('___')) draft = { type: 'fill_blank', question, answer: cells[1] };
        else if (TRUE_WORDS.includes(answer) || FALSE_WORDS.includes(answer)) {
          draft = { type: 'true_false', question, answer: TRUE_WORDS.includes(answer) };
        } else fail('boşluq sualında ___ yazın, doğru/yanlış sualında cavab "doğru" və ya "yanlış" olsun.');
      } else {
        if (cells.length < 4) fail('variantlı sual üçün ən azı iki variant və düzgün hərf lazımdır.');
        const options = cells.slice(1, -1);
        if (options.length > 6) fail('ən çoxu 6 variant ola bilər.');
        const letter = cells[cells.length - 1].toLowerCase();
        const answer = options[LETTERS.indexOf(letter)];
        if (!answer) fail(`axırıncı sütunda düzgün variantın hərfi olmalıdır, "${letter}" uyğun gəlmir.`);
        draft = { type: 'multiple_choice', question, options, answer };
      }
      try {
        return Content.cleanQuestions([draft])[0];
      } catch (e) {
        return fail(e.message.replace(/^Sual 1: /, ''));
      }
    });
  }

  // Keys for spotting a row that is already there. The options are part of a
  // question's key because many questions share the same wording.
  const reviewKey = q => [q.question, ...[q.option_a, q.option_b, q.option_c, q.option_d, q.option_e].filter(Boolean).map(plain).sort()].map(plain).join('|');
  const wordKey = w => `${plain(w.english)}|${plain(w.azerbaijani)}`;
  const lessonKey = q => [q.question, ...(q.options || []).map(plain).sort()].map(plain).join('|');

  // Splits records into new ones and ones already in `existing` or repeated in the list.
  function splitNew(records, existing, key) {
    const seen = new Set(existing.map(key));
    const fresh = records.filter(record => {
      const k = key(record);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return { fresh, repeated: records.length - fresh.length };
  }

  function toCsv(rows) {
    return rows.map(row => row.map(value => {
      const text = String(value ?? '');
      return /["\n\r,;\t]|^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }).join(',')).join('\r\n');
  }

  const api = { parseTable, reviewQuestions, words, lessonQuestions, reviewKey, wordKey, lessonKey, splitNew, toCsv };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Importer = api;
})(typeof window !== 'undefined' ? window : globalThis);
