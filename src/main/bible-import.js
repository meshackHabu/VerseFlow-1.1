/* Import Bibles from open formats into the compact chapters[book][chapter][verse] layout. */
const { BOOKS, findBook } = require('../lib/books');

const empty = () => BOOKS.map(() => []);
function put(ch, b, c, v, text) {
  if (b < 0 || b > 65 || !c || !v) return;
  const bk = ch[b]; while (bk.length < c) bk.push([]);
  const cc = bk[c - 1]; while (cc.length < v) cc.push('');
  cc[v - 1] = String(text).replace(/\s+/g, ' ').trim();
}
const decode = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d));

function fromJSON(o) {
  if (o && Array.isArray(o.chapters) && o.chapters.length === 66) return o.chapters;                       // our own format
  const books = Array.isArray(o) ? o : (o.books || []);
  if (books.length !== 66) throw new Error('Expected 66 books in the JSON file.');
  return books.map(b => (b.chapters || []).map(c => Array.isArray(c) ? c : (c.verses || []).map(v => v.text)));   // thiagobodruk / scrollmapper layouts
}
function fromCSV(text) {
  const ch = empty(), sep = text.indexOf('\t') >= 0 && text.indexOf('\t') < text.indexOf('\n') ? '\t' : ',';
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = sep === '\t' ? line.split('\t') : /^"?([^",]+)"?,\s*(\d+)\s*,\s*(\d+)\s*,\s*"?(.*?)"?$/.exec(line);
    let book, c, v, t;
    if (sep === '\t') { [book, c, v] = m; t = m.slice(3).join('\t'); } else if (m) { [, book, c, v, t] = m; } else continue;
    const b = /^\d+$/.test(book) ? +book - 1 : (findBook(book) || { id: -1 }).id;
    put(ch, b, +c, +v, t.replace(/""/g, '"'));
  }
  return ch;
}
function fromZefania(xml) {
  const ch = empty(); let b = -1;
  const re = /<BIBLEBOOK\b[^>]*?bnumber="(\d+)"[^>]*>|<CHAPTER\b[^>]*?cnumber="(\d+)"[^>]*>|<VERS\b[^>]*?vnumber="(\d+)"[^>]*>([\s\S]*?)<\/VERS>/gi;
  let m, c = 0;
  while ((m = re.exec(xml))) { if (m[1]) b = +m[1] - 1; else if (m[2]) c = +m[2]; else put(ch, b, c, +m[3], decode(m[4])); }
  return ch;
}
function fromOSIS(xml) {
  const ch = empty(), re = /<verse\b[^>]*?osisID="([^"]+)"[^>]*?(?:\/>|>([\s\S]*?)<\/verse>)/gi;
  let m;
  while ((m = re.exec(xml))) {
    const p = /^([1-3]?[A-Za-z]+)\.(\d+)\.(\d+)/.exec(m[1].split(' ')[0]);
    if (!p || m[2] === undefined) continue;
    const bk = findBook(p[1].replace(/^(\d)/, '$1 ')) || findBook(p[1]);
    if (bk) put(ch, bk.id, +p[2], +p[3], decode(m[2]));
  }
  return ch;
}
function parse(fileName, text) {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  let chapters;
  if (ext === 'json') chapters = fromJSON(JSON.parse(text.replace(/^\uFEFF/, '')));
  else if (ext === 'csv' || ext === 'tsv' || ext === 'txt') chapters = fromCSV(text);
  else if (ext === 'xml' || ext === 'osis') chapters = /<VERS\b/i.test(text) ? fromZefania(text) : fromOSIS(text);
  else throw new Error('Unsupported Bible file type: .' + ext + ' (use JSON, CSV/TSV, Zefania XML or OSIS XML).');
  const verses = chapters.reduce((n, b) => n + b.reduce((m, c) => m + c.length, 0), 0);
  if (verses < 5000) throw new Error(`Only ${verses} verses were found: this does not look like a full Bible file.`);
  return { chapters, verses };
}
module.exports = { parse };
