const stage = new VFStage.Stage(document.getElementById('out'), { muted: false });
stage.render({ black: true, transition: { effect: 'cut', duration: 0 } }, false);
vf.on('output:state', s => { if (s) stage.render(s, true); });
vf.send('output:ready');
window.addEventListener('keydown', e => { if (e.key === 'Escape') window.close(); });
