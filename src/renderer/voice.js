/* Microphone capture + simple voice-activity detection. Emits 16 kHz mono segments (one phrase each) for the speech engine. */
(function (root) {
  const WORKLET = `class Tap extends AudioWorkletProcessor {
    constructor(){ super(); this.buf = new Float32Array(1600); this.n = 0; }
    process(inputs){ const c = inputs[0][0]; if(!c) return true;
      for (let i=0;i<c.length;i++){ this.buf[this.n++]=c[i]; if(this.n===1600){ this.port.postMessage(this.buf.slice(0)); this.n=0; } }
      return true; } }
    registerProcessor('tap', Tap);`;

  class VoiceInput {
    /** o: {onSegment(Float32Array), onLevel(0..1), onError(msg)} */
    constructor(o) { this.o = o; this.reset(); }
    reset() { this.pre = []; this.seg = []; this.speech = 0; this.quiet = 0; this.noise = 0.004; this.active = false; }
    static async devices() {
      try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop()); } catch (e) { /* permission prompt declined */ }
      return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput').map(d => ({ id: d.deviceId, label: d.label || 'Microphone' }));
    }
    async start(deviceId) {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined, channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
      this.ctx = new AudioContext({ sampleRate: 16000 });
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      await this.ctx.audioWorklet.addModule(url); URL.revokeObjectURL(url);
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.node = new AudioWorkletNode(this.ctx, 'tap');
      this.node.port.onmessage = e => this._frame(e.data);
      src.connect(this.node);                               // not connected to the speakers: no echo
      this.reset();
    }
    stop() {
      try { if (this.node) this.node.disconnect(); if (this.ctx) this.ctx.close(); if (this.stream) this.stream.getTracks().forEach(t => t.stop()); } catch (e) { /* ignore */ }
      this.node = this.ctx = this.stream = null;
    }
    _frame(f) {                                              // one 100 ms frame
      let sum = 0; for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
      const rms = Math.sqrt(sum / f.length);
      this.noise = rms < this.noise ? rms : this.noise * 0.995 + rms * 0.005;
      const loud = rms > Math.max(this.noise * 3, 0.012);
      if (this.o.onLevel) this.o.onLevel(Math.min(1, rms * 9));
      if (!this.active) {
        this.pre.push(f); if (this.pre.length > 3) this.pre.shift();
        if (loud) { this.active = true; this.seg = this.pre.slice(); this.pre = []; this.speech = 1; this.quiet = 0; }
        return;
      }
      this.seg.push(f);
      if (loud) { this.speech++; this.quiet = 0; } else this.quiet++;
      if (this.quiet >= 6 || this.seg.length >= 60) this._flush();         // 0.6 s pause, or 6 s of continuous speech
    }
    _flush() {
      const frames = this.seg, speech = this.speech;
      this.seg = []; this.active = false; this.speech = 0; this.quiet = 0;
      if (speech < 3) return;                                                // clicks and coughs
      const pcm = new Float32Array(frames.length * 1600);
      frames.forEach((f, i) => pcm.set(f, i * 1600));
      this.o.onSegment(pcm);
    }
  }
  root.VoiceInput = VoiceInput;
})(self);
