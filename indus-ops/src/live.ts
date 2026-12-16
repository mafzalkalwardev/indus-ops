import type Database from 'better-sqlite3';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { missionReport } from './operations';
import { readFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { fileURLToPath } from 'node:url';
import express, { type Express, type RequestHandler } from 'express';
import { AGENT_VOICES, wavDurationMs } from '@indus/bot-core';
import { openIntelligence } from '@indus/engine';

const live = fileURLToPath(new URL('../live/', import.meta.url));
const voices = new Map(AGENT_VOICES.map(a => [a.agent, a.voiceId]));
voices.set('nicole', 'nicole-v2');
voices.set('nicole-expressive', 'nicole-expressive');
const nanoIdentities = new Set(['afzal-v2','nicole-v2','nicole-expressive']);
const workspaces = new Set(['personal', 'agency', 'carrier-directory', 'transports']);
const variants = new Set(['natural', 'authority', 'calm', 'cinematic']);
type Engine = 'conversation' | 'nano' | 'kokoro' | 'native';
type Event = Record<string, unknown>;
type Segment = { agent: string; voice: string; language: string; text: string; speed: number; gapMs: number; variant: string };

function withinMemoryBudget() {
  const floor = Number(process.env.INDUS_LIVE_MIN_AVAILABLE_MIB ?? 768);
  if (!Number.isFinite(floor) || floor < 0) return false;
  let available = freemem();
  if (process.platform === 'linux') {
    try {
      const match = /^MemAvailable:\s+(\d+) kB/m.exec(readFileSync('/proc/meminfo','utf8'));
      if (match) available = Number(match[1])*1024;
    } catch { /* Use the operating system free-memory estimate. */ }
  }
  return available >= floor*2**20;
}

type Job = {
  input: object;
  priority: number;
  emit: (event: Event, reply: (payload: object) => void) => void;
  finish: () => void;
  start?: () => void;
};

const tones = new Map([
  ['calm, immediate next step first','calm'], ['supportive, clarify gently','caring'],
  ['professional','professional'], ['playful','humour'], ['warm and upbeat','excited'],
  ['conversational','calm'],
]);

// Pass only presentation hints from #26. No context, survey or memory enters Python.
function presentation(body: Record<string, any>, agent: string) {
  const hint = body.expression;
  if (!hint) return {};
  if (hint.schema !== 'indus.expression.v1' || hint.voiceId !== voices.get(agent) ||
      !tones.has(hint.tone) || ![hint.intensity,hint.breathing].every(
        n => Number.isFinite(n) && n >= 0 && n <= 100)) return null;
  return {
    style:hint.intensity === 0 ? 'professional' : tones.get(hint.tone),
    breathEvery:0,
  };
}

// Single-flight process. A cancelled inference must never write to its successor.
export class LiveQueue {
  private child?: ChildProcessWithoutNullStreams;
  private retiring?: ChildProcessWithoutNullStreams;
  private retirement?: Promise<void>;
  private active?: Job;
  private requestId = "";
  private pending: Job[] = [];
  private timer?: NodeJS.Timeout;
  private ready = false;
  private closed = false;
  private bursts = 0;
  constructor(private idleMs = 120_000, private engine: Engine = 'conversation',
              private timeoutMs = engine === 'nano' ? 120_000 : engine === 'conversation' ? 240_000 : 35_000) {}

  shedIdle() {
    if (!this.active) this.unload();
  }

  status() {
    return { process: this.ready ? 'ready' : this.child ? 'starting' : this.retiring ? 'stopping' : 'idle',
      active: Boolean(this.active), queued: this.pending.length };
  }

  async close() {
    this.closed = true;
    const jobs = this.active ? [this.active, ...this.pending] : this.pending;
    this.active = undefined;
    this.pending = [];
    this.unload();
    for (const job of jobs) job.finish();
    await this.retirement;
  }

  add(job: Job) {
    if (this.closed || this.pending.length >= 4) return false;
    this.pending.push(job);
    this.run();
    return true;
  }
  cancel(job: Job) {
    this.pending = this.pending.filter(j => j !== job);
    if (this.active === job) {
      this.active = undefined;
      this.unload();
      this.run();
    }
  }
  private unload() {
    clearTimeout(this.timer);
    const old = this.child;
    this.child = undefined;
    this.ready = false;
    if (!old) return;
    this.retiring = old;
    this.retirement = new Promise(resolve => {
      old.once('close', () => {
        this.retiring = undefined;
        resolve();
        this.run();
      });
    });
    old.kill('SIGKILL');
  }
  private fail(child: ChildProcessWithoutNullStreams, exited = false) {
    if (child !== this.child) return;
    const job = this.active;
    this.active = undefined;
    if (exited) {
      this.child = undefined;
      this.ready = false;
      clearTimeout(this.timer);
    } else this.unload();
    job?.emit({type:'error', reason:'WorkerUnavailable'}, () => {});
    job?.finish();
    this.run();
  }
  private run() {
    if (this.closed || this.active || this.retiring) return;
    clearTimeout(this.timer);
    const index = this.bursts >= 3 ? 0 : this.pending.reduce(
      (best, item, at, list) => item.priority < list[best].priority ? at : best, 0);
    const [job] = this.pending.splice(index, 1);
    this.bursts = index === 0 ? 0 : this.bursts + 1;
    if (!job) {
      if (this.child) this.timer = setTimeout(() => this.unload(), this.idleMs).unref();
      return;
    }
    this.active = job;
    job.start?.();
    if (!this.child) {
      const override = this.engine === 'nano' ? process.env.INDUS_LIVE_NANO_PYTHON :
        this.engine === 'kokoro' ? process.env.INDUS_LIVE_KOKORO_PYTHON : undefined;
      const workerEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
        /^(PATH|HOME|USERPROFILE|SYSTEMROOT|TEMP|TMP|LANG|LD_LIBRARY_PATH|CUDA_VISIBLE_DEVICES|INDUS_LIVE_[A-Z_]+)$/i.test(key)));
      workerEnv.INDUS_LIVE_THREADS = process.env['INDUS_LIVE_'+this.engine.toUpperCase()+'_THREADS'] ||
        workerEnv.INDUS_LIVE_THREADS;
      const child = this.child = spawn(override || process.env.INDUS_LIVE_PYTHON || 'python3',
        ['-B', live+'worker.py', this.engine, String(process.pid)], {
          windowsHide:true,
          env:workerEnv,
        });
      child.stderr.resume(); // models can log sensitive transcripts
      child.on('error', () => this.fail(child));
      child.stdin.on('error', () => this.fail(child));
      child.on('close', () => this.fail(child, true));
      let frame = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        if (this.child !== child) return;
        frame += chunk;
        while (true) {
          const end = frame.indexOf('\n');
          if ((end < 0 ? frame.length : end) > 4_000_000) return this.fail(child);
          if (end < 0) return;
          if (!this.active) return this.fail(child);
          try {
            const {requestId, ...event} = JSON.parse(frame.slice(0, end));
            frame = frame.slice(end + 1);
            if (!this.ready) {
              if (requestId !== undefined || event.type !== 'ready' || event.engine !== this.engine) return this.fail(child);
              this.ready = true;
              this.send(child);
              continue;
            }
            if (requestId !== this.requestId || typeof event.type !== 'string') return this.fail(child);
            const job = this.active;
            const reply = (payload: object) => {
              if (this.active === job && this.child === child)
                child.stdin.write(JSON.stringify({requestId, replyTo:event.type, payload})+'\n');
            };
            job.emit(event, reply);
            if (this.child !== child) return;
            if (event.type === 'done') {
              this.active = undefined;
              job.finish();
              this.run();
            }
          } catch { return this.fail(child); }
        }
      });
    }
    const child = this.child;
    this.timer = setTimeout(() => this.fail(child), this.timeoutMs).unref();
    this.requestId = randomUUID();
    if (this.ready) this.send(child);
  }

  private send(child: ChildProcessWithoutNullStreams) {
    child.stdin.write(JSON.stringify({...this.active!.input, requestId:this.requestId})+'\n');
  }
}

export function createLiveRuntime() {
  const queues = {
    conversation: new LiveQueue(),
    kokoro: new LiveQueue(120_000, 'kokoro'),
    nano: new LiveQueue(45_000, 'nano'),
    native: new LiveQueue(60_000, 'native'),
  };
  const models = new Map<string, string>();
  const sessions = new Map<string, Set<AbortController>>();
  const workspacesInUse = new Map<string, Set<AbortController>>();
  const pressure = setInterval(() => {
    if (!withinMemoryBudget()) for (const queue of Object.values(queues)) queue.shedIdle();
  }, 5000).unref();

  function dispatch(engine: Engine, input: object, priority: number, signal: AbortSignal,
                    emit: Job['emit'], start?: () => void): Promise<void> {
    const queue = queues[engine];
    if (!withinMemoryBudget()) {
      for (const idle of Object.values(queues)) idle.shedIdle();
      emit({type:'error',reason:'ResourceBudget'}, () => {});
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const finish = () => {
        signal.removeEventListener('abort', cancel);
        resolve();
      };
      const job: Job = {input, priority, finish, emit, start};
      const cancel = () => { queue.cancel(job); finish(); };
      if (signal.aborted) return finish();
      signal.addEventListener('abort', cancel, {once:true});
      if (!queue.add(job)) {
        signal.removeEventListener('abort', cancel);
        reject(new Error('QueueFull'));
      }
    });
  }

  async function render(input: Segment, priority: number, signal: AbortSignal) {
    if (!['en','ur','sd'].includes(input.language))
      return {type:'unavailable', model:'tts', language:input.language};
    const engine = input.language !== 'en' ? 'native' :
      nanoIdentities.has(input.voice) ? 'nano' : 'kokoro';
    let result: Event = {type:'unavailable', model:engine, language:input.language};
    const start = performance.now();
    let queueMs = 0;
    await dispatch(engine, input, priority, signal, event => {
      if (event.type === 'audio' && event.agent === input.agent &&
          (input.language !== 'en' || event.voice === input.voice) &&
          typeof event.wav === 'string' && typeof event.durationMs === 'number' &&
          event.durationMs > 0) {
        result = event;
        models.set(engine, 'generated');
      } else if (event.type === 'error' || event.type === 'unavailable') {
        result = {type:'unavailable', model:engine, language:input.language};
        models.set(engine, 'unavailable');
      }
    }, () => { queueMs = performance.now()-start; });
    if (signal.aborted) throw new Error('Cancelled');
    return {...result, queueMs, workerMs:performance.now()-start-queueMs} as Event;
  }

  async function synth(input: {text: string; voiceId: string; speed: number; signal: AbortSignal; priority?: number}) {
    const event = await render({agent:'audition', voice:input.voiceId, language:'en',
      text:input.text, speed:input.speed, gapMs:0, variant:'natural'}, input.priority ?? 1, input.signal);
    if (typeof event.wav !== 'string') throw new Error('Voice model unavailable');
    const wav = Buffer.from(event.wav, 'base64');
    if (!wavDurationMs(wav)) throw new Error('Invalid voice waveform');
    return wav;
  }

  function track(sid: string, controller: AbortController, workspace?: string) {
    const scoped = workspace ? workspacesInUse.get(workspace) ?? new Set<AbortController>() : undefined;
    if (workspace && scoped) {
      workspacesInUse.set(workspace,scoped);
      scoped.add(controller);
    }
    const set = sessions.get(sid) ?? new Set();
    sessions.set(sid, set);
    set.add(controller);
    return () => {
      scoped?.delete(controller);
      if (workspace && scoped && !scoped.size) workspacesInUse.delete(workspace);
      set.delete(controller);
      if (!set.size && sessions.get(sid) === set) sessions.delete(sid);
    };
  }

  function stopSession(sid: string) {
    for (const controller of sessions.get(sid) ?? []) controller.abort();
  }

  async function warm(signal: AbortSignal, emit: (event: Event) => void) {
    for (const [key, model] of [['kokoro','kokoro'], ['nano','nano'], ['conversation','asr'],
                               ['conversation','llm']] as const) {
      if (signal.aborted) break;
      await dispatch(key, {load:model}, 2, signal, event => {
        if (!['loaded','unavailable','error'].includes(String(event.type))) return;
        models.set(model, event.type === 'loaded' ? 'loaded' : 'unavailable');
        emit({...event, model});
      });
    }
  }
  return {dispatch, render, synth, warm, track, stopSession,
    invalidateWorkspace(workspace: string) {
      for (const controller of workspacesInUse.get(workspace) ?? []) controller.abort();
    },
    async close() {
      clearInterval(pressure);
      for (const sid of sessions.keys()) stopSession(sid);
      await Promise.all(Object.values(queues).map(queue => queue.close()));
    },
    depth: () => queues.conversation.status().queued,
    status: () => Object.fromEntries(Object.entries(queues).map(([key, queue]) =>
      [key, {...queue.status(), lastModelCheck:models.get(key) ?? 'unverified'}])),
  };
}

export function registerLive(app: Express, auth: RequestHandler, db: InstanceType<typeof Database>,
    runtime: ReturnType<typeof createLiveRuntime>,
    scope: {session: (req: express.Request) => string; root: string; key: Buffer}) {
  db.exec(`CREATE TABLE IF NOT EXISTS fleet_speech (
    id TEXT PRIMARY KEY, owner_scope TEXT NOT NULL, mission INTEGER NOT NULL,
    speakers TEXT NOT NULL, state TEXT NOT NULL, audio INTEGER NOT NULL DEFAULT 0,
    started INTEGER NOT NULL, updated INTEGER NOT NULL
  );
  UPDATE fleet_speech SET state='interrupted' WHERE state IN ('generating','awaiting-playback');`);
  const activeApprovals = new Map<string, AbortController>();
  const sessionDigest = (sid: string) => createHash('sha256').update(sid).digest('hex');
  const ownerScope = (req: express.Request) => sessionDigest(scope.session(req));
  const setState = db.prepare("UPDATE fleet_speech SET state=?, updated=? WHERE id=? AND state=?");
  app.get('/api/voice/live/fleet/:mission', auth, (req,res) => {
    const id = Number(req.params.mission);
    const report = Number.isSafeInteger(id) && id > 0 ? missionReport(db,id) : null;
    if (!report || report.state === 'cancelled') return res.status(404).json({error:'Mission unavailable'});
    const speakers = AGENT_VOICES.filter(({agent}) => agent !== 'commander')
      .flatMap(({agent,name}) => {
        const verified = report.steps.filter(step => step.agent === agent && step.verified).length;
        return verified ? [{agent,name,verified}] : [];
      });
    const recent = db.prepare("SELECT speakers,state,updated FROM fleet_speech WHERE mission=? ORDER BY updated DESC LIMIT 10").all(id);
    res.set('Cache-Control','no-store').json({speakers,recent});
  });
  app.post('/api/voice/live/playback', auth, (req,res) => {
    const {id,outcome} = req.body ?? {};
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) ||
        !['played','text-only','failed','interrupted'].includes(outcome))
      return res.status(400).json({error:'Invalid playback acknowledgement'});
    const row = db.prepare("SELECT state,audio FROM fleet_speech WHERE id=? AND owner_scope=?").get(id,ownerScope(req)) as
      {state:string; audio:number} | undefined;
    if (!row) return res.status(404).json({error:'Speech approval unavailable'});
    if (row.state === outcome) return res.json({ok:true});
    if (outcome === 'interrupted' && row.state === 'generating') {
      setState.run(outcome,Date.now(),id,row.state);
      activeApprovals.get(id)?.abort();
      return res.json({ok:true});
    }
    if (row.state !== 'awaiting-playback' || (outcome === 'played' && !row.audio) ||
        (outcome === 'text-only' && row.audio))
      return res.status(409).json({error:'Playback outcome does not match the speech job'});
    setState.run(outcome,Date.now(),id,row.state);
    res.json({ok:true});
  });
  app.get('/api/voice/live/status', auth, (_req,res) => {
    res.set('Cache-Control','no-store').json({engines:runtime.status(), commander:'async-briefing',
      languages:{en:'unverified', ur:'unverified', sd:'unverified', 'ur-Latn':'text-only'}});
  });
  for (const file of ['client.mjs','capture.mjs','lab.html']) {
    app.get('/api/voice/live/'+file, auth, (_req,res) => {
      res.set('Cache-Control','no-store').sendFile(live+file);
    });
  }
  app.post('/api/voice/live', auth, express.raw({type:'application/octet-stream', limit:'1400kb'}), async (req,res) => {
    const invalid = () => res.status(400).json({error:'Invalid voice turn'});
    try {
      const body = Buffer.isBuffer(req.body) ? JSON.parse(req.body.toString('utf8')) : req.body;
      const {agent='nicole', language='auto', history=[], participants=[], style='professional',
        breathEvery=0, wake='', text='', pcm='', warm=false, notes={}, workspace='',
        speed=1.10, pauseMs=120, variant='natural'} = body;
      if (!voices.has(agent) || !['auto','en','ur','sd'].includes(language) ||
          !Array.isArray(participants) || participants.length > 5 ||
          !participants.every(a => voices.has(a) && !['nicole','nicole-expressive','commander'].includes(a)) ||
          !Array.isArray(history) || history.length > 6 ||
          !history.every(h => h && ['user','assistant'].includes(h.role) && typeof h.content === 'string' && h.content.length <= 500) ||
          typeof style !== 'string' || !/^(confident|calm|excited|humour|sarcasm|caring|disappointed|sad|crying|urgent|reassuring|warning|professional)$/.test(style) ||
          !Number.isInteger(breathEvery) || breathEvery < 0 || breathEvery > 8 ||
          (workspace !== '' && !workspaces.has(workspace)) || !variants.has(variant) ||
          typeof speed !== 'number' || !Number.isFinite(speed) || speed < .8 || speed > 1.3 ||
          !Number.isInteger(pauseMs) || pauseMs < 80 || pauseMs > 800 ||
          Number(Boolean(warm)) + Number(Boolean(participants.length)) + Number(typeof text === 'string' && Boolean(text.trim())) + Number(Boolean(pcm)) !== 1 ||
          typeof wake !== 'string' || wake.length > 32 || typeof warm !== 'boolean' ||
          typeof text !== 'string' || text.length > 1000 || typeof pcm !== 'string' || pcm.length > 1280000 ||
          (!warm && !participants.length && !text.trim() && !pcm) ||
          ![notes.actions || [],notes.decisions || []].every(a => Array.isArray(a) && a.length <= 8 &&
            a.every(v => typeof v === 'string' && v.length <= 200))) return invalid();
      const hints = presentation(body,agent);
      if (!hints || (pcm && (!/^[A-Za-z0-9+/]+={0,2}$/.test(pcm) ||
          pcm.length%4 || Buffer.from(pcm,'base64').length%2 || text))) return invalid();
      const reports: Record<string,string> = {};
      if (participants.length) {
        if (!Number.isSafeInteger(body.mission) || body.mission < 1 || pcm || text || warm) return invalid();
        const mission = missionReport(db, body.mission);
        if (!mission || mission.state === 'cancelled')
          return res.status(404).json({error:'Mission unavailable'});
        let count = 0;
        for (const agent of new Set<string>(participants)) {
          const total = mission.steps.filter(step => step.agent === agent && step.verified).length;
          if (total) reports[agent] = 'Verified steps completed: '+total+'.';
          count += total;
        }
        reports.commander = 'Mission '+body.mission+'. Verified steps for selected specialists: '+count+'.';
      }
      if (res.destroyed) return;
      const personalityAgent = agent.startsWith('nicole') ? 'support' : agent;
      const input = {agent,language,participants,style,breathEvery,wake,text,pcm,reports,...hints,
        history:history.map(({role,content}:{role:string; content:string}) => ({role,content})),
        professional:body.professional === true, voices:Object.fromEntries(voices), workspace,
        personality:AGENT_VOICES.find(item => item.agent === personalityAgent)?.personality,
        variant,speed,pauseMs,notes:{actions:notes.actions || [],decisions:notes.decisions || []}};
      if (!warm && runtime.depth() >= 4) return res.status(429).end();
      let approval: string | undefined;
      if (participants.length) {
        const now = Date.now();
        db.prepare("UPDATE fleet_speech SET state='interrupted',updated=? WHERE state IN ('generating','awaiting-playback') AND updated<?")
          .run(now,now-300_000);
        if (db.prepare("SELECT 1 FROM fleet_speech WHERE state IN ('generating','awaiting-playback') LIMIT 1").get())
          return res.status(409).json({error:'A Fleet speech round is already active'});
        approval = randomUUID();
        db.prepare("INSERT INTO fleet_speech(id, owner_scope, mission, speakers, state, started, updated) VALUES(?,?,?,?,'generating',?,?)")
          .run(approval, ownerScope(req), body.mission, JSON.stringify(['commander',...new Set(participants)]),now,now);
        db.exec("DELETE FROM fleet_speech WHERE id IN (SELECT id FROM fleet_speech ORDER BY started DESC LIMIT -1 OFFSET 200)");
      }
      const controller = new AbortController();
      const {signal} = controller;
      if (approval) activeApprovals.set(approval,controller);
      const untrack = runtime.track(scope.session(req), controller, workspace);
      res.on('close', () => controller.abort());
      signal.addEventListener('abort', () => {
        if (!res.writableEnded) {
          if (approval) setState.run('interrupted',Date.now(),approval,'generating');
          res.destroy();
        }
      }, {once:true});
      res.set({'Cache-Control':'no-store','X-Accel-Buffering':'no','Content-Type':'application/x-ndjson'});
      res.flushHeaders();
      const started = performance.now();
      const priority = participants.length ? 1 : 0;
      const emit = (event: Event) => {
        if (signal.aborted) return;
        if (res.writableLength > 4_000_000) { controller.abort(); return; }
        res.write(JSON.stringify(event)+'\n');
      };
      let audioCount = 0;
      let completed = false;
      let failed = false;
      if (approval) emit({type:'approval', id:approval});
      try {
        if (warm) {
          await runtime.warm(signal, emit);
          emit({type:'done'});
        } else {
          await runtime.dispatch('conversation', input, priority, signal, (event, reply) => {
            if (event.type === 'context') {
              try {
                if (!workspace || typeof event.text !== 'string' || event.text.length > 1000) throw new Error();
                const context = openIntelligence(scope.root, workspace, scope.key).agent(personalityAgent)
                  .context({text:event.text, task:'chat', context:workspace === 'personal' ? 'personal' : 'business'});
                const {memory, survey} = context.untrusted;
                const evidence = {
                  memory:memory.slice(0, 4).map(({id,text,classification,confidence,disputed}) => ({id,text:text.slice(0, 220),classification,confidence,disputed})),
                  survey:survey.slice(0, 3).map(({topic,stance}) => ({topic,stance,classification:'uncertain aggregate'})),
                };
                const adapted = presentation({expression:context.expression}, agent);
                reply({evidence, ...(style === 'professional' && !body.professional && adapted ? adapted : {})});
              } catch {
                emit({type:'unavailable', model:'context'});
                reply({});
              }
              return;
            }
            if (event.type === 'segment') {
              const {agent,voice,language,text,speed,gapMs,variant} = event as unknown as Segment;
              if (voices.get(agent) !== voice || typeof text !== 'string' || text.length > 300 ||
                  !['en','ur','sd','ur-Latn','unsupported'].includes(language) ||
                  typeof speed !== 'number' || speed < .8 || speed > 1.3 ||
                  !Number.isInteger(gapMs) || gapMs < 0 || gapMs > 800 || !variants.has(variant)) {
                controller.abort();
                return;
              }
              void runtime.render({agent,voice,language,text,speed,gapMs,variant}, priority, signal)
                .then(audio => {
                  if (audio.type === 'audio') audioCount++;
                  emit({...audio, ms:performance.now()-started});
                })
                .catch(() => emit({type:'unavailable', model:'tts', language}))
                .finally(() => reply({}));
              return;
            }
            if (event.type === 'error') failed = true;
            if (event.type === 'done') completed = true;
            else emit(event);
          });
          if (approval && completed) {
            db.prepare("UPDATE fleet_speech SET state='awaiting-playback',audio=?,updated=? WHERE id=? AND state='generating'")
              .run(audioCount,Date.now(),approval);
          }
          if (completed || failed) emit({type:'done'});
        }
      } catch {
        emit({type:'error', reason:'WorkerUnavailable'});
      } finally {
        if (approval) {
          activeApprovals.delete(approval);
          if (!completed) setState.run(signal.aborted ? 'interrupted' : 'failed',Date.now(),approval,'generating');
        }
        untrack();
        res.end();
      }
    } catch { if (!res.headersSent) invalid(); else res.end(); }
  });
  return (sid: string) => {
    db.prepare("UPDATE fleet_speech SET state='interrupted',updated=? WHERE owner_scope=? AND state IN ('generating','awaiting-playback')")
      .run(Date.now(),sessionDigest(sid));
  };
}
