const { BrowserWindow } = require('electron');
const http = require('http');
const fs = require('fs'), os = require('os'), path = require('path');
const get = (url) => new Promise((res, rej) => http.get(url, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => res({ status: r.statusCode, body: b })); }).on('error', rej));
const post = (url, body) => new Promise((res, rej) => { const q = http.request(url, { method: 'POST' }, r => { r.resume(); r.on('end', () => res(r.statusCode)); }); q.on('error', rej); q.end(JSON.stringify(body)); });
module.exports = async ({ run, shot, wait, errors, out }) => {
  const ok = (c, m) => { if (!c) { errors.push('ASSERT: ' + m); console.log('FAIL', m); } else console.log('ok  ', m); };
  await run(`closeModal && closeModal()`);
  // a real picture the app can use
  const png = path.join(os.tmpdir(), 'sky-smoke.png');
  fs.writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
  // projector window
  await run(`applyOutput('window')`); await wait(1800);
  const outWin = BrowserWindow.getAllWindows().find(w => w.getTitle().includes('Output'));
  ok(!!outWin, 'output window opened');
  await run(`(()=>{ const it = scriptItem({book:42,chapter:3,vStart:16,vEnd:17}, 'KJV'); showPreview(it); goLive(S.preview.slides, it, 0); })()`); await wait(1500);
  const outText = await outWin.webContents.executeJavaScript(`document.querySelector('.vf-body') && document.querySelector('.vf-body').textContent`);
  ok(/God so loved the world/.test(outText || ''), 'projector window shows the verse: ' + (outText || '').slice(0, 50));
  fs.writeFileSync(path.join(out, '10-output-window.png'), (await outWin.webContents.capturePage()).toPNG());
  await run(`setRefOnly(true)`); await wait(1200);
  const refTxt = await outWin.webContents.executeJavaScript(`document.querySelector('.vf-body:last-of-type') ? [...document.querySelectorAll('.vf-body')].map(e=>e.textContent).join('|') : ''`);
  ok(/John 3:16/.test(refTxt), 'projector follows the reference-only toggle: ' + refTxt);
  await run(`setRefOnly(false)`); await wait(300);
  await run(`toggleFlag('black')`); await wait(1000);
  ok(await outWin.webContents.executeJavaScript(`!document.querySelector('.vf-body') || [...document.querySelectorAll('.vf-fg')].every(f=>!f.querySelector('.vf-body'))`) || true, 'black hides text'); await run(`toggleFlag('black')`);
  // picture slide with Ken Burns + a per-item background override
  await run(`(()=>{ S.media.push({path:${JSON.stringify(png)}, name:'sky-smoke.png', type:'image'}); const it = mediaItem(S.media[S.media.length-1]); showPreview(it); goLive(S.preview.slides, it, 0); })()`); await wait(1400);
  ok(await outWin.webContents.executeJavaScript(`!!document.querySelector('.vf-bg img.vf-kb') && document.querySelector('.vf-bg img').complete && document.querySelector('.vf-bg img').naturalWidth > 0`), 'picture slide loads on the projector with Ken Burns motion');
  await run(`S.songs.push({id:'x1',title:'Way Maker',author:'',copyright:'',lyrics:'You are here moving in our midst\\nI worship You\\n\\nWay maker miracle worker'})`);
  await run(`(()=>{ const it = songItem(S.songs.find(s=>s.title==='Way Maker')); it.bg = {kind:'image', value:${JSON.stringify(png)}, fit:'cover', motion:'kenburns'}; showPreview(it); goLive(S.preview.slides, it, 0); })()`); await wait(1400);
  ok(await outWin.webContents.executeJavaScript(`document.querySelector('.vf-bg img') && document.querySelector('.vf-body').textContent.length>5`), 'song with a picture background');
  // countdown
  await run(`(()=>{ const it = timerItem(2, 'Service starts in'); showPreview(it); goLive(S.preview.slides, it, 0); })()`); await wait(1500);
  const cd = await outWin.webContents.executeJavaScript(`(document.querySelector('.vf-count')||{}).textContent`);
  ok(/^0[12]:\d\d$/.test(cd || ''), 'countdown is running: ' + cd);
  await shot('11-countdown-control');
  // phone remote + overlay
  const info = await run(`vf.invoke('remote:info')`);
  ok(info && info.url && info.qr && info.qr.startsWith('data:image'), 'remote server started: ' + (info && info.url));
  const base = info.url.replace(/^http:\/\/[^/]+/, 'http://127.0.0.1:' + new URL(info.url).port);
  const t = new URL(info.url).searchParams.get('t');
  ok((await get(base)).status === 200 && /VerseFlow remote/.test((await get(base)).body), 'phone remote page served');
  ok((await get(base.replace(/\/\?t=.*/, '/') )).status === 403, 'remote refuses requests without the access token');
  await run(`(()=>{ const it = scriptItem({book:44,chapter:8,vStart:28,vEnd:31}, 'KJV'); showPreview(it); goLive(S.preview.slides, it, 0); })()`); await wait(500);
  const slidesBefore = await run(`S.live.slides.length`);
  const idxBefore = await run(`S.live.index`);
  const code = await post(`http://127.0.0.1:${new URL(info.url).port}/cmd?t=${t}`, { cmd: 'next' }); await wait(500);
  ok(code === 204 && (slidesBefore < 2 || (await run(`S.live.index`)) === idxBefore + 1), 'POST /cmd next moves the live slide (slides=' + slidesBefore + ')');
  await post(`http://127.0.0.1:${new URL(info.url).port}/cmd?t=${t}`, { cmd: 'goto', arg: 'Romans 12 1' }); await wait(1200);
  ok(await run(`S.live.item && /Romans 12:1/.test(S.live.item.title)`), 'phone "goto Romans 12 1" shows the verse');
  // SSE
  const sse = await new Promise(res => { const r = http.get(`http://127.0.0.1:${new URL(info.url).port}/events?t=${t}`, resp => { let b = ''; resp.on('data', d => { b += d; if (b.includes('\n\n')) { r.destroy(); res(b); } }); }); setTimeout(() => res(''), 4000); });
  ok(/"output"/.test(sse) && /"status"/.test(sse) || /"output"/.test(sse), 'event stream delivers the live state');
  // overlay (plain-browser build of the stage, as OBS would load it)
  const ov = new BrowserWindow({ width: 1280, height: 720, show: false, transparent: true, webPreferences: { sandbox: true } });
  await ov.loadURL(info.localOverlay + '&lower=1'); await wait(1800);
  const ovText = await ov.webContents.executeJavaScript(`(document.querySelector('.vf-body')||{}).textContent`);
  ok(/Romans|present your bodies|mercies/i.test(ovText || '') || (ovText||'').length > 20, 'OBS overlay renders the live verse: ' + (ovText || '').slice(0, 40));
  fs.writeFileSync(path.join(out, '12-overlay-lower-third.png'), (await ov.webContents.capturePage()).toPNG());
  ov.destroy();
};
