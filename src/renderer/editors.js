/* Slide editors: songs (a labelled heading per slide) and announcement sets (a titled slide per announcement). */
'use strict';

const DEFAULT_LABELS = ['Verse', 'Chorus', 'Pre-Chorus', 'Bridge', 'Tag', 'Intro', 'Interlude', 'Ending'];
/** the label choices: the ones in Settings (Song labels) */
const labelPresets = () => (S.settings && Array.isArray(S.settings.labels) && S.settings.labels.length ? S.settings.labels : DEFAULT_LABELS);
function ensureLabelList() {
  if (document.getElementById('labelOpts')) return;
  const dl = document.createElement('datalist'); dl.id = 'labelOpts';
  ['Verse 1', 'Verse 2', 'Verse 3', 'Verse 4', 'Chorus', 'Chorus [x2]', 'Bridge', 'Bridge [x2]', ...labelPresets()].forEach(v => { const o = document.createElement('option'); o.value = v; dl.append(o); });
  document.body.append(dl);
}

/* ---------------------------------------------------------------- label colours */
/** a highlight colour that is always the same for the same label name, so each label stands out */
function labelBg(name) {
  // FNV-1a, then a final mix so names that differ by one character still get clearly different colours
  let x = 2166136261; for (const ch of String(name).toLowerCase()) x = Math.imul(x ^ ch.charCodeAt(0), 16777619) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x85ebca6b) >>> 0; x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35) >>> 0; x ^= x >>> 16;
  return 'hsla(' + ((x >>> 0) % 360) + ', 70%, 55%, 0.5)';
}
/** the text box's lines with each label line marked in its own colour (drawn behind the transparent text box) */
function labelHighlightHTML(text) {
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let out = '', atBlockStart = true;
  text.split('\n').forEach(ln => {
    const t = ln.trim();
    if (!t) { atBlockStart = true; out += '\n'; return; }
    const sec = atBlockStart ? VFSlides.parseSections(t + '\nx')[0] : null;
    const isLabel = !!sec && sec.label === t;
    atBlockStart = false;
    out += isLabel ? '<mark style="background:' + labelBg(t) + '">' + esc(ln) + '</mark>\n' : esc(ln) + '\n';
  });
  return out + ' ';
}

/* ---------------------------------------------------------------- text formatting (every editor) */
const FONT_CHOICES = ['Arial', 'Calibri', 'Cambria', 'Century Gothic', 'Courier New', 'Garamond', 'Georgia', 'Helvetica', 'Impact', 'Palatino Linotype', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];
const ALIGN_CHOICES = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right'], ['justify', 'Justify']];
const LINE_CHOICES = [['', 'Theme spacing'], ['1', 'Single (1.0)'], ['1.2', '1.2'], ['1.5', '1.5'], ['2', 'Double (2.0)']];
/**
 * Formatting buttons for one slide. apply(patch) gets the change, e.g. {bold: true}; apply(null) clears the slide.
 * sync(fmt) shows the settings of the slide being edited.
 */
function fmtBar(apply) {
  let fmt = {};
  const tog = (text, title, key, style) => h('button', { type: 'button', class: 'fbtn', title, text, style: style || '', 'aria-pressed': 'false', onclick: () => apply({ [key]: !fmt[key] }) });
  const bBold = tog('B', 'Bold', 'bold', 'font-weight:700'), bIt = tog('I', 'Italic', 'italic', 'font-style:italic'),
    bU = tog('U', 'Underline', 'underline', 'text-decoration:underline'), bCaps = tog('AA', 'Capital letters', 'caps');
  const famSel = h('select', { class: 'fsel', title: 'Font', 'aria-label': 'Font', onchange: e => apply({ family: e.target.value || null }) },
    h('option', { value: '', text: 'Theme font' }), ...FONT_CHOICES.map(f => h('option', { value: f, text: f, style: "font-family:'" + f + "'" })));
  const alignBtns = ALIGN_CHOICES.map(([v, t]) => h('button', { type: 'button', class: 'fbtn', title: 'Paragraph alignment: ' + t.toLowerCase(), text: t, 'data-align': v, onclick: () => apply({ align: v }) }));
  const lineSel = h('select', { class: 'fsel narrow', title: 'Paragraph line spacing', 'aria-label': 'Line spacing', onchange: e => apply({ lh: e.target.value ? +e.target.value : null }) },
    ...LINE_CHOICES.map(([v, t]) => h('option', { value: v, text: t })));
  const stepSize = d => apply({ size: Math.max(-6, Math.min(6, (fmt.size || 0) + d)) });
  const smaller = h('button', { type: 'button', class: 'fbtn', title: 'Smaller text', 'aria-label': 'Smaller text', text: 'A\u2212', onclick: () => stepSize(-1) });
  const bigger = h('button', { type: 'button', class: 'fbtn', title: 'Bigger text', 'aria-label': 'Bigger text', text: 'A+', onclick: () => stepSize(1) });
  const clear = h('button', { type: 'button', class: 'fbtn', title: 'Remove the formatting from this slide', text: 'Clear', onclick: () => apply(null) });
  const el = h('div', { class: 'fmtbar', role: 'toolbar', 'aria-label': 'Text formatting' }, famSel, smaller, bigger, bBold, bIt, bU, bCaps, ...alignBtns, lineSel, clear);
  const toggles = [[bBold, 'bold'], [bIt, 'italic'], [bU, 'underline'], [bCaps, 'caps']];
  return {
    el,
    sync(f) {
      fmt = f || {};
      famSel.value = fmt.family || '';
      toggles.forEach(([b, k]) => { b.classList.toggle('on', !!fmt[k]); b.setAttribute('aria-pressed', String(!!fmt[k])); });
      alignBtns.forEach(b => b.classList.toggle('on', b.dataset.align === (fmt.align || '')));
      lineSel.value = fmt.lh ? String(fmt.lh) : '';
    }
  };
}

/**
 * Card list editor.  kind: 'song' (heading = label, never shown on screen) | 'ann' (heading = title of the announcement)
 * | 'scr' (heading = reference of a verse).  o.curIdx() returns the slide that formatting applies to (or undefined for the selected card).
 */
function createSlideEditor(o) {
  ensureLabelList();
  const kind = o.kind, host = h('div', { class: 'cards' });
  let cards = o.slides.map(s => Object.assign({ label: '', text: '', title: '', summary: '', useSummary: false }, s)), cur = 0;
  const heading = c => (kind === 'song' ? c.label : c.title);
  const color = c => (kind === 'song' ? VFSlides.labelColor(c.label || '') : kind === 'scr' ? '#8b1a1a' : '#9a5b13');
  const changed = i => { if (o.onChange) o.onChange(i); };
  const select = i => { cur = i; $$('.scard', host).forEach((el, k) => el.classList.toggle('cur', k === i)); fb.sync((cards[i] || {}).fmt); if (o.onSelect) o.onSelect(i); };
  const idxNow = () => { const r = o.curIdx ? o.curIdx() : undefined; return r === undefined ? cur : r; };
  const fb = fmtBar(patch => {
    const i = idxNow(), c = cards[i]; if (!c) return;
    c.fmt = patch === null ? {} : Object.assign({}, c.fmt || {}, patch);
    fb.sync(c.fmt); changed(i);
  });

  function move(i, d) { const j = i + d; if (j < 0 || j >= cards.length) return; [cards[i], cards[j]] = [cards[j], cards[i]]; draw(j); changed(j); }
  function remove(i) { if (cards.length > 1 || cards[0].text || heading(cards[0])) { cards.splice(i, 1); if (!cards.length) cards.push(blank()); draw(Math.min(i, cards.length - 1)); changed(cur); } }
  function splitAt(i, pos) {
    const c = cards[i]; if (!c) return;
    const before = c.text.slice(0, pos).replace(/\s+$/, ''), after = c.text.slice(pos).replace(/^\s*\n/, '');
    c.text = before;
    const nc = blank(); nc.text = after; if (c.fmt) nc.fmt = Object.assign({}, c.fmt);
    cards.splice(i + 1, 0, nc); draw(i + 1, true); changed(i + 1);
  }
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
      const head = h('input', { type: 'text', value: heading(c), placeholder: kind === 'song' ? 'Label (e.g. Verse 1, Chorus)' : kind === 'scr' ? 'Reference, e.g. John 3:16' : 'Title of this announcement', list: kind === 'song' ? 'labelOpts' : null, 'aria-label': kind === 'song' ? 'Slide label ' + (i + 1) : 'Title ' + (i + 1) });
      const bar = h('div', { class: 'sh', style: 'background:' + color(c) }, h('span', { class: 'no', text: i + 1 }), head,
        h('button', { title: 'Move up', 'aria-label': 'Move slide up', text: '\u25b2', onclick: () => move(i, -1) }), h('button', { title: 'Move down', 'aria-label': 'Move slide down', text: '\u25bc', onclick: () => move(i, 1) }),
        h('button', { title: 'Duplicate', 'aria-label': 'Duplicate slide', text: '\u29c9', onclick: () => dup(i) }), h('button', { title: 'Delete', 'aria-label': 'Delete slide', text: '\u2715', onclick: () => remove(i) }));
      const ta = h('textarea', { rows: 4, placeholder: kind === 'song' ? (c.label ? 'Leave empty to repeat the earlier "' + c.label.replace(/\s*[\[(].*$/, '') + '" slide' : 'Lyrics for this slide') : kind === 'scr' ? 'Scripture text' : 'Announcement text', 'aria-label': 'Text of slide ' + (i + 1) });
      ta.value = c.text;
      const card = h('div', { class: 'scard' + (i === cur ? ' cur' : '') }, bar, ta);
      head.oninput = () => { if (kind === 'song') c.label = head.value; else c.title = head.value; bar.style.background = color(c); changed(i); };
      ta.oninput = () => { c.text = ta.value; changed(i); };
      // Ctrl+Enter: the line(s) after the cursor move to a new slide (placing the cursor in a line splits there)
      ta.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); splitAt(i, ta.selectionStart); } };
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
    fb.sync((cards[cur] || {}).fmt);
  }
  draw(0);
  return {
    el: host, fmtBar: fb.el,
    get: () => cards.map(c => Object.assign({}, c)),
    set: arr => { cards = arr.map(s => Object.assign(blank(), s)); if (!cards.length) cards.push(blank()); draw(0); },
    current: () => cur, add: preset => add(kind === 'song' ? nextLabel(preset) : '', cards.length - 1), nextLabel, select,
    syncFmt: i => fb.sync((cards[i] || {}).fmt)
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
  const raw = isNew ? [{ label: 'Verse 1', text: '' }] : (song.slides ? song.slides.map(s => ({ label: s.label || '', text: s.text || '', fmt: s.fmt })) : VFSlides.parseSections(song.lyrics));
  const f = {
    title: h('input', { type: 'text', value: base.title, 'aria-label': 'Song title' }), author: h('input', { type: 'text', value: base.author || '' }),
    copyright: h('input', { type: 'text', value: base.copyright || '' }), ccli: h('input', { type: 'text', value: base.ccli || '' })
  };
  const pv = h('div', { class: 'pv' }), stage = new Stage(pv, { still: true, muted: true }), pvInfo = h('p', { class: 'hint' });
  let textMode = false;
  const asText = h('textarea', { class: 'tatext', rows: 16, spellcheck: 'false', 'aria-label': 'All lyrics as text' });
  const taHl = h('div', { class: 'tahl', 'aria-hidden': 'true' });
  const taWrap = h('div', { class: 'tawrap' }, taHl, asText); taWrap.hidden = true;
  const paintHl = () => { taHl.innerHTML = labelHighlightHTML(asText.value); taHl.scrollTop = asText.scrollTop; };
  asText.onscroll = () => { taHl.scrollTop = asText.scrollTop; };
  asText.onkeydown = e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {   // Ctrl+Enter: the lines after the cursor start a new slide
      e.preventDefault(); const pos = asText.selectionStart;
      asText.value = asText.value.slice(0, pos).replace(/\s+$/, '') + '\n\n' + asText.value.slice(asText.selectionEnd).replace(/^\s*\n/, '');
      asText.setSelectionRange(pos + 2, pos + 2); drawLabels(); showPv(); paintHl();
    }
  };
  const textIdx = () => (asText.value.slice(0, asText.selectionStart).match(/\n[ \t]*\n+/g) || []).length;
  /** the lyrics box as slides; keeps each slide's formatting by position */
  const textDraft = () => { const old = ed.get(); return VFSlides.parseSections(asText.value).map((s, i) => (old[i] && old[i].fmt ? Object.assign(s, { fmt: old[i].fmt }) : s)); };
  const syncFromText = () => ed.set(textDraft());
  const showPv = debounce(() => {
    const draft = textMode ? textDraft() : ed.get(), i = textMode ? textIdx() : ed.current();
    const secs = VFSlides.songSections({ slides: draft }), sec = secs[i];
    if (!sec) { stage.render({ black: true, transition: { effect: 'cut', duration: 0 } }, false); return; }
    const slide = VFSlides.songSlides({ title: f.title.value, slides: [{ label: sec.label, text: sec.text, fmt: sec.fmt }] }, ctx)[0];
    stage.render({ slide, transition: { effect: 'cut', duration: 0 } }, false);
    pvInfo.textContent = draft.length + ' slide(s). Headings are for you only and never appear on the screen.' + (sec.repeat ? ' This empty slide repeats the earlier "' + sec.label + '" text.' : '');
  }, 120);
  const ed = createSlideEditor({ kind: 'song', slides: raw.length ? raw : [{ label: 'Verse 1', text: '' }], onChange: showPv, onSelect: showPv,
    curIdx: () => (textMode ? (syncFromText(), textIdx()) : undefined) });
  const addBtn = h('button', { text: 'Add slide \u25be', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); ContextMenu.show(r.left, r.bottom + 2, [...labelPresets().map(p => ({ label: p, action: () => ed.add(p) })), 'sep', { label: 'Blank slide', action: () => ed.add('') }]); } });

  // Labels: the text box shows each slide's label as its own line; the list beside it shows which slides have one
  const blockStarts = () => { const st = [0], re = /\n[ \t]*\n+/g; let m; while ((m = re.exec(asText.value))) st.push(m.index + m[0].length); return st; };
  const labelsBox = h('div', { class: 'labelbox', 'aria-label': 'Slides and their labels' });
  const drawLabels = () => {
    const blocks = VFSlides.parseSections(asText.value);
    labelsBox.replaceChildren(...blocks.map((b, i) => h('button', { type: 'button', class: 'lbl' + (b.label ? '' : ' none'), title: 'Jump to this slide', style: b.label ? 'background:' + labelBg(b.label) : '', onclick: () => jumpTo(i) },
      h('b', { text: String(i + 1) }), h('span', { text: b.label || '(no label)' }))));
  };
  const jumpTo = i => {
    const at = blockStarts()[Math.min(i, blockStarts().length - 1)] || 0;
    asText.focus(); asText.setSelectionRange(at, at);
    asText.scrollTop = Math.max(0, (asText.value.slice(0, at).split('\n').length - 2) * 20);
    ed.syncFmt(i);
  };
  const nextLabelFor = preset => {
    if (preset !== 'Verse') return preset;
    return 'Verse ' + (VFSlides.parseSections(asText.value).filter(b => VFSlides.labelType(b.label) === 'verse').length + 1);
  };
  const insertLabel = label => {
    const pos = asText.selectionStart, before = asText.value.slice(0, pos), after = asText.value.slice(asText.selectionEnd);
    const atStart = before === '' || /\n[ \t]*\n+$/.test(before);
    const ins = (atStart ? '' : '\n\n') + label + '\n';
    asText.value = before + ins + after;
    const at = before.length + ins.length; asText.setSelectionRange(at, at); asText.focus();
    drawLabels(); showPv();
  };
  const labelBtn = h('button', { text: 'Insert label \u25be', title: 'Put a label such as Verse, Chorus or Bridge at the cursor', onclick: e => {
    const r = e.currentTarget.getBoundingClientRect();
    ContextMenu.show(r.left, r.bottom + 2, [...labelPresets().map(p => ({ label: p, action: () => insertLabel(nextLabelFor(p)) }))]);
  } });

  const setMode = on => {
    if (on === textMode) return;
    if (on) asText.value = VFSlides.sectionsToText(ed.get());   // slides -> text
    else ed.set(textDraft());                                    // text -> slides
    textMode = on;
    taWrap.hidden = !on; ed.el.hidden = on; addBtn.hidden = on; labelBtn.hidden = !on; labelsBox.hidden = !on; paintHl();
    modeBtn.classList.toggle('on', on); modeBtn.setAttribute('aria-pressed', String(on));
    drawLabels(); showPv();
  };
  const modeBtn = h('button', { text: 'Edit as text', title: 'Edit all the lyrics in one box. A line such as "Chorus" starts a labelled slide; a blank line starts the next slide. Click again to edit the slides one by one.', onclick: () => setMode(!textMode) });
  asText.oninput = debounce(() => { drawLabels(); showPv(); paintHl(); }, 150);
  asText.onclick = asText.onkeyup = () => ed.syncFmt(textIdx());

  // Author, copyright and CCLI number are optional: hidden until asked for
  const details = h('div', { class: 'details' }, h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Author', f.author), h('label', { class: 'f' }, 'Copyright', f.copyright)), h('label', { class: 'f' }, 'CCLI song number', f.ccli));
  details.hidden = true;
  const hasDetails = !!(base.author || base.copyright || base.ccli);
  const showDetails = h('input', { type: 'checkbox', onchange: () => { details.hidden = !showDetails.checked; } });
  const detailsToggle = h('label', { class: 'chk' }, showDetails, 'Show author, copyright and CCLI song number' + (hasDetails ? ' (this song has details)' : ''));

  const save = () => {
    if (textMode) ed.set(textDraft());
    if (!f.title.value.trim()) { toast('Give the song a title.', 'err'); return; }
    const slides = ed.get().map(c => { const o = { label: c.label.trim(), text: c.text.replace(/\s+$/g, '') }; if (c.fmt && Object.keys(c.fmt).length) o.fmt = c.fmt; return o; }).filter(c => c.label || c.text);
    Object.assign(base, { title: f.title.value.trim(), author: f.author.value, copyright: f.copyright.value, ccli: f.ccli.value, slides, lyrics: VFSlides.sectionsToText(slides), source: 'user' });
    modalOnClose = null; closeModal(); onSaved(base, isNew);
  };
  const body = h('div', { class: 'editor' },
    h('div', { class: 'left' },
      h('label', { class: 'f' }, 'Title', f.title), detailsToggle, details,
      h('div', { class: 'row' }, modeBtn, addBtn, labelBtn, h('span', { class: 'hint', text: 'Ctrl+Enter splits the slide at the cursor.' })),
      ed.fmtBar, ed.el, taWrap, labelsBox,
      h('div', { class: 'row' }, h('button', { class: 'primary', text: 'Save', onclick: save }), h('button', { text: 'Cancel', onclick: closeModal }))),
    h('div', { class: 'right' }, h('b', { text: 'Preview of the selected slide' }), pv, pvInfo));
  modalOnClose = () => { stage.destroy(); modalOnClose = null; };
  openModal(isNew ? 'New song' : 'Song editor \u2013 ' + base.title, body, true);
  setMode(true);   // Edit as text is the default
  showPv();
}

/* ---------------------------------------------------------------- scripture editor (a scripture in the schedule) */
/** the verses of one scripture item, editable like a song. Saved on the item (item.custom); "Bible text again" removes the edits. */
function openScriptureEditor(item, onSaved) {
  const raw = item.custom && item.custom.length ? item.custom.map(c => Object.assign({}, c))
    : VFSlides.buildItem(item, ctx).map(s => ({ title: s.label || '', text: s.text || '', verseNum: s.verseNum || null }));
  const pv = h('div', { class: 'pv' }), stage = new Stage(pv, { still: true, muted: true }), pvInfo = h('p', { class: 'hint' });
  const showPv = debounce(() => {
    const c = ed.get()[ed.current()]; if (!c) return;
    const slide = VFSlides.buildItem(Object.assign({}, item, { custom: [c] }), ctx)[0];
    if (slide) stage.render({ slide, transition: { effect: 'cut', duration: 0 } }, false);
    pvInfo.textContent = ed.get().length + ' verse card(s). Long verses are split again automatically to fit the screen.';
  }, 120);
  const ed = createSlideEditor({ kind: 'scr', slides: raw.length ? raw : [{ title: '', text: '' }], onChange: showPv, onSelect: showPv });
  const save = () => {
    const cards = ed.get().filter(c => (c.text || '').trim());
    if (!cards.length) { toast('Keep at least one verse.', 'err'); return; }
    item.custom = cards.map(c => { const o = { title: (c.title || '').trim(), text: c.text.trim(), verseNum: c.verseNum || null }; if (c.fmt && Object.keys(c.fmt).length) o.fmt = c.fmt; return o; });
    modalOnClose = null; closeModal(); onSaved(item);
  };
  const reset = () => {
    if (!confirm('Use the Bible text for this passage again? Your edits to it are removed.')) return;
    delete item.custom; modalOnClose = null; closeModal(); onSaved(item);
  };
  const body = h('div', { class: 'editor' },
    h('div', { class: 'left' },
      h('label', { class: 'f' }, 'Passage', h('input', { type: 'text', value: item.title || '', readonly: true, 'aria-label': 'Passage' })),
      h('div', { class: 'hint', text: 'Edit the verses that go on the screen. Each card is one slide; long verses are still split to fit.' }),
      ed.fmtBar, ed.el,
      h('div', { class: 'row' }, h('button', { class: 'primary', text: 'Save', onclick: save }), h('button', { text: 'Cancel', onclick: closeModal }), h('button', { text: 'Use Bible text again', onclick: reset }))),
    h('div', { class: 'right' }, h('b', { text: 'Preview of the selected slide' }), pv, pvInfo));
  modalOnClose = () => { stage.destroy(); modalOnClose = null; };
  openModal('Scripture \u2013 ' + (item.title || ''), body, true);
  showPv();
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
    const slides = ed.get().filter(c => c.title.trim() || c.text.trim()).map(c => { const o = { title: c.title.trim(), text: c.text.trim(), summary: c.summary || '', useSummary: !!c.useSummary && !!(c.summary || '').trim() }; if (c.fmt && Object.keys(c.fmt).length) o.fmt = c.fmt; return o; });
    if (!slides.length) { toast('Add at least one announcement.', 'err'); return; }
    Object.assign(base, { title: title.value.trim() || slides[0].title || 'Announcements', showTitles: showT.checked, slides });
    modalOnClose = null; closeModal(); onSaved(base, isNew);
  };
  const body = h('div', { class: 'editor' },
    h('div', { class: 'left' },
      h('label', { class: 'f' }, 'Set name', title), h('label', { class: 'chk' }, showT, 'Show each slide\u2019s title as a heading on the screen'),
      h('div', { class: 'row' }, h('button', { text: 'Add announcement', onclick: () => ed.add('') }), h('span', { class: 'hint', text: 'Long text is shortened to ' + S.settings.announcements.maxLines + ' lines automatically; you can edit the summary.' })), ed.fmtBar, ed.el,
      h('div', { class: 'row' }, h('button', { class: 'primary', text: 'Save', onclick: save }), h('button', { text: 'Cancel', onclick: closeModal }))),
    h('div', { class: 'right' }, h('b', { text: 'Preview of the selected slide' }), pv, pvInfo));
  modalOnClose = () => { stage.destroy(); modalOnClose = null; };
  openModal(isNew ? 'New announcements' : 'Announcements \u2013 ' + (base.title || ''), body, true); showPv();
}