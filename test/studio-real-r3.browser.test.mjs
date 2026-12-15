// Round 3 fixes of «Make it real» on the studio's page, in a real Chromium on the test site: a request never outlives
// an op taken off the prototype later (its comment says so and closes when nothing is left), and the pill's menu
// stays where it was when the prototype empties under it (the pill hides; the menu never jumps to the window's corner).
//   SITE_KIT_BROWSER=1 node --test test/studio-real-r3.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
// The server takes the request's pictures in its own Chromium: run this file alone or beside one other.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { on, openStudio } from "./studio-harness.mjs";

const skip = !on && "set SITE_KIT_BROWSER=1";
const HOME = { page: "", w: 1440 };

describe("make it real, round 3", { skip }, () => {
  let s;
  const read = (f) => readFileSync(join(s.root, f), "utf8");
  const comments = () => (existsSync(join(s.root, "design/comments")) ? readdirSync(join(s.root, "design/comments")).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(read(`design/comments/${f}`))) : []);
  before(async () => { s = await openStudio(); }, { timeout: 90000 });
  after(async () => { await s?.close(); });

  test("an op taken off after «Make it real» leaves its request; the menu stays put as the pill hides", { timeout: 180000 }, async () => {
    await s.clickIn(HOME, ".hero__label", { index: 2 });
    await s.waitSelection((sel) => sel[0]?.text === "Contacts");
    const id = await s.page.evaluate(async () => {
      const { app } = window.__studio;
      await app.proto.edit({ kind: "style", scope: "element", targets: [app.sel.primary.anchor], props: { color: { value: "var(--c-lavender)", token: "lavender" } } }, { label: "Contacts in lavender", by: "Tim" });
      return app.proto.ops.at(-1).id;
    });
    // the request for Claude, as «Make it real» makes it
    const made = await s.page.evaluate(async (ids) => (await fetch(window.__studio.app.route + "api/real/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids }) })).json(), [id]);
    assert.ok(made.ok && made.request?.comment, JSON.stringify(made).slice(0, 300));
    const cid = made.request.comment;
    assert.equal(comments().find((c) => c.id === cid).status, "open");

    // the pill's menu, open; where it stands
    await s.page.evaluate(() => window.__studio.app.real.close());
    await s.page.click("#proto-btn");
    await s.page.waitForSelector(".rmenu .rop");
    const box = () => s.page.evaluate(() => { const r = document.querySelector(".rmenu").getBoundingClientRect(); return { top: Math.round(r.top), right: Math.round(r.right) }; });
    const was = await box();
    assert.ok(was.top > 20, `under the pill, not at the corner: ${JSON.stringify(was)}`);

    // × takes the only op off: the prototype empties, the pill hides, the menu redraws where it was
    await s.page.click('.rmenu [aria-label="Take «Contacts in lavender» off the prototype"]');
    await s.until(() => s.prototype().ops.length === 0, { what: "the op taken off" });
    await s.until(async () => !(await s.page.isVisible("#proto-btn")), { what: "the pill hidden" });
    await s.page.waitForTimeout(200);
    assert.ok(await s.page.$(".rmenu"), "the menu is still open");
    assert.deepEqual(await box(), was, "the menu did not move");

    // the request does not outlive it: the comment says so and closes; request.md and request.json too
    await s.until(() => comments().find((c) => c.id === cid).status === "resolved", { timeout: 8000, what: "the make-real comment closed" });
    const c = comments().find((x) => x.id === cid);
    assert.equal(c.thread.at(-1).by, "Studio");
    assert.match(c.thread.at(-1).text, /taken off the prototype after this request: «Contacts in lavender»/);
    assert.match(read(`${c.request}/request.md`), /\*\*Withdrawn/);
    assert.deepEqual(JSON.parse(read(`${c.request}/request.json`)).withdrawn, [id]);
    await s.page.waitForFunction(() => [...document.querySelectorAll(".toast")].some((t) => /closed: nothing left in it to make real/.test(t.innerText)), null, { timeout: 5000 });
    // and nothing waits for Claude any more
    await s.until(() => s.page.evaluate(() => window.__studio.app.real.state().waiting.length === 0), { what: "nothing waiting" });
    await s.page.evaluate(() => window.__studio.app.real.close());
    assert.deepEqual(s.errors, []);
  });

  test("a component's change has pictures in its request: an instance now and with the prototype", { timeout: 180000 }, async () => {
    const id = await s.page.evaluate(async () => {
      const { app } = window.__studio;
      await app.proto.edit({ kind: "style", scope: "component", rule: { selector: ".hero__label", file: "src/styles/sections/home.css", line: 6, at: [] }, props: { "letter-spacing": { value: "0.2em" } } }, { label: "Hero labels wider", by: "Tim" });
      return app.proto.ops.at(-1).id;
    });
    const made = await s.page.evaluate(async (ids) => (await fetch(window.__studio.app.route + "api/real/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids }) })).json(), [id]);
    assert.ok(made.ok && made.request?.dir, JSON.stringify(made).slice(0, 300));
    const req = JSON.parse(read(`${made.request.dir}/request.json`));
    const mine = req.pictures.filter((p) => p.includes(`--${id}-`));
    assert.ok(mine.some((p) => p.endsWith("--now.png")), `a picture of an instance now: ${mine.join(", ")}`);
    assert.ok(mine.some((p) => !p.endsWith("--now.png")), `and with the prototype: ${mine.join(", ")}`);
    for (const p of mine) assert.ok(existsSync(join(s.root, made.request.dir, p)), p);
    assert.match(read(`${made.request.dir}/request.md`), new RegExp(`Pictures \\(now → with the prototype\\): .*${id}`));
    console.log(`  ${mine.length} pictures for the component's change: ${mine.map((p) => p.split("/").pop()).join(", ")}`);
    await s.page.evaluate((ids) => window.__studio.proto.remove(ids), [id]);
    assert.deepEqual(s.errors, []);
  });
});
