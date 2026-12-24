/* Minimal RTF -> plain text converter (enough for EasyWorship lyric blobs). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.VF = root.VF || {}).rtf = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const CP1252 = { 0x80: '\u20ac', 0x82: '\u201a', 0x83: '\u0192', 0x84: '\u201e', 0x85: '\u2026', 0x86: '\u2020', 0x87: '\u2021', 0x88: '\u02c6', 0x89: '\u2030', 0x8a: '\u0160', 0x8b: '\u2039', 0x8c: '\u0152', 0x8e: '\u017d', 0x91: '\u2018', 0x92: '\u2019', 0x93: '\u201c', 0x94: '\u201d', 0x95: '\u2022', 0x96: '\u2013', 0x97: '\u2014', 0x98: '\u02dc', 0x99: '\u2122', 0x9a: '\u0161', 0x9b: '\u203a', 0x9c: '\u0153', 0x9e: '\u017e', 0x9f: '\u0178' };
  const SKIP_DEST = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'generator', 'listtable', 'listoverridetable', 'rsidtbl', 'expandedcolortbl', 'themedata', 'datastore', 'latentstyles', 'fldinst', 'object', 'filetbl', 'revtbl', 'xmlnstbl', 'colorschememapping']);
  const SYMBOLS = { emdash: '\u2014', endash: '\u2013', lquote: '\u2018', rquote: '\u2019', ldblquote: '\u201c', rdblquote: '\u201d', bullet: '\u2022', tab: '\t', emspace: ' ', enspace: ' ' };

  function rtfToText(src) {
    src = String(src == null ? '' : src);
    if (!/^\s*\{\\rtf/.test(src)) return src.replace(/\r\n?/g, '\n');
    let out = '', i = 0, skipping = false, uc = 1;
    const stack = [], n = src.length;
    while (i < n) {
      const c = src[i];
      if (c === '{') { stack.push([skipping, uc]); i++; if (src[i] === '\\' && src[i + 1] === '*') skipping = true; continue; }
      if (c === '}') { const s = stack.pop(); if (s) { skipping = s[0]; uc = s[1]; } i++; continue; }
      if (c === '\\') {
        const d = src[i + 1];
        if (d === '\\' || d === '{' || d === '}') { if (!skipping) out += d; i += 2; continue; }
        if (d === "'") { const code = parseInt(src.substr(i + 2, 2), 16); if (!skipping && !isNaN(code)) out += CP1252[code] || String.fromCharCode(code); i += 4; continue; }
        if (d === '~') { if (!skipping) out += '\u00a0'; i += 2; continue; }
        if (d === '-' || d === '_' || d === '*' || d === '|' || d === ':') { i += 2; continue; }
        const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(src.slice(i, i + 40));
        if (!m) { i++; continue; }
        i += m[0].length;
        const w = m[1], p = m[2] !== undefined ? parseInt(m[2], 10) : null;
        if (SKIP_DEST.has(w)) { skipping = true; continue; }
        if (skipping) continue;
        if (w === 'par' || w === 'line' || w === 'sect' || w === 'page') out += '\n';
        else if (w === 'u' && p !== null) { out += String.fromCharCode(p < 0 ? p + 65536 : p); let k = uc; while (k-- > 0 && i < n) { if (src[i] === '\\' && src[i + 1] === "'") i += 4; else i++; } }
        else if (w === 'uc' && p !== null) uc = p;
        else if (SYMBOLS[w]) out += SYMBOLS[w];
        continue;
      }
      if (c === '\r' || c === '\n') { i++; continue; }
      if (!skipping) out += c;
      i++;
    }
    return out.replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  return { rtfToText };
});
