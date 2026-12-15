// Comments on the canvas in a real Chromium, on the test site (test/fixtures/studio-site): C and a click on the hero's
// Contacts label write a comment for Claude pinned to that element, its pin shows in every frame of the page, an
// answer written by the CLI (as an agent writes it) shows in the open thread without a reload, Resolve hides the pin,
// a reload keeps everything, and Send to Claude leaves a comment for Claude with its request folder. Needs a browser:
//   SITE_KIT_BROWSER=1 node --test test/studio-comments.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { on, openStudio, KIT } from "./studio-harness.mjs";

const skip = !on && "set SITE_KIT_BROWSER=1";
const HOME = { page: "", w: 1440 };

describe("comments on the canvas", { skip }, () => {
  let s, id;
  const comments = () => (existsSync(join(s.root, "design/comments")) ? readdirSync(join(s.root, "design/comments")).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(s.root, "design/comments", f), "utf8"))) : []);
  const comment = (cid) => JSON.parse(readFileSync(join(s.root, "design/comments", cid + ".json"), "utf8"));
  const cli = (...args) => spawnSync(process.execPath, [join(KIT, "bin/site-kit.mjs"), "studio", ...args], { cwd: s.root, encoding: "utf8", env: { ...process.env, SITE_KIT_ROOT: s.root } });
  const pins = (cid) => s.page.evaluate((cid) => window.__studio.board.frames().filter((f) => f.hl.querySelector(`.cpin[data-id="${cid}"]`)).map((f) => f.id).sort(), cid);
  // the Comments panel is a tab of the right panel (round 3, comment 1); these tests read it, so they show it
  before(async () => { s = await openStudio(); await s.page.click('#side-tabs [data-id="comments"]'); }, { timeout: 90000 });
  after(async () => { await s?.close(); });

  test("C, a click on an element, a note: a comment for Claude pinned to that element in every frame of its page", async () => {
    await s.press("c");
    assert.equal(await s.page.getAttribute("#comment-btn", "aria-pressed"), "true", "C arms the tool");
    const t0 = Date.now();
    await s.clickIn(HOME, ".hero__label", { index: 2 });
    await s.page.waitForSelector(".ccompose textarea:focus", { timeout: 3000 });
    assert.match(await s.page.innerText(".ccompose .cpop__where"), /hero › label/, "the composer names the element");
    await s.page.keyboard.type("Make this one lavender");
    await s.page.check(".ccompose .cpop__claude input");
    await s.page.keyboard.press("Enter");
    await s.page.waitForFunction(() => !document.querySelector(".ccompose") && document.querySelector(".cpin:not(.is-new)"), null, { timeout: 5000 });
    const ms = Date.now() - t0;
    const all = comments();
    assert.equal(all.length, 1);
    const c = all[0]; id = c.id;
    assert.match(id, /^c-\d{8}-\d{4}-make-this-one-lavender$/);
    assert.deepEqual([c.page, c.forClaude, c.status, c.by, c.thread[0].text], ["", true, "open", "Tim", "Make this one lavender"]);
    assert.equal(c.anchor.k, "src/templates/home.mjs|render|span.hero__label|0");
    assert.deepEqual(c.anchor.items.map((i) => i.ik), ["0=Contacts"], "the third label: Contacts");
    assert.deepEqual(c.frame, { w: 1440, h: 900 });
    assert.ok(c.point.dx >= 0 && c.point.dy >= 0, "the point on the element, from its box");
    assert.equal(await s.page.getAttribute("#comment-btn", "aria-pressed"), "false", "one comment, then the tool is put down");
    await s.page.waitForFunction((cid) => window.__studio.board.frames().filter((f) => f.page === "" && f.kind === "board" && f.hl.querySelector(`.cpin[data-id="${cid}"]`)).length === 3, id, { timeout: 5000 });
    assert.deepEqual(await pins(id), ["board::1440x900", "board::390x844", "board::768x1024", "scrub::any"].sort(), "a pin in every frame of the home page (the any-screen frame too), none on the about page");
    // each pin sits beside the Contacts label of its frame, touching it, never over it (round 3, comment 3)
    const beside = await s.page.evaluate((cid) => window.__studio.board.frames().filter((f) => f.hl.querySelector(`.cpin[data-id="${cid}"]`)).map((f) => {
      const p = f.hl.querySelector(`.cpin[data-id="${cid}"]`), r = f.doc().querySelectorAll(".hero__label")[2].getBoundingClientRect();
      const x = parseFloat(p.style.left), y = parseFloat(p.style.top) - p.offsetHeight, w = p.offsetWidth, h = p.offsetHeight;
      const over = x < r.right - 0.5 && x + w > r.left + 0.5 && y < r.bottom - 0.5 && y + h > r.top + 0.5;
      const dx = Math.max(r.left - (x + w), x - r.right, 0), dy = Math.max(r.top - (y + h), y - r.bottom, 0);
      return !over && Math.hypot(dx, dy) <= w / 2;
    }), id);
    assert.deepEqual(beside, [true, true, true, true]);
    assert.match(await s.page.innerText(".cpanel"), /Make this one lavender/, "the Comments panel lists it");
    assert.ok(ms < 8000, `comment placed and stored in ${ms} ms`);
  });

  test("an answer written by the CLI shows in the open thread without a reload", async () => {
    await s.page.evaluate((cid) => window.__studio.app.comments.focus(cid), id);
    await s.page.waitForSelector(".cthread .centry");
    assert.equal(await s.page.locator(".cthread .centry").count(), 1);
    const r = cli("reply", id, "Done: only this label, lavender from the palette.", "--ops", "o-test1");
    assert.equal(r.status, 0, r.stderr);
    const t0 = Date.now();
    await s.page.waitForFunction(() => document.querySelectorAll(".cthread .centry").length === 2, null, { timeout: 8000 });
    const ms = Date.now() - t0;
    assert.match(await s.page.innerText(".cthread .centry.is-claude"), /Claude[\s\S]*Done: only this label/);
    assert.match(await s.page.innerText(".cthread .cops"), /o-test1/, "the op it names (no longer in the prototype here)");
    await s.page.waitForFunction(() => [...document.querySelectorAll(".toast")].some((t) => /Claude answered #1/.test(t.innerText)), null, { timeout: 3000 });
    assert.ok(ms < 5000, `the answer showed ${ms} ms after the CLI wrote it`);
  });

  test("Tim answers in the thread; Resolve hides the pin and the panel files it under Resolved", async () => {
    await s.page.fill(".cthread .cpop__text", "Thanks");
    await s.page.keyboard.press("Enter");
    await s.page.waitForFunction(() => document.querySelectorAll(".cthread .centry").length === 3, null, { timeout: 5000 });
    assert.deepEqual(comment(id).thread.map((e) => e.by), ["Tim", "Claude", "Tim"]);
    await s.page.click(".cthread [data-act=status]");
    await s.page.waitForFunction(() => document.querySelector(".cthread [data-act=status]")?.title === "Reopen", null, { timeout: 5000 });
    assert.equal(comment(id).status, "resolved");
    await s.press("Escape");
    await s.page.waitForFunction(() => !document.querySelector(".cthread"), null, { timeout: 3000 });
    await s.page.waitForFunction((cid) => !document.querySelector(`.cpin[data-id="${cid}"]`), id, { timeout: 3000 });
    assert.match(await s.page.innerText(".cpanel"), /No open comments/);
    await s.page.click('.cfilter [data-f="resolved"]');
    assert.match(await s.page.innerText(".cpanel"), /Make this one lavender/);
  });

  test("a reload keeps the comment, its thread and its place; Reopen brings the pin back beside the label", async () => {
    await s.open();
    await s.waitLive();
    await s.page.waitForFunction(() => document.querySelector(".cpanel .crow"), null, { timeout: 8000 });
    await s.page.click(`.crow[data-id="${id}"]`);
    await s.page.waitForSelector(".cthread .centry");
    assert.equal(await s.page.locator(".cthread .centry").count(), 3);
    await s.page.click(".cthread [data-act=status]");
    await s.page.waitForFunction(() => document.querySelector(".cthread [data-act=status]")?.title === "Resolve", null, { timeout: 5000 });
    assert.equal(comment(id).status, "open");
    await s.page.waitForFunction((cid) => window.__studio.board.frames().filter((f) => f.page === "" && f.kind === "board" && f.hl.querySelector(`.cpin[data-id="${cid}"]`)).length === 3, id, { timeout: 5000 });
  });

  test("a click on a pin opens its thread; done stays in view with a ✓ until Tim resolves it", async () => {
    await s.press("Escape");
    const p = await s.page.evaluate((cid) => { const f = window.__studio.board.byId("board::1440x900"); const r = f.hl.querySelector(`.cpin[data-id="${cid}"]`).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, id);
    await s.page.mouse.click(p.x, p.y);
    await s.page.waitForSelector('.cthread[aria-label="Comment 1"]', { timeout: 3000 });
    assert.equal(cli("done", id, "Checked at every screen.").status, 0);
    await s.page.waitForFunction((cid) => document.querySelector(`.cpin.is-done[data-id="${cid}"]`)?.textContent === "✓", id, { timeout: 8000 });
    assert.match(await s.page.innerText(".cthread .cpop__status"), /Done: Claude made the change/);
    assert.match(await s.page.innerText('.cfilter [data-f="open"]'), /1/, "a done comment is still in the open list");
    assert.equal(await s.page.getAttribute(".cthread [data-act=status]", "title"), "Resolve");
  });

  test("⌥-click: a spot on the page, shown only at its screen; an element that is gone keeps its pin by its point", async () => {
    await s.press("Escape");
    await s.press("c");
    await s.clickIn(HOME, ".hero__label", { index: 1, modifiers: ["Alt"] });
    await s.page.waitForSelector(".ccompose textarea:focus", { timeout: 3000 });
    assert.match(await s.page.innerText(".ccompose .cpop__where"), /a spot on the page/);
    await s.page.keyboard.type("Too much air here");
    await s.page.keyboard.press("Enter");
    await s.page.waitForFunction(() => !document.querySelector(".ccompose"), null, { timeout: 5000 });
    const spot = comments().find((c) => c.thread[0].text === "Too much air here");
    assert.equal(spot.anchor, null);
    assert.ok(spot.point.x > 0 && spot.point.y > 0 && spot.point.dx == null);
    await s.page.waitForFunction((cid) => document.querySelector(`.cpin[data-id="${cid}"]`), spot.id, { timeout: 5000 });
    assert.deepEqual(await pins(spot.id), ["board::1440x900"], "a point means a place only at the screen it was made at");

    // the first comment's element is gone (its anchor names nothing now): its pin stays at its point, dashed
    const file = join(s.root, "design/comments", id + ".json");
    const c = comment(id);
    c.anchor = { ...c.anchor, k: "src/templates/home.mjs|render|span.gone|0", path: "span.gone", classes: ["gone"], items: [], text: "Gone" };
    writeFileSync(file, JSON.stringify(c, null, 2) + "\n");
    await s.page.waitForFunction((cid) => document.querySelector(`#board-view .cpin.is-gone[data-id="${cid}"]`) || document.querySelector(`.cpin.is-gone[data-id="${cid}"]`), id, { timeout: 8000 });
    assert.deepEqual(await pins(id), ["board::1440x900"]);
    await s.page.click('.cfilter [data-f="open"]');
    await s.page.waitForFunction((cid) => /element not found/.test(document.querySelector(`.crow[data-id="${cid}"]`)?.innerText || ""), id, { timeout: 5000 });
  });

  test("Send to Claude (⇧C) keeps its dialog and pictures, and leaves a comment for Claude with the request", { timeout: 120000 }, async () => {
    await s.press("Escape");
    await s.clickIn(HOME, ".hero__label", { index: 0 });
    await s.waitSelection((x) => x[0]?.classes.includes("hero__label"));
    await s.press("Shift+C");
    await s.page.waitForSelector("#cl-note");
    assert.match(await s.page.innerText(".dialog .summary"), /Selection:[\s\S]*Pictures: \d+ frames/);
    await s.page.fill("#cl-note", "Bigger, please");
    await s.page.click("#cl-send");
    await s.page.waitForFunction(() => document.querySelector("#modal").hidden, null, { timeout: 110000 });
    const c = comments().find((x) => x.thread[0].text === "Bigger, please");
    assert.ok(c, "the comment is written");
    assert.equal(c.forClaude, true);
    assert.deepEqual(c.anchor.items.map((i) => i.ik), ["0=Catalog"], "pinned to the selected label");
    assert.match(c.request, /^design\/requests\/.+-bigger-please$/);
    const rq = JSON.parse(readFileSync(join(s.root, c.request, "request.json"), "utf8"));
    assert.equal(rq.comment, c.id);
    assert.ok(rq.shots.some((x) => x.file), "with pictures");
    await s.page.waitForFunction((cid) => document.querySelector(`.cpin[data-id="${cid}"]`), c.id, { timeout: 5000 });
  });

  test("nothing of the site's code changed, and the page logged no errors", () => {
    assert.deepEqual(s.changed(), []);
    assert.deepEqual(s.errors, []);
  });
});
