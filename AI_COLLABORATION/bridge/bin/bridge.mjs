import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAudit } from '../src/audit.mjs';
import { createMockAdapter } from '../src/adapters.mjs';
import { discover } from '../src/discover.mjs';
import { runOnce } from '../src/orchestrator.mjs';
import { openQueue } from '../src/queue.mjs';
import { readInbox } from '../src/transport.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const args = process.argv.slice(2);
const command = args[0];
const project = value('--project') || 'indus-ops';
const repo = value('--repo') || 'mafzalkalwardev/indus-ops';
const state = value('--state') || path.join(root, 'AI_COLLABORATION', 'bridge', 'state');
const inbox = value('--inbox') || path.join(root, 'AI_COLLABORATION', 'inbox');
const outbox = value('--outbox') || path.join(root, 'AI_COLLABORATION', 'outbox');

function value(flag) {
  const index = args.indexOf(flag);
  return index === -1 ? '' : args[index + 1] || '';
}

const queue = openQueue(state, project);
const audit = createAudit(path.join(state, project, 'audit.jsonl'));

if (command === 'pause') {
  queue.pause();
  audit.append({ type: 'pause', project });
  console.log(`Paused ${project}.`);
} else if (command === 'resume') {
  queue.resume();
  audit.append({ type: 'resume', project });
  console.log(`Resumed ${project}.`);
} else if (command === 'kill') {
  queue.kill();
  audit.append({ type: 'kill', project });
  console.log(`Killed ${project}. Queued work will not run.`);
} else if (command === 'discover') {
  const issues = args.includes('--github') ? githubIssues(repo) : [];
  const found = discover({ queue, repo, inboxTasks: readInbox(inbox), issues });
  audit.append({ type: 'discover', project, accepted: found.accepted.length, rejected: found.rejected.length, created: found.accepted.filter((item) => item.created).length });
  console.log(JSON.stringify({
    accepted: found.accepted.map((item) => ({ id: item.task.id, created: item.created })),
    rejected: found.rejected.map((item) => item.rejected),
  }, null, 2));
} else if (command === 'run') {
  const outcome = runOnce({ queue, audit, adapter: createMockAdapter(), outbox });
  console.log(JSON.stringify({ held: outcome.held, ran: outcome.ran.map((task) => ({ id: task.id, status: task.status })) }, null, 2));
} else {
  console.log('Commands: discover, run, pause, resume, kill. Flags: --project --state --inbox --outbox --github');
  process.exit(command ? 2 : 0);
}

function githubIssues(repository) {
  const raw = execFileSync('gh', ['issue', 'list', '--repo', repository, '--label', 'ai-bridge-task', '--state', 'open', '--limit', '1000', '--json', 'number,title,body'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const issues = JSON.parse(raw).map((issue) => ({ ...issue, repository }));
  if (issues.length === 1000) {
    console.error('Issue list hit 1000. Refusing to drop any past that page.');
    process.exit(1);
  }
  return issues;
}
