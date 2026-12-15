import type { Express, NextFunction, Request, Response } from 'express';
import type Database from 'better-sqlite3';
import { KOKORO_V1_ENGLISH } from '@indus/bot-core';
import { loadVoicePref, recentTurns, recordTurn, saveVoicePref } from './conversation';
import { correctOwner, deleteOwner, ensureOwner, exportOwner, PUBLIC_PROFILE, readKnowledge, recallOwner, refreshKnowledge, rememberOwner, WORKSPACES, OWNER_RULES } from './owner';
import { prepareOutreach } from './outreach';

type Sqlite = InstanceType<typeof Database>;
type Voice = ReturnType<typeof import('@indus/bot-core').createVoiceService>;

export function registerVoiceRoutes(app: Express, deps: {
  voice: Voice;
  db: Sqlite;
  root: string;
  ownerKey: Buffer;
  runtime?: ReturnType<typeof import('./live').createLiveRuntime>;
  session: (req: Request) => string;
  requireUser: (req: Request, res: Response, next: NextFunction) => void;
}): void {
  ensureOwner(deps.db);
  refreshKnowledge(deps.db, deps.root);
  const saved = loadVoicePref(deps.db);
  if (saved) deps.voice.updateSettings(saved as Parameters<Voice['updateSettings']>[0]);

  app.get('/api/voice', deps.requireUser, (_req, res) => {
    const health = deps.voice.health();
    res.set('Cache-Control','no-store').json({
      live: Boolean(deps.runtime),
      health: {
        kokoroReady: health.kokoroReady,
        commanderReferenceReady: health.commanderReferenceReady,
        piperReady: health.piperReady,
        whisperReady: health.whisperReady,
        expressiveTokens: health.expressiveTokens,
        queueDepth: health.queueDepth,
        speaking: health.speaking,
        kokoroLoads: health.kokoroLoads,
        sharedEngine: health.sharedEngine,
      },
      assets: health.assets.map((item) => ({ id: item.id, present: item.present, kind: item.kind })),
      assignments: deps.voice.assignments(),
      agents: deps.voice.agents(),
      settings: deps.voice.settings(),
      history: deps.voice.history(),
      conversation: recentTurns(deps.db),
      kokoroVoices: KOKORO_V1_ENGLISH,
      profile: PUBLIC_PROFILE,
    });
  });

  app.post('/api/voice/settings', deps.requireUser, (req, res) => {
    const body = req.body || {};
    const settings = deps.voice.updateSettings({
      speed: body.speed === undefined ? undefined : Number(body.speed),
      pauseMs: body.pauseMs === undefined ? undefined : Number(body.pauseMs),
      breathEvery: body.breathEvery === undefined ? undefined : Number(body.breathEvery),
      language: body.language,
      handsFree: body.handsFree === true,
      commanderVoice: body.commanderVoice,
      voices: body.voices && typeof body.voices === 'object' ? body.voices : undefined,
      dictionary: Array.isArray(body.dictionary) ? body.dictionary : undefined,
    });
    saveVoicePref(deps.db, settings);
    res.json(settings);
  });

  function speakInput(req: Request, signal: AbortSignal, onChunk?: (chunk: unknown) => void, onStart?: (id: string) => void) {
    return {
      agent: String(req.body?.agent || ''),
      text: String(req.body?.text || ''),
      mood: req.body?.mood,
      priority: req.body?.priority === 'owner' ? 0 : undefined,
      onChunk,
      onStart,
      signal,
    };
  }

  function rememberSpeech(agent: string, text: string, reason: string): void {
    if (deps.runtime) return;
    recordTurn(deps.db, { agent, role: 'owner', text, detail: 'typed' });
    recordTurn(deps.db, { agent, role: 'agent', text: reason || 'No speech.', detail: 'reply' });
  }

  function speechAbort(req: Request, res: Response) {
    const controller = new AbortController();
    const untrack = deps.runtime?.track(deps.session(req), controller);
    res.on('close', () => controller.abort());
    res.on('close', () => untrack?.());
    controller.signal.addEventListener('abort', () => {
      if (!res.writableEnded) res.destroy();
    }, {once:true});
    return controller.signal;
  }

  app.post('/api/voice/speak', deps.requireUser, async (req, res) => {
    try {
      const text = String(req.body?.text || '');
      res.set('Cache-Control','no-store');
      const result = await deps.voice.speak(speakInput(req, speechAbort(req, res)));
      if (res.destroyed) return;
      rememberSpeech(String(req.body?.agent || result.agent), text, result.reason);
      res.json(result);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Speech failed.' });
    }
  });

  app.post('/api/voice/speak/stream', deps.requireUser, async (req, res) => {
    res.setHeader('content-type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-accel-buffering', 'no');
    const signal = speechAbort(req,res);
    try {
      const text = String(req.body?.text || '');
      const result = await deps.voice.speak(speakInput(req, signal, (chunk) => {
        if (signal.aborted) return;
        if (res.writableLength > 4_000_000) { res.destroy(); return; }
        res.write(`${JSON.stringify({ type: 'chunk', chunk })}\n`);
      }, (id) => {
        res.write(`${JSON.stringify({ type: 'start', id })}\n`);
      }));
      if (res.destroyed) return;
      rememberSpeech(String(req.body?.agent || result.agent), text, result.reason);
      res.write(`${JSON.stringify({ type: 'done', id: result.id, agent: result.agent, spoken: result.spoken, cancelled: result.cancelled, reason: result.reason })}\n`);
      res.end();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Speech failed.';
      if (!res.headersSent) res.status(400);
      res.write(`${JSON.stringify({ type: 'error', error: message })}\n`);
      res.end();
    }
  });

  app.post('/api/voice/cancel', deps.requireUser, (req, res) => {
    res.json({ cancelled: deps.voice.cancel(String(req.body?.id || '')) });
  });

  app.post('/api/voice/hear', deps.requireUser, (req, res) => {
    const health = deps.voice.health();
    const captured = Number(req.body?.bytes) > 0 ? ' The captured audio was discarded and was not stored.' : '';
    if (!health.whisperReady) return res.status(409).json({ error: `Speech recognition is not installed. English, Urdu, and Sindhi were not guessed from silence.${captured}` });
    return res.status(409).json({ error: `The installed recognizer has not been accepted for Urdu or Sindhi. No transcript was invented.${captured}` });
  });

  app.get('/api/owner/memory', deps.requireUser, (req, res) => {
    const workspace = String(req.query.workspace || 'personal');
    res.json({ workspace, records: recallOwner(deps.db, deps.ownerKey, workspace), workspaces: WORKSPACES, rules: OWNER_RULES });
  });

  app.post('/api/owner/memory', deps.requireUser, (req, res) => {
    const saved = rememberOwner(deps.db, deps.ownerKey, req.body || {});
    if (!saved.ok) return res.status(400).json(saved);
    return res.status(201).json(saved);
  });

  app.post('/api/owner/memory/:id/correct', deps.requireUser, (req, res) => {
    const saved = correctOwner(deps.db, deps.ownerKey, Number(req.params.id), req.body || {});
    if (!saved.ok) return res.status(400).json(saved);
    return res.json(saved);
  });

  app.delete('/api/owner/memory/:id', deps.requireUser, (req, res) => {
    const result = deleteOwner(deps.db, Number(req.params.id), String(req.query.workspace || ''));
    if (!result.ok) return res.status(404).json({ error: 'That memory was not deleted.' });
    return res.json(result);
  });

  app.get('/api/owner/export', deps.requireUser, (req, res) => {
    res.json(exportOwner(deps.db, deps.ownerKey, String(req.query.workspace || 'personal')));
  });

  app.get('/api/owner/knowledge', deps.requireUser, (_req, res) => {
    res.json({ projects: readKnowledge(deps.db) });
  });

  app.post('/api/outreach/prepare', deps.requireUser, (req, res) => {
    const result = prepareOutreach(req.body || {});
    res.status(result.ok ? 200 : 400).json(result);
  });
}
