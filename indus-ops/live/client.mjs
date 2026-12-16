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
    this.playback = new Map();
    this.epoch = this.activation = this.until = 0;
    this.hide = () => { if (document.hidden) this.stop(); };
    document.addEventListener('visibilitychange', this.hide);
    this.leave = () => this.stop();
    window.addEventListener('pagehide', this.leave);
    if ('BroadcastChannel' in window) {
      this.sessionChannel = new BroadcastChannel('indus-owner-session');
      this.sessionChannel.onmessage = event => { if (event.data === 'signed-out') this.stop(); };
    }
  }
  interrupt() {
    const start = now();
    this.epoch++;
    this.request?.abort();
    this.request = null;
    if (this.approval) {
      this.acknowledge(this.approval,'interrupted',undefined,true).catch(()=>{});
      this.approval = '';
    }
    for (const node of this.sources) {
      node.stop();
      node.disconnect();
      this.playback.get(node)?.finish();
    }
    this.sources.clear();
    this.playback.clear();
    cancelAnimationFrame(this.visualFrame);
    this.visualFrame = undefined;
    this.notify({type:'playing', active:false});
    this.until = 0;
    this.notify({type:'interrupted', dispatchMs:now()-start});
  }
  closeMic() {
    this.activation++;
    clearTimeout(this.expire);
    clearTimeout(this.releaseTimer);
    if (this.gate) {
      this.gate.port.onmessage = null;
      this.gate.disconnect();
    }
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.input?.close();
    this.input = null;
    this.gate = null;
    this.notify({type:'mic', state:'off'});
  }
  mute() {
    this.closeMic();
    this.interrupt();
  }
  release() {
    if (!this.gate) { this.closeMic(); return; }
    this.gate.port.postMessage('release');
    this.releaseTimer = setTimeout(() => this.closeMic(), 250);
  }
  stop() {
    this.mute();
    this.history = [];
    this.output?.close();
    this.output = null;
    this.analyser = null;
    this.visualSamples = null;
    this.analyserConnected = false;
    this.notify({type:'ended'});
  }
  dispose() {
    this.stop();
    document.removeEventListener('visibilitychange',this.hide);
    window.removeEventListener('pagehide',this.leave);
    this.sessionChannel?.close();
  }
  async grant() {
    if (document.hidden) return false;
    const activation = this.activation;
    this.notify({type:'mic',state:'requesting'});
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio:true});
      stream.getTracks().forEach(track => track.stop());
      return activation === this.activation && !document.hidden;
    } catch {
      this.notify({type:'error',reason:'Microphone permission unavailable'});
      return false;
    } finally {
      if (activation === this.activation) this.notify({type:'mic',state:'off'});
    }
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
        else if (data.type === 'empty') this.closeMic();
        else {
          if (this.options().pushToTalk) this.closeMic();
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
  async play(event, epoch, start) {
    const ctx = this.output;
    const decodeStart = now();
    const buffer = await ctx.decodeAudioData(Uint8Array.from(atob(event.wav), x=>x.charCodeAt(0)).buffer);
    const decodeMs = now() - decodeStart;
    if (epoch !== this.epoch) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    this.analyser ||= ctx.createAnalyser();
    if (!this.analyserConnected) {
      this.analyser.connect(ctx.destination);
      this.analyserConnected = true;
    }
    source.connect(this.analyser);
    const at = Math.max(ctx.currentTime+.015, this.until);
    const gap = this.until ? Math.max(0,at-this.until)*1000 : 0;
    this.until = at + buffer.duration + event.gapMs/1000;
    this.sources.add(source);
    let resolve;
    const finished = new Promise(done => { resolve = done; });
    const finish = () => {
      this.sources.delete(source);
      this.playback.delete(source);
      if (epoch === this.epoch && !this.playback.size) this.notify({type:'playing', active:false});
      resolve();
    };
    this.playback.set(source, {finish, finished, agent:event.agent, at});
    source.onended = () => {
      source.disconnect();
      finish();
    };
    source.start(at);
    this.visualize(epoch);
    this.notify({type:'scheduled', estimatedMs:now()-start+(at-ctx.currentTime)*1000,
      deviceLatencyMs:((ctx.baseLatency || 0)+(ctx.outputLatency || 0))*1000, underrunMs:gap, decodeMs});
  }
  visualize(epoch) {
    if (this.visualFrame !== undefined) return;
    const samples = this.visualSamples ||= new Float32Array(this.analyser.fftSize);
    const frame = () => {
      this.visualFrame = undefined;
      if (epoch !== this.epoch || !this.playback.size) return;
      let active;
      for (const playback of this.playback.values()) {
        if (playback.at > this.output.currentTime) break;
        active = playback;
      }
      if (active) {
        this.analyser.getFloatTimeDomainData(samples);
        const amplitude = Math.sqrt(samples.reduce((sum, value) => sum+value*value, 0)/samples.length);
        this.notify({type:'playing', active:true, agent:active.agent, amplitude});
      }
      if (epoch === this.epoch) this.visualFrame = requestAnimationFrame(frame);
    };
    this.visualFrame = requestAnimationFrame(frame);
  }
  acknowledge(id, outcome, signal, keepalive = false) {
    return fetch('/api/voice/live/playback', {method:'POST', signal, keepalive,
      headers:{'Content-Type':'application/json','X-CSRF-Token':this.csrf},
      body:JSON.stringify({id,outcome})});
  }
  async turn(input, start=now()) {
    this.interrupt();
    if (document.hidden) return;
    const epoch = this.epoch;
    const opts = this.options();
    const controller = this.request = new AbortController();
    const scope = JSON.stringify([opts.agent, opts.workspace || '', Boolean(opts.remember)]);
    const history = opts.remember && this.scope === scope ? this.history : [];
    this.scope = scope;
    this.history = history;
    let question = '', answer = '', done = false, failed = false, approval = '', audioCount = 0;
    try {
      this.output ||= new AudioContext({latencyHint:'interactive'});
      await this.output.resume();
      if (epoch !== this.epoch) return;
      const response = await fetch('/api/voice/live', {
        method:'POST', signal:controller.signal,
        headers:{'Content-Type':'application/octet-stream','X-CSRF-Token':this.csrf},
        body:JSON.stringify({...opts,...input,history})
      });
      if (response.status === 429) {
        this.notify({type:'error', reason:'Speech queue full. Try again.'});
        return;
      }
      if (response.status === 409) {
        this.notify({type:'error',reason:'A Fleet speech round is already active.'});
        return;
      }
      if (!response.ok || !response.body) throw Error('Request failed');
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
          if (event.type === 'approval') this.approval = approval = event.id;
          if (event.type === 'audio') {
            await this.play(event,epoch,start);
            audioCount++;
          }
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
      if (approval) {
        await Promise.all([...this.playback.values()].map(playback=>playback.finished));
        if (epoch !== this.epoch) return;
        const played = await this.acknowledge(approval,failed ? 'failed' : audioCount ? 'played' : 'text-only',
          controller.signal);
        if (!played.ok) throw Error('Playback acknowledgement failed');
        this.approval = '';
        this.notify({type:'playback', outcome:failed ? 'failed' : audioCount ? 'played' : 'text-only'});
      }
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
