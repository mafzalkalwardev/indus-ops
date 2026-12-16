// Synthetic loopback rehearsal. No live models, business credentials, or outbound connectors.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright-core";
import Database from "better-sqlite3";
import { FLEET_CATALOG } from "../indus-bot-core/src/catalog.ts";
import { fleetReviewWorker } from "../indus-bot-core/src/fleet-review.ts";
import { fixturePort } from "./fixture-port.mjs";

const home = await mkdtemp(join(tmpdir(), "indus-fleet-check-"));
const port = await fixturePort();
const hub = "http://127.0.0.1:" + port;
const key = () => randomBytes(32).toString("hex");
const ids = Object.keys(FLEET_CATALOG);
const agents = Object.fromEntries(ids.map(id => [id, { key: key(), workspaces: ["agency", "carrier-directory"] }]));
const env = {
  PATH: process.env.PATH, HOME: home, DATA_DIR: home, HOST: "127.0.0.1", PORT: String(port),
  INDUS_SETUP_TOKEN: "synthetic-hq", INDUS_BOT_TOKEN: key(), INDUS_LLM_PROVIDER: "mock",
  INDUS_HOLD_JOBS: "1", INDUS_EVENT_WORKSPACE: "agency", INDUS_FLEET_SYNTHETIC: "1",
  INDUS_FLEET_AGENT_KEYS: JSON.stringify(agents),
};
const children = new Set();
const worker = id => fleetReviewWorker({ HUB_URL: hub, INDUS_FLEET_AGENT_KEY: agents[id].key }, id, fetch);
let service, browser, owner;

function launch(script, vars) {
  const child = spawn(process.execPath, ["--import", "tsx", script], { env: vars, stdio: "inherit" });
  children.add(child);
  child.once("exit", () => children.delete(child));
  return child;
}
async function until(check, label, limit = 10000) {
  const deadline = Date.now() + limit;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await sleep(140);
  }
  throw Error("Timed out waiting for " + label);
}
async function start() {
  service = launch("indus-ops/src/index.ts", env);
  await until(() => fetch(hub + "/healthz").then(r => r.ok, () => false), "hub startup");
}
async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode) return;
  const exit = once(child, "exit");
  child.kill();
  await exit;
}
const request = (path, { headers = {}, body, method = body ? "POST" : "GET" } = {}) => fetch(hub + "/api/" + path, {
  headers: { "content-type": "application/json", ...headers }, method, body: JSON.stringify(body), signal: AbortSignal.timeout(6000),
});
async function ok(path, options = {}) {
  const res = await request(path, { ...options, headers: options.headers || owner });
  assert(res.ok, path + " " + res.status + " " + (!res.ok ? await res.text() : ""));
  return res.json();
}
const messages = (scope = "agency") => ok("fleet/" + scope + "/messages").then(r => r.messages);
const record = async (target, opts = {}, scope = "agency") => ok("fleet/" + scope + "/messages", {
  body: { target, requestId: randomUUID(), text: "Synthetic bounded agency review", ...opts },
});
const fleetEvent = (botId, name, payload) => ok("internal/events", {
  headers: { authorization: "Bearer " + env.INDUS_BOT_TOKEN, "x-indus-bot": botId },
  body: { botId, name, payload },
});
const screenshotDir = process.env.HQ_SCREENSHOTS;

try {
  await start();
  assert.equal((await request("fleet/agency/messages")).status, 401);
  const setup = await request("setup", { body: { username: "hq-test", password: "Synthetic-Only-1234", token: env.INDUS_SETUP_TOKEN } });
  assert.equal(setup.status, 200);
  owner = { cookie: setup.headers.get("set-cookie").split(";")[0], "x-csrf-token": (await setup.json()).csrf };
  assert.equal((await request("fleet/agency/messages", { headers: { cookie: owner.cookie }, body: {} })).status, 403);
  assert.equal((await request("internal/fleet/devops/claim", { headers: { authorization: "Bearer " + agents.monitor.key }, body: {} })).status, 403);
  for (const id of ids) {
    const open = await record(id, {}, "carrier-directory");
    assert.equal(open.delivery, "queued");
    await worker(id)();
    const found = (await messages("carrier-directory")).find(m => m.cause === open.id && m.origin === id);
    assert.equal(found?.kind, "unavailable", id + " should report its missing scoped reader");
  }
  const inquiry = await record("reports", { text: "What can you review?" });
  await worker("reports")();
  assert((await messages()).some(m => m.cause === inquiry.id && m.origin === "reports" && m.text.includes("digest (external)")));
  const transport = await record("commander", { text: "Synthetic transport private goal" }, "transports");
  assert.equal(transport.delivery, "dead");
  assert(!(await messages()).some(m => m.id === transport.id));
  assert.equal((await request("fleet/agency/messages", { headers: owner, body: {
    text: "Synthetic wrong workspace reply", target: "devops", requestId: randomUUID(), thread: transport.thread,
  } })).status, 404);

  const monitor = await fleetEvent("monitor", "sites.down", { down: 1, total: 3 });
  await fleetEvent("monitor", "sites.down", { down: 1, total: 3 });
  await fleetEvent("leads", "lead.found", { count: 1 });
  await fleetEvent("analytics", "analytics.rollup", { count: 42, utcDay: new Date().toISOString().slice(0, 10) });
  await until(async () => (await messages()).filter(m => m.kind === "observation").length === 3, "scoped event projection");

  // One real specialist service. Other credentials exercise the same shared review worker directly.
  const devPort = await fixturePort();
  const devState = join(home, "devops");
  const devops = launch("indus-devops-bot/src/index.ts", {
    ...env, DATA_DIR: devState, PORT: String(devPort), HUB_URL: hub, INDUS_FLEET_AGENT_KEY: agents.devops.key,
  });
  const incident = (await messages()).find(m => m.evidence.some(e => e.id === monitor.eventId));
  await until(async () => (await messages()).some(m => m.thread === incident.thread && m.origin === "devops"), "live DevOps service reply");
  await worker("commander")();
  assert.deepEqual((await messages()).filter(m => m.thread === incident.thread).map(m => m.origin), ["monitor", "devops", "commander"]);
  await stop(devops);

  await worker("crm")(); await worker("mailforge")();
  await worker("marketing")(); await worker("commander")();
  const draft = (await ok("fleet/drafts")).drafts[0];
  assert.equal(draft.origin, "mailforge");
  assert(draft.evidence.every(e => e.classification === "synthetic"));
  await ok("fleet/agency/drafts/" + draft.id, { body: { decision: "reviewed" } });
  assert.equal((await ok("fleet/drafts")).drafts.length, 0);
  assert.deepEqual((await messages()).filter(m => m.thread === draft.thread).map(m => m.origin), ["leads","crm","mailforge"]);
  const traffic = (await messages()).find(m => m.origin === "analytics" && m.kind === "observation");
  assert.deepEqual((await messages()).filter(m => m.thread === traffic.thread).map(m => m.origin), ["analytics","marketing","commander"]);

  const requestId = randomUUID();
  const prior = await record("devops", { requestId });
  await stop(service); await start();
  assert.equal((await record("devops", { requestId })).id, prior.id);
  assert.equal((await messages()).filter(m => m.kind === "observation").length, 3);
  await worker("devops")();
  const abandoned = await record("devops");
  const db = new Database(join(home, "hub.sqlite"));
  try {
    const payloads = db.prepare("SELECT data FROM fleet_messages").pluck().all();
    assert(payloads.every(value => value.startsWith("enc:v1:") && !value.includes("Synthetic bounded")));
    assert.equal(db.prepare("SELECT count(*) FROM dispatches WHERE status='done'").pluck().get(), 0);
    db.prepare("UPDATE fleet_messages SET delivery='leased',attempts=3,retry_at=0 WHERE id=?").run(abandoned.id);
  } finally { db.close(); }

  await until(async () => (await messages()).some(m => m.id === abandoned.id && m.delivery === "dead"), "bounded retry exhaustion");
  const brief = await ok("fleet/agency/briefing", { body: { requestId: randomUUID() } });
  assert(brief.text.startsWith("Synthetic fixture briefing."));
  const speech = "fleet/agency/speech/" + brief.id;
  assert.equal((await request(speech, { headers: owner, body: { action: "allow", auto: true } })).status, 403);
  assert.equal((await ok("fleet/agency/messages")).speaking, null);
  await ok("fleet/settings", { method: "PUT", body: { mode: "silent" } });
  assert.equal((await request(speech, { headers: owner, body: { action: "allow" } })).status, 403);
  await ok("fleet/settings", { method: "PUT", body: { mode: "ask" } });
  const fallback = await ok(speech, { body: { action: "allow" } });
  assert.equal(fallback.spoken, false);
  assert.equal((await ok("fleet/agency/messages")).speaking, null);
  await stop(service);
  const fixture = join(home, "fixture-synth");
  await writeFile(fixture, `#!/usr/bin/env python3
import base64, io, json, math, os, struct, sys, wave
print(json.dumps(dict(type="ready", engine=sys.argv[-2])), flush=True)
for line in sys.stdin:
    job = json.loads(line)
    assert job["agent"] == "audition" and job["language"] == "en"
    with open(os.path.join(os.environ["HOME"], "fixture-voices"), "a") as log:
        log.write(job["voice"] + chr(10))
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setparams((1, 2, 8000, 0, "NONE", ""))
        wav.writeframes(b"".join(struct.pack("<h", int(700 * math.sin(i / 10))) for i in range(8000)))
    marker = {"requestId": job["requestId"]}
    print(json.dumps(dict(marker, type="audio", agent=job["agent"], durationMs=1000, voice=job["voice"], wav=base64.b64encode(buf.getvalue()).decode())), flush=True)
    print(json.dumps(dict(marker, type="done")), flush=True)
`, { mode: 0o700 });
  const fakeAssets = join(home, "synthetic-assets-marker");
  await writeFile(fakeAssets, "Synthetic fixture. Contains no model weights.");
  Object.assign(env, { INDUS_HOLD_JOBS: "0", INDUS_FLEET_WORKFLOWS: "1",
    INDUS_LIVE_VOICE: "1", INDUS_LIVE_EXACT_SYNTH: "1", INDUS_LIVE_PYTHON: fixture,
    INDUS_CHATTERBOX_NANO: fakeAssets, INDUS_AFZAL_V2: fakeAssets });
  await start();

  const definition = { name: "Synthetic review gate", trigger: "manual", steps: [
    { kind: "approval", dependsOn: null, condition: "always", retries: 0 },
    { kind: "review", agent: "devops", dependsOn: 0, condition: "success", retries: 1 },
  ] };
  const workflow = "fleet/agency/workflows";
  assert.equal((await ok(workflow, { body: { definition, dryRun: true } })).executed, false);
  const saved = await ok(workflow, { body: { definition } });
  assert.equal(saved.active, false);
  const { run } = await ok(workflow + "/" + saved.id, { body: { action: "run", requestId: randomUUID(), evidenceId: incident.id } });
  const state = () => ok(workflow).then(r => r.runs.find(x => x.id === run));
  await until(async () => (await state()).steps[0].state === "approval", "workflow approval");
  assert.equal((await state()).steps[1].state, "waiting");
  await ok("fleet/agency/workflow-runs/" + run, { body: { action: "approve", position: 0 } });
  await until(async () => (await state()).steps[1].state === "queued", "approved workflow review");
  await worker("devops")();
  await until(async () => (await state()).state === "completed", "workflow completion");

  const again = await ok(workflow + "/" + saved.id, { body: { action: "run", requestId: randomUUID(), evidenceId: incident.id } });
  assert.equal((await request("fleet/transports/workflow-runs/" + again.run, { headers: owner, body: { action: "cancel" } })).status, 404);
  await ok("fleet/agency/workflow-runs/" + again.run, { body: { action: "cancel" } });
  assert.equal((await ok(workflow)).runs.find(r => r.id === again.run).state, "cancelled");

  const pending = await ok("fleet/agency/briefing", { body: { requestId: randomUUID() } });
  const audioBrief = await ok("fleet/agency/briefing", { body: { requestId: randomUUID() } });

  browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/usr/bin/chromium" });
  const page = await browser.newPage({ reducedMotion: "reduce", viewport: { width: 1440, height: 960 } });
  const browserErrors = [];
  page.on("pageerror", error => browserErrors.push(error.message));
  await page.goto(hub + "/#overview");
  await page.fill("#user", "hq-test");
  await page.fill("#pass", "Synthetic-Only-1234");
  await page.locator(".auth button").click();
  await page.locator("#out").waitFor();
  const navigationStarted = performance.now();
  await page.goto(hub + "/#overview");
  await page.locator("#fleetInvites").getByText("Boss, I have a briefing ready. May I speak?").first().waitFor();
  const navigationMs = performance.now() - navigationStarted;
  assert.equal(await page.locator("#mapbox button").count(), 19);
  const fullscreenStarted = performance.now();
  await page.click("#fleetFullscreen");
  const exitFullscreen = page.getByRole("button", { name: "Return to dashboard" });
  await exitFullscreen.waitFor();
  const fullscreenMs = performance.now() - fullscreenStarted;
  await exitFullscreen.click();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const render = await page.evaluate(async () => {
    const frames = [];
    for (let i = 0; i < 31; i++) frames.push(await new Promise(requestAnimationFrame));
    const elapsed = frames.at(-1) - frames[0];
    return { averageFps: 30000 / elapsed, heapMiB: performance.memory?.usedJSHeapSize / 2**20 || null };
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  console.log('Synthetic desktop Fleet rendering:', JSON.stringify({navigationMs, fullscreenMs, ...render}));
  await page.selectOption("#pickAgent", "devops");
  assert.equal(await page.locator("[data-id=devops]").getAttribute("aria-pressed"), "true");
  const requestBox = page.locator('[data-speech-message="' + audioBrief.id + '"]');
  await requestBox.getByRole("button", { name: "Listen", exact: true }).click();
  try {
    await page.locator("#mapbox [data-id=commander].speaking").waitFor({ timeout: 7000 });
  } catch (error) {
    console.error("Synthetic playback status", await page.locator("#fleetPlayback").innerText(), browserErrors);
    throw error;
  }
  await until(async () => (await ok("fleet/agency/messages")).speaking === "commander", "confirmed browser playback");
  assert.equal((await request("fleet/agency/speech/" + pending.id, { headers: owner, body: { action: "allow" } })).status, 409);
  const voiceLog = await import("node:fs/promises").then(fs => fs.readFile(join(home, "fixture-voices"), "utf8"));
  assert(voiceLog.trim().split("\n").every(voice => voice === "afzal-v2"));
  await page.click("#fleetStop");
  await page.locator("#mapbox [data-id=commander].speaking").waitFor({ state: "detached" });
  assert.equal((await ok("fleet/agency/messages")).speaking, null);
  await ok("fleet/agency/briefing", { body: { requestId: randomUUID() } });
  await page.locator("#fleetCompose").scrollIntoViewIfNeeded();
  await page.selectOption("#fleetTarget", "reports");
  await page.fill("#fleetText", "Synthetic browser thread");
  await page.getByRole("button", { name: "Send message" }).click();
  await until(async () => (await messages()).some(m => m.text === "Synthetic browser thread"), "browser message");
  await worker("reports")();
  await page.getByText(/Review received by reports/).waitFor({ timeout: 10000 });
  await page.selectOption("#fleetThread", "");
  await page.selectOption("#fleetWorkspace", "personal");
  await page.getByText("No messages in this view.").waitFor();
  await page.selectOption("#fleetWorkspace", "agency");
  await page.locator("#fleetInvites").getByText("Boss, I have a briefing ready. May I speak?").first().waitFor();
  if (screenshotDir) {
    await mkdir(screenshotDir, { recursive: true });
    for (const [label, width, height] of [["desktop",1440,960],["tablet",820,1080],["mobile",390,844]]) {
      await page.setViewportSize({ width, height });
      await page.locator("#fleetInvites").scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(screenshotDir, "synthetic-fleet-" + label + ".png"), fullPage: true });
    }
  }
  await page.click("#fleetStop");
  assert.equal((await ok("fleet/agency/messages")).messages.find(m => m.id === pending.id).speech, "interrupted");
  await page.locator('nav [data-go="board"]').click();
  await page.fill("#agenda", "Synthetic availability review");
  await page.locator("#boardEvidence").selectOption(incident.id);
  await page.click("#begin");
  const invitationResponse = page.waitForResponse(r => r.url().endsWith("/api/fleet/agency/messages") && r.request().method() === "POST" && r.request().postDataJSON().kind !== "decision", { timeout: 10000 });
  await page.click("#nextSpeaker");
  let invitation;
  try {
    const reply = await invitationResponse;
    const body = await reply.json();
    assert(reply.ok(), "Boardroom invitation failed: " + JSON.stringify(body));
    invitation = body;
    assert.equal(invitation.kind, "instruction");
    assert(invitation.text.includes("Synthetic availability review"));
    assert(invitation.evidence.some(e => e.source === "monitor:sites.down"), "Boardroom invitation must inherit the cited observation");
  } catch (error) {
    console.error("Boardroom status", await page.locator("#speaker").innerText(), await page.locator("#failure").innerText());
    throw error;
  }
  await until(async () => {
    await worker("commander")();
    return (await messages()).find(m => m.cause === invitation.id && m.origin === "commander");
  }, "Boardroom correlated reply");
  await page.locator("#minutes").getByText(/prioritize an availability review/i).waitFor({ timeout: 10000 });
  if (screenshotDir) await page.screenshot({ path: join(screenshotDir, "synthetic-boardroom.png"), fullPage: true });
  assert.deepEqual(browserErrors, []);
  console.log("Synthetic Fleet: 19 roles, scoped journal paths, durable delivery, owner voice controls, Boardroom replies and Chromium passed.");
} finally {
  await browser?.close();
  await Promise.all([...children].map(stop));
  await rm(home, { recursive: true, force: true });
}
