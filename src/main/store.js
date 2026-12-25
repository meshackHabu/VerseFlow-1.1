/* Tiny JSON persistence in the user-data folder (atomic writes, debounced). */
const fs = require('fs');
const path = require('path');

const DEFAULT_SETTINGS = {
  labels: ['Verse', 'Chorus', 'Pre-Chorus', 'Bridge', 'Tag', 'Intro', 'Interlude', 'Ending'],
  profilePath: '', outputDisplay: 'auto', mediaFolders: [],
  transition: { effect: 'fade', duration: 700, black: 'fade', clear: 'fade', logo: 'fade' },
  scripture: { version: 'KJV', refOnly: false, verseNumbers: true, showReference: true, breakOnVerse: true, refPosition: 'bottom', delimiters: ',.:;' },
  ui: { theme: 'dark', dblClick: 'live', previewView: 'ledger', thumbSize: 230, liveView: 'ledger', liveThumbSize: 230, mediaSize: 150, sort: { songs: 'title', media: 'name' }, layout: { sched: 300, live: 440, res: 330, rsLeft: 560, rsVer: 150 } },
  logoMedia: null,
  voice: {
    device: '', model: 'Xenova/whisper-base.en', commands: true, wakeWord: '',
    followLyrics: true, followScripture: true, detectRefs: true, detectQuotes: true, detectSongs: false,
    refMode: 'suggest', songMode: 'suggest', sensitivity: 0.7, endCover: 0.7
  },
  announcements: { maxLines: 2, threshold: 'auto' },
  ai: { enabled: false, apiKey: '', model: 'claude-haiku-5-5' },
  remote: { enabled: true, port: 8787 },
  kenBurns: true,
  themes: {
    song: {
      bg: { kind: 'gradient', value: 'linear-gradient(160deg,#0b1d3a,#1c3f73 60%,#0b1d3a)' },
      font: { family: 'Arial, "Liberation Sans", Helvetica, sans-serif', size: 84, minSize: 48, weight: 700, color: '#ffffff', shadow: true, outline: false, align: 'center', valign: 'middle', lineHeight: 1.2, caps: false },
      margins: { l: 120, t: 80, r: 120, b: 80 }
    },
    scripture: {
      bg: { kind: 'gradient', value: 'linear-gradient(160deg,#07140f,#12372a 60%,#07140f)' },
      font: { family: 'Georgia, "DejaVu Serif", "Times New Roman", serif', size: 76, minSize: 46, weight: 400, color: '#ffffff', shadow: true, outline: false, align: 'center', valign: 'middle', lineHeight: 1.25, caps: false },
      margins: { l: 140, t: 90, r: 140, b: 90 },
      ref: { size: 44, color: '#f2d98b' }
    },
    announcement: {
      bg: { kind: 'gradient', value: 'linear-gradient(160deg,#2b1330,#5a2a4f 60%,#2b1330)' },
      font: { family: 'Arial, "Liberation Sans", Helvetica, sans-serif', size: 76, minSize: 40, weight: 600, color: '#ffffff', shadow: true, outline: false, align: 'center', valign: 'middle', lineHeight: 1.25, caps: false },
      margins: { l: 140, t: 90, r: 140, b: 90 }
    }
  }
};

function merge(base, extra) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return extra === undefined ? base : extra;
  const out = {};
  for (const k of new Set(Object.keys(base).concat(Object.keys(extra || {})))) {
    out[k] = extra && k in extra ? (typeof base[k] === 'object' && base[k] !== null && !Array.isArray(base[k]) ? merge(base[k], extra[k]) : extra[k]) : base[k];
  }
  return out;
}

class Store {
  constructor(dir) { this.dir = dir; this.timers = {}; fs.mkdirSync(dir, { recursive: true }); }
  file(name) { return path.join(this.dir, name + '.json'); }
  read(name, def) {
    try { return JSON.parse(fs.readFileSync(this.file(name), 'utf8')); } catch (e) { return def; }
  }
  write(name, data, immediate) {
    clearTimeout(this.timers[name]);
    const doit = () => { const f = this.file(name), tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(data)); fs.renameSync(tmp, f); };
    if (immediate) doit(); else this.timers[name] = setTimeout(doit, 400);
    this.pending = this.pending || {}; this.pending[name] = doit;
    if (immediate) delete this.pending[name];
  }
  flush() { for (const n of Object.keys(this.pending || {})) { clearTimeout(this.timers[n]); try { this.pending[n](); } catch (e) { /* ignore */ } } this.pending = {}; }
  settings() { return merge(DEFAULT_SETTINGS, this.read('settings', {})); }
}
module.exports = { Store, DEFAULT_SETTINGS, merge };