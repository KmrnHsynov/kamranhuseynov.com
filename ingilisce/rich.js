// Formatted lesson text, shared by the learner app and the admin page.
// A formatted lesson is the MARKER followed by HTML; anything else is the older
// plain text that Content.renderLesson formats. Stored HTML is never inserted
// as is: it is parsed inertly and rebuilt from an allow list of tags.
(function (root) {
  const MARKER = '<!--rich-->';

  // Must match the .c-* and .bg-* colors in lesson.css.
  const TEXT_COLORS = {
    ink: '#14161c', blue: '#1d4ed8', red: '#c0262c', green: '#17663a', orange: '#b45309', purple: '#7e22ce'
  };
  const HIGHLIGHTS = { yellow: '#fff1a8', green: '#cdeccf', blue: '#cfe0fc', pink: '#fbd5e3' };

  const isRich = text => String(text || '').startsWith(MARKER);

  // '#abc', '#aabbcc', 'rgb()', 'rgba()' and a few names → [r, g, b], else null.
  const NAMED = { black: '#000000', white: '#ffffff', red: '#ff0000', blue: '#0000ff', green: '#008000', yellow: '#ffff00', purple: '#800080', orange: '#ffa500' };
  function toRgb(value) {
    let v = String(value || '').trim().toLowerCase();
    v = NAMED[v] || v;
    let m = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
    if (m) {
      const hex = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
      return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
    }
    m = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/);
    if (!m || (m[4] !== undefined && Number(m[4]) === 0)) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  }

  function nearest(palette, rgb) {
    const distance = hex => toRgb(hex).reduce((sum, part, i) => sum + (part - rgb[i]) ** 2, 0);
    return Object.keys(palette).reduce((best, name) => distance(palette[name]) < distance(palette[best]) ? name : best);
  }

  // Pasted colors are snapped to the palette. null means "leave the default".
  function textColor(value) {
    const rgb = toRgb(value);
    if (!rgb || rgb.every(part => part > 215)) return null;
    const name = nearest(TEXT_COLORS, rgb);
    return name === 'ink' ? null : name;
  }

  function highlight(value) {
    const rgb = toRgb(value);
    if (!rgb || rgb.every(part => part > 244) || rgb[0] + rgb[1] + rgb[2] < 450) return null;
    return nearest(HIGHLIGHTS, rgb);
  }

  // blob: is only for pictures that are waiting in the admin editor to be uploaded.
  function safeImageUrl(url, allowBlob) {
    const value = String(url || '').trim();
    if (/^https:\/\/[^\s"'<>]+$/i.test(value)) return value;
    return allowBlob && value.startsWith('blob:') ? value : null;
  }

  const api = { MARKER, TEXT_COLORS, HIGHLIGHTS, isRich, textColor, highlight, safeImageUrl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Rich = api;

  // ── Browser only ─────────────────────────────────────────

  const DROP = new Set(['script', 'style', 'template', 'iframe', 'object', 'embed', 'svg', 'math', 'head', 'meta', 'title', 'link', 'noscript', 'button', 'input', 'select', 'textarea']);
  const BLOCK = new Set(['p', 'h2', 'h3', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'td', 'th']);
  const RENAME = { h1: 'h2', h4: 'h3', h5: 'h3', h6: 'h3' };
  const isBlock = node => node.nodeType === 1 && BLOCK.has(node.localName);
  const classValue = (el, prefix, allowed) => [...el.classList].map(c => c.startsWith(prefix) ? c.slice(prefix.length) : '').find(c => allowed.includes(c));

  // The formatting in force inside `el`, given the formatting around it.
  function formatOf(el, outer) {
    const f = { ...outer };
    const tag = el.localName;
    const style = el.style;
    if (tag === 'b' || tag === 'strong') f.b = true;
    if (tag === 'i' || tag === 'em') f.i = true;
    if (tag === 'u') f.u = true;
    if (tag === 's' || tag === 'strike' || tag === 'del') f.s = true;
    if (tag === 'sub' || tag === 'sup') f.script = tag;

    if (style.fontWeight) f.b = style.fontWeight === 'bold' || Number(style.fontWeight) >= 600;
    if (style.fontStyle) f.i = style.fontStyle === 'italic';
    const decoration = `${style.textDecorationLine || ''} ${style.textDecoration || ''}`;
    if (decoration.includes('underline')) f.u = true;
    if (decoration.includes('line-through')) f.s = true;

    const colorClass = classValue(el, 'c-', Object.keys(TEXT_COLORS));
    if (colorClass) f.color = colorClass === 'ink' ? null : colorClass;
    const color = style.color || (tag === 'font' && el.getAttribute('color'));
    if (color) f.color = textColor(color);

    // A background on a block or a table cell is page decoration, not a marker pen.
    if (!BLOCK.has(tag) && tag !== 'div') {
      const bgClass = classValue(el, 'bg-', Object.keys(HIGHLIGHTS));
      if (bgClass) f.bg = bgClass;
      if (style.backgroundColor) f.bg = highlight(style.backgroundColor);
    }
    return f;
  }

  function formatted(text, f) {
    let node = document.createTextNode(text);
    const wrap = (tag, className) => {
      const el = document.createElement(tag);
      if (className) el.className = className;
      el.append(node);
      node = el;
    };
    if (!text.trim() && !f.bg && !f.u && !f.s) return node;
    if (f.script) wrap(f.script);
    if (f.s) wrap('s');
    if (f.u) wrap('u');
    if (f.i) wrap('em');
    if (f.b) wrap('strong');
    const classes = [f.color && `c-${f.color}`, f.bg && `bg-${f.bg}`].filter(Boolean).join(' ');
    if (classes) wrap('span', classes);
    return node;
  }

  const hasSubstance = nodes => nodes.some(n => n.nodeType === 1 ? true : n.textContent.trim() !== '');

  // Wraps each run of loose inline content in a paragraph.
  function paragraphs(nodes, align) {
    const out = [];
    let run = [];
    const flush = () => {
      if (hasSubstance(run)) {
        const p = document.createElement('p');
        if (align) p.className = align;
        p.append(...run);
        out.push(p);
      }
      run = [];
    };
    for (const node of nodes) {
      if (isBlock(node)) { flush(); out.push(node); } else run.push(node);
    }
    flush();
    return out;
  }

  function alignOf(el) {
    const value = el.style.textAlign || el.getAttribute('align') || classValue(el, 'al-', ['center', 'right']);
    return value === 'center' || value === 'right' ? `al-${value}` : '';
  }

  function clean(source, format, options) {
    if (source.nodeType === 3) {
      // Line breaks in pasted HTML are only source formatting.
      const text = source.nodeValue.replace(/[\r\n\t]+/g, ' ');
      return text ? [formatted(text, format)] : [];
    }
    if (source.nodeType !== 1) return [];
    const tag = RENAME[source.localName] || source.localName;
    if (DROP.has(tag)) return [];
    if (tag === 'br') return [document.createElement('br')];
    if (tag === 'img') {
      const src = safeImageUrl(source.getAttribute('src'), options.allowBlob);
      if (!src) return [];
      const img = document.createElement('img');
      img.src = src;
      img.alt = source.getAttribute('alt') || '';
      img.className = `img-${classValue(source, 'img-', ['s', 'm', 'l']) || 'l'}`;
      return [img];
    }

    const inner = formatOf(source, format);
    const children = [...source.childNodes].flatMap(child => clean(child, inner, options));
    const align = alignOf(source);

    if (tag === 'div' || tag === 'blockquote' || tag === 'center') {
      return paragraphs(children, tag === 'center' ? 'al-center' : align);
    }
    if (!BLOCK.has(tag)) return children;

    // Browsers sometimes put a list or a table inside a paragraph or heading.
    if ((tag === 'p' || tag === 'h2' || tag === 'h3') && children.some(isBlock)) return paragraphs(children, align);

    const el = document.createElement(tag);
    if (align) el.className = align;
    if (tag === 'ol' && source.start > 1) el.start = source.start;
    if (tag === 'td' || tag === 'th') {
      for (const name of ['colspan', 'rowspan']) {
        const span = Number(source.getAttribute(name));
        if (span > 1 && span <= 50) el.setAttribute(name, span);
      }
    }
    if (tag === 'ul' || tag === 'ol' || tag === 'table' || tag === 'thead' || tag === 'tbody' || tag === 'tr') {
      // Whitespace between list items or rows is not content.
      el.append(...children.filter(c => c.nodeType === 1 || c.textContent.trim()));
      return el.childNodes.length ? [el] : [];
    }
    el.append(...children);
    // An empty paragraph is a blank line the author left on purpose.
    if (!el.childNodes.length && tag === 'p') el.append(document.createElement('br'));
    return [el];
  }

  // Clean block nodes from the children of `source`.
  api.sanitize = function (source, options = {}) {
    return paragraphs([...source.childNodes].flatMap(child => clean(child, {}, options)));
  };

  api.parse = (html, options) => api.sanitize(new DOMParser().parseFromString(html, 'text/html').body, options);

  // The string to store for what is in the editor; '' when there is nothing to show.
  api.serialize = function (editor, options) {
    const nodes = api.sanitize(editor, options);
    const blank = n => !n.textContent.trim() && !n.matches('table, img') && !n.querySelector('table, img');
    while (nodes.length && blank(nodes[0])) nodes.shift();
    while (nodes.length && blank(nodes[nodes.length - 1])) nodes.pop();
    if (!nodes.length) return '';
    const box = document.createElement('div');
    box.append(...nodes);
    return MARKER + box.innerHTML;
  };

  api.render = function (container, text, options) {
    if (!isRich(text)) return root.Content.renderLesson(container, text);
    container.replaceChildren(...api.parse(text.slice(MARKER.length), options));
    // Wide tables scroll sideways on a phone instead of stretching the page.
    for (const table of container.querySelectorAll('table')) {
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      table.replaceWith(wrap);
      wrap.append(table);
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
