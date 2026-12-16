import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import Database from 'better-sqlite3';
import express from 'express';
import { openIntelligence } from '@indus/engine';
import { expect, it, vi } from 'vitest';
import { registerAdaptive } from '../src/adaptive';
import { createLiveRuntime, registerLive } from '../src/live';

it('streams scoped context and shared audio, then cancels on correction, deletion and sign-out', async () => {
  const root = mkdtempSync(join(tmpdir(), 'indus-flow-'));
  const fixture = join(root, 'python-fixture');
  writeFileSync(fixture, `#!/usr/bin/env python3
import io, os, sys, runpy, wave, time
sys.dont_write_bytecode = True
sys.argv = sys.argv[2:]
sys.path.insert(0, os.path.dirname(sys.argv[0]))
import runtime as rt
rt.manifest = lambda: {'kokoro': {}, 'llm': {}}
def reply(text, history, agent, style, evidence, personality):
    yield 'Fixture ready. '
    if text.endswith('slow'):
        time.sleep(10)
    yield ' '.join([record['text'] + '.' for record in (evidence or {}).get('memory', [])])
def synth(lang, text, voice, speed, variant):
    data = io.BytesIO()
    with wave.open(data, 'wb') as wav:
        wav.setparams((1,2,16000,0,'NONE',''))
        wav.writeframes(bytes([0,16])*160)
    return data.getvalue(), 'af_heart' if text.startswith('Mismatch') else voice
rt.reply = reply
rt.synth = synth
runpy.run_path(sys.argv[0],run_name='__main__')
`, {mode:0o700});
  vi.stubEnv('INDUS_LIVE_PYTHON',fixture);
  const key = randomBytes(32);
  const db = new Database(':memory:');
  const speech = createLiveRuntime();
  const app = express();
  const auth: express.RequestHandler = (_req,_res,next) => next();
  app.use(express.json());
  registerAdaptive(app, auth, root, key, speech.invalidateWorkspace);
  registerLive(app, auth, db, speech, {session:req=>req.get('x-test-session') || 'owner',root,key});
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Fixture address unavailable');
  const host = 'http://127.0.0.1:'+address.port;
  const post = (route: string, body: object, session = 'owner') => fetch(host+route,{
    method:'POST', headers:{'Content-Type':'application/json','X-Test-Session':session}, body:JSON.stringify(body),
  });
  const live = (workspace: string, text = 'Atlas objective', session?: string) =>
    post('/api/voice/live',{workspace,text,agent:'support'},session);
  const input = {kind:'goal',text:'Atlas objective alpha',classification:'owner-confirmed',confidence:.9,
    provenance:'synthetic',readers:['support']} as const;
  const waitForAudio = async (response: Response) => {
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let frames = '';
    while (!frames.includes('"type":"audio"')) {
      const frame = await reader.read();
      if (frame.done) throw new Error('Expected fixture audio');
      frames += frame.value;
    }
    return reader;
  };
  const readToEnd = async (reader: Awaited<ReturnType<typeof waitForAudio>>) => {
    while (!(await reader.read()).done) { /* Consume until completion or abort. */ }
  };
  try {
    const agency = openIntelligence(root,'agency',key);
    const id = agency.save({...input,readers:['support']});
    agency.save({...input,text:'Atlas objective restricted',readers:['commander']});
    openIntelligence(root,'personal',key).save({...input,text:'Atlas objective private',readers:['support']});
    const own = await (await live('agency')).text();
    expect(own).toContain('Atlas objective alpha');
    expect(own).toContain('"voice":"af_nicole"');
    expect(own).not.toMatch(/private|restricted/);
    expect(await (await live('personal')).text()).not.toContain('Atlas objective alpha');
    expect(agency.list()).toHaveLength(2);
    await expect(speech.synth({text:'Mismatch fixture', voiceId:'af_nicole', speed:1.10,
      signal:new AbortController().signal})).rejects.toThrow('Voice model unavailable');
    const correction = await waitForAudio(await live('agency','Atlas objective slow'));
    const corrected = await post('/api/owner/adaptive',{workspace:'agency',action:'save',id,
      input:{...input,text:'Atlas objective beta'}});
    expect(corrected.ok).toBe(true);
    await expect(readToEnd(correction)).rejects.toThrow();
    expect(await (await live('agency')).text()).toContain('Atlas objective beta');
    const deletion = await waitForAudio(await live('agency','Atlas objective slow'));
    expect((await post('/api/owner/adaptive',{workspace:'agency',action:'remove',id})).ok).toBe(true);
    await expect(readToEnd(deletion)).rejects.toThrow();
    expect(await (await live('agency')).text()).not.toContain('Atlas objective beta');
    const signedOut = await waitForAudio(await live('personal','Atlas objective slow','second-session'));
    speech.stopSession('second-session');
    await expect(readToEnd(signedOut)).rejects.toThrow();
  } finally {
    await speech.close();
    server.close();
    server.closeAllConnections();
    db.close();
    vi.unstubAllEnvs();
    rmSync(root,{recursive:true,force:true});
  }
}, 15000);
