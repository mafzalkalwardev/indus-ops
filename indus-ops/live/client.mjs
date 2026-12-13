const now = () => performance.now();
function encode(data) {
  let binary = '';
  const bytes = new Uint8Array(data.buffer);
  for (let i=0;i<bytes.length;i+=16384) binary += String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(binary);
}

export class LiveSession {
  constructor(csrf, notify, options) {
    this.csrf = csrf;
    this.notify = notify;
    this.options = options;
    this.sources = new Set();
    this.history = [];
    this.epoch = this.activation = this.until = 0;
    this.hide = () => { if (document.hidden) this.stop(); };
    document.addEventListener('visibilitychange', this.hide);
    this.leave = () => this.stop();
    window.addEventListener('pagehide', this.leave);
  }
  interrupt() {
    const start = now();
    this.epoch++;
    this.request?.abort();
    this.request = null;
    for (const node of this.sources) {
      node.stop();
      node.disconnect();
    }
    this.sources.clear();
    this.until = 0;
    this.notify({type:'interrupted', dispatchMs:now()-start});
  }
  mute() {
    this.activation++;
    clearTimeout(this.expire);
    if (this.gate) {
      this.gate.port.onmessage = null;
      this.gate.disconnect();
    }
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.input?.close();
    this.input = null;
    this.interrupt();
    this.notify({type:'mic', state:'off'});
  }
  stop() {
    this.mute();
    this.history = [];
    this.output?.close();
    this.output = null;
    this.notify({type:'ended'});
  }
  dispose() {
    this.stop();
    document.removeEventListener('visibilitychange',this.hide);
    window.removeEventListener('pagehide',this.leave);
  }
  async listen() {
    this.mute();
    if (document.hidden) return;
    const activation = this.activation;
    this.notify({type:'mic', state:'requesting'});
    try {
      this.output ||= new AudioContext({latencyHint:'interactive'});
      await this.output.resume();
      if (activation !== this.activation) return;
      const stream = await navigator.mediaDevices.getUserMedia({audio:{
        echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1
      }});
      if (activation !== this.activation || document.hidden) {
        stream.getTracks().forEach(t=>t.stop());
        return;
      }
      this.stream = stream;
      this.notify({type:'mic',state:'on'});
      this.expire = setTimeout(()=>this.stop(), 300000);
      stream.getAudioTracks()[0].onended = () => {
        if (activation === this.activation) this.stop();
      };
      const input = this.input = new AudioContext({sampleRate:16000});
      await input.audioWorklet.addModule(new URL('./capture.mjs', import.meta.url));
      if (activation !== this.activation) return;
      this.gate = new AudioWorkletNode(input, 'indus-gate', {
        numberOfOutputs:0, processorOptions:{hold:this.options().hold || 640}
      });
      this.gate.port.onmessage = ({data}) => {
        if (activation !== this.activation) return;
        if (data.type === 'start') this.interrupt();
        else {
          this.notify({type:'endpoint', silenceMs:data.silenceMs, samples:data.pcm.length});
          this.turn({pcm:encode(data.pcm)},now()-data.silenceMs);
        }
      };
      input.createMediaStreamSource(stream).connect(this.gate);
      await input.resume();
    } catch {
      if (activation === this.activation) {
        this.stop();
        this.notify({type:'error',reason:'Microphone unavailable'});
      }
    }
  }
  async play(event, epoch, start, speed) {
    const ctx = this.output;
    const buffer = await ctx.decodeAudioData(Uint8Array.from(atob(event.wav), x=>x.charCodeAt(0)).buffer);
    if (epoch !== this.epoch) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = speed;
    source.connect(ctx.destination);
    const at = Math.max(ctx.currentTime+.015, this.until);
    const gap = this.until ? Math.max(0,ctx.currentTime-this.until)*1000 : 0;
    this.until = at + buffer.duration/speed + event.gapMs/1000;
    this.sources.add(source);
    source.onended = () => this.sources.delete(source);
    source.start(at);
    this.notify({type:'scheduled', estimatedMs:now()-start+(at-ctx.currentTime)*1000, underrunMs:gap});
  }
  async turn(input, start=now()) {
    this.interrupt();
    if (document.hidden) return;
    const epoch = this.epoch;
    const opts = this.options();
    const controller = this.request = new AbortController();
    const speed = Math.min(1.25,Math.max(.8,Number(opts.speed)||1));
    const history = opts.remember && this.agent === opts.agent ? this.history : [];
    this.agent = opts.agent;
    this.history = history;
    let question = '', answer = '', done = false, failed = false;
    try {
      this.output ||= new AudioContext({latencyHint:'interactive'});
      await this.output.resume();
      const response = await fetch('/api/voice/live', {
        method:'POST', signal:controller.signal,
        headers:{'Content-Type':'application/octet-stream','X-CSRF-Token':this.csrf},
        body:JSON.stringify({...opts,...input,history})
      });
      if (!response.ok) throw Error('Request failed');
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending = '';
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        pending += part.value;
        const lines = pending.split('\n');
        pending = lines.pop();
        for (const line of lines) {
          if (epoch !== this.epoch) return;
          const event = JSON.parse(line);
          if (event.type === 'audio') await this.play(event,epoch,start,speed);
          if (epoch !== this.epoch) return;
          if (event.type === 'owner') question = event.text;
          if (event.type === 'sentence') answer += event.text+' ';
          if (event.type === 'done') done = true;
          if (event.type === 'error') failed = true;
          delete event.wav;
          this.notify({...event, receivedMs:now()-start});
        }
      }
      if (epoch !== this.epoch) return;
      if (!done) throw Error('Incomplete stream');
      if (question && answer && !failed && opts.remember) {
        this.history = [...history,{role:'user',content:question.slice(0,500)},
          {role:'assistant',content:answer.slice(0,500)}].slice(-4);
      }
    } catch {
      if (epoch !== this.epoch) return;
      this.mute();
      this.notify({type:'error',reason:'Connection or playback failed. Reconnect manually.'});
    }
  }
}
