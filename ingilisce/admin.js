// İngiliscə Öyrən: admin panel.
// `db` comes from config.js, `Content` from content.js, `h` from ui.js,
// `Rich` from rich.js, `richEditor` from editor.js, `Importer` from importer.js,
// `bulkImporter` and `downloadCsv` from bulk.js.
// Write access is enforced by the database (RLS + is_admin()), not by this page.

const $ = id => document.getElementById(id);

const AUDIO_BUCKET = 'lesson-audio';
const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
const MIGRATION = 'ingilisce/migrations/2026-11-27-lesson-content.sql';
const IMAGE_BUCKET = 'lesson-images';
const IMAGE_MIGRATION = 'ingilisce/migrations/2026-12-01-lesson-images.sql';
const OUTLINE_MIGRATION = 'ingilisce/migrations/2026-12-06-course-outline.sql';

function setStatus(id, message, kind) {
  const el = typeof id === 'string' ? $(id) : id;
  el.textContent = message;
  el.className = `status${kind ? ` ${kind}` : ''}`;
}

function showToast(message) {
  document.querySelector('.toast')?.remove();
  const toast = h('div', { class: 'toast', role: 'status' }, message);
  document.body.append(toast);
  setTimeout(() => toast.remove(), 4000);
}

// What failed and what to do, for the admin; the technical text goes to the console.
function failText(what, error) {
  console.error(what, error);
  const detail = `${error?.statusCode || error?.status || ''} ${error?.message || ''}`;
  if (/row-level security|permission denied|not authorized|jwt/i.test(detail)) {
    return `${what}: icazə yoxdur. Çıxış edib admin hesabı ilə yenidən daxil olun.`;
  }
  if (/mime type|exceeded the maximum|too large|\b41[35]\b/i.test(detail)) {
    return `${what}: bu fayl qəbul edilmir. MP3, M4A, OGG və ya WAV faylı seçin (ən çoxu 20 MB).`;
  }
  if (!navigator.onLine || /failed to fetch|networkerror|network request|load failed/i.test(detail)) {
    return `${what}. İnterneti yoxlayıb yenidən cəhd edin.`;
  }
  return `${what}. Yenidən cəhd edin.`;
}

// ── Sign in ──────────────────────────────────────────────

async function nameToEmail(name) {
  const data = new TextEncoder().encode(name.toLowerCase());
  const hash = await crypto.subtle.digest('SHA-256', data);
  const hex = [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
  return hex + '@ingilisce.app';
}

$('loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('loginBtn');
  const errorBox = $('loginErr');
  errorBox.hidden = true;
  button.disabled = true;
  button.textContent = 'Gözləyin…';
  try {
    const email = await nameToEmail($('adminName').value.trim());
    const { error } = await db.auth.signInWithPassword({ email, password: $('adminPwd').value });
    if (error) {
      if (/invalid login credentials/i.test(error.message)) throw Object.assign(new Error('Ad və ya şifrə yanlışdır.'), { friendly: true });
      throw error;
    }

    // The same is_admin() check the database policies rely on.
    const { data: isAdmin } = await db.rpc('is_admin');
    if (!isAdmin) {
      await db.auth.signOut();
      throw Object.assign(new Error('Giriş icazəniz yoxdur.'), { friendly: true });
    }
    $('loginWrap').hidden = true;
    $('adminWrap').hidden = false;
    loadLessons();
  } catch (e) {
    errorBox.textContent = e.friendly ? e.message : failText('Daxil olmaq alınmadı', e);
    errorBox.hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = 'Daxil ol';
  }
});

$('signOutBtn').addEventListener('click', async () => {
  if (!confirmDiscard()) return;
  if (editor.dirty) clearDraft(editor.nodeId);
  editor.dirty = false;
  await db.auth.signOut();
  location.reload();
});

// ── Tabs ─────────────────────────────────────────────────

const LOADERS = { lessons: () => {}, questions: () => loadQuestions(), vocab: () => loadVocabItems() };

document.querySelectorAll('[data-tab]').forEach(tab => tab.addEventListener('click', () => {
  document.querySelectorAll('[data-tab]').forEach(other => {
    const on = other === tab;
    if (on) other.setAttribute('aria-current', 'page');
    else other.removeAttribute('aria-current');
    $(`panel-${other.dataset.tab}`).hidden = !on;
  });
  LOADERS[tab.dataset.tab]();
}));

// ── Lessons ──────────────────────────────────────────────

let fileOutline = null;       // curriculum.json as shipped
let outline = null;           // fileOutline arranged by the saved course_outline
let outlineError = null;      // set when course_outline cannot be read
let structureMode = false;    // the topic list shows create/rename/move/delete controls
let rows = new Map();         // node_id → lesson_content row
let tableError = null;        // set when lesson_content cannot be read
const editor = { nodeId: null, draft: null, dirty: false, busy: false };

const findOutlineNode = id => outline.sections.flatMap(s => s.nodes).find(n => n.id === id);
const effectiveNode = node => Content.applyRow(node, rows.get(node.id));

async function loadLessons() {
  renderEditorMessage('Yüklənir…', '');
  try {
    const response = await fetch('curriculum.json');
    if (!response.ok) throw new Error(String(response.status));
    fileOutline = await response.json();
  } catch (e) {
    console.error('curriculum not loaded:', e);
    return renderEditorMessage('Kurs siyahısı yüklənmədi', 'Səhifəni yeniləyin.');
  }

  const { data, error } = await db.from('lesson_content').select('*');
  tableError = error || null;
  if (error) console.error('lesson_content not loaded:', error);
  rows = new Map((data || []).map(row => [row.node_id, row]));

  const saved = await db.from('course_outline').select('outline').eq('id', 1).maybeSingle();
  outlineError = saved.error || null;
  if (saved.error) console.error('course_outline not loaded:', saved.error);
  outline = Content.applyOutline(fileOutline, saved.data?.outline);

  renderTopicList();
  renderEditorMessage('Mövzu seçin', 'Siyahıdan mövzu seçib mətnini, səsini və suallarını yazın. Boş mövzular öyrənənlərə görünmür.');
}

function tableNotice() {
  if (!tableError) return null;
  const missing = tableError.code === 'PGRST205' || tableError.code === '42P01';
  return h('p', { class: 'error-text', role: 'alert' },
    missing
      ? `Dərsləri yadda saxlamaq üçün baza hələ hazır deyil: ${MIGRATION} faylını Supabase → SQL Editor-də bir dəfə işə salın.`
      : failText('Saxlanmış dərslər oxunmadı', tableError));
}

function renderEditorMessage(title, text) {
  $('editor').replaceChildren(h('div', { class: 'editor-empty' },
    h('h1', {}, title),
    h('p', { class: 'muted' }, text),
    tableNotice()));
}

function topicState(node) {
  if (!Content.hasContent(effectiveNode(node))) return { label: 'Boş', live: false };
  return { label: rows.has(node.id) ? 'Dərc edilib · redaktə' : 'Dərc edilib', live: true };
}

function renderTopicList() {
  if (!outline) return;
  $('structureBtn').setAttribute('aria-pressed', String(structureMode));
  $('structureBtn').textContent = structureMode ? 'Redaktəni bitir' : 'Quruluşu redaktə et';
  $('topicList').classList.toggle('structure', structureMode);
  if (structureMode) return renderStructureList();
  const term = $('topicSearch').value.trim().toLocaleLowerCase('az');
  const filter = $('topicFilter').value;
  let published = 0;
  let total = 0;

  const groups = outline.sections.map(section => {
    const buttons = [];
    for (const node of section.nodes) {
      const state = topicState(node);
      total += 1;
      if (state.live) published += 1;
      if (filter === 'published' && !state.live) continue;
      if (filter === 'empty' && state.live) continue;
      if (term && !`${node.title} ${section.title}`.toLocaleLowerCase('az').includes(term)) continue;
      buttons.push(h('button', {
        type: 'button',
        'data-node': node.id,
        'aria-current': node.id === editor.nodeId ? 'true' : undefined,
        onclick: () => openTopic(node.id)
      },
      h('span', {}, node.title),
      h('span', { class: `topic-state${state.live ? ' live' : ''}` }, state.label)));
    }
    return buttons.length ? h('div', {}, h('h2', {}, section.title), buttons) : null;
  }).filter(Boolean);

  $('topicCount').textContent = `${published} / ${total} mövzu dərc edilib`;
  $('topicList').replaceChildren(...(groups.length ? groups : [h('p', { class: 'empty' }, 'Uyğun mövzu yoxdur.')]));
}

// ── Structure: create, rename, move and delete sections and topics ──

const newId = prefix => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

function outlineNotice() {
  if (!outlineError) return null;
  const missing = outlineError.code === 'PGRST205' || outlineError.code === '42P01';
  return missing
    ? `Quruluşu dəyişmək üçün baza hələ hazır deyil: ${OUTLINE_MIGRATION} faylını Supabase → SQL Editor-də bir dəfə işə salın.`
    : failText('Kurs quruluşu oxunmadı', outlineError);
}

// Saves a changed copy of the outline; the page only switches to it once the database has it.
const outlineQueue = Content.serialQueue();
// Changes are saved one at a time, each built from the outline the one before left,
// so two quick clicks do not overwrite each other.
function changeOutline(change) {
  return outlineQueue(() => applyOutlineChange(change));
}

async function applyOutlineChange(change) {
  if (editor.busy) return false;
  const next = JSON.parse(JSON.stringify(Content.outlineOf(outline)));
  if (change(next) === false) return false;
  const { error } = await db.from('course_outline').upsert({ id: 1, outline: next, updated_at: new Date().toISOString() });
  if (error) {
    showToast(outlineError ? outlineNotice() : failText('Quruluş yadda saxlanmadı', error));
    return false;
  }
  outline = Content.applyOutline(fileOutline, next);
  renderTopicList();
  return true;
}

function askTitle(message, current = '') {
  const title = prompt(message, current);
  return title === null ? null : title.trim().replace(/\s+/g, ' ') || null;
}

const swap = (list, i, step) => {
  const to = i + step;
  if (to < 0 || to >= list.length) return false;
  [list[i], list[to]] = [list[to], list[i]];
};

function addSection() {
  const title = askTitle('Yeni bölmənin adı:');
  if (title) changeOutline(next => next.sections.push({ id: newId('s'), title, nodes: [] }));
}

function renameSection(id) {
  const title = askTitle('Bölmənin yeni adı:', outline.sections.find(s => s.id === id).title);
  if (title) changeOutline(next => { next.sections.find(s => s.id === id).title = title; });
}

function moveSection(id, step) {
  changeOutline(next => swap(next.sections, next.sections.findIndex(s => s.id === id), step));
}

async function deleteSection(id) {
  const section = outline.sections.find(s => s.id === id);
  const count = section.nodes.length;
  if (!confirm(count
    ? `"${section.title}" bölməsi və içindəki ${count} mövzu (mətn, səs, suallar) silinəcək. Geri qaytarmaq olmur. Davam edilsin?`
    : `"${section.title}" bölməsi silinsin?`)) return;
  if (section.nodes.some(n => n.id === editor.nodeId) && !confirmDiscard()) return;
  const ids = section.nodes.map(n => n.id);
  if (await changeOutline(next => { next.sections = next.sections.filter(s => s.id !== id); })) await purgeTopics(ids);
}

function addTopic(sectionId) {
  const title = askTitle('Yeni mövzunun adı:');
  if (!title) return;
  const nodeId = newId('n');
  changeOutline(next => next.sections.find(s => s.id === sectionId).nodes.push({ id: nodeId, title })).then(ok => {
    if (ok) { structureMode = false; renderTopicList(); openTopic(nodeId); }
  });
}

async function renameTopic(id) {
  const title = askTitle('Mövzunun yeni adı:', findOutlineNode(id).title);
  if (!title) return;
  if (await changeOutline(next => { next.sections.flatMap(s => s.nodes).find(n => n.id === id).title = title; }) && id === editor.nodeId) {
    const heading = document.querySelector('#editor .editor-head h1');
    if (heading) heading.textContent = title;
  }
}

function moveTopic(id, step) {
  changeOutline(next => {
    const nodes = next.sections.find(s => s.nodes.some(n => n.id === id)).nodes;
    return swap(nodes, nodes.findIndex(n => n.id === id), step);
  });
}

function moveTopicToSection(id, sectionId) {
  changeOutline(next => {
    const from = next.sections.find(s => s.nodes.some(n => n.id === id));
    if (from.id === sectionId) return false;
    const [node] = from.nodes.splice(from.nodes.findIndex(n => n.id === id), 1);
    next.sections.find(s => s.id === sectionId).nodes.push(node);
  }).then(() => {
    if (id === editor.nodeId) {
      const heading = document.querySelector('#editor .editor-head p.muted');
      if (heading) heading.textContent = outline.sections.find(s => s.nodes.some(n => n.id === id)).title;
    }
  });
}

async function deleteTopic(id) {
  const node = findOutlineNode(id);
  if (!confirm(`"${node.title}" mövzusu (mətn, səs, suallar) silinəcək. Geri qaytarmaq olmur. Davam edilsin?`)) return;
  if (id === editor.nodeId && !confirmDiscard()) return;
  if (await changeOutline(next => { next.sections.forEach(s => { s.nodes = s.nodes.filter(n => n.id !== id); }); })) await purgeTopics([id]);
}

// Removes what the admin saved for topics that are gone: the row, its audio and its pictures.
async function purgeTopics(ids) {
  if (ids.includes(editor.nodeId)) {
    clearDraft(editor.nodeId);
    Object.assign(editor, { nodeId: null, draft: null, dirty: false });
    $('panel-lessons').classList.remove('editing');
    renderEditorMessage('Mövzu seçin', 'Siyahıdan mövzu seçib mətnini, səsini və suallarını yazın. Boş mövzular öyrənənlərə görünmür.');
  }
  const saved = ids.filter(id => rows.has(id));
  const audio = saved.map(id => storagePath(rows.get(id).audio_url));
  const pictures = saved.flatMap(id => imagePaths(rows.get(id).lesson));
  ids.forEach(clearDraft);
  if (saved.length) {
    const { error } = await db.from('lesson_content').delete().in('node_id', saved);
    if (error) return showToast(failText('Mövzu siyahıdan çıxarıldı, amma saxlanmış məzmunu silinmədi', error));
    saved.forEach(id => rows.delete(id));
    for (const path of audio) await removeAudio(path);
    await removeUnusedImages(pictures);
  }
  renderTopicList();
  showToast('Silindi.');
}

function renderStructureList() {
  const notice = outlineNotice();
  const sections = outline.sections;
  const button = (label, onclick, props = {}) => h('button', { type: 'button', class: 'btn quiet small', onclick, ...props }, label);
  $('topicCount').textContent = `${sections.length} bölmə · ${sections.reduce((n, s) => n + s.nodes.length, 0)} mövzu`;
  $('topicList').replaceChildren(
    notice && h('p', { class: 'error-text', role: 'alert' }, notice),
    ...sections.map((section, si) => h('div', { class: 'struct-section' },
      h('div', { class: 'struct-head' },
        h('h2', {}, section.title),
        h('div', { class: 'struct-actions' },
          button('↑', () => moveSection(section.id, -1), { disabled: si === 0, 'aria-label': `${section.title} bölməsini yuxarı apar` }),
          button('↓', () => moveSection(section.id, 1), { disabled: si === sections.length - 1, 'aria-label': `${section.title} bölməsini aşağı apar` }),
          button('Adı dəyiş', () => renameSection(section.id)),
          button('Sil', () => deleteSection(section.id), { class: 'btn danger small' }))),
      section.nodes.map((node, ni) => {
        const select = h('select', {
          'aria-label': `${node.title} mövzusunu köçür`,
          onchange: () => moveTopicToSection(node.id, select.value)
        },
        sections.map(s => h('option', { value: s.id }, s.title)));
        select.value = section.id;
        return h('div', { class: 'struct-topic' },
          h('span', { class: 'struct-title' }, node.title),
          h('div', { class: 'struct-actions' },
            button('↑', () => moveTopic(node.id, -1), { disabled: ni === 0, 'aria-label': `${node.title} mövzusunu yuxarı apar` }),
            button('↓', () => moveTopic(node.id, 1), { disabled: ni === section.nodes.length - 1, 'aria-label': `${node.title} mövzusunu aşağı apar` }),
            button('Adı dəyiş', () => renameTopic(node.id)),
            button('Sil', () => deleteTopic(node.id), { class: 'btn danger small' }),
            select));
      }),
      button('+ Mövzu əlavə et', () => addTopic(section.id), { class: 'btn secondary small struct-add' }))),
    button('+ Bölmə əlavə et', addSection, { class: 'btn secondary struct-add' }));
}

$('structureBtn').addEventListener('click', () => { structureMode = !structureMode; renderTopicList(); });

$('topicSearch').addEventListener('input', renderTopicList);
$('topicFilter').addEventListener('change', renderTopicList);

function confirmDiscard() {
  return !editor.dirty || confirm('Yadda saxlanmamış dəyişikliklər itəcək. Davam edilsin?');
}

window.addEventListener('beforeunload', event => {
  if (editor.dirty) event.preventDefault();
});

// ── Drafts ──
// Unsaved typing is kept in this browser, so a crash or a flat battery does not
// lose it. Chosen files (audio, new pictures) cannot be kept this way.

let draftTimer = null;
const draftKey = nodeId => `igp_draft_${nodeId}`;

function storeDraft() {
  clearTimeout(draftTimer);
  const { nodeId, draft, dirty } = editor;
  if (!dirty || !draft?.read) return;
  const full = draft.read();
  const lesson = full.replace(/<img[^>]*src="blob:[^>]*>/g, '');
  try {
    localStorage.setItem(draftKey(nodeId), JSON.stringify({
      lesson, audio: draft.audio, questions: draft.questions,
      lostFiles: !!draft.file || lesson !== full,
      base: rows.get(nodeId)?.updated_at || null,
      at: Date.now()
    }));
  } catch (e) {
    console.error('draft not kept:', e);
  }
}

function readDraft(nodeId) {
  try {
    const stored = JSON.parse(localStorage.getItem(draftKey(nodeId)));
    return stored && Array.isArray(stored.questions) ? stored : null;
  } catch { return null; }
}

function clearDraft(nodeId) {
  clearTimeout(draftTimer);
  localStorage.removeItem(draftKey(nodeId));
}

function draftNotice(nodeId) {
  const stored = readDraft(nodeId);
  if (!stored) return null;
  const when = new Date(stored.at).toLocaleString('az', { dateStyle: 'short', timeStyle: 'short' });
  const stale = stored.base !== (rows.get(nodeId)?.updated_at || null);
  const box = h('div', { class: 'notice draft-notice', role: 'status' },
    h('p', {}, `Yadda saxlanmamış qaralama var (${when}).`,
      stale && ' Ondan sonra bu mövzu yenidən yadda saxlanılıb.',
      stored.lostFiles && ' Seçilmiş səs və ya yeni şəkillər qaralamada qalmayıb.'),
    h('button', {
      type: 'button', class: 'btn small',
      onclick: () => {
        if (editor.dirty && !confirm('İndi yazdıqlarınız qaralama ilə əvəz olunacaq. Davam edilsin?')) return;
        Object.assign(editor.draft, { lesson: stored.lesson, audio: stored.audio, file: null, questions: stored.questions });
        editor.dirty = true;
        renderEditor({ restored: true });
        setStatus('lessonStatus', 'Qaralama bərpa edildi. Hələ yadda saxlanmayıb.');
      }
    }, 'Bərpa et'),
    h('button', {
      type: 'button', class: 'btn danger small',
      onclick: () => { clearDraft(nodeId); box.remove(); }
    }, 'Qaralamanı sil'));
  return box;
}

window.addEventListener('pagehide', storeDraft);

document.addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
  if ($('adminWrap').hidden || $('panel-lessons').hidden || !editor.draft) return;
  event.preventDefault();
  if (!tableError) saveLesson();
});

// A question while it is being edited; `correct` is the index of the right option.
function toDraftQuestion(question) {
  if (question.type === 'multiple_choice') {
    const options = [...(question.options || [])];
    const answer = String(question.answer).trim().toLowerCase();
    return { type: question.type, question: question.question, options, correct: options.findIndex(o => String(o).trim().toLowerCase() === answer) };
  }
  const answer = question.type === 'true_false' ? String(question.answer) === 'true' : String(question.answer);
  return { type: question.type, question: question.question, answer };
}

function blankQuestion(type, question = '') {
  if (type === 'multiple_choice') return { type, question, options: ['', '', '', ''], correct: -1 };
  return { type, question, answer: type === 'true_false' ? null : '' };
}

function openTopic(nodeId, { force } = {}) {
  if (editor.busy || (!force && (nodeId === editor.nodeId && editor.draft))) {
    $('panel-lessons').classList.add('editing');
    return;
  }
  if (!force && !confirmDiscard()) return;
  // Leaving on purpose throws the unsaved changes away, so their draft goes too.
  if (!force && editor.dirty) clearDraft(editor.nodeId);
  clearTimeout(draftTimer);

  const node = effectiveNode(findOutlineNode(nodeId));
  editor.nodeId = nodeId;
  editor.dirty = false;
  editor.draft = {
    lesson: node.lesson || '',
    audio: node.audio || '',
    file: null,
    images: new Map(),          // blob: URL → picture file waiting to be uploaded
    questions: (node.questions || []).map(toDraftQuestion)
  };
  renderTopicList();
  renderEditor();
  $('panel-lessons').classList.add('editing');
  $('editor').scrollTop = 0;
  if (window.matchMedia('(max-width: 900px)').matches) window.scrollTo(0, 0);
}

function markDirty() {
  editor.dirty = true;
  const status = $('lessonStatus');
  if (status) setStatus(status, 'Yadda saxlanmayıb');
  clearTimeout(draftTimer);
  draftTimer = setTimeout(storeDraft, 1000);
}

function renderEditor({ restored } = {}) {
  const node = findOutlineNode(editor.nodeId);
  const section = outline.sections.find(s => s.nodes.includes(node));
  const draft = editor.draft;

  // The saved string is only replaced once the admin changes something.
  draft.edited = false;
  const text = richEditor({
    text: draft.lesson,
    images: draft.images,
    onChange: () => { draft.edited = true; markDirty(); },
    onError: showToast
  });
  draft.read = () => draft.edited ? text.value() : draft.lesson.trim();

  const audioBox = h('div');
  const questionBox = h('div');

  function renderAudio() {
    const input = h('input', {
      type: 'file', accept: '.mp3,.m4a,.aac,.ogg,.wav,.webm', class: 'sr-only',
      onchange: () => {
        const file = input.files[0];
        if (!file) return;
        if (!/\.(mp3|m4a|aac|ogg|wav|webm)$/i.test(file.name)) {
          input.value = '';
          return showToast('MP3, M4A, OGG və ya WAV faylı seçin.');
        }
        if (file.size > MAX_AUDIO_BYTES) {
          input.value = '';
          return showToast('Fayl 20 MB-dan böyükdür.');
        }
        draft.file = file;
        markDirty();
        renderAudio();
      }
    });
    const current = draft.file
      ? h('div', { class: 'audio-row' },
        h('span', {}, `Seçildi: ${draft.file.name}. Yadda saxlayanda yüklənəcək.`),
        h('button', { type: 'button', class: 'btn danger small', onclick: () => { draft.file = null; markDirty(); renderAudio(); } }, 'Seçimi ləğv et'))
      : draft.audio
        ? h('div', { class: 'audio-row' },
          h('audio', { controls: true, preload: 'none', src: draft.audio }),
          h('button', { type: 'button', class: 'btn danger small', onclick: () => { draft.audio = ''; markDirty(); renderAudio(); } }, 'Səsi sil'))
        : h('p', { class: 'muted audio-row' }, 'Bu mövzuda səs yoxdur.');
    audioBox.replaceChildren(current,
      h('label', { class: 'btn secondary small file-btn' }, draft.file || draft.audio ? 'Başqa fayl seç' : 'Fayl seç', input));
  }

  function renderQuestionEditors() {
    questionBox.replaceChildren(...draft.questions.map((q, i) => questionEditor(q, i)));
  }

  function questionEditor(q, i) {
    const type = h('select', {
      'aria-label': `Sual ${i + 1} növü`,
      onchange: () => { draft.questions[i] = blankQuestion(type.value, q.question); markDirty(); renderQuestionEditors(); }
    },
    h('option', { value: 'multiple_choice' }, 'Variantlı sual'),
    h('option', { value: 'true_false' }, 'Doğru / Yanlış'),
    h('option', { value: 'fill_blank' }, 'Boşluq doldurma'));
    type.value = q.type;

    const text = h('input', { type: 'text', oninput: () => { q.question = text.value; markDirty(); } });
    text.value = q.question;

    let answer;
    if (q.type === 'multiple_choice') {
      answer = h('fieldset', { class: 'q-answers' },
        h('legend', {}, 'Variantlar (düzgün olanı işarələyin)'),
        q.options.map((option, j) => {
          const field = h('input', { type: 'text', 'aria-label': `Variant ${j + 1}`, oninput: () => { q.options[j] = field.value; markDirty(); } });
          field.value = option;
          return h('div', { class: 'q-answer' },
            h('input', { type: 'radio', name: `correct-${i}`, checked: q.correct === j, 'aria-label': `Variant ${j + 1} düzgündür`, onchange: () => { q.correct = j; markDirty(); } }),
            field);
        }),
        q.options.length < 6 && h('div', {}, h('button', {
          type: 'button', class: 'btn quiet small',
          onclick: () => { q.options.push(''); markDirty(); renderQuestionEditors(); }
        }, 'Variant əlavə et')));
    } else if (q.type === 'true_false') {
      answer = h('fieldset', { class: 'q-answers' },
        h('legend', {}, 'Düzgün cavab'),
        [[true, 'Doğrudur'], [false, 'Yanlışdır']].map(([value, label]) =>
          h('div', { class: 'q-answer' }, h('label', {},
            h('input', { type: 'radio', name: `correct-${i}`, checked: q.answer === value, onchange: () => { q.answer = value; markDirty(); } }),
            label))));
    } else {
      const field = h('input', { type: 'text', oninput: () => { q.answer = field.value; markDirty(); } });
      field.value = q.answer;
      answer = h('label', { class: 'field' }, h('span', {}, 'Düzgün cavab'), field,
        h('small', {}, 'Sualda boşluğu ___ ilə göstərin. Böyük və kiçik hərf fərqi yoxdur.'));
    }

    return h('fieldset', { class: 'q-edit' },
      h('legend', { class: 'sr-only' }, `Sual ${i + 1}`),
      h('div', { class: 'q-edit-head' },
        type,
        h('button', {
          type: 'button', class: 'btn danger small',
          onclick: () => { draft.questions.splice(i, 1); markDirty(); renderQuestionEditors(); }
        }, 'Sualı sil')),
      h('label', { class: 'field' }, h('span', {}, `Sual ${i + 1}`), text),
      answer);
  }

  const questionImport = bulkImporter({
    help: 'Hər sətir bir sualdır. Variantlı: sual, variantlar, düzgün hərf. Doğru/yanlış: cümlə, doğru və ya yanlış. Boşluq: ___ olan cümlə, cavab.',
    template: {
      name: 'ders-suallari.csv',
      rows: [['She ___ a teacher.', 'is'], ['"Book" isimdir.', 'doğru'], ['Hansı cəmdir?', 'book', 'books', 'b']]
    },
    parse: Importer.lessonQuestions,
    existing: async () => draft.questions,
    key: Importer.lessonKey,
    describe: q => [q.question, q.type === 'multiple_choice' ? `${q.options.join(' / ')} → ${q.answer}`
      : q.type === 'true_false' ? (q.answer ? 'Doğrudur' : 'Yanlışdır') : q.answer],
    add: async records => {
      draft.questions.push(...records.map(toDraftQuestion));
      markDirty();
      renderQuestionEditors();
      return { added: records.length, message: `${records.length} sual əlavə edildi. Dərc etmək üçün dərsi yadda saxlayın.` };
    }
  });

  const save = h('button', { type: 'button', class: 'btn', id: 'lessonSave', disabled: !!tableError, onclick: saveLesson }, 'Yadda saxla və dərc et');
  const revert = rows.has(node.id) && h('button', { type: 'button', class: 'btn secondary', onclick: revertLesson }, 'Fayldakı versiyaya qaytar');

  renderAudio();
  renderQuestionEditors();

  $('editor').replaceChildren(h('div', { class: 'editor-inner' },
    h('div', { class: 'editor-head' },
      h('button', { type: 'button', class: 'btn quiet back-list', onclick: () => $('panel-lessons').classList.remove('editing') }, 'Mövzulara qayıt'),
      h('h1', {}, node.title),
      h('p', { class: 'muted' }, section.title)),
    tableNotice(),
    !restored && draftNotice(node.id),
    h('section', { class: 'editor-section' },
      h('h2', {}, 'Mətn'),
      h('p', { class: 'muted' }, 'Mətni seçib yuxarıdakı düymələrlə formatlayın. Ctrl+S (⌘S) yadda saxlayır. Burada gördüyünüz kimi də öyrənənlərə görünəcək. Şəkil 5 MB-a qədər ola bilər.'),
      text.element),
    h('section', { class: 'editor-section' },
      h('h2', {}, 'Səs yazısı'),
      h('p', { class: 'muted' }, 'MP3, M4A, OGG və ya WAV, ən çoxu 20 MB.'),
      audioBox),
    h('section', { class: 'editor-section' },
      h('h2', {}, 'Dərsin sualları'),
      h('p', { class: 'muted' }, 'İstəyə bağlıdır. Sual yoxdursa, öyrənən dərsi oxuyub "Bitirdim" düyməsini basır.'),
      questionBox,
      h('button', {
        type: 'button', class: 'btn secondary',
        onclick: () => {
          draft.questions.push(blankQuestion('multiple_choice'));
          markDirty();
          renderQuestionEditors();
          questionBox.lastElementChild.querySelector('input[type="text"]').focus();
        }
      }, 'Sual əlavə et'),
      h('details', {}, h('summary', {}, 'CSV ilə toplu əlavə'), questionImport)),
    h('div', { class: 'save-bar' },
      save, revert,
      h('p', { class: 'status', id: 'lessonStatus', role: 'status' }))));
}

// The storage path of an uploaded file, or null for files that ship with the site.
function storagePath(url) {
  const marker = `/${AUDIO_BUCKET}/`;
  const at = url ? url.indexOf(marker) : -1;
  return at < 0 ? null : decodeURIComponent(url.slice(at + marker.length));
}

async function removeAudio(path) {
  if (!path) return;
  const { error } = await db.storage.from(AUDIO_BUCKET).remove([path]);
  if (error) console.error('old audio not removed:', error);
}

async function uploadAudio(nodeId, file) {
  const extension = (file.name.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '');
  const path = `${nodeId.replace(/[^a-zA-Z0-9._-]/g, '_')}/${Date.now()}.${extension}`;
  const { error } = await db.storage.from(AUDIO_BUCKET).upload(path, file, { contentType: file.type || 'audio/mpeg' });
  if (error) throw new Error(failText('Səs yüklənmədi', error));
  return { path, url: db.storage.from(AUDIO_BUCKET).getPublicUrl(path).data.publicUrl };
}

// Storage paths of the uploaded pictures a lesson refers to.
function imagePaths(lesson) {
  return [...String(lesson || '').matchAll(new RegExp(`/${IMAGE_BUCKET}/([^"?#]+)`, 'g'))].map(m => decodeURIComponent(m[1]));
}

// Removes pictures no saved lesson uses any more (one may be copied into several).
async function removeUnusedImages(paths) {
  const used = new Set([...rows.values()].flatMap(row => imagePaths(row.lesson)));
  const unused = [...new Set(paths)].filter(path => !used.has(path));
  if (!unused.length) return;
  const { error } = await db.storage.from(IMAGE_BUCKET).remove(unused);
  if (error) console.error('old pictures not removed:', error);
}

// Uploads the new pictures in `lesson` and puts their public addresses in place.
// `uploaded` collects the paths, so a failed save can remove them.
async function uploadImages(nodeId, lesson, images, uploaded) {
  const folder = nodeId.replace(/[^a-zA-Z0-9._-]/g, '_');
  let result = lesson;
  for (const [url, file] of images) {
    if (!result.includes(url)) continue;
    const path = `${folder}/${Date.now()}-${uploaded.length}.${file.type.split('/')[1]}`;
    const { error } = await db.storage.from(IMAGE_BUCKET).upload(path, file, { contentType: file.type });
    if (error) {
      throw new Error(/bucket not found/i.test(error.message)
        ? `Şəkil yükləmək üçün baza hələ hazır deyil: ${IMAGE_MIGRATION} faylını Supabase → SQL Editor-də bir dəfə işə salın.`
        : failText('Şəkil yüklənmədi', error));
    }
    uploaded.push(path);
    result = result.replaceAll(url, db.storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl);
  }
  // A blob: address that was not uploaded would be a broken picture for learners.
  if (result.includes('src="blob:')) throw new Error('Mətndəki bir şəkil tapılmadı. Onu silib yenidən əlavə edin.');
  return result;
}

async function saveLesson() {
  const status = $('lessonStatus');
  const { nodeId, draft } = editor;
  if (editor.busy) return;

  let questions;
  try {
    questions = Content.cleanQuestions(draft.questions.map(q =>
      q.type === 'multiple_choice' ? { ...q, answer: q.options[q.correct] } : q));
  } catch (e) {
    return setStatus(status, e.message, 'bad');
  }

  let lesson = draft.read();
  if (!lesson && !draft.audio && !draft.file &&
      !confirm('Mətn və səs boşdur: bu mövzu öyrənənlərə görünməyəcək. Yadda saxlanılsın?')) return;

  editor.busy = true;
  $('lessonSave').disabled = true;
  setStatus(status, draft.file || draft.images.size ? 'Fayllar yüklənir…' : 'Yadda saxlanılır…');

  let uploaded = null;
  const newImages = [];
  try {
    lesson = await uploadImages(nodeId, lesson, draft.images, newImages);
    if (draft.file) uploaded = await uploadAudio(nodeId, draft.file);
    const previousPath = storagePath(rows.get(nodeId)?.audio_url);
    const previousImages = imagePaths(rows.get(nodeId)?.lesson);
    const row = {
      node_id: nodeId,
      lesson,
      audio_url: uploaded ? uploaded.url : draft.audio || null,
      questions,
      updated_at: new Date().toISOString()
    };
    const { error } = await db.from('lesson_content').upsert(row);
    if (error) throw new Error(failText('Yadda saxlanmadı', error));

    rows.set(nodeId, row);
    clearDraft(nodeId);
    if (previousPath && previousPath !== storagePath(row.audio_url)) await removeAudio(previousPath);
    await removeUnusedImages(previousImages);

    editor.busy = false;
    editor.dirty = false;
    openTopic(nodeId, { force: true });
    setStatus('lessonStatus', Content.hasContent(effectiveNode(findOutlineNode(nodeId)))
      ? 'Yadda saxlanıldı və dərc edildi.'
      : 'Yadda saxlanıldı. Mövzu boş olduğu üçün gizlidir.', 'ok');
  } catch (e) {
    console.error('saveLesson failed:', e);
    if (uploaded) await removeAudio(uploaded.path);
    if (newImages.length) await removeUnusedImages(newImages);
    editor.busy = false;
    $('lessonSave').disabled = false;
    setStatus(status, e.message, 'bad');
  }
}

async function revertLesson() {
  const { nodeId } = editor;
  if (editor.busy || !confirm('Admin paneldə yazdığınız versiya silinəcək. Davam edilsin?')) return;
  editor.busy = true;
  const path = storagePath(rows.get(nodeId)?.audio_url);
  const pictures = imagePaths(rows.get(nodeId)?.lesson);
  const { error } = await db.from('lesson_content').delete().eq('node_id', nodeId);
  editor.busy = false;
  if (error) return setStatus('lessonStatus', failText('Silinmədi', error), 'bad');
  rows.delete(nodeId);
  clearDraft(nodeId);
  editor.dirty = false;
  await removeAudio(path);
  await removeUnusedImages(pictures);
  openTopic(nodeId, { force: true });
  setStatus('lessonStatus', 'Fayldakı versiya bərpa edildi.', 'ok');
}

// ── Review questions ─────────────────────────────────────
// Fetched one page at a time, with the search pushed into the query.

const PAGE_SIZE = 10;
const OPTION_KEYS = ['a', 'b', 'c', 'd', 'e'];
const QUESTION_FIELDS = ['fQuestion', 'fA', 'fB', 'fC', 'fD', 'fE', 'fCategory'];

let totalCount = 0;
let currentPage = 0;
let editingId = null;
let searchTerm = '';
let searchTimer = null;

const NO_CATEGORY = '__none__';

async function loadQuestions() {
  let query = db.from('review_questions').select('*', { count: 'exact' }).order('created_at', { ascending: false }).order('id');
  if (searchTerm) query = query.ilike('question', `%${searchTerm}%`);
  const category = $('qFilter').value;
  if (category === NO_CATEGORY) query = query.is('category', null);
  else if (category) query = query.eq('category', category);
  const start = currentPage * PAGE_SIZE;
  const { data, error, count } = await query.range(start, start + PAGE_SIZE - 1);
  if (error) return setStatus('qCount', failText('Suallar yüklənmədi', error), 'bad');

  totalCount = count || 0;
  // Deleting the last row of a page would otherwise leave an empty page behind.
  if (!data.length && currentPage > 0) {
    currentPage -= 1;
    return loadQuestions();
  }
  $('qCount').textContent = `${totalCount} sual`;
  renderQuestions(data);
  loadCategoryList();
}

async function loadCategoryList() {
  const { data, error } = await fetchAll(() => db.from('review_questions').select('category').not('category', 'is', null).order('id'));
  if (error) return;
  const categories = [...new Set(data.map(q => q.category).filter(Boolean))].sort();
  $('qCategoryList').replaceChildren(...categories.map(c => h('option', { value: c })));
  fillFilter('qFilter', categories, [[NO_CATEGORY, 'Kateqoriyasız']]);
}

// Keeps the chosen category while the choices are rebuilt.
function fillFilter(id, categories, extra = []) {
  const select = $(id);
  const chosen = select.value;
  select.replaceChildren(...[['', 'Bütün kateqoriyalar'], ...categories.map(c => [c, c]), ...extra]
    .map(([value, label]) => h('option', { value }, label)));
  select.value = chosen;
  if (select.selectedIndex < 0) select.value = '';
}
fillFilter('qFilter', [], [[NO_CATEGORY, 'Kateqoriyasız']]);
fillFilter('vocabFilter', []);

$('qFilter').addEventListener('change', () => { currentPage = 0; loadQuestions(); });

const allQuestions = async () => {
  const { data, error } = await fetchAll(() => db.from('review_questions').select('*').order('id'));
  if (error) throw new Error(failText('Suallar oxunmadı', error));
  return data;
};

$('qExportBtn').addEventListener('click', async () => {
  try {
    const data = await allQuestions();
    downloadCsv('tekrar-suallari.csv', [['Sual', 'A', 'B', 'C', 'D', 'E', 'Düzgün', 'Kateqoriya'],
      ...data.map(q => [q.question, ...OPTION_KEYS.map(k => q[`option_${k}`]), q.correct, q.category])]);
  } catch (e) {
    showToast(e.message);
  }
});

// Adds rows in groups and offers to remove exactly what this import added.
async function insertMany(table, records, reload) {
  const ids = [];
  let failure = null;
  for (let at = 0; at < records.length; at += IMPORT_CHUNK) {
    const { data, error } = await db.from(table).insert(records.slice(at, at + IMPORT_CHUNK)).select('id');
    if (error) { failure = failText('Əlavə edilmədi', error); break; }
    ids.push(...data.map(row => row.id));
  }
  if (failure && !ids.length) throw new Error(failure);
  reload();
  return {
    added: ids.length,
    failed: !!failure,
    message: failure
      ? `${ids.length} sətir əlavə edildi, qalanı yox. ${failure} Faylı yenidən seçsəniz, əlavə olunanlar keçiləcək.`
      : `${ids.length} sətir əlavə edildi.`,
    undo: async () => {
      // Deleted in small groups: the ids travel in the request address.
      for (let at = 0; at < ids.length; at += 100) {
        const { error } = await db.from(table).delete().in('id', ids.slice(at, at + 100));
        if (error) throw new Error(failText('Hamısı silinmədi', error));
      }
      reload();
      return `${ids.length} sətir silindi.`;
    }
  };
}

$('qImport').replaceChildren(bulkImporter({
  help: 'Sütunlar: Sual, A, B, C, D, E (boş ola bilər), düzgün hərf. Başlıq sətri yazsanız (Sual, A, B, C, D, E, Düzgün, Kateqoriya), kateqoriyanı hər sətirdə ayrıca verə bilərsiniz.',
  template: {
    name: 'tekrar-suallari-numune.csv',
    rows: [['Sual', 'A', 'B', 'C', 'D', 'E', 'Düzgün', 'Kateqoriya'], ['She ___ to school.', 'go', 'goes', 'going', 'gone', '', 'b', 'Verbs']]
  },
  category: { label: 'Kateqoriya (sətirdə yoxdursa)', list: 'qCategoryList' },
  parse: Importer.reviewQuestions,
  existing: allQuestions,
  key: Importer.reviewKey,
  describe: q => [q.question, OPTION_KEYS.filter(k => q[`option_${k}`]).map(k =>
    h('span', { class: k === q.correct ? 'is-correct' : undefined }, `${k.toUpperCase()}. ${q[`option_${k}`]}${k === q.correct ? ' (düzgün)' : ''}`))],
  add: records => insertMany('review_questions', records, loadQuestions)
}));

function renderQuestions(questions) {
  const list = $('qList');
  if (!questions.length) {
    list.replaceChildren(h('li', { class: 'empty' }, searchTerm || $('qFilter').value ? 'Axtarışa uyğun sual tapılmadı.' : 'Hələ sual yoxdur.'));
    return $('qPager').replaceChildren();
  }

  list.replaceChildren(...questions.map(q => h('li', {},
    h('div', { class: 'row-body' },
      h('p', { class: 'row-title' }, q.question),
      h('p', { class: 'row-options' }, OPTION_KEYS.filter(k => q[`option_${k}`]).map(k =>
        h('span', { class: k === q.correct ? 'is-correct' : undefined }, `${k.toUpperCase()}. ${q[`option_${k}`]}${k === q.correct ? ' (düzgün)' : ''}`))),
      q.category && h('span', { class: 'row-tag' }, q.category)),
    h('div', { class: 'row-actions' },
      h('button', { type: 'button', class: 'btn secondary small', onclick: () => editQuestion(q) }, 'Düzəlt'),
      h('button', { type: 'button', class: 'btn danger small', onclick: () => deleteQuestion(q.id) }, 'Sil')))));

  const pages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  if (pages <= 1) return $('qPager').replaceChildren();
  const move = step => { currentPage += step; loadQuestions(); $('qList').scrollIntoView({ block: 'start' }); };
  $('qPager').replaceChildren(
    h('button', { type: 'button', class: 'btn secondary small', disabled: currentPage === 0, onclick: () => move(-1) }, 'Əvvəlki'),
    h('span', {}, `${currentPage + 1} / ${pages}`),
    h('button', { type: 'button', class: 'btn secondary small', disabled: currentPage >= pages - 1, onclick: () => move(1) }, 'Növbəti'));
}

$('searchInput').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    searchTerm = $('searchInput').value.trim();
    currentPage = 0;
    loadQuestions();
  }, 300);
});

function resetQuestionForm() {
  editingId = null;
  QUESTION_FIELDS.forEach(id => { $(id).value = ''; });
  $('fCorrect').value = 'a';
  $('questionFormTitle').textContent = 'Yeni sual';
  $('saveBtn').textContent = 'Əlavə et';
  $('cancelEditBtn').hidden = true;
}

function editQuestion(q) {
  editingId = q.id;
  $('fQuestion').value = q.question;
  OPTION_KEYS.forEach(k => { $(`f${k.toUpperCase()}`).value = q[`option_${k}`] || ''; });
  $('fCorrect').value = q.correct;
  $('fCategory').value = q.category || '';
  $('questionFormTitle').textContent = 'Sualı düzəlt';
  $('saveBtn').textContent = 'Yadda saxla';
  $('cancelEditBtn').hidden = false;
  setStatus('addStatus', '');
  $('questionForm').scrollIntoView({ block: 'start' });
  $('fQuestion').focus({ preventScroll: true });
}

$('cancelEditBtn').addEventListener('click', () => { resetQuestionForm(); setStatus('addStatus', ''); });

$('questionForm').addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('saveBtn');
  if (button.disabled) return;

  const value = id => $(id).value.trim();
  const record = {
    question: value('fQuestion'),
    option_a: value('fA'), option_b: value('fB'), option_c: value('fC'), option_d: value('fD'),
    option_e: value('fE') || null,
    correct: $('fCorrect').value,
    category: value('fCategory') || null
  };
  if (!record.question || !record.option_a || !record.option_b || !record.option_c || !record.option_d) {
    return setStatus('addStatus', 'Sual mətni və A–D variantları mütləqdir.', 'bad');
  }
  if (record.correct === 'e' && !record.option_e) {
    return setStatus('addStatus', 'Düzgün cavab E seçilib, amma E variantı boşdur.', 'bad');
  }

  const wasEditing = editingId;
  button.disabled = true;
  setStatus('addStatus', 'Yadda saxlanılır…');
  try {
    const table = db.from('review_questions');
    const { error } = wasEditing ? await table.update(record).eq('id', wasEditing) : await table.insert(record);
    if (error) return setStatus('addStatus', failText('Sual yadda saxlanmadı', error), 'bad');
    resetQuestionForm();
    // The next question is usually in the same category.
    if (!wasEditing) {
      $('fCategory').value = record.category || '';
      $('fQuestion').focus();
    }
    setStatus('addStatus', wasEditing ? 'Yeniləndi.' : 'Əlavə edildi.', 'ok');
    loadQuestions();
  } finally {
    button.disabled = false;
  }
});

async function deleteQuestion(id) {
  if (!confirm('Bu sualı silmək istəyirsiniz?')) return;
  const { error } = await db.from('review_questions').delete().eq('id', id);
  if (error) return showToast(failText('Silinmədi', error));
  if (editingId === id) resetQuestionForm();
  loadQuestions();
}

$('bulkCategoryBtn').addEventListener('click', async () => {
  const category = $('bulkCategoryInput').value.trim();
  if (!category) return setStatus('bulkCategoryStatus', 'Kateqoriya adını yazın.', 'bad');

  setStatus('bulkCategoryStatus', 'Yenilənir…');
  const { error, count } = await db.from('review_questions').update({ category }, { count: 'exact' }).is('category', null);
  if (error) return setStatus('bulkCategoryStatus', failText('Kateqoriya təyin edilmədi', error), 'bad');
  if (!count) return setStatus('bulkCategoryStatus', 'Bütün sualların kateqoriyası var.', 'ok');
  setStatus('bulkCategoryStatus', `${count} sual "${category}" kateqoriyasına keçirildi.`, 'ok');
  loadQuestions();
});

// ── Words ────────────────────────────────────────────────

const VOCAB_PAGE_SIZE = 50;
const VOCAB_FIELDS = ['vEmoji', 'vEnglish', 'vAz', 'vCategory', 'vImageUrl'];
const VOCAB_UPDATE_MIGRATION = 'ingilisce/migrations/2026-12-01-vocab-update.sql';

let vocab = [];
let vocabPage = 0;
let editingWordId = null;

const allWords = async () => {
  const { data, error } = await fetchAll(() => db.from('vocab_items').select('*').order('category').order('english').order('id'));
  if (error) throw new Error(failText('Sözlər yüklənmədi', error));
  return data;
};

async function loadVocabItems() {
  try {
    vocab = await allWords();
  } catch (e) {
    return $('vocabList').replaceChildren(h('li', { class: 'empty' }, e.message));
  }
  const categories = [...new Set(vocab.map(v => v.category))].sort();
  $('categoryList').replaceChildren(...categories.map(c => h('option', { value: c })));
  fillFilter('vocabFilter', categories);
  renderVocab();
}

function renderVocab() {
  const term = $('vocabSearch').value.trim().toLocaleLowerCase('az');
  const category = $('vocabFilter').value;
  const found = vocab.filter(v => (!category || v.category === category) &&
    (!term || `${v.english} ${v.azerbaijani}`.toLocaleLowerCase('az').includes(term)));

  $('vocabCount').textContent = found.length === vocab.length ? `${vocab.length} söz` : `${found.length} / ${vocab.length} söz`;
  const pages = Math.max(1, Math.ceil(found.length / VOCAB_PAGE_SIZE));
  vocabPage = Math.min(vocabPage, pages - 1);

  const list = $('vocabList');
  if (!found.length) {
    list.replaceChildren(h('li', { class: 'empty' }, vocab.length ? 'Axtarışa uyğun söz tapılmadı.' : 'Hələ söz əlavə edilməyib.'));
  } else {
    list.replaceChildren(...found.slice(vocabPage * VOCAB_PAGE_SIZE, (vocabPage + 1) * VOCAB_PAGE_SIZE).map(v => h('li', {},
      h('span', { class: 'row-emoji', 'aria-hidden': 'true' }, v.emoji),
      h('div', { class: 'row-body' },
        h('p', { class: 'row-title', lang: 'en' }, v.english),
        h('p', { class: 'muted' }, v.azerbaijani),
        h('span', { class: 'row-tag' }, v.category)),
      h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn secondary small', onclick: () => editWord(v) }, 'Düzəlt'),
        h('button', { type: 'button', class: 'btn danger small', onclick: () => deleteVocabItem(v.id) }, 'Sil')))));
  }

  const move = step => { vocabPage += step; renderVocab(); $('vocabList').scrollIntoView({ block: 'start' }); };
  $('vocabPager').replaceChildren(...(pages <= 1 ? [] : [
    h('button', { type: 'button', class: 'btn secondary small', disabled: vocabPage === 0, onclick: () => move(-1) }, 'Əvvəlki'),
    h('span', {}, `${vocabPage + 1} / ${pages}`),
    h('button', { type: 'button', class: 'btn secondary small', disabled: vocabPage >= pages - 1, onclick: () => move(1) }, 'Növbəti')]));
}

$('vocabSearch').addEventListener('input', () => { vocabPage = 0; renderVocab(); });
$('vocabFilter').addEventListener('change', () => { vocabPage = 0; renderVocab(); });

$('vocabExportBtn').addEventListener('click', async () => {
  try {
    const data = await allWords();
    downloadCsv('sozler.csv', [['Emoji', 'İngiliscə', 'Azərbaycanca', 'Kateqoriya', 'Şəkil'],
      ...data.map(v => [v.emoji, v.english, v.azerbaijani, v.category, v.image_url])]);
  } catch (e) {
    showToast(e.message);
  }
});

function resetVocabForm() {
  editingWordId = null;
  VOCAB_FIELDS.forEach(id => { $(id).value = ''; });
  $('vocabFormTitle').textContent = 'Yeni söz';
  $('vocabSaveBtn').textContent = 'Əlavə et';
  $('vocabCancelBtn').hidden = true;
}

function editWord(v) {
  editingWordId = v.id;
  [v.emoji, v.english, v.azerbaijani, v.category, v.image_url].forEach((value, i) => { $(VOCAB_FIELDS[i]).value = value || ''; });
  $('vocabFormTitle').textContent = 'Sözü düzəlt';
  $('vocabSaveBtn').textContent = 'Yadda saxla';
  $('vocabCancelBtn').hidden = false;
  setStatus('vocabAddStatus', '');
  $('vocabForm').scrollIntoView({ block: 'start' });
  $('vEnglish').focus({ preventScroll: true });
}

$('vocabCancelBtn').addEventListener('click', () => { resetVocabForm(); setStatus('vocabAddStatus', ''); });

$('vocabForm').addEventListener('submit', async event => {
  event.preventDefault();
  const value = id => $(id).value.trim();
  const record = {
    emoji: value('vEmoji'),
    english: value('vEnglish'),
    azerbaijani: value('vAz'),
    category: value('vCategory').toLowerCase(),
    image_url: value('vImageUrl') || null
  };
  if (!record.emoji || !record.english || !record.azerbaijani || !record.category) {
    return setStatus('vocabAddStatus', 'Emoji, ingiliscə, azərbaycanca və kateqoriya mütləqdir.', 'bad');
  }
  const button = $('vocabSaveBtn');
  if (button.disabled) return;
  const wasEditing = editingWordId;
  button.disabled = true;
  setStatus('vocabAddStatus', 'Yadda saxlanılır…');
  try {
    const table = db.from('vocab_items');
    const { data, error } = wasEditing
      ? await table.update(record).eq('id', wasEditing).select('id')
      : await table.insert(record);
    if (error) return setStatus('vocabAddStatus', failText('Söz yadda saxlanmadı', error), 'bad');
    // Without an update policy the database changes nothing and reports no error.
    if (wasEditing && !data.length) {
      return setStatus('vocabAddStatus', `Dəyişiklik saxlanmadı: ${VOCAB_UPDATE_MIGRATION} faylını Supabase → SQL Editor-də işə salın.`, 'bad');
    }
    resetVocabForm();
    if (!wasEditing) {
      $('vCategory').value = record.category;
      $('vEmoji').focus();
    }
    setStatus('vocabAddStatus', wasEditing ? 'Yeniləndi.' : 'Əlavə edildi.', 'ok');
    loadVocabItems();
  } finally {
    button.disabled = false;
  }
});

async function deleteVocabItem(id) {
  if (!confirm('Bu sözü silmək istəyirsiniz?')) return;
  const { error } = await db.from('vocab_items').delete().eq('id', id);
  if (error) return showToast(failText('Silinmədi', error));
  if (editingWordId === id) resetVocabForm();
  loadVocabItems();
}

$('vocabImport').replaceChildren(bulkImporter({
  help: 'Sütunlar: Emoji, İngiliscə, Azərbaycanca, Kateqoriya. Söz oyununda emoji sözün şəklidir, ona görə hər sözə uyğun emoji yazın.',
  template: {
    name: 'sozler-numune.csv',
    rows: [['Emoji', 'İngiliscə', 'Azərbaycanca', 'Kateqoriya'], ['🍎', 'apple', 'alma', 'food'], ['🐱', 'cat', 'pişik', 'animals']]
  },
  category: { label: 'Kateqoriya (sətirdə yoxdursa)', list: 'categoryList' },
  parse: Importer.words,
  existing: allWords,
  key: Importer.wordKey,
  describe: w => [`${w.emoji} ${w.english}`, `${w.azerbaijani} · ${w.category}`],
  add: records => insertMany('vocab_items', records, loadVocabItems)
}));
