// The lesson text editor on the admin page. Needs h() from ui.js and Rich from rich.js.
// Text commands use document.execCommand: it is marked deprecated, but every
// browser supports it and it keeps the native undo history.
function richEditor({ text, images, onChange, onError }) {
  const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
  const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  const COLOR_NAMES = { ink: 'qara', blue: 'mavi', red: 'qırmızı', green: 'yaşıl', orange: 'narıncı', purple: 'bənövşəyi', yellow: 'sarı', pink: 'çəhrayı' };

  const area = h('div', {
    class: 'lesson-body rich-area', id: 'lessonText', contenteditable: 'true',
    role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Dərsin mətni'
  });
  Rich.render(area, text, { allowBlob: true });
  inlineColors(area);
  if (!area.firstChild) area.append(h('p', {}, h('br')));

  // The browser can only change or clear colors it sees as inline styles, so the
  // palette classes are turned into styles here. Saving turns them back.
  function inlineColors(root) {
    for (const el of root.querySelectorAll('span[class]')) {
      for (const name of [...el.classList]) {
        const [kind, color] = name.split('-');
        if (kind === 'c') el.style.color = Rich.TEXT_COLORS[color];
        if (kind === 'bg') el.style.backgroundColor = Rich.HIGHLIGHTS[color];
      }
      el.removeAttribute('class');
    }
  }

  let range = null;         // last selection inside the text
  let picture = null;       // picture clicked in the text

  const changed = () => { onChange(); refresh(); };
  const inArea = node => node && area.contains(node);

  function restore() {
    area.focus({ preventScroll: true });
    if (!range) {
      range = document.createRange();
      range.selectNodeContents(area);
      range.collapse(false);
    }
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function run(command, value) {
    restore();
    // Highlighting only works with CSS styles; the other commands give cleaner tags.
    document.execCommand('styleWithCSS', false, command === 'hiliteColor');
    document.execCommand('defaultParagraphSeparator', false, 'p');
    document.execCommand(command, false, value);
    changed();
  }

  // ── Toolbar ──

  // mousedown is cancelled so that the selection in the text survives the click.
  const button = (label, title, onclick, extra) => h('button', {
    type: 'button', title, 'aria-label': title, ...extra,
    onmousedown: event => event.preventDefault(), onclick
  }, label);
  const group = (name, ...children) => h('div', { class: 'tool-group', role: 'group', 'aria-label': name }, ...children);

  const toggles = [
    ['bold', h('b', {}, 'B'), 'Qalın (Ctrl+B)'],
    ['italic', h('i', {}, 'I'), 'Maili (Ctrl+I)'],
    ['underline', h('u', {}, 'U'), 'Altından xətt (Ctrl+U)'],
    ['strikeThrough', h('s', {}, 'S'), 'Üstündən xətt'],
    ['insertUnorderedList', '• Siyahı', 'Nöqtəli siyahı'],
    ['insertOrderedList', '1. Siyahı', 'Nömrəli siyahı']
  ].map(([command, label, title]) => ({ command, el: button(label, title, () => run(command), { 'aria-pressed': 'false' }) }));

  const blockStyle = h('select', {
    'aria-label': 'Abzasın növü',
    onchange: () => run('formatBlock', blockStyle.value)
  },
  h('option', { value: 'p' }, 'Adi mətn'),
  h('option', { value: 'h2' }, 'Başlıq'),
  h('option', { value: 'h3' }, 'Alt başlıq'));

  const swatch = (kind, name, hex, title, command, value) => button(kind === 'color' ? 'A' : 'ab', title, () => run(command, value), {
    class: `swatch ${kind}`, style: kind === 'color' ? `color:${hex}` : `background:${hex}`
  });
  const colors = group('Hərfin rəngi', h('span', { class: 'tool-label' }, 'Rəng'),
    Object.entries(Rich.TEXT_COLORS).map(([name, hex]) =>
      swatch('color', name, hex, `${COLOR_NAMES[name]} hərf`, 'foreColor', hex)));
  const marks = group('Mətnin fonu', h('span', { class: 'tool-label' }, 'Fon'),
    Object.entries(Rich.HIGHLIGHTS).map(([name, hex]) =>
      swatch('mark', name, hex, `${COLOR_NAMES[name]} fon`, 'hiliteColor', hex)),
    button('Yox', 'Fonu sil', () => run('hiliteColor', 'transparent')));

  const fileInput = h('input', {
    type: 'file', accept: IMAGE_TYPES.join(','), class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true',
    onchange: () => { addImages(fileInput.files); fileInput.value = ''; }
  });

  const rows = h('input', { type: 'number', min: '1', max: '30', value: '3' });
  const columns = h('input', { type: 'number', min: '1', max: '8', value: '3' });
  const headerRow = h('input', { type: 'checkbox', checked: true });
  const tableForm = h('div', { class: 'tool-row', hidden: true },
    h('label', {}, 'Sətir', rows),
    h('label', {}, 'Sütun', columns),
    h('label', {}, headerRow, 'Birinci sətir başlıqdır'),
    button('Əlavə et', 'Cədvəli əlavə et', insertTable, { class: 'wide' }));
  // Enter in these boxes must not reach anything else on the page.
  tableForm.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('input')) { event.preventDefault(); insertTable(); }
  });

  const tableTools = h('div', { class: 'tool-row', hidden: true, role: 'group', 'aria-label': 'Cədvəl' },
    h('span', { class: 'tool-label' }, 'Cədvəl'),
    button('+ Sətir', 'Aşağıya sətir əlavə et', () => editTable('addRow')),
    button('+ Sütun', 'Sağa sütun əlavə et', () => editTable('addColumn')),
    button('− Sətir', 'Bu sətri sil', () => editTable('removeRow')),
    button('− Sütun', 'Bu sütunu sil', () => editTable('removeColumn')),
    button('Cədvəli sil', 'Cədvəli sil', () => editTable('removeTable'), { class: 'danger' }));

  const altInput = h('input', {
    type: 'text', placeholder: 'Şəkildə nə var?',
    oninput: () => { if (picture) { picture.alt = altInput.value; onChange(); } }
  });
  const imageTools = h('div', { class: 'tool-row', hidden: true, role: 'group', 'aria-label': 'Şəkil' },
    h('span', { class: 'tool-label' }, 'Şəkil'),
    [['s', 'Kiçik'], ['m', 'Orta'], ['l', 'Tam en']].map(([size, label]) =>
      button(label, `Ölçü: ${label}`, () => { picture.className = `img-${size}`; select(picture); changed(); }, { 'data-size': size })),
    h('label', { class: 'alt' }, 'Təsvir', altInput),
    button('Şəkli sil', 'Şəkli sil', () => { picture.remove(); select(null); changed(); }, { class: 'danger' }));

  const toolbar = h('div', { class: 'toolbar', role: 'toolbar', 'aria-label': 'Mətnin formatı' },
    h('div', { class: 'tool-row' },
      group('Geri qaytarma', button('↶', 'Geri al (Ctrl+Z)', () => run('undo')), button('↷', 'Təkrarla', () => run('redo'))),
      blockStyle,
      group('Yazı', toggles.slice(0, 4).map(t => t.el)),
      group('Siyahı', toggles.slice(4).map(t => t.el)),
      group('Düzləndirmə',
        button('Sola', 'Sola düzləndir', () => run('justifyLeft')),
        button('Mərkəzə', 'Mərkəzə düzləndir', () => run('justifyCenter')),
        button('Sağa', 'Sağa düzləndir', () => run('justifyRight'))),
      button('Formatı təmizlə', 'Seçilmiş mətnin formatını sil', clearFormat)),
    h('div', { class: 'tool-row' },
      colors, marks,
      group('Əlavə et',
        button('Şəkil əlavə et', 'Şəkil əlavə et', () => fileInput.click()),
        button('Cədvəl əlavə et', 'Cədvəl əlavə et', () => { tableForm.hidden = !tableForm.hidden; }))),
    tableForm, tableTools, imageTools, fileInput);

  function clearFormat() {
    run('removeFormat');
    run('hiliteColor', 'transparent');
  }

  // ── Pictures ──

  function addImages(files) {
    for (const file of files) {
      if (!IMAGE_TYPES.includes(file.type)) { onError('JPG, PNG, WebP və ya GIF şəkli seçin.'); continue; }
      if (file.size > MAX_IMAGE_BYTES) { onError('Şəkil 5 MB-dan böyükdür.'); continue; }
      const url = URL.createObjectURL(file);
      images.set(url, file);
      run('insertHTML', h('div', {}, h('img', { src: url, alt: '', class: 'img-l' })).innerHTML);
    }
  }

  function select(img) {
    picture?.removeAttribute('data-selected');
    picture = img;
    img?.setAttribute('data-selected', '');
    imageTools.hidden = !img;
    if (!img) return;
    altInput.value = img.alt;
    for (const el of imageTools.querySelectorAll('[data-size]')) {
      el.setAttribute('aria-pressed', String(img.classList.contains(`img-${el.dataset.size}`)));
    }
  }

  // ── Tables ──

  const emptyCell = tag => h(tag, {}, h('br'));

  function insertTable() {
    const count = (input, max) => Math.min(max, Math.max(1, Math.round(Number(input.value)) || 1));
    const width = count(columns, 8);
    const row = tag => h('tr', {}, Array.from({ length: width }, () => emptyCell(tag)));
    const table = h('table', {}, h('tbody', {},
      Array.from({ length: count(rows, 30) }, (_, i) => row(i === 0 && headerRow.checked ? 'th' : 'td'))));
    tableForm.hidden = true;
    // The paragraph after the table gives the cursor somewhere to go next.
    run('insertHTML', `${table.outerHTML}<p><br></p>`);
  }

  function currentCell() {
    const node = range?.startContainer;
    const cell = (node?.nodeType === 1 ? node : node?.parentElement)?.closest('td, th');
    return inArea(cell) ? cell : null;
  }

  // These change the DOM directly, so they are not part of the undo history.
  function editTable(action) {
    const cell = currentCell();
    if (!cell) return;
    const row = cell.parentElement;
    const table = cell.closest('table');
    const index = cell.cellIndex;
    let next = cell;
    if (action === 'addRow') {
      const added = h('tr', {}, [...row.cells].map(() => emptyCell('td')));
      row.after(added);
      next = added.cells[index];
    } else if (action === 'addColumn') {
      for (const each of table.rows) {
        const after = each.cells[Math.min(index, each.cells.length - 1)];
        after.after(emptyCell(after.localName));
      }
      next = row.cells[index + 1];
    } else if (action === 'removeRow') {
      next = (row.nextElementSibling || row.previousElementSibling)?.cells[0];
      row.remove();
    } else if (action === 'removeColumn') {
      for (const each of [...table.rows]) {
        each.cells[index]?.remove();
        if (!each.cells.length) each.remove();
      }
      next = row.cells[Math.max(0, index - 1)];
    }
    if (action === 'removeTable' || !table.rows.length) {
      next = h('p', {}, h('br'));
      table.replaceWith(next);
    }
    place(next);
    changed();
  }

  function place(element) {
    range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(true);
    restore();
  }

  // Tab moves between cells and adds a row after the last one.
  area.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const cell = currentCell();
    if (!cell) return;
    const cells = [...cell.closest('table').querySelectorAll('td, th')];
    const next = cells[cells.indexOf(cell) + (event.shiftKey ? -1 : 1)];
    if (!next && event.shiftKey) return;
    event.preventDefault();
    if (next) return place(next);
    place(cell.parentElement.cells[0]);
    editTable('addRow');
  });

  // ── Text area events ──

  function refresh() {
    tableTools.hidden = !currentCell();
    if (picture && !inArea(picture)) select(null);
    for (const t of toggles) t.el.setAttribute('aria-pressed', String(document.queryCommandState(t.command)));
    const block = String(document.queryCommandValue('formatBlock')).toLowerCase();
    blockStyle.value = block === 'h2' || block === 'h3' ? block : 'p';
  }

  function onSelection() {
    // The listener outlives the editor when another topic is opened.
    if (!area.isConnected) return document.removeEventListener('selectionchange', onSelection);
    const selection = getSelection();
    if (!selection.rangeCount || !inArea(selection.anchorNode) || !inArea(selection.focusNode)) return;
    range = selection.getRangeAt(0).cloneRange();
    refresh();
  }
  document.addEventListener('selectionchange', onSelection);

  area.addEventListener('input', changed);
  area.addEventListener('click', event => {
    const img = event.target.closest('img');
    if (img) {
      range = document.createRange();
      range.setStartAfter(img);
      range.collapse(true);
    }
    select(img);
  });

  // Pasted formatting from Word or Google Docs is reduced to what a lesson may use.
  area.addEventListener('paste', event => {
    const data = event.clipboardData;
    const html = data.getData('text/html');
    const box = h('div', {}, html ? Rich.parse(html, { allowBlob: true }) : []);
    if (box.textContent.trim() || box.querySelector('table')) {
      event.preventDefault();
      inlineColors(box);
      // A single paragraph goes in as inline text so it does not split the line.
      const single = box.children.length === 1 && box.firstElementChild.localName === 'p';
      document.execCommand('insertHTML', false, single ? box.firstElementChild.innerHTML : box.innerHTML);
    } else if (data.files.length) {
      event.preventDefault();
      onSelection();
      addImages(data.files);
    } else if (html) {
      event.preventDefault();
      document.execCommand('insertText', false, data.getData('text/plain'));
    }
  });

  // A dropped file would otherwise replace the admin page with the file.
  area.addEventListener('dragover', event => {
    if (event.dataTransfer.types.includes('Files')) event.preventDefault();
  });
  area.addEventListener('drop', event => {
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    addImages(event.dataTransfer.files);
  });

  return {
    element: h('div', { class: 'rich' }, toolbar, area),
    value: () => Rich.serialize(area, { allowBlob: true })
  };
}
