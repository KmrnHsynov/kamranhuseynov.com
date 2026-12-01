// The "add many at once" box on the admin page: choose a CSV file or paste rows,
// check the preview, then add. Needs h() from ui.js and Importer from importer.js.

const IMPORT_CHUNK = 500;
const PREVIEW_LIMIT = 100;

// Excel files saved as "CSV UTF-8" or "Unicode text" are read; other encodings
// would silently lose letters such as ə, so they are refused.
async function readTextFile(file) {
  if (/\.xlsx?$/i.test(file.name)) throw new Error('Excel faylını əvvəlcə "CSV UTF-8" kimi yadda saxlayın.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8';
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Faylın kodlaşdırması oxunmadı. "CSV UTF-8" kimi yadda saxlayın.');
  }
}

// The byte order mark makes Excel read the file as UTF-8.
function downloadCsv(name, rows) {
  const url = URL.createObjectURL(new Blob(['﻿' + Importer.toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// options:
//   help      what the columns are
//   template  { name, rows } for the sample file
//   category  { label, list } shows a box for rows without a category
//   parse     (text, { category }) → { records, errors }
//   existing  async () → records already there, for skipping repeats
//   key       record → comparison key
//   describe  record → [title, details]
//   add       async records → { added, message, undo? }; may throw
function bulkImporter(options) {
  let pending = [];

  const status = h('p', { class: 'status', role: 'status' });
  const problems = h('ul', { class: 'import-errors' });
  const preview = h('ol', { class: 'rows' });
  const confirmButton = h('button', { type: 'button', class: 'btn', hidden: true, onclick: add });
  const undoButton = h('button', { type: 'button', class: 'btn danger', hidden: true }, 'Bu əlavəni geri al');

  const area = h('textarea', {
    rows: '6', 'aria-label': 'Sətirləri bura yapışdırın', placeholder: 'Sətirləri bura yapışdırın',
    oninput: reset
  });
  const category = options.category && h('input', { type: 'text', list: options.category.list, oninput: reset });

  const fileInput = h('input', {
    type: 'file', accept: '.csv,.tsv,.txt,text/csv', class: 'sr-only',
    onchange: async () => {
      const file = fileInput.files[0];
      fileInput.value = '';
      if (!file) return;
      reset();
      try {
        area.value = await readTextFile(file);
      } catch (e) {
        return setStatus(status, e.message, 'bad');
      }
      check();
    }
  });

  function reset() {
    pending = [];
    problems.replaceChildren();
    preview.replaceChildren();
    confirmButton.hidden = true;
    undoButton.hidden = true;
    setStatus(status, '');
  }

  function say(message, kind) { setStatus(status, message, kind); }

  async function check() {
    reset();
    if (!area.value.trim()) return say('Mətn boşdur. Fayl seçin və ya sətirləri yapışdırın.', 'bad');
    const { records, errors } = options.parse(area.value, { category: category?.value || '' });

    problems.replaceChildren(...errors.slice(0, 20).map(text => h('li', {}, text)));
    if (errors.length > 20) problems.append(h('li', {}, `… və daha ${errors.length - 20} səhv sətir.`));

    let existing;
    const text = area.value;
    say('Yoxlanılır…');
    try {
      existing = await options.existing();
    } catch (e) {
      return say(e.message, 'bad');
    }
    // The text changed while the existing rows were loading.
    if (area.value !== text) return;

    const { fresh, repeated } = Importer.splitNew(records, existing, options.key);
    const notes = [
      `${fresh.length} yeni`,
      repeated && `${repeated} artıq var (keçiləcək)`,
      errors.length && `${errors.length} səhv sətir (əlavə olunmayacaq)`
    ].filter(Boolean).join(', ');
    say(notes + '.', fresh.length ? undefined : 'bad');

    preview.replaceChildren(...fresh.slice(0, PREVIEW_LIMIT).map(record => {
      const [title, details] = options.describe(record);
      return h('li', {}, h('div', { class: 'row-body' },
        h('p', { class: 'row-title' }, title),
        details && h('p', { class: 'row-options' }, details)));
    }));
    if (fresh.length > PREVIEW_LIMIT) preview.append(h('li', { class: 'muted' }, `… və daha ${fresh.length - PREVIEW_LIMIT} sətir.`));

    pending = fresh;
    confirmButton.textContent = `${fresh.length} sətri əlavə et`;
    confirmButton.hidden = !fresh.length;
  }

  async function add() {
    if (confirmButton.disabled || !pending.length) return;
    confirmButton.disabled = true;
    say(`${pending.length} sətir əlavə edilir…`);
    try {
      const result = await options.add(pending);
      if (result.added) {
        area.value = '';
        reset();
      }
      say(result.message, result.failed ? 'bad' : 'ok');
      if (result.undo) {
        undoButton.hidden = false;
        undoButton.onclick = async () => {
          if (!confirm(`Bu dəfə əlavə edilən ${result.added} sətir silinsin?`)) return;
          undoButton.disabled = true;
          try {
            say(await result.undo(), 'ok');
            undoButton.hidden = true;
          } catch (e) {
            say(e.message, 'bad');
          } finally {
            undoButton.disabled = false;
          }
        };
      }
    } catch (e) {
      say(e.message, 'bad');
    } finally {
      confirmButton.disabled = false;
    }
  }

  return h('div', { class: 'import' },
    h('p', { class: 'muted' }, options.help),
    h('div', { class: 'form-actions' },
      h('label', { class: 'btn secondary small file-btn' }, 'CSV faylı seç', fileInput),
      h('button', { type: 'button', class: 'btn quiet small', onclick: () => downloadCsv(options.template.name, options.template.rows) }, 'Nümunə faylı yüklə')),
    category && h('label', { class: 'field' }, h('span', {}, options.category.label), category),
    area,
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn secondary', onclick: check }, 'Önizlə'),
      confirmButton, undoButton),
    status, problems, preview);
}
