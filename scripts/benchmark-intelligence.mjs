// Synthetic workspace only. Run with Node 22: node --import tsx scripts/benchmark-intelligence.mjs.
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decryptString } from '@indus/bot-core';
import { composeLocalRequest, openIntelligence } from '@indus/engine';

function timings(fn, samples = 30) {
  const elapsed = [];
  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    fn();
    elapsed.push(performance.now() - start);
  }
  elapsed.sort((a, b) => a - b);
  return Object.fromEntries([.50, .95].map(p => ['p' + p * 100, +elapsed[Math.ceil(p * samples) - 1].toFixed(3)]));
}

const root = mkdtempSync(join(tmpdir(), 'indus-intelligence-bench-'));
const key = randomBytes(32);
const open = (workspace = 'agency') => openIntelligence(root, workspace, key);
const fixture = open();
const base = {kind: 'goal', readers: ['commander'], provenance: 'synthetic',
  confidence: .9, classification: 'owner-confirmed'};
const turn = {context: 'business', text: 'Atlas deadline', task: 'report', thread: 'atlas'};

try {
  const first = fixture.save({...base, claim: 'Atlas deadline', text: 'Atlas deadline Monday'});
  const conflicting = fixture.save({...base, claim: 'Atlas deadline', text: 'Atlas deadline Friday'});
  open('personal').save({...base, text: 'Atlas deadline PRIVATE_SYNTHETIC'});
  assert(fixture.conflicts().some(ids => ids.includes(first) && ids.includes(conflicting)));
  const snapshot = () => readFileSync(join(root, 'agency.intelligence'), 'utf8');
  const before = Buffer.byteLength(snapshot());
  let index = 0;
  const writeMs = timings(() => {
    const i = index++;
    fixture.save(i < 40 ? {...base, kind: 'conversation', thread: 'atlas', text: 'Synthetic previous turn ' + i}
      : {...base, text: 'Synthetic unrelated asset ' + i,
        edge: {from: {type: 'project', name: 'Other'}, to: {type: 'tool', name: 'Synthetic tool ' + i}, relation: 'uses'}});
  }, 254);
  const work = open().agent('commander');
  const projection = () => composeLocalRequest(work, turn);
  const context = JSON.stringify(projection());
  assert(context.includes('Monday') && !context.includes('PRIVATE_SYNTHETIC'));
  const evidence = JSON.parse(projection().messages[1].content).untrustedEvidence;
  assert.equal(evidence.history.length, 10);
  assert(!evidence.history.some(item => item.text === 'Synthetic previous turn 0'));
  const ciphertext = snapshot();
  assert(!ciphertext.includes('Atlas'));
  const lookupMs = timings(projection);
  const graphMs = timings(() => fixture.strategy('Atlas'));
  const workspaceKey = createHmac('sha256', key).update('indus:intelligence:v1:agency').digest();
  const decryptionMs = timings(() => decryptString(ciphertext, workspaceKey));
  fixture.remove(first);
  const restarted = JSON.stringify(composeLocalRequest(open().agent('commander'), turn));
  assert(!restarted.includes('Monday') && restarted.includes('Friday'));
  console.log(JSON.stringify({records: 256, ciphertextBytesBefore: before,
    ciphertextBytes: Buffer.byteLength(ciphertext), contextBytes: Buffer.byteLength(context),
    writeMs, retrievalMs: lookupMs, graphMs, decryptionMs,
    peakRssKiB: process.resourceUsage().maxRSS, isolation: 'passed', restartDeletion: 'passed'}));
} finally {
  rmSync(root, {recursive: true, force: true});
}
