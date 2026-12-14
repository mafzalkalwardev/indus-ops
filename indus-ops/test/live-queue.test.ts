import {expect, it, vi} from 'vitest';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ChildProcess} from 'node:child_process';
import {LiveQueue} from '../src/live';

it('rejects stale worker frames, restarts and isolates cancelled turns', async () => {
  const dir = mkdtempSync(join(tmpdir(),'test-live-'));
  const worker = join(dir,'fixture');
  writeFileSync(worker, `#!/usr/bin/env python3
import sys,json
for line in sys.stdin:
    job = json.loads(line)
    key = 'stale' if job['text']=='failed' else job['requestId']
    print(json.dumps(dict(type='done', requestId=key)),flush=True)
`, {mode:0o700});
  const queue = new LiveQueue(10);
  const events: unknown[] = [];
  const turn = (text: string) => new Promise<void>(finish => {
    expect(queue.add({input:{text}, priority:0, emit:e => events.push(e), finish})).toBe(true);
  });
  try {
    vi.stubEnv('INDUS_LIVE_PYTHON',worker);
    await turn('failed');
    const cancelled = {input:{text:'cancel'}, priority:0, emit:() => events.push('cancelled'), finish:()=>{}};
    queue.add(cancelled);
    queue.cancel(cancelled);
    await turn('next');
    expect(events).toEqual([{type:'error',reason:'WorkerUnavailable'}, {type:'done'}]);
  } finally {
    vi.unstubAllEnvs();
    rmSync(dir, {recursive:true, force:true});
  }
});

it('waits for a cancelled worker to exit before starting the next turn', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'test-live-retire-'));
  const worker = join(dir, 'fixture');
  writeFileSync(worker, `#!/usr/bin/env python3
import json, sys
for line in sys.stdin:
    job = json.loads(line)
    print(json.dumps(dict(type='done', requestId=job['requestId'])), flush=True)
`, {mode: 0o700});
  const queue = new LiveQueue(10);
  const kill = vi.spyOn(ChildProcess.prototype, 'kill').mockReturnValue(true);
  const spawn = vi.spyOn(ChildProcess.prototype as ChildProcess & {spawn(options: unknown): number}, 'spawn');
  let child: ChildProcess | undefined;
  try {
    vi.stubEnv('INDUS_LIVE_PYTHON', worker);
    const cancelled = {input: {}, priority: 0, emit: vi.fn(), finish: vi.fn()};
    queue.add(cancelled);
    queue.cancel(cancelled);
    child = kill.mock.contexts[0] as ChildProcess;
    const finish = vi.fn();
    const next = new Promise<void>(resolve => {
      queue.add({input: {}, priority: 0, emit: vi.fn(), finish: () => { finish(); resolve(); }});
    });
    expect(spawn).toHaveBeenCalledTimes(1);
    // The worker can answer while its simulated termination is held. Its frame
    // must be ignored and the successor must remain queued.
    const stdout = child.stdout!;
    await new Promise<void>(resolve => stdout.once('data', () => resolve()));
    expect(finish).not.toHaveBeenCalled();
    expect(cancelled.emit).not.toHaveBeenCalled();
    kill.mockRestore();
    child.kill('SIGKILL');
    await next;
    expect(finish).toHaveBeenCalledOnce();
  } finally {
    kill.mockRestore();
    spawn.mockRestore();
    child?.kill('SIGKILL');
    vi.unstubAllEnvs();
    rmSync(dir, {recursive: true, force: true});
  }
});
