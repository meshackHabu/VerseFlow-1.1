/*
 * EasyWorship profile reader (read-only; the original profile is never modified).
 * EasyWorship 6/7 keep songs in SQLite files:  <profile>/Databases/Data/Songs.db  (table song)
 *                                              <profile>/Databases/Data/SongWords.db (table word, RTF lyrics)
 * Anything we cannot recognise is reported in `diagnostics` instead of being guessed at.
 */
const fs = require('fs');
const path = require('path');
const { rtfToText } = require('../lib/rtf');

let sqlPromise;
function getSQL() { if (!sqlPromise) sqlPromise = require('sql.js')(); return sqlPromise; }

const MEDIA_EXT = {
  image: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'],
  video: ['mp4', 'm4v', 'mov', 'avi', 'wmv', 'mkv', 'mpg', 'mpeg', 'webm', 'flv'],
  audio: ['mp3', 'wav', 'wma', 'm4a', 'aac', 'ogg']
};
const EXT_TYPE = {};
Object.entries(MEDIA_EXT).forEach(([t, l]) => l.forEach(e => { EXT_TYPE[e] = t; }));
const mediaType = f => EXT_TYPE[path.extname(f).slice(1).toLowerCase()] || null;
const MEDIA_RE = new RegExp('\\.(' + Object.keys(EXT_TYPE).join('|') + ')$', 'i');

function walk(dir, visit, depth = 0, maxDepth = 8) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth < maxDepth && !/^(node_modules|\.git|\$RECYCLE\.BIN)$/i.test(e.name)) walk(p, visit, depth + 1, maxDepth); }
    else visit(p, e.name);
  }
}
function findFileCI(root, name, maxDepth = 6) {
  let hit = null;
  walk(root, (p, n) => { if (!hit && n.toLowerCase() === name.toLowerCase()) hit = p; }, 0, maxDepth);
  return hit;
}
function isSqlite(file) {
  try { const fd = fs.openSync(file, 'r'), b = Buffer.alloc(16); fs.readSync(fd, b, 0, 16, 0); fs.closeSync(fd); return b.toString('latin1').startsWith('SQLite format 3'); } catch (e) { return false; }
}
async function openDb(file) { const SQL = await getSQL(); return new SQL.Database(fs.readFileSync(file)); }
function rows(db, sql, params) {
  const st = db.prepare(sql); if (params) st.bind(params);
  const out = []; while (st.step()) out.push(st.getAsObject()); st.free(); return out;
}
const tableNames = db => rows(db, "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").map(r => r.name);
const columns = (db, t) => rows(db, `PRAGMA table_info("${t.replace(/"/g, '')}")`).map(r => r.name);

/** Resolve a relative path case-insensitively (profiles copied from Windows may differ in case from what Linux expects). */
function resolveCI(dir, parts) {
  let cur = dir;
  for (const part of parts) {
    let names; try { names = fs.readdirSync(cur); } catch (e) { return null; }
    const hit = names.find(n => n.toLowerCase() === part.toLowerCase());
    if (!hit) return null;
    cur = path.join(cur, hit);
  }
  return cur;
}
/** Locate the profile: accepts the profile folder, its Databases/Data folder, a parent folder, or Songs.db itself. */
function locate(input) {
  if (!input || !fs.existsSync(input)) return null;
  const st = fs.statSync(input);
  const start = st.isFile() ? path.dirname(input) : input;
  let songs = findFileCI(start, 'Songs.db');                       // chosen folder, or anything below it
  for (let d = start, i = 0; !songs && i < 4; i++, d = path.dirname(d)) {   // chosen folder is *inside* the profile: walk up
    songs = resolveCI(d, ['Songs.db']) || resolveCI(d, ['Data', 'Songs.db']) || resolveCI(d, ['Databases', 'Data', 'Songs.db']);
  }
  if (!songs) return { root: start, songsDb: null, wordsDb: null };
  const dataDir = path.dirname(songs);
  const wordsDb = findFileCI(dataDir, 'SongWords.db', 1);
  const m = /^(.*?)[\\/]Databases[\\/]/i.exec(songs + path.sep);
  return { root: m ? m[1] : path.dirname(dataDir), dataDir, songsDb: songs, wordsDb };
}

async function inspectProfile(input) {
  const loc = locate(input);
  const rep = { ok: false, root: loc && loc.root, format: 'unknown', songCount: 0, mediaCount: 0, notes: [], diagnostics: [] };
  if (!loc) { rep.notes.push('Folder not found.'); return rep; }
  if (!loc.songsDb) { rep.notes.push('No Songs.db found. Choose the EasyWorship profile folder (the one containing "Databases").'); return rep; }
  if (!isSqlite(loc.songsDb)) {
    rep.format = 'EasyWorship 2009 (Paradox)';
    rep.notes.push('This profile is in the old EasyWorship 2009 format. Open it once in EasyWorship 6 (it converts the profile), then copy the converted profile and choose that.');
    return rep;
  }
  rep.format = 'EasyWorship 6/7 (SQLite)';
  const db = await openDb(loc.songsDb);
  try { rep.songCount = rows(db, 'SELECT COUNT(*) AS n FROM song')[0].n; } catch (e) { rep.notes.push('Songs.db has no "song" table: ' + e.message); }
  db.close();
  if (!loc.wordsDb) rep.notes.push('SongWords.db is missing next to Songs.db: lyrics cannot be imported without it.');
  // schema dump of every SQLite file in the profile (helps to support unusual versions)
  walk(path.join(loc.root, 'Databases'), (p, n) => {
    if (/\.(db|ewb)$/i.test(n) && isSqlite(p)) rep.diagnostics.push(p);
  }, 0, 4);
  rep.dbFiles = rep.diagnostics.slice(); rep.diagnostics = [];
  for (const f of rep.dbFiles.filter(f => !/\.ewb$/i.test(f))) {
    try {
      const d = await openDb(f);
      const parts = tableNames(d).map(t => { let c = '?'; try { c = rows(d, `SELECT COUNT(*) AS n FROM "${t}"`)[0].n; } catch (e) { /* ignore */ } return `${t}[${columns(d, t).join(',')}] rows=${c}`; });
      rep.diagnostics.push(path.basename(f) + ': ' + parts.join('; ')); d.close();
    } catch (e) { rep.diagnostics.push(path.basename(f) + ': unreadable (' + e.message + ')'); }
  }
  const ewb = rep.dbFiles.filter(f => /\.ewb$/i.test(f)).length;
  const ewbOther = []; walk(loc.root, (p, n) => { if (/\.ewb$/i.test(n)) ewbOther.push(n); }, 0, 6);
  if (ewb || ewbOther.length) rep.notes.push(`Found ${Math.max(ewb, ewbOther.length)} EasyWorship Bible file(s) (.ewb). Their text is stored in EasyWorship's own encoded, licensed format and cannot be read; use Settings > Scripture > Import Bible with an open-format Bible instead.`);
  rep.ok = rep.songCount > 0;
  return rep;
}

const LABEL = /^(verse|chorus|pre[- ]?chorus|bridge|tag|intro|outro|ending|refrain|interlude|instrumental|coda|vamp|turnaround|slide)\s*\d{0,2}[a-z]?:?$/i;
/** RTF (or plain) lyrics -> "Label\nlines\n\nLabel\nlines" normalised text */
function lyricsFromWords(raw) {
  const text = rtfToText(raw).replace(/\r/g, '');
  const blocks = text.split(/\n[ \t]*\n+/).map(b => b.trim()).filter(Boolean);
  return blocks.map(b => b.split('\n').map(l => l.trim()).join('\n')).join('\n\n');
}

async function importSongs(input, onProgress) {
  const loc = locate(input);
  if (!loc || !loc.songsDb || !loc.wordsDb) throw new Error('Songs.db / SongWords.db not found in the chosen folder.');
  if (!isSqlite(loc.songsDb)) throw new Error('This is not an EasyWorship 6/7 (SQLite) profile.');
  const sdb = await openDb(loc.songsDb), wdb = await openDb(loc.wordsDb);
  const cols = columns(sdb, 'song').map(c => c.toLowerCase());
  const pick = (...names) => names.find(n => cols.includes(n));
  const ccliCol = pick('vendor_id', 'ccli', 'ccli_number', 'reference_number', 'song_number');
  const sel = ['rowid AS _id', 'title', pick('author') && 'author', pick('copyright') && 'copyright', ccliCol && `${ccliCol} AS ccli`].filter(Boolean).join(', ');
  const words = new Map();
  const wcols = columns(wdb, 'word').map(c => c.toLowerCase());
  const wsql = wcols.includes('slide_uid') || wcols.includes('slide_id') ? 'SELECT song_id, words FROM word' : 'SELECT song_id, words FROM word';
  for (const r of rows(wdb, wsql)) {
    const prev = words.get(r.song_id);
    words.set(r.song_id, prev ? prev + '\n\n' + lyricsFromWords(r.words) : lyricsFromWords(r.words));   // keep every row if a song stores several
  }
  const list = rows(sdb, `SELECT ${sel} FROM song ORDER BY title COLLATE NOCASE`);
  const songs = []; let i = 0;
  for (const s of list) {
    songs.push({
      id: 'ew-' + s._id, title: String(s.title || 'Untitled').trim(), author: s.author || '', copyright: s.copyright || '',
      ccli: s.ccli ? String(s.ccli) : '', lyrics: words.get(s._id) || '', source: 'easyworship'
    });
    if (onProgress && ++i % 200 === 0) onProgress(i, list.length);
  }
  sdb.close(); wdb.close();
  return songs;
}

/** Media = files inside the profile + files referenced by any profile database (re-located by name when paths differ, e.g. Windows -> Ubuntu). */
async function scanMedia(input, extraRoots = []) {
  const loc = locate(input);
  const root = loc ? loc.root : input;
  const byName = new Map(), found = new Map();
  const index = dir => walk(dir, (p, n) => { const t = mediaType(n); if (t) { const k = n.toLowerCase(); if (!byName.has(k)) byName.set(k, p); } });
  [root].concat(extraRoots).filter(r => r && fs.existsSync(r)).forEach(index);
  for (const p of byName.values()) found.set(p, { path: p, name: path.basename(p), type: mediaType(p), source: 'profile' });
  let linked = 0, missing = 0;
  if (loc && loc.dataDir) {
    const dbs = []; walk(path.join(root, 'Databases'), (p, n) => { if (/\.db$/i.test(n) && !/^song/i.test(n) && isSqlite(p)) dbs.push(p); }, 0, 4);
    for (const f of dbs) {
      let d; try { d = await openDb(f); } catch (e) { continue; }
      for (const t of tableNames(d)) {
        const textCols = columns(d, t);
        for (const c of textCols) {
          let rs; try { rs = rows(d, `SELECT DISTINCT "${c}" AS v FROM "${t}" WHERE typeof("${c}")='text' AND "${c}" LIKE '%.%' LIMIT 20000`); } catch (e) { continue; }
          for (const r of rs) {
            const v = String(r.v); if (v.length > 400 || !MEDIA_RE.test(v)) continue;
            let p = fs.existsSync(v) ? v : null;
            if (!p) { const hit = byName.get(v.split(/[\\/]/).pop().toLowerCase()); if (hit) p = hit; }
            if (p) { if (!found.has(p)) { found.set(p, { path: p, name: path.basename(p), type: mediaType(p), source: 'linked' }); linked++; } } else missing++;
          }
        }
      }
      d.close();
    }
  }
  return { items: Array.from(found.values()).sort((a, b) => a.name.localeCompare(b.name)), linked, missing };
}

module.exports = { locate, inspectProfile, importSongs, scanMedia, lyricsFromWords, mediaType, MEDIA_EXT };
