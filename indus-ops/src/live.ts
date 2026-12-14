import type Database from 'better-sqlite3';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import express, { type Express, type RequestHandler } from 'express';
import { AGENT_VOICES } from '@indus/bot-core';

const live = fileURLToPath(new URL('../live/', import.meta.url));
const voices = new Map(AGENT_VOICES.map(a => [a.agent, a.voiceId]));
voices.set('nicole', 'nicole-v2');
type Job = {
  input: object;
  priority: number;
  emit: (event: Record<string, unknown>) => void;
  finish: () => void;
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
    breathEvery:hint.breathing >= 60 ? 2 : hint.breathing > 0 ? 4 : 0,
  };
}

// Single-flight process. A cancelled inference must never write to its successor.
export class LiveQueue {
  private child?: ChildProcessWithoutNullStreams;
  private active?: Job;
  private pending: Job[] = [];
  private timer?: NodeJS.Timeout;
  constructor(private idleMs = 120_000) {}

  add(job: Job) {
    if (this.pending.length >= 4) return false;
    this.pending.push(job);
    this.pending.sort((a,b) => a.priority - b.priority);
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
    old?.kill('SIGKILL');
  }
  private fail(child: ChildProcessWithoutNullStreams) {
    if (child !== this.child) return;
    const job = this.active;
    this.active = undefined;
    this.unload();
    job?.emit({type:'error', reason:'WorkerUnavailable'});
    job?.finish();
    this.run();
  }
  private run() {
    if (this.active) return;
    clearTimeout(this.timer);
    const job = this.pending.shift();
    if (!job) {
      this.timer = setTimeout(() => this.unload(), this.idleMs).unref();
      return;
    }
    this.active = job;
    if (!this.child) {
      const child = this.child = spawn(process.env.INDUS_LIVE_PYTHON || 'python3',
        ['-B', live+'worker.py'], {
          windowsHide:true,
          env:Object.fromEntries(Object.entries(process.env).filter(([key]) =>
            /^(PATH|HOME|USERPROFILE|SYSTEMROOT|TEMP|TMP|LANG|LD_LIBRARY_PATH|CUDA_VISIBLE_DEVICES|INDUS_LIVE_[A-Z_]+)$/i.test(key))),
        });
      child.stderr.resume(); // models can log sensitive transcripts
      child.on('error', () => this.fail(child));
      child.stdin.on('error', () => this.fail(child));
      child.on('exit', () => this.fail(child));
      createInterface({input:child.stdout}).on('line', line => {
        if (this.child !== child || !this.active) return;
        try {
          const event = JSON.parse(line);
          this.active.emit(event);
          if (event.type === 'done') {
            const completed = this.active;
            this.active = undefined;
            completed.finish();
            this.run();
          }
        } catch { this.fail(child); }
      });
    }
    const child = this.child;
    this.timer = setTimeout(() => this.fail(child), 120_000).unref();
    child.stdin.write(JSON.stringify(job.input)+'\n');
  }
}

export function registerLive(app: Express, auth: RequestHandler, db: InstanceType<typeof Database>) {
  const queue = new LiveQueue();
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
        breathEvery=2, wake='', text='', pcm='', warm=false, notes={}} = body;
      if (!voices.has(agent) || !['auto','en','ur','sd'].includes(language) ||
          !Array.isArray(participants) || participants.length > 5 ||
          !participants.every(a => voices.has(a) && !['nicole','commander'].includes(a)) ||
          !Array.isArray(history) || history.length > 6 ||
          !history.every(h => ['user','assistant'].includes(h.role) && typeof h.content === 'string' && h.content.length <= 500) ||
          typeof style !== 'string' || !/^(confident|calm|excited|humour|sarcasm|caring|disappointed|sad|crying|professional)$/.test(style) ||
          !Number.isInteger(breathEvery) || breathEvery < 0 || breathEvery > 8 ||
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
        // Same verification predicate as the operations API. No raw evidence spoken.
        if (!db.prepare("SELECT 1 FROM workflows WHERE id=? AND status!='cancelled'").get(body.mission))
          return res.status(404).json({error:'Mission unavailable'});
        const rows = db.prepare(`SELECT dispatches.bot_id AS agent, COUNT(*) AS total
          FROM dispatches JOIN workflows ON workflows.id=dispatches.workflow_id
          WHERE workflow_id=? AND workflows.status!='cancelled' AND dispatches.status='done'
            AND length(trim(evidence))>0 GROUP BY dispatches.bot_id`).all(body.mission) as {agent:string;total:number}[];
        let count = 0;
        for (const row of rows) {
          if (participants.includes(row.agent) && voices.has(row.agent)) {
            reports[row.agent] = 'Verified steps completed: '+row.total+'.';
            count += row.total;
          }
        }
        reports.commander = 'Mission '+body.mission+'. Verified steps for selected specialists: '+count+'.';
      }
      if (res.destroyed) return;
      const input = {agent,language,participants,style,breathEvery,wake,text,pcm,warm,reports,...hints,
        history:history.map(({role,content}:{role:string; content:string}) => ({role,content})),
        professional:body.professional === true, voices:Object.fromEntries(voices),
        notes:{actions:notes.actions || [],decisions:notes.decisions || []}};
      res.set({'Cache-Control':'no-store','X-Accel-Buffering':'no','Content-Type':'application/x-ndjson'});
      const job: Job = {input, priority:warm ? 2 : participants.length ? 1 : 0,
        emit: event => {
          if (res.writableLength > 4_000_000) { res.destroy(); return; }
          res.write(JSON.stringify(event)+'\n');
        }, finish:() => res.end()};
      res.on('close', () => queue.cancel(job));
      if (!queue.add(job)) return res.status(429).end();
      res.flushHeaders();
    } catch { if (!res.headersSent) invalid(); else res.end(); }
  });
}
