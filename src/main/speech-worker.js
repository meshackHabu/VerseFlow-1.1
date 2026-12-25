/*
 * Offline speech-to-text worker (separate process so a native-library crash can never take the presentation down).
 * Runs Whisper through @huggingface/transformers (onnxruntime-node). The model is downloaded once, then cached.
 * Protocol (parent <-> child, advanced serialization):
 *   parent -> {t:'init', model, cacheDir} | {t:'audio', id, pcm:Float32Array(16 kHz mono)} | {t:'stop'}
 *   child  -> {t:'status', state:'loading'|'ready'|'error', msg, progress?} | {t:'text', id, text, ms}
 */
let asr = null, busy = false;
const queue = [];
const say = m => { try { process.send(m); } catch (e) { /* parent gone */ } };

/** the problems in a cached model folder: an empty or non-model file, a web page or a Git LFS pointer saved instead of the model, or broken JSON */
function badFiles(dir) {
  const bad = [];
  const walk = d => {
    let list = []; try { list = require('fs').readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const n of list) {
      const p = require('path').join(d, n.name);
      if (n.isDirectory()) { walk(p); continue; }
      const fs = require('fs'), size = fs.statSync(p).size;
      if (/\.onnx$/i.test(n.name)) {
        const fd = fs.openSync(p, 'r'), head = Buffer.alloc(40); fs.readSync(fd, head, 0, 40, 0); fs.closeSync(fd);
        const txt = head.toString('utf8');
        if (size < 100 * 1024) bad.push(n.name + ' is only ' + size + ' bytes');
        else if (/^\s*</.test(txt) || txt.startsWith('version https://git-lfs')) bad.push(n.name + ' is a web page, not a model');
      } else if (/\.json$/i.test(n.name)) {
        try { JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { bad.push(n.name + ' is not valid JSON'); }
      }
    }
  };
  walk(dir);
  return bad;
}
async function init({ model, cacheDir }) {
  try {
    say({ t: 'status', state: 'loading', msg: 'Loading speech engine…' });
    const tf = require('@huggingface/transformers');
    tf.env.cacheDir = cacheDir; tf.env.allowLocalModels = true;
    const files = {};
    const make = () => tf.pipeline('automatic-speech-recognition', model, {
      dtype: 'q8',
      progress_callback: p => {
        if (p.file) files[p.file] = p;
        if (p.status === 'progress' && p.total) {
          const all = Object.values(files).filter(f => f.total);
          const loaded = all.reduce((a, f) => a + (f.loaded || 0), 0), total = all.reduce((a, f) => a + f.total, 0);
          say({ t: 'status', state: 'loading', msg: 'Downloading speech model…', progress: total ? loaded / total : 0 });
        }
      }
    });
    const fs = require('fs'), path = require('path');
    const dir = path.join(cacheDir, ...model.split('/'));
    const why = badFiles(dir);
    if (why.length) {
      say({ t: 'status', state: 'loading', msg: 'The saved speech model is damaged (' + why[0] + '). Downloading it again…' });
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* nothing to remove */ }
    }
    try { asr = await make(); }
    catch (first) {
      // a damaged file that slipped through (for example an interrupted download): remove the model and download it once more
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* nothing to remove */ }
      say({ t: 'status', state: 'loading', msg: 'The speech model could not be loaded (' + (first && first.message || first) + '). Downloading it again…' });
      try { asr = await make(); }
      catch (second) {
        throw new Error('the model could not be downloaded or read (' + (second && second.message || second) + '). '
          + 'Check that this computer can reach huggingface.co (a firewall, antivirus or proxy can block it). Then press Voice again. '
          + 'The model folder is ' + dir + '; delete it if it still exists after a failed attempt.');
      }
    }
    say({ t: 'status', state: 'ready', msg: 'Listening engine ready' });
    pump();
  } catch (e) {
    say({ t: 'status', state: 'error', msg: 'Speech engine failed to start: ' + (e && e.message || e) + '. If this is the first run, check the internet connection (the model is downloaded once).' });
  }
}
async function pump() {
  if (busy || !asr) return;
  busy = true;
  while (queue.length) {
    const job = queue.shift(), t0 = Date.now();
    try { const out = await asr(job.pcm); say({ t: 'text', id: job.id, text: (out.text || '').trim(), ms: Date.now() - t0 }); }
    catch (e) { say({ t: 'status', state: 'error', msg: 'Transcription error: ' + e.message }); }
  }
  busy = false;
}
process.on('message', m => {
  if (m.t === 'init') init(m);
  else if (m.t === 'audio') { queue.push({ id: m.id, pcm: m.pcm }); while (queue.length > 3) queue.shift(); pump(); }   // never fall far behind real time
  else if (m.t === 'stop') process.exit(0);
});
process.on('disconnect', () => process.exit(0));