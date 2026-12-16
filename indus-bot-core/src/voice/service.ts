import { randomBytes } from 'node:crypto';
import { probeVoiceAssets, type VoicePaths } from './assets';
import { planDelivery, silenceFor, type DeliverySettings, type Mood } from './delivery';
import { applyPronunciation, DEFAULT_PRONUNCIATIONS, type Pronunciation } from './pronounce';
import { AGENT_VOICES, assignmentReport, voiceFor, AFZAL_V2, KOKORO_V1_ENGLISH, type AgentVoice } from './registry';
import { wavDurationMs } from './wav';

export type SynthRequest = {
  text: string;
  voiceId: string;
  engine: 'chatterbox-nano' | 'kokoro' | 'piper';
  speed: number;
  signal: AbortSignal;
  priority?: number;
};

export type Synth = (request: SynthRequest) => Promise<Buffer>;

export type VoiceChunk = {
  seq: number;
  kind: 'speech' | 'silence' | 'withheld';
  text: string;
  wavBase64: string;
  durationMs: number;
};

export type SpeakResult = {
  id: string;
  agent: string;
  voiceId: string;
  engine: string;
  cancelled: boolean;
  spoken: boolean;
  reason: string;
  chunks: VoiceChunk[];
  stripped: string[];
  withheld: string[];
  durationMs: number;
};

type Job = {
  id: string;
  priority: number;
  agent: string;
  abort: AbortController;
  run: () => Promise<SpeakResult>;
  resolve: (result: SpeakResult) => void;
};

const DEFAULT_SETTINGS: DeliverySettings & { language: 'auto' | 'en' | 'ur' | 'sd'; handsFree: boolean; commanderVoice: string } = {
  speed: 1.10,
  pauseMs: 120,
  breathEvery: 0,
  language: 'auto',
  handsFree: false,
  commanderVoice: AFZAL_V2,
};

let kokoroLoads = 0;

export function kokoroLoadCount(): number {
  return kokoroLoads;
}

export function resetVoiceRuntime(): void {
  kokoroLoads = 0;
}

export function createVoiceService(options: {
  paths?: VoicePaths;
  synth?: Synth;
  maxConcurrent?: number;
  maxQueue?: number;
  managed?: boolean;
} = {}) {
  const maxConcurrent = options.maxConcurrent ?? 1;
  const maxQueue = options.maxQueue ?? 8;
  let settings = { ...DEFAULT_SETTINGS };
  let dictionary: Pronunciation[] = [...DEFAULT_PRONUNCIATIONS];
  const specialistVoices: Record<string, string> = {};
  const cache = new Map<string, Buffer>();
  let cacheBytes = 0;
  let cacheHits = 0;
  let cacheMisses = 0;
  let sharedKokoro: { id: 'kokoro'; loads: number } | null = null;
  const queue: Job[] = [];
  const running = new Map<string, Job>();
  let active = 0;
  const history: SpeakResult[] = [];

  function kokoro() {
    if (!sharedKokoro) {
      kokoroLoads += 1;
      sharedKokoro = { id: 'kokoro', loads: kokoroLoads };
    }
    return sharedKokoro;
  }

  function health() {
    const assets = options.paths ? probeVoiceAssets(options.paths) : probeVoiceAssets();
    return {
      ...assets,
      kokoroLoads: kokoro().loads,
      sharedEngine: true,
      queueDepth: queue.length,
      speaking: [...running.values()].map((job) => job.agent),
      maxConcurrent,
      cacheHits,
      cacheMisses,
      cacheEntries: cache.size,
      cacheBytes,
    };
  }

  function rememberWav(key: string, wav: Buffer): void {
    const previous = cache.get(key);
    if (previous) cacheBytes -= previous.length;
    cache.delete(key);
    cache.set(key, wav);
    cacheBytes += wav.length;
    while (cache.size > 32 || cacheBytes > 2_000_000) {
      const oldest = cache.keys().next().value;
      if (!oldest) break;
      const buf = cache.get(oldest);
      cache.delete(oldest);
      if (buf) cacheBytes -= buf.length;
    }
  }

  function spokenVoice(agent: AgentVoice): AgentVoice {
    if (agent.agent === 'commander') return { ...agent, voiceId: AFZAL_V2 };
    const chosen = specialistVoices[agent.agent];
    if (chosen && (KOKORO_V1_ENGLISH as readonly string[]).includes(chosen)) return { ...agent, voiceId: chosen };
    return agent;
  }

  function pump() {
    while (active < maxConcurrent && queue.length) {
      queue.sort((left, right) => left.priority - right.priority);
      const job = queue.shift();
      if (!job) return;
      active += 1;
      running.set(job.id, job);
      job.run().then(job.resolve).catch(() => {
        job.resolve({ id: job.id, agent: job.agent, voiceId: '', engine: 'none', cancelled: job.abort.signal.aborted, spoken: false, reason: job.abort.signal.aborted ? 'Cancelled.' : 'Speech failed.', chunks: [], stripped: [], withheld: [], durationMs: 0 });
      }).finally(() => {
        active -= 1;
        running.delete(job.id);
        pump();
      });
    }
  }

  function enqueue(job: Job): Promise<SpeakResult> {
    if (queue.length >= maxQueue) return Promise.reject(new Error('Voice queue is full.'));
    return new Promise((resolve) => {
      job.resolve = (result) => {
        history.unshift(options.managed ? {...result, chunks: []} : result);
        history.splice(20);
        resolve(result);
      };
      queue.push(job);
      pump();
    });
  }

  async function render(agent: AgentVoice, text: string, mood: Mood, signal: AbortSignal, priority: number, onChunk?: (chunk: VoiceChunk) => void, registeredOnly = false): Promise<SpeakResult> {
    const status = options.paths ? probeVoiceAssets(options.paths) : probeVoiceAssets();
    const plan = planDelivery(text, settings, mood, status.expressiveTokens, settings.language, options.managed ? 155 : undefined);
    const chunks: VoiceChunk[] = [];
    let spoken = false;
    let unavailable = false;
    const englishReady = Boolean(options.managed) || (agent.engine === 'chatterbox-nano' ? status.commanderReferenceReady : (status.kokoroReady || (!registeredOnly && status.piperReady)));
    const missingFiles = agent.engine === 'chatterbox-nano'
      ? 'The accepted AFZAL V2 reference is not available on this machine.'
      : registeredOnly ? 'The registered Kokoro voice is unavailable.' : 'Kokoro and Piper are not available on this machine.';
    let reason = !englishReady
      ? missingFiles
      : options.synth
        ? 'No speakable English was in that text.'
        : 'The speech files are on this machine, but no synthesizer is configured.';
    const engine: SpeakResult['engine'] = agent.engine === 'chatterbox-nano'
      ? 'chatterbox-nano'
      : options.managed || status.kokoroReady ? 'kokoro' : !registeredOnly && status.piperReady ? 'piper' : 'none';
    if (agent.engine === 'kokoro' || engine === 'kokoro') kokoro();
    const synth = options.synth;
    const synthEngine: 'chatterbox-nano' | 'kokoro' | 'piper' = engine === 'piper' || engine === 'chatterbox-nano' ? engine : 'kokoro';
    let seq = 0;
    const push = (chunk: VoiceChunk) => {
      chunks.push(chunk);
      onChunk?.(chunk);
    };
    for (const piece of plan.pieces) {
      if (signal.aborted) {
        return { id: '', agent: agent.agent, voiceId: agent.voiceId, engine, cancelled: true, spoken, reason: 'Cancelled.', chunks, stripped: plan.stripped, withheld: plan.withheld, durationMs: chunks.reduce((sum, chunk) => sum + chunk.durationMs, 0) };
      }
      if (piece.kind === 'silence') {
        if (!englishReady || !synth || (options.managed && !spoken)) continue;
        const wav = silenceFor(piece.pauseMs);
        push({ seq: seq++, kind: 'silence', text: '', wavBase64: wav.toString('base64'), durationMs: piece.pauseMs });
        continue;
      }
      if (!piece.speakable) {
        push({ seq: seq++, kind: 'withheld', text: piece.text, wavBase64: '', durationMs: 0 });
        continue;
      }
      if (!englishReady || !synth) {
        push({ seq: seq++, kind: 'withheld', text: piece.text, wavBase64: '', durationMs: 0 });
        continue;
      }
      const spokenText = applyPronunciation(piece.text, dictionary, 'en');
      const key = `${synthEngine}|${agent.voiceId}|${piece.speed}|${spokenText}`;
      let wav = cache.get(key);
      if (wav) {
        cacheHits += 1;
        cache.delete(key);
        cache.set(key, wav);
      } else {
        try {
          wav = await synth({ text: spokenText, voiceId: agent.voiceId, engine: synthEngine, speed: piece.speed, signal, priority });
        } catch (error) {
          if (!options.managed && !signal.aborted) throw error;
          if (signal.aborted) break;
          unavailable = true;
          reason = 'Voice model unavailable. Showing text only.';
          push({ seq: seq++, kind: 'withheld', text: piece.text, wavBase64: '', durationMs: 0 });
          continue;
        }
        if (signal.aborted) {
          return { id: '', agent: agent.agent, voiceId: agent.voiceId, engine, cancelled: true, spoken, reason: 'Cancelled.', chunks, stripped: plan.stripped, withheld: plan.withheld, durationMs: chunks.reduce((sum, chunk) => sum + chunk.durationMs, 0) };
        }
        cacheMisses += 1;
        if (!options.managed) rememberWav(key, wav);
      }
      spoken = true;
      reason = 'Spoke with the configured engine.';
      push({ seq: seq++, kind: 'speech', text: spokenText, wavBase64: wav.toString('base64'), durationMs: wavDurationMs(wav) });
    }
    if (spoken && unavailable) reason = 'Some speech was unavailable. See the withheld text.';
    else if (spoken && plan.withheld.length) reason = 'English spans were spoken. Urdu or Sindhi spans were not sent to an English voice.';
    else if (spoken) reason = 'Spoke with the configured engine.';
    else if (plan.withheld.length && englishReady && synth) reason = 'Urdu or Sindhi spans were not sent to an English voice.';
    return {
      id: '',
      agent: agent.agent,
      voiceId: agent.voiceId,
      engine,
      cancelled: signal.aborted,
      spoken,
      reason: signal.aborted ? 'Cancelled.' : reason,
      chunks,
      stripped: plan.stripped,
      withheld: plan.withheld,
      durationMs: chunks.reduce((sum, chunk) => sum + chunk.durationMs, 0),
    };
  }

  return {
    health,
    assignments: assignmentReport,
    agents: () => AGENT_VOICES.map((item) => ({ ...spokenVoice(item), selected: item.agent !== 'commander' || settings.commanderVoice === AFZAL_V2 })),
    settings() { return { ...settings, dictionary, voices: { ...specialistVoices } }; },
    updateSettings(patch: Partial<typeof settings> & { voices?: Record<string, string>; dictionary?: Pronunciation[] }, nextDictionary?: Pronunciation[]) {
      settings = {
        ...settings,
        speed: clamp(finiteOr(patch.speed, settings.speed), 0.8, 1.3),
        pauseMs: Math.round(clamp(finiteOr(patch.pauseMs, settings.pauseMs), 80, 800)),
        breathEvery: Math.round(clamp(finiteOr(patch.breathEvery, settings.breathEvery), 0, 6)),
        language: patch.language === 'auto' || patch.language === 'en' || patch.language === 'ur' || patch.language === 'sd' ? patch.language : settings.language,
        handsFree: patch.handsFree === undefined ? settings.handsFree : patch.handsFree === true,
        commanderVoice: AFZAL_V2,
      };
      const incoming = nextDictionary || patch.dictionary;
      if (incoming) {
        const next: Pronunciation[] = [];
        for (const entry of incoming) {
          if (!entry || !/^[A-Za-z][A-Za-z0-9 .-]{0,40}$/.test(entry.term) || !entry.say || entry.say.length > 80) continue;
          const at = next.findIndex((item) => item.term.toLowerCase() === entry.term.toLowerCase());
          if (at >= 0) next[at] = { term: entry.term, say: entry.say };
          else next.push({ term: entry.term, say: entry.say });
        }
        dictionary = next.slice(0, 40);
      }
      if (patch.voices) {
        for (const [agent, voiceId] of Object.entries(patch.voices)) {
          if (agent === 'commander') continue;
          if ((KOKORO_V1_ENGLISH as readonly string[]).includes(String(voiceId))) specialistVoices[agent] = String(voiceId);
        }
      }
      return this.settings();
    },
    history() { return history.map((item) => ({ id: item.id, agent: item.agent, spoken: item.spoken, reason: item.reason, durationMs: item.durationMs })); },
    speak(input: { agent: string; text: string; mood?: Mood; priority?: number; registeredOnly?: boolean; onChunk?: (chunk: VoiceChunk) => void; onStart?: (id: string) => void; signal?: AbortSignal }) {
      const base = voiceFor(input.agent);
      const agent = base ? spokenVoice(base) : null;
      if (!agent) return Promise.reject(new Error('Unknown agent voice.'));
      const text = String(input.text || '').trim();
      if (!text || text.length > 2000) return Promise.reject(new Error('Speech needs 1 to 2000 characters.'));
      const id = randomBytes(8).toString('hex');
      const abort = new AbortController();
      const priority = input.priority ?? (input.agent === 'commander' ? 1 : 2);
      const job: Job = {
        id,
        priority,
        agent: agent.agent,
        abort,
        resolve: () => undefined,
        run: async () => {
          const result = await render(agent, text, input.mood || 'professional', abort.signal, priority, input.onChunk, input.registeredOnly);
          result.id = id;
          return result;
        },
      };
      if (input.signal?.aborted) abort.abort();
      const forwardAbort = () => { this.cancel(id); };
      input.signal?.addEventListener('abort', forwardAbort, {once:true});
      input.onStart?.(id);
      return enqueue(job).finally(() => input.signal?.removeEventListener('abort', forwardAbort));
    },
    cancel(id = ''): boolean {
      const target = id || [...running.values()][0]?.id || queue[0]?.id || '';
      if (!target) return false;
      const waiting = queue.findIndex((job) => job.id === target);
      if (waiting >= 0) {
        const [job] = queue.splice(waiting, 1);
        job.resolve({ id: target, agent: job.agent, voiceId: '', engine: 'none', cancelled: true, spoken: false, reason: 'Cancelled before it started.', chunks: [], stripped: [], withheld: [], durationMs: 0 });
        return true;
      }
      const current = running.get(target);
      if (!current) return false;
      current.abort.abort();
      return true;
    },
  };
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}
