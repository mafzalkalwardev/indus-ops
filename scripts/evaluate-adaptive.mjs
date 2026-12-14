import { fixturePort } from "./fixture-port.mjs";
// Synthetic, deterministic integration checks. No inference, no production configuration.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const dir = mkdtempSync(join(tmpdir(), "indus-check-"));
const token = () => randomBytes(20).toString("hex");
const env = {
  PATH: process.env.PATH,
  HOME: dir,
  DATA_DIR: dir,
  HOST: "127.0.0.1",
  PORT: await fixturePort(),
  INDUS_SETUP_TOKEN: token(),
  INDUS_SSO_SECRET: token(),
  INDUS_BOT_TOKEN: token(),
  INDUS_LLM_PROVIDER: "mock",
  COOKIE_SECURE: "0",
};
const opts = { cwd: new URL("../indus-ops/", import.meta.url), env };
const hub = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], opts);
const local = (...args) =>
  execFileSync(
    process.execPath,
    ["--import", "tsx", "src/local-owner.ts", ...args],
    { ...opts, stdio: "pipe" },
  );
const api = "/api/owner/adaptive";
const headers = { "content-type": "application/json" };
async function post(path, body, status = 200) {
  const res = await fetch("http://127.0.0.1:" + env.PORT + path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  assert.equal(res.status, status);
  if (path === api && status === 200)
    assert.equal(res.headers.get("cache-control"), "no-store");
  if (path === "/api/setup")
    headers.cookie = res.headers.get("set-cookie").split(";")[0];
  return res.json();
}
try {
  await Promise.race([
    once(hub.stdout, "data"),
    once(hub, "exit").then(() => {
      throw Error("Hub startup failed");
    }),
    delay(30000, null, { ref: false }).then(() => {
      throw Error("Startup timeout");
    }),
  ]);
  await post(api, {}, 401);
  const session = await post("/api/setup", {
    username: "fixture",
    password: token(),
    token: env.INDUS_SETUP_TOKEN,
  });
  await post(api, {}, 403);
  headers["x-csrf-token"] = session.csrf;
  const call = async (action, fields = {}) =>
    (await post(api, { workspace: "personal", action, ...fields })).result;
  const change = await post("/api/v1/workspaces/agency/personality/support/proposals",
    {settings:{humour:60}});
  await call("review", {workspace:"agency", id:change.id, approve:true});
  const personality = workspace => call("personality", {workspace, agent:"support"});
  assert.equal((await personality("agency")).settings.humour, 60);
  assert.equal((await personality("personal")).settings.humour, 90);
  await post("/api/owner/survey", { ownerApproved: true }, 410);
  await post(api, { workspace: "personal", action: "restore" }, 400);
  const agent = "commander",
    turn = { context: "personal", text: "hello" };
  const id = await call("feedback", {
    input: {
      kind: "preference",
      classification: "owner-confirmed",
      text: "detailed",
      confidence: 1,
      provenance: "fixture",
      readers: [agent],
    },
  });
  await call("decide", { id, approve: true });
  assert.equal(
    (await call("context", { agent, turn })).policy.length,
    "detailed",
  );
  assert.deepEqual(await call("list", { workspace: "agency" }), []);
  const path = join(dir, "ballots.csv"),
    backup = join(dir, "backup.enc");
  writeFileSync(
    path,
    [
      "ballot,direct communication",
      ...Array.from(
        { length: 5 },
        (_, i) => i.toString().padStart(32, "0") + ",agree",
      ),
    ].join("\n"),
    { mode: 0o600 },
  );
  assert.throws(() => local("survey", "personal", path));
  local("survey", "personal", path, "--attest-independent-approved");
  assert.equal((await call("surveyStatus")).findings.length, 1);
  local("backup", "personal", backup);
  await call("revert", { id });
  assert.deepEqual(await call("list"), []);
  local("restore", "personal", backup, "--replace-workspace");
  assert.equal(
    (await call("context", { agent, turn })).policy.length,
    "detailed",
  );
  console.log(
    "Owner authentication, CSRF, workspace isolation, feedback, survey gate and restore passed.",
  );
} finally {
  if (hub.exitCode === null) {
    hub.kill();
    await once(hub, "exit");
  }
  rmSync(dir, { recursive: true, force: true });
}
