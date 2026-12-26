/* Turns library items (songs, scripture, announcements, media, timers) into slides ready to display. */
(function (root) {
  const { layoutSlide, fitsAtMin } = root.VFStage;
  const { splitWords } = root.VF.splitter;
  const { formatRef } = root.VF.bible;
  const clone = o => JSON.parse(JSON.stringify(o));

  function template(ctx, themeKey, bgOverride) {
    const t = ctx.settings.themes[themeKey];
    return {
      kind: 'text', type: themeKey, text: '', ref: null, font: clone(t.font), margins: clone(t.margins),
      bg: bgOverride ? Object.assign({ loop: true, muted: true }, clone(bgOverride)) : Object.assign({ loop: true, muted: true, motion: null }, clone(t.bg)),
      refStyle: { size: (t.ref && t.ref.size) || 44, color: (t.ref && t.ref.color) || '#f2d98b', position: ctx.settings.scripture.refPosition || 'bottom' }
    };
  }

  /** per-slide formatting from the editors: font, bold, italic, underline, capitals, alignment, line spacing */
  function applyFmt(s, fmt) {
    if (!fmt) return s;
    const f = s.font;
    if (fmt.family) f.family = fmt.family;
    if (fmt.bold) f.weight = 700;
    if (fmt.italic) f.italic = true;
    if (fmt.underline) f.underline = true;
    if (fmt.caps) f.caps = true;
    if (fmt.align) f.align = fmt.align;
    if (fmt.lh) f.lineHeight = fmt.lh;
    if (fmt.size) f.scale = Math.pow(1.1, fmt.size);   // each step is 10% bigger (+) or smaller (-)
    return s;
  }

  /* ---------------------------------------------------------------- song sections and labels */
  const WORDS = 'verse|chorus|pre[- ]?chorus|bridge|tag|intro|outro|ending|refrain|interlude|instrumental|coda|vamp|turnaround|slide|hook|rap|ad[- ]?lib';
  /** the label pattern: the built-in words plus the labels the user added in Settings */
  const buildLabelRe = extra => {
    const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[ -]+/g, '[ -]?');
    const words = [WORDS].concat((extra || []).filter(Boolean).map(esc)).join('|');
    return new RegExp('^(?:(?:' + words + ')\\s*\\d{0,2}[a-z]?|(?:v|c|b|pc)\\d{1,2})\\s*(?:\\[[^\\]]{0,12}\\]|\\(\\s*x?\\d{1,2}\\s*x?\\s*\\))?\\s*:?$', 'i');
  };
  let LABEL_RE = buildLabelRe([]);
  const setCustomLabels = list => { LABEL_RE = buildLabelRe(list); };
  const isLabel = line => line.length <= 28 && LABEL_RE.test(line.trim());

  /** "Label\nlines\n\nLabel\nlines" -> [{label, text}]. A block that is only a label (e.g. "CHORUS [x2]") has empty text. */
  function parseSections(text) {
    return String(text || '').replace(/\r/g, '').split(/\n[ \t]*\n+/).map(b => b.trim()).filter(Boolean).map(b => {
      const lines = b.split('\n');
      if (isLabel(lines[0])) return { label: lines[0].trim().replace(/:$/, ''), text: lines.slice(1).join('\n').trim() };
      return { label: '', text: b };
    });
  }
  const sectionsToText = secs => secs.map(s => (s.label ? s.label + '\n' : '') + s.text).join('\n\n');
  const baseLabel = l => String(l || '').replace(/\s*[\[(].*$/, '').replace(/\s+\d+$/, '').trim().toLowerCase();
  /** an empty "Chorus [x2]" slide repeats the most recent slide with the same label */
  function resolveRepeats(secs) {
    const out = secs.map(s => Object.assign({}, s));
    out.forEach((s, i) => {
      if (s.text || !s.label) return;
      const b = baseLabel(s.label);
      for (let k = i - 1; k >= 0; k--) if (out[k].text && baseLabel(out[k].label) === b) { s.text = out[k].text; s.repeat = true; break; }
    });
    return out;
  }
  const songSections = song => resolveRepeats(song.slides ? song.slides.map(s => ({ label: s.label || '', text: s.text || '', fmt: s.fmt })) : parseSections(song.lyrics));

  function labelType(label) {
    const l = String(label || '').toLowerCase();
    if (/pre[- ]?chorus|^pc\d/.test(l)) return 'pre';
    if (/chorus|refrain|^c\d/.test(l)) return 'chorus';
    if (/verse|^v\d/.test(l)) return 'verse';
    if (/bridge|^b\d/.test(l)) return 'bridge';
    if (/tag|ending|outro|coda/.test(l)) return 'tag';
    if (/intro|interlude|instrumental|turnaround|vamp/.test(l)) return 'intro';
    return 'other';
  }
  const LABEL_COLORS = { verse: '#2f55e0', chorus: '#9b3466', pre: '#1f7a80', bridge: '#7a1f8a', tag: '#5b6270', intro: '#5b6270', other: '#4a5568' };
  /** colour of the heading bar for a slide or a label (editor and preview only: never shown on the output) */
  function labelColor(slideOrLabel) {
    if (typeof slideOrLabel === 'string') return LABEL_COLORS[labelType(slideOrLabel)];
    const s = slideOrLabel;
    if (s.type === 'scripture') return '#8b1a1a';
    if (s.type === 'announcement') return '#9a5b13';
    if (s.type === 'song') return LABEL_COLORS[s.labelType || labelType(s.label)];
    return '#3b4a5a';
  }

  function songSlides(song, ctx, bg) {
    const out = [];
    songSections(song).forEach(sec => {
      const queue = [sec.text];
      while (queue.length) {                                         // a block with too many lines for one slide is halved at a line break
        const text = queue.shift(), s = template(ctx, 'song', bg);
        s.text = text; s.label = sec.label; s.labelType = labelType(sec.label); s.title = song.title;   // label is for the operator only
        applyFmt(s, sec.fmt);
        layoutSlide(s);
        const lines = text.split('\n');
        if (s.overflow && lines.length > 1) { const h = Math.ceil(lines.length / 2); queue.unshift(lines.slice(0, h).join('\n'), lines.slice(h).join('\n')); continue; }
        out.push(s);
      }
    });
    if (!out.length) { const s = template(ctx, 'song', bg); s.text = song.title; s.label = 'Title'; layoutSlide(s); out.push(s); }
    return out;
  }

  /* ---------------------------------------------------------------- scripture */
  /** scripture the editor has changed (item.custom): each card is a slide, split only where it does not fit */
  function customScriptureSlides(item, ctx, bg) {
    const cfg = ctx.settings.scripture, b = ctx.bible(item.version);
    const base = { ref: cfg.showReference === false ? null : formatRef(item.ref, item.version), refPlain: formatRef(item.ref),
      versionName: b ? b.name : item.version, versionId: item.version };
    const mk = (text, c, num) => { const s = template(ctx, 'scripture', bg); Object.assign(s, base, { text, verseNum: num || null, label: c.title || formatRef(item.ref) }); return applyFmt(s, c.fmt); };
    const out = [];
    item.custom.forEach(c => {
      const probe = mk('', c, null); if (probe.ref) probe.ref = 'X';
      const words = String(c.text || '').split(/\s+/).filter(Boolean).map(t => ({ text: t }));
      const chunks = splitWords(words, t => fitsAtMin(t, probe), { delims: cfg.delimiters });
      const group = chunks.map((ch, i) => mk(ch.text, c, i === 0 ? c.verseNum : null));
      group.forEach(layoutSlide);
      const size = Math.min.apply(null, group.map(s => s.fontSize)); group.forEach(s => { s.fontSize = size; });
      out.push(...group);
    });
    return out;
  }
  /** a chapter reference (no verse): one slide with the reference, e.g. "Matthew 4" */
  function chapterSlides(item, ctx, bg) {
    const b = ctx.bible(item.version), ref = formatRef(item.ref), name = b ? b.name : item.version;
    const s = template(ctx, 'scripture', bg);
    Object.assign(s, { text: ref, refPlain: ref, verseNum: null, label: ref, ref: name + ' (' + item.version + ')', versionName: name, versionId: item.version, refOnly: true });
    return [layoutSlide(s)];
  }
  function scriptureSlides(item, ctx, bg) {
    // Reference only: one slide with the reference (a range such as Genesis 1:1-10, or the chapter), not one per verse
    if (!item.ref || !item.ref.vStart || ctx.settings.scripture.refOnly) return chapterSlides(item, ctx, bg);
    if (item.custom && item.custom.length) return customScriptureSlides(item, ctx, bg);
    const bible = ctx.bible(item.version), cfg = ctx.settings.scripture;
    if (!bible) return [Object.assign(template(ctx, 'scripture', bg), { text: `Bible "${item.version}" is not loaded.`, label: 'Missing' })];
    const r = item.ref, verses = bible.passage(r), delims = cfg.delimiters, out = [];
    const mk = (text, v1, v2, verseNum, midClause) => {
      const s = template(ctx, 'scripture', bg);
      const plain = formatRef({ book: r.book, chapter: r.chapter, vStart: v1, vEnd: v2 });
      Object.assign(s, { text, ref: cfg.showReference === false ? null : formatRef({ book: r.book, chapter: r.chapter, vStart: v1, vEnd: v2 }, bible.id), refPlain: plain, versionName: bible.name, versionId: bible.id, label: formatRef({ book: r.book, chapter: r.chapter, vStart: v1, vEnd: v2 }, bible.id), verseNum: verseNum || null, midClause: !!midClause });
      return s;
    };
    if (cfg.breakOnVerse !== false) {
      // one slide per verse; a verse too long for one slide is split only after , . : ; (never mid-clause unless unavoidable)
      verses.forEach(v => {
        const num = cfg.verseNumbers ? v.v : null, probe = mk('', v.v, v.v, num); probe.ref = probe.ref || null;
        if (cfg.showReference !== false) probe.ref = 'X';
        const words = v.text.split(/\s+/).filter(Boolean).map(t => ({ text: t, verse: v.v }));
        const chunks = splitWords(words, t => fitsAtMin(t, probe), { delims });
        const group = chunks.map((c, i) => mk(c.text, v.v, v.v, i === 0 ? num : null, c.fallback));
        group.forEach(layoutSlide);
        const size = Math.min.apply(null, group.map(s => s.fontSize)); group.forEach(s => { s.fontSize = size; });   // chunks of one verse share a size
        out.push(...group);
      });
      return out;
    }
    // "Break on new verse" off: pack verses together, still splitting at delimiters
    const tmpl = mk('X', r.vStart || 1, r.vEnd, null); if (cfg.showReference !== false) tmpl.ref = 'X';
    const showNums = cfg.verseNumbers && verses.length > 1, words = [];
    verses.forEach(v => { if (showNums) words.push({ text: String(v.v), verse: v.v }); v.text.split(/\s+/).filter(Boolean).forEach(w => words.push({ text: w, verse: v.v })); });
    const chunks = splitWords(words, t => fitsAtMin(t, tmpl), { delims });
    const slides = chunks.map(c => { const vs = c.words.map(w => w.verse); return mk(c.text, Math.min.apply(null, vs), Math.max.apply(null, vs), null, c.fallback); });
    slides.forEach(layoutSlide);
    const size = Math.min.apply(null, slides.map(s => s.fontSize)); slides.forEach(s => { s.fontSize = size; });
    return slides;
  }
  /** "Reference only" view of a scripture slide: the reference becomes the headline, the version name the caption. */
  function referenceOnly(s) {
    const c = clone(s);
    c.text = s.refPlain; c.verseNum = null; c.ref = s.versionName ? s.versionName + ' (' + s.versionId + ')' : null; c.refOnly = true;
    c.font.size = Math.min(150, Math.round(s.font.size * 1.7)); c.font.minSize = 40; c.fontSize = 0;
    return c;
  }

  /* ---------------------------------------------------------------- announcements (a set of titled slides) */
  /** normalises old single-text announcements into {title, showTitles, slides:[{title,text,summary,useSummary}]} */
  function annData(a) {
    if (a.slides) return a;
    a.slides = [{ title: a.title || '', text: a.text || '', summary: a.summary || '', useSummary: !!a.useSummary }];
    a.showTitles = a.showTitles !== false; delete a.text; delete a.summary; delete a.useSummary;
    return a;
  }
  function announcementSlides(a, ctx, bg) {
    annData(a);
    const out = [];
    a.slides.forEach(card => {
      const text = (card.useSummary && card.summary ? card.summary : card.text || '').trim();
      if (!text && !card.title) return;
      const tmpl = template(ctx, 'announcement', bg); tmpl.ref = a.showTitles !== false && card.title ? 'X' : null; applyFmt(tmpl, card.fmt);
      const words = text.split(/\s+/).filter(Boolean).map(w => ({ text: w, verse: 0 }));
      const chunks = words.length ? splitWords(words, t => fitsAtMin(t, tmpl), { delims: ',.:;!?' }) : [{ text: '' }];
      chunks.forEach(c => {
        const s = template(ctx, 'announcement', bg);
        Object.assign(s, { text: c.text, ref: a.showTitles !== false && card.title ? card.title : null, label: card.title || 'Announcement', title: card.title });
        s.refStyle.position = 'top'; s.refStyle.color = '#f2d98b'; s.refStyle.size = 56;
        applyFmt(s, card.fmt);
        out.push(layoutSlide(s));
      });
    });
    return out;
  }

  /* ---------------------------------------------------------------- media + timers */
  function mediaSlide(m, ctx) {
    const bg = { kind: m.type === 'video' ? 'video' : 'image', value: m.path, fit: m.type === 'video' || !ctx.settings.kenBurns ? 'contain' : 'cover', motion: m.type === 'image' && ctx.settings.kenBurns && !(m.view && m.view.mode === 'zoom') ? 'kenburns' : null, loop: false, muted: false, view: m.view || null };
    return { kind: 'media', type: 'media', text: '', label: m.name || m.path.split(/[\\/]/).pop(), bg };
  }
  function countdownSlide(item, ctx, bg) {
    const s = template(ctx, 'announcement', bg);
    Object.assign(s, { kind: 'countdown', text: item.label || '', label: item.title, seconds: Math.round((item.minutes || 5) * 60), fontSize: 280, dir: item.dir === 'up' ? 'up' : 'down', message: null });
    s.font.align = 'center'; return applyFmt(s, item.fmt);
  }

  function buildItem(item, ctx) {
    const bg = item.bg || null;
    switch (item.type) {
      case 'song': { const s = ctx.songs.find(x => x.id === item.songId); return s ? songSlides(s, ctx, bg) : []; }
      case 'scripture': return scriptureSlides(item, ctx, bg);
      case 'announcement': { const a = ctx.announcements.find(x => x.id === item.annId); return a ? announcementSlides(a, ctx, bg) : []; }
      case 'media': return [mediaSlide(item.media, ctx)];
      case 'countdown': return [countdownSlide(item, ctx, bg)];
      default: return [];
    }
  }
  /** final, display-ready copy of a slide for the current global toggles */
  function resolve(slide, ctx) {
    if (!slide) return null;
    if (slide.kind === 'countdown') { const c = clone(slide); if (slide.dir === 'up') c.start = slide.start || Date.now(); else c.end = slide.end || Date.now() + slide.seconds * 1000; return c; }
    if (slide.kind !== 'text') return slide;
    if (slide.type === 'scripture' && ctx.settings.scripture.refOnly && slide.refPlain) return layoutSlide(referenceOnly(slide));
    return slide;
  }
  root.VFSlides = {
    buildItem, songSlides, scriptureSlides, announcementSlides, resolve, template, applyFmt,
    parseSections, sectionsToText, songSections, labelType, labelColor, isLabel, setCustomLabels, annData,
    parseLyrics: parseSections                      // kept for older callers
  };
})(self);