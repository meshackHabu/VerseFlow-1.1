/* API.Bible client (fetch on demand). Text is returned to the caller and is not written to disk. */

const BASE = 'https://rest.api.bible/v1';
/** USFM book codes used by API.Bible, in the order of VerseFlow's 66 books */
const USFM = ['GEN', 'EXO', 'LEV', 'NUM', 'DEU', 'JOS', 'JDG', 'RUT', '1SA', '2SA', '1KI', '2KI', '1CH', '2CH', 'EZR', 'NEH', 'EST', 'JOB', 'PSA', 'PRO', 'ECC', 'SNG', 'ISA', 'JER', 'LAM', 'EZK', 'DAN', 'HOS', 'JOL', 'AMO', 'OBA', 'JON', 'MIC', 'NAM', 'HAB', 'ZEP', 'HAG', 'ZEC', 'MAL',
  'MAT', 'MRK', 'LUK', 'JHN', 'ACT', 'ROM', '1CO', '2CO', 'GAL', 'EPH', 'PHP', 'COL', '1TH', '2TH', '1TI', '2TI', 'TIT', 'PHM', 'HEB', 'JAS', '1PE', '2PE', '1JN', '2JN', '3JN', 'JUD', 'REV'];
const fs = require('fs'), path = require('path');
const PLANS = { starter: 5000, pro: 150000 };   // calls a month, per plan
const MONTHLY_LIMIT = 5000, SAFETY = 4900;     // used when the plan is not known; stop a little early

const chapterId = (b, c) => USFM[b] + '.' + c;

/**
 * Splits the text of one chapter into its verses. API.Bible marks verse numbers either as HTML
 * (<span data-number="3" ...>) or as plain numbers. The verse numbers are read in order (1, 2, 3 ...),
 * so a number inside a verse's text is not mistaken for a verse number.
 */
function parseChapter(raw) {
  let s = String(raw || '')
    .replace(/<[^>]*data-number="(\d+)"[^>]*>[\s\S]*?<\/[^>]+>/g, ' \u0001$1\u0002 ')   // verse-number spans
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
  const verses = [];
  let expected = 1, cur = null;
  for (const tok of s.split(/\s+/).filter(Boolean)) {
    const m = /^\u0001(\d+)\u0002$/.exec(tok) || /^\[?(\d{1,3})\]?$/.exec(tok);
    if (m && +m[1] === expected) { if (cur !== null) verses.push(cur.replace(/\s+/g, ' ').trim()); cur = ''; expected++; continue; }
    if (cur !== null) cur += (cur ? ' ' : '') + tok;   // text before verse 1 (headings) is ignored
  }
  if (cur !== null) verses.push(cur.replace(/\s+/g, ' ').trim());
  return verses;
}

/** the message a person needs when a request fails */
function explain(status, body) {
  // what API.Bible said, so the reason is visible (its message is usually short)
  let said = '';
  try { const j = JSON.parse(body); said = String(j.message || j.error || '').trim(); } catch (e) { said = String(body || '').replace(/\s+/g, ' ').trim().slice(0, 160); }
  const detail = said ? ' API.Bible said: "' + said + '".' : '';
  if (status === 401 || (status === 403 && /key|unauthori|forbidden|invalid/i.test(said)))
    return 'API.Bible did not accept the API key. Copy the whole key again from api.bible (no spaces) and check that it is active.' + detail;
  if (status === 403 && /plan|licen|subscri|not (included|available|authori)/i.test(said))
    return 'This Bible is not included in your API.Bible plan.' + detail;
  if (status === 403)
    return 'API.Bible refused the request (403).' + detail + ' If the key is correct, this Bible may not be on your plan.';
  if (status === 404) return 'API.Bible could not find that Bible or chapter.' + detail;
  if (status === 429) return 'API.Bible is limiting requests right now. Wait a minute and try again.';
  return 'API.Bible returned an error (' + status + ').' + detail;
}

/** one request; the call counter in `usage` is checked and increased. fetchFn can be replaced in tests. */
async function request(key, urlPath, usage, fetchFn = fetch) {
  if (!key) throw new Error('Enter your API.Bible key in Settings first.');
  const cap = usage.limit ? usage.limit - 100 : SAFETY;   // stop a little before the plan's monthly limit
  if (usage.calls >= cap) throw new Error('The monthly limit of API.Bible calls is almost reached (' + usage.calls + ' of ' + (usage.limit || MONTHLY_LIMIT) + '). It resets next month.');
  usage.calls++;
  let res;
  try { res = await fetchFn(BASE + urlPath, { headers: { 'api-key': key, accept: 'application/json' } }); }
  catch (e) { throw new Error('Could not reach API.Bible. Check the internet connection, firewall or proxy. (' + e.message + ')'); }
  const text = await res.text();
  if (!res.ok) throw new Error(explain(res.status, text));
  try { return JSON.parse(text); } catch (e) { throw new Error('API.Bible sent a response that could not be read.'); }
}

/** the Bibles on the key's plan: [{id, name, abbreviation, language, copyright}] */
async function listBibles(key, usage, fetchFn) {
  const j = await request(key, '/bibles?include-full-details=true', usage, fetchFn);
  return (j.data || []).map(b => ({ id: b.id, name: b.name, abbreviation: b.abbreviation || '', language: (b.language && (b.language.name || b.language.id)) || '', copyright: b.copyright || '' }));
}

/** one chapter's verses from API.Bible: one call per chapter */
async function fetchChapter(key, bibleId, b, c, usage, fetchFn) {
  const q = '?content-type=text&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=true';
  const j = await request(key, '/bibles/' + encodeURIComponent(bibleId) + '/chapters/' + chapterId(b, c) + q, usage, fetchFn);
  const verses = parseChapter(j.data && j.data.content);
  if (!verses.length) throw new Error('API.Bible sent no verses for ' + chapterId(b, c) + '.');
  return verses;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
/** one chapter; waits and tries again when API.Bible asks it to slow down */
async function fetchChapterPatient(key, bibleId, b, c, usage, fetchFn) {
  for (let attempt = 0; ; attempt++) {
    try { return await fetchChapter(key, bibleId, b, c, usage, fetchFn); }
    catch (e) {
      if (attempt >= 4 || !/limiting requests/.test(e.message)) throw e;
      await sleep(2000 * Math.pow(2, attempt));
    }
  }
}
const safeName = id => String(id).replace(/[^A-Za-z0-9_.-]/g, '_');

/**
 * Downloads a whole Bible and keeps it on this computer, in VerseFlow's Bible format (userData/bibles/<id>.json).
 * One call per chapter, shown as progress. A download that stops (cancelled, the monthly limit, no connection)
 * is kept as a .partial file and continues from the same chapter next time.
 * shape = the KJV layout (66 books, chapters, verses) used to check each chapter's verse count.
 */
async function downloadBible({ key, bibleId, meta, dir, shape, usage, fetchFn, onProgress, isCancelled, pace = 150 }) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, safeName(bibleId) + '.json'), partFile = path.join(dir, safeName(bibleId) + '.partial.json');
  const total = shape.reduce((a, bk) => a + bk.length, 0);
  let chapters = shape.map(bk => bk.map(() => null)), done = 0;
  try { const p = JSON.parse(fs.readFileSync(partFile, 'utf8')); if (p.id === bibleId && Array.isArray(p.chapters)) chapters = p.chapters; } catch (e) { /* no earlier attempt */ }
  for (const bk of chapters) for (const ch of bk) if (ch !== null) done++;
  const save = () => fs.writeFileSync(partFile, JSON.stringify({ id: bibleId, chapters }));
  onProgress(done, total);
  try {
    for (let b = 0; b < shape.length; b++) for (let c = 0; c < shape[b].length; c++) {
      if (chapters[b][c] !== null) continue;
      if (isCancelled && isCancelled()) throw new Error('The download was stopped. Press Download again to continue from where it stopped.');
      chapters[b][c] = await fetchChapterPatient(key, bibleId, b, c + 1, usage, fetchFn);
      done++; onProgress(done, total);
      if (done % 25 === 0) save();
      if (pace) await sleep(pace);
    }
  } catch (e) {
    save();   // keep what was downloaded; the next download continues from here
    throw e;
  }
  const mismatches = [];
  chapters.forEach((bk, b) => bk.forEach((vs, c) => { if (vs.length !== shape[b][c].length) mismatches.push(USFM[b] + '.' + (c + 1) + ' (' + vs.length + ' of ' + shape[b][c].length + ')'); }));
  const out = { id: bibleId, name: meta.name, lang: meta.lang || 'en', license: meta.copyright || 'Licensed (API.Bible)', chapters };
  fs.writeFileSync(file, JSON.stringify(out));
  try { fs.rmSync(partFile, { force: true }); } catch (e) { /* nothing to remove */ }
  return { id: bibleId, name: meta.name, verses: chapters.reduce((a, bk) => a + bk.reduce((x, vs) => x + vs.length, 0), 0), mismatches, file };
}

module.exports = { USFM, chapterId, parseChapter, explain, request, listBibles, fetchChapter, fetchChapterPatient, downloadBible, safeName, PLANS, MONTHLY_LIMIT, SAFETY };