import {expect, it, vi} from 'vitest';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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
