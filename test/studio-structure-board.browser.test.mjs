// Selection and structure on the studio's board, driven as a person does (test/studio-harness.mjs, the test site shaped
// like qq): ⌥-drag a button to duplicate it, drag the copy into another container, delete it, undo all three; a marquee
// over a frame (⌘-drag) and on the empty canvas; ⌘D; ⌘C on one page and ⌘V on another. After each step the page is
// checked in every live frame of its page, the prototype's file holds what the step made, and the site's code is
// untouched throughout.
//   SITE_KIT_BROWSER=1 node --test test/studio-structure-board.browser.test.mjs
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { on, openStudio } from "./studio-harness.mjs";

const skip = !on && "set SITE_KIT_BROWSER=1";
const HOME = { page: "", w: 1440 }, ABOUT = { page: "about/", w: 1440 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe("structure on the board", { skip }, () => {
  let s;
  before(async () => { s = await openStudio(); }, { timeout: 120000 });
  after(async () => { await s?.close(); });

  /** fn(doc) in every live frame of a page; the distinct answers (one answer: every frame agrees) */
  const everyFrame = (page, fn) => s.page.evaluate(([page, src]) => {
    const fn = (0, eval)(`(${src})`);
    return [...new Set(window.__studio.board.live().filter((f) => f.page === page && f.kind === "board").map((f) => JSON.stringify(fn(f.doc()))))].map((x) => JSON.parse(x));
  }, [page, fn.toString()]);
  /** the frames agree on `want` (polled: an undo reaches the frames a moment after the file) */
  async function frames(page, fn, want, timeout = 6000) {
    const t0 = Date.now();
    for (;;) {
      const got = await everyFrame(page, fn);
      try { assert.deepEqual(got, want); return; } catch (e) { if (Date.now() - t0 > timeout) throw e; }
      await sleep(60);
    }
  }
  /** wait until the prototype's file has n ops; returns them */
  async function opsAre(n, timeout = 8000) {
    const t0 = Date.now();
    for (;;) { const p = s.prototype(); if (p.ops.length === n) return p.ops; if (Date.now() - t0 > timeout) throw new Error(`the prototype has ${p.ops.length} ops, not ${n}: ${p.ops.map((o) => o.label).join(", ")}`); await sleep(50); }
  }
  /** ⌘Z once per step, each step leaving this many ops in the file (one gesture: one step, whatever its ops) */
  const undo = async (...left) => { for (const n of left) { await s.press("Mod+z"); await opsAre(n); } };

  test("⌥-drag duplicates a button into another container, a drag moves the copy, Delete removes it, and three undos take it all back", async () => {
    await s.clickIn(HOME, ".list__more .btn");
    await s.waitSelection((x) => x[0]?.classes.includes("btn"));
    const from = await s.pointOf(HOME, ".list__more .btn");
    const to = await s.pointOf(HOME, ".band__row .btn", { at: [0.15, 0.5] });
    await s.drag(from, to, { modifiers: ["Alt"] });
    let ops = await opsAre(1);
    assert.equal(ops[0].op, "duplicate");
    assert.equal(ops[0].label, "btn duplicated into band › row");
    assert.match(ops[0].to.parent.k, /div\.col\.band__row/);
    await frames("", (d) => [...d.querySelectorAll(".band__row > *")].map((e) => e.textContent.trim() + (e.hasAttribute("data-sk-p") ? "*" : "")), [["Roasted on Mondays, sent on Tuesdays.", "All coffee*", "How we roast"]]);
    let sel = await s.selection();
    assert.equal(sel.length, 1); assert.equal(sel[0].text, "All coffee");
    assert.ok(await s.page.evaluate(() => window.__studio.app.sel.primary.anchor.p), "the copy is selected, named by its op");

    // move the copy back beside the original, after it
    const copy = await s.pointOf(HOME, ".band__row .btn", { index: 0 });
    const beside = await s.pointOf(HOME, ".list__more .btn", { at: [0.9, 0.5] });
    await s.drag(copy, beside);
    ops = await opsAre(2);
    assert.equal(ops[1].op, "move");
    assert.equal(ops[1].label, "btn moved into list › more");
    await frames("", (d) => [d.querySelectorAll(".list__more .btn").length, d.querySelectorAll(".band__row .btn").length, d.querySelector(".list__more .btn:last-child").hasAttribute("data-sk-p")], [[2, 1, true]]);

    // delete it: the selection goes to the button before it
    await s.press("Delete");
    ops = await opsAre(3);
    assert.equal(ops[2].label, "btn deleted");
    await frames("", (d) => d.querySelectorAll(".btn").length, [2]);
    sel = await s.selection();
    assert.equal(sel[0].text, "All coffee"); assert.equal(sel[0].k?.includes("a.btn"), true);
    assert.deepEqual(s.changed(), [], "the site's code untouched");

    // undo, step by step: the copy comes back where it was moved to, then back in the band, then gone
    await undo(2);
    await frames("", (d) => [d.querySelectorAll(".list__more .btn").length, d.querySelectorAll(".band__row .btn").length], [[2, 1]]);
    await undo(1);
    await frames("", (d) => [d.querySelectorAll(".list__more .btn").length, d.querySelectorAll(".band__row .btn").length], [[1, 2]]);
    await undo(0);
    await frames("", (d) => [d.querySelectorAll(".btn").length, d.querySelectorAll("[data-sk-p]").length], [[2, 0]]);
    assert.deepEqual(s.changed(), []);
    assert.deepEqual(s.errors, []);
  });

  test("⌘-drag over a frame takes the cards inside it; ⌘D duplicates both; ⌘C, then ⌘V on another page; undo", { timeout: 60000 }, async () => {
    const a = await s.pointOf(HOME, ".card", { index: 0, at: [0.03, 0.03], inside: true });
    const b = await s.pointOf(HOME, ".card", { index: 1, at: [0.97, 0.97], inside: true });
    await s.drag({ x: a.x - 10, y: a.y - 10 }, { x: b.x + 10, y: b.y + 10 }, { modifiers: [process.platform === "darwin" ? "Meta" : "Control"] });
    const sel = await s.waitSelection((x) => x.length === 2);
    assert.deepEqual(sel.map((x) => x.classes[0]), ["card", "card"], "the two cards, not their insides");
    await s.press("Mod+d");
    let ops = await opsAre(2);
    assert.deepEqual(ops.map((o) => o.label), ["2 elements duplicated", "2 elements duplicated"]);
    await frames("", (d) => [...d.querySelectorAll(".list__grid > .card")].map((c) => c.getAttribute("data-sk-ik") + (c.hasAttribute("data-sk-p") ? "*" : "")),
      [["slug=kenya-kisii", "slug=kenya-kisii*", "slug=ethiopia-bekele", "slug=ethiopia-bekele*", "slug=brazil-santa-maria", "slug=colombia-alta", "slug=vietnam-mon", "slug=q-optimistic"]]);
    assert.deepEqual((await s.selection()).map((x) => x.classes[0]), ["card", "card"]);
    assert.ok(await s.page.evaluate(() => window.__studio.app.sel.items.every((i) => i.anchor.p)), "the copies are the selection");

    // copy the copies, paste after the about page's title
    await s.press("Mod+c");
    await s.clickIn(ABOUT, ".about__title");
    await s.waitSelection((x) => x[0]?.classes.includes("about__title"));
    await s.press("Mod+v");
    ops = await opsAre(4);
    assert.deepEqual(ops.slice(2).map((o) => [o.op, o.to.parent.page, o.from.page, o.label]), [["insert", "about/", "", "2 elements pasted"], ["insert", "about/", "", "2 elements pasted"]]);
    await frames("about/", (d) => [...d.querySelector(".about .col").children].slice(0, 3).map((e) => e.className + (e.hasAttribute("data-sk-p") ? "*" : "")), [["about__title", "card*", "card card--special*"]]);
    assert.ok(!ops[2].html.includes("data-sk"), "the pasted HTML carries no studio attributes");
    await undo(2);                                    // the paste (both elements, one step)
    await frames("about/", (d) => d.querySelectorAll(".card").length, [0]);
    await undo(0);                                    // the duplicate
    await frames("about/", (d) => d.querySelectorAll(".card").length, [0]);
    await frames("", (d) => d.querySelectorAll(".card").length, [6]);
    assert.deepEqual(s.prototype().ops, []);
    assert.deepEqual(s.changed(), []);
  });

  test("a drag on the empty canvas draws a marquee and takes the topmost elements of the frame inside it; a click there clears", async () => {
    // the whole 390 home frame in view, the empty canvas around it
    const box = await s.page.evaluate(() => {
      const b = window.__studio.board, f = b.frames().find((f) => f.page === "" && f.w === 390 && f.kind === "board");
      b.zoomToFrames([f], 120);
      const r = f.el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });
    await sleep(300);
    const empty = { x: box.left - 40, y: box.top - 30 };
    assert.ok(await s.page.evaluate(([x, y]) => { const t = document.elementFromPoint(x, y); return t.id === "canvas" || t.id === "world" || t.classList.contains("labels"); }, [empty.x, empty.y]), "the start is the empty canvas");
    await s.drag(empty, { x: box.right + 20, y: box.bottom + 20 });
    // the whole frame in the marquee: the page's topmost boxes in view (here its <main>), not their insides
    const sel = await s.waitSelection((x) => x.length > 0);
    assert.ok(sel.some((x) => x.tag === "main"), JSON.stringify(sel.map((x) => x.tag)));
    assert.ok(sel.every((x) => x.frameId === "board::390x844"), "only the frame inside the marquee");
    const nested = await s.page.evaluate(() => { const els = window.__studio.app.sel.items.map((i) => i.el); return els.some((a) => els.some((b) => a !== b && a.contains(b))); });
    assert.equal(nested, false, "no element of the selection holds another");
    const ms = await s.page.evaluate(() => window.__studio.app.metrics.lastMarquee);
    assert.ok(ms && ms.elements === sel.length, JSON.stringify(ms));
    await s.page.mouse.click(empty.x, empty.y);
    await s.waitSelection((x) => x.length === 0);
    assert.deepEqual(s.errors, []);
  });
});
