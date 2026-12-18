// The layers panel in a real Chromium, on the test site (test/fixtures/studio-site): the tree names the hero's links,
// the search finds them, a click on a row selects the element on the canvas (in every frame of its page), a selection
// on the canvas reveals its row, a drag between two rows is a move of the prototype that every frame of the page
// follows, and undo takes it back, with the site's code untouched throughout. Runs only when asked:
//   SITE_KIT_BROWSER=1 node --test test/studio-layers.browser.test.mjs
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { on, openStudio } from "./studio-harness.mjs";

const skip = !on && "set SITE_KIT_BROWSER=1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe("the layers panel", { skip }, () => {
  let s;
  before(async () => {
    s = await openStudio();
    if (await s.page.isVisible('#left-tabs [data-id="layers"]')) await s.page.click('#left-tabs [data-id="layers"]');            // the left panel's tab (comments registers first)
    await s.page.waitForSelector(".ly-row", { timeout: 20000 });
  }, { timeout: 90000 });
  after(async () => { await s?.close(); });

  const rows = () => s.page.evaluate(() => window.__studio.app.layers.rows());
  const row = (name) => s.page.locator(".ly-row", { has: s.page.locator(".ly-name").getByText(name, { exact: true }) });
  /** the hero's links, in order, in every live frame of the home page */
  const orders = () => s.page.evaluate(() => window.__studio.board.frames().filter((f) => f.page === "" && f.state === "live").map((f) => [...f.doc().querySelectorAll(".hero__link")].map((a) => a.textContent.trim()).join(",")));
  const waitFor = async (fn, what, ms = 5000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`never: ${what}`); await sleep(60); } };

  test("the tree shows the home page, its repeats grouped and named", async () => {
    assert.equal(await s.page.getAttribute('#left-tabs [data-id="layers"]', "aria-selected"), "true", "the Layers tab is shown");
    const r = await rows();
    assert.ok(r.length > 0, "rows");
    assert.equal(await s.page.evaluate(() => window.__studio.app.layers.frame().page), "", "the board's first page");
    await s.page.fill(".ly-search input", "hero link");
    await waitFor(async () => (await rows()).some((x) => x.name === "3 × hero › link"), "the group of links");
    const names = (await rows()).map((x) => x.name);
    assert.ok(names.includes("hero › links"), "the ancestors stay");
    assert.equal(names.filter((n) => n === "hero › link").length, 3, "each link, inside the open group");
    assert.deepEqual(s.errors, []);
  });

  test("a click on a row selects the element, marked in every frame of the page", async () => {
    await row("hero › link").first().locator(".ly-name").click();
    const [sel] = await s.waitSelection((x) => x[0]?.classes.includes("hero__link"));
    assert.equal(sel.text, "Catalog", "the first link");
    const marked = await s.page.evaluate(() => window.__studio.board.frames().filter((f) => f.page === "" && f.kind === "board" && f.state === "live" && f.hl.querySelector(".sel")).length);
    const live = await s.page.evaluate(() => window.__studio.board.frames().filter((f) => f.page === "" && f.kind === "board" && f.state === "live").length);
    assert.equal(marked, live, "outlined in every live home frame");
    assert.equal(await s.page.locator(".ly-row.sel").count(), 1, "its row is the selected one");
  });

  test("hovering a row marks the element in every live frame of its page", async () => {
    await row("hero › link").nth(1).hover();
    const marked = await s.page.evaluate(() => window.__studio.board.frames().filter((f) => f.page === "" && f.state === "live" && [...f.hl.querySelectorAll(".hl.hover")].length === 1).length);
    const live = await s.page.evaluate(() => window.__studio.board.frames().filter((f) => f.page === "" && f.state === "live").length);
    assert.equal(marked, live);
    await s.page.hover(".ly-search input");                         // off the rows, and not onto a frame
    await waitFor(() => s.page.evaluate(() => !window.__studio.board.frames().some((f) => f.hl?.querySelector(".hl.hover"))), "the marks go when the pointer leaves");
  });

  test("a selection on the canvas opens and highlights its row", async () => {
    await s.page.fill(".ly-search input", "");
    await s.page.evaluate(() => window.__studio.app.layers.collapseAll());
    await s.clickIn({ page: "", w: 1440 }, ".hero__label", { index: 2 });
    await waitFor(() => s.page.evaluate(() => document.querySelector(".ly-row.sel .ly-name")?.textContent === "hero › label"), "the label's row selected");
    const r = await rows();
    assert.ok(r.some((x) => x.name === "3 × hero › link"), "its ancestors opened");
  });

  test("dragging a row before its sibling moves the element in every frame; undo puts it back; the code is untouched", async () => {
    const was = await orders();
    assert.ok(was.every((o) => o === "Catalog,About,Contacts"), was.join(" | "));
    await s.page.fill(".ly-search input", "hero link");
    // the search is drawn (its count shows) and the rows are its own: the group's ancestors only
    await waitFor(() => s.page.evaluate(() => !document.querySelector(".ly-count").hidden && !window.__studio.app.layers.rows().some((r) => r.name === "hero › title")), "the search's rows");
    const links = s.page.locator(".ly-row", { has: s.page.locator(".ly-name").getByText("hero › link", { exact: true }) });
    const a = await links.nth(1).boundingBox(), b = await links.nth(0).boundingBox();
    const x = (await links.nth(1).locator(".ly-name").boundingBox()).x + 10;     // on the name (the triangle toggles)
    await s.page.mouse.move(x, a.y + a.height / 2);
    await s.page.mouse.down();
    for (let i = 1; i <= 8; i++) await s.page.mouse.move(x, a.y + a.height / 2 + (b.y + 2 - a.y - a.height / 2) * i / 8);
    await waitFor(() => s.page.locator(".ly-line").isVisible(), "the insertion line shows");
    await s.page.mouse.up();
    await waitFor(async () => (await orders()).every((o) => o === "About,Catalog,Contacts"), "every frame follows");
    await waitFor(() => s.prototype().ops.length === 1, "the prototype written");
    const ops = s.prototype().ops;
    assert.equal(ops[0].kind, "structure"); assert.equal(ops[0].op, "move");
    assert.match(ops[0].label, /moved before/);
    assert.ok(ops[0].to.before, "before the first link");
    assert.deepEqual(s.changed(), [], "the site's code is untouched");
    // the moved element stays selected
    await s.waitSelection((x) => x[0]?.text === "About" && x[0]?.classes.includes("hero__link"));
    await s.page.evaluate(() => window.__studio.app.undo("undo"));
    await waitFor(async () => (await orders()).every((o) => o === "Catalog,About,Contacts"), "the order back after undo");
    assert.equal(s.prototype().ops.length, 0, "the prototype is empty again");
    assert.deepEqual(s.changed(), []);
    assert.deepEqual(s.errors, []);
  });
  test("the tree's frame reloads: the tree is read again, its open rows kept, and a click selects in the new page", async () => {
    await s.page.fill(".ly-search input", "");
    await waitFor(() => s.page.evaluate(() => document.querySelector(".ly-count").hidden), "the search cleared");
    const f0 = await s.page.evaluate(() => window.__studio.app.layers.frame().id);
    const openBefore = (await rows()).map((x) => x.key);
    assert.ok(openBefore.length > 3, "some rows open");
    await s.page.evaluate(() => { const f = window.__studio.app.layers.frame(); window.__oldDoc = f.doc(); f.iframe.contentWindow.location.reload(); });
    await waitFor(() => s.page.evaluate(() => { const f = window.__studio.app.layers.frame(); const d = f && f.doc(); return d && d !== window.__oldDoc && d.readyState === "complete" && f.state === "live"; }), "the frame reloaded", 20000);
    await waitFor(async () => JSON.stringify((await rows()).map((x) => x.key)) === JSON.stringify(openBefore), "the same rows open after the reload", 5000)
      .catch(async (e) => { const now = (await rows()).map((x) => x.key); throw new Error(`${e.message}\nbefore: ${openBefore.join(" ; ")}\nnow: ${now.join(" ; ")}`); });
    assert.equal(await s.page.evaluate(() => window.__studio.app.layers.frame().id), f0);
    await row("hero › title").locator(".ly-name").click();
    await s.waitSelection((x) => x[0]?.classes.includes("hero__title"));
    assert.equal(await s.page.evaluate(() => { const p = window.__studio.app.sel.primary; return p.el.ownerDocument === p.frame.doc() && p.el.ownerDocument !== window.__oldDoc; }), true, "the element is the reloaded page's");
    assert.deepEqual(s.errors, []);
  });

  test("the keys move in the tree as in Figma: Tab and ⇧Tab to the siblings, Enter into the children, ⇧Enter to the parent", async () => {
    await s.page.fill(".ly-search input", "");
    await waitFor(() => s.page.evaluate(() => document.querySelector(".ly-count").hidden), "the search cleared");
    await s.page.fill(".ly-search input", "hero link");
    await waitFor(async () => (await rows()).some((x) => x.name === "3 × hero › link"), "the group of links");
    await row("hero › link").first().locator(".ly-name").click();
    await s.waitSelection((x) => x[0]?.text === "Catalog");
    await s.page.focus(".ly-scroll");
    await s.page.keyboard.press("Tab");
    await s.waitSelection((x) => x[0]?.text === "About" && x[0]?.classes.includes("hero__link"));
    await s.page.keyboard.press("Shift+Tab");
    await s.waitSelection((x) => x[0]?.text === "Catalog");
    await s.page.keyboard.press("Shift+Enter");                    // the group of links is not a layer: its parent
    await s.waitSelection((x) => x[0]?.classes.includes("hero__links"));
    await s.page.keyboard.press("Enter");
    await s.waitSelection((x) => x[0]?.classes.includes("hero__link") && x[0]?.text === "Catalog");
    assert.equal(await s.page.evaluate(() => document.activeElement?.closest(".ly") != null), true, "the focus stays in the tree");
    await s.page.fill(".ly-search input", "");
    assert.deepEqual(s.errors, []);
  });
});
