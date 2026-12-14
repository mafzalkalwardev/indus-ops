import { createHash } from 'node:crypto';
import { assessmentTools } from '@indus/bot-core';

// Generated artifacts contain catalog constants only, never observations or error text.
export function proposeImprovement(workspace: string, name: string, failures: number) {
  const tool = assessmentTools.find((spec) => spec.name === name && spec.workspaces.includes(workspace));
  if (!tool) throw Error('Unsupported review target');
  const id = createHash('sha256')
    .update(JSON.stringify([workspace, name, failures]))
    .digest('hex');
  const title = 'Review repeated ' + name + ' failures';
  const recommendation =
    'Verify availability, workspace binding and evidence freshness. Quarantine repeated failures before replay.';
  return {
    id,
    workspace,
    tool: name,
    failures,
    status: 'owner-review',
    title,
    recommendation,
    testCases: ['timeout', 'wrong workspace', 'malformed evidence', 'duplicate delivery'],
  };
}

export function prepareReview(proposal: ReturnType<typeof proposeImprovement>) {
  const { tool, title, recommendation } = proposal;
  const spec = assessmentTools.find((t) => t.name === tool)!;
  const source = `import { it } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { catalogFor } from '@indus/bot-core';
import { Assessments } from '../src/assessments';
import { saveTasks } from '../src/orchestration';

it('rejects invalid evidence and deduplicates ${tool} delivery', async () => {
  const db = new Database(':memory:');
  const scope = '${spec.workspaces[0]}';
  const engine = new Assessments(db, new Map([[scope + ':${tool}',
    async () => ({source:'synthetic' as const, value:-1, observed:Date.now()})]]));
  saveTasks(db, '${spec.agent}', catalogFor('${spec.agent}'));
  const submit = () => engine.create('fixture', [scope], 3, 'review', ['${tool}']);
  const id = submit();
  assert.equal(submit(), id);
  await engine.run();
  assert.equal(engine.report(id)?.summary.observed, 0);
  assert.equal(engine.report(id)?.tasks[0].attempts, 1);
  db.close();
});
`;
  return {
    status: 'prepared',
    published: false,
    issue: { title, body: recommendation },
    draftPR: {
      title: 'Test ' + tool + ' reader recovery',
      branch: 'review/reader-' + tool,
      body: 'Exercise rejected evidence and duplicate delivery with synthetic data. No permission or deployment changes.',
    },
    regression: { path: 'indus-ops/test/review-' + tool + '.check.ts', source },
  };
}
