// Course content logic shared by the learner app and the admin page.
// Pure functions only (no DOM, no network) so they can run under `node --test`.
(function (root) {
  const BULLET = /^(?:[܀•▪*➢❖⮚]|[-–—](?=\s))\s*/;
  const NUMBERED = /^(\d{1,2})[.)]\s+/;

  // A short line written entirely in capitals ("SİFƏT", "SUFFİKSLƏR").
  function isHeading(line) {
    if (line.length > 60 || line.includes('[')) return false;
    const letters = line.match(/\p{L}/gu);
    return !!letters && letters.length >= 3 && !/\p{Ll}/u.test(line);
  }

  // Lesson text is plain text typed by a person. Turn it into blocks:
  // { type: 'h' | 'p', text } and { type: 'ul', items } / { type: 'ol', items, start }.
  function parseLesson(text) {
    const blocks = [];
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) { blocks.push(null); continue; }
      const last = blocks[blocks.length - 1];
      const number = line.match(NUMBERED);
      if (BULLET.test(line)) {
        const item = line.replace(BULLET, '');
        if (last && last.type === 'ul') last.items.push(item);
        else blocks.push({ type: 'ul', items: [item] });
      } else if (number) {
        const item = line.replace(NUMBERED, '');
        const n = Number(number[1]);
        if (last && last.type === 'ol' && last.start + last.items.length === n) last.items.push(item);
        else blocks.push({ type: 'ol', start: n, items: [item] });
      } else {
        blocks.push({ type: isHeading(line) ? 'h' : 'p', text: line });
      }
    }
    return blocks.filter(Boolean);
  }

  // "The Noun - İsim" → { az: 'İsim', en: 'The Noun' }. Anything else stays whole.
  function splitTitle(title) {
    const parts = String(title).split(' - ');
    if (parts.length === 2 && !title.includes(' / ')) return { az: parts[1].trim(), en: parts[0].trim() };
    return { az: String(title), en: '' };
  }

  // A topic is shown to learners only when there is something to read or hear.
  function hasContent(node) {
    return !!((node.lesson && node.lesson.trim()) || node.audio);
  }

  function applyRow(node, row) {
    if (!row) return node;
    return {
      ...node,
      lesson: row.lesson || '',
      audio: row.audio_url || '',
      questions: Array.isArray(row.questions) ? row.questions : []
    };
  }

  // Overlay rows from the lesson_content table on the course outline file,
  // then drop empty topics and empty sections.
  function mergeCurriculum(base, rows) {
    const byId = new Map((rows || []).map(r => [r.node_id, r]));
    return {
      sections: base.sections
        .map(s => ({ ...s, nodes: s.nodes.map(n => applyRow(n, byId.get(n.id))).filter(hasContent) }))
        .filter(s => s.nodes.length > 0)
    };
  }

  // The outline the admin edits is stored as ids and titles only, in order:
  // { sections: [{ id, title, nodes: [{ id, title }] }] }. Lesson text, audio and
  // questions stay with the topic id (in curriculum.json or lesson_content).
  function isOutline(value) {
    return !!value && Array.isArray(value.sections) && value.sections.every(s =>
      s && typeof s.id === 'string' && s.id && typeof s.title === 'string' && Array.isArray(s.nodes) &&
      s.nodes.every(n => n && typeof n.id === 'string' && n.id && typeof n.title === 'string'));
  }

  function outlineOf(course) {
    return { sections: course.sections.map(s => ({ id: s.id, title: s.title, nodes: s.nodes.map(n => ({ id: n.id, title: n.title })) })) };
  }

  // The course file arranged the way the saved outline says. A missing or malformed
  // outline leaves the file as it is. Topics the file does not know start empty.
  function applyOutline(file, saved) {
    if (!isOutline(saved)) return file;
    const sections = new Map(file.sections.map(s => [s.id, s]));
    const nodes = new Map(file.sections.flatMap(s => s.nodes).map(n => [n.id, n]));
    return {
      sections: saved.sections.map(s => {
        const { nodes: _, ...rest } = sections.get(s.id) || {};
        return { ...rest, id: s.id, title: s.title, nodes: s.nodes.map(n => ({ ...(nodes.get(n.id) || {}), id: n.id, title: n.title })) };
      })
    };
  }

  const QUESTION_TYPES = ['multiple_choice', 'true_false', 'fill_blank'];

  // Returns clean question objects, or throws an Error with a message for the admin.
  function cleanQuestions(list) {
    return list.map((q, i) => {
      const fail = msg => { throw new Error(`Sual ${i + 1}: ${msg}`); };
      if (!QUESTION_TYPES.includes(q.type)) fail('sual növü seçilməyib.');
      const question = String(q.question || '').trim();
      if (!question) fail('sual mətni boşdur.');

      if (q.type === 'true_false') {
        if (typeof q.answer !== 'boolean') fail('doğru və ya yanlış seçin.');
        return { type: q.type, question, answer: q.answer };
      }
      if (q.type === 'fill_blank') {
        const answer = String(q.answer || '').trim();
        if (!answer) fail('cavab boşdur.');
        return { type: q.type, question, answer };
      }
      const all = (q.options || []).map(o => String(o || '').trim());
      const options = all.filter(Boolean);
      if (options.length < 2) fail('ən azı iki variant yazın.');
      if (new Set(options.map(o => o.toLowerCase())).size !== options.length) fail('eyni variant iki dəfə yazılıb.');
      const answer = String(q.answer || '').trim();
      if (!answer || !options.includes(answer)) fail('düzgün variantı işarələyin.');
      return { type: q.type, question, options, answer };
    });
  }

  // What a new learner can say about their English, and the section each starts at.
  // Add a level when the lessons it would start at are written.
  const LEVELS = [
    { id: 'new', label: 'Yeni başlayıram', note: 'İngilis dilinə təzə başlayıram', section: 'fonetika' },
    { id: 'reader', label: 'Oxuya bilirəm', note: 'İngiliscə sözləri oxuya bilirəm', section: 'isim' },
    { id: 'nouns', label: 'İsimləri bilirəm', note: 'İsim mövzusu mənə tanışdır', section: 'sifet' }
  ];

  // Where a learner stands. `sections` are the published ones; `order` lists every
  // section id of the course, so that a start section with nothing in it still counts.
  // `skipped` holds the topics before the start: open to read, but not completed.
  function placement(sections, order, startSection, completed) {
    const done = new Set(completed);
    const nodes = sections.flatMap(s => s.nodes);
    const start = order.indexOf(startSection);
    let skipped = new Set(sections.filter(s => order.indexOf(s.id) < start).flatMap(s => s.nodes).map(n => n.id));
    // Nothing published from the start onwards: begin at the beginning instead.
    if (skipped.size === nodes.length) skipped = new Set();
    return {
      done,
      skipped,
      total: nodes.length,
      completed: nodes.filter(n => done.has(n.id)).length,
      next: nodes.find(n => !done.has(n.id) && !skipped.has(n.id)) || null
    };
  }

  function topicStatus(id, { done, skipped, next }) {
    if (done.has(id)) return 'done';
    if (next && next.id === id) return 'current';
    return skipped.has(id) ? 'open' : 'locked';
  }

  // Topics finished on this device but not yet saved on the server stay finished
  // when the server's list is read back; order follows the server, then this device.
  function mergeProgress(server, local) {
    return [...new Set([...(Array.isArray(server) ? server : []), ...(Array.isArray(local) ? local : [])])];
  }

  // Runs async tasks strictly one after another. A task that fails does not stop the next.
  function serialQueue() {
    let tail = Promise.resolve();
    return task => {
      const result = tail.then(task);
      tail = result.catch(() => {});
      return result;
    };
  }

  const api = { mergeProgress, serialQueue, parseLesson, splitTitle, hasContent, applyRow, mergeCurriculum, isOutline, outlineOf, applyOutline, cleanQuestions, LEVELS, placement, topicStatus };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Content = api;

  // Shared DOM renderer for lesson text (browser only; uses textContent throughout).
  api.renderLesson = function (container, text) {
    container.replaceChildren(...parseLesson(text).map(block => {
      if (block.type === 'ul' || block.type === 'ol') {
        const list = document.createElement(block.type);
        if (block.type === 'ol') list.start = block.start;
        list.append(...block.items.map(item => {
          const li = document.createElement('li');
          li.textContent = item;
          return li;
        }));
        return list;
      }
      const el = document.createElement(block.type === 'h' ? 'h2' : 'p');
      el.textContent = block.text;
      return el;
    }));
  };
})(typeof window !== 'undefined' ? window : globalThis);
