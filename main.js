const { app, BrowserWindow, ipcMain, dialog, screen, Menu, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { Store, merge } = require('./src/main/store');
const ew = require('./src/main/ew-import');
const bibleImport = require('./src/main/bible-import');
const apiBible = require('./src/main/apibible');
const remoteSrv = require('./src/main/remote');
const { Speech } = require('./src/main/speech');

if (!app.requestSingleInstanceLock()) { app.quit(); }
const DEV = process.argv.includes('--dev');
let store, settings, mainWin = null, outWin = null, remote = null, remoteInfo = null, speech = null;
let lastOutput = null;
const allowedMedia = new Set();

const webPrefs = () => ({ preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false });
const send = (win, ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };

function createMain() {
  mainWin = new BrowserWindow({ width: 1560, height: 940, minWidth: 1100, minHeight: 700, backgroundColor: '#14171c', title: 'VerseFlow', show: false, webPreferences: webPrefs() });
  mainWin.loadFile(path.join(__dirname, 'src/renderer/index.html'));
  mainWin.once('ready-to-show', () => mainWin.show());
  mainWin.webContents.on('context-menu', (e, params) => {          // text boxes: the usual Cut / Copy / Paste menu (everything else has its own right-click menu)
    if (!params.isEditable && !params.selectionText) return;
    const t = params.isEditable ? [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] : [{ role: 'copy' }];
    Menu.buildFromTemplate(t).popup({ window: mainWin });
  });
  if (DEV) mainWin.webContents.openDevTools({ mode: 'detach' });
  mainWin.on('closed', () => { mainWin = null; if (outWin && !outWin.isDestroyed()) outWin.destroy(); });
}

function displayList() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({ id: d.id, label: `Display ${i + 1}${d.id === primary ? ' (main)' : ''} \u2013 ${d.size.width}\u00d7${d.size.height}`, primary: d.id === primary, bounds: d.bounds }));
}
function openOutput(which) {
  closeOutput();
  const all = screen.getAllDisplays(), primary = screen.getPrimaryDisplay();
  let target = null;
  if (which === 'none') return false;
  if (which && which !== 'auto' && which !== 'window') target = all.find(d => String(d.id) === String(which));
  if (!target && (which === 'auto' || !which)) { target = all.find(d => d.id !== primary.id) || null; if (!target) return false; }   // auto: only when a projector is connected
  const common = { backgroundColor: '#000', show: false, webPreferences: webPrefs(), autoHideMenuBar: true, title: 'VerseFlow Output' };
  outWin = target
    ? new BrowserWindow(Object.assign({ x: target.bounds.x, y: target.bounds.y, width: target.bounds.width, height: target.bounds.height, frame: false, fullscreen: true, alwaysOnTop: true, skipTaskbar: true }, common))
    : new BrowserWindow(Object.assign({ width: 960, height: 540, frame: true, useContentSize: true }, common));
  outWin.loadFile(path.join(__dirname, 'src/renderer/output.html'));
  outWin.once('ready-to-show', () => outWin.show());
  outWin.on('closed', () => { outWin = null; });
  return true;
}
function closeOutput() { if (outWin && !outWin.isDestroyed()) outWin.destroy(); outWin = null; }

async function startRemote() {
  if (remote) { remote.stop(); remote = null; remoteInfo = null; }
  if (!settings.remote.enabled) return null;
  try {
    remote = remoteSrv.start({
      port: settings.remote.port, appRoot: __dirname, token: store.read('remote-token', {}).token,
      allowFile: p => allowedMedia.has(path.resolve(p)),
      onCommand: c => send(mainWin, 'remote:cmd', c)
    });
    remoteInfo = await remote.ready;
    store.write('remote-token', { token: remoteInfo.token }, true);
    const QR = require('qrcode');
    remoteInfo.qr = await QR.toDataURL(remoteInfo.url, { margin: 1, width: 220 });
  } catch (e) { remoteInfo = { error: 'Phone remote could not start: ' + e.message }; remote = null; }
  return remoteInfo;
}

function collectMedia(state) {
  const add = p => { if (p && typeof p === 'string' && !/^(data:|https?:)/.test(p)) allowedMedia.add(path.resolve(p)); };
  if (!state) return;
  add(state.logoPath); if (state.logoMedia) add(state.logoMedia.value);
  const s = state.slide; if (!s) return;
  if (s.bg && (s.bg.kind === 'image' || s.bg.kind === 'video')) add(s.bg.value);
}

function registerIpc() {
  const H = (ch, fn) => ipcMain.handle(ch, async (e, ...a) => fn(...a));
  H('app:info', () => ({ version: app.getVersion(), platform: process.platform, userData: app.getPath('userData'), electron: process.versions.electron }));
  H('settings:get', () => settings);
  H('settings:set', patch => { settings = merge(settings, patch); store.write('settings', settings); return settings; });
  H('lib:get', (kind, def) => store.read(kind, def));
  H('lib:save', (kind, data) => { store.write(kind, data); return true; });
  // a picture or video that is added is copied into VerseFlow's own data folder, so the show still works if the original is moved or deleted
  H('media:copy', async files => {
    const dir = path.join(app.getPath('userData'), 'media'); fs.mkdirSync(dir, { recursive: true });
    const out = [];
    for (const src of files || []) {
      const st = fs.statSync(src), base = path.basename(src), ext = path.extname(base), stem = base.slice(0, base.length - ext.length);
      let dest = path.join(dir, base);
      // the same file copied before (same name and size) is reused; a different file with the same name gets a number
      for (let n = 2; fs.existsSync(dest) && fs.statSync(dest).size !== st.size; n++) dest = path.join(dir, `${stem} (${n})${ext}`);
      if (!fs.existsSync(dest)) await fs.promises.copyFile(src, dest);
      out.push({ path: dest, name: base, type: /\.(mp4|m4v|mov|webm|mkv|avi|wmv)$/i.test(base) ? 'video' : 'image', source: 'user', copied: true });
    }
    return out;
  });

  // API.Bible (fetch on demand): the key and the Bibles added are in settings; the text is never written to disk
  if (!settings.apiBible) settings.apiBible = { key: '', bibles: [], usage: { month: '', calls: 0 } };
  if (!settings.apiBible.usage) settings.apiBible.usage = { month: '', calls: 0 };
  if (!Array.isArray(settings.apiBible.bibles)) settings.apiBible.bibles = [];
  const apiUsage = () => { const month = new Date().toISOString().slice(0, 7), u = settings.apiBible.usage; if (u.month !== month) { u.month = month; u.calls = 0; } u.limit = apiBible.PLANS[settings.apiBible.plan || 'pro'] || apiBible.PLANS.pro; return u; };
  // the system network settings (proxy included) are used for API.Bible
  const apiFetch = (url, opts) => net.fetch(url, opts);
  const apiCancel = new Set();
  const kjvShape = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'data/bibles/KJV.json'), 'utf8')).chapters.map(bk => bk.map(() => []));
  H('apibible:list', async key => {
    try { return await apiBible.listBibles(key || settings.apiBible.key, apiUsage(), apiFetch); }
    finally { store.write('settings', settings); }
  });
  H('apibible:chapter', async (bibleId, b, c) => {
    try { return await apiBible.fetchChapter(settings.apiBible.key, bibleId, b, c, apiUsage(), apiFetch); }
    finally { store.write('settings', settings); }
  });
  H('apibible:usage', () => ({ calls: apiUsage().calls, limit: apiUsage().limit }));
  // Download and keep: the whole Bible is saved to VerseFlow's data folder, with progress shown in Settings
  H('apibible:download', async meta => {
    const bibleDir = path.join(app.getPath('userData'), 'bibles');
    const shape = JSON.parse(fs.readFileSync(path.join(__dirname, 'data/bibles/KJV.json'), 'utf8')).chapters;
    const progress = (done, total) => send(mainWin, 'apibible:progress', { id: meta.id, done, total });
    apiCancel.delete(meta.id);
    try {
      const r = await apiBible.downloadBible({ key: settings.apiBible.key, bibleId: meta.id, meta, dir: bibleDir, shape, usage: apiUsage(),
        fetchFn: apiFetch, onProgress: progress, isCancelled: () => apiCancel.has(meta.id) });
      settings.apiBible.bibles = (settings.apiBible.bibles || []).filter(b => b.id !== meta.id);   // now a saved Bible, not an on-demand one
      return r;
    } finally { store.write('settings', settings); }
  });
  H('apibible:cancel', id => { apiCancel.add(id); return true; });
  // a saved Bible is removed from this computer (only the copies VerseFlow downloaded can be removed)
  H('bibles:delete', id => {
    const f = path.join(app.getPath('userData'), 'bibles', apiBible.safeName(id) + '.json');
    if (!fs.existsSync(f)) return false;
    fs.unlinkSync(f); return true;
  });
  H('bibles:list', () => {
    const out = [], seen = new Set();
    for (const b of (settings.apiBible && settings.apiBible.bibles) || []) { seen.add(b.id); out.push({ id: b.id, name: b.name, builtin: false, api: true, file: '' }); }
    for (const [dir, builtin] of [[path.join(__dirname, 'data/bibles'), true], [path.join(app.getPath('userData'), 'bibles'), false]]) {
      let names = []; try { names = fs.readdirSync(dir); } catch (e) { /* none */ }
      for (const n of names.filter(n => n.endsWith('.json'))) {
        const id = n.slice(0, -5);
        if (seen.has(id)) continue; seen.add(id);
        try { const fd = fs.openSync(path.join(dir, n), 'r'), b = Buffer.alloc(400); fs.readSync(fd, b, 0, 400, 0); fs.closeSync(fd); const head = b.toString('utf8'); const name = (/"name":"([^"]*)"/.exec(head) || [])[1] || id; out.push({ id, name, builtin, file: path.join(dir, n) }); }
        catch (e) { /* skip unreadable */ }
      }
    }
    return out;
  });
  H('bibles:load', id => {
    const added = settings.apiBible.bibles.find(b => b.id === id);
    if (added) return { id, name: added.name, lang: added.language || 'en', license: 'API.Bible (' + (added.copyright || 'licensed') + ')', api: true, chapters: kjvShape() };
    for (const dir of [path.join(app.getPath('userData'), 'bibles'), path.join(__dirname, 'data/bibles')]) {
      const f = path.join(dir, path.basename(id) + '.json');
      if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
    }
    throw new Error('Bible not found: ' + id);
  });
  H('bibles:import', async () => {
    const r = await dialog.showOpenDialog(mainWin, { title: 'Import a Bible', properties: ['openFile'], filters: [{ name: 'Bible files', extensions: ['json', 'csv', 'tsv', 'txt', 'xml', 'osis'] }] });
    if (r.canceled) return null;
    const file = r.filePaths[0];
    const { chapters, verses } = bibleImport.parse(path.basename(file), fs.readFileSync(file, 'utf8'));
    const id = path.basename(file).replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_-]/g, '').toUpperCase().slice(0, 10) || 'BIBLE';
    const dir = path.join(app.getPath('userData'), 'bibles'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ id, name: path.basename(file).replace(/\.[^.]+$/, ''), lang: 'en', license: 'Imported by user', chapters }));
    return { id, verses };
  });

  H('dialog:folder', async title => { const r = await dialog.showOpenDialog(mainWin, { title: title || 'Choose a folder', properties: ['openDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
  H('dialog:files', async (title, kinds) => {
    const exts = [].concat(...(kinds || ['image', 'video']).map(k => ew.MEDIA_EXT[k] || []));
    const r = await dialog.showOpenDialog(mainWin, { title, properties: ['openFile', 'multiSelections'], filters: [{ name: 'Files', extensions: exts }] });
    return r.canceled ? [] : r.filePaths;
  });
  H('profile:inspect', p => ew.inspectProfile(p));
  H('profile:import', async (p, what) => {
    const rep = { songs: 0, added: 0, kept: 0, media: 0, linked: 0, missing: 0, notes: [] };
    if (what.songs) {
      const imported = await ew.importSongs(p, (i, n) => send(mainWin, 'import:progress', { i, n }));
      const existing = store.read('songs', []);
      const keep = new Map(existing.filter(s => s.source !== 'easyworship').map(s => [s.id, s]));
      const out = existing.filter(s => s.source !== 'easyworship');
      for (const s of imported) { if (keep.has(s.id)) { rep.kept++; continue; } out.push(s); rep.added++; }
      store.write('songs', out, true); rep.songs = imported.length;
    }
    if (what.media) {
      const m = await ew.scanMedia(p, settings.mediaFolders);
      store.write('media', m.items, true); rep.media = m.items.length; rep.linked = m.linked; rep.missing = m.missing;
      m.items.forEach(i => allowedMedia.add(path.resolve(i.path)));
    }
    return rep;
  });
  H('displays:list', () => displayList());
  H('output:open', which => openOutput(which));
  H('output:close', () => { closeOutput(); return true; });
  H('remote:info', () => remoteInfo || startRemote());
  H('schedule:open', async () => {
    const r = await dialog.showOpenDialog(mainWin, { title: 'Open schedule', properties: ['openFile'], filters: [{ name: 'VerseFlow schedule', extensions: ['vfs'] }] });
    return r.canceled ? null : JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
  });
  H('schedule:save', async data => {
    const r = await dialog.showSaveDialog(mainWin, { title: 'Save schedule', defaultPath: 'Service.vfs', filters: [{ name: 'VerseFlow schedule', extensions: ['vfs'] }] });
    if (r.canceled) return false; fs.writeFileSync(r.filePath, JSON.stringify(data, null, 1)); return true;
  });
  H('ai:summarize', async (text, maxLines) => {
    const ai = settings.ai;
    if (!ai.enabled || !ai.apiKey) throw new Error('AI summaries are not enabled.');
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': ai.apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: ai.model, max_tokens: 200, messages: [{ role: 'user', content: `Summarise this church announcement into at most ${maxLines} short lines for a projector screen (max about ${maxLines * 55} characters in total). Keep what, when and where. Reply with only the summary.\n\n${text}` }] })
    });
    if (!res.ok) throw new Error('AI service error ' + res.status);
    const j = await res.json();
    return (j.content || []).map(c => c.text || '').join('').trim();
  });

  // voice
  H('voice:start', model => {
    if (!speech) speech = new Speech(m => send(mainWin, m.t === 'text' ? 'voice:text' : 'voice:status', m));
    speech.start(model || settings.voice.model, path.join(app.getPath('userData'), 'models'));
    return true;
  });
  H('voice:stop', () => { if (speech) speech.stop(); return true; });
  ipcMain.on('voice:audio', (e, m) => { if (speech) speech.audio(m.id, m.pcm); });

  // output + remote state
  ipcMain.on('output:state', (e, state) => {
    lastOutput = state; collectMedia(state);
    send(outWin, 'output:state', state);
    if (remote) remote.update({ output: state });
  });
  ipcMain.on('output:ready', () => { if (lastOutput) send(outWin, 'output:state', lastOutput); });
  // the video controls in the Live section drive the output window; its position and length come back to the main window
  ipcMain.on('output:video-cmd', (e, c) => send(outWin, 'output:video-cmd', c));
  ipcMain.on('output:video-state', (e, st) => send(mainWin, 'output:video-state', st));
  ipcMain.on('remote:status', (e, status) => { if (remote) remote.update({ status }); });
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  store = new Store(app.getPath('userData'));
  settings = store.settings();
  registerIpc();
  createMain();
  startRemote();
  const m = store.read('media', []); m.forEach(i => allowedMedia.add(path.resolve(i.path)));
});
app.on('second-instance', () => { if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); } });
app.on('before-quit', () => { if (store) store.flush(); if (speech) speech.stop(); if (remote) remote.stop(); });
app.on('window-all-closed', () => app.quit());