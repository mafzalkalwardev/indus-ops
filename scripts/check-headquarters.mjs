import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const { chromium } = await import(
  process.env.HQ_PLAYWRIGHT || "playwright-core"
);
const dir = process.env.HQ_SCREENSHOTS || "/tmp/hq-shots";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
const origin = "http://127.0.0.1:" + (process.env.HQ_PORT || 43572);
const p = await browser.newPage({ reducedMotion: "reduce" });
p.setDefaultTimeout(5000);
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text() + " " + m.location().url);
});
const click = (id) => p.click("#" + id);
const fill = (id, value) => p.fill("#" + id, value);
const go = async (id) => {
  await p.click('nav [data-go="' + id + '"]');
  await p.waitForSelector('nav [aria-current=page][data-go="' + id + '"]');
};
async function login() {
  await p.waitForSelector("#user");
  if (await p.locator("#token").count()) await fill("token", "synthetic-hq");
  await fill("user", "hq-test");
  await fill("pass", "Synthetic-Only-1234");
  await p.click(".auth button");
  await p.waitForSelector("#out");
}
try {
  assert.equal((await p.request.get(origin + "/api/overview")).status(), 401);
  await p.goto(origin);
  await login();
  assert.equal(
    (
      await p.request.post(origin + "/api/control", {
        data: { action: "pause" },
      })
    ).status(),
    403,
  );
  for (const [width, height] of [
    [1440, 960],
    [1280, 800],
    [820, 1080],
    [390, 844],
  ]) {
    await p.setViewportSize({ width, height });
    for (const id of [
      "executive",
      "overview",
      "missions",
      "inbox",
      "instruct",
      "voice",
      "memory",
      "intelligence",
      "survey",
      "board",
      "business",
      "workflows",
      "services",
      "models",
      "alerts",
    ]) {
      await go(id);
      await p.waitForFunction(
        () =>
          !document
            .querySelector("main")
            ?.innerText.match(
              /Reading hub…|Reading local services…|Loading workspace…|Reading mission reports…/,
            ),
      );
      await p.waitForTimeout(100);
      if (
        await p.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        )
      )
        errors.push("overflow " + width + " " + id);
      if (await p.locator("#failure").innerText()) errors.push("failure " + id);
      if (
        await p
          .locator("main input:not([type=hidden]),main textarea,main select")
          .evaluateAll((els) =>
            els.some((e) => !e.labels?.length && !e.hasAttribute("aria-label")),
          )
      )
        errors.push("unlabelled " + id);
      if (id === "overview") {
        const positions = await p
          .locator("#mapbox button")
          .evaluateAll((nodes) =>
            nodes.map((n) => n.getBoundingClientRect().toJSON()),
          );
        assert.equal(positions.length, 19);
        for (const [i, a] of positions.entries()) {
          assert(a.left >= 0 && a.right <= width);
          for (const b of positions.slice(i + 1))
            assert(
              a.right <= b.left ||
                a.left >= b.right ||
                a.bottom <= b.top ||
                a.top >= b.bottom,
            );
        }
      }
      await p.screenshot({
        path: dir + "/" + width + "-" + id + ".png",
        fullPage: true,
      });
      console.log(width, id);
    }
  }
  await p.keyboard.press("Control+k");
  await p.fill("dialog input", "fleet");
  await p.keyboard.press("Enter");
  await p.waitForSelector("#mapbox");
  assert.equal(await p.locator("#mapbox button").count(), 19);
  await click("plus");
  await p.selectOption("#pickAgent", "seo");
  await p.waitForSelector("[data-id=seo][aria-pressed=true]");
  await go("board");
  await fill("agenda", "Synthetic review");
  await click("begin");
  await click("interrupt");
  assert(await p.isDisabled("#nextSpeaker"));
  await go("business");
  await fill("details", "Synthetic project");
  await click("addRecord");
  await p.getByText("Synthetic project", { exact: true }).first().waitFor();
  await p.selectOption("#room", "personal");
  await p.waitForSelector("#addRecord");
  assert(!(await p.innerText("#desk")).includes("Synthetic project"));
  await go("workflows");
  await click("append");
  await click("gate");
  await click("validate");
  await p.locator("#dry").getByText(/Dry run only/).waitFor();
  p.once("dialog", (d) => d.accept());
  await click("schedule");
  await p.getByText(/Preview saved ·/).waitFor();
  await go("intelligence");
  await p.fill("[data-setting=humour]", "33");
  await click("propose");
  await click("accept0");
  await p.waitForSelector("#rollback");
  await p.reload();
  await p.waitForSelector("#rollback");
  assert.equal(await p.inputValue("[data-setting=humour]"), "33");
  p.once("dialog", (d) => d.accept());
  await click("rollback");
  await go("memory");
  await fill("mem-title", "Synthetic note");
  await fill("mem-body", "Sample text");
  await click("mem-save");
  await p.waitForSelector("[data-del]");
  await fill("findNote", "zzzzz");
  assert.equal(await p.locator("#memories p:visible").count(), 0);
  await fill("findNote", "");
  p.once("dialog", (d) => d.accept("Corrected synthetic note"));
  await p.locator("[data-edit]").first().click();
  await p.waitForFunction(() =>
    document
      .querySelector("#memories")
      .textContent.includes("Corrected synthetic note"),
  );
  p.once("dialog", (d) => d.accept());
  await p.locator("[data-del]").first().click();
  await p.waitForFunction(
    () =>
      !document
        .querySelector("#memories")
        .textContent.includes("Corrected synthetic note"),
  );
  await go("voice");
  await click("mic");
  await p.waitForSelector("#talk:enabled");
  await p.focus("#talk");
  await p.keyboard.down("Space");
  await p.getByText("Listening · local only").waitFor();
  await p.keyboard.up("Space");
  await go("services");
  await click("probe1");
  await p.waitForFunction(
    () => document.querySelector("#connection1").textContent === "Connected",
  );
  await go("missions");
  await fill("objective", "Synthetic plan");
  await click("savePlan");
  await p.waitForFunction(() =>
    document.querySelector("#planStatus").textContent.includes("Saved"),
  );
  await p.waitForSelector("#assess:enabled");
  p.once("dialog", (d) => d.accept());
  await click("assess");
  await p
    .getByText(/Coverage ·/)
    .first()
    .waitFor();
  await p.screenshot({ path: dir + "/assessment.png", fullPage: true });
  await go("business");
  await p.waitForSelector("#category");
  await p.selectOption("#room", "transports");
  await p.waitForSelector("#category");
  await p.selectOption("#room", "carrier-directory");
  await p.waitForSelector("#category");
  assert(!(await p.innerText("#desk")).includes("Synthetic project"));
  const logout = p.waitForResponse(response => response.url() === origin + "/api/logout");
  await click("out");
  assert.equal((await logout).status(), 200);
  await login();
  console.log("Browser errors", errors);
  assert.deepEqual(errors, []);
  await p.route("**/api/v1/operations?*", (r) =>
    r.fulfill({ status: 503, json: { error: "Synthetic outage" } }),
  );
  await go("executive");
  await p.getByText(/3\/4 sources connected/).waitFor();
  console.log("Expected synthetic 503 handled");
} catch (e) {
  console.error(errors, (await p.locator("body").innerText()).slice(-650));
  throw e;
} finally {
  await browser.close();
}
