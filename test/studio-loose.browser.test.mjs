// A loose element (CONTRACTS.md §15; comments 36, 15): `/<page>?sk-loose=<object id>` shows that one element alone,
// still drawn by its page's CSS (the dark ground's colours, the column's container queries at the frame's width), and
// tells the studio its height. An element whose place is gone is shown from its html; one not on the canvas says so.
//   SITE_KIT_BROWSER=1 node --test test/studio-loose.browser.test.mjs
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { on, openStudio, ROUTE } from "./studio-harness.mjs";

describe("loose elements on the test site", { skip: !on && "set SITE_KIT_BROWSER=1" }, () => {
  let s, page;
  before(async () => { s = await openStudio(); page = await s.context.newPage(); }, { timeout: 120000 });
  after(async () => { await page?.close(); await s?.close(); });

  const api = (path, body) => page.evaluate(async ([u, b]) => { const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); return r.json(); }, [s.url.replace(/\/$/, "") + ROUTE + "api/" + path, body]);
  /** open the loose frame of an object at a width; its size messages collected */
  async function openLoose(id, w, h = 600) {
    await page.setViewportSize({ width: w, height: h });
    await page.addInitScript(() => { window.__sizes = []; window.addEventListener("message", (e) => { if (e.data?.type === "sk-loose-size") window.__sizes.push(e.data); }); });
    await page.goto(s.url + `?sk-loose=${encodeURIComponent(id)}`);
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-sk-loose") && window.__sizes.length > 0);
  }

  test("an element alone in its frame, in its page's colours, its height told to the studio", async () => {
    // the element as the page shows it
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto(s.url);
    await page.waitForFunction(() => window.__skProto);
    const before = await page.evaluate(() => {
      const el = document.querySelector(".hero__links");
      const label = el.querySelector(".hero__label");
      return { anchor: window.__skProto.anchorOf(el), color: getComputedStyle(label).color, bg: getComputedStyle(el.closest("[data-ground]")).backgroundColor, n: el.querySelectorAll(".hero__label").length };
    });
    const id = "e-loosetest0001";
    const r = await api("canvas/ops", { ops: [{ put: { id, page: "site-home", type: "element", x: 0, y: 1200, w: 600, h: 200, src: { page: "", anchor: before.anchor, html: null } } }], label: "loose", by: "Claude" });
    assert.equal(r.ok, true, r.error);

    await openLoose(id, 600);
    const now = await page.evaluate(() => {
      const shell = document.querySelector("[data-sk-loose-shell]");
      const el = shell.querySelector(".hero__links");
      const others = [...document.body.children].filter((c) => c !== shell && !["SCRIPT", "STYLE", "LINK", "TEMPLATE", "NOSCRIPT"].includes(c.tagName) && c.getBoundingClientRect().height > 0);
      return {
        alone: !!el && others.length === 0 && !document.querySelector(".nav") && !document.querySelector(".list"),
        n: el?.querySelectorAll(".hero__label").length,
        color: getComputedStyle(el.querySelector(".hero__label")).color,
        bg: getComputedStyle(el.closest("[data-ground]")).backgroundColor,
        ground: el.closest("[data-ground]")?.getAttribute("data-ground"),
        h: Math.ceil(shell.getBoundingClientRect().height), sizes: window.__sizes, scrollH: document.documentElement.scrollHeight,
      };
    });
    assert.equal(now.alone, true, "only the element is drawn");
    assert.equal(now.n, before.n, "the element whole, with its children");
    assert.equal(now.ground, "black");
    assert.equal(now.color, before.color, "its page's colour on its ground");
    assert.equal(now.bg, before.bg, "the ground's own background");
    assert.equal(now.sizes.at(-1).id, id);
    assert.equal(now.sizes.at(-1).h, now.h, "the studio is told its height");
    assert.ok(now.h > 0 && now.h < 400, `a height of its own (${now.h}), not the page's`);
  });

  test("with the width of the frame it came from (vw), it looks as it did there: its width, its type, at the left edge", async () => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto(s.url);
    await page.waitForFunction(() => window.__skProto);
    const before = await page.evaluate(() => {
      const el = document.querySelector(".hero__links"), r = el.getBoundingClientRect();
      return { anchor: window.__skProto.anchorOf(el), w: r.width, h: r.height, size: getComputedStyle(el.querySelector(".hero__label")).fontSize };
    });
    const id = "e-loosetest0003";
    await api("canvas/ops", { ops: [{ put: { id, page: "site-home", type: "element", x: 0, y: 2000, w: Math.round(before.w), h: 100, src: { page: "", anchor: before.anchor, html: null, vw: 1024, vh: 800 } } }], label: "loose", by: "Claude" });
    await openLoose(id, 1024, 800);                              // the canvas loads its page vw × vh (sizes count the screen's height)
    const now = await page.evaluate(() => {
      const el = document.querySelector("[data-sk-loose-shell] .hero__links"), r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, w: r.width, h: r.height, size: getComputedStyle(el.querySelector(".hero__label")).fontSize };
    });
    assert.equal(Math.abs(Math.round(now.left)), 0, "at the frame's left edge");
    assert.equal(Math.abs(Math.round(now.top)), 0, "at the frame's top edge (its margin lies outside it)");
    assert.equal(Math.round(now.w), Math.round(before.w), "its width in the page");
    assert.equal(Math.round(now.h), Math.round(before.h));
    assert.equal(now.size, before.size, "its type size in the page");
  });

  test("resized on the canvas, it lays out again at the object's width (as an element in Figma), live while the edge moves", async () => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto(s.url);
    await page.waitForFunction(() => window.__skProto);
    const before = await page.evaluate(() => { const el = document.querySelector(".hero__links"), r = el.getBoundingClientRect(); return { anchor: window.__skProto.anchorOf(el), w: r.width }; });
    const id = "e-loosetest0004", wide = Math.round(before.w) + 120;
    await api("canvas/ops", { ops: [{ put: { id, page: "site-home", type: "element", x: 0, y: 2400, w: wide, h: 100, src: { page: "", anchor: before.anchor, html: null, vw: 1024, vh: 800 } } }], label: "loose", by: "Claude" });
    await openLoose(id, 1024, 800);
    const width = () => page.evaluate(() => Math.round(document.querySelector("[data-sk-loose-shell] .hero__links").getBoundingClientRect().width));
    assert.equal(await width(), wide, "the object's width, not the page's");
    // the canvas tells the frame while the edge is dragged (engine.js placeFrame)
    await page.evaluate(([id, w]) => window.postMessage({ type: "sk-loose-w", id, w }, "*"), [id, wide + 80]);
    await page.waitForFunction((w) => Math.round(document.querySelector("[data-sk-loose-shell] .hero__links").getBoundingClientRect().width) === w, wide + 80);
    await page.evaluate(([id, w]) => window.postMessage({ type: "sk-loose-w", id, w }, "*"), [id, Math.round(before.w)]);
    await page.waitForFunction((w) => Math.abs(document.querySelector("[data-sk-loose-shell] .hero__links").getBoundingClientRect().width - w) < 1, before.w);
    await page.evaluate((id) => window.postMessage({ type: "sk-loose-w", id: "e-someoneelse01", w: 300 }, "*"), id);
    await page.waitForTimeout(200);
    assert.ok(Math.abs((await width()) - before.w) <= 1, "another object's message changes nothing");
  });

  test("an element whose place is gone is shown from its html; one not on the canvas says so", async () => {
    const id = "e-loosetest0002";
    await api("canvas/ops", { ops: [{ put: { id, page: "site-home", type: "element", x: 0, y: 1600, w: 400, h: 120, src: { page: "", anchor: { key: "nowhere|x|div.gone|0", path: [], text: "" }, html: `<p class="loose-test">From its html</p>` } } }], label: "loose", by: "Claude" });
    await openLoose(id, 400);
    assert.equal(await page.evaluate(() => document.querySelector("[data-sk-loose-shell] .loose-test")?.textContent), "From its html");
    await openLoose("e-notthere00001", 400);
    assert.match(await page.evaluate(() => document.querySelector("[data-sk-loose-shell]").textContent), /not on the canvas any more/);
  });
});
