const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const ew = require('../src/main/ew-import');

async function makeProfile() {
  const SQL = await require('sql.js')();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ewprof-'));
  const data = path.join(root, 'Databases', 'Data'); fs.mkdirSync(data, { recursive: true });
  const s = new SQL.Database();
  s.run('CREATE TABLE song (title TEXT, author TEXT, copyright TEXT, administrator TEXT, vendor_id TEXT)');
  s.run("INSERT INTO song VALUES ('Amazing Grace','John Newton','Public Domain','', '22025'), ('Way Maker','Sinach','2016 Integrity','', '7115744')");
  fs.writeFileSync(path.join(data, 'Songs.db'), Buffer.from(s.export()));
  const w = new SQL.Database();
  w.run('CREATE TABLE word (song_id INTEGER, words TEXT)');
  const rtf1 = String.raw`{\rtf1\ansi{\fonttbl{\f0 Arial;}}\pard Verse 1\par Amazing grace how sweet the sound\par That saved a wretch like me\par\par Chorus\par My chains are gone\par}`;
  w.run('INSERT INTO word VALUES (1, ?), (2, ?)', [rtf1, 'You are here moving in our midst\n\nWay maker miracle worker']);
  fs.writeFileSync(path.join(data, 'SongWords.db'), Buffer.from(w.export()));
  const m = new SQL.Database();
  m.run('CREATE TABLE media (title TEXT, path TEXT)');
  m.run("INSERT INTO media VALUES ('Sunset', 'C:\\\\Users\\\\Public\\\\Pictures\\\\sunset.jpg'), ('Gone', 'D:\\\\x\\\\missing.mp4')");
  fs.writeFileSync(path.join(data, 'Media.db'), Buffer.from(m.export()));
  fs.mkdirSync(path.join(root, 'Media'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Media', 'sunset.jpg'), 'x'); fs.writeFileSync(path.join(root, 'Media', 'loop.mp4'), 'x');
  return root;
}

test('inspects and imports a copied EasyWorship 6 profile', async () => {
  const root = await makeProfile();
  const rep = await ew.inspectProfile(root);
  assert.equal(rep.ok, true); assert.equal(rep.songCount, 2); assert.match(rep.format, /SQLite/);
  assert.ok(rep.diagnostics.some(d => d.startsWith('Songs.db') && d.includes('song[')));
  const songs = await ew.importSongs(root);
  assert.equal(songs.length, 2);
  const ag = songs.find(s => s.title === 'Amazing Grace');
  assert.equal(ag.ccli, '22025');
  assert.equal(ag.lyrics, 'Verse 1\nAmazing grace how sweet the sound\nThat saved a wretch like me\n\nChorus\nMy chains are gone');
  // pointing at a sub-folder or at the db file also works
  assert.equal((await ew.inspectProfile(path.join(root, 'Databases', 'Data', 'Songs.db'))).songCount, 2);
  const media = await ew.scanMedia(root);
  assert.deepEqual(media.items.map(i => i.name).sort(), ['loop.mp4', 'sunset.jpg']);
  assert.equal(media.missing, 1);   // the D:\x\missing.mp4 link points at a file we do not have
});
test('rejects folders without a profile', async () => {
  const rep = await ew.inspectProfile(fs.mkdtempSync(path.join(os.tmpdir(), 'empty-')));
  assert.equal(rep.ok, false);
});
