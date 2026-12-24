/* OBS / vMix browser-source overlay. Add  http://<this-pc>:8787/overlay?t=...  as a Browser Source (1920x1080).
   Add &lower=1 for a lower-third style caption, &bg=1 to keep the slide background. */
const q = new URLSearchParams(location.search), token = q.get('t');
const stage = new VFStage.Stage(document.getElementById('out'), {
  transparent: q.get('bg') !== '1', lower: q.get('lower') === '1', muted: true,
  resolveUrl: p => /^(data:|https?:|blob:)/.test(p) ? p : '/media?t=' + encodeURIComponent(token) + '&p=' + encodeURIComponent(p)
});
const es = new EventSource('/events?t=' + encodeURIComponent(token));
es.onmessage = e => { const m = JSON.parse(e.data); if (m.output) stage.render(m.output, true); };
