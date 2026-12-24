const fs = require('fs'), os = require('os'), path = require('path');
async function makeProfile() {
  const SQL = await require('sql.js')();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ewprof-')), data = path.join(root, 'Databases', 'Data'); fs.mkdirSync(data, { recursive: true });
  const s = new SQL.Database(); s.run('CREATE TABLE song (title TEXT, author TEXT, copyright TEXT, vendor_id TEXT)');
  const names = ['Amazing Grace', 'Way Maker', 'How Great Thou Art', '10,000 Reasons', 'Great Is Thy Faithfulness'];
  names.forEach(n => s.run('INSERT INTO song VALUES (?,?,?,?)', [n, 'Various', 'Public Domain', '1']));
  fs.writeFileSync(path.join(data, 'Songs.db'), Buffer.from(s.export()));
  const w = new SQL.Database(); w.run('CREATE TABLE word (song_id INTEGER, words TEXT)');
  const lyr = [
    String.raw`{\rtf1\ansi{\fonttbl{\f0 Arial;}}\pard Verse 1\par Amazing grace how sweet the sound\par That saved a wretch like me\par\par Verse 2\par I once was lost but now am found\par Was blind but now I see\par\par Chorus\par My chains are gone I've been set free\par My God my Savior has ransomed me\par}`,
    'You are here moving in our midst\nI worship You I worship You\n\nWay maker miracle worker\nPromise keeper light in the darkness', 'O Lord my God when I in awesome wonder\nConsider all the worlds Thy hands have made', 'Bless the Lord O my soul\nO my soul worship His holy name', 'Great is Thy faithfulness O God my Father\nThere is no shadow of turning with Thee'];
  lyr.forEach((l, i) => w.run('INSERT INTO word VALUES (?,?)', [i + 1, l]));
  fs.writeFileSync(path.join(data, 'SongWords.db'), Buffer.from(w.export()));
  fs.mkdirSync(path.join(root, 'Media'), { recursive: true });
  // a real PNG background (tiny gradient) so the picture path is exercised
  const zlib = require('zlib'), W = 64, H = 36, raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) { raw[y * (W * 3 + 1)] = 0; for (let x = 0; x < W; x++) { const o = y * (W * 3 + 1) + 1 + x * 3; raw[o] = 40 + x * 2; raw[o + 1] = 90 + y * 3; raw[o + 2] = 160; } }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(path.join(root, 'Media', 'sky.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
  return root;
}
module.exports = async ({ run, shot, wait, errors }) => {
  const root = await makeProfile();
  const ok = (c, m) => { if (!c) { errors.push('ASSERT: ' + m); console.log('FAIL', m); } else console.log('ok  ', m); };
  await run(`closeModal()`); await wait(300);
  await shot('01-start');
  // import profile through the real IPC path
  const rep = await run(`vf.invoke('profile:import', ${JSON.stringify(root)}, {songs:true, media:true})`);
  ok(rep.added === 5 && rep.media === 1, 'profile import: ' + JSON.stringify(rep));
  await run(`(async()=>{ S.songs = await lib('songs',[]); S.media = await lib('media',[]); setTab('songs'); })()`); await wait(300);
  ok(await run(`S.songs.length === 5 && document.querySelectorAll('#resBody tbody tr').length === 5`), 'songs listed in the library');
  // songs: schedule + live
  await run(`addToSchedule(songItem(S.songs.find(s=>s.title==='Amazing Grace'))); addToSchedule(songItem(S.songs.find(s=>s.title==='Way Maker')))`); await wait(400);
  ok(await run(`S.preview.slides.length === 2 && S.schedule.length === 2`), 'song preview slides built (Way Maker: 2 slides)');
  await run(`selectSchedule(0)`); await wait(300);
  ok(await run(`S.preview.slides.length === 3 && S.preview.slides[0].label === 'Verse 1' && S.preview.slides[2].label === 'Chorus'`), 'EW RTF lyrics parsed into Verse 1 / Verse 2 / Chorus slides');
  await run(`goLive(S.preview.slides, S.preview.item, 0)`); await wait(1000);
  await shot('02-song-live');
  // lyric following by voice
  await run(`S.settings.voice.commands = true; resetFollower();`);
  await run(`onVoiceText({text:'amazing grace how sweet the sound'})`);
  ok(await run(`S.live.index === 0`), 'follower holds on first half of slide');
  await run(`onVoiceText({text:'that saved a rich like me'})`);
  ok(await run(`S.live.index === 1`), 'follower advanced after last line (with ASR typo)');
  // scripture, long passage + reference toggle
  await run(`setTab('scriptures')`); await wait(900);
  await run(`(async()=>{ const it = scriptItem({book:18, chapter:119, vStart:1, vEnd:16}, 'KJV'); showPreview(it); })()`); await wait(600);
  const sl = await run(`S.preview.slides.map(s => ({t:s.text, fs:s.fontSize, mid:!!s.midClause, ov:!!s.overflow}))`);
  console.log(sl.map(s => `[${s.fs}px] ${s.t}`).join('\n'));
  ok(sl.length >= 2 && sl.every(s => !s.ov), 'Psalm 119:1-16 split into several slides that all fit');
  ok(sl.length === 16, 'one slide per verse: 16 verses -> ' + sl.length + ' slides');
  await shot('03-scripture-preview');
  await run(`goLive(S.preview.slides, S.preview.item, 0)`); await wait(900);
  const fullText = await run(`S.live.resolved.text`);
  await run(`setRefOnly(true)`); await wait(900);
  const refText = await run(`S.live.resolved.text + ' | ' + S.live.resolved.ref`);
  ok(/Psalms 119/.test(refText) && refText !== fullText, 'toggle shows the reference only: ' + refText);
  await shot('04-reference-only');
  await run(`setRefOnly(false)`); await wait(600);
  ok(await run(`S.live.resolved.text.length > 30`), 'toggle back to the full verse');
  // voice: spoken reference goes live automatically
  await run(`S.settings.voice.refMode = 'auto'; S.settings.voice.detectRefs = true;`);
  await run(`onVoiceText({text:'turn with me to John chapter three verse sixteen'})`); await wait(900);
  ok(await run(`S.live.item && S.live.item.title.startsWith('John 3:16')`), 'spoken reference "John 3:16" displayed');
  await run(`S.settings.voice.refMode = 'suggest'`);
  await run(`onVoiceText({text:'for god so loved the world that he gave his only begotten son'}); S.vtext=''`);
  await run(`S.lastFire = {key:'', at:0}; onVoiceText({text:'the lord is my shepherd i shall not want'})`); await wait(900);
  ok(await run(`!$('#suggest').hidden && /Psalms 23:1/.test($('#suggestText').textContent)`), 'quoted verse suggested (Psalm 23:1)');
  await shot('05-voice-suggestion');
  // voice command
  await run(`onVoiceText({text:'black screen'})`);
  ok(await run(`S.live.black === true`), 'voice command: black'); await run(`toggleFlag('black')`);
  // announcements: auto-summary to two lines
  await run(`setTab('announcements')`); await wait(300);
  const long = 'Dear brethren, we would like to remind everyone that the annual Youth Retreat will hold from Friday 5th January to Sunday 7th January at Hope Valley Camp. Registration is ongoing and the fee is 5,000 naira per person, which covers feeding and accommodation. All parents are kindly requested to sign the consent forms available at the church office before Wednesday. Thank you all for your continued support and prayers.';
  const r = await run(`(async()=>{ const r = await summarizeText(${JSON.stringify(long)}); const t=S.settings.themes.announcement; return {r, lines: VFStage.countLines(r.summary, t.font, 1920-t.margins.l-t.margins.r, t.font.size)}; })()`);
  console.log('summary:', r.r.summary);
  ok(r.lines <= 2 && r.r.changed, 'announcement summarised to <= 2 rendered lines (' + r.lines + ')');
  await run(`(()=>{ const a={id:'a1',title:'Youth Retreat',text:${JSON.stringify(long)},summary:${JSON.stringify(r.r.summary)},useSummary:true}; S.announcements.push(a); S.sel.ann=a; renderAnnouncements(); showPreview(annItem(a)); goLive(S.preview.slides,S.preview.item,0); })()`); await wait(900);
  await shot('06-announcement');
  // every transition effect runs without error
  const effects = await run(`Object.keys(VFStage.EFFECT_LABELS)`);
  for (const fx of effects) { await run(`S.settings.transition = {effect:${JSON.stringify(fx)}, duration:120}; gotoSlide(0); step(0);`); await wait(60); }
  ok(true, 'all ' + effects.length + ' transition effects executed');
  // settings dialog + media tab
  await run(`setTab('media')`); await wait(500); await shot('07-media');
  await run(`openSettings('voice')`); await wait(600); await shot('08-settings-voice');
  await run(`closeModal(); openSettings('general')`); await wait(500);
  const scan = await run(`(async()=>{ document.querySelector('#inProfile').value=${JSON.stringify(root)}; document.querySelector('#btnScan').click(); await new Promise(r=>setTimeout(r,800)); return document.querySelector('#scanReport').textContent; })()`);
  ok(/SQLite/.test(scan) && /Songs found: 5/.test(scan), 'settings scan report');
  await shot('09-settings-import');
  await run(`closeModal()`);
  // speech worker boots (model download is expected to fail in this sandbox: the point is that the process starts and reports)
  const st = await run(`new Promise(res => { const off = vf.on('voice:status', m => { if (m.state==='error' || m.state==='ready') { off(); res(m); } }); S.listening = true; vf.invoke('voice:start', 'Xenova/whisper-tiny.en'); setTimeout(()=>res({state:'timeout'}), 60000); })`);
  console.log('speech worker status:', JSON.stringify(st));
  ok(st.state === 'error' || st.state === 'ready', 'speech worker process starts and reports a status');
};
