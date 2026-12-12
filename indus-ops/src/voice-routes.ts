import type { Express, NextFunction, Request, Response } from 'express';
import type Database from 'better-sqlite3';
import { correctOwner, deleteOwner, ensureOwner, exportOwner, PUBLIC_PROFILE, readKnowledge, recallOwner, refreshKnowledge, rememberOwner, WORKSPACES, OWNER_RULES } from './owner';
import { prepareOutreach } from './outreach';

type Sqlite = InstanceType<typeof Database>;
type Voice = ReturnType<typeof import('@indus/bot-core').createVoiceService>;

export function registerVoiceRoutes(app: Express, deps: {
  voice: Voice;
  db: Sqlite;
  root: string;
  ownerKey: Buffer;
  requireUser: (req: Request, res: Response, next: NextFunction) => void;
}): void {
  ensureOwner(deps.db);
  refreshKnowledge(deps.db, deps.root);

  app.get('/api/voice', deps.requireUser, (_req, res) => {
    const health = deps.voice.health();
    res.json({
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
      profile: PUBLIC_PROFILE,
    });
  });

  app.post('/api/voice/settings', deps.requireUser, (req, res) => {
    const body = req.body || {};
    const settings = deps.voice.updateSettings({
      speed: Number(body.speed),
      pauseMs: Number(body.pauseMs),
      breathEvery: Number(body.breathEvery),
      language: body.language,
      handsFree: body.handsFree === true,
      commanderVoice: body.commanderVoice,
    });
    res.json(settings);
  });

  app.post('/api/voice/speak', deps.requireUser, async (req, res) => {
    try {
      const result = await deps.voice.speak({ agent: String(req.body?.agent || ''), text: String(req.body?.text || ''), mood: req.body?.mood, priority: req.body?.priority === 'owner' ? 0 : undefined });
      res.json(result);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Speech failed.' });
    }
  });

  app.post('/api/voice/cancel', deps.requireUser, (req, res) => {
    res.json({ cancelled: deps.voice.cancel(String(req.body?.id || '')) });
  });

  app.post('/api/voice/hear', deps.requireUser, (_req, res) => {
    const health = deps.voice.health();
    if (!health.whisperReady) return res.status(409).json({ error: 'Speech recognition is not installed. English, Urdu, and Sindhi were not guessed from silence.' });
    return res.status(409).json({ error: 'The installed recognizer has not been accepted for Urdu or Sindhi. No transcript was invented.' });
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
