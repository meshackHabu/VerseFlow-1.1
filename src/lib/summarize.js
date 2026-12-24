/*
 * Offline announcement summariser.
 * Goal: a long announcement becomes a short summary that fits on N display lines (default 2),
 * keeping the facts a congregation needs: what, when, where, and what to do.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.VF = root.VF || {}).summarize = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const STOP = new Set('a an the and or but of to in on at for with by from as is are was were be been it its that this these those i you he she we they me him her us them my your his our their not no so if then than do does did have has had will would shall should can could may might into'.split(' '));
  const WHEN = /\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|tomorrow|tonight|today|(?:this|next) (?:week|sunday|saturday|friday|month)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? \d{1,2}(?:st|nd|rd|th)?|\d{1,2}(?:st|nd|rd|th)? (?:of )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*|\d{1,2}(?::\d{2})? ?(?:am|pm|a\.m\.|p\.m\.)|\d{1,2}:\d{2})\b/gi;
  const WHERE = /\b(?:at|in|venue:|location:|@) ((?:the )?[A-Z][\w'’-]*(?: [A-Z][\w'’-]*){0,4}|(?:the )?(?:church|main auditorium|fellowship hall|hall|sanctuary|parking lot|premises)\b[\w ]{0,20})/;
  const FILLER = [
    /\b(?:we|i) (?:would|will) like to (?:remind|inform|announce|invite|notify)(?: (?:everyone|you|all|the congregation|the brethren))?(?: that| of)?\s*/gi,
    /\bplease (?:note|be reminded|be informed|take note) that\s*/gi, /\bkindly\s+/gi, /\bdear (?:brethren|beloved|church|members|friends|brothers and sisters)[,!]?\s*/gi,
    /\ball are (?:cordially |warmly )?invited to\s*/gi, /\b(?:the )?(?:pastor|leadership|management|committee) (?:has|have) (?:asked|requested) (?:me )?to (?:announce|inform you) that\s*/gi,
    /\s*\([^)]*\)/g, /\bgod bless you( all)?[.!]?/gi, /\bthank you(?: all)?(?: for (?:your )?(?:continued )?(?:support|prayers|cooperation))?[.!]?/gi
  ];

  function wrapLines(text, cpl) {
    let lines = 0, cur = 0;
    for (const para of String(text).split('\n')) {
      lines++; cur = 0;
      for (const w of para.split(/\s+/).filter(Boolean)) {
        if (cur && cur + 1 + w.length > cpl) { lines++; cur = w.length; } else cur += (cur ? 1 : 0) + w.length;
      }
    }
    return lines;
  }
  const cleanup = s => s.replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/^[\s,;:.\-–—]+/, '').trim();
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const sentences = t => t.replace(/\r/g, '').split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(Boolean);

  function compress(s) { let o = s; for (const re of FILLER) o = o.replace(re, ' '); return cap(cleanup(o)); }

  function score(sents) {
    const freq = new Map();
    sents.forEach(s => (s.toLowerCase().match(/[a-z']+/g) || []).forEach(w => { if (!STOP.has(w) && w.length > 2) freq.set(w, (freq.get(w) || 0) + 1); }));
    return sents.map((s, i) => {
      const ws = (s.toLowerCase().match(/[a-z']+/g) || []).filter(w => !STOP.has(w) && w.length > 2);
      let sc = ws.reduce((a, w) => a + freq.get(w), 0) / Math.sqrt(ws.length || 1);
      if (i === 0) sc += 1.5;
      if (s.match(WHEN)) sc += 2.5;
      if (WHERE.test(s)) sc += 1;
      if (/\b(join us|come|register|bring|contact|call|rsvp|sign up|deadline|free|everyone)\b/i.test(s)) sc += 0.8;
      if (/\b(thank|god bless|appreciate|as you know|we believe)\b/i.test(s)) sc -= 2;
      return sc;
    });
  }

  /** what / when / where extracted for the tightest budgets */
  function keyFacts(text) {
    // WHEN: neighbouring date/time matches are merged into one span ("Friday 5th January to Sunday 7th January")
    const spans = []; let m; const re = new RegExp(WHEN.source, 'gi');
    while ((m = re.exec(text))) {
      const last = spans[spans.length - 1];
      if (last && m.index - last.end <= 12 && !/[.!?]\s/.test(text.slice(last.end, m.index))) last.end = m.index + m[0].length;
      else spans.push({ start: m.index, end: m.index + m[0].length });
    }
    const pieces = spans.map(sp => text.slice(sp.start, sp.end).replace(/^from /i, '').trim());
    const timeRe = /\d{1,2}(?::\d{2})? ?(?:am|pm|a\.m\.|p\.m\.)|\d{1,2}:\d{2}/i;
    const dayPart = pieces.find(p => !timeRe.test(p) || p.length > 8), timePart = pieces.find(p => timeRe.test(p) && p !== dayPart);
    const when = [dayPart, timePart].filter(Boolean).join(', ');
    const wm = WHERE.exec(text);
    // WHAT: the subject of the first sentence, up to its verb ("The annual Youth Retreat will hold ..." -> "The annual Youth Retreat")
    const first = compress(sentences(text)[0] || '');
    const subj = first.split(/\b(?:will|shall|is|are|was|holds?|takes? place|begins?|starts?|commences?|has|have|comes?|invites?|needs?|requires?)\b/i)[0].trim();
    let what = subj.split(' ').length >= 2 ? subj : first;
    what = cleanup(what.replace(new RegExp(WHEN.source, 'gi'), '').split(/[,;:]| - | \u2013 | \u2014 /)[0]).replace(/\b(?:at|on|in|by|from|every|the)$/i, '').trim();
    return { what: what.split(' ').slice(0, 8).join(' '), when, where: wm ? wm[1].trim() : '' };
  }

  /**
   * @param {string} text
   * @param {{maxLines?:number, cpl?:number, measureLines?:(t:string)=>number}} o
   *   measureLines: exact line counter from the renderer; cpl: characters-per-line estimate otherwise
   */
  function summarize(text, o = {}) {
    const maxLines = o.maxLines || 2, cpl = o.cpl || 58;
    const lines = o.measureLines || (t => wrapLines(t, cpl));
    const original = String(text || '').trim();
    if (!original || lines(original) <= maxLines) return { summary: original, changed: false };
    const sents = sentences(original), sc = score(sents);
    const order = sents.map((s, i) => i).sort((a, b) => sc[b] - sc[a]);
    // 1) best whole sentences (compressed) that fit
    let chosen = [];
    for (const i of order) {
      if (sc[i] < 0 || compress(sents[i]).split(' ').length < 4) continue;      // thanks / blessings / fragments
      const trial = chosen.concat(i).sort((a, b) => a - b).map(k => compress(sents[k])).filter(Boolean).join(' ');
      if (lines(trial) <= maxLines) chosen.push(i);
    }
    if (chosen.length) return { summary: chosen.sort((a, b) => a - b).map(k => compress(sents[k])).join(' '), changed: true };
    // 2) nothing fits whole: compose what / when / where
    const f = keyFacts(original);
    const forms = [
      [f.what, f.when, f.where && 'at ' + f.where], [f.what, f.when], [f.what, f.where && 'at ' + f.where], [f.what]
    ];
    for (const parts of forms) {
      const p = parts.filter(Boolean);
      if (!p.length) continue;
      const s = cap(p[0]) + (p.length > 1 ? ' \u2014 ' + p.slice(1).join(', ') : '') + '.';
      if (lines(s) <= maxLines) return { summary: s, changed: true };
    }
    // 3) last resort: trim at a word boundary
    const words = compress(sents[order[0]]).split(' ');
    while (words.length > 3 && lines(words.join(' ') + '\u2026') > maxLines) words.pop();
    return { summary: words.join(' ').replace(/[,;:]$/, '') + '\u2026', changed: true };
  }
  const needsSummary = (text, o = {}) => (o.measureLines || (t => wrapLines(t, o.cpl || 58)))(String(text || '').trim()) > (o.maxLines || 2);
  return { summarize, needsSummary, wrapLines, keyFacts };
});
