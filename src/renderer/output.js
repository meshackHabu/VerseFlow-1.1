const stage = new VFStage.Stage(document.getElementById('out'), { muted: false });
stage.render({ black: true, transition: { effect: 'cut', duration: 0 } }, false);
vf.on('output:state', s => { if (s) stage.render(s, true); });
vf.send('output:ready');
// video: play/pause, seek, volume, mute and restart come from the Live section; the screen itself shows no controls
const videoOn = () => document.querySelector('#out .vf-bg video');
vf.on('output:video-cmd', c => {
  const v = videoOn(); if (!v || !c) return;
  if (c.cmd === 'toggle') { v.paused ? v.play().catch(() => {}) : v.pause(); }
  else if (c.cmd === 'seek') { v.currentTime = Math.max(0, Math.min(v.duration || 0, +c.t || 0)); }
  else if (c.cmd === 'skip') { v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + (+c.s || 0))); }
  else if (c.cmd === 'restart') { v.currentTime = 0; v.play().catch(() => {}); }
  else if (c.cmd === 'vol') { v.volume = Math.max(0, Math.min(1, +c.v)); }
  else if (c.cmd === 'mute') { v.muted = !v.muted; }
});
setInterval(() => {
  const v = videoOn();
  vf.send('output:video-state', v ? { t: v.currentTime || 0, d: isFinite(v.duration) ? v.duration : 0, paused: v.paused, vol: v.volume, muted: v.muted, has: true } : { has: false });
}, 250);
window.addEventListener('keydown', e => { if (e.key === 'Escape') window.close(); });