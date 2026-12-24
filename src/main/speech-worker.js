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

async function init({ model, cacheDir }) {
  try {
    say({ t: 'status', state: 'loading', msg: 'Loading speech engine…' });
    const tf = require('@huggingface/transformers');
    tf.env.cacheDir = cacheDir; tf.env.allowLocalModels = true;
    const files = {};
    asr = await tf.pipeline('automatic-speech-recognition', model, {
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
