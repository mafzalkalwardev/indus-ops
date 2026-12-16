// The browser resamples the microphone into a 16 kHz AudioContext.
export class Gate {
  constructor(send, hesitation = 640) {
    this.send = send;
    this.hold = Math.max(300, Math.min(1300, hesitation));
    this.floor = .003;
    this.reset();
  }
  reset() {
    this.frames = [];
    this.quiet = this.loud = 0;
    this.open = false;
  }
  frame(samples) {
    let power = 0;
    for (const x of samples) power += x*x;
    const rms = Math.sqrt(power / samples.length);
    const speech = rms > Math.max(.012, this.floor * (this.open ? 2 : 3.5));
    if (!this.open && !speech) this.floor = .96*this.floor + .04*rms;
    this.frames.push(samples);
    if (!this.open) {
      if (this.frames.length > 10) this.frames.shift();
      this.loud = speech ? this.loud+1 : 0;
      if (this.loud < 3) return;
      this.open = true;
      this.send({type:'start'});
    }
    this.quiet = speech ? 0 : this.quiet+20;
    // Hold short hesitations longer. Retain 100 ms of trailing silence for ASR.
    const limit = this.frames.length*20 - this.quiet < 800 ? this.hold+200 : this.hold;
    if (this.quiet < limit && this.frames.length < 1500) return;
    this.finish();
  }
  finish() {
    if (!this.open) { this.send({type:'empty'}); this.reset(); return; }
    const n = this.frames.length - Math.max(0, this.quiet/20 - 5);
    const pcm = new Int16Array(n*320);
    for (let i=0;i<n;i++) {
      for (let j=0;j<320;j++) pcm[i*320+j] = Math.max(-1,Math.min(1,this.frames[i][j]))*32767;
    }
    this.send({type:'end', pcm, silenceMs:this.quiet});
    this.reset();
  }
}
if (typeof AudioWorkletProcessor !== 'undefined') {
  registerProcessor('indus-gate', class extends AudioWorkletProcessor {
    constructor(options) {
      super();
      this.buf = new Float32Array(320);
      this.pos = 0;
      this.gate = new Gate(e => this.port.postMessage(e), options.processorOptions.hold);
      this.port.onmessage = ({data}) => { if (data === 'release') this.gate.finish(); };
    }
    process(inputs) {
      for (const x of inputs[0][0] || []) {
        this.buf[this.pos++] = x;
        if (this.pos === 320) {
          this.gate.frame(this.buf);
          this.pos = 0;
          this.buf = new Float32Array(320);
        }
      }
      return true;
    }
  });
}
