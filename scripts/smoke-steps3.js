const fs = require('fs'), path = require('path');
module.exports = async ({ run, shot, wait, errors, win, out }) => {
  const ok = (c, m) => { if (!c) { errors.push('ASSERT: ' + m); console.log('FAIL', m); } else console.log('ok  ', m); };
  await run(`closeModal()`); await wait(300);
  await run(`S.songs.push({id:'t1',title:'Test Song',author:'A',copyright:'C',lyrics:'Verse 1\\nAmazing love\\nThat welcomes me\\n\\nChorus\\nGod, You\\'re so good\\nYou\\'re so good to me\\n\\nVerse 2\\nBehold the cross\\nAge to age\\n\\nCHORUS [x2]\\n\\nBridge [x2]\\nI am blessed, I am called'}); setTab('songs')`); await wait(500);
  await run(`S.settings.ui.previewView='ledger'`);
  const secs = await run(`(()=>{ const s=S.songs.find(x=>x.id==='t1'); showPreview(songItem(s)); return S.preview.slides.map(x=>({label:x.label,text:x.text,color:VFSlides.labelColor(x)})); })()`);
  console.log(secs.map(x => `${x.label} :: ${x.text.replace(/\n/g, ' / ')}`).join('\n'));
  ok(secs.length === 5 && secs[3].label === 'CHORUS [x2]' && /You're so good/.test(secs[3].text), 'label-only "CHORUS [x2]" slide repeats the earlier chorus text');
  ok(secs.every(s => !/^(Verse|Chorus|Bridge)/i.test(s.text)), 'labels are not part of any slide text');

  // 1. right-click menu on a song row
  await run(`(()=>{ const tr=[...document.querySelectorAll('#resBody tbody tr')].find(r=>r.textContent.includes('Test Song')); tr.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:300,clientY:700})); })()`); await wait(300);
  const menu = await run(`[...document.querySelectorAll('.ctx > .mi')].map(m=>m.textContent.replace(/\\s+/g,' ').trim())`);
  console.log('song menu:', JSON.stringify(menu));
  ok(['Go Live', 'Add to Schedule', 'Edit Song…', 'New Song…', 'Delete', 'Update Items in Schedule', 'Sort by', 'Refresh'].every(l => menu.some(m => m.includes(l))), 'song right-click menu has the EasyWorship options');
  await shot('20-song-context-menu');
  await run(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));`);
  await run(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));`); await wait(200);
  ok(await run(`!document.querySelector('.ctx')`), 'Escape closes the menu');
  await run(`(()=>{ const tr=[...document.querySelectorAll('#resBody tbody tr')].find(r=>r.textContent.includes('Test Song')); tr.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:300,clientY:700})); })()`); await wait(200);
  await run(`[...document.querySelectorAll('.ctx .mi')].find(m=>m.textContent.startsWith('Sort by')).dispatchEvent(new MouseEvent('mouseenter'))`); await wait(100);
  ok(await run(`document.querySelectorAll('.ctx .sub .mi').length === 3`), 'Sort by submenu opens');
  await run(`ContextMenu.close()`);

  // 2. double-click sends live
  await run(`(()=>{ const tr=[...document.querySelectorAll('#resBody tbody tr')].find(r=>r.textContent.includes('Test Song')); tr.dispatchEvent(new MouseEvent('dblclick',{bubbles:true})); })()`); await wait(1300);
  ok(await run(`S.live.item && S.live.item.songId==='t1' && S.live.index===0`), 'double-click on a song sends it live (slide 1)');
  const shown = await run(`document.querySelector('#monitor .vf-body').textContent`);
  ok(/Amazing love/.test(shown) && !/Verse 1/i.test(shown), 'live output shows the lyrics only, never the label: ' + JSON.stringify(shown));
  // single click in the preview selects, double-click sends that slide live
  await run(`document.querySelectorAll('#prevGrid .lrow')[2].click()`);
  ok(await run(`S.previewSel===2 && S.live.index===0`), 'single click only selects a preview slide');
  await run(`document.querySelectorAll('#prevGrid .lrow')[2].dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`); await wait(1300);
  ok(await run(`S.live.index===2 && /Behold the cross/.test(document.querySelector('#monitor .vf-body').textContent)`), 'double-click on a preview slide sends it live');
  ok(await run(`document.querySelectorAll('#prevGrid .lrow .lh').length === 5 && document.querySelector('#prevGrid .lrow .lh').textContent.trim().length>0`), 'ledger view shows a heading bar on every slide');
  await shot('21-ledger-preview');

  // 3. song editor with a heading per slide
  await run(`editSong(S.songs.find(x=>x.id==='t1'))`); await wait(700);
  const cards = await run(`[...document.querySelectorAll('.scard .sh input')].map(i=>i.value)`);
  ok(JSON.stringify(cards) === JSON.stringify(['Verse 1', 'Chorus', 'Verse 2', 'CHORUS [x2]', 'Bridge [x2]']), 'song editor shows one heading per slide: ' + JSON.stringify(cards));
  await shot('22-song-editor');
  await run(`(()=>{ const i=document.querySelectorAll('.scard .sh input')[0]; i.value='Verse One'; i.dispatchEvent(new Event('input',{bubbles:true})); const t=document.querySelectorAll('.scard')[0].querySelector('textarea'); t.value='Amazing love\\nThat welcomes me\\nThe kindness of mercy'; t.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await run(`[...document.querySelectorAll('.editor button')].find(b=>b.textContent.startsWith('Add slide')).click()`); await wait(150);
  await run(`[...document.querySelectorAll('.ctx .mi')].find(m=>m.textContent==='Bridge').click()`); await wait(300);
  ok(await run(`document.querySelectorAll('.scard').length===6`), 'Add slide menu adds a labelled slide');
  await run(`[...document.querySelectorAll('.editor button')].find(b=>b.textContent==='Save song').click()`); await wait(700);
  const saved = await run(`(()=>{ const s=S.songs.find(x=>x.id==='t1'); return {n:s.slides.length, l:s.slides[0].label, lyr:s.lyrics.split('\\n')[0], src:s.source, prev:S.preview.slides.length}; })()`);
  ok(saved.n === 6 && saved.l === 'Verse One' && saved.src === 'user', 'song saved with structured slides ' + JSON.stringify(saved));

  // 4. multi-slide announcements with titles
  await run(`openAnnouncementEditor(null, onAnnSaved)`); await wait(500);
  await run(`(()=>{ const set=(el,v)=>{el.value=v; el.dispatchEvent(new Event('input',{bubbles:true}));}; set(document.querySelector('.editor .left input[type=text]'),'Sunday notices');
     set(document.querySelectorAll('.scard .sh input')[0],'Youth Retreat'); set(document.querySelectorAll('.scard')[0].querySelector('textarea'),'Friday 5 January, 6pm at Hope Hall.'); })()`);
  await run(`[...document.querySelectorAll('.editor button')].find(b=>b.textContent==='Add announcement').click()`); await wait(300);
  await run(`(()=>{ const set=(el,v)=>{el.value=v; el.dispatchEvent(new Event('input',{bubbles:true}));}; set(document.querySelectorAll('.scard .sh input')[1],'Choir Rehearsal'); set(document.querySelectorAll('.scard')[1].querySelector('textarea'),'Thursday 5pm, main auditorium.'); })()`);
  await run(`[...document.querySelectorAll('.editor button')].find(b=>b.textContent==='Add announcement').click()`); await wait(300);
  await run(`(()=>{ const set=(el,v)=>{el.value=v; el.dispatchEvent(new Event('input',{bubbles:true}));}; set(document.querySelectorAll('.scard .sh input')[2],'Welfare'); set(document.querySelectorAll('.scard')[2].querySelector('textarea'),'Dear brethren, we would like to remind everyone that the annual Youth Retreat will hold from Friday 5th January to Sunday 7th January at Hope Valley Camp. Registration is ongoing and the fee is 5,000 naira per person, which covers feeding and accommodation. All parents are kindly requested to sign the consent forms available at the church office before Wednesday. Thank you all for your continued support and prayers.'); document.querySelectorAll('.scard')[2].querySelector('textarea').dispatchEvent(new Event('change',{bubbles:true})); })()`); await wait(900);
  await shot('23-announcement-editor');
  await run(`[...document.querySelectorAll('.editor button')].find(b=>b.textContent==='Save').click()`); await wait(700);
  const ann = await run(`(()=>{ const a=S.announcements.find(x=>x.title==='Sunday notices'); showPreview(annItem(a)); return {n:a.slides.length, sum:a.slides[2].useSummary, slides:S.preview.slides.map(s=>({label:s.label,text:s.text,ref:s.ref}))}; })()`);
  console.log(JSON.stringify(ann.slides));
  ok(ann.n === 3 && ann.slides.length === 3 && ann.slides[1].label === 'Choir Rehearsal' && ann.slides[1].ref === 'Choir Rehearsal', 'announcement set: one slide per announcement, titled');
  ok(ann.sum === true, 'long announcement was summarised automatically');
  await run(`goLive(S.preview.slides, S.preview.item, 1)`); await wait(1300);
  ok(await run(`document.querySelector('#monitor .vf-ref').textContent==='Choir Rehearsal'`), 'announcement title is shown as the slide heading on screen');
  await run(`setTab('announcements')`); await wait(300); await shot('24-announcements-tab');

  // 5. multiple verses -> one slide per verse
  await run(`(()=>{ const it=scriptItem({book:42,chapter:3,vStart:16,vEnd:18},'KJV'); showPreview(it); goLive(S.preview.slides,it,1); })()`); await wait(1300);
  const v = await run(`({n:S.preview.slides.length, refs:S.preview.slides.map(s=>s.ref), nums:S.preview.slides.map(s=>s.verseNum), sup:document.querySelector('#monitor .vf-body sup.vn')&&document.querySelector('#monitor .vf-body sup.vn').textContent})`);
  ok(v.n === 3 && v.refs[0] === 'John 3:16 (KJV)' && v.refs[2] === 'John 3:18 (KJV)' && v.sup === '17', 'John 3:16-18 gives 3 slides with verse numbers ' + JSON.stringify(v));
  await run(`saveSettings({scripture:{breakOnVerse:false}}).then(()=>{ showPreview(S.preview.item); })`); await wait(500);
  ok(await run(`S.preview.slides.length === 1`), '"Break on new verse" off packs the verses together again');
  await run(`saveSettings({scripture:{breakOnVerse:true}}).then(()=>{ showPreview(S.preview.item); })`); await wait(300);

  // 6. resizable panes
  const before = await run(`[getComputedStyle(document.getElementById('schedule')).width, getComputedStyle(document.getElementById('live')).width, getComputedStyle(document.getElementById('resources')).height]`);
  await run(`(()=>{ const drag=(id,ax,d)=>{ const el=document.getElementById(id), r=el.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
      el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerId:7,clientX:x,clientY:y})); el.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:7,clientX:x+(ax==='x'?d:0),clientY:y+(ax==='y'?d:0)})); el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:7})); };
      drag('spl1','x',90); drag('spl2','x',-70); drag('spl3','y',-60); })()`); await wait(500);
  const after = await run(`[getComputedStyle(document.getElementById('schedule')).width, getComputedStyle(document.getElementById('live')).width, getComputedStyle(document.getElementById('resources')).height]`);
  console.log('panes', before, '->', after);
  ok(parseFloat(after[0]) - parseFloat(before[0]) > 80 && parseFloat(after[1]) - parseFloat(before[1]) > 60 && parseFloat(after[2]) - parseFloat(before[2]) > 50, 'all three dividers resize the panes (widths and height)');
  await wait(600);
  ok(await run(`S.settings.ui.layout.sched >= 380`), 'pane sizes are remembered in the settings');
  await run(`document.getElementById('spl1').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))`);
  ok(await run(`parseFloat(getComputedStyle(document.getElementById('schedule')).width) < parseFloat(${JSON.stringify(after[0])})`), 'dividers can be moved with the keyboard');
  await run(`setPreviewView('large')`); await wait(500);
  ok(await run(`document.querySelectorAll('#prevGrid .thumb').length > 0`), 'icon views available (large icons)');
  await run(`setPreviewView('ledger')`);

  // 7. light / dark theme
  await run(`document.getElementById('btnTheme').click()`); await wait(500);
  ok(await run(`document.documentElement.dataset.theme==='light' && S.settings.ui.theme==='light'`), 'Light theme applied and remembered');
  await run(`setTab('songs')`); await wait(300); await shot('25-light-theme');
  await run(`openSettings('display')`); await wait(500);
  ok(await run(`document.querySelectorAll('.fxsel').length===4 && document.querySelector('[data-key="transition.black"]').value==='fade'`), 'transition settings for slide / black / clear / logo');
  await shot('26-light-settings'); await run(`closeModal()`);
  await run(`document.getElementById('btnTheme').click()`); await wait(400);
  ok(await run(`document.documentElement.dataset.theme==='dark'`), 'switched back to the dark theme');
  // live panel menu
  await run(`document.getElementById('live').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:1200,clientY:300}))`); await wait(300);
  ok(await run(`[...document.querySelectorAll('.ctx .mi')].some(m=>m.textContent.includes('Show Reference Only'))`), 'live panel right-click menu'); await shot('27-live-menu'); await run(`ContextMenu.close()`);
};
