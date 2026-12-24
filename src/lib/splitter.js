/*
 * Grammar-aware slide splitting.
 * When text does not fit at the minimum font size it is broken over several slides.
 * Breaks are placed ONLY after a comma, full stop, colon or semicolon (configurable) or at the end of a verse.
 * A break between words in the middle of a clause is used only when no delimiter exists in the run that fits.
 * An optimiser (dynamic programming) picks the break set so slides are evenly filled and no slide ends on a stub like "yea,".
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.VF = root.VF || {}).splitter = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const CLOSERS = /["'\u201d\u2019)\]}\u00bb]+$/;
  const DEFAULT_DELIMS = ',.:;';

  function endsWithDelimiter(word, delims) {
    const w = word.replace(CLOSERS, '');
    return w.length > 0 && delims.includes(w[w.length - 1]);
  }

  /**
   * @param {{text:string, verse?:number}[]} words  words in order (verse = verse number the word belongs to)
   * @param {(text:string)=>boolean} fits          true when the text fits on one slide at the minimum font size
   * @returns {{words:object[], text:string, fallback:boolean}[]}
   */
  function splitWords(words, fits, opts = {}) {
    const delims = opts.delims || DEFAULT_DELIMS;
    const n = words.length;
    if (!n) return [];
    const join = (s, e) => words.slice(s, e).map(w => w.text).join(' ');
    if (fits(join(0, n))) return [{ words, text: join(0, n), fallback: false }];

    const clean = i => endsWithDelimiter(words[i].text, delims) || i === n - 1 || words[i + 1].verse !== words[i].verse;
    // prefix sums of characters, for fill estimates
    const pre = [0];
    words.forEach((w, i) => pre.push(pre[i] + w.text.length + 1));
    const len = (s, e) => pre[e] - pre[s];

    // maxEnd[s] = furthest exclusive end such that words[s..end) fits (two pointers; fits is monotonic)
    const maxEnd = new Array(n);
    let e = 1;
    for (let s = 0; s < n; s++) {
      if (e < s + 1) e = s + 1;
      while (e < n && fits(join(s, e + 1))) e++;
      maxEnd[s] = e;
    }
    const cap = Math.max.apply(null, maxEnd.map((m, s) => len(s, m)));

    const W_SLIDE = 1, W_FILL = 1, W_LASTFILL = 0.5, W_MIDCLAUSE = 3;
    const dp = new Array(n + 1).fill(Infinity), from = new Array(n + 1).fill(-1);
    dp[0] = 0;
    for (let s = 0; s < n; s++) {
      if (dp[s] === Infinity) continue;
      for (let end = s + 1; end <= maxEnd[s]; end++) {
        const fill = Math.min(1, len(s, end) / cap), last = end === n;
        let cost = W_SLIDE + (last ? W_LASTFILL : W_FILL) * (1 - fill) * (1 - fill);
        if (!last && !clean(end - 1)) cost += W_MIDCLAUSE;
        if (dp[s] + cost < dp[end]) { dp[end] = dp[s] + cost; from[end] = s; }
      }
    }
    const cuts = [];
    for (let k = n; k > 0; k = from[k]) cuts.unshift([from[k], k]);
    return cuts.map(([s, end]) => ({
      words: words.slice(s, end), text: join(s, end),
      fallback: end < n && !clean(end - 1)
    }));
  }

  /** Convenience for plain text. */
  function splitText(text, fits, opts) {
    const words = String(text).split(/\s+/).filter(Boolean).map(t => ({ text: t, verse: 0 }));
    return splitWords(words, fits, opts);
  }
  return { splitWords, splitText, endsWithDelimiter, DEFAULT_DELIMS };
});
