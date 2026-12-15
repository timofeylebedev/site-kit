// Claude's drafts on the board in a real Chromium, on the test site (test/fixtures/studio-site): three options of the
// hero made by the CLI appear live as rows under the home page's row (the other frames do not reload), an edit of an
// option's section.html reloads only its frames, the home page's prototype shows in the options (not inside the
// replaced hero), Keep dims the others, Discard takes their rows away at once and their files after the Undo's time,
// a new page comes badged new and greys once looked at, and the site's code is untouched. Needs a browser:
//   SITE_KIT_BROWSER=1 node --test test/studio-drafts.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { on, openStudio } from "./studio-harness.mjs";

const skip = !on && "set SITE_KIT_BROWSER=1";
const OPTS = ["home-hero-b", "home-hero-c", "home-hero-d"];

describe("drafts on the board", { skip }, () => {
  let s;
  const dir = () => join(s.root, "design/prototype/drafts");
  const draft = (id) => JSON.parse(readFileSync(join(dir(), id, "draft.json"), "utf8"));
  const rowIds = () => s.page.evaluate(() => window.__studio.board.rows().map((r) => r.id));
  const liveRow = (id) => s.page.evaluate((id) => { const fr = window.__studio.board.frames().filter((f) => f.rowId === id); return fr.length > 0 && fr.every((f) => f.state === "live" && f.doc()?.readyState === "complete"); }, id);
  const zoomRow = (id) => s.page.evaluate((id) => { const b = window.__studio.board; b.zoomToFrames(b.frames().filter((f) => f.rowId === id)); }, id);
  const zoomRows = (ids) => s.page.evaluate((ids) => { const b = window.__studio.board; b.zoomToFrames(b.frames().filter((f) => ids.includes(f.rowId))); }, ids);
  const inDraft = (id, w, fn, arg) => s.inFrame(`variant:draft:${id}:${w}`, fn, arg);
  const frameOf = async (id, w) => (await s.frames()).find((f) => f.id.startsWith(`variant:draft:${id}:${w}x`)).id;
  const click = async (id, act) => { await zoomRow("draft:" + id); await s.page.click(`.lab.row[data-row="draft:${id}"] [data-act="${act}"]`); };
  // Discard asks first (round 3): the popover's answer
  const answer = (a) => s.page.click(`.dr-ask-pop [data-a="${a}"]`);
  const discardIt = async (id) => { await click(id, "discard"); await answer("yes"); };
  before(async () => { s = await openStudio(); }, { timeout: 90000 });
  after(async () => { await s?.close(); });

  test("three options of the hero made by the CLI appear live as rows under the home page, nothing else reloads", async () => {
    await s.markFrames();
    await s.page.evaluate(() => { window.__toasts = []; new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) window.__toasts.push(n.textContent); }).observe(document.getElementById("toasts"), { childList: true }); });
    const t0 = Date.now();
    for (const n of ["b", "c", "d"]) {
      const r = await s.cli("option", "home", ".hero", n);
      assert.equal(r.code, 0, r.out);
    }
    const tCli = Date.now() - t0;
    await s.until(async () => { const ids = await rowIds(); return OPTS.every((id) => ids.includes("draft:" + id)); }, { what: "the three rows" });
    const tRows = Date.now() - t0;
    const ids = await rowIds();
    const home = ids.indexOf("");
    assert.deepEqual(ids.slice(home, home + 4), ["", ...OPTS.map((id) => "draft:" + id)], "the options right under the home page's row, in the order made");
    // frames column by column under the original's
    const xs = await s.page.evaluate(() => { const b = window.__studio.board; const by = (r) => b.frames().filter((f) => f.rowId === r && f.kind !== "scrub").map((f) => [f.w, f.x]); return { home: by(""), b: by("draft:home-hero-b") }; });
    assert.deepEqual(xs.b, xs.home, "same screens at the same x as the home page's frames");
    assert.ok(Object.values(await s.framesKept()).every(Boolean), "the board's own frames kept their pages (no reload)");
    const toasts = await s.page.evaluate(() => window.__toasts);
    for (const n of ["b", "c", "d"]) assert.ok(toasts.some((t) => t.includes(`Claude made an option of the hero: ${n}`)), `a toast says so (${toasts.join(" | ")})`);
    await zoomRows(OPTS.map((id) => "draft:" + id));
    await s.until(async () => (await Promise.all(OPTS.map((id) => liveRow("draft:" + id)))).every(Boolean), { timeout: 20000, what: "the options' frames live" });
    const tLive = Date.now() - t0;
    console.log(`  CLI ${tCli} ms, rows ${tRows} ms, frames live ${tLive} ms after the first command`);
    const page = await inDraft("home-hero-b", "1440x900", (doc) => ({ url: doc.location.pathname + doc.location.search, draft: doc.documentElement.dataset.skDraft, option: doc.querySelector("[data-sk-option]")?.className }));
    assert.deepEqual(page, { url: "/?sk-draft=home-hero-b", draft: "home-hero-b", option: "hero" });
    const label = await s.page.textContent('.lab.row[data-row="draft:home-hero-b"]');
    assert.match(label, /^hero · option b option of Home/);
    assert.match(label, /KeepDiscardOpen ↗$/);
  });

  test("an edit of section.html reloads only that option's frames", async () => {
    await s.markFrames();
    const f = join(dir(), "home-hero-c", "section.html");
    writeFileSync(f, readFileSync(f, "utf8").replace(/<h1 class="hero__title"[^>]*>[^<]*<\/h1>/, '<h1 class="hero__title">Option C, edited</h1>'));
    await s.until(() => inDraft("home-hero-c", "1440x900", (doc) => doc.querySelector(".hero__title")?.textContent).then((t) => t === "Option C, edited"), { what: "the edited title in option c" });
    const kept = await s.framesKept();
    assert.ok(Object.values(kept).every(Boolean), "the board's page frames did not reload");
    const others = await s.page.evaluate(() => window.__studio.board.frames().filter((f) => f.rowId === "draft:home-hero-b").map((f) => f.win()?.__skTestMark === f.id));
    assert.ok(others.every(Boolean), "option b's frames did not reload");
  });

  test("the home page's prototype shows in an option, except inside the hero it replaces (board and a reload agree)", async () => {
    const opOn = (sel, id) => s.page.evaluate(async ([sel, id]) => {
      const st = window.__studio, f = st.board.frames().find((x) => x.id === "board::1440x900");
      const el = f.doc().querySelector(sel), sk = f.win().__skProto;
      await st.proto.edit({ id, kind: "style", scope: "element", targets: [sk.anchorOf(el, "")], props: { outline: { value: "3px solid red" } } }, { label: "test " + sel });
      return id;
    }, [sel, id]);
    await s.inFrame({ page: "", w: 1440 }, () => true);
    const outside = await opOn(".card", "o-test-outside"), inside = await opOn(".hero__title", "o-test-inside");
    const marks = (w) => inDraft("home-hero-b", w, (doc, ids) => ids.map((id) => !!doc.querySelector(`[data-sk-s~="${id}"]`)), [outside, inside]);
    const why = async (e) => { throw new Error(`${e.message}; [outside, inside] applied: ${JSON.stringify(await marks("1440x900"))}`); };
    await s.until(async () => JSON.stringify(await marks("1440x900")) === "[true,false]", { what: "outside applied, inside left out (on the board)" }).catch(why);
    // the frame's own page again: the server's payload decides the same
    await s.page.evaluate(() => window.__studio.board.frames().find((f) => f.rowId === "draft:home-hero-b" && f.w === 1440).win().location.reload());
    await s.page.waitForTimeout(300);
    await s.until(() => liveRow("draft:home-hero-b"), { what: "option b live again" });
    await s.until(async () => JSON.stringify(await marks("1440x900")) === "[true,false]", { what: "outside applied, inside left out (after a reload)" }).catch(why);
    const payload = await inDraft("home-hero-b", "1440x900", (doc) => { const p = doc.defaultView.__skProto.payload(); return { base: p.base, section: p.section, without: p.without }; });
    assert.deepEqual(payload, { base: "", section: true, without: [inside] });
    await s.page.evaluate((ids) => window.__studio.proto.remove(ids), [outside, inside]);
  });

  test("Keep one: kept, the others dimmed; Discard asks first, then the others go at once, rows and files", async () => {
    // the parts hear it: "draft-keep" on the studio's bus (state.js, the same module the page runs)
    await s.page.evaluate(async () => { const { on } = await import(window.__studio.app.route + "app/state.js"); on("draft-keep", (d) => { window.__kept = d.id; }); });
    await click("home-hero-b", "keep");
    await s.until(() => draft("home-hero-b").kept, { what: "b kept" });
    await s.until(() => s.page.evaluate(() => ["draft:home-hero-c", "draft:home-hero-d"].every((r) => window.__studio.board.frames().filter((f) => f.rowId === r).every((f) => f.el.classList.contains("dr-dim")))), { what: "c and d dimmed" });
    assert.equal(await s.page.evaluate(() => window.__studio.board.frames().filter((f) => f.rowId === "draft:home-hero-b").some((f) => f.el.classList.contains("dr-dim"))), false, "the kept one is not dimmed");
    assert.match(await s.page.textContent('.lab.row[data-row="draft:home-hero-b"]'), /✓ kept/);
    assert.equal(await s.page.evaluate(() => window.__kept), "home-hero-b", "draft-keep was emitted");
    await s.markFrames();
    // Discard asks first: «Keep it» leaves the row and its files
    await click("home-hero-d", "discard");
    await s.page.waitForSelector(".dr-ask-pop");
    assert.match(await s.page.textContent(".dr-ask-pop"), /Discard .*\?/);
    await answer("no");
    assert.equal(await s.page.$(".dr-ask-pop"), null, "the question closed");
    assert.ok((await rowIds()).includes("draft:home-hero-d"), "d stays after «Keep it»");
    assert.ok(existsSync(join(dir(), "home-hero-d")));
    // «Discard» takes the row and the files at once: no Undo's wait
    for (const id of ["home-hero-c", "home-hero-d"]) {
      const t0 = Date.now();
      await discardIt(id);
      await s.until(async () => !(await rowIds()).includes("draft:" + id), { what: `${id}'s row gone` });
      await s.until(() => !existsSync(join(dir(), id)), { timeout: 3000, what: `${id}'s files gone at once` });
      assert.ok(Date.now() - t0 < 3000, `${id} discarded in ${Date.now() - t0} ms`);
    }
    assert.equal(await s.page.evaluate(() => window.__studio.board.frames().filter((f) => /home-hero-[cd]/.test(f.rowId)).length), 0, "their frames are gone");
    await s.page.evaluate(() => window.__studio.app.drafts.flush());
    assert.deepEqual(readdirSync(dir()).sort(), ["home-hero-b"], "only the kept one is left");
    const marks = await s.framesKept();
    assert.ok(Object.values(marks).every(Boolean), "the board's page frames did not reload through keep and discard");
    const bLive = await s.page.evaluate(() => window.__studio.board.frames().filter((f) => f.rowId === "draft:home-hero-b" && f.state === "live").every((f) => f.win()?.__skTestMark === f.id));
    assert.ok(bLive, "the kept option's live frames did not reload either");
  });

  test("a new page comes badged new at the end and greys once looked at", async () => {
    // look away first: a row that is on screen and readable the moment it comes would be seen at once
    await s.page.evaluate(() => { const b = window.__studio.board; b.view.tx = -1e6; b.view.ty = -1e6; b.apply(); });
    const r = await s.cli("page", "gifts", "--name", "Gifts");
    assert.equal(r.code, 0, r.out);
    await s.until(async () => (await rowIds()).at(-1) === "draft:page-gifts", { what: "the new page's row at the end" });
    await s.page.waitForTimeout(1800);
    assert.equal(draft("page-gifts").seen, false, "not looked at yet");
    const badge = () => s.page.evaluate(() => { const b = document.querySelector('.lab.row[data-row="draft:page-gifts"] .rbadge'); return b && { text: b.textContent, seen: b.classList.contains("seen") }; });
    await zoomRow("draft:page-gifts");
    assert.deepEqual(await badge(), { text: "new", seen: false });
    await s.until(() => draft("page-gifts").seen, { timeout: 12000, what: "seen after it was looked at" });
    await s.until(async () => (await badge())?.seen, { what: "the badge greys" });
    assert.equal((await badge()).text, "page", "after the look: its kind, not «new page»");
  });

  test("needs shows live in the row's label; a click on an unseen row's label marks it seen; a discard takes its selection", async () => {
    await s.page.evaluate(() => { const b = window.__studio.board; b.view.tx = -1e6; b.view.ty = -1e6; b.apply(); });
    assert.equal((await s.cli("option", "home", ".hero", "e")).code, 0);
    await s.until(async () => (await rowIds()).includes("draft:home-hero-e"), { what: "option e's row" });
    assert.equal((await s.cli("need", "home-hero-e", "a change in .btn for every page")).code, 0);
    await zoomRow("draft:home-hero-e");
    await s.until(() => s.page.evaluate(() => document.querySelector('.lab.row[data-row="draft:home-hero-e"] .dr-need')?.textContent), { what: "the needs chip" })
      .then((t) => assert.equal(t, "needs a change in .btn for every page — waiting"));
    // seen by a click (before the 1.5 s on screen could do it)
    await s.page.click('.lab.row[data-row="draft:home-hero-e"] b');
    await s.until(() => draft("home-hero-e").seen, { timeout: 1200, what: "seen by the click" });
    // an element selected in its frame, then Discard: the selection goes with the frames
    await s.until(() => liveRow("draft:home-hero-e"), { timeout: 20000, what: "option e live" });
    await s.page.evaluate(() => { const st = window.__studio, f = st.board.frames().find((x) => x.rowId === "draft:home-hero-e" && x.w === 1440); st.app.sel.set([[f, f.doc().querySelector(".hero__title")]]); });
    assert.equal(await s.page.evaluate(() => window.__studio.app.sel.items.length), 1);
    await discardIt("home-hero-e");
    assert.equal(await s.page.evaluate(() => window.__studio.app.sel.items.length), 0, "nothing selected in a discarded option");
    await s.page.evaluate(() => window.__studio.app.drafts.flush());
    assert.ok(!existsSync(join(dir(), "home-hero-e")));
  });

  test("the site's code is unchanged, and the page had no errors", async () => {
    assert.deepEqual(s.changed(), []);
    assert.deepEqual(s.errors, []);
  });
});
