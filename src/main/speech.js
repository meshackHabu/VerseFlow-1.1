/* Parent-side manager of the speech worker process. */
const { fork } = require('child_process');
const path = require('path');

class Speech {
  constructor(onMessage) { this.onMessage = onMessage; this.child = null; }
  start(model, cacheDir) {
    this.stop();
    const file = path.join(__dirname, 'speech-worker.js');
    this.child = fork(file, [], { execPath: process.execPath, env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }), serialization: 'advanced', stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    this.child.on('message', m => this.onMessage(m));
    this.child.on('exit', code => { if (this.child) { this.child = null; this.onMessage({ t: 'status', state: 'error', msg: 'Speech engine stopped (code ' + code + ').' }); } });
    this.child.on('error', e => this.onMessage({ t: 'status', state: 'error', msg: 'Speech engine error: ' + e.message }));
    this.child.send({ t: 'init', model, cacheDir });
  }
  audio(id, pcm) { if (this.child && this.child.connected) this.child.send({ t: 'audio', id, pcm }); }
  stop() { if (this.child) { const c = this.child; this.child = null; try { c.send({ t: 'stop' }); } catch (e) { /* ignore */ } setTimeout(() => { try { c.kill(); } catch (e) { /* ignore */ } }, 500); } }
}
module.exports = { Speech };
