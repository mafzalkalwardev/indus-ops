import { createHmac } from 'node:crypto';
import path from 'node:path';
import express from 'express';
import { openIntelligence, registry } from '@indus/engine';

// Owner-only host for the portable personality and survey engine (#18).
// The engine opens no endpoint of its own. This module is the trusted host
// code its contract asks for: the workspace comes from the URL and is checked
// by the engine, the key never leaves the hub, and models, bots and request
// bodies cannot pick an agent's audience or grant themselves access.

import { WORKSPACES as scopes } from './owner';
export const WORKSPACES = scopes.map(scope => scope.id);
export const SURVEY_CONSENT = 'independent-and-approved';

type Deps = {
  ownerKey: Buffer;
  dataDir: string;
  requireUser: express.RequestHandler;
  invalidateWorkspace?: (workspace: string) => void;
};

// A separate key for the engine store, derived from the hub's owner key, so
// hub memory and engine snapshots never share key material.
export function engineKey(ownerKey: Buffer): Buffer {
  return createHmac('sha256', ownerKey).update('indus:engine-master:v1').digest();
}

// Under the hub's DATA_DIR, which every release upgrade and rollback keeps.
// The engine's own default (<cwd>/indus-home/data) is not on the preserved
// list, so an upgrade merge would delete it.
export function intelligenceRoot(dataDir: string): string {
  return path.join(dataDir, 'intelligence');
}

function clientError(error: unknown): { status: number; message: string } {
  const message = error instanceof Error ? error.message : String(error);
  if ((error as NodeJS.ErrnoException)?.code === 'EEXIST') return { status: 409, message: 'Another change to this workspace is in progress. Try again.' };
  const known: Record<string, number> = {
    'Invalid workspace or key': 404,
    'Unknown agent': 404,
    'Unsupported survey audience': 404,
    'Unknown proposal': 404,
    'Unknown version': 400,
    'Invalid presentation settings': 400,
    'Invalid anonymous survey': 400,
    'Conflicting ballot': 409,
    'Stale proposal': 409,
    'Owner approval required': 400,
  };
  if (Object.hasOwn(known, message)) return { status: known[message], message };
  return { status: 500, message: 'Intelligence request failed.' };
}

export function registerIntelligence(app: express.Express, deps: Deps) {
  const root = intelligenceRoot(deps.dataDir);
  const key = engineKey(deps.ownerKey);
  const open = (workspace: string) => openIntelligence(root, workspace, key);
  const raw = express.raw({ type: ['text/csv', 'application/zip', 'application/octet-stream'], limit: '1mb' });

  function handle(fn: (req: express.Request) => unknown | Promise<unknown>): express.RequestHandler {
    return async (req, res) => {
      try {
        res.json({ ok: true, ...(await fn(req) as object) });
      } catch (error) {
        const { status, message } = clientError(error);
        res.status(status).json({ error: message });
      }
    };
  }

  app.get('/api/v1/workspaces/:workspace/intelligence', deps.requireUser, handle((req) => {
    const owner = open(req.params.workspace);
    return {
      workspace: req.params.workspace,
      personalities: registry().map((base) => {
        const now = owner.personality(base.agent);
        return { agent: base.agent, name: base.name, role: base.role, version: now.version, settings: now.settings, voice: base.voice };
      }),
      proposals: owner.proposals(),
      survey: owner.surveyStatus(),
    };
  }));

  app.post('/api/v1/workspaces/:workspace/personality/:agent/proposals', deps.requireUser, handle((req) => {
    const settings = req.body?.settings;
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw Error('Invalid presentation settings');
    return { id: open(req.params.workspace).agent(req.params.agent).propose(settings) };
  }));

  app.post('/api/v1/workspaces/:workspace/proposals/:id', deps.requireUser, handle((req) => {
    if (typeof req.body?.approve !== 'boolean') throw Error('Owner approval required');
    const personality = open(req.params.workspace).review(req.params.id, req.body.approve) ?? null;
    if (req.body.approve) deps.invalidateWorkspace?.(req.params.workspace);
    return { personality };
  }));

  app.post('/api/v1/workspaces/:workspace/personality/:agent/rollback', deps.requireUser, handle((req) => {
    const version = Number(req.body?.version);
    if (!Number.isInteger(version)) throw Error('Unknown version');
    const personality = open(req.params.workspace).rollback(req.params.agent, version);
    deps.invalidateWorkspace?.(req.params.workspace);
    return { personality };
  }));

  // Body is the CSV or one-CSV ZIP itself. The consent header is the owner's
  // statement that participants were independent and the import is approved.
  app.post('/api/v1/workspaces/:workspace/survey', deps.requireUser, raw, handle(async (req) => {
    if (req.get('x-indus-survey-consent') !== SURVEY_CONSENT) throw Error('Owner approval required');
    const mode = req.query.mode === 'replace' ? 'replace' : req.query.mode === 'incremental' || req.query.mode === undefined ? 'incremental' : '';
    if (!mode || !Buffer.isBuffer(req.body)) throw Error('Invalid anonymous survey');
    const owner = open(req.params.workspace);
    const result = await owner.importSurvey(req.body, { independentAndApproved: true, mode });
    deps.invalidateWorkspace?.(req.params.workspace);
    return { ...result, survey: owner.surveyStatus() };
  }));

  app.put('/api/v1/workspaces/:workspace/survey/readers', deps.requireUser, handle((req) => {
    const readers = req.body?.readers;
    if (!Array.isArray(readers) || !readers.every((r) => typeof r === 'string')) throw Error('Unknown agent');
    const owner = open(req.params.workspace);
    owner.shareSurvey(readers);
    deps.invalidateWorkspace?.(req.params.workspace);
    return { survey: owner.surveyStatus() };
  }));

  app.delete('/api/v1/workspaces/:workspace/survey', deps.requireUser, handle((req) => {
    const owner = open(req.params.workspace);
    owner.deleteSurvey();
    deps.invalidateWorkspace?.(req.params.workspace);
    return { survey: owner.surveyStatus() };
  }));
}
