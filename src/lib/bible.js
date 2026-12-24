/* Bible text container + typed reference parsing/formatting. Works in Node and the browser. */
(function (root, factory) {
  const deps = typeof require === 'function' && typeof module === 'object' ? { books: require('./books') } : { books: root.VF.books };
  if (typeof module === 'object' && module.exports) module.exports = factory(deps);
  else (root.VF = root.VF || {}).bible = factory(deps);
})(typeof self !== 'undefined' ? self : this, function (deps) {
  const { BOOKS, findBook } = deps.books;
  const DASH = '\u2013';

  class Bible {
    /** data = { id, name, lang, license, chapters: [book][chapter][verse] -> text } */
    constructor(data) { Object.assign(this, { id: data.id, name: data.name, lang: data.lang || 'en', license: data.license || '' }); this.chapters = data.chapters; }
    chapterCount(b) { return (this.chapters[b] || []).length; }
    verseCount(b, c) { const ch = (this.chapters[b] || [])[c - 1]; return ch ? ch.length : 0; }
    verse(b, c, v) { const ch = (this.chapters[b] || [])[c - 1]; return ch ? ch[v - 1] || '' : ''; }
    /** ref = {book (id), chapter, vStart, vEnd}; null vStart = whole chapter. Returns [{ch, v, text}] */
    passage(ref) {
      const n = this.verseCount(ref.book, ref.chapter);
      if (!n) return [];
      const a = ref.vStart || 1, z = Math.min(ref.vEnd || (ref.vStart ? ref.vStart : n), n);
      const out = [];
      for (let v = a; v <= z; v++) out.push({ ch: ref.chapter, v, text: this.verse(ref.book, ref.chapter, v) });
      return out;
    }
    isValid(ref) { return !!ref && !!this.verseCount(ref.book, ref.chapter) && (!ref.vStart || ref.vStart <= this.verseCount(ref.book, ref.chapter)); }
  }

  /** "John 3:16-18" style label. */
  function formatRef(ref, versionId) {
    const b = BOOKS[ref.book].name;
    let s = `${b} ${ref.chapter}`;
    if (ref.vStart) s += `:${ref.vStart}` + (ref.vEnd && ref.vEnd !== ref.vStart ? `${DASH}${ref.vEnd}` : '');
    return versionId ? `${s} (${versionId})` : s;
  }

  /** Typed lookup: "Jn 3:16-18", "1 cor 13", "ps 23 1 6", "Rom 8.28". Returns ref or null. */
  function parseRef(text) {
    const toks = String(text || '').toLowerCase().match(/\d+|[a-z]+|[:\-\u2013\u2014]/g);
    if (!toks) return null;
    let i = 0, name = [];
    if (/^\d+$/.test(toks[0]) && toks.length > 1 && /^[a-z]/.test(toks[1])) { name.push(toks[0]); i = 1; }
    else if (/^(first|second|third|i|ii|iii)$/.test(toks[0]) && toks[1] && /^[a-z]/.test(toks[1])) { name.push(toks[0]); i = 1; }
    while (i < toks.length && /^[a-z]+$/.test(toks[i]) && !/^(chapter|verse|verses|v|vs)$/.test(toks[i])) name.push(toks[i++]);
    const book = findBook(name.join(' '));
    if (!book) return null;
    const rest = toks.slice(i).filter(t => !/^(chapter|verse|verses|v|vs)$/.test(t));
    const nums = [], seps = [];
    for (const t of rest) { if (/^\d+$/.test(t)) nums.push(+t); else seps.push(nums.length + t); }
    if (!nums.length) return { book: book.id, chapter: 1, vStart: null, vEnd: null, bookOnly: true };
    const ref = { book: book.id, chapter: nums[0], vStart: null, vEnd: null };
    if (nums.length >= 2) ref.vStart = nums[1];
    if (nums.length >= 3) ref.vEnd = nums[2];
    if (nums.length === 2 && seps.some(s => /^2[-\u2013\u2014]$/.test(s))) ref.vEnd = null;
    return ref;
  }
  return { Bible, formatRef, parseRef, DASH };
});
