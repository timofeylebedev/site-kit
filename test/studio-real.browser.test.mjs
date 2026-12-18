// «Make it real» on the studio's page in a real Chromium, on the test site (test/fixtures/studio-site), shaped like the
// demo's first task: the hero's third label (Contacts) made lavender in the prototype with a token change beside it;
// the dialog lists both before anything changes; «Make it real» has the studio write the token into scale.json and
// makes a request and a make-real comment for the rest; then the test acts as Claude (the clean code in the site's
// data, template and stylesheet), presses «Check now» in the dialog, and the prototype is empty, the comment done, the
// label still lavender. Then a kept option on a real draft, made real and checked; then the pill's menu: × takes one
// change off, «Throw the prototype away» empties it, and ⌘Z brings it back. Needs a browser:
//   SITE_KIT_BROWSER=1 node --test test/studio-real.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
// The server takes the request's pictures and runs the check in its own Chromium: with the harness's that is two
// browsers, so run this file alone.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { on, openStudio, KIT } from "./studio-harness.mjs";
import { spawnSync } from "node:child_process";

const skip = !on && "set SITE_KIT_BROWSER=1";
const HOME = { page: "", w: 1440 };
const LAVENDER = "rgb(177, 144, 236)";

describe("make it real on the studio's page", { skip }, () => {
  let s;
  const read = (f) => readFileSync(join(s.root, f), "utf8");
  const write = (f, t) => writeFileSync(join(s.root, f), t);
  const comments = () => (existsSync(join(s.root, "design/comments")) ? readdirSync(join(s.root, "design/comments")).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(read(`design/comments/${f}`))) : []);
  const requests = () => (existsSync(join(s.root, "design/requests")) ? readdirSync(join(s.root, "design/requests")).filter((d) => d.startsWith("make-real-")) : []);
  const cli = (...args) => spawnSync(process.execPath, [join(KIT, "bin/site-kit.mjs"), "studio", ...args, "--url", s.url], { cwd: s.root, encoding: "utf8", env: { ...process.env, SITE_KIT_ROOT: s.root } });
  const labelColour = (i = 2) => s.inFrame(HOME, (doc, i) => getComputedStyle(doc.querySelectorAll(".hero__label")[i]).color, i);
  // the pill toggles its menu: open it from closed
  const openMenu = async (sel = ".rmenu") => { await s.page.evaluate(() => window.__studio.app.real.close()); await s.page.click("#proto-btn"); await s.page.waitForSelector(sel); };
  const served = async (re) => { const r = await fetch(s.url); return re.test(await r.text()); };
  before(async () => { s = await openStudio(); }, { timeout: 90000 });
  after(async () => { await s?.close(); });

  test("the third hero label made lavender and a token change: planned, made real, written by Claude, checked", { timeout: 240000 }, async () => {
    // select Contacts, as Tim would, and edit it to lavender in the prototype; a token change beside it
    await s.clickIn(HOME, ".hero__label", { index: 2 });
    const [picked] = await s.waitSelection((sel) => sel[0]?.text === "Contacts");
    assert.equal(picked.text, "Contacts");
    await s.page.evaluate(async () => {
      const { app } = window.__studio;
      await app.proto.edit({ kind: "style", scope: "element", targets: [app.sel.primary.anchor], props: { color: { value: "var(--c-lavender)", token: "lavender" } } }, { label: "Contacts in lavender", by: "Tim" });
      await app.proto.edit({ kind: "style", scope: "token", token: { kind: "role", name: "type/control", px: [16, 20] } }, { label: "Controls 16–20", by: "Tim" });
    });
    await s.until(async () => (await labelColour()) === LAVENDER, { what: "the label lavender in the prototype" });
    assert.equal(s.prototype().ops.length, 2);
    assert.match(await s.page.innerText("#proto-btn"), /Prototype · 2/);
    const scaleBefore = read("design/scale.json");
    const PHONE = { page: "", w: 390 };
    const labelSize = () => s.inFrame(PHONE, (doc) => getComputedStyle(doc.querySelectorAll(".hero__label")[2]).fontSize);
    // 16–20 across 320–1440: 16.25px at 390 (14.375px before); the frame shows the prototype's value now
    await s.until(async () => (await labelSize()) === "16.25px", { what: "the token's preview in the phone frame" });

    // the pill's menu lists both; «Make it real…» opens the dialog, which lists both before anything changes
    await openMenu();
    const menuText = await s.page.innerText(".rmenu");
    assert.match(menuText, /Contacts in lavender[\s\S]*Tim/);
    assert.match(menuText, /Controls 16–20/);
    assert.match(menuText, /design\/prototype\//);
    await s.page.click('.rmenu [data-act="real"]');
    await s.page.waitForSelector(".rdialog .ritem");
    const dialog = await s.page.innerText(".rdialog");
    assert.match(dialog, /Written now by the studio[\s\S]*1 token change[\s\S]*scale\.json/);
    assert.match(dialog, /Sent to Claude as a request[\s\S]*1 change/);
    assert.match(dialog, /Tokens[\s\S]*type\/control[\s\S]*14 → 16/);
    assert.match(dialog, /Elements[\s\S]*hero › label «Contacts», 3 of 3[\s\S]*src\/templates\/home\.mjs:\d+[\s\S]*hero__label--lavender/);
    assert.equal(await s.page.locator(".rdialog .ritem input:checked").count(), 2, "all ticked by default");
    // keys stay in the modal dialog: Space toggles the focused checkbox (and again after the redraw), not the board's pan
    await s.page.evaluate(() => { window.__skSpaces = 0; addEventListener("keydown", (e) => { if (e.code === "Space") window.__skSpaces++; }); });
    await s.page.focus(".rdialog .ritem input");
    await s.page.keyboard.press("Space");
    assert.equal(await s.page.locator(".rdialog .ritem input:checked").count(), 1);
    await s.page.keyboard.press("Space");
    assert.equal(await s.page.locator(".rdialog .ritem input:checked").count(), 2);
    assert.equal(await s.page.evaluate(() => window.__skSpaces), 0, "the studio's keys (on the window) never heard Space");
    assert.deepEqual(s.changed(), [], "the dialog changes nothing");
    assert.equal(read("design/scale.json"), scaleBefore);

    // make it real: the studio writes the token, then the request with its pictures, then «Waiting for Claude»
    const t0 = Date.now();
    await s.page.click('.rdialog [data-act="go"]');
    await s.page.waitForSelector('.rstep[data-step="wait"].is-wait', { timeout: 120000 });
    const ms = Date.now() - t0;
    const steps = await s.page.innerText(".rsteps");
    assert.match(steps, /Tokens written by the studio: 1 value in scale\.json/);
    assert.match(steps, /Request made: design\/requests\/make-real-[\w-]+\/ · \d+ pictures?/);
    assert.match(steps, /Waiting for Claude/);
    assert.deepEqual(JSON.parse(read("design/scale.json")).type.roles["type/control"].px, [16, 20], "the studio wrote the token");
    await s.until(async () => (await labelSize()) === "16.25px", { timeout: 5000, what: "the frame keeps the token's value once it left the prototype (the built CSS)" });
    const changed = s.changed();
    assert.ok(changed.includes("design/scale.json") && changed.every((f) => ["design/scale.json", "src/styles/base/tokens.gen.css"].includes(f)), `only the tokens' files changed: ${changed}`);
    assert.deepEqual(s.prototype().ops.map((o) => o.label), ["Contacts in lavender"], "the token op left the prototype; the element op waits for the check");
    assert.equal(requests().length, 1, "one request");
    const [c] = comments().filter((x) => x.kind === "make-real");
    assert.ok(c, "a make-real comment");
    assert.deepEqual([c.status, c.forClaude, c.request], ["open", true, `design/requests/${requests()[0]}`]);
    assert.ok(existsSync(join(s.root, c.request, "request.md")));
    const metric = await s.page.evaluate(() => window.__studio.app.metrics.makeReal);
    assert.equal(metric.request, c.request);
    console.log(`  «Make it real» → «Waiting for Claude»: ${metric.toWaiting} ms in the page (${ms} ms in the test)`);

    // the thread of the make-real comment offers «Check now» too
    await s.page.click('.rdialog [data-act="comment"]');
    await s.page.waitForSelector(".cthread .rcheck button", { timeout: 8000 });
    assert.match(await s.page.innerText(".cthread .rcheck"), /Check now/);

    // act as Claude: the clean code in the site's data, template and stylesheet
    const site = JSON.parse(read("src/data/site.json"));
    // (as the plan suggests: a field of the item, a modifier class from the template, the rule next to .hero__label)
    site.hero.links[2].push("lavender");
    write("src/data/site.json", JSON.stringify(site, null, 2) + "\n");
    const tpl = read("src/templates/home.mjs");
    const tpl2 = tpl.replace("site.hero.links.map(([label, to]) =>", "site.hero.links.map(([label, to, mod]) =>").replace('<span class="hero__label">', '<span class="hero__label${mod ? ` hero__label--${mod}` : ""}">');
    assert.notEqual(tpl2, tpl);
    write("src/templates/home.mjs", tpl2);
    write("src/styles/sections/home.css", read("src/styles/sections/home.css") + ".hero__label--lavender { color: var(--c-lavender); }\n");
    await s.until(() => served(/hero__label--lavender/), { timeout: 15000, what: "the page served with Claude's code" });

    // «Check now» from the pill's menu (its «Waiting for Claude» row); the option's test below checks from the dialog
    await openMenu(".rmenu [data-check]");
    const t1 = Date.now();
    await s.page.click(".rmenu [data-check]");
    // round 3: the check answers in the dialog, as after «Make it real» (not in a toast); the menu closes
    await s.page.waitForSelector(".rmodal .rdialog");
    assert.match(await s.page.innerText("#rd-h"), /Check Claude's code/);
    assert.equal(await s.page.$(".rmenu"), null, "the menu closed");
    await s.until(() => s.prototype().ops.length === 0, { timeout: 120000, what: "the prototype empty after the check" });
    await s.page.waitForFunction(() => /Made real: 1 change\b/.test(document.querySelector(".rmodal .rresult")?.innerText || ""), null, { timeout: 8000 });
    assert.equal(await s.page.evaluate(() => window.__studio.app.real.state().stage), "done");
    console.log(`  the check passed in ${Date.now() - t1} ms`);
    await s.page.evaluate(() => window.__studio.app.real.close());
    const done = comments().find((x) => x.id === c.id);
    assert.equal(done.status, "done");
    assert.equal(done.thread.at(-1).by, "Studio");
    await s.until(async () => !(await s.page.isVisible("#proto-btn")), { what: "the pill hidden with nothing in the prototype" });
    await s.until(async () => (await labelColour()) === LAVENDER, { timeout: 15000, what: "the label still lavender, from the code" });
    assert.notEqual(await labelColour(1), LAVENDER, "only the third label");
    assert.deepEqual(s.errors, []);
  });

  test("a kept option on a real draft: listed, made real from the dialog, checked from the dialog, discarded", { timeout: 240000 }, async () => {
    const made = cli("option", "", ".band", "Short band", "--json");
    assert.equal(made.status, 0, made.stderr);
    const id = JSON.parse(made.stdout).id;
    const f = `design/prototype/drafts/${id}/section.html`;
    write(f, read(f).replace("Roasted on Mondays, sent on Tuesdays.", "Roasted on Mondays."));
    assert.equal(cli("keep", id).status, 0);
    await s.until(async () => (await s.page.innerText("#proto-btn").catch(() => "")).includes("Prototype · 1"), { what: "the pill counts the kept option" });
    await openMenu();
    assert.match(await s.page.innerText(".rmenu"), /Kept options[\s\S]*Short band/i);
    await s.page.click('.rmenu [data-act="real"]');
    await s.page.waitForSelector(".rdialog .ritem");
    assert.match(await s.page.innerText(".rdialog"), /Options[\s\S]*Option «Short band»/);
    await s.page.click('.rdialog [data-act="go"]');
    await s.page.waitForSelector('.rstep[data-step="wait"].is-wait', { timeout: 120000 });
    // checked before Claude wrote anything: not yet, and the option stays
    await s.page.click('.rdialog [data-act="check"]');
    await s.page.waitForSelector(".rdialog .rresult.is-no", { timeout: 120000 });
    assert.match(await s.page.innerText(".rdialog .rresult"), /Not yet[\s\S]*Roasted on Mondays/, await s.page.innerText(".rdialog"));
    assert.ok(existsSync(join(s.root, "design/prototype/drafts", id)), "a failed check leaves the option");
    // Claude writes the band's text in the template; the check from the dialog
    write("src/templates/home.mjs", read("src/templates/home.mjs").replace("Roasted on Mondays, sent on Tuesdays.", "Roasted on Mondays."));
    await s.until(() => served(/Roasted on Mondays\.</), { timeout: 15000, what: "the page served with the new text" });
    await s.page.click('.rdialog [data-act="check"]');
    await s.page.waitForSelector(".rdialog .rresult.is-ok", { timeout: 120000 });
    assert.match(await s.page.innerText(".rdialog .rresult"), /Made real: 1 change/, await s.page.innerText(".rdialog"));
    assert.ok(!existsSync(join(s.root, "design/prototype/drafts", id)), "the option is discarded: the original is it now");
    await s.until(async () => !(await s.page.isVisible("#proto-btn")), { what: "the pill hidden: no op, no kept option" });
    await s.page.evaluate(() => window.__studio.app.real.close());
    assert.deepEqual(s.errors, []);
  });

  test("the pill's menu: × takes one change off, «Throw the prototype away» empties it, ⌘Z brings it back", { timeout: 60000 }, async () => {
    await s.page.evaluate(async () => {
      const { app } = window.__studio;
      const a = { page: "", k: "src/templates/home.mjs|render|h1.hero__title|0", n: 0 };
      await app.proto.edit({ kind: "style", scope: "element", targets: [a], props: { color: { value: "var(--c-lavender)", token: "lavender" } } }, { label: "Title lavender", by: "Tim" });
      await app.proto.edit({ kind: "text", target: a, text: "Fresh every week" }, { label: "Title shorter", by: "claude" });
    });
    assert.equal(s.prototype().ops.length, 2);
    // an unticked item is not sent: «Make it real» posts the ticked ids only (answered here, so nothing is made)
    const posted = [];
    await s.page.route(/\/__studio\/api\/real\/start$/, (r) => { posted.push(JSON.parse(r.request().postData())); r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: false, message: "stopped by the test" }) }); });
    await s.page.evaluate(() => window.__studio.app.real.open());
    await s.page.waitForSelector(".rdialog .ritem input");
    const [lav] = s.prototype().ops.filter((o) => o.label === "Title lavender");
    await s.page.uncheck(`.rdialog input[data-id="${lav.id}"]`);
    assert.match(await s.page.innerText(".rdialog footer"), /1 change of 2 picked/);
    await s.page.click('.rdialog [data-act="go"]');
    await s.page.waitForSelector(".rstep.is-err");
    assert.deepEqual(posted.map((b) => b.ids), [s.prototype().ops.filter((o) => o.id !== lav.id).map((o) => o.id)]);
    await s.page.unroute(/\/__studio\/api\/real\/start$/);
    assert.equal(s.prototype().ops.length, 2, "both still in the prototype");
    await s.page.evaluate(() => window.__studio.app.real.close());
    await openMenu(".rmenu .rop");
    assert.match(await s.page.innerText(".rmenu"), /Title shorter[\s\S]*Claude/);
    await s.page.click('.rmenu [aria-label="Take «Title lavender» off the prototype"]');
    await s.until(() => s.prototype().ops.length === 1, { what: "one change taken off" });
    await s.page.waitForFunction(() => document.querySelectorAll(".rmenu .rop").length === 1);
    await s.page.click('.rmenu [data-act="throw"]');
    assert.match(await s.page.innerText(".rmenu .rconfirm"), /Throw away 1 change\?/);
    await s.page.click('.rmenu [data-act="throw-yes"]');
    await s.until(() => s.prototype().ops.length === 0, { what: "the prototype thrown away" });
    await s.page.waitForFunction(() => [...document.querySelectorAll(".toast")].some((t) => /Prototype thrown away/.test(t.innerText)));
    await s.page.evaluate(() => window.__studio.app.undo("undo"));
    await s.until(() => s.prototype().ops.length === 1, { what: "⌘Z brings it back" });
    assert.equal(s.prototype().ops[0].label, "Title shorter");
    await s.until(async () => (await s.page.innerText("#proto-btn")).includes("Prototype · 1"), { what: "the pill counts it again" });
    assert.deepEqual(s.errors, []);
  });
});
