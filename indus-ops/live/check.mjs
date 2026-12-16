import { fixturePort } from '../../scripts/fixture-port.mjs';
// Run against a disposable hub created by this test only. No microphone input.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { Gate } from './capture.mjs';
import Database from 'better-sqlite3';

const frames = [];
const gate = new Gate(e=>frames.push(e));
function feed(n,x) {
  for(let i=0;i<n;i++) gate.frame(new Float32Array(320).fill(x));
}
feed(30,.002);
feed(2,.1);
feed(15,0);
assert.equal(frames.length,0);
feed(20,.1);
feed(15,.001);
feed(25,.12);
feed(33,0);
assert.deepEqual(frames.map(x=>x.type),['start','end']);
assert.equal(frames[1].silenceMs,640);

const tmp = mkdtempSync(join(tmpdir(),'indus-live-'));
const token = randomBytes(24).toString('hex');
const port = await fixturePort();
const base = 'http://127.0.0.1:'+port;
const child = spawn(process.execPath,['--import','tsx','indus-ops/src/index.ts'],{
  env:{PATH:process.env.PATH,HOME:tmp,DATA_DIR:tmp,PORT:port,HOST:'127.0.0.1',
    COOKIE_SECURE:'0',INDUS_SETUP_TOKEN:token,INDUS_LIVE_VOICE:'1',INDUS_LIVE_MODELS:tmp},
  stdio:['ignore','pipe','inherit']
});
let browser;
try {
  await Promise.race([once(child.stdout,'data'), once(child,'exit').then(()=>{throw Error('hub exit')})]);
  const mic = Buffer.alloc(44+16000*2*3);
  mic.write('RIFF'); mic.write('WAVEfmt ',8); mic.write('data',36);
  for(const [i,v] of [[4,mic.length-8],[16,16],[20,65537],[24,16000],[28,32000],[32,1048578],[40,mic.length-44]]) mic.writeUInt32LE(v,i);
  for(let i=8000;i<22000;i++) mic.writeInt16LE(Math.round(10000*Math.sin(i/7)),44+i*2);
  writeFileSync(join(tmp,'mic.wav'),mic);
  browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium',
    args:['--use-file-for-fake-audio-capture='+join(tmp,'mic.wav'),'--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  const page = await browser.newPage();
  const api = page.request;
  const url = base+'/api/voice/live';
  assert.equal((await api.post(url,{data:{text:'hi'}})).status(),401);
  const setup = await api.post(base+'/api/setup',{data:{username:'lab',password:token,token}});
  assert.equal(setup.status(),200);
  const headers = {'x-csrf-token':(await setup.json()).csrf};
  assert.equal((await api.post(url,{data:{text:'hi'}})).status(),403);
  assert.equal((await api.post(url,{headers,data:{text:'hi',agent:'unknown'}})).status(),400);
  const expression = {schema:'indus.expression.v1',tone:'playful',intensity:90,breathing:80,voiceId:'af_nicole'};
  const hint = {agent:'support',text:'Hello',expression};
  const answer = await api.post(url,{headers,data:hint});
  const unavailable = await answer.text();
  assert.match(unavailable,/"model":"llm"/);
  assert(!/scripted|I’m listening/.test(unavailable));
  assert.equal((await api.post(url,{headers,data:{...hint,agent:'commander'}})).status(),400);
  assert.equal((await api.post(url,{headers,data:{pcm:'QQ=='}})).status(),400);
  const db = new Database(join(tmp,'hub.sqlite'));
  db.exec(`INSERT INTO workflows(id,event_id,name,event_name,status,created_at,updated_at)
    VALUES(1,'a','lab','lab','done','today','today');
    INSERT INTO dispatches(event_id,workflow_id,step_index,bot_id,task,reason,idempotency_key,depends_json,status,attempts,next_attempt_at,created_at,updated_at,evidence)
    VALUES('a',1,0,'monitor','read','lab','x','[]','done',1,'now','now','now','private result')`);
  db.close();
  const result = await api.post(url,{headers,data:{participants:['monitor','seo'],mission:1,reports:{seo:'fabricated'}}});
  const report = await result.text();
  assert(!/fabricated|private result/.test(report));
  assert.match(report,/Verified steps completed: 1/);
  assert.match(report,/"missing":\["seo"\]/);
  const round = report.trim().split('\n').map(line=>JSON.parse(line)).find(e=>e.type==='approval');
  assert(round.id);
  assert.equal((await api.post(url+'/playback',{headers,data:{id:round.id,outcome:'played'}})).status(),409);
  assert.equal((await api.post(url+'/playback',{headers,data:{id:round.id,outcome:'text-only'}})).status(),200);
  const fleet = await (await api.get(url+'/fleet/1')).json();
  assert.equal(fleet.speakers[0].agent,'monitor');
  assert.equal(fleet.recent[0].state,'text-only');
  page.on('pageerror',error=>console.error(error.message));
  await page.goto(url+'/lab.html');
  await page.waitForFunction(()=>document.querySelector('#agent').options.length>2);
  await page.fill('#text','Hello');
  await page.press('#text','Enter');
  await page.waitForFunction(()=>document.querySelector('#log').textContent.includes('unavailable'));
  assert.equal(await page.locator('#listen').isDisabled(),true);
  await page.click('#grant');
  const micButton = page.locator('#listen');
  await page.waitForFunction(()=>!document.querySelector('#listen').disabled);
  await micButton.focus();
  await page.keyboard.down('Space');
  await page.waitForFunction(()=>document.querySelector('#mic').textContent.endsWith(' on'));
  await page.waitForFunction(()=>
    document.querySelector('#log').textContent.includes('endpoint'),null,{timeout:8000});
  await page.keyboard.up('Space');
  await page.waitForFunction(()=>document.querySelector('#mic').textContent.endsWith(' off'));
  assert.equal(await page.textContent('#mic'),'Microphone off');
  const timings = [];
  for(let i=0;i<20;i++) {
    const start = performance.now();
    const response = await api.post(url,{headers,data:{text:'A short test.'}});
    const events = (await response.text()).trim().split('\n').map(line=>JSON.parse(line));
    assert.equal(events.at(-1).type,'done');
    assert(events.some(e=>e.type==='unavailable'));
    timings.push(performance.now()-start);
  }
  timings.sort((a,b)=>a-b);
  console.log('20 warm missing-model HTTP turns (ms)', {p50:timings[9],p95:timings[18]});
  const metrics = await page.evaluate(async () => {
    const {LiveSession} = await import('./client.mjs');
    const events = [];
    const session = new LiveSession('',e=>events.push(e),()=>({}));
    const ctx = session.output = new AudioContext();
    await ctx.resume();
    const data = new Uint8Array(3244);
    const view = new DataView(data.buffer);
    for(const [i,text] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']]) data.set(new TextEncoder().encode(text),i);
    for(const [i,v] of [[4,3236],[16,16],[20,65537],[24,16000],[28,32000],[32,1048578],[40,3200]]) view.setUint32(i,v,true);
    for(let i=0;i<1600;i++) view.setInt16(44+i*2,2000*Math.sin(i/6),true);
    const audio = {wav:btoa(String.fromCharCode(...data)),gapMs:40};
    for(let i=0;i<12;i++) {
      await session.play(audio,session.epoch,performance.now());
      const stale = session.play(audio,session.epoch,performance.now());
      session.interrupt();
      await stale;
      if(session.sources.size) throw Error('stale playback');
    }
    const burst = new LiveSession('', () => {}, () => ({}));
    burst.output = ctx;
    const requestFrame = window.requestAnimationFrame;
    const cancelFrame = window.cancelAnimationFrame;
    const pending = new Set();
    let frameId = 0;
    window.requestAnimationFrame = () => { pending.add(++frameId); return frameId; };
    window.cancelAnimationFrame = id => pending.delete(id);
    try {
      for (let i = 0; i < 8; i++) await burst.play(audio, burst.epoch, performance.now());
      if (pending.size !== 1) throw Error('Queued clips created multiple visual timers');
      burst.interrupt();
      if (pending.size || burst.sources.size) throw Error('Visual timer survived interruption');
    } finally {
      burst.output = null;
      burst.dispose();
      window.requestAnimationFrame = requestFrame;
      window.cancelAnimationFrame = cancelFrame;
    }
    session.dispose();
    return events;
  });
  assert.equal(metrics.filter(e=>e.type==='scheduled').length,12);
  await page.goto(base+'/#board');
  await page.waitForFunction(()=>document.querySelector('#speechMission')?.checkVisibility());
  await page.fill('#speechMission','1');
  await page.click('#loadSpeech');
  await page.locator('#pendingSpeech input[value=monitor]').check();
  await page.click('#allowSpeech');
  await page.waitForFunction(()=>document.querySelector('#speechStatus')?.textContent.includes('text-only'));
  assert.match(await page.textContent('#speechTranscript'),/Verified steps completed: 1/);
  console.log('Synthetic capture, HTTP auth, meeting evidence, typed session and 12 WAV cancellation cycles passed',
    {maxStopDispatchMs:Math.max(...metrics.map(e=>e.dispatchMs||0)),
      maxDecodeMs:Math.max(...metrics.map(e=>e.decodeMs||0)), queuedClips:8, visualTimers:1});
} finally {
  await browser?.close();
  child.kill();
  if (child.exitCode === null && !child.signalCode) await once(child,'exit');
  rmSync(tmp,{recursive:true,force:true});
}
