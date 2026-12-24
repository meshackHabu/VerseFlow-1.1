/*
 * Matching of transcribed speech against known text:
 *   Follower     - follows a song / passage slide by slide while it is being sung or read
 *   PhraseIndex  - finds which verse or which song slide a spoken phrase belongs to
 * Pure logic, no audio and no DOM: unit-testable with simulated transcripts.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.VF = root.VF || {}).matcher = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SKIP = new Set(['oh', 'ooh', 'ah', 'whoa', 'yeah', 'uh', 'um', 'mm', 'hmm', 'la', 'na']);
  const STOP = new Set(['a', 'an', 'the', 'and', 'of', 'to', 'in', 'is', 'it', 'that', 'for', 'on', 'with', 'as', 'at', 'by']);

  function stem(w) {
    w = w.replace(/['\u2019]/g, '');
    if (w.length <= 3) return w;
    if (/(eth|est|ing)$/.test(w) && w.length > 5) return w.slice(0, -3);
    if (/(ed|es)$/.test(w) && w.length > 4) return w.slice(0, -2);
    if (/s$/.test(w) && !/ss$/.test(w)) return w.slice(0, -1);
    return w;
  }
  /** lowercase word stems; interjections ("oh", "yeah") are dropped because ASR often drops them too */
  function toks(text) {
    return (String(text || '').toLowerCase().match(/[a-z0-9]+(?:['\u2019][a-z]+)?/g) || []).filter(w => !SKIP.has(w)).map(stem);
  }
  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  /** equal after stemming, or one/two typos for longer words (ASR mishearings) */
  function same(a, b) {
    if (a === b) return true;
    if (a.length < 5 || b.length < 5) return false;
    return lev(a, b, a.length >= 8 ? 2 : 1) <= (a.length >= 8 ? 2 : 1);
  }
  /** Ordered fuzzy longest-common-subsequence. Returns matched index pairs [[bufIdx, slideIdx], ...]. */
  function lcsPairs(buf, slide) {
    const n = buf.length, m = slide.length;
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
      dp[i][j] = same(buf[i - 1], slide[j - 1]) ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    const pairs = [];
    for (let i = n, j = m; i > 0 && j > 0;) {
      if (same(buf[i - 1], slide[j - 1]) && dp[i][j] === dp[i - 1][j - 1] + 1) { pairs.unshift([i - 1, j - 1]); i--; j--; }
      else if (dp[i - 1][j] >= dp[i][j - 1]) i--; else j--;
    }
    return pairs;
  }

  /* ------------------------------------------------------------------ Follower */
  class Follower {
    /**
     * @param {string[]} slideTexts text of each slide in order
     * @param {object} o {index, endCover (share of last line heard before advancing), nextCover, jumpCover, minWords}
     */
    constructor(slideTexts, o = {}) {
      this.o = Object.assign({ endCover: 0.7, nextCover: 0.5, jumpCover: 0.8, minWords: 3 }, o);
      this.slides = slideTexts.map(t => {
        const lines = String(t).split('\n').map(toks).filter(l => l.length);
        const tokens = [].concat(...lines);
        return { tokens, lastStart: tokens.length - (lines.length ? lines[lines.length - 1].length : 0) };
      });
      this.index = o.index || 0;
      this.buf = [];
    }
    /** call whenever the operator moves the slide manually, so old speech is not counted against the new slide */
    setIndex(i) { this.index = i; this.buf = []; }
    _cover(i) {
      const s = this.slides[i];
      if (!s || s.tokens.length < 2) return null;
      const window = this.buf.slice(-(s.tokens.length * 2 + 4));
      const offset = this.buf.length - window.length;
      const pairs = lcsPairs(window, s.tokens);
      const lastLineLen = s.tokens.length - s.lastStart;
      const inLast = pairs.filter(p => p[1] >= s.lastStart).length;
      return {
        cover: pairs.length / s.tokens.length, lastLine: lastLineLen ? inLast / lastLineLen : 0,
        matched: pairs.length, lastBuf: pairs.length ? offset + pairs[pairs.length - 1][0] : -1, inLast
      };
    }
    _move(i, reason, cutAfter) {
      this.index = i;
      this.buf = cutAfter >= 0 ? this.buf.slice(cutAfter + 1) : [];
      return { index: i, reason };
    }
    /** feed newly transcribed words; returns {index, reason} when the slide should change */
    feed(text) {
      const t = toks(text);
      if (!t.length) return null;
      this.buf = this.buf.concat(t).slice(-48);
      let moved = null;
      for (let guard = 0; guard < 3; guard++) { const r = this._step(); if (!r) break; moved = r; }
      return moved;
    }
    _step() {
      const o = this.o, n = this.slides.length, cur = this._cover(this.index);
      if (cur && this.index < n - 1 && cur.lastLine >= o.endCover && cur.inLast >= Math.min(o.minWords, 2) && cur.cover >= 0.5)
        return this._move(this.index + 1, 'finished-slide', cur.lastBuf);
      for (let k = 1; k <= 2 && this.index + k < n; k++) {
        const c = this._cover(this.index + k);
        if (c && c.matched >= o.minWords && c.cover >= o.nextCover && (!cur || c.cover > cur.cover))
          return this._move(this.index + k, 'next-started', c.lastBuf);
      }
      let best = null;
      for (let i = 0; i < n; i++) {
        if (i === this.index) continue;
        const c = this._cover(i);
        if (!c || c.matched < o.minWords + 1 || c.cover < o.jumpCover) continue;
        const dist = i > this.index ? i - this.index : 1000 + this.index - i;     // prefer the nearest slide ahead
        if (!best || c.cover > best.c.cover + 0.05 || (Math.abs(c.cover - best.c.cover) <= 0.05 && dist < best.dist)) best = { i, c, dist };
      }
      if (best && (!cur || best.c.cover > cur.cover + 0.2)) return this._move(best.i, 'jump', best.c.lastBuf);
      return null;
    }
  }

  /* --------------------------------------------------------------- PhraseIndex */
  class PhraseIndex {
    constructor() { this.docs = []; this.inv = new Map(); this.ready = false; }
    add(text, meta) {
      const all = toks(text), id = this.docs.length;
      const content = all.filter(w => !STOP.has(w));
      const bigrams = new Set();
      for (let i = 0; i < all.length - 1; i++) bigrams.add(all[i] + ' ' + all[i + 1]);
      this.docs.push({ meta, all, content: new Set(content), bigrams });
      for (const w of new Set(content)) { let l = this.inv.get(w); if (!l) this.inv.set(w, l = []); l.push(id); }
      this.ready = false;
    }
    _finish() {
      const N = this.docs.length || 1;
      this.idf = new Map();
      for (const [w, l] of this.inv) this.idf.set(w, Math.log(1 + N / l.length));
      this.maxPost = Math.max(50, N * 0.02);   // words more common than this never create candidates, but still count towards the score
      this.ready = true;
    }
    /** Score one spoken window. Returns [{meta, score}] best first (score 0..1: share of the spoken words found in order-aware context). */
    search(text, minContent = 4) {
      if (!this.ready) this._finish();
      const all = toks(text), q = Array.from(new Set(all.filter(w => !STOP.has(w))));
      if (q.length < minContent) return [];
      const qBi = []; for (let i = 0; i < all.length - 1; i++) qBi.push(all[i] + ' ' + all[i + 1]);
      const qIdf = q.reduce((s, w) => s + (this.idf.get(w) || 1.5), 0);
      const cand = new Map();
      for (const w of q) { const l = this.inv.get(w); if (!l || l.length > this.maxPost) continue; for (const id of l) cand.set(id, (cand.get(id) || 0) + 1); }
      const out = [];
      for (const [id, rare] of cand) {
        const d = this.docs[id];
        let m = 0; for (const w of q) if (d.content.has(w)) m += this.idf.get(w) || 1.5;
        let bg = 0; for (const b of qBi) if (d.bigrams.has(b)) bg++;
        const score = 0.6 * (m / qIdf) + 0.4 * (qBi.length ? bg / qBi.length : 0);
        if (score >= 0.3 && rare >= 1) out.push({ meta: d.meta, score });
      }
      out.sort((a, b) => b.score - a.score);
      return out.slice(0, 3);
    }
    /** best match across several window sizes over the tail of a word buffer */
    searchTail(words, sizes = [7, 10, 14], minContent = 4) {
      let best = null;
      for (const n of sizes) {
        if (words.length < Math.min(n, 5)) continue;
        const res = this.search(words.slice(-n).join(' '), minContent);
        if (!res.length) continue;
        let conf = res[0].score;
        if (res[1] && res[1].score > conf * 0.92 && JSON.stringify(res[1].meta.key) !== JSON.stringify(res[0].meta.key)) conf *= 0.8;   // ambiguous
        if (!best || conf > best.confidence) best = { meta: res[0].meta, confidence: conf, window: n };
      }
      return best;
    }
  }
  return { Follower, PhraseIndex, toks, stem, same, lcsPairs };
});
