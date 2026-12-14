import { createHmac } from 'node:crypto';
import { safeEqual } from '@indus/bot-core';
import type { Assessments } from './assessments';

function sign(key: Buffer, payload: unknown) {
  return createHmac('sha256', key)
    .update('indus-assessment-summary-v1\0')
    .update(JSON.stringify(payload))
    .digest('hex');
}

export function signedSummary(engine: Assessments, ownerKey: Buffer, id: string, workspace: string) {
  const report = engine.report(id);
  if (!report || report.state !== 'reported') return null;
  const scoped = report.tasks.filter((t) => t.workspace === workspace);
  if (!scoped.length) return null;
  const payload = {
    version: 1,
    id,
    workspace,
    issuedAt: Date.now(),
    finished: report.finished,
    agents: [...new Set(scoped.map((t) => t.agent))].map((agent) => {
      const tasks = scoped.filter((t) => t.agent === agent);
      const count = (source: string) => tasks.filter((t) => t.status === 'observed' && t.source === source).length;
      return {
        agent,
        api: count('api'),
        sqlite: count('sqlite'),
        snapshot: count('snapshot'),
        synthetic: count('synthetic'),
        unavailable: tasks.filter((t) => t.status !== 'observed').length,
      };
    }),
  };
  return { payload, signature: sign(ownerKey, payload) };
}

export function verifySummary(
  envelope: ReturnType<typeof signedSummary>,
  ownerKey: Buffer,
  id: string,
  workspace: string,
) {
  if (!envelope || typeof envelope.signature !== 'string' || !envelope.payload) return false;
  const { payload, signature } = envelope;
  const age = Date.now() - payload.issuedAt;
  return (
    payload.version === 1 &&
    payload.id === id &&
    payload.workspace === workspace &&
    age >= 0 &&
    age < 60000 &&
    safeEqual(signature, sign(ownerKey, payload))
  );
}
