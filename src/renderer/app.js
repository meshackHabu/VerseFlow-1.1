'use strict';
/* VerseFlow control window: schedule, preview, live output, resources, voice control. */
const { Stage, EFFECT_LABELS, fileUrl } = VFStage;
const { Bible, formatRef, parseRef } = VF.bible;
const { BOOKS } = VF.books;
const Sp = VF.spoken, Mt = VF.matcher, Sum = VF.summarize;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v);
  }
  kids.flat(2).forEach(c => { if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c))); });
  return e;
}
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const patchOf = (p, v) => p.split('.').reverse().reduce((acc, k) => ({ [k]: acc }), v);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const HALLUCINATION = /^(\[.*\]|\(.*\)|thank(s| you)( so much)?( for (watching|listening))?\.?|you\.?|bye\.?|\.+|(\u266a|music)\.?)$/i;

/* ---------------------------------------------------------------- state */
const S = {
  settings: null, songs: [], announcements: [], media: [], schedule: [], bibleList: [], bibles: {},
  preview: { item: null, slides: [] }, thumbs: [], liveThumbs: [], schedSel: -1, schedSet: new Set(), schedAnchor: -1,
  live: { slides: [], index: -1, item: null, itemId: null, title: '', logo: false, black: true, clear: false, resolved: null },
  sel: { song: null, ann: null, media: null }, tab: 'songs',
  follower: null, vtext: '', listening: false, lastFire: { key: '', at: 0 }, indexes: {}, sc: null
};
const ctx = { get settings() { return S.settings; }, get songs() { return S.songs; }, get announcements() { return S.announcements; }, bible: id => S.bibles[id] || null };
const lib = (kind, def) => vf.invoke('lib:get', kind, def);
const save = kind => vf.invoke('lib:save', kind, { songs: S.songs, announcements: S.announcements, media: S.media, schedule: S.schedule }[kind]);

async function saveSettings(patch) { S.settings = await vf.invoke('settings:set', patch); return S.settings; }
const pendingChapters = new Map();
/** makes sure a chapter's verses are in memory: for an API.Bible translation this is one request, not kept on disk */
async function ensureChapter(bible, b, c) {
  if (!bible || !bible.api || bible.verseCount(b, c)) return true;
  const k = bible.id + ':' + b + ':' + c;
  if (!pendingChapters.has(k)) pendingChapters.set(k, vf.invoke('apibible:chapter', bible.id, b, c).then(v => {
    bible.chapters[b][c - 1] = v; pendingChapters.delete(k); return true;
  }, e => { pendingChapters.delete(k); toast(e && e.message ? e.message : String(e), 'err'); return false; }));
  return pendingChapters.get(k);
}
/** the chapter a scripture item shows, loaded before the item is shown or sent */
async function ensureItemChapters(item) {
  if (!item || item.type !== 'scripture' || !item.ref || !item.ref.vStart) return true;
  const b = S.bibles[item.version] || (S.bibleList.some(x => x.id === item.version) ? await loadBible(item.version) : null);
  return b ? ensureChapter(b, item.ref.book, item.ref.chapter) : true;
}
async function loadBible(id) {
  if (S.bibles[id]) return S.bibles[id];
  S.bibles[id] = new Bible(await vf.invoke('bibles:load', id));
  return S.bibles[id];
}
const curVersion = () => S.settings.scripture.version;

/* ---------------------------------------------------------------- small UI helpers */
/** messages appear to the right of the Voice controls (the #toasts slot inside the Voice box) */
function toast(msg, kind = '', ms = 4200) {
  const t = h('div', { class: 'toast ' + kind, text: msg }); $('#toasts').append(t); setTimeout(() => { t.remove(); }, ms);
}
const setStatus = m => { $('#statusMsg').textContent = m; };
let modalOnClose = null;
function openModal(title, body, wide) {
  $('#modalTitle').textContent = title; const b = $('#modalBody'); b.replaceChildren(body);
  setWindowState('normal');
  $('.sheet').classList.toggle('wide', !!wide); $('#modal').hidden = false;
  const f = $('input, textarea, select, button', b); if (f) f.focus();
}
/** the dialog as a window: 'normal', 'min' (shrunk to its title bar, the app stays usable), or 'max' */
function setWindowState(state) {
  const sheet = $('.sheet'), modal = $('#modal');
  sheet.classList.toggle('min', state === 'min'); sheet.classList.toggle('max', state === 'max');
  modal.classList.toggle('minimised', state === 'min');
  $('#modalMin').setAttribute('aria-pressed', String(state === 'min'));
  $('#modalMax').innerHTML = state === 'max' ? '&#10064;' : '&#9633;';
  $('#modalMax').title = state === 'max' ? 'Restore' : 'Maximise'; $('#modalMax').setAttribute('aria-label', state === 'max' ? 'Restore' : 'Maximise');
  $('#modalMin').title = state === 'min' ? 'Restore' : 'Minimise';
}
$('#modalMin').onclick = () => setWindowState($('.sheet').classList.contains('min') ? 'normal' : 'min');
$('#modalMax').onclick = () => setWindowState($('.sheet').classList.contains('max') ? 'normal' : 'max');
function closeModal() { $('#modal').hidden = true; $('#modalBody').replaceChildren(); if (modalOnClose) { const f = modalOnClose; modalOnClose = null; f(); } }

/* ---------------------------------------------------------------- items */
const songItem = s => ({ id: uid(), type: 'song', title: s.title, songId: s.id });
const annItem = a => ({ id: uid(), type: 'announcement', title: a.title || 'Announcement', annId: a.id });
const mediaItem = m => ({ id: uid(), type: 'media', title: m.name, media: { path: m.path, type: m.type, name: m.name, view: m.view || null } });
const timerItem = (minutes, label, fmt, dir) => {
  const up = dir === 'up', name = up ? 'Count up' : `Countdown ${minutes} min`;
  return { id: uid(), type: 'countdown', dir: up ? 'up' : 'down', title: name + (label ? ' \u2013 ' + label.replace(/\s+/g, ' ').trim() : ''), minutes, label, fmt: fmt && Object.keys(fmt).length ? Object.assign({}, fmt) : undefined };
};
const scriptItem = (ref, version) => ({ id: uid(), type: 'scripture', title: formatRef(ref, version), ref, version });
const TYPE_BADGE = { song: '\u266a', scripture: 'B', announcement: '!', media: '\u25a3', countdown: '\u23f1' };

/* ---------------------------------------------------------------- schedule */
const settingsEntry = tab => ({ label: 'More Settings\u2026', action: () => openSettings(tab) });
function copyText(t) {
  const done = () => toast('Copied.', 'ok', 1500);
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done).catch(() => legacyCopy(t, done)); else legacyCopy(t, done);
}
function legacyCopy(t, done) { const ta = h('textarea', { style: 'position:fixed;left:-999px' }); ta.value = t; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); }
function editItemSource(it) {
  if (it.type === 'song') { const s = S.songs.find(x => x.id === it.songId); if (s) editSong(s); }
  else if (it.type === 'announcement') { const a = S.announcements.find(x => x.id === it.annId); if (a) editAnn(a); }
  else if (it.type === 'scripture') {
    openScriptureEditor(it, () => {
      persistSchedule(); renderSchedule();
      if (S.preview.item && S.preview.item.id === it.id) showPreview(it);
      if (S.live.itemId === it.id) rebuildAfterSettings();
    });
  }
}
function updateScheduleItems() { rebuildAfterSettings(); renderSchedule(); toast('Schedule items updated from the library.', 'ok'); }
function scheduleMenu(i) {
  if (i >= 0 && !S.schedSet.has(i)) { setSchedSel(i, {}); renderSchedule(); }
  const sel = selIdx(), n = sel.length, one = n === 1 ? S.schedule[sel[0]] : null, items = [];
  if (n) {
    const at = i >= 0 ? i : sel[0];
    items.push(
      { label: 'Go Live', shortcut: 'Double-click', action: () => { selectSchedule(at); goLive(S.preview.slides, S.preview.item, 0); } },
      { label: 'Edit\u2026', disabled: !one || !(one.type === 'song' || one.type === 'announcement' || one.type === 'scripture'), action: () => editItemSource(one) },
      { label: 'Edit Note\u2026', shortcut: 'F2', disabled: !one, action: () => editNote(sel[0]) },
      { label: 'Change Background\u2026', disabled: !one || one.type === 'media' || one.type === 'countdown', action: () => { selectSchedule(sel[0]); chooseBackground(); } },
      'sep',
      { label: 'Move Up', disabled: sel[0] === 0, action: () => moveSelected(-1) },
      { label: 'Move Down', disabled: sel[n - 1] === S.schedule.length - 1, action: () => moveSelected(1) },
      { label: n > 1 ? `Remove ${n} Items from Schedule` : 'Remove from Schedule', shortcut: 'Del', action: removeSchedule }, 'sep');
  }
  items.push(
    { label: 'Update Items in Schedule', action: updateScheduleItems },
    { label: 'Clear Schedule', disabled: !S.schedule.length, action: () => { if (confirm('Remove every item from the schedule?')) { S.schedule = []; clearSchedSel(); persistSchedule(); renderSchedule(); showPreview(null); pushRemote(); } } },
    'sep', { label: 'Open Schedule\u2026', action: () => $('#mOpen').click() }, { label: 'Save Schedule\u2026', action: () => $('#mSave').click() }, 'sep', settingsEntry('general'));
  return items;
}
function renderSchedule() {
  const ul = $('#schedList'), top = ul.scrollTop; ul.replaceChildren();
  $('#schedEmpty').hidden = S.schedule.length > 0;
  S.schedule.forEach((it, i) => {
    const picked = S.schedSet.has(i);
    const note = h('span', { class: 'note' + (it.notes ? '' : ' empty'), text: it.notes || 'notes', title: 'Double-click (or press F2) to add or change the note' });
    note.ondblclick = e => { e.stopPropagation(); editNote(i); };
    const li = h('li', { tabindex: 0, draggable: true, 'data-i': i, class: picked ? 'sel' : '', 'aria-selected': String(picked) },
      h('span', { class: 'ty ' + it.type, text: TYPE_BADGE[it.type] || '?' }),
      h('span', { class: 'tn' }, h('span', { class: 't', text: it.title }), note),
      it.id === S.live.itemId ? h('span', { class: 'live-dot', title: 'Live' }) : null);
    li.onclick = async e => { setSchedSel(i, e); paintSchedSel(); focusSched(i, true); if (await ensureItemChapters(it)) showPreview(it); };
    li.ondblclick = async () => { if (!(await ensureItemChapters(it))) return; selectSchedule(i); goLive(S.preview.slides, S.preview.item, 0); };
    li.onkeydown = e => {
      if (e.target !== li) return;
      const k = e.key;
      if (k === 'Enter') { e.preventDefault(); li.ondblclick(); }
      else if (k === 'Delete') { e.preventDefault(); removeSchedule(); }
      else if (k === 'F2') { e.preventDefault(); editNote(i); }
      else if (k === 'ArrowDown' || k === 'ArrowUp') {
        e.preventDefault(); const j = i + (k === 'ArrowDown' ? 1 : -1);
        if (j >= 0 && j < S.schedule.length) { setSchedSel(j, { shiftKey: e.shiftKey }); paintSchedSel(); showPreview(S.schedule[j]); focusSched(j, true); }
      }
      else if ((e.ctrlKey || e.metaKey) && (k === 'a' || k === 'A')) { e.preventDefault(); S.schedSet = new Set(S.schedule.map((_, x) => x)); renderSchedule(); }
      else return;
      e.stopPropagation();
    };
    li.ondragstart = e => {
      if (!S.schedSet.has(i)) setSchedSel(i, {});
      e.dataTransfer.setData('text/plain', 'schedule'); e.dataTransfer.effectAllowed = 'move';
      $$('#schedList li').forEach(x => x.classList.toggle('drag', S.schedSet.has(+x.dataset.i)));
    };
    li.ondragend = () => { $$('#schedList li').forEach(x => x.classList.remove('drag')); renderSchedule(); };
    li.ondragover = e => { e.preventDefault(); li.classList.add('over'); };
    li.ondragleave = () => li.classList.remove('over');
    li.ondrop = e => { e.preventDefault(); li.classList.remove('over'); if (e.dataTransfer.getData('text/plain') === 'schedule') moveGroup(selIdx(), i); };
    ContextMenu.on(li, () => scheduleMenu(i));
    ul.append(li);
  });
  ul.scrollTop = top;   // redrawing must not move the list (a double-click should land on the row that was clicked)
}
/** shows the selection by changing the classes only, so a double-click lands on the row that was clicked */
function paintSchedSel() { $$('#schedList li').forEach(li => { const on = S.schedSet.has(+li.dataset.i); li.classList.toggle('sel', on); li.setAttribute('aria-selected', String(on)); }); }
/** focus a schedule row; the list only scrolls to it when it is off screen (reveal) */
const focusSched = (i, reveal) => { const li = $$('#schedList li')[i]; if (!li) return; li.focus({ preventScroll: true }); if (reveal) li.scrollIntoView({ block: 'nearest' }); };
const persistSchedule = debounce(() => save('schedule'), 300);
function addToSchedule(item, select = true) {
  S.schedule.push(item); persistSchedule(); setSchedSel(S.schedule.length - 1, {}); renderSchedule();
  if (select) showPreview(item); $('#schedList').lastElementChild && $('#schedList').lastElementChild.scrollIntoView({ block: 'nearest' });
}
function selectSchedule(i) { setSchedSel(i, {}); renderSchedule(); showPreview(S.schedule[i]); }

/* selection: S.schedSet holds the selected rows, S.schedSel the focused row, S.schedAnchor where a Shift-click range starts */
function selIdx() {
  const a = [...S.schedSet].filter(i => i >= 0 && i < S.schedule.length).sort((x, y) => x - y);
  return a.length ? a : (S.schedSel >= 0 && S.schedSel < S.schedule.length ? [S.schedSel] : []);
}
/** plain click selects one row; Ctrl/Cmd-click adds or removes a row; Shift-click selects the range from the anchor */
function setSchedSel(i, e = {}) {
  if (e.shiftKey && S.schedAnchor >= 0) {
    const a = Math.min(S.schedAnchor, i), b = Math.max(S.schedAnchor, i);
    S.schedSet = new Set(); for (let k = a; k <= b; k++) S.schedSet.add(k);
  } else if (e.ctrlKey || e.metaKey) {
    if (S.schedSet.has(i) && S.schedSet.size > 1) S.schedSet.delete(i); else S.schedSet.add(i);
    S.schedAnchor = i;
  } else { S.schedSet = new Set([i]); S.schedAnchor = i; }
  S.schedSel = i;
}
function clearSchedSel() { clearSchedSel(); S.schedSet = new Set(); S.schedAnchor = -1; }
/** after a reorder: keep the selected items selected and the focused item focused */
function commitOrder(items, picked) {
  const focus = S.schedule[S.schedSel];
  S.schedule = items;
  S.schedSet = new Set(items.flatMap((it, i) => (picked.has(it) ? [i] : [])));
  S.schedSel = focus ? items.indexOf(focus) : -1; S.schedAnchor = S.schedSel;
  persistSchedule(); renderSchedule(); pushRemote();
}
/** Move Up / Move Down for every selected row; a block of selected rows moves together */
function moveSelected(d) {
  const sel = new Set(selIdx()); if (!sel.size) return;
  const arr = S.schedule.map((it, i) => ({ it, on: sel.has(i) }));
  if (d < 0) { for (let i = 1; i < arr.length; i++) { if (arr[i].on && !arr[i - 1].on) [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; } }
  else { for (let i = arr.length - 2; i >= 0; i--) { if (arr[i].on && !arr[i + 1].on) [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]]; } }
  const items = arr.map(x => x.it);
  if (items.every((it, i) => it === S.schedule[i])) return;          // already at the top or the bottom
  commitOrder(items, new Set(arr.filter(x => x.on).map(x => x.it)));
}
/** drag and drop: the selected rows move together, dropped in front of row `to` */
function moveGroup(idxs, to) {
  const sel = new Set(idxs);
  if (!sel.size || sel.has(to) || to < 0 || to >= S.schedule.length) return;
  const moving = S.schedule.filter((_, i) => sel.has(i)), rest = S.schedule.filter((_, i) => !sel.has(i));
  const at = S.schedule.slice(0, to).filter((_, i) => !sel.has(i)).length;
  commitOrder([...rest.slice(0, at), ...moving, ...rest.slice(at)], new Set(moving));
}
/** Remove for every selected row */
function removeSchedule() {
  const sel = new Set(selIdx()); if (!sel.size) return;
  S.schedule = S.schedule.filter((_, i) => !sel.has(i));
  const first = Math.min(...sel), at = S.schedule.length ? Math.min(first, S.schedule.length - 1) : -1;
  S.schedSel = at; S.schedSet = new Set(at >= 0 ? [at] : []); S.schedAnchor = at;
  persistSchedule(); renderSchedule(); showPreview(at >= 0 ? S.schedule[at] : null); pushRemote();
}
/** add or change the short note under a schedule row (double-click, F2 or the menu) */
function editNote(i) {
  const it = S.schedule[i], li = $$('#schedList li')[i]; if (!it || !li) return;
  const span = $('.note', li);
  const inp = h('input', { type: 'text', class: 'noteIn', value: it.notes || '', placeholder: 'Extra details, e.g. the verse or the key', 'aria-label': 'Note for ' + it.title });
  li.draggable = false;
  let done = false;
  const finish = keep => {
    if (done) return; done = true;
    if (keep) { const v = inp.value.trim(); if (v) it.notes = v; else delete it.notes; persistSchedule(); }
    renderSchedule();
  };
  inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } };
  inp.onblur = () => finish(true);
  inp.onclick = inp.ondblclick = inp.onmousedown = e => e.stopPropagation();
  span.replaceWith(inp); inp.focus(); inp.select();
}

/** double-click on a library item: show it and send it live (optionally also adding it to the schedule) */
function activate(item) {
  if (S.settings.ui.dblClick === 'schedule+live') addToSchedule(item, true); else showPreview(item);
  goLive(S.preview.slides, S.preview.item, 0);
}

/* ---------------------------------------------------------------- preview */
const VIEWS = [['ledger', 'Ledger view'], ['large', 'Large icons'], ['medium', 'Medium icons'], ['small', 'Small icons']];
const PRESET_SIZE = { large: 340, medium: 230, small: 150 };
const viewLabel = v => (VIEWS.find(x => x[0] === v) || VIEWS[0])[1];
/** the icon preset nearest to a slider size, so the View menu agrees with the slider */
const presetFor = size => (size >= 290 ? 'large' : size >= 190 ? 'medium' : 'small');
/* The Preview and Live lists keep separate views. They only change how the slides are listed in VerseFlow; the audience output is not affected. */
const PANEL = {
  prev: { grid: '#prevGrid', btn: '#btnPrevView', slider: '#thumbPrev', view: () => S.settings.ui.previewView || 'ledger', size: () => S.settings.ui.thumbSize || 230, key: 'previewView', sizeKey: 'thumbSize' },
  live: { grid: '#liveGrid', btn: '#btnLiveView', slider: '#thumbLive', view: () => S.settings.ui.liveView || 'ledger', size: () => S.settings.ui.liveThumbSize || 230, key: 'liveView', sizeKey: 'liveThumbSize' }
};
const gridCols = which => { const P = PANEL[which]; return P.view() === 'ledger' ? 1 : Math.max(1, Math.floor($(P.grid).clientWidth / (P.size() + 10))); };
function showPreview(item) {
  S.preview = { item, slides: item ? VFSlides.buildItem(item, ctx) : [] }; S.previewSel = 0;
  renderPreview();
}
function selectSlide(i, focus) {
  S.previewSel = i;
  $$('#prevGrid > *').forEach((el, k) => el.classList.toggle('sel', k === i));
  const el = $$('#prevGrid > *')[i]; if (el) { el.scrollIntoView({ block: 'nearest' }); if (focus) el.focus(); }
}
/** the View menu for one panel */
const viewItems = which => VIEWS.map(([k, l]) => ({ label: l, checked: PANEL[which].view() === k, action: () => setSlideView(which, k, PRESET_SIZE[k]) }));
function viewMenuAt(btn, which) { const r = btn.getBoundingClientRect(); ContextMenu.show(r.left, r.bottom + 4, viewItems(which)); }
async function setSlideView(which, v, size) {
  const P = PANEL[which], ui = { [P.key]: v }; if (size) ui[P.sizeKey] = size;
  await saveSettings({ ui }); syncViewControls(which);
  if (which === 'live') renderLive(); else renderPreview();
}
function syncViewControls(which) {
  for (const k of which ? [which] : ['prev', 'live']) {
    const P = PANEL[k];
    $(P.btn).textContent = 'View: ' + viewLabel(P.view()) + ' \u25be';
    const r = $(P.slider); r.value = P.size(); r.hidden = P.view() === 'ledger';
  }
}
/** dragging the size slider resizes that panel's icons at once; the choice is saved when you let go */
function wireSizeSlider(which) {
  const P = PANEL[which], r = $(P.slider);
  r.oninput = () => { const size = +r.value; S.settings.ui[P.sizeKey] = size; $(P.grid).style.setProperty('--thumb-min', size + 'px'); };
  r.onchange = () => setSlideView(which, presetFor(+r.value), +r.value);
}
function slideMenu(i) {
  const it = S.preview.item, s = S.preview.slides[i];
  return [
    { label: 'Go Live', shortcut: 'Double-click', action: () => goLive(S.preview.slides, S.preview.item, i) },
    { label: 'Edit\u2026', disabled: !it || !(it.type === 'song' || it.type === 'announcement'), action: () => editItemSource(it) },
    { label: 'Change Background\u2026', disabled: !it || it.type === 'media' || it.type === 'countdown', action: chooseBackground },
    { label: 'Copy Slide Text', disabled: !s || !s.text, action: () => copyText((s.verseNum ? s.verseNum + ' ' : '') + s.text) },
    'sep', { label: 'View', items: viewItems('prev') },
    { label: 'Update Items in Schedule', action: updateScheduleItems }, 'sep', settingsEntry('scripture')
  ];
}
function liveTileMenu(i) {
  const s = S.live.slides[i];
  return [
    { label: 'Go Live', shortcut: 'Double-click', action: () => gotoSlide(i) },
    { label: 'Next Slide', shortcut: 'Space', action: () => step(1) },
    { label: 'Copy Slide Text', disabled: !s || !s.text, action: () => copyText((s.verseNum ? s.verseNum + ' ' : '') + s.text) },
    'sep', { label: 'View', items: viewItems('live') }, 'sep', settingsEntry('general')
  ];
}
/**
 * draws the slides of one item into the Preview ('prev') or Live ('live') list: ledger rows, or icon tiles.
 * Icon tiles are drawn only when they scroll into view, so an item with many slides stays quick.
 */
function fillSlideGrid(which, slides, stages, { onPick, onClick, onGo, menuFor }) {
  const P = PANEL[which], grid = $(P.grid), ledger = P.view() === 'ledger';
  grid.className = 'slidegrid ' + (ledger ? 'ledger' : 'icons');
  grid.style.setProperty('--thumb-min', P.size() + 'px');
  if (grid._io) grid._io.disconnect();
  const io = ledger ? null : new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (!en.isIntersecting) return;
      const tile = en.target; io.unobserve(tile);
      const st = new Stage(tile._tv, { still: true, muted: true });
      st.render({ slide: VFSlides.resolve(tile._slide, ctx), transition: { effect: 'cut', duration: 0 } }, false);
      tile._stage = st; stages.push(st);
    });
  }, { root: grid, rootMargin: '300px 0px' });
  grid._io = io;
  grid.replaceChildren();
  slides.forEach((s, i) => {
    const warn = s.overflow ? h('span', { class: 'warn w', title: 'Text is smaller than the minimum font size', text: '!' })
      : s.midClause ? h('span', { class: 'warn w', title: 'No comma, full stop, colon or semicolon was available here, so this break is between words', text: '\u2026' }) : null;
    let row;
    if (ledger) {
      const v = VFSlides.resolve(s, ctx);   // the text as the output shows it (the reference only, when that is on)
      row = h('div', { class: 'lrow', tabindex: 0, role: 'button', 'aria-label': 'Slide ' + (i + 1) + ' ' + (s.label || '') },
        h('div', { class: 'n', text: i + 1 }),
        h('div', {}, h('div', { class: 'lh', style: 'background:' + VFSlides.labelColor(s) }, h('span', { text: s.label || 'Slide ' + (i + 1) }), warn),
          h('div', { class: 'lt', text: (v.verseNum ? v.verseNum + ' ' : '') + (v.text || '') })));
    } else {
      const tv = h('div', { class: 'tv' });
      row = h('div', { class: 'thumb', tabindex: 0, role: 'button', 'aria-label': 'Slide ' + (i + 1) + ' ' + (s.label || '') },
        tv, h('div', { class: 'cap' }, h('b', { text: s.label || 'Slide ' + (i + 1) }), warn || h('span', { text: String(i + 1) })));
      row._tv = tv; row._slide = s; io.observe(row);
    }
    row.onclick = () => (onClick || onPick)(i);
    row.ondblclick = () => onGo(i);
    ContextMenu.on(row, () => { onPick(i); return menuFor(i); });
    grid.append(row);
  });
}
function renderPreview() {
  S.thumbs.forEach(t => t.destroy()); S.thumbs = [];
  const { item, slides } = S.preview;
  $('#prevTitle').textContent = item ? item.title : '';
  $('#prevEmpty').hidden = !!item && slides.length > 0;
  $('#btnBg').hidden = !item || item.type === 'media'; $('#btnGoLive').hidden = !slides.length;
  fillSlideGrid('prev', slides, S.thumbs, {
    onPick: i => selectSlide(i),
    onGo: i => goLive(S.preview.slides, S.preview.item, i),
    menuFor: i => slideMenu(i)
  });
  selectSlide(Math.min(S.previewSel, Math.max(0, slides.length - 1)));
  markLiveThumb();
}
/** the Live section's slide list: its own view, marking the slide that is live */
function renderLive() {
  S.liveThumbs.forEach(t => t.destroy()); S.liveThumbs = [];
  const L = S.live;
  $('#liveTitle').textContent = L.item ? L.title : '';
  $('#liveEmpty').hidden = L.slides.length > 0;
  fillSlideGrid('live', L.slides, S.liveThumbs, {
    onPick: () => {},
    onClick: i => gotoSlide(i),
    onGo: i => gotoSlide(i),
    menuFor: i => liveTileMenu(i)
  });
  markLiveThumb();
}
/** the tile of the countdown on the screen shows its current time (like the output does) */
function refreshLiveTile() {
  const L = S.live;
  if (!L.resolved || L.resolved.kind !== 'countdown' || L.black || L.logo || L.clear) return;
  const t = $$('#liveGrid > .thumb')[L.index];
  if (t && t._stage) t._stage.render({ slide: L.resolved, transition: { effect: 'cut', duration: 0 } }, false);
}
function markLiveThumb() {
  const L = S.live;
  $$('#prevGrid > *').forEach((t, i) => t.classList.toggle('live', !!S.preview.item && S.preview.item.id === L.itemId && i === L.index && !L.black));
  $$('#liveGrid > *').forEach((t, i) => t.classList.toggle('live', i === L.index && !L.black && !L.logo && !L.clear));
}

/* ---------------------------------------------------------------- live output */
function makeState() {
  const L = S.live, T = S.settings.transition, flag = L.black ? 'black' : L.logo ? 'logo' : L.clear ? 'clear' : null;
  return {
    black: L.black, logo: L.logo, clear: L.clear, slide: L.resolved, logoPath: S.settings.logoPath || '', logoMedia: S.settings.logoMedia || null, logoBg: '#000',
    transition: { effect: (flag && T[flag]) || T.effect, duration: T.duration }
  };
}
function goLive(slides, item, index) {
  if (!slides || !slides.length) return;
  const L = S.live;
  Object.assign(L, { slides, item, itemId: item ? item.id : null, title: item ? item.title : '', index, black: false, logo: false, clear: false });
  renderLive(); pushLive(true); resetFollower();
}
function pushLive(animate = true) {
  const L = S.live, cur = L.slides[L.index];
  // a countdown starts when it goes live; later re-sends (for example a new message) keep the same end time
  if (cur && cur.kind === 'countdown') { if (cur.dir === 'up') { if (!cur.start) cur.start = Date.now(); } else if (!cur.end) cur.end = Date.now() + cur.seconds * 1000; }
  L.resolved = cur ? VFSlides.resolve(cur, ctx) : null;
  vf.send('output:state', makeState());
  $('#liveInfo').textContent = liveInfoText();
  ['Logo', 'Clear'].forEach(n => $('#btn' + n).setAttribute('aria-pressed', String(!!L[n.toLowerCase()])));
  syncOnAir();
  markLiveThumb(); refreshLiveTile(); renderSchedule(); pushRemote();
}
/** the Live ON / Live OFF button: ON means the audience output shows the live slide */
function syncOnAir() {
  const b = $('#btnOnAir'), on = !S.live.black;
  b.textContent = on ? 'Live ON' : 'Live OFF'; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
  syncVideoCtl();
}
/** the video controls show only while a video is the live slide (they are never drawn on the output) */
function syncVideoCtl() {
  const L = S.live, cur = L.slides[L.index];
  $('#vidctl').hidden = !(cur && cur.bg && cur.bg.kind === 'video' && !L.black && !L.logo && !L.clear);
}
const fmtTime = s => { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
let vDrag = false;
/** the position, length and state the output window reports for the video on screen */
function videoStatus(st) {
  if (!st || !st.has) return;
  $('#vPlay').innerHTML = st.paused ? '&#9654;' : '&#10074;&#10074;'; $('#vPlay').title = st.paused ? 'Play' : 'Pause';
  const seek = $('#vSeek'); seek.max = st.d || 1; if (!vDrag) seek.value = st.t || 0;
  $('#vTime').textContent = fmtTime(st.t) + ' / ' + fmtTime(st.d);
  $('#vMute').textContent = st.muted ? 'Unmute' : 'Mute';
  if (!vDrag) $('#vVol').value = st.vol == null ? 1 : st.vol;
}
function wireVideoCtl() {
  const vsend = o => vf.send('output:video-cmd', o);
  $('#vPlay').onclick = () => vsend({ cmd: 'toggle' });
  $('#vBack').onclick = () => vsend({ cmd: 'skip', s: -10 });
  $('#vFwd').onclick = () => vsend({ cmd: 'skip', s: 10 });
  $('#vRestart').onclick = () => vsend({ cmd: 'restart' });
  $('#vMute').onclick = () => vsend({ cmd: 'mute' });
  const seek = $('#vSeek');
  seek.onpointerdown = () => { vDrag = true; };
  seek.oninput = () => { $('#vTime').textContent = fmtTime(+seek.value) + ' / ' + fmtTime(+seek.max); };
  seek.onchange = () => { vDrag = false; vsend({ cmd: 'seek', t: +seek.value }); };
  $('#vVol').oninput = e => vsend({ cmd: 'vol', v: +e.target.value });
  vf.on('output:video-state', videoStatus);
}
function step(d) {
  const L = S.live; if (!L.slides.length) return;
  if (L.black || L.logo || L.clear) { L.black = L.logo = L.clear = false; pushLive(); return; }
  const i = L.index + d;
  if (i < 0 || i >= L.slides.length) { setStatus(d > 0 ? 'End of this item \u2013 select the next item in the schedule.' : 'Start of this item.'); return; }
  L.index = i; pushLive(); if (S.follower) S.follower.setIndex(i);
}
function gotoSlide(i) { const L = S.live; if (i >= 0 && i < L.slides.length) { L.index = i; L.black = L.logo = L.clear = false; pushLive(); if (S.follower) S.follower.setIndex(i); } }
function toggleFlag(name) {
  const L = S.live, was = L[name];
  L.black = L.logo = L.clear = false; L[name] = !was; pushLive(); 
}
async function setRefOnly(on) {
  if (S.sc) S.sc.refPick = null;
  await saveSettings({ scripture: { refOnly: !!on } }); renderLive();
  $$('#refToggle button').forEach(b => b.classList.toggle('on', (b.dataset.ref === '1') === !!on));
  $$('.refseg button').forEach(b => b.classList.toggle('on', (b.dataset.ref === '1') === !!on));
  renderPreview(); if (S.live.slides.length) pushLive(true);
  setStatus(on ? 'Showing the scripture reference only.' : 'Showing the full verse.');
}
function pushRemote() {
  const L = S.live;
  vf.send('remote:status', {
    title: L.title, index: L.index, count: L.slides.length, text: (L.resolved && L.resolved.text) || '', ref: (L.resolved && L.resolved.ref) || '',
    black: L.black, logo: L.logo, clear: L.clear, refOnly: !!S.settings.scripture.refOnly, version: curVersion(), listening: S.listening,
    schedule: S.schedule.map((it, i) => ({ i, title: it.title, type: it.type })), slides: L.slides.map(s => s.label || '')
  });
}

/* ---------------------------------------------------------------- output screen selector */
async function refreshDisplays() {
  const list = await vf.invoke('displays:list'), sel = $('#selOutput'), cur = S.settings.outputDisplay;
  sel.replaceChildren(h('option', { value: 'auto', text: 'Auto (projector if connected)' }), ...list.map(d => h('option', { value: String(d.id), text: d.label })), h('option', { value: 'window', text: 'Window (for testing)' }), h('option', { value: 'none', text: 'Off' }));
  sel.value = cur; if (sel.value !== cur) sel.value = 'auto';
}
async function applyOutput(which) {
  await saveSettings({ outputDisplay: which });
  const ok = await vf.invoke('output:open', which);
  if (which === 'auto' && !ok) setStatus('No projector detected. Choose a screen or "Window" in the Output list.');
  else if (ok) setStatus('Output opened.');
  vf.send('output:state', makeState());
}

/* ---------------------------------------------------------------- resources */
function setTab(t) {
  S.tab = t; $$('#resTabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  ({ songs: renderSongs, scriptures: renderScriptures, media: renderMedia, announcements: renderAnnouncements, timers: renderTimers })[t]();
}
/** Full verse / Reference only. Full verse: a double-click sends the selection live.
 *  Reference only: a double-click opens Verse and Chapter; a single click on either sends it live. */
const refSeg = (sendFull, sendRefOnly) => {
  const shown = () => !!S.settings.scripture.refOnly;
  let outside = null;
  const close = () => { pop.hidden = true; if (outside) { document.removeEventListener('mousedown', outside); outside = null; } };
  const choose = scope => { close(); sendRefOnly(scope); };
  const pop = h('div', { class: 'refpop', role: 'menu', 'aria-label': 'Reference only' },
    h('button', { class: 'refpopb', role: 'menuitem', text: 'Verse', title: 'The reference with its verse, e.g. Matthew 4:4 (single click goes live)', onclick: () => choose('verse') }),
    h('button', { class: 'refpopb', role: 'menuitem', text: 'Chapter', title: 'The reference of the chapter, e.g. Matthew 4 (single click goes live)', onclick: () => choose('chapter') }));
  pop.hidden = true;
  const seg = h('div', { class: 'seg refseg', title: 'Double-click Full verse to send the selected verses; double-click Reference only to choose Verse or Chapter' },
    h('button', { 'data-ref': '0', text: 'Full verse', ondblclick: () => { close(); sendFull(); } }),
    h('button', { 'data-ref': '1', text: 'Reference only', ondblclick: () => {
      if (!pop.hidden) { close(); return; }
      pop.hidden = false; outside = e => { if (!wrap.contains(e.target)) close(); }; setTimeout(() => document.addEventListener('mousedown', outside), 0);
    } }));
  $$('button', seg).forEach(b => b.classList.toggle('on', (b.dataset.ref === '1') === shown()));
  const wrap = h('div', { class: 'refwrap' }, seg, pop);
  return wrap;
};

/* ----- shared helpers for the resource lists */
function setSort(kind, key) { saveSettings({ ui: { sort: { [kind]: key } } }).then(() => setTab(S.tab)); }
const sortMenu = (kind, opts) => ({ label: 'Sort by', items: opts.map(([k, l]) => ({ label: l, checked: S.settings.ui.sort[kind] === k, action: () => setSort(kind, k) })) });
const byKey = k => (a, b) => String(a[k] || '').localeCompare(String(b[k] || ''), undefined, { sensitivity: 'base', numeric: true });

/* ----- songs */
const keyCache = new WeakMap();
const songKey = s => { let k = keyCache.get(s); if (!k) keyCache.set(s, k = (s.title + ' ' + s.author + ' ' + s.lyrics).toLowerCase()); return k; };
function onSongSaved(song, isNew) {
  if (isNew) S.songs.push(song); keyCache.delete(song); delete S.indexes.songs;
  save('songs'); S.sel.song = song; rebuildAfterSettings();
  if (S.tab === 'songs') renderSongs(); toast('Song saved.', 'ok');
}
const editSong = song => openSongEditor(song, onSongSaved);
function duplicateSong(s) {
  const c = JSON.parse(JSON.stringify(s)); c.id = uid(); c.title = s.title + ' (copy)'; c.source = 'user';
  S.songs.push(c); save('songs'); S.sel.song = c; renderSongs();
}
function deleteSong(s) {
  if (!s || !confirm(`Delete "${s.title}" from the song library?`)) return;
  S.songs = S.songs.filter(x => x !== s); S.sel.song = null; delete S.indexes.songs; save('songs'); renderSongs();
}
function songMenu(s) {
  const items = [];
  if (s) items.push({ label: 'Go Live', shortcut: 'Double-click', action: () => activate(songItem(s)) }, { label: 'Add to Schedule', action: () => addToSchedule(songItem(s)) }, 'sep',
    { label: 'Edit Song\u2026', action: () => editSong(s) }, { label: 'Duplicate Song', action: () => duplicateSong(s) });
  items.push({ label: 'New Song\u2026', action: () => editSong(null) });
  if (s) items.push({ label: 'Delete', action: () => deleteSong(s) });
  items.push('sep', { label: 'Update Items in Schedule', action: updateScheduleItems }, sortMenu('songs', [['title', 'Title'], ['author', 'Author'], ['copyright', 'Copyright']]), { label: 'Refresh', action: () => setTab('songs') }, 'sep', settingsEntry('general'));
  return items;
}
function renderSongs() {
  const q = h('input', { type: 'search', id: 'songSearch', placeholder: 'Search title, author or lyrics\u2026', 'aria-label': 'Search songs' }), count = h('span', { class: 'hint' }), tbody = h('tbody');
  const list = h('div', { class: 'list songlist' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: 'Title' }), h('th', { text: 'Author' }), h('th', { text: 'Copyright' }))), tbody));
  const bar = h('div', { class: 'rbar' }, q,
    h('button', { text: 'New song', onclick: () => editSong(null) }), h('button', { text: 'Edit', onclick: () => S.sel.song && editSong(S.sel.song) }),
    h('button', { text: 'Delete', onclick: () => deleteSong(S.sel.song) }), h('button', { class: 'primary', text: 'Add to schedule', onclick: () => S.sel.song && addToSchedule(songItem(S.sel.song)) }), count);
  $('#resBody').replaceChildren(bar, list);
  ContextMenu.on(list, () => songMenu(null));
  const fill = () => {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    const all = S.songs.filter(s => words.every(w => songKey(s).includes(w))).sort(byKey(S.settings.ui.sort.songs));
    tbody.replaceChildren(...all.slice(0, 400).map(s => {
      const tr = h('tr', { class: S.sel.song === s ? 'sel' : '' }, h('td', { text: s.title }), h('td', { text: s.author }), h('td', { text: s.copyright }));
      const pick = () => { S.sel.song = s; $$('tr.sel', tbody).forEach(r => r.classList.remove('sel')); tr.classList.add('sel'); showPreview(songItem(s)); };
      tr.onclick = pick; tr.ondblclick = () => activate(songItem(s));
      ContextMenu.on(tr, () => { pick(); return songMenu(s); });
      return tr;
    }));
    count.textContent = `${all.length} song${all.length === 1 ? '' : 's'}` + (all.length > 400 ? ' \u2013 type to narrow the list' : '');
  };
  q.oninput = debounce(fill, 120); fill();
}

/* ----- scriptures */
async function renderScriptures() {
  const bible = await loadBible(curVersion());
  if (!S.sc) { const lr = (S.settings.scripture && S.settings.scripture.lastRef) || { book: 0, chapter: 1, verse: 1 }; S.sc = { book: lr.book, chapter: lr.chapter, vStart: lr.verse, vEnd: null }; }
  const sc = S.sc;
  await ensureChapter(bible, sc.book, sc.chapter);   // an API.Bible chapter is fetched before the verses are drawn
  // single click shows that version's verses; double-click sends the selected verses live in that version.
  // The list is one element kept for the session (its rows are only re-highlighted), so the second click of a double-click always lands on a row.
  if (!S.verEl) S.verEl = h('div', { class: 'verpane', role: 'listbox', 'aria-label': 'Bible versions' });
  const verList = S.verEl;
  verList._browse = id => browseVersion(id); verList._apply = id => applyVersion(id);
  const drawVersions = () => {
    if (verList._n !== S.bibleList.length) {
      verList._n = S.bibleList.length;
      verList.replaceChildren(...S.bibleList.map(b => h('div', { class: 'ver', tabindex: 0, role: 'option', 'data-id': b.id, title: b.name + ' (double-click to send it live)',
        onclick: () => verList._browse(b.id), ondblclick: () => verList._apply(b.id),
        onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); verList._apply(b.id); } } },
        h('b', { text: b.id }), h('small', { text: b.name }))));
    }
    verList.querySelectorAll('.ver').forEach(el => { const on = el.dataset.id === curVersion(); el.classList.toggle('sel', on); el.setAttribute('aria-selected', String(on)); });
  };
  drawVersions();
  /** single click: show the chosen version's verses in the browser; nothing goes live */
  async function browseVersion(id) {
    if (id === curVersion()) return;
    await loadBible(id); await saveSettings({ scripture: { version: id } });
    renderScriptures();
  }
  /** double-click: send the selected verses live in that version (or re-send the live scripture in it) */
  async function applyVersion(id) {
    if (sc.vStart) { await loadBible(id); await saveSettings({ scripture: { version: id } }); activate(scriptItem(curRef(), id)); renderScriptures(); }
    else await changeVersion(id);
  }
  // Reference entry: Book, Chapter and Verse. Each field completes inline (the rest is selected, so typing replaces it) and shows its matches
  // in a list under it. Tab accepts and moves on; Enter sends the reference live; the verse list follows the text.
  const bookIn = h('input', { type: 'text', class: 'refpart refbook', 'aria-label': 'Book', autocomplete: 'off', spellcheck: 'false', value: BOOKS[sc.book].name });
  const bookList = h('div', { class: 'refsuggest', role: 'listbox', 'aria-label': 'Books' });
  const chIn = h('input', { type: 'text', class: 'refpart refnum', 'aria-label': 'Chapter', inputmode: 'numeric', autocomplete: 'off', value: String(sc.chapter) });
  const chList = h('div', { class: 'refsuggest refsuggest-num', role: 'listbox', 'aria-label': 'Chapters' });
  const vIn = h('input', { type: 'text', class: 'refpart refnum', 'aria-label': 'Verse', inputmode: 'numeric', autocomplete: 'off', value: String(sc.vStart || 1) });
  const vList = h('div', { class: 'refsuggest refsuggest-num', role: 'listbox', 'aria-label': 'Verses' });
  const entry = h('div', { class: 'refentry' },
    h('div', { class: 'refbox' }, bookIn, bookList), h('div', { class: 'refbox' }, chIn, chList), h('div', { class: 'refbox' }, vIn, vList));
  const FIELD = { book: { input: bookIn, list: bookList }, ch: { input: chIn, list: chList }, verse: { input: vIn, list: vList } };
  const hi = { book: -1, ch: -1, verse: -1 };
  let noComplete = false, saveTimer = null, kwTimer = null;
  const bookMatches = t => {
    t = t.trim().toLowerCase(); if (!t) return BOOKS.slice();
    const exact = [], pre = [], inside = [];
    for (const b of BOOKS) { const n = b.name.toLowerCase(); if (n === t) exact.push(b); else if (n.startsWith(t) || (b.typed || []).some(x => x && x.startsWith(t))) pre.push(b); else if (n.includes(t)) inside.push(b); }
    return [...exact, ...pre, ...inside];
  };
  /** the book the Book field names: the exact name, or the only book that matches */
  const bookFromText = () => { const t = bookIn.value.trim().toLowerCase(), m = bookMatches(t); return m.length && (m[0].name.toLowerCase() === t || m.length === 1) ? m[0] : null; };
  const curBook = () => bookFromText() || BOOKS[sc.book];
  /** what was typed, not the completion that is still selected */
  const typedOf = el => (el.selectionEnd > el.selectionStart ? el.value.slice(0, el.selectionStart) : el.value);
  const completeInline = (el, full) => {
    const typed = el.value; if (!full || !full.toLowerCase().startsWith(typed.toLowerCase())) return;
    if (full.length === typed.length) { if (el.value !== full) el.value = full; return; }
    el.value = full; el.setSelectionRange(typed.length, full.length);
  };
  const completeNumber = (el, max) => {
    const t = el.value.trim(); if (!/^\d+$/.test(t)) return;
    const n = +t; if (n >= 1 && n <= max) return;
    for (let k = 1; k <= max; k++) if (String(k).startsWith(t)) { completeInline(el, String(k)); return; }
  };
  const numOptions = (count, typed) => Array.from({ length: count }, (_, i) => String(i + 1)).filter(x => x.startsWith(typed.trim()));
  /** Verse options: a single verse, or after a hyphen a range (1-10) */
  const verseOptions = (n, typed) => {
    const m = typed.match(/^\s*(\d+)\s*[-\u2013]\s*(\d*)\s*$/);
    if (!m) return numOptions(n, typed).map(x => ({ label: 'Verse ' + x, value: x }));
    const start = +m[1]; if (start < 1 || start > n) return [];
    return Array.from({ length: n - start + 1 }, (_, i) => String(start + i)).filter(x => x.startsWith(m[2] || '')).slice(0, 80)
      .map(x => ({ label: 'Verses ' + start + '-' + x, value: start + '-' + x }));
  };
  const optionsFor = key => {
    if (key === 'book') return bookMatches(typedOf(bookIn)).map(b => ({ label: b.name, value: b.name }));
    const b = curBook();
    if (key === 'ch') return numOptions(bible.chapterCount(b.id), typedOf(chIn)).map(x => ({ label: 'Chapter ' + x, value: x }));
    const ch = parseInt(chIn.value, 10), chOk = ch >= 1 && ch <= bible.chapterCount(b.id) ? ch : sc.chapter;
    return verseOptions(bible.verseCount(b.id, chOk), typedOf(vIn));
  };
  /** the list under a field: its matches, the highlighted one scrolled into view */
  function renderList(key) {
    const f = FIELD[key], opts = optionsFor(key);
    hi[key] = Math.min(hi[key], opts.length - 1);
    f.list.replaceChildren(...opts.map((o, i) => h('div', { class: 'opt' + (i === hi[key] ? ' on' : ''), role: 'option', 'aria-selected': String(i === hi[key]), text: o.label,
      onmousedown: e => { e.preventDefault(); pickOpt(key, o.value); } })));
    f.list._opts = opts;
    f.list.hidden = !opts.length || document.activeElement !== f.input;
    const on = f.list.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  }
  /** an item was chosen from a list: it goes into the field and the next field is ready */
  function pickOpt(key, value) {
    const f = FIELD[key]; f.input.value = value; hi[key] = -1;
    f.list.hidden = true; refresh();
    const next = key === 'book' ? 'ch' : key === 'ch' ? 'verse' : null;
    if (next) FIELD[next].input.focus(); else f.input.blur();
  }
  /** the fields and the verse list follow the text as it changes */
  function refresh() {
    const b = bookFromText();
    if (b) {
      if (b.id !== sc.book) {   // a new book starts at chapter 1, verse 1 (some books have one chapter)
        Object.assign(sc, { book: b.id, chapter: 1, vStart: 1, vEnd: null });
        chIn.value = '1'; vIn.value = '1'; drawChapter(); saveLast();
      }
      const ch = parseInt(chIn.value, 10), chOk = ch >= 1 && ch <= bible.chapterCount(b.id);
      if (chOk && ch !== sc.chapter) { sc.chapter = ch; sc.vStart = 1; sc.vEnd = null; vIn.value = '1'; drawChapter(); saveLast(); }
      const m = vIn.value.match(/^\s*(\d+)\s*(?:[-\u2013]\s*(\d+))?\s*$/), n = bible.verseCount(sc.book, sc.chapter);
      if (m && +m[1] >= 1 && +m[1] <= n) {
        const vs = +m[1], ve = m[2] && +m[2] >= vs && +m[2] <= n ? +m[2] : null;   // 1-10 is a range; a range that does not fit is ignored
        if (sc.vStart !== vs || sc.vEnd !== ve) { sc.vStart = vs; sc.vEnd = ve; apply(); saveLast(); const sel = $('.v.sel', vlist); if (sel) sel.scrollIntoView({ block: 'center' }); }
      } else if (!vIn.value.trim() && sc.vStart) { sc.vStart = sc.vEnd = null; apply(); }
      clearTimeout(kwTimer);
    } else if (bookIn.value.trim()) {
      clearTimeout(kwTimer); kwTimer = setTimeout(() => keywordSearch(bookIn.value.trim()), 180);
    }
  }
  const saveLast = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => saveSettings({ scripture: { lastRef: { book: sc.book, chapter: sc.chapter, verse: sc.vStart || 1 } } }), 400); };
  /** the verse list shows the verses that contain the words typed (when the text is not a book name) */
  function keywordSearch(text) {
    const words = text.toLowerCase().match(/[a-z0-9']+/g) || [], hits = [];
    outer: for (let b = 0; b < 66; b++) for (let c = 1; c <= bible.chapterCount(b); c++) for (let v = 1; v <= bible.verseCount(b, c); v++) {
      const tl = bible.verse(b, c, v).toLowerCase();
      if (words.every(w => tl.includes(w))) { hits.push({ b, c, v, t: bible.verse(b, c, v) }); if (hits.length >= 150) break outer; }
    }
    vlist._mode = 'search';
    vlist.replaceChildren(h('div', { class: 'hitsnote', text: hits.length ? `${hits.length}${hits.length >= 150 ? '+' : ''} verses contain \u201c${text}\u201d` : `No verse contains \u201c${text}\u201d` }),
      ...hits.map(x => h('div', { class: 'v', onclick: () => { Object.assign(sc, { book: x.b, chapter: x.c, vStart: x.v, vEnd: null }); drawChapter(); }, ondblclick: () => activate(scriptItem({ book: x.b, chapter: x.c, vStart: x.v, vEnd: null }, curVersion())), text: `${BOOKS[x.b].name} ${x.c}:${x.v}  ${x.t}` })));
  }
  /** Go Live (and Enter): the selected verses, or the whole chapter when no verse is typed */
  const goCurrent = () => { refresh(); activate(scriptItem(curRef(), curVersion())); };
  Object.keys(FIELD).forEach(key => {
    const f = FIELD[key], el = f.input;
    el.onfocus = () => { el.select(); hi[key] = -1; renderList(key); };
    el.onblur = () => setTimeout(() => { f.list.hidden = true; if (key !== 'book') refresh(); }, 150);
    el.onmousedown = () => { f._mouse = document.activeElement !== el; };
    el.onmouseup = e => { if (f._mouse) { e.preventDefault(); f._mouse = false; el.select(); } };
    el.oninput = () => {
      hi[key] = -1;
      if (key === 'book') { if (!noComplete) { const m = bookMatches(typedOf(el))[0]; if (m) completeInline(el, m.name); } }
      else if (!noComplete) completeNumber(el, key === 'ch' ? bible.chapterCount(curBook().id) : bible.verseCount(curBook().id, parseInt(chIn.value, 10) || sc.chapter));
      noComplete = false; refresh(); renderList(key);
    };
    el.onkeydown = e => {
      const opts = f.list._opts || [], open = !f.list.hidden && opts.length > 0;
      const prev = key === 'verse' ? 'ch' : key === 'ch' ? 'book' : null, next = key === 'book' ? 'ch' : key === 'ch' ? 'verse' : null;
      // the entries take no typed characters: Backspace moves back (like Shift+Tab), Space moves forward (like Tab)
      if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); if (prev) { f.list.hidden = true; FIELD[prev].input.focus(); } return; }
      if (e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        if (next) { const choice = hi[key] >= 0 && opts[hi[key]] ? opts[hi[key]].value : (key === 'book' ? (bookMatches(typedOf(el))[0] || {}).name : null); if (choice) el.value = choice; refresh(); FIELD[next].input.focus(); }
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // a character typed into a field: digits only for Chapter and Verse
        if (key !== 'book' && !(/\d/.test(e.key) || (key === 'verse' && (e.key === '-' || e.key === '\u2013')))) { e.preventDefault(); return; }
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!opts.length) return; e.preventDefault(); hi[key] = (hi[key] + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length; f.list.hidden = false; renderList(key); return; }
      if (e.key === 'Escape') { f.list.hidden = true; return; }
      if (e.key === 'Tab' && !e.shiftKey) {
        const next = key === 'book' ? 'ch' : key === 'ch' ? 'verse' : null;
        const choice = hi[key] >= 0 && opts[hi[key]] ? opts[hi[key]].value : (key === 'book' ? (bookMatches(typedOf(el))[0] || {}).name : null);
        if (next) { e.preventDefault(); if (choice) el.value = choice; refresh(); FIELD[next].input.focus(); }
        return;
      }
      if (e.key === 'Enter') { e.preventDefault(); if (open && hi[key] >= 0) { pickOpt(key, opts[hi[key]].value); } goCurrent(); }
    };
  });
  // the fields show the reference on screen whenever it changes from the list, the verse list or the keyboard
  const syncFields = () => {
    if (document.activeElement !== bookIn) bookIn.value = BOOKS[sc.book].name;
    if (document.activeElement !== chIn) chIn.value = String(sc.chapter);
    if (document.activeElement !== vIn) vIn.value = sc.vStart ? (sc.vEnd ? sc.vStart + '-' + sc.vEnd : String(sc.vStart)) : '';
  };
  const vlist = h('div', { class: 'list vlist', tabindex: '0', 'aria-label': 'Verses' });
  // keys: Up/Left and Down/Right move to the previous and next verse; Home and End go to the first and last;
  // Shift extends a range; Enter sends the selection live. The selected verse stays in view.
  vlist.onscroll = () => {
    if (vlist._mode !== 'chapters') return;
    if (vlist.scrollTop + vlist.clientHeight > vlist.scrollHeight - 400) loadNext();
    if (vlist.scrollTop < 200) loadPrev();
  };
  vlist.onkeydown = e => {
    const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (e.key === 'Enter') { e.preventDefault(); if (sc.vStart) activate(scriptItem(curRef(), curVersion())); return; }
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    (async () => {
    // the position moves through the verses; past the last verse of a chapter it goes on to the next chapter (and book)
    const stepFwd = (b, c, v) => (v < bible.verseCount(b, c) ? [b, c, v + 1] : (nextChapter(b, c) ? [...nextChapter(b, c), 1] : [b, c, v]));
    const stepBack = (b, c, v) => (v > 1 ? [b, c, v - 1] : (prevChapter(b, c) ? [...prevChapter(b, c), bible.verseCount(...prevChapter(b, c))] : [b, c, v]));
    let [b, c, v] = e.shiftKey ? [sc.book, sc.chapter, sc.vEnd || sc.vStart || 1] : [sc.book, sc.chapter, sc.vStart || 1];
    const pc = prevChapter(sc.book, sc.chapter), nc = nextChapter(sc.book, sc.chapter);
    if (pc) await ensureChapter(bible, pc[0], pc[1]);
    if (nc) await ensureChapter(bible, nc[0], nc[1]);
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') [b, c, v] = stepBack(b, c, v);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') [b, c, v] = stepFwd(b, c, v);
    else if (e.key === 'Home') v = 1;
    else v = bible.verseCount(b, c);
    await ensureLoaded(b, c);
    if (e.shiftKey && sc.vStart && b === sc.book && c === sc.chapter) { if (v < sc.vStart) { sc.vEnd = sc.vStart; sc.vStart = v; } else sc.vEnd = v === sc.vStart ? null : v; }
    else { sc.book = b; sc.chapter = c; sc.vStart = v; sc.vEnd = null; }
    apply();
    const el = vlist.querySelector('.v[data-b="' + sc.book + '"][data-c="' + sc.chapter + '"][data-v="' + sc.vStart + '"]'); if (el) el.scrollIntoView({ block: 'nearest' });
    })();
  };
  const curRef = () => ({ book: sc.book, chapter: sc.chapter, vStart: sc.vStart, vEnd: sc.vEnd && sc.vEnd !== sc.vStart ? sc.vEnd : null });
  const selText = () => bible.passage(Object.assign(curRef(), { vStart: sc.vStart || 1 })).map(v => v.v + ' ' + v.text).join(' ');
  const toggle = (key, label) => ({ label, checked: !!S.settings.scripture[key], action: async () => { await saveSettings({ scripture: { [key]: !S.settings.scripture[key] } }); rebuildAfterSettings(); } });
  function verseMenu() {
    const has = !!sc.vStart;
    return [
      { label: 'Go Live', shortcut: 'Double-click', disabled: !has, action: () => activate(scriptItem(curRef(), curVersion())) },
      { label: 'Add to Schedule', disabled: !has, action: () => addToSchedule(scriptItem(curRef(), curVersion())) }, 'sep',
      { label: 'Copy Verse Text', disabled: !has, action: () => copyText(selText()) }, { label: 'Copy Reference', disabled: !has, action: () => copyText(formatRef(curRef(), curVersion())) }, 'sep',
      { label: 'Show Reference Only', shortcut: 'F8', checked: !!S.settings.scripture.refOnly, action: () => setRefOnly(!S.settings.scripture.refOnly) },
      toggle('breakOnVerse', 'Break on New Verse'), toggle('verseNumbers', 'Show Verse Numbers'), toggle('showReference', 'Show Reference'),
      { label: 'Bible Version', items: S.bibleList.map(b => ({ label: b.id + ' \u2013 ' + b.name, checked: b.id === curVersion(), action: () => changeVersion(b.id) })) },
      'sep', { label: 'Refresh', action: () => renderScriptures() }, settingsEntry('scripture')
    ];
  }
  const apply = () => {
    syncFields();   // the Verse field follows the verse list
    $$('.v', vlist).forEach(r => r.classList.toggle('sel', isSel(+r.dataset.b, +r.dataset.c, +r.dataset.v)));
    if (sc.vStart) showPreview(scriptItem(curRef(), curVersion()));
  };
  // The verse list has no end: it runs on from chapter to chapter (and book to book). More chapters load as you scroll.
  const nextChapter = (b, c) => (c < bible.chapterCount(b) ? [b, c + 1] : b + 1 < 66 ? [b + 1, 1] : null);
  const prevChapter = (b, c) => (c > 1 ? [b, c - 1] : b > 0 ? [b - 1, bible.chapterCount(b - 1)] : null);
  const ordOf = (b, c) => { let o = 0; for (let k = 0; k < b; k++) o += bible.chapterCount(k); return o + c - 1; };
  const isSel = (b, c, v) => !!sc.vStart && sc.book === b && sc.chapter === c && v >= sc.vStart && v <= (sc.vEnd || sc.vStart);
  const verseRow = (b, c, v) => {
    const row = h('div', { class: 'v', 'data-b': b, 'data-c': c, 'data-v': v }, h('span', { class: 'n', text: v }), h('span', { text: bible.verse(b, c, v) }));
    row.onclick = e => pickVerse(b, c, v, e.shiftKey);
    row.ondblclick = e => { if (!e.shiftKey) activate(scriptItem(curRef(), curVersion())); };
    ContextMenu.on(row, () => { if (!isSel(b, c, v)) pickVerse(b, c, v, false); return verseMenu(); });
    return row;
  };
  const chapterBlock = (b, c) => [h('div', { class: 'chhead', text: BOOKS[b].name + ' ' + c }),
    ...Array.from({ length: bible.verseCount(b, c) }, (_, i) => verseRow(b, c, i + 1))];
  /** a verse was picked: it becomes the position (the chapter may be one loaded further on) */
  function pickVerse(b, c, v, shift) {
    if (shift && sc.vStart && sc.book === b && sc.chapter === c) { if (v < sc.vStart) { sc.vEnd = sc.vStart; sc.vStart = v; } else sc.vEnd = v; }
    else { sc.book = b; sc.chapter = c; sc.vStart = v; sc.vEnd = null; }
    apply();
  }
  // chapters are loaded first (API.Bible: one request each); one load at a time
  async function loadNext() {
    if (vlist._busy || !vlist._last) return false;
    const nx = nextChapter(...vlist._last); if (!nx) return false;
    vlist._busy = true;
    try { const cur = vlist._last; if (!(await ensureChapter(bible, nx[0], nx[1])) || vlist._last !== cur) return false; vlist.append(...chapterBlock(nx[0], nx[1])); vlist._last = nx; return true; }
    finally { vlist._busy = false; }
  }
  async function loadPrev() {
    if (vlist._busy || !vlist._first) return false;
    const pv = prevChapter(...vlist._first); if (!pv) return false;
    vlist._busy = true;
    try {
      const cur = vlist._first; if (!(await ensureChapter(bible, pv[0], pv[1])) || vlist._first !== cur) return false;
      const before = vlist.scrollHeight;
      vlist.prepend(...chapterBlock(pv[0], pv[1])); vlist._first = pv;
      vlist.scrollTop += vlist.scrollHeight - before;   // the verses on screen stay where they were
      return true;
    } finally { vlist._busy = false; }
  }
  /** loads chapters until the given one is in the list */
  async function ensureLoaded(b, c) {
    const t = ordOf(b, c);
    for (let g = 0; g < 2000 && ordOf(...vlist._last) < t; g++) if (!(await loadNext())) break;
    for (let g = 0; g < 2000 && ordOf(...vlist._first) > t; g++) if (!(await loadPrev())) break;
  }
  function drawVerses() {
    vlist._mode = 'chapters';
    vlist.replaceChildren(...chapterBlock(sc.book, sc.chapter));
    vlist._first = [sc.book, sc.chapter]; vlist._last = [sc.book, sc.chapter];
    apply();
    const sel = $('.v.sel', vlist); if (sel) sel.scrollIntoView({ block: 'center' });
    (async () => { for (let i = 0; i < 3 && vlist.scrollHeight <= vlist.clientHeight + 400; i++) if (!(await loadNext())) break; })();   // a short chapter fills the view
  }
  function drawChapter() {
    syncFields();
    if (bible.api && !bible.verseCount(sc.book, sc.chapter)) { ensureChapter(bible, sc.book, sc.chapter).then(ok => { if (ok) drawVerses(); }); return; }
    drawVerses();
  }
  ContextMenu.on(vlist, () => verseMenu());
  // double-click Full verse / Reference only: send the selected verses live in that mode
  const sendRef = async ref => {
    if (!sc.vStart) { setStatus('Select a verse first, then double-click again.'); return; }
    await setRefOnly(ref); activate(scriptItem(curRef(), curVersion()));
  };
  /** Reference only, by verse (Matthew 4:4) or by chapter (Matthew 4) */
  const sendRefOnly = async scope => {
    if (scope === 'chapter') { await setRefOnly(true); activate(scriptItem({ book: sc.book, chapter: sc.chapter, vStart: null, vEnd: null }, curVersion())); return; }
    if (!sc.vStart) { setStatus('Select a verse first.'); return; }
    await setRefOnly(true); activate(scriptItem(curRef(), curVersion()));
  };
  $('#resBody').replaceChildren(h('div', { class: 'rbar' }, entry,
      h('button', { class: 'primary', text: 'Go Live', title: 'Sends the selected verses (or the chapter) live', onclick: goCurrent }),
      h('button', { text: 'Add to schedule', onclick: () => { refresh(); addToSchedule(scriptItem(curRef(), curVersion())); } }),
      refSeg(() => sendRef(false), scope => sendRefOnly(scope))),
    h('div', { class: 'rsplit' }, verList, Panes.inner('rsVer'), vlist));
  drawChapter();
}

/* ----- media */
let mediaFilter = 'all', mediaLimit = 200;
const isVideoPath = p => /\.(mp4|m4v|mov|avi|wmv|mkv|mpg|mpeg|webm|flv)$/i.test(p);
async function addMediaFiles() {
  const files = await vf.invoke('dialog:files', 'Add pictures or videos', ['image', 'video']); if (!files.length) return;
  // copied into VerseFlow's data folder: the show keeps working if the original file is moved or deleted
  toast('Copying ' + files.length + ' file' + (files.length === 1 ? '' : 's') + ' into VerseFlow\u2026', 'ok');
  const copies = await vf.invoke('media:copy', files);
  for (const c of copies) if (!S.media.some(m => m.path === c.path)) S.media.push(c);
  S.media.sort(byKey('name')); save('media'); renderMedia();
}
const bgOf = m => ({ kind: m.type, value: m.path, fit: 'cover', motion: m.type === 'image' && S.settings.kenBurns && !(m.view && m.view.mode === 'zoom') ? 'kenburns' : null, view: m.view || null });
async function copyToTheme(m, key) { await saveSettings({ themes: { [key]: { bg: bgOf(m) } } }); rebuildAfterSettings(); toast('Used as the ' + key + ' theme background.', 'ok'); }
async function setLogoMedia(m) { await saveSettings({ logoMedia: m ? { kind: m.type, value: m.path } : null }); if (S.live.logo) pushLive(false); toast(m ? 'Logo background set.' : 'Logo background cleared.', 'ok'); }
/** Adjust Picture: how the picture fills the screen (fill, fit, stretch or zoom) and where its focus is */
function openPictureEditor(m) {
  const v = Object.assign({ mode: 'fill', zoom: 1.3, fx: 50, fy: 50 }, m.view || {});
  const pv = h('div', { class: 'pv', title: 'Click the picture to choose the part that must stay in view' }), stage = new Stage(pv, { still: true, muted: true }), info = h('p', { class: 'hint' });
  const showPv = () => {
    const it = { id: 'preview', type: 'media', title: m.name, media: { path: m.path, type: m.type, name: m.name, view: Object.assign({}, v) } };
    stage.render({ slide: VFSlides.buildItem(it, ctx)[0], transition: { effect: 'cut', duration: 0 } }, false);
  };
  const zoom = h('input', { type: 'range', min: '1', max: '3', step: '0.05', value: v.zoom, 'aria-label': 'Zoom', oninput: e => { v.zoom = +e.target.value; showPv(); } });
  const zoomRow = h('label', { class: 'f' }, 'Zoom', zoom); zoomRow.hidden = v.mode !== 'zoom';
  const fx = h('input', { type: 'range', min: '0', max: '100', value: v.fx, 'aria-label': 'Focus left and right', oninput: e => { v.fx = +e.target.value; showPv(); } });
  const fy = h('input', { type: 'range', min: '0', max: '100', value: v.fy, 'aria-label': 'Focus up and down', oninput: e => { v.fy = +e.target.value; showPv(); } });
  const mode = h('select', { 'aria-label': 'Fit', onchange: e => { v.mode = e.target.value; zoomRow.hidden = v.mode !== 'zoom'; showPv(); } },
    ...[['fill', 'Fill \u2013 fills the screen, cropping the edges'], ['fit', 'Fit \u2013 the whole picture, with black edges'], ['stretch', 'Stretch \u2013 fills the screen, changing the shape'], ['zoom', 'Zoom \u2013 enlarges, cropping the edges']].map(([k, l]) => h('option', { value: k, text: l })));
  mode.value = v.mode;
  pv.onclick = e => { const r = pv.getBoundingClientRect(); v.fx = Math.round((e.clientX - r.left) / r.width * 100); v.fy = Math.round((e.clientY - r.top) / r.height * 100); fx.value = v.fx; fy.value = v.fy; showPv(); };
  const saveView = () => {
    m.view = Object.assign({}, v);
    const sync = it => { if (it && it.media && it.media.path === m.path) it.media.view = Object.assign({}, v); if (it && it.bg && it.bg.value === m.path) it.bg.view = Object.assign({}, v); };
    S.schedule.forEach(sync); sync(S.preview.item); sync(S.live.item);
    save('media'); persistSchedule(); renderMedia();
    modalOnClose = null; closeModal();
    if (S.live.item && S.live.item.media && S.live.item.media.path === m.path) rebuildAfterSettings();
  };
  const body = h('div', { class: 'editor' },
    h('div', { class: 'left' },
      h('div', { class: 'hint', text: m.name }),
      h('label', { class: 'f' }, 'Fit', mode), zoomRow,
      h('label', { class: 'f' }, 'Left and right (focus)', fx), h('label', { class: 'f' }, 'Up and down (focus)', fy),
      h('div', { class: 'row' }, h('button', { class: 'primary', text: 'Save', onclick: saveView }), h('button', { text: 'Cancel', onclick: closeModal }),
        h('button', { text: 'Reset', title: 'Back to the normal fill', onclick: () => { Object.assign(v, { mode: 'fill', zoom: 1.3, fx: 50, fy: 50 }); mode.value = 'fill'; zoomRow.hidden = true; fx.value = 50; fy.value = 50; showPv(); } }))),
    h('div', { class: 'right' }, h('b', { text: 'Preview' }), pv, info));
  modalOnClose = () => { stage.destroy(); modalOnClose = null; };
  openModal('Adjust picture \u2013 ' + m.name, body, true);
  info.textContent = 'This is how the picture will look on the screen.';
  showPv();
}
function mediaMenu(m) {
  const items = [];
  if (m) items.push({ label: 'Go Live', shortcut: 'Double-click', action: () => activate(mediaItem(m)) }, { label: 'Add to Schedule', action: () => addToSchedule(mediaItem(m)) }, 'sep',
    { label: 'Adjust Picture\u2026', action: () => openPictureEditor(m) }, 'sep',
    { label: 'Use as Background of Selected Item', disabled: !S.preview.item || S.preview.item.type === 'media', action: () => { const it = S.preview.item; it.bg = bgOf(m); persistSchedule(); showPreview(it); } },
    { label: 'Copy to Theme', items: [['song', 'Songs'], ['scripture', 'Scriptures'], ['announcement', 'Announcements']].map(([k, l]) => ({ label: l, action: () => copyToTheme(m, k) })) },
    { label: 'Set As Logo Background', action: () => setLogoMedia(m) }, 'sep',
    { label: 'Remove from Library', action: () => { if (confirm(`Remove "${m.name}" from the media library? The file itself is not deleted.`)) { S.media = S.media.filter(x => x !== m); S.sel.media = null; save('media'); renderMedia(); } } });
  items.push({ label: 'Import New File\u2026', action: addMediaFiles }, { label: 'Update Items in Schedule', action: updateScheduleItems }, 'sep',
    { label: 'View', items: [[110, 'Small thumbnails'], [150, 'Medium thumbnails'], [230, 'Large thumbnails']].map(([n, l]) => ({ label: l, checked: S.settings.ui.mediaSize === n, action: async () => { await saveSettings({ ui: { mediaSize: n } }); renderMedia(); } })) },
    sortMenu('media', [['name', 'Name'], ['type', 'Type']]), { label: 'Refresh', action: renderMedia }, 'sep', settingsEntry('general'));
  return items;
}
function renderMedia() {
  const filt = h('div', { class: 'seg' }, ...[['all', 'All'], ['image', 'Pictures'], ['video', 'Videos']].map(([k, l]) => h('button', { text: l, class: mediaFilter === k ? 'on' : '', onclick: () => { mediaFilter = k; mediaLimit = 200; renderMedia(); } })));
  const grid = h('div', { class: 'mgrid' }); grid.style.setProperty('--m-size', S.settings.ui.mediaSize + 'px');
  const items = S.media.filter(m => m.type !== 'audio' && (mediaFilter === 'all' || m.type === mediaFilter)).sort(byKey(S.settings.ui.sort.media));
  items.slice(0, mediaLimit).forEach(m => {
    const im = h('div', { class: 'im' }, m.type === 'video' ? h('video', { src: fileUrl(m.path) + '#t=0.5', preload: 'metadata', muted: true }) : h('img', { src: fileUrl(m.path), loading: 'lazy', alt: '' }));
    const cell = h('div', { class: 'mcell' + (S.sel.media === m ? ' sel' : ''), title: m.path }, im, h('div', { class: 'nm', text: m.name }));
    const pick = () => { S.sel.media = m; $$('.mcell.sel', grid).forEach(c => c.classList.remove('sel')); cell.classList.add('sel'); showPreview(mediaItem(m)); };
    cell.onclick = pick; cell.ondblclick = () => activate(mediaItem(m));
    ContextMenu.on(cell, () => { pick(); return mediaMenu(m); });
    grid.append(cell);
  });
  if (items.length > mediaLimit) grid.append(h('button', { text: `Show more (${items.length - mediaLimit} left)`, onclick: () => { mediaLimit += 200; renderMedia(); } }));
  if (!items.length) grid.append(h('div', { class: 'empty', text: 'No pictures or videos yet. Import your EasyWorship profile in Settings, or right-click here and choose Import New File.' }));
  ContextMenu.on(grid, () => mediaMenu(null));
  $('#resBody').replaceChildren(h('div', { class: 'rbar' }, filt, h('button', { text: 'Add files\u2026', onclick: addMediaFiles }),
    h('button', { text: 'Re-scan profile', onclick: async () => { if (!S.settings.profilePath) { toast('Choose your EasyWorship profile in Settings first.', 'err'); return; } const r = await vf.invoke('profile:import', S.settings.profilePath, { media: true }); S.media = await lib('media', []); toast(`${r.media} media files found.`, 'ok'); renderMedia(); } }),
    h('span', { class: 'hint', text: `${items.length} item(s)` })), grid);
}

/* ----- announcements (each announcement set holds several titled slides) */
async function summarizeText(text) {
  const { maxLines, measureLines } = annMeasure();
  if (S.settings.ai.enabled && S.settings.ai.apiKey) {
    try { const r = await vf.invoke('ai:summarize', text, maxLines); if (r && measureLines(r) <= maxLines) return { summary: r, changed: true, ai: true }; }
    catch (e) { toast('AI summary unavailable \u2013 used the built-in summariser.', 'err'); }
  }
  return Sum.summarize(text, { maxLines, measureLines });
}
function onAnnSaved(a, isNew) {
  if (isNew) S.announcements.push(a); S.sel.ann = a; save('announcements'); rebuildAfterSettings();
  if (S.tab === 'announcements') renderAnnouncements(); toast('Announcements saved.', 'ok');
}
const editAnn = a => openAnnouncementEditor(a, onAnnSaved);
function annMenu(a) {
  const items = [];
  if (a) items.push({ label: 'Go Live', shortcut: 'Double-click', action: () => activate(annItem(a)) }, { label: 'Add to Schedule', action: () => addToSchedule(annItem(a)) }, 'sep', { label: 'Edit Announcements\u2026', action: () => editAnn(a) },
    { label: 'Duplicate', action: () => { const c = JSON.parse(JSON.stringify(a)); c.id = uid(); c.title += ' (copy)'; S.announcements.push(c); S.sel.ann = c; save('announcements'); renderAnnouncements(); } });
  items.push({ label: 'New Announcements\u2026', action: () => editAnn(null) });
  if (a) items.push({ label: 'Delete', action: () => { if (confirm('Delete "' + a.title + '"?')) { S.announcements = S.announcements.filter(x => x !== a); S.sel.ann = null; save('announcements'); renderAnnouncements(); } } });
  items.push('sep', { label: 'Update Items in Schedule', action: updateScheduleItems }, { label: 'Refresh', action: renderAnnouncements }, 'sep', settingsEntry('ann'));
  return items;
}
function renderAnnouncements() {
  S.announcements.forEach(VFSlides.annData);
  const list = h('div', { class: 'list' }), side = h('div', { class: 'pane2' });
  const drawSide = () => {
    const a = S.sel.ann;
    if (!a) { side.replaceChildren(h('p', { class: 'hint', text: 'An announcement set holds several slides, one per announcement, each with its own title. Long text is shortened to ' + S.settings.announcements.maxLines + ' lines automatically.' })); return; }
    side.replaceChildren(h('b', { text: a.title }), ...a.slides.map((c, i) => h('div', {}, h('span', { class: 'badge', text: i + 1 }), ' ', h('b', { text: c.title || '(no title)' }), c.useSummary && c.summary ? h('span', { class: 'badge', style: 'margin-left:6px', text: 'summarised' }) : null, h('div', { class: 'hint', text: (c.useSummary && c.summary ? c.summary : c.text).slice(0, 120) }))),
      h('div', { class: 'row' }, h('button', { class: 'primary', text: 'Go live', onclick: () => activate(annItem(a)) }), h('button', { text: 'Edit\u2026', onclick: () => editAnn(a) }), h('button', { text: 'Add to schedule', onclick: () => addToSchedule(annItem(a)) })));
  };
  const drawList = () => list.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, h('th', { text: 'Announcements' }), h('th', { text: 'Slides' }))), h('tbody', {}, ...S.announcements.map(a => {
    const tr = h('tr', { class: S.sel.ann === a ? 'sel' : '' }, h('td', { text: a.title || 'Announcements' }), h('td', { text: String(a.slides.length) }));
    const pick = () => { S.sel.ann = a; $$('tr.sel', list).forEach(r => r.classList.remove('sel')); tr.classList.add('sel'); drawSide(); showPreview(annItem(a)); };
    tr.onclick = pick; tr.ondblclick = () => activate(annItem(a)); ContextMenu.on(tr, () => { pick(); return annMenu(a); });
    return tr;
  }))));
  ContextMenu.on(list, () => annMenu(null));
  $('#resBody').replaceChildren(h('div', { class: 'rbar' }, h('button', { class: 'primary', text: 'New announcements', onclick: () => editAnn(null) }), h('button', { text: 'Edit', onclick: () => S.sel.ann && editAnn(S.sel.ann) })),
    h('div', { class: 'rsplit' }, list, Panes.inner(), side));
  drawList(); drawSide();
}

/* ----- timers */
/** the next countdown in the schedule after the one on the screen goes live (ready when the current one is done) */
function nextCountdown() {
  const q = S.timerQueue || [], cur = S.live.item, idx = cur ? q.findIndex(x => x.id === cur.id) : -1;
  const next = idx >= 0 ? q[idx + 1] : q[0];
  if (!next) { setStatus('The queue is empty. Add a countdown or count-up with "Add to queue".'); return; }
  startTimer(next);
}
/** puts a countdown or count-up on the screen now */
function startTimer(it) { showPreview(it); goLive(S.preview.slides, it, 0); }
/** tells the operator when a countdown on the screen has reached zero */
setInterval(() => {
  const L = S.live, cur = L.slides && L.slides[L.index];
  if (liveTimer()) $('#liveInfo').textContent = liveInfoText();   // the time keeps running in the Live section
  if (cur && cur.kind === 'countdown' && cur.dir !== 'up' && cur.end && Date.now() >= cur.end && !cur._done && !L.black) {
    cur._done = true;
    if (cur.pendingMessage) { cur.message = cur.pendingMessage; cur.pendingMessage = null; pushLive(false); }
    setStatus('Time is up. Press "Next countdown" to start the next one.');
  }
}, 500);
/** the countdown or count-up that is on the screen right now, or null */
/** the time left (countdown) or elapsed (count-up) of a timer */
function timerLeft(cur) {
  const up = cur.dir === 'up', sec = up ? Math.max(0, Math.floor((Date.now() - (cur.start || Date.now())) / 1000)) : Math.max(0, Math.round(((cur.end || Date.now()) - Date.now()) / 1000));
  const t = String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
  return up ? t + ' elapsed' : t + ' left';
}
/** what the Live section says about the slide on the screen (for a timer, its time, kept up to date) */
function liveInfoText() {
  const L = S.live, cur = L.slides[L.index];
  if (L.black) return 'Live is off';
  if (L.logo) return 'Logo';
  if (L.clear) return 'Cleared';
  if (!cur) return 'Nothing live';
  const base = `${L.title}  \u2022  ${L.index + 1}/${L.slides.length}`;
  return cur.kind === 'countdown' ? base + '  \u2022  ' + timerLeft(cur) : base;
}
/** stops the timer on the screen and clears the screen; the timer stays in the queue */
function stopTimer() {
  const cur = liveTimer();
  if (!cur) { setStatus('No countdown is on the screen right now.'); return; }
  cur._done = true; cur.pendingMessage = null;
  S.live.black = S.live.logo = false; S.live.clear = true; pushLive(false); setStatus('Timer stopped.');
}
function liveTimer() {
  const L = S.live, cur = L.slides[L.index];
  return cur && cur.kind === 'countdown' && !L.black && !L.logo && !L.clear ? cur : null;
}
/** a message under the title, shown now (it stays until changed) */
function sendTimerMessage(text) {
  const cur = liveTimer();
  if (!cur) { setStatus('No countdown is on the screen right now. Start one first.'); return false; }
  cur.message = text || null; cur.pendingMessage = null; pushLive(false); setStatus(text ? 'Message shown under the title.' : 'Message removed.'); return true;
}
/** a message that appears by itself when the countdown reaches zero */
function queueTimerMessage(text) {
  const cur = liveTimer();
  if (!cur) { setStatus('No countdown is on the screen right now. Start one first.'); return false; }
  if (cur.dir === 'up') { setStatus('A count-up has no end. Use "Show now" instead.'); return false; }
  cur.pendingMessage = text || null; setStatus(text ? 'The message will show when the time is up.' : 'Nothing queued.'); return true;
}
/** adds minutes to the countdown or count-up that is on the screen */
function addToTimer(min) {
  const cur = liveTimer();
  if (!cur) { setStatus('No countdown is on the screen right now. Start one first.'); return; }
  if (cur.dir === 'up') cur.start = (cur.start || Date.now()) - min * 60000; else cur.end = (cur.end || Date.now()) + min * 60000;
  cur._done = false; pushLive(false); setStatus(`Added ${min} minute${min === 1 ? '' : 's'} to the ${cur.dir === 'up' ? 'count-up' : 'countdown'}.`);
}
/** the countdowns and count-ups in the schedule, in the order they run; the one on the screen is marked */
/** redraws the queue on the Timers screen from the queue itself (the screen's form is not touched) */
function drawQueue() { const w = $('#timerQueueWrap'); if (w) w.replaceChildren(queueBox()); }
function queueBox() {
  const items = S.timerQueue || [], cur = S.live.item;
  if (!items.length) return h('div', { class: 'empty', text: 'The queue is empty. Set the time and press "Add to queue"; the queue runs in order.' });
  return h('div', { class: 'queue', 'aria-label': 'Queued countdowns and count-ups' }, h('b', { text: 'Queue (' + items.length + ')' }),
    ...items.map((it, i) => h('div', { class: 'qrow' + (cur && cur.id === it.id ? ' on' : '') },
      h('span', { class: 'qn', text: (i + 1) + '.' }), h('span', { class: 'qt', text: it.title }),
      h('button', { class: 'primary qgo', text: 'Start now', title: 'Puts this one on the screen now', onclick: () => startTimer(it) }),
      h('button', { class: 'ghost qdel', text: '\u00d7', title: 'Remove from the queue', 'aria-label': 'Remove ' + it.title, onclick: () => { S.timerQueue = S.timerQueue.filter(x => x !== it); drawQueue(); } }))));
}
function renderTimers() {
  const min = h('input', { type: 'number', min: 1, max: 120, value: 5, style: 'width:6em', 'aria-label': 'Minutes' });
  // the caption can run to several lines (press Enter for a new line)
  const label = h('textarea', { rows: 2, placeholder: 'Title, e.g. Call to worship, praise and worship, prayer (Enter for a new line)', 'aria-label': 'Title' });
  const up = h('input', { type: 'checkbox', 'aria-label': 'Count up from zero' });
  const msg = h('textarea', { rows: 2, placeholder: 'Message under the title, e.g. Wrap up, or Time is up (Enter for a new line)', 'aria-label': 'Message during the countdown' });
  const when = h('select', { 'aria-label': 'When the message shows', title: 'Show it straight away, or when the countdown reaches zero' },
    h('option', { value: 'now', text: 'Show now (while it runs)' }), h('option', { value: 'end', text: 'Show when time is up' }));
  let fmt = {};
  // the queue redraws by itself: the form keeps what was typed in it
  const qwrap = h('div', { class: 'queue-wrap', id: 'timerQueueWrap' });
  const bar = fmtBar(p => { fmt = p === null ? {} : Object.assign({}, fmt, p); bar.sync(fmt); });
  $('#resBody').replaceChildren(h('div', { class: 'rbar timer-row' }, 'Countdown', min, 'minutes', h('label', { class: 'chk' }, up, 'Count up instead'), label,
    h('button', { class: 'primary', text: 'Add to queue', title: 'Adds this countdown or count-up to the end of the queue', onclick: () => { S.timerQueue = (S.timerQueue || []).concat([timerItem(+min.value || 5, label.value, fmt, up.checked ? 'up' : 'down')]); drawQueue(); } }),
    h('button', { text: 'Next countdown', title: 'Starts the next one in the queue (after the one on the screen)', onclick: nextCountdown })),
    bar.el,
    h('div', { class: 'rbar timer-row' }, 'While it runs', msg, when,
      h('button', { class: 'primary', text: 'Send message', title: 'Shows the message under the title (now, or when the time is up, as chosen)', onclick: () => (when.value === 'end' ? queueTimerMessage : sendTimerMessage)(msg.value.trim()) }),
      h('button', { text: 'Stop', title: 'Stops the timer on the screen and clears the screen (it stays in the queue)', onclick: stopTimer }),
      h('button', { text: '+1 min', title: 'Adds a minute to the countdown or count-up on the screen', onclick: () => addToTimer(1) }),
      h('button', { text: '+5 min', title: 'Adds five minutes to the countdown or count-up on the screen', onclick: () => addToTimer(5) })),
    qwrap,
    h('div', { class: 'empty', text: 'The queue runs in order: "Next countdown" starts the next one when the current one is done. Start now puts any one of them on the screen at once.' }));
  drawQueue();   // once the screen is in place: the queue is drawn from the queue itself
}

/* ----- per-item background */
function chooseBackground() {
  const it = S.preview.item; if (!it) return;
  const choices = h('div', { class: 'mgrid' }, h('div', { class: 'mcell', onclick: () => apply(null) }, h('div', { class: 'im', style: 'display:grid;place-items:center;color:#9aa3af', text: 'Theme default' }), h('div', { class: 'nm', text: 'Use the theme background' })),
    ...S.media.filter(m => m.type !== 'audio').slice(0, 300).map(m => h('div', { class: 'mcell', title: m.name, onclick: () => apply({ kind: m.type, value: m.path, fit: 'cover', motion: m.type === 'image' && S.settings.kenBurns ? 'kenburns' : null }) },
      h('div', { class: 'im' }, m.type === 'video' ? h('video', { src: fileUrl(m.path) + '#t=0.5', preload: 'metadata', muted: true }) : h('img', { src: fileUrl(m.path), loading: 'lazy', alt: '' })), h('div', { class: 'nm', text: m.name }))));
  function apply(bg) { if (bg) it.bg = bg; else delete it.bg; persistSchedule(); closeModal(); showPreview(it); }
  openModal('Background for \u201c' + it.title + '\u201d', choices, true);
}

/* ---------------------------------------------------------------- settings dialog */
function rebuildAfterSettings() {
  if (S.preview.item) showPreview(S.preview.item);
  const L = S.live;
  if (L.item) { L.slides = VFSlides.buildItem(L.item, ctx); if (L.slides.length) { L.index = Math.min(L.index, L.slides.length - 1); pushLive(false); resetFollower(); } renderLive(); }
}
/** a Settings control: when the layout lacks it, a placeholder is used, so the rest of Settings still opens */
const soft = (sel, root) => $(sel, root) || document.createElement('div');
async function openSettings(tab = 'general') {
  const root = h('div'); root.append($('#tplSettings').content.cloneNode(true));
  let T = 'song';
  const fx = Object.entries(EFFECT_LABELS).map(([k, l]) => h('option', { value: k, text: l }));
  $$('.fxsel', root).forEach(sel => sel.replaceChildren(...fx.map(o => o.cloneNode(true))));
  soft('#setVersion', root).replaceChildren(...S.bibleList.map(b => h('option', { value: b.id, text: b.id + ' \u2013 ' + b.name })));
  const outSel = soft('#setOutput', root), displays = await vf.invoke('displays:list').catch(() => []);
  outSel.replaceChildren(h('option', { value: 'auto', text: 'Auto (projector if connected)' }), ...displays.map(d => h('option', { value: String(d.id), text: d.label })), h('option', { value: 'window', text: 'Window (for testing)' }), h('option', { value: 'none', text: 'Off' }));
  outSel.value = S.settings.outputDisplay; outSel.onchange = () => { applyOutput(outSel.value); refreshDisplays(); };
  VoiceInput.devices().then(list => { const m = soft('#setMic', root); if (!m) return; m.replaceChildren(h('option', { value: '', text: 'Default' }), ...list.map(d => h('option', { value: d.id, text: d.label }))); m.value = S.settings.voice.device || ''; }).catch(() => {});
  const populate = () => $$('[data-key]', root).forEach(inp => {
    const v = getPath(S.settings, inp.dataset.key.replace('$T', T));
    if (inp.type === 'checkbox') inp.checked = !!v; else inp.value = v == null ? '' : v;
  });
  populate();
  $$('input[type=range]', root).forEach(r => {                                  // show the value next to each slider
    const out = h('span', { class: 'rangeval', text: Math.round(r.value * 100) + '%' }); r.parentElement.firstChild.after(out);
    r.addEventListener('input', () => { out.textContent = Math.round(r.value * 100) + '%'; });
  });
  const showTab = t => { $$('#setTabs button', root).forEach(b => b.classList.toggle('on', b.dataset.t === t)); $$('.tabpane', root).forEach(p => { p.hidden = p.dataset.p !== t; }); };
  $$('#setTabs button', root).forEach(b => { b.onclick = () => showTab(b.dataset.t); });
  showTab(tab);
  soft('#themeSel', root).onchange = e => { T = e.target.value; populate(); };
  root.addEventListener('change', async e => {
    const inp = e.target.closest('[data-key]'); if (!inp) return;
    const key = inp.dataset.key.replace('$T', T), cur = getPath(S.settings, key);
    let val = inp.type === 'checkbox' ? inp.checked : inp.value;
    if (typeof cur === 'number') val = Number(val);
    await saveSettings(patchOf(key, val));
    if (/^(themes|scripture|kenBurns)/.test(key)) rebuildAfterSettings();
    if (key === 'transition.effect') $('#selFx').value = val;
    if (key === 'ui.theme') Theme.apply(val);
    if (key === 'ui.dblClick') toast('Double-click: ' + (val === 'live' ? 'sends the item live.' : 'adds the item to the schedule and sends it live.'));
    if (/^voice\./.test(key)) { resetFollower(); if (key === 'voice.model' && S.listening) { stopVoice(); toast('Speech model changed \u2013 press Voice to listen again.'); } }
    if (key === 'scripture.version') { await loadBible(val); }
    if (/^remote\./.test(key)) toast('Restart VerseFlow to apply the phone remote setting.');
    if (key === 'labels') VFSlides.setCustomLabels(S.settings.labels || []);
  });
  // Song labels: add or remove the labels the song editor offers and the lyrics parser recognises
  const saveLabels = async arr => { await saveSettings({ labels: arr }); VFSlides.setCustomLabels(arr); drawLabels(); };
  const drawLabels = () => {
    const list = S.settings.labels || [];
    soft('#setLabels', root).replaceChildren(...list.map((l, i) => h('span', { class: 'lbl', style: 'background:' + labelBg(l) }, h('span', { text: l }),
      h('button', { class: 'ghost', title: 'Remove this label', 'aria-label': 'Remove ' + l, text: '\u00d7', onclick: () => saveLabels(list.filter((_, k) => k !== i)) }))));
  };
  soft('#setLabelAdd', root).onclick = () => {
    const input = soft('#setLabelNew', root), v = input.value.trim(); if (!v) return;
    if ((S.settings.labels || []).some(x => x.toLowerCase() === v.toLowerCase())) { toast('That label is already in the list.', 'err'); return; }
    input.value = ''; saveLabels([...(S.settings.labels || []), v]);
  };
  soft('#setLabelNew', root).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); soft('#setLabelAdd', root).click(); } };
  soft('#setLabelReset', root).onclick = () => saveLabels(DEFAULT_LABELS.slice());
  drawLabels();
  // API.Bible: the key, the Bibles added to the Scriptures version list, and the Bibles the key can use
  const apiAdded = () => (S.settings.apiBible && S.settings.apiBible.bibles) || [];
  const refreshVersions = async () => {
    S.bibleList = await vf.invoke('bibles:list');
    soft('#setVersion', root).replaceChildren(...S.bibleList.map(b => h('option', { value: b.id, text: b.id + ' \u2013 ' + b.name })));
  };
  const drawApi = async () => {
    const u = await vf.invoke('apibible:usage').catch(() => null);
    soft('#apiUsage', root).textContent = u ? 'Calls this month: ' + u.calls + ' of ' + u.limit + '. A chapter read is one call (a full Bible is about 1,189).' : 'Calls this month: not available right now.';
    soft('#apiKey', root).placeholder = S.settings.apiBible && S.settings.apiBible.key ? 'A key is saved (paste a new one to replace it)' : 'Paste your API.Bible key';
    soft('#apiAdded', root).replaceChildren(...(apiAdded().length ? apiAdded() : [h('p', { class: 'hint', text: 'None yet. Add a Bible from the list below.' })]).map(b => b.id ? h('div', { class: 'apirow' },
      h('div', {}, h('b', { text: b.abbreviation || b.id }), ' ', h('span', { text: b.name }), h('div', { class: 'hint', text: (b.language || '') + (b.copyright ? ' \u2013 ' + b.copyright : '') })),
      h('button', { class: 'ghost', text: 'Remove', onclick: () => removeApi(b.id) })) : b));
  };
  // Bibles the key can use: Download and keep saves the whole Bible on this computer (with progress); a saved Bible can be deleted
  let foundList = [];
  const savedIds = () => new Set(S.bibleList.filter(x => !x.builtin && !x.api).map(x => x.id));
  const drawFound = () => {
    const box = soft('#apiFound', root), saved = savedIds();
    box.replaceChildren(...(foundList.length ? foundList : [h('p', { class: 'hint', text: 'No Bibles were returned for this key.' })]).map(b => {
      const info = h('div', {}, h('b', { text: b.abbreviation || b.id }), ' ', h('span', { text: b.name }), h('div', { class: 'hint', text: (b.language || '') + (b.copyright ? ' \u2013 ' + b.copyright : '') }));
      if (!b.id) return h('div', { class: 'apirow' }, info);
      const row = h('div', { class: 'apirow' }, info);
      if (saved.has(b.id)) row.append(h('span', { class: 'hint', text: 'Saved on this computer' }), h('button', { class: 'ghost', text: 'Delete copy', onclick: () => deleteSaved(b) }));
      else row.append(h('button', { class: 'primary', text: 'Download and keep', onclick: () => downloadApi(b, row) }));
      return row;
    }));
  };
  const deleteSaved = async b => {
    if (!confirm('Delete the copy of ' + (b.abbreviation || b.name) + ' saved on this computer? You can download it again.')) return;
    await vf.invoke('bibles:delete', b.id);
    if (S.settings.scripture.version === b.id) await saveSettings({ scripture: { version: 'KJV' } });
    delete S.bibles[b.id]; await refreshVersions(); drawFound(); if (S.tab === 'scriptures') renderScriptures();
    toast('Deleted the saved copy of ' + (b.abbreviation || b.name) + '.', 'ok');
  };
  const downloadApi = async (b, row) => {
    const status = h('div', { class: 'hint', text: 'Starting the download\u2026' });
    const stop = h('button', { class: 'ghost', text: 'Stop', title: 'Stops here; Download and keep continues from this chapter later', onclick: () => vf.invoke('apibible:cancel', b.id) });
    row.append(status, stop);
    const off = vf.on('apibible:progress', p => { if (p.id === b.id) status.textContent = 'Downloading: ' + p.done + ' of ' + p.total + ' chapters'; });
    try {
      const r = await vf.invoke('apibible:download', b);
      toast((b.abbreviation || b.name) + ' is saved on this computer (' + r.verses + ' verses).' + (r.mismatches.length ? ' ' + r.mismatches.length + ' chapter(s) have a different verse count from the standard layout; they are kept as API.Bible gave them.' : ''), 'ok');
      await refreshVersions(); drawFound(); drawApi();
    } catch (e) { toast(e.message || String(e), 'err'); }
    finally { off(); }
  };
  const addApi = async b => {
    if (apiAdded().some(x => x.id === b.id)) return;
    await saveSettings({ apiBible: { bibles: apiAdded().concat([b]) } });
    await refreshVersions(); drawApi(); toast('Added ' + (b.abbreviation || b.name) + ' to the Scriptures version list.', 'ok');
  };
  const removeApi = async id => {
    await saveSettings({ apiBible: { bibles: apiAdded().filter(x => x.id !== id) } });
    if (S.settings.scripture.version === id) await saveSettings({ scripture: { version: 'KJV' } });
    delete S.bibles[id]; await refreshVersions(); drawApi(); if (S.tab === 'scriptures') renderScriptures();
  };
  soft('#apiKeySave', root).onclick = async () => {
    const k = soft('#apiKey', root).value.trim(); if (!k) { toast('Paste the key first.', 'err'); return; }
    await saveSettings({ apiBible: { key: k } }); soft('#apiKey', root).value = ''; toast('API.Bible key saved on this computer.', 'ok'); drawApi();
  };
  soft('#apiKeyFind', root).onclick = async () => {
    const box = soft('#apiFound', root); box.replaceChildren(h('p', { class: 'hint', text: 'Asking API.Bible\u2026' }));
    try {
      const k = soft('#apiKey', root).value.trim();
      const list = await vf.invoke('apibible:list', k || '');
      if (k) await saveSettings({ apiBible: { key: k } });
      soft('#apiKey', root).value = '';
      foundList = list; drawFound();
      drawApi(); drawFound();
    } catch (e) { box.replaceChildren(h('p', { class: 'hint', text: e.message || String(e) })); }
  };
  drawApi();
  const logoInfo = () => { const l = S.settings.logoMedia; soft('#logoInfo', root).textContent = l ? 'Logo background: ' + l.value.split(/[\\/]/).pop() : 'Logo background: none (plain black)'; };
  logoInfo();
  soft('#btnLogoBg', root).onclick = async () => { const f = (await vf.invoke('dialog:files', 'Choose a logo background picture or video', ['image', 'video']))[0]; if (!f) return; await setLogoMedia({ type: isVideoPath(f) ? 'video' : 'image', path: f }); logoInfo(); };
  soft('#btnLogoClear', root).onclick = async () => { await setLogoMedia(null); logoInfo(); };
  // profile import
  const inProfile = soft('#inProfile', root), rep = soft('#scanReport', root), prog = soft('#importProg', root);
  soft('#btnBrowseProfile', root).onclick = async () => { const p = await vf.invoke('dialog:folder', 'Choose a copy of your EasyWorship profile folder'); if (p) { inProfile.value = p; await saveSettings({ profilePath: p }); soft('#btnScan', root).click(); } };
  soft('#btnScan', root).onclick = async () => {
    if (!inProfile.value.trim()) { toast('Choose the profile folder first.', 'err'); return; }
    rep.hidden = false; rep.textContent = 'Scanning\u2026';
    const r = await vf.invoke('profile:inspect', inProfile.value.trim());
    rep.textContent = [`Profile: ${r.root || '-'}`, `Format: ${r.format}`, `Songs found: ${r.songCount}`, ...r.notes.map(n => '\u2022 ' + n), r.diagnostics.length ? '\nDatabase layout (for support):' : '', ...r.diagnostics.map(d => '  ' + d)].join('\n');
    rep.classList.toggle('err', !r.ok);
  };
  soft('#btnImport', root).onclick = async () => {
    const p = inProfile.value.trim(); if (!p) { toast('Choose the profile folder first.', 'err'); return; }
    const what = { songs: soft('#impSongs', root).checked, media: soft('#impMedia', root).checked };
    prog.textContent = 'Importing\u2026 this can take a minute for large libraries.';
    try {
      const r = await vf.invoke('profile:import', p, what);
      S.songs = await lib('songs', []); S.media = await lib('media', []); delete S.indexes.songs;
      prog.textContent = `Done. Songs: ${r.added} added` + (r.kept ? `, ${r.kept} kept because you edited them` : '') + `. Media: ${r.media} files` + (r.missing ? ` (${r.missing} linked files were not found on this computer)` : '') + '.';
      setTab(S.tab); toast('EasyWorship profile imported.', 'ok');
    } catch (e) { prog.textContent = 'Import failed: ' + e.message; prog.classList.add('err'); }
  };
  soft('#btnImportBible', root).onclick = async () => {
    try { const r = await vf.invoke('bibles:import'); if (!r) return; S.bibleList = await vf.invoke('bibles:list'); toast(`Imported ${r.id} (${r.verses} verses).`, 'ok'); soft('#setVersion', root).replaceChildren(...S.bibleList.map(b => h('option', { value: b.id, text: b.id + ' \u2013 ' + b.name }))); populate(); }
    catch (e) { toast('Bible import failed: ' + e.message, 'err', 9000); }
  };
  soft('#btnThemeBg', root).onclick = async () => {
    const f = (await vf.invoke('dialog:files', 'Choose a background picture or video', ['image', 'video']))[0]; if (!f) return;
    const kind = /\.(mp4|m4v|mov|avi|wmv|mkv|mpg|mpeg|webm|flv)$/i.test(f) ? 'video' : 'image';
    await saveSettings({ themes: { [T]: { bg: { kind, value: f, fit: 'cover', motion: kind === 'image' && S.settings.kenBurns ? 'kenburns' : null } } } }); populate(); rebuildAfterSettings();
  };
  vf.invoke('remote:info').then(info => {
    const box = soft('#remoteInfo', root); if (!box) return;
    if (!info || info.error) { box.textContent = (info && info.error) || 'Phone remote is switched off.'; return; }
    box.replaceChildren(h('div', { class: 'row' }, h('img', { src: info.qr, width: 150, height: 150, alt: 'QR code for the phone remote' }), h('div', {}, h('p', { class: 'hint', text: 'Scan with a phone on the same Wi-Fi to control the service:' }), h('code', { text: info.url }), h('p', { class: 'hint', text: 'OBS / vMix: add a Browser Source (1920\u00d71080) with this address (add &lower=1 for a lower-third caption, &bg=1 to include the background):' }), h('code', { text: info.overlay }))));
  });
  modalOnClose = () => { setTab(S.tab); };
  openModal('Settings', root, true);
}


function liveMenu() {
  const L = S.live;
  return [
    { label: 'Next Slide', shortcut: 'Space', disabled: !L.slides.length, action: () => step(1) }, { label: 'Previous Slide', shortcut: '\u2190', disabled: !L.slides.length, action: () => step(-1) }, 'sep',
    { label: 'Logo', shortcut: 'F2', checked: L.logo, action: () => toggleFlag('logo') }, { label: L.black ? 'Turn Live on' : 'Turn Live off', shortcut: 'F3', action: () => toggleFlag('black') }, { label: 'Clear', shortcut: 'F4', checked: L.clear, action: () => toggleFlag('clear') }, 'sep',
    { label: 'Show Reference Only (scripture)', shortcut: 'F8', checked: !!S.settings.scripture.refOnly, action: () => setRefOnly(!S.settings.scripture.refOnly) },
    { label: 'Transition', items: Object.entries(EFFECT_LABELS).map(([k, l]) => ({ label: l, checked: S.settings.transition.effect === k, action: async () => { await saveSettings({ transition: { effect: k } }); $('#selFx').value = k; } })) },
    { label: 'Listen with Voice', shortcut: 'F9', checked: S.listening, action: toggleVoice }, 'sep',
    { label: 'Window Theme', items: [['dark', 'Dark'], ['light', 'Light'], ['system', 'Same as the computer']].map(([k, l]) => ({ label: l, checked: S.settings.ui.theme === k, action: async () => { Theme.apply(k); await saveSettings({ ui: { theme: k } }); } })) },
    settingsEntry('display')
  ];
}

/* ---------------------------------------------------------------- voice */
const versionIds = () => S.bibleList.map(b => b.id);
function resetFollower() {
  const L = S.live, V = S.settings.voice; S.follower = null;
  if (!L.item || L.slides.length < 2) return;
  const t = L.item.type; if (!((t === 'song' && V.followLyrics) || (t === 'scripture' && V.followScripture))) return;
  S.follower = new Mt.Follower(L.slides.map(s => t === 'scripture' ? (s.text || '').replace(/\b\d+\b/g, '') : s.text), { index: L.index, endCover: V.endCover });
}
function hideSuggest() { $('#suggest').hidden = true; S.suggestGo = null; clearTimeout(S.suggestTimer); }
function showSuggest(text, go) {
  $('#suggestText').textContent = text; $('#suggest').hidden = false; S.suggestGo = go;
  clearTimeout(S.suggestTimer); S.suggestTimer = setTimeout(hideSuggest, 30000);
}
async function presentRef(ref, why, conf, mode) {
  const version = curVersion(), bible = await loadBible(version);
  if (!bible.isValid(ref)) return;
  const r = Object.assign({}, ref); let m = mode;
  if (!r.vStart) { r.vStart = 1; r.vEnd = Math.min(12, bible.verseCount(r.book, r.chapter)); m = 'suggest'; }   // chapter only: preview the opening verses
  const item = scriptItem(r, version); showPreview(item);
  if (m === 'auto') { goLive(S.preview.slides, item, 0); hideSuggest(); setStatus('Voice: ' + item.title + ' (' + why + ')'); }
  else showSuggest(`${item.title} \u2013 ${why} ${Math.round(conf * 100)}%`, () => goLive(S.preview.slides, item, 0));
}
async function changeVersion(id) {
  await loadBible(id); await saveSettings({ scripture: { version: id } });
  const L = S.live;
  if (L.item && L.item.type === 'scripture') { const it = Object.assign({}, L.item, { version: id, title: formatRef(L.item.ref, id) }); showPreview(it); goLive(S.preview.slides, it, Math.min(L.index, S.preview.slides.length - 1)); }
  else if (S.preview.item && S.preview.item.type === 'scripture') showPreview(Object.assign({}, S.preview.item, { version: id, title: formatRef(S.preview.item.ref, id) }));
  if (S.tab === 'scriptures') renderScriptures();
  setStatus('Bible: ' + id);
}
function runCommand(c) {
  setStatus('Voice command: ' + c.cmd + (c.arg && c.arg.id === undefined && typeof c.arg === 'string' ? ' ' + c.arg : ''));
  switch (c.cmd) {
    case 'next': step(1); break; case 'prev': step(-1); break;
    case 'black': toggleFlag('black'); break; case 'clear': toggleFlag('clear'); break; case 'logo': toggleFlag('logo'); break;
    case 'refonly': setRefOnly(true); break; case 'fullverse': setRefOnly(false); break;
    case 'version': changeVersion(c.arg); break;
    case 'goto': presentRef(c.arg, 'voice command', 1, 'auto'); break;
  }
}
function verseIndex(version) {
  const key = 'v:' + version; if (S.indexes[key]) return S.indexes[key];
  const idx = new Mt.PhraseIndex();
  S.bibles[version].chapters.forEach((bk, b) => bk.forEach((ch, c) => ch.forEach((t, v) => idx.add(t, { key: [b, c + 1, v + 1], b, c: c + 1, v: v + 1 }))));
  return (S.indexes[key] = idx);
}
function songIndex() {
  if (S.indexes.songs) return S.indexes.songs;
  const idx = new Mt.PhraseIndex();
  S.songs.forEach(s => VFSlides.parseLyrics(s.lyrics).forEach((blk, i) => idx.add(blk.text, { key: [s.id, i], songId: s.id, first: blk.text.split('\n')[0] })));
  return (S.indexes.songs = idx);
}
const fresh = key => { const now = Date.now(), f = S.lastFire; if (f.key === key && now - f.at < 30000) return false; S.lastFire = { key, at: now }; return true; };
function onVoiceText(msg) {
  const text = (msg.text || '').replace(/\s+/g, ' ').trim();
  if (!text || HALLUCINATION.test(text)) return;
  const heard = $('#vHeard'); heard.append(h('div', { text })); while (heard.children.length > 3) heard.firstChild.remove();
  const V = S.settings.voice, L = S.live;
  if (V.commands) { const c = Sp.parseCommand(text, versionIds(), V.wakeWord); if (c) { runCommand(c); S.vtext = ''; return; } }
  if (S.follower && L.index >= 0 && !L.black && !L.logo && !L.clear) {
    const r = S.follower.feed(text);
    if (r) { L.index = r.index; pushLive(true); setStatus(`Voice: moved to slide ${r.index + 1} (${r.reason})`); }
  }
  S.vtext = (S.vtext + ' ' + text).split(/\s+/).slice(-40).join(' ');
  const bible = S.bibles[curVersion()];
  if (V.detectRefs && bible) {
    let refs = Sp.detectReferences(S.vtext, bible).filter(r => r.confidence >= 0.7);
    if (!refs.length && S.lastRef && Date.now() - S.lastRef.at < 120000) {
      const f = Sp.detectVerseFollowUp(text);
      if (f && bible.verseCount(S.lastRef.book, S.lastRef.chapter) >= f.vStart) refs = [Object.assign({}, S.lastRef, { vStart: f.vStart, vEnd: f.vEnd, confidence: 0.85, key: 'fu' + f.vStart + '.' + f.vEnd })];
    }
    const r = refs[refs.length - 1];
    if (r && fresh(r.key)) { S.lastRef = { book: r.book, chapter: r.chapter, at: Date.now() }; S.vtext = ''; presentRef(r, 'heard a reference', r.confidence, V.refMode); return; }
  }
  if (V.detectQuotes && bible && S.vtext.split(' ').length >= 6) {
    const m = verseIndex(curVersion()).searchTail(S.vtext.split(' '), [8, 11, 15], 4);
    if (m && m.confidence >= V.sensitivity) {
      const { b, c, v } = m.meta, ref = { book: b, chapter: c, vStart: v, vEnd: null };
      const inLive = L.item && L.item.type === 'scripture' && L.item.ref.book === b && L.item.ref.chapter === c && v >= L.item.ref.vStart && v <= (L.item.ref.vEnd || L.item.ref.vStart);
      if (!inLive && fresh('q' + b + '.' + c + '.' + v)) { S.vtext = ''; presentRef(ref, 'heard the verse quoted', m.confidence, V.refMode); return; }
    }
  }
  if (V.detectSongs && S.songs.length && S.vtext.split(' ').length >= 6) {
    const m = songIndex().searchTail(S.vtext.split(' '), [8, 12], 5);
    if (m && m.confidence >= V.sensitivity && !(L.item && L.item.type === 'song' && L.item.songId === m.meta.songId) && fresh('s' + m.meta.songId)) {
      const song = S.songs.find(s => s.id === m.meta.songId); if (!song) return;
      S.vtext = ''; const item = songItem(song); showPreview(item);
      const at = Math.max(0, S.preview.slides.findIndex(s => s.text.split('\n')[0] === m.meta.first));
      const go = () => goLive(S.preview.slides, item, at);
      if (V.songMode === 'auto') { go(); setStatus('Voice: started \u201c' + song.title + '\u201d'); } else showSuggest(`${song.title} \u2013 heard it being sung ${Math.round(m.confidence * 100)}%`, go);
    }
  }
}
async function startVoice() {
  if (S.listening) return;
  S.listening = true; S.vtext = ''; $('#btnVoice').classList.add('listening'); $('#vStatus').textContent = 'Starting\u2026'; $('#vHeard').replaceChildren();
  try {
    await vf.invoke('voice:start', S.settings.voice.model);
    S.audioId = 0; S.mic = new VoiceInput({ onSegment: pcm => vf.send('voice:audio', { id: ++S.audioId, pcm }), onLevel: l => { $('#vLevel').style.width = Math.round(l * 100) + '%'; } });
    await S.mic.start(S.settings.voice.device);
    if (S.settings.voice.detectQuotes) setTimeout(() => { if (S.bibles[curVersion()]) verseIndex(curVersion()); }, 200);
  } catch (e) { toast('Could not start listening: ' + e.message, 'err', 8000); stopVoice(); }
  pushRemote();
}
function stopVoice() {
  S.listening = false; if (S.mic) { S.mic.stop(); S.mic = null; } vf.invoke('voice:stop');
  $('#btnVoice').classList.remove('listening'); $('#vStatus').textContent = 'Off'; $('#vLevel').style.width = '0'; $('#vProgress').hidden = true; pushRemote();
}
const toggleVoice = () => (S.listening ? stopVoice() : startVoice());

/* ---------------------------------------------------------------- remote control from phone */
async function onRemote(c) {
  switch (c.cmd) {
    case 'next': step(1); break; case 'prev': step(-1); break;
    case 'logo': toggleFlag('logo'); break; case 'black': toggleFlag('black'); break; case 'clear': toggleFlag('clear'); break;
    case 'refToggle': setRefOnly(!S.settings.scripture.refOnly); break;
    case 'voice': toggleVoice(); break;
    case 'slide': gotoSlide(+c.arg); break;
    case 'item': { const i = +c.arg; if (S.schedule[i]) { selectSchedule(i); goLive(S.preview.slides, S.preview.item, 0); } break; }
    case 'goto': {
      const bible = await loadBible(curVersion()), t = String(c.arg || '');
      const r = parseRef(t); if (r && bible.isValid(r)) { presentRef(r, 'from the phone', 1, 'auto'); break; }
      const s = Sp.detectReferences(t, bible)[0]; if (s) presentRef(s, 'from the phone', 1, 'auto'); break;
    }
  }
}

/* ---------------------------------------------------------------- start-up */
async function init() {
  S.settings = await vf.invoke('settings:get');
  Theme.apply(S.settings.ui.theme); Panes.init(S.settings.ui.layout);
  [S.songs, S.announcements, S.media, S.schedule] = await Promise.all([lib('songs', []), lib('announcements', []), lib('media', []), lib('schedule', [])]);
  S.bibleList = await vf.invoke('bibles:list');
  if (!S.bibleList.some(b => b.id === curVersion()) && S.bibleList.length) await saveSettings({ scripture: { version: S.bibleList[0].id } });
  await loadBible(curVersion());
  // scripture items already in the saved schedule need their Bible too, even if the Scriptures tab is not open
  for (const v of new Set(S.schedule.filter(it => it.type === 'scripture' && it.version).map(it => it.version))) {
    if (S.bibleList.some(b => b.id === v)) await loadBible(v);
  }
  VFSlides.setCustomLabels(S.settings.labels || []);
  S.announcements.forEach(VFSlides.annData);

  $('#selFx').replaceChildren(...Object.entries(EFFECT_LABELS).map(([k, l]) => h('option', { value: k, text: l })));
  $('#selFx').value = S.settings.transition.effect;
  $('#selFx').onchange = e => saveSettings({ transition: { effect: e.target.value } });
  $('#btnLogo').onclick = () => toggleFlag('logo'); $('#btnOnAir').onclick = () => { if (S.live.black && !S.live.slides.length) { setStatus('Nothing is live yet: double-click a slide first.'); return; } toggleFlag('black'); }; $('#btnClear').onclick = () => toggleFlag('clear');
  $('#btnPrev').onclick = () => step(-1); $('#btnNext').onclick = () => step(1);
  wireVideoCtl();
  $('#btnVoice').onclick = toggleVoice; $('#btnBg').onclick = chooseBackground;
  $('#btnGoLive').onclick = () => goLive(S.preview.slides, S.preview.item, S.previewSel || 0);
  $('#btnTheme').onclick = async () => { const next = Theme.current() === 'dark' ? 'light' : 'dark'; Theme.apply(next); await saveSettings({ ui: { theme: next } }); };
  $('#btnPrevView').onclick = () => viewMenuAt($('#btnPrevView'), 'prev'); $('#btnLiveView').onclick = () => viewMenuAt($('#btnLiveView'), 'live');
  wireSizeSlider('prev'); wireSizeSlider('live'); syncViewControls();
  $('#prevGrid').addEventListener('keydown', e => {
    const n = S.preview.slides.length, i = S.previewSel || 0, cols = gridCols('prev');
    const mv = { ArrowDown: cols, ArrowUp: -cols, ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (mv !== undefined && n) { e.preventDefault(); e.stopPropagation(); selectSlide(Math.max(0, Math.min(n - 1, i + mv)), true); }
    else if (e.key === 'Enter' && n) { e.preventDefault(); goLive(S.preview.slides, S.preview.item, i); }
  });
  // right-click menus on the larger areas (rows and items add their own)
  ContextMenu.on($('#schedList'), () => scheduleMenu(-1)); ContextMenu.on($('#schedEmpty'), () => scheduleMenu(-1));
  ContextMenu.on($('#prevGrid'), () => slideMenu(S.previewSel || 0)); ContextMenu.on($('#prevEmpty'), () => slideMenu(0));
  ContextMenu.on($('#live'), () => liveMenu());
  $('#btnSettings').onclick = () => openSettings('general').catch(e => toast('Settings could not open: ' + (e && e.message || e), 'err')); $('#modalClose').onclick = closeModal;
  $('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') closeModal(); });
  $('#schedUp').onclick = () => moveSelected(-1); $('#schedDown').onclick = () => moveSelected(1); $('#schedDel').onclick = removeSchedule;
  $('#suggestGo').onclick = () => { const f = S.suggestGo; hideSuggest(); if (f) f(); }; $('#suggestNo').onclick = hideSuggest;
  $('#mNew').onclick = () => { if (!S.schedule.length || confirm('Start a new, empty schedule?')) { S.schedule = []; clearSchedSel(); persistSchedule(); renderSchedule(); showPreview(null); pushRemote(); } };
  $('#mOpen').onclick = async () => { try { const d = await vf.invoke('schedule:open'); if (Array.isArray(d)) { S.schedule = d; clearSchedSel(); persistSchedule(); renderSchedule(); showPreview(null); pushRemote(); } } catch (e) { toast('Could not open that schedule: ' + e.message, 'err'); } };
  $('#mSave').onclick = async () => { if (await vf.invoke('schedule:save', S.schedule)) toast('Schedule saved.', 'ok'); };
  $$('#resTabs button').forEach(b => { b.onclick = () => setTab(b.dataset.tab); });
  $('#selOutput').onchange = e => applyOutput(e.target.value);

  window.addEventListener('keydown', e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
    if (e.key === 'Escape' && !$('#modal').hidden) { closeModal(); return; }
    if (e.key === 'F2') toggleFlag('logo'); else if (e.key === 'F3') toggleFlag('black'); else if (e.key === 'F4') toggleFlag('clear');
    else if (e.key === 'F8') setRefOnly(!S.settings.scripture.refOnly); else if (e.key === 'F9') toggleVoice();
    else if (!typing && $('#modal').hidden && !(e.target.closest && e.target.closest('li,.thumb') && e.key === ' ')) {
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); step(1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); step(-1); }
    }
  });
  vf.on('remote:cmd', onRemote);
  vf.on('voice:text', onVoiceText);
  vf.on('voice:status', m => {
    if (!S.listening) return;
    $('#vStatus').textContent = m.state === 'ready' ? 'Listening' : m.msg;
    const p = $('#vProgress'); p.hidden = !(m.state === 'loading' && m.progress != null); if (!p.hidden) $('i', p).style.width = Math.round(m.progress * 100) + '%';
    if (m.state === 'error') { toast(m.msg, 'err', 12000); stopVoice(); $('#vStatus').textContent = 'Stopped \u2013 see message'; }
  });
  vf.on('import:progress', p => { const e = $('#importProg'); if (e) e.textContent = `Importing songs\u2026 ${p.i} of ${p.n}`; });

  S.timerQueue = [];   // the queue is empty at the start
  renderSchedule(); renderLive(); syncOnAir(); showPreview(null); setTab('songs'); await refreshDisplays(); pushRemote();
  vf.invoke('output:open', S.settings.outputDisplay);
  vf.invoke('remote:info').then(i => { $('#statusRemote').textContent = i && i.url ? 'Phone remote: ' + i.url.replace(/\?t=.*/, '') : (i && i.error) || ''; });
  setStatus(`${S.songs.length} songs \u2022 ${S.media.length} media files \u2022 ${S.bibleList.length} Bibles`);
  if (!S.songs.length && !S.settings.profilePath && !S.settings.welcomed) { await saveSettings({ welcomed: true }); toast('Welcome! Choose a copy of your EasyWorship profile to bring your songs and media across.', '', 9000); openSettings('general'); }
}
init().catch(e => { console.error(e); document.body.prepend(h('pre', { class: 'err', text: 'VerseFlow failed to start: ' + (e && e.stack || e) })); });