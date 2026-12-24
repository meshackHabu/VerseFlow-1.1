/* Slide editors: songs (a labelled heading per slide) and announcement sets (a titled slide per announcement). */
'use strict';

const LABEL_PRESETS = ['Verse', 'Chorus', 'Pre-Chorus', 'Bridge', 'Tag', 'Intro', 'Interlude', 'Ending'];
function ensureLabelList() {
  if (document.getElementById('labelOpts')) return;
  const dl = document.createElement('datalist'); dl.id = 'labelOpts';
  ['Verse 1', 'Verse 2', 'Verse 3', 'Verse 4', 'Chorus', 'Chorus [x2]', 'Pre-Chorus', 'Bridge', 'Bridge [x2]', 'Tag', 'Intro', 'Interlude', 'Ending'].forEach(v => { const o = document.createElement('option'); o.value = v; dl.append(o); });
  document.body.append(dl);
}

/**
 * Card list editor.  kind: 'song' (heading = label, never shown on screen) | 'ann' (heading = title of the announcement)
 * o: {slides, kind, onChange(i), onSelect(i)}
 */
function createSlideEditor(o) {
  ensureLabelList();
  const kind = o.kind, host = h('div', { class: 'cards' });
  let cards = o.slides.map(s => Object.assign({ label: '', text: '', title: '', summary: '', useSummary: false }, s)), cur = 0;
  const heading = c => (kind === 'song' ? c.label : c.title);
  const color = c => (kind === 'song' ? VFSlides.labelColor(c.label || '') : '#9a5b13');
  const changed = i => { if (o.onChange) o.onChange(i); };
  const select = i => { cur = i; $$('.scard', host).forEach((el, k) => el.classList.toggle('cur', k === i)); if (o.onSelect) o.onSelect(i); };

  function move(i, d) { const j = i + d; if (j < 0 || j >= cards.length) return; [cards[i], cards[j]] = [cards[j], cards[i]]; draw(j); changed(j); }
  function remove(i) { if (cards.length > 1 || cards[0].text || heading(cards[0])) { cards.splice(i, 1); if (!cards.length) cards.push(blank()); draw(Math.min(i, cards.length - 1)); changed(cur); } }
  function dup(i) { cards.splice(i + 1, 0, Object.assign({}, cards[i])); draw(i + 1); changed(i + 1); }
  const blank = () => (kind === 'song' ? { label: '', text: '' } : { title: '', text: '', summary: '', useSummary: false });
  function add(label, after) {
    const c = blank(); if (kind === 'song') c.label = label || ''; else c.title = label || '';
    const at = after === undefined ? cards.length : after + 1; cards.splice(at, 0, c); draw(at, true); changed(at);
  }
  function nextLabel(preset) {
    if (preset === 'Verse') { const n = cards.filter(c => VFSlides.labelType(c.label) === 'verse').length; return 'Verse ' + (n + 1); }
    return preset || '';
  }

  function draw(focusIdx, focusText) {
    host.replaceChildren();
    cards.forEach((c, i) => {
      const head = h('input', { type: 'text', value: heading(c), placeholder: kind === 'song' ? 'Label (e.g. Verse 1, Chorus)' : 'Title of this announcement', list: kind === 'song' ? 'labelOpts' : null, 'aria-label': kind === 'song' ? 'Slide label ' + (i + 1) : 'Announcement title ' + (i + 1) });
      const bar = h('div', { class: 'sh', style: 'background:' + color(c) }, h('span', { class: 'no', text: i + 1 }), head,
        h('button', { title: 'Move up', 'aria-label': 'Move slide up', text: '\u25b2', onclick: () => move(i, -1) }), h('button', { title: 'Move down', 'aria-label': 'Move slide down', text: '\u25bc', onclick: () => move(i, 1) }),
        h('button', { title: 'Duplicate', 'aria-label': 'Duplicate slide', text: '\u29c9', onclick: () => dup(i) }), h('button', { title: 'Delete', 'aria-label': 'Delete slide', text: '\u2715', onclick: () => remove(i) }));
      const ta = h('textarea', { rows: 4, placeholder: kind === 'song' ? (c.label ? 'Leave empty to repeat the earlier "' + c.label.replace(/\s*[\[(].*$/, '') + '" slide' : 'Lyrics for this slide') : 'Announcement text', 'aria-label': 'Text of slide ' + (i + 1) });
      ta.value = c.text;
      const card = h('div', { class: 'scard' + (i === cur ? ' cur' : '') }, bar, ta);
      head.oninput = () => { if (kind === 'song') c.label = head.value; else c.title = head.value; bar.style.background = color(c); changed(i); };
      ta.oninput = () => { c.text = ta.value; changed(i); };
      ta.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add(kind === 'song' ? '' : '', i); } };
      card.addEventListener('focusin', () => { if (cur !== i) select(i); });
      card.addEventListener('mousedown', () => { if (cur !== i) select(i); });
      if (kind === 'ann') {
        const sum = h('textarea', { rows: 2, placeholder: 'Shorter version for the screen (written automatically when the text is long)', 'aria-label': 'Summary of slide ' + (i + 1) });
        sum.value = c.summary || '';
        const use = h('input', { type: 'checkbox' }); use.checked = !!c.useSummary;
        const info = h('span', { class: 'hint' });
        const run = async () => {
          const r = await summarizeText(ta.value);
          if (r.changed) { c.summary = sum.value = r.summary; c.useSummary = use.checked = true; info.textContent = (r.ai ? 'Summarised by Claude' : 'Summarised') + ' to fit ' + S.settings.announcements.maxLines + ' lines.'; }
          else { c.summary = sum.value = ''; c.useSummary = use.checked = false; info.textContent = 'Short enough: no summary needed.'; }
          changed(i);
        };
        ta.onchange = () => { c.text = ta.value; if (Sum.needsSummary(ta.value, annMeasure())) run(); else if (c.useSummary) run(); else changed(i); };
        sum.oninput = () => { c.summary = sum.value; changed(i); }; use.onchange = () => { c.useSummary = use.checked && !!sum.value.trim(); use.checked = c.useSummary; changed(i); };
        card.append(h('div', { class: 'sum' }, h('label', { class: 'chk' }, use, 'Show summary'), sum, h('div', {}, h('button', { text: 'Summarise', onclick: run }), h('div', {}, info))));
      }
      host.append(card);
      if (i === focusIdx) setTimeout(() => { (focusText ? ta : head).focus(); card.scrollIntoView({ block: 'nearest' }); }, 0);
    });
    if (focusIdx !== undefined) { cur = focusIdx; $$('.scard', host).forEach((el, k) => el.classList.toggle('cur', k === cur)); }
  }
  draw(0);
  return {
    el: host, get: () => cards.map(c => Object.assign({}, c)), set: arr => { cards = arr.map(s => Object.assign(blank(), s)); if (!cards.length) cards.push(blank()); draw(0); },
    current: () => cur, add: preset => add(kind === 'song' ? nextLabel(preset) : '', cards.length - 1), nextLabel, select
  };
}

function annMeasure() {
  const t = S.settings.themes.announcement, w = 1920 - t.margins.l - t.margins.r;
  return { maxLines: S.settings.announcements.maxLines, measureLines: s => VFStage.countLines(s, t.font, w, t.font.size) };
}

/* ---------------------------------------------------------------- song editor */
function openSongEditor(song, onSaved) {
  const isNew = !song;
  const base = song || { id: uid(), title: '', author: '', copyright: '', ccli: '', source: 'user' };
  const raw = isNew ? [{ label: 'Verse 1', text: '' }] : (song.slides ? song.slides.map(s => ({ label: s.label || '', text: s.text || '' })) : VFSlides.parseSections(song.lyrics));
  const f = {
    title: h('input', { type: 'text', value: base.title, 'aria-label': 'Song title' }), author: h('input', { type: 'text', value: base.author || '' }),
    copyright: h('input', { type: 'text', value: base.copyright || '' }), ccli: h('input', { type: 'text', value: base.ccli || '' })
  };
  const pv = h('div', { class: 'pv' }), stage = new Stage(pv, { still: true, muted: true }), pvInfo = h('p', { class: 'hint' });
  let textMode = false;
  const asText = h('textarea', { rows: 16, spellcheck: 'false', 'aria-label': 'All lyrics as text' }); asText.hidden = true;
  const showPv = debounce(() => {
    const i = ed.current(), draft = ed.get(), secs = VFSlides.songSections({ slides: draft }), sec = secs[i];
    if (!sec) { stage.render({ black: true, transition: { effect: 'cut', duration: 0 } }, false); return; }
    const slide = VFSlides.songSlides({ title: f.title.value, slides: [{ label: sec.label, text: sec.text }] }, ctx)[0];
    stage.render({ slide, transition: { effect: 'cut', duration: 0 } }, false);
    pvInfo.textContent = draft.length + ' slide(s). Headings are for you only and never appear on the screen.' + (sec.repeat ? ' This empty slide repeats the earlier "' + sec.label + '" text.' : '');
  }, 120);
  const ed = createSlideEditor({ kind: 'song', slides: raw.length ? raw : [{ label: 'Verse 1', text: '' }], onChange: showPv, onSelect: showPv });
  const addBtn = h('button', { text: 'Add slide \u25be', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); ContextMenu.show(r.left, r.bottom + 2, [...LABEL_PRESETS.map(p => ({ label: p, action: () => ed.add(p) })), 'sep', { label: 'Blank slide', action: () => ed.add('') }]); } });
  const modeBtn = h('button', { text: 'Edit as text', title: 'Paste or edit all the lyrics in one box. A line such as "Chorus" starts a labelled slide; a blank line starts the next slide.', onclick: () => {
    if (!textMode) { asText.value = VFSlides.sectionsToText(ed.get()); } else { ed.set(VFSlides.parseSections(asText.value)); showPv(); }
    textMode = !textMode; asText.hidden = !textMode; ed.el.hidden = !textMode ? false : true; addBtn.hidden = textMode; modeBtn.textContent = textMode ? 'Back to slides' : 'Edit as text'; modeBtn.classList.toggle('on', textMode);
  } });
  const save = () => {
    if (textMode) { ed.set(VFSlides.parseSections(asText.value)); }
    if (!f.title.value.trim()) { toast('Give the song a title.', 'err'); return; }
    const slides = ed.get().map(c => ({ label: c.label.trim(), text: c.text.replace(/\s+$/g, '') })).filter(c => c.label || c.text);
    Object.assign(base, { title: f.title.value.trim(), author: f.author.value, copyright: f.copyright.value, ccli: f.ccli.value, slides, lyrics: VFSlides.sectionsToText(slides), source: 'user' });
    modalOnClose = null; closeModal(); onSaved(base, isNew);
  };
  const body = h('div', { class: 'editor' },
    h('div', { class: 'left' },
      h('label', { class: 'f' }, 'Title', f.title), h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Author', f.author), h('label', { class: 'f' }, 'Copyright', f.copyright)), h('label', { class: 'f' }, 'CCLI song number', f.ccli),
      h('div', { class: 'row' }, addBtn, modeBtn, h('span', { class: 'hint', text: 'Ctrl+Enter adds a slide below.' })), ed.el, asText,
      h('div', { class: 'row' }, h('button', { class: 'primary', text: 'Save song', onclick: save }), h('button', { text: 'Cancel', onclick: closeModal }))),
    h('div', { class: 'right' }, h('b', { text: 'Preview of the selected slide' }), pv, pvInfo));
  modalOnClose = () => { stage.destroy(); modalOnClose = null; };
  openModal(isNew ? 'New song' : 'Song editor \u2013 ' + base.title, body, true); showPv();
}

/* ---------------------------------------------------------------- announcement editor */
function openAnnouncementEditor(ann, onSaved) {
  const isNew = !ann;
  const base = ann || { id: uid(), title: '', showTitles: true, slides: [] };
  VFSlides.annData(base);
  const title = h('input', { type: 'text', value: base.title || '', placeholder: 'Name of this set, e.g. Announcements 28 Dec', 'aria-label': 'Name of this announcement set' });
  const showT = h('input', { type: 'checkbox' }); showT.checked = base.showTitles !== false;
  const pv = h('div', { class: 'pv' }), stage = new Stage(pv, { still: true, muted: true }), pvInfo = h('p', { class: 'hint' });
  const showPv = debounce(() => {
    const draft = ed.get(), c = draft[ed.current()];
    if (!c) return;
    const slide = VFSlides.announcementSlides({ showTitles: showT.checked, slides: [c] }, ctx)[0];
    if (slide) stage.render({ slide, transition: { effect: 'cut', duration: 0 } }, false); else stage.render({ black: true, transition: { effect: 'cut', duration: 0 } }, false);
    pvInfo.textContent = draft.length + ' slide(s). Each slide is one announcement.';
  }, 120);
  const ed = createSlideEditor({ kind: 'ann', slides: base.slides.length ? base.slides : [{ title: '', text: '' }], onChange: showPv, onSelect: showPv });
  showT.onchange = showPv;
  const save = () => {
    const slides = ed.get().filter(c => c.title.trim() || c.text.trim()).map(c => ({ title: c.title.trim(), text: c.text.trim(), summary: c.summary || '', useSummary: !!c.useSummary && !!(c.summary || '').trim() }));
    if (!slides.length) { toast('Add at least one announcement.', 'err'); return; }
    Object.assign(base, { title: title.value.trim() || slides[0].title || 'Announcements', showTitles: showT.checked, slides });
    modalOnClose = null; closeModal(); onSaved(base, isNew);
  };
  const body = h('div', { class: 'editor' },
    h('div', { class: 'left' },
      h('label', { class: 'f' }, 'Set name', title), h('label', { class: 'chk' }, showT, 'Show each slide\u2019s title as a heading on the screen'),
      h('div', { class: 'row' }, h('button', { text: 'Add announcement', onclick: () => ed.add('') }), h('span', { class: 'hint', text: 'Long text is shortened to ' + S.settings.announcements.maxLines + ' lines automatically; you can edit the summary.' })), ed.el,
      h('div', { class: 'row' }, h('button', { class: 'primary', text: 'Save', onclick: save }), h('button', { text: 'Cancel', onclick: closeModal }))),
    h('div', { class: 'right' }, h('b', { text: 'Preview of the selected slide' }), pv, pvInfo));
  modalOnClose = () => { stage.destroy(); modalOnClose = null; };
  openModal(isNew ? 'New announcements' : 'Announcements \u2013 ' + (base.title || ''), body, true); showPv();
}
