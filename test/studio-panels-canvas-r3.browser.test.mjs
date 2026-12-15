// The panels' paths into the canvas (CONTRACTS.md §13, §16), on the integrated studio in a real Chromium, on the test
// site: «Sets on the canvas» puts `src: {set}` frames on the open canvas page (13, 38); «Go to main component» is in the
// canvas's right-click menu on an element of a component (22); a comment on an empty spot of the canvas belongs to the
// open canvas page by its own id (3).
//   SITE_KIT_BROWSER=1 node --test test/studio-panels-canvas-r3.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { on } from "./studio-harness.mjs";
import { openCanvas } from "./studio-canvas-harness.mjs";

const skip = !on && "set SITE_KIT_BROWSER=1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe("the panels on the canvas", { skip }, () => {
  let s;
  before(async () => { s = await openCanvas(); }, { timeout: 90000 });
  after(async () => { await s?.close(); });
  const pageId = () => s.page.evaluate(() => { const p = window.__studio.app.canvas?.page?.(); return typeof p === "string" ? p : p?.id || null; });

  test("the canvas is there, with an open page", async () => {
    assert.equal(await s.page.evaluate(() => typeof window.__studio.app.canvas?.put), "function");
    const id = await pageId();
    assert.ok(id && id !== "board", `the open canvas page has its own id: ${id}`);
  });

  test("a component clicked in the list before the Components view was ever opened opens that component there", async () => {
    if (await s.page.isVisible('#left-tabs [data-id="layers"]')) await s.page.click('#left-tabs [data-id="layers"]');
    await s.page.evaluate(() => localStorage.clear());
    if ((await s.page.getAttribute(".lc-fold", "aria-expanded")) !== "true") await s.page.click(".lc-fold");
    await s.page.waitForSelector(".lc-row", { timeout: 20000 });
    const name = await s.page.evaluate(() => [...document.querySelectorAll(".lc-row")].at(-1).dataset.name);
    await s.page.click(`.lc-row[data-name="${name}"]`);
    await s.page.waitForFunction((n) => window.__studio.shell.currentView() === "components" && document.querySelector(".cv__head h2")?.textContent === n, name, { timeout: 20000 })
      .catch(async () => assert.fail(`the view shows «${await s.page.evaluate(() => document.querySelector(".cv__head h2")?.textContent)}», not «${name}»`));
    await s.page.evaluate(() => window.__studio.shell.showView("board"));
  });

  test("«Sets on the canvas» puts the folder's sets as src:{set} frames on the open page (13, 38)", async () => {
    if (await s.page.isVisible('#left-tabs [data-id="layers"]')) await s.page.click('#left-tabs [data-id="layers"]');
    await s.page.waitForSelector(".lc-sets");
    const before = await s.page.evaluate(() => window.__studio.app.canvas.objects().filter((o) => o.src?.set).length);
    await s.page.click(".lc-sets");
    await s.page.waitForFunction((n) => window.__studio.app.canvas.objects().filter((o) => o.src?.set).length > n, before, { timeout: 10000 });
    const sets = await s.page.evaluate(() => window.__studio.app.canvas.objects().filter((o) => o.src?.set).map((o) => ({ type: o.type, set: o.src.set })));
    assert.ok(sets.every((o) => o.type === "frame"), JSON.stringify(sets));
    assert.ok(sets.some((o) => o.set === "btn"), `btn's set is there: ${sets.map((o) => o.set).join(", ")}`);
    // and the board shows them as frames of kind set
    await s.page.waitForFunction(() => window.__studio.board.frames().some((f) => f.kind === "set"), null, { timeout: 15000 });
    console.log(`  ${sets.length} sets on the canvas: ${sets.map((o) => o.set).join(", ")}`);
    // a live set frame shows its set: nothing of the frame's own (its grey placeholder) is painted over the set box
    const btn = await s.page.evaluate(() => window.__studio.app.canvas.objects().find((o) => o.src?.set === "btn").id);
    await s.page.evaluate((id) => { const C = window.__studio.canvas; window.__studio.board.zoomToFrames([C.boxOf(C.byId(id))], 40); }, btn);
    await s.page.waitForFunction((id) => { const f = window.__studio.board.byId(id); return f?.state === "live" && f.setBox?.querySelector("iframe")?.contentDocument?.querySelector("[data-sk-set]"); }, btn, { timeout: 20000 });
    await sleep(2500);                                                        // the board's picture timer has run over it
    const cover = await s.page.evaluate((id) => {
      const f = window.__studio.board.byId(id), kids = [...f.el.children], i = kids.indexOf(f.setBox);
      return kids.slice(i + 1).filter((k) => !k.classList.contains("hit") && !k.classList.contains("hls") && getComputedStyle(k).display !== "none").map((k) => k.className);
    }, btn);
    assert.deepEqual(cover, [], "nothing painted over the live set");
    // the card's set: each cell is the card at its width on the page at that screen (not the width of the page's column)
    const card = await s.page.evaluate(() => window.__studio.app.canvas.objects().find((o) => o.src?.set === "card").id);
    await s.page.evaluate((id) => { const C = window.__studio.canvas; window.__studio.board.zoomToFrames([C.boxOf(C.byId(id))], 40); }, card);
    await s.page.waitForFunction((id) => { const f = window.__studio.board.byId(id); return f?.state === "live" && f.setBox?.querySelector("iframe")?.contentDocument?.querySelector("[data-sk-set] [data-sk-cell] .card"); }, card, { timeout: 20000 });
    const widths = await s.page.evaluate((id) => {
      const st = window.__studio, page = st.board.live().find((x) => x.page === "" && x.w === 1440)?.doc().querySelector(".card");
      const d = st.board.byId(id).setBox.querySelector("iframe").contentDocument;
      return { page: page && Math.round(page.getBoundingClientRect().width), cells: [...d.querySelectorAll("[data-sk-cell] > .card, [data-sk-cell] .card")].map((c) => Math.round(c.getBoundingClientRect().width)) };
    }, card);
    assert.ok(widths.page > 0 && widths.cells.length && widths.cells.every((w) => Math.abs(w - widths.page) <= 1), `the card's cells as wide as on the page: ${JSON.stringify(widths)}`);
    // the set's frame hugs its set (Figma): nothing of the set below the frame's foot, and no tall empty band under it
    const fit = await s.page.evaluate((id) => {
      const st = window.__studio, o = st.canvas.byId(id), d = st.board.byId(id).setBox.querySelector("iframe").contentDocument;
      return { h: o.h, bottom: Math.ceil(d.querySelector("[data-sk-set]").getBoundingClientRect().bottom) };
    }, card);
    assert.ok(fit.bottom <= fit.h && fit.h - fit.bottom < 200, `the card's set ends inside its frame: ${JSON.stringify(fit)}`);
    await s.page.keyboard.press("Meta+z").catch(() => {});
  });

  test("«Go to main component» is in the canvas's right-click menu on a component's element (22)", async () => {
    const fid = await s.page.evaluate(() => window.__studio.board.frames().find((f) => f.page === "" && !f.hidden && f.state === "live" && f.doc()?.querySelector(".btn"))?.id);
    assert.ok(fid, "a live frame of the home page on the canvas");
    const p = await s.pointOf(fid, ".btn", { index: 0 });
    await s.page.mouse.click(p.x, p.y, { button: "right" });
    await s.page.waitForSelector("#ctx-menu", { state: "visible", timeout: 5000 });
    const text = await s.page.innerText("#ctx-menu");
    assert.match(text, /Go to main component · btn[\s\S]*⌥⌘M/);
    await s.page.keyboard.press("Escape");
  });

  test("a component dragged from the Assets tab: on the empty canvas a canvas object, inside a frame a real element (24)", async () => {
    await s.page.click('#left-tabs [data-id="assets"]');
    await s.page.waitForSelector(".as-tile.as-comp", { timeout: 20000 });
    const name = await s.page.evaluate(() => (document.querySelector('.as-tile.as-comp[data-id="btn"]') || document.querySelector(".as-tile.as-comp")).dataset.id);
    const all = (await s.state()).objects, left = Math.min(...all.map((o) => o.x)), top = Math.min(...all.map((o) => o.y));
    const narrow = all.filter((o) => o.type === "frame" && !o.src?.set).sort((a, b) => a.w - b.w)[0];
    await s.zoomTo([narrow.id], 200);
    await sleep(300);
    // the drag starts on the tile itself: what the canvas gets is what the Assets tab put on the drag
    const drag = (x, y) => s.page.evaluate(([x, y, name]) => {
      const tile = document.querySelector(`.as-tile.as-comp[data-id="${name}"]`), dt = new DataTransfer();
      tile.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt }));
      const carried = dt.getData("application/x-sk-asset");
      const cv = document.getElementById("canvas"), at = { clientX: x, clientY: y, bubbles: true, cancelable: true, dataTransfer: dt };
      cv.dispatchEvent(new DragEvent("dragenter", at)); const over = !cv.dispatchEvent(new DragEvent("dragover", at)); cv.dispatchEvent(new DragEvent("drop", at));
      tile.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: dt }));
      return { over, carried: carried ? JSON.parse(carried) : null };
    }, [x, y, name]);
    const e = await s.emptyNear(left - 150, top + 100);
    const d0 = await drag(e.x, e.y);
    assert.ok(d0.carried, "the tile puts application/x-sk-asset on the drag");
    assert.deepEqual([d0.carried.kind, d0.carried.id], ["component", name]);
    assert.match(d0.carried.html, /^<[a-z]/, "the component's own markup goes with it");
    assert.equal(d0.over, true, "the canvas takes the drag");
    const st = await s.waitObjects((o) => o.some((x) => x.type === "element" && x.src?.from === `component:${name}`), "a canvas object");
    const loose = st.objects.find((x) => x.type === "element" && x.src?.from === `component:${name}`);
    assert.equal(loose.page, await pageId(), "on the open canvas page");
    assert.equal(loose.src.html, d0.carried.html);
    assert.equal(s.prototype().ops.filter((o) => o.op === "insert").length, 0, "nothing went into the site's pages");
    const ops0 = s.prototype().ops.length;
    const mid = await s.screenOf(narrow.x + narrow.w / 2, narrow.y + Math.min(narrow.h, 800) * 0.4);
    const inFrame = await s.page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("#canvas"), [mid.x, mid.y]);
    assert.ok(inFrame, "the point is over the frame");
    await drag(mid.x, mid.y);
    await s.until(() => s.prototype().ops.length === ops0 + 1, { what: "the insert" });
    const op = s.prototype().ops.at(-1);
    assert.equal(op.op, "insert");
    assert.equal(op.html, d0.carried.html);
    const made = () => s.page.evaluate(([fid, id]) => window.__studio.board.byId(fid)?.iframe?.contentDocument?.querySelectorAll(`[data-sk-p="${id}:0"]`).length ?? -1, [narrow.id, op.id]);
    await s.until(async () => (await made()) === 1, { what: "the element in the frame's page" });
    await s.page.evaluate(() => window.__studio.app.undo("undo"));
    await s.until(() => s.prototype().ops.length === ops0, { what: "undone" });
    assert.equal(await made(), 0, "undone in the page too");
    await s.page.evaluate((id) => window.__studio.canvas.remove([id]), loose.id);
    await s.page.click('#left-tabs [data-id="layers"]');
  });

  test("a comment on an empty spot of the canvas belongs to the open page by its id (3)", async () => {
    const id = await pageId();
    const c = await s.page.evaluate(() => {
      const r = document.querySelector("#canvas").getBoundingClientRect();
      for (let y = r.bottom - 30; y > r.top + 30; y -= 20) for (let x = r.right - 30; x > r.left + 30; x -= 20) {
        const el = document.elementFromPoint(x, y);
        if (el && (el.id === "canvas" || el === window.__studio.board.world)) return { x, y };
      }
      return null;
    });
    assert.ok(c, "an empty spot on the canvas");
    await s.press("c");
    await s.page.mouse.click(c.x, c.y);
    await s.page.waitForSelector(".ccompose textarea:focus", { timeout: 3000 });
    await s.page.keyboard.type("A spot on the canvas");
    await s.page.keyboard.press("Enter");
    const dir = join(s.root, "design/comments");
    const find = () => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8"))).find((x) => x.thread[0].text === "A spot on the canvas") : null);
    await s.until(() => !!find(), { what: "the comment written" });
    const made = find();
    assert.equal(made.where?.canvas, id, JSON.stringify(made.where));
    assert.equal(made.page, `canvas:${id}`);
  });
});
