/* Turn transcribed speech into Bible references and voice commands. Works in Node and the browser. */
(function (root, factory) {
  const deps = typeof require === 'function' && typeof module === 'object' ? { books: require('./books') } : { books: root.VF.books };
  if (typeof module === 'object' && module.exports) module.exports = factory(deps);
  else (root.VF = root.VF || {}).spoken = factory(deps);
})(typeof self !== 'undefined' ? self : this, function (deps) {
  const { matchBookAt } = deps.books;
  const UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
  const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const isNum = t => /^\d+$/.test(t || '');

  function tokenize(text) {
    return String(text || '').toLowerCase()
      .replace(/(\d)\s*[-\u2013\u2014]\s*(\d)/g, '$1 to $2')
      .replace(/(\d)\s*[:.]\s*(\d)/g, '$1 : $2')
      .replace(/\bthirty-?(one|two|three|four|five|six|seven|eight|nine)\b/g, 'thirty $1')
      .match(/\d+|[a-z]+|:/g) || [];
  }

  /** "one hundred nineteen" -> "119"; "three sixteen" stays two numbers (3, 16); "twenty three" -> "23". */
  function mergeNumbers(tokens) {
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t in UNITS || t in TENS) {
        let val = 0, j = i;
        if (UNITS[t] >= 1 && UNITS[t] <= 9 && tokens[i + 1] === 'hundred') {
          val = UNITS[t] * 100; j = i + 2;
          if (tokens[j] === 'and') j++;
          if (tokens[j] in TENS) { val += TENS[tokens[j]]; j++; if (UNITS[tokens[j]] >= 1 && UNITS[tokens[j]] <= 9) { val += UNITS[tokens[j]]; j++; } }
          else if (tokens[j] in UNITS && UNITS[tokens[j]] > 0) { val += UNITS[tokens[j]]; j++; }
        } else if (t in TENS) {
          val = TENS[t]; j = i + 1;
          if (UNITS[tokens[j]] >= 1 && UNITS[tokens[j]] <= 9) { val += UNITS[tokens[j]]; j++; }
        } else { val = UNITS[t]; j = i + 1; }
        out.push(String(val)); i = j - 1;
      } else out.push(t);
    }
    return out;
  }

  const RANGE = /^(to|through|thru|until|till)$/;
  /**
   * Find every spoken reference. bible (optional) validates chapter/verse numbers.
   * @returns {{book:number, chapter:number, vStart:number|null, vEnd:number|null, confidence:number, key:string}[]}
   */
  function detectReferences(text, bible) {
    const toks = mergeNumbers(tokenize(text)), out = [];
    for (let i = 0; i < toks.length; i++) {
      const m = matchBookAt(toks, i);
      if (!m) continue;
      let j = i + m.len, explicit = false;
      if (toks[j] === 'chapter' || toks[j] === 'chapters') { explicit = true; j++; }
      if (!isNum(toks[j])) continue;
      const chapter = +toks[j++];
      let vStart = null, vEnd = null;
      if (toks[j] === ':' || toks[j] === 'verse' || toks[j] === 'verses' || toks[j] === 'v') { explicit = true; j++; }
      if (isNum(toks[j])) {
        vStart = +toks[j++];
        if (RANGE.test(toks[j] || '') && isNum(toks[j + 1])) { vEnd = +toks[j + 1]; j += 2; }
      }
      let confidence = 0.5 + 0.2 + (vStart ? 0.15 : 0) + (explicit ? 0.1 : 0);
      let chap = chapter;
      if (bible && !vStart && bible.chapterCount(m.book.id) === 1 && chap > 1) { vStart = chap; chap = 1; confidence += 0.1; }  // "Jude 3"
      if (bible) {
        const n = bible.verseCount(m.book.id, chap);
        if (!n) continue;                                       // no such chapter: not a reference
        if (vStart && vStart > n) { vStart = null; vEnd = null; confidence -= 0.25; }
        else { if (vEnd && vEnd > n) vEnd = n; if (vEnd && vEnd <= vStart) vEnd = null; confidence += 0.05; }
      }
      out.push({ book: m.book.id, chapter: chap, vStart, vEnd, confidence: Math.min(0.99, confidence), key: `${m.book.id}.${chap}.${vStart || 0}.${vEnd || 0}` });
      i = j - 1;
    }
    return out;
  }

  /** "now look at verse 16" / "verses 16 to 18" after a chapter was announced. Returns {vStart,vEnd} or null. */
  function detectVerseFollowUp(text) {
    const toks = mergeNumbers(tokenize(text));
    for (let i = 0; i < toks.length - 1; i++) {
      if ((toks[i] === 'verse' || toks[i] === 'verses') && isNum(toks[i + 1])) {
        const vStart = +toks[i + 1];
        const vEnd = RANGE.test(toks[i + 2] || '') && isNum(toks[i + 3]) ? +toks[i + 3] : null;
        return { vStart, vEnd };
      }
    }
    return null;
  }

  const CMDS = [
    ['next', /^(next|next slide|next verse|advance|forward|continue)$/],
    ['prev', /^(previous|previous slide|previous verse|back|go back|last slide)$/],
    ['black', /^(black|black screen|go black|blank|blank screen)$/],
    ['clear', /^(clear|clear screen|clear the screen|hide|hide verse)$/],
    ['logo', /^(logo|show logo|show the logo)$/],
    ['refonly', /^(reference only|show reference|reference)$/],
    ['fullverse', /^(full verse|show verse|show the verse|full passage)$/]
  ];
  /**
   * Whole-utterance commands only (so "next" inside a sentence of the sermon is ignored).
   * versionIds: loaded Bible ids, e.g. ['KJV','ASV'].  wakeWord optional ("verse flow") - when set it is required.
   * Returns {cmd, arg?} or null.
   */
  function parseCommand(text, versionIds = [], wakeWord = '') {
    let s = String(text || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (wakeWord) {
      const w = wakeWord.toLowerCase().trim();
      if (!s.startsWith(w + ' ')) return null;
      s = s.slice(w.length).trim();
    }
    if (!s || s.split(' ').length > 6) return null;
    for (const [cmd, re] of CMDS) if (re.test(s)) return { cmd };
    const v = /^(?:switch to |change to |use |version )?([a-z]{2,6})$/.exec(s);
    if (v) { const id = versionIds.find(x => x.toLowerCase() === v[1]); if (id) return { cmd: 'version', arg: id }; }
    const g = /^(?:go to|open|show|display|load) (.+)$/.exec(s);
    if (g) { const refs = detectReferences(g[1]); if (refs.length) return { cmd: 'goto', arg: refs[0] }; }
    return null;
  }
  return { tokenize, mergeNumbers, detectReferences, detectVerseFollowUp, parseCommand };
});
