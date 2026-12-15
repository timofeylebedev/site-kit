// Selection and structure on the canvas, in a real Chromium: the applier with the ops the canvas makes, on a bare page
// shaped like qq's catalogue (cards from a data list, buttons written by one helper, an empty box), and the rules of
// structure-core.js (marquee, drop, flow). The check after every scenario: the page as the studio leaves it after
// applying the ops one by one (live, as a frame does) is the page a fresh load with the same ops shows; also after
// taking the last op away and a middle one (undo, a change thrown away).
//   SITE_KIT_BROWSER=1 node --test test/studio-structure.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";

const on = process.env.SITE_KIT_BROWSER === "1";
const KIT = resolve(import.meta.dirname, "..");
const read = (p) => readFileSync(resolve(KIT, p), "utf8");
const strip = (src) => src.replace(/^export\s+(?=(const|function|let)\b)/gm, "");
// the applier as the dev server serves it (studio/vite.js): anchor.js without its exports, then app/applier.js
const APPLIER = `(function () {\n${strip(read("studio/anchor.js"))}\n${read("studio/app/applier.js")}\n})();`;
const CORE = `window.__core = (function () {\n${strip(read("studio/app/structure-core.js"))}\nreturn { marqueePick, dropAt, isNoop, flowOf, topmost, afterDelete, cleanHtml };\n})();`;

const SLUGS = ["kenya", "ethiopia", "brazil", "colombia", "vietnam", "blend"];
const BODY = `<section class="list" data-sk-k="t.mjs|render|section.list|0">
<div class="grid" data-sk-k="t.mjs|render|div.grid|0">${SLUGS.map((s, i) => `<article class="card" data-sk-k="t.mjs|card|article.card|0" data-sk-item="src/data/items.json#/items/${i}" data-sk-ik="slug=${s}"><h3 class="card__name" data-sk-k="t.mjs|card|h3.card__name|0">${s}</h3><p class="card__note" data-sk-k="t.mjs|card|p.card__note|0">note</p></article>`).join("")}</div>
<div class="row" data-sk-k="t.mjs|render|div.row|0"><a class="btn" data-sk-k="t.mjs|button|a.btn|0">One</a><a class="btn" data-sk-k="t.mjs|button|a.btn|0">Two</a><a class="btn" data-sk-k="t.mjs|button|a.btn|0">Three</a></div>
<div class="empty" data-sk-k="t.mjs|render|div.empty|0"></div>
</section>`;
const CSS = `body { margin: 0; font: 16px/1.2 sans-serif; } .grid { display: grid; grid-template-columns: repeat(3, 200px); gap: 10px; padding: 10px; }
.card { height: 100px; border: 1px solid #000; } .row { display: flex; gap: 10px; padding: 10px; } .btn { padding: 8px; border: 1px solid; }
.empty { height: 80px; margin: 10px; border: 1px dashed; }`;
const html = (ops = [], body = BODY) => `<!doctype html><html><head><style>${CSS}</style></head><body>${body}
<script type="application/json" id="sk-proto-data">${JSON.stringify({ gen: 1, page: "catalog/", ops, tokensCss: "" }).replace(/</g, "\\u003c")}</script>
<script>${APPLIER}</script><script>${CORE}</script></body></html>`;

describe("structure ops in the applier, and the canvas's rules", { skip: !on && "set SITE_KIT_BROWSER=1" }, () => {
  let browser, page, fresh, load;
  before(async () => {
    const { chromium } = createRequire(resolve(KIT, "package.json"))("playwright");
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
    const ctx = await browser.newContext({ viewport: { width: 900, height: 700 } });
    // each load is a real navigation (a new window: setContent would keep the applier of the last one)
    let next = html();
    await ctx.route("http://sk.test/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: next }));
    load = (p, ops = [], body) => { next = html(ops, body); return p.goto("http://sk.test/" + Math.random().toString(36).slice(2)); };
    page = await ctx.newPage(); fresh = await ctx.newPage();
  });
  after(async () => { await browser?.close(); });

  /** the page's body without its scripts: what the two loads must agree on */
  const shape = (p) => p.evaluate(() => { const b = document.body.cloneNode(true); b.querySelectorAll("script").forEach((s) => s.remove()); return b.innerHTML.replace(/\s+/g, " ").trim(); });
  const reset = () => load(page);
  /**
   * apply ops one at a time as the canvas does: each maker runs in the page (anchors read from the page as it is after
   * the ops before it) and returns an op; returns every op
   */
  async function stage(makers, ops = []) {
    for (const src of makers) {
      const op = await page.evaluate(([src, id]) => { const { anchorOf, find } = window.__skProto; const op = (0, eval)(`(${src})`)({ anchorOf, find, doc: document, page: "catalog/" }); if (op) op.id = id; return op; }, [src.toString(), `o-test${ops.length}`]);
      if (op) ops.push(op);
      await apply(ops);
    }
    return ops;
  }
  const apply = (ops) => page.evaluate((ops) => window.__skProto.apply({ ...window.__skProto.payload(), ops }), ops);
  /** a fresh load with these ops shows what the live page shows */
  async function same(ops, what) {
    await load(fresh, ops);
    assert.equal(await shape(page), await shape(fresh), `${what}: live and fresh differ`);
  }

  test("a duplicated card in a data list: the other cards keep their anchors; the copy and its insides move and go; undo at the end and in the middle", async () => {
    await reset();
    const ops = await stage([
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "duplicate", target: anchorOf(doc.querySelectorAll(".card")[1], page) }),
      // the third card (brazil): still itself, not the copy that now stands before it
      ({ anchorOf, doc, page }) => ({ kind: "style", scope: "element", targets: [anchorOf(doc.querySelectorAll(".card")[3], page)], props: { color: { value: "rgb(255, 0, 0)" } } }),
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "move", target: anchorOf(doc.querySelector('[data-sk-p="o-test0:0"]'), page), to: { parent: anchorOf(doc.querySelector(".grid"), page), before: null } }),
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "delete", target: anchorOf(doc.querySelectorAll(".card")[0], page) }),
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "move", target: anchorOf(doc.querySelector('[data-sk-p="o-test0:0"] .card__name'), page), to: { parent: anchorOf(doc.querySelector(".empty"), page), before: null } }),
    ]);
    assert.equal(ops.length, 5);
    assert.equal(ops[2].target.p, "o-test0:0", "the copy is named by the op that made it");
    assert.equal(ops[4].target.p, "o-test0:0/0", "and so are its insides");
    assert.deepEqual(ops[1].targets[0].items.map((i) => i.ik), ["slug=brazil"]);
    const now = await page.evaluate(() => ({
      cards: [...document.querySelectorAll(".grid > .card")].map((c) => c.getAttribute("data-sk-ik") + (c.hasAttribute("data-sk-p") ? "*" : "")),
      red: [...document.querySelectorAll(".card")].filter((c) => getComputedStyle(c).color === "rgb(255, 0, 0)").map((c) => c.getAttribute("data-sk-ik")),
      empty: document.querySelector(".empty").innerHTML,
      applied: window.__skProto.applied().map((a) => a.ok),
    }));
    assert.deepEqual(now.cards, ["slug=ethiopia", "slug=brazil", "slug=colombia", "slug=vietnam", "slug=blend", "slug=ethiopia*"]);
    assert.deepEqual(now.red, ["slug=brazil"], "the style stays on its card, not on the copy");
    assert.match(now.empty, /card__name[^>]*>ethiopia/);
    assert.deepEqual(now.applied, [true, true, true, true]);
    await same(ops, "after five ops");
    // undo: the last op, then a middle one (the copy's move), then the duplicate itself (what was made of it goes too)
    for (const [what, list] of [["the last op taken away", ops.slice(0, 4)], ["a middle op taken away", [ops[0], ops[1], ops[3], ops[4]]], ["the duplicate taken away", ops.slice(1)], ["all taken away", []]]) {
      await apply(list);
      await same(list, what);
    }
    assert.equal(await shape(page), await (async () => { await load(fresh); return shape(fresh); })(), "nothing left of any op");
    const orig = await page.evaluate(() => document.querySelectorAll(".card").length);
    assert.equal(orig, 6);
  });

  test("elements one helper writes (one key, told apart by place): a batch staged op by op deletes the right ones", async () => {
    await reset();
    const ops = await stage([
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "delete", target: anchorOf([...doc.querySelectorAll(".btn")].find((b) => b.textContent === "One"), page) }),
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "delete", target: anchorOf([...doc.querySelectorAll(".btn")].find((b) => b.textContent === "Three"), page) }),
    ]);
    assert.deepEqual(ops.map((o) => o.target.n), [0, 2], "each anchor names its place in the source (stampPlaces), whatever was deleted before it");
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll(".btn")].map((b) => b.textContent)), ["Two"]);
    await same(ops, "two deletes");
    await apply(ops.slice(0, 1));
    await same(ops.slice(0, 1), "the second delete undone");
  });

  test("a style on one of the elements one helper writes stays on it when a sibling of the same key moves, is copied or deleted before it", async () => {
    await reset();
    const two = ({ anchorOf, doc, page }) => ({ kind: "style", scope: "element", targets: [anchorOf([...doc.querySelectorAll(".btn")].find((b) => b.textContent === "Two"), page)], props: { color: { value: "rgb(255, 0, 0)" } } });
    const red = () => page.evaluate(() => [...document.querySelectorAll(".btn")].filter((b) => getComputedStyle(b).color === "rgb(255, 0, 0)").map((b) => b.textContent + (b.closest("[data-sk-p]") ? "*" : "")));
    const ops = await stage([
      two,
      // One moved after Three: Two is now the first «a.btn» in the page, but still the second in the source
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "move", target: anchorOf([...doc.querySelectorAll(".btn")].find((b) => b.textContent === "One"), page), to: { parent: anchorOf(doc.querySelector(".row"), page), before: null } }),
      // a copy of Three put before Two
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "duplicate", target: anchorOf([...doc.querySelectorAll(".btn")].find((b) => b.textContent === "Three"), page), to: { parent: anchorOf(doc.querySelector(".row"), page), before: anchorOf([...doc.querySelectorAll(".btn")].find((b) => b.textContent === "Two"), page) } }),
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "delete", target: anchorOf([...doc.querySelectorAll(".btn")].find((b) => b.textContent === "One"), page) }),
    ]);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll(".row .btn")].map((b) => b.textContent)), ["Three", "Two", "Three"]);
    assert.deepEqual(await red(), ["Two"], "the style is still on Two");
    await same(ops, "a style, then a move, a copy and a delete before it");
    for (const list of [[ops[0], ops[2], ops[3]], [ops[0], ops[1]], [ops[0]]]) { await apply(list); assert.deepEqual(await red(), ["Two"], `with ${list.map((o) => o.id).join(", ")}`); await same(list, "an op taken away"); }
    // anchored after the ops, on the page as it is now: the same element
    const again = await page.evaluate(() => window.__skProto.anchorOf([...document.querySelectorAll(".btn")].find((b) => b.textContent === "Two"), "catalog/").n);
    assert.equal(again, 1);
  });

  test("a style on an element an op deleted finds nothing, never a neighbour; an element moved into another item keeps its own items; a helper's element is found by its text when one more is written above it", async () => {
    await reset();
    const nameRed = () => page.evaluate(() => [...document.querySelectorAll(".card__name")].filter((n) => getComputedStyle(n).color === "rgb(255, 0, 0)").map((n) => n.textContent));
    // brazil's name red, then brazil's card deleted: no other name turns red
    let ops = await stage([
      ({ anchorOf, doc, page }) => ({ kind: "style", scope: "element", targets: [anchorOf(doc.querySelectorAll(".card__name")[2], page)], props: { color: { value: "rgb(255, 0, 0)" } } }),
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "delete", target: anchorOf(doc.querySelectorAll(".card")[2], page) }),
    ]);
    assert.deepEqual(await nameRed(), [], "the style of a deleted element lands nowhere");
    await same(ops, "style, then its element deleted");
    // ethiopia's name moved into kenya's card, then styled: the style is on ethiopia's name, kenya's stays black
    await reset();
    ops = await stage([
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "move", target: anchorOf(doc.querySelectorAll(".card__name")[1], page), to: { parent: anchorOf(doc.querySelectorAll(".card")[0], page), before: null } }),
      ({ anchorOf, doc, page }) => ({ kind: "style", scope: "element", targets: [anchorOf([...doc.querySelectorAll(".card__name")].find((n) => n.textContent === "ethiopia"), page)], props: { color: { value: "rgb(255, 0, 0)" } } }),
    ]);
    assert.deepEqual(ops[1].targets[0].items.map((i) => i.ik), ["slug=ethiopia"], "its items are the source's, not the card it now sits in");
    assert.deepEqual(await nameRed(), ["ethiopia"]);
    await same(ops, "moved into another item, then styled");
    // a style on «Two» (the second button the helper writes); then the source gains a button above it: still «Two»
    await reset();
    ops = await stage([({ anchorOf, doc, page }) => ({ kind: "style", scope: "element", targets: [anchorOf([...doc.querySelectorAll(".btn")].find((b) => b.textContent === "Two"), page)], props: { color: { value: "rgb(255, 0, 0)" } } })]);
    await load(page, ops, BODY.replace('<a class="btn" data-sk-k="t.mjs|button|a.btn|0">One</a>', '<a class="btn" data-sk-k="t.mjs|button|a.btn|0">Zero</a><a class="btn" data-sk-k="t.mjs|button|a.btn|0">One</a>'));
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll(".btn")].filter((b) => getComputedStyle(b).color === "rgb(255, 0, 0)").map((b) => b.textContent)), ["Two"], "found by its text, not by its old place (now «One»)");
  });

  test("an element moved out of its container and back; a copy moved and deleted by its op's name; the server's echo keeps the copy", async () => {
    await reset();
    const base = await shape(page);
    const ops = await stage([
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "move", target: anchorOf(doc.querySelectorAll(".btn")[1], page), to: { parent: anchorOf(doc.querySelector(".empty"), page), before: null } }),
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "move", target: anchorOf(doc.querySelector(".empty .btn"), page), to: { parent: anchorOf(doc.querySelector(".row"), page), before: anchorOf(doc.querySelectorAll(".row .btn")[1], page) } }),
    ]);
    assert.equal(await shape(page), base, "out and back: the page as it was");
    await same(ops, "out and back");
    // a copy with `to` (⌥-drag), then moved, then deleted: each by "<op>:0"
    await stage([
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "duplicate", target: anchorOf(doc.querySelectorAll(".btn")[0], page), to: { parent: anchorOf(doc.querySelector(".empty"), page), before: null } }),
    ], ops);
    await page.evaluate(() => { window.__copy = document.querySelector('[data-sk-p="o-test2:0"]'); });
    // the server's copy of the same ops, with when and by whom: not a change
    await apply(ops.map((o) => ({ ...o, at: "2026-12-14T00:00:00Z", by: "studio", label: "btn duplicated" })));
    assert.equal(await page.evaluate(() => document.querySelector('[data-sk-p="o-test2:0"]') === window.__copy), true, "the echo did not make the copy again");
    await stage([
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "move", target: anchorOf(doc.querySelector('[data-sk-p="o-test2:0"]'), page), to: { parent: anchorOf(doc.querySelector(".row"), page), before: null } }),
      ({ anchorOf, doc, page }) => ({ kind: "structure", op: "delete", target: anchorOf(doc.querySelector('[data-sk-p="o-test2:0"]'), page) }),
    ], ops);
    assert.equal(await page.evaluate(() => document.querySelectorAll(".btn").length), 3);
    await same(ops, "a copy made, moved and deleted");
    // the copy's op taken away: the move and the delete of the copy find nothing, and touch no original
    const list = ops.filter((o) => o.id !== "o-test2");
    await apply(list);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll(".btn")].map((b) => b.textContent)), ["One", "Two", "Three"]);
    await same(list, "the copy's op taken away");
  });

  test("the marquee takes the topmost elements inside it; the flow and the drop line follow the layout", async () => {
    await reset();
    const r = await page.evaluate(() => {
      const C = window.__core, cards = [...document.querySelectorAll(".card")], box = (el) => el.getBoundingClientRect();
      const around = (els, pad = 4) => { const rs = els.map(box); return { left: Math.min(...rs.map((x) => x.left)) - pad, top: Math.min(...rs.map((x) => x.top)) - pad, right: Math.max(...rs.map((x) => x.right)) + pad, bottom: Math.max(...rs.map((x) => x.bottom)) + pad }; };
      const name = (el) => el && (el.getAttribute("data-sk-ik") || el.className || el.textContent);
      const c0 = box(cards[0]), one = box(document.querySelector(".btn")), empty = box(document.querySelector(".empty"));
      return {
        three: C.marqueePick(document, around(cards.slice(0, 3))).map(name),
        insideOne: C.marqueePick(document, around([cards[0].querySelector("h3"), cards[0].querySelector("p")], 1)).map(name),
        nothing: C.marqueePick(document, { left: 0, top: 0, right: 5, bottom: 5 }).length,
        // ⌘-drag from the grid's gap, round the grid's whole first row and more: the cards, never the grid
        fromGrid: C.marqueePick(document, { ...around(cards.slice(0, 3), 30) }, null, document.querySelector(".grid")).map(name),
        // a frame showing the top of an unpadded list five screens tall: the list is a slice, its items are taken
        tall: (() => {
          const list = document.createElement("div"); list.className = "tall"; list.style.cssText = "position:absolute;left:2000px;top:0;width:400px";
          list.innerHTML = '<div class="t1" style="height:900px"></div><div class="t2" style="height:900px"></div><div class="t3" style="height:900px"></div><div class="t4" style="height:900px"></div><div class="t5" style="height:900px"></div>';
          document.body.appendChild(list);
          const view = { left: 2000, top: 0, right: 2900, bottom: 600 };
          const got = C.marqueePick(document, { left: 1990, top: -10, right: 2410, bottom: 1000 }, view).map(name);
          list.remove();
          return got;
        })(),
        fromTitle: C.marqueePick(document, around(cards.slice(0, 3)), null, cards[0].querySelector("h3")).map(name),
        // a frame that shows only the top half of the first row: the cards are judged by what it shows of them
        halfInView: (() => { const r = around(cards.slice(0, 3)), view = { left: 0, top: 0, right: 900, bottom: c0.top + 50 }; return [C.marqueePick(document, { ...r, bottom: view.bottom + 10 }, view).map(name), C.marqueePick(document, { ...r, bottom: view.bottom + 10 }).map(name)]; })(),
        gridFlow: C.flowOf(document.querySelector(".grid")),
        listFlow: C.flowOf(document.querySelector(".list")),
        rightOfCard0: (() => { const d = C.dropAt(document, c0.right - 10, c0.top + c0.height / 2, []); return { parent: name(d.parent), before: name(d.before), axis: d.line.axis, x: Math.round(d.line.x) }; })(),
        leftOfOne: (() => { const d = C.dropAt(document, one.left + 3, one.top + 5, [document.querySelectorAll(".btn")[2]]); return { parent: name(d.parent), before: name(d.before), axis: d.line.axis }; })(),
        intoEmpty: (() => { const d = C.dropAt(document, empty.left + empty.width / 2, empty.top + empty.height / 2, [cards[0]]); return { parent: name(d.parent), before: d.before, into: d.into }; })(),
        // ⌥-drag of an li over another li whose link fills it: beside that li, never inside it or its link
        liOverLi: (() => {
          const ul = document.createElement("ul"); ul.className = "nav"; ul.style.cssText = "position:absolute;left:650px;top:380px;margin:0;padding:0;list-style:none;width:300px";
          ul.innerHTML = ["a", "b", "c"].map((t) => `<li class="nav__item" data-sk-k="t.mjs|nav|li.nav__item|0"><a class="nav__link" data-sk-k="t.mjs|nav|a.nav__link|0" style="display:block;padding:12px">${t}</a></li>`).join("");
          document.body.appendChild(ul);
          const lis = [...ul.children], b = box(lis[2]);
          const mid = C.dropAt(document, b.left + 40, b.top + b.height / 2 + 2, [lis[0]]), top = C.dropAt(document, b.left + 40, b.top + 3, [lis[0]]);
          ul.remove();
          return [mid.parent === ul && mid.before === null && !mid.into, top.parent === ul && top.before === lis[2]];
        })(),
        intoOwn: C.dropAt(document, c0.left + c0.width / 2, c0.top + c0.height / 2, [cards[0]]).parent === cards[0],
        noop: C.isNoop([cards[1]], cards[1].parentElement, cards[2]),
        notNoop: C.isNoop([cards[1]], cards[1].parentElement, cards[4]),
        afterDel: name(C.afterDelete([cards[5]])),
        afterDelLast: name(C.afterDelete([document.querySelectorAll(".btn")[2]])),
        clean: C.cleanHtml(document.querySelector(".btn")),
      };
    });
    assert.deepEqual(r.three, ["slug=kenya", "slug=ethiopia", "slug=brazil"], "the cards, not their insides, not the grid");
    assert.deepEqual(r.insideOne, ["card__name", "card__note"]);
    assert.equal(r.nothing, 0);
    assert.deepEqual(r.tall, ["t1"], "the list five screens tall is looked into: its first item, the one in view");
    assert.deepEqual(r.fromGrid, ["slug=kenya", "slug=ethiopia", "slug=brazil"], "inside the element the drag started in");
    assert.deepEqual(r.fromTitle, ["slug=kenya", "slug=ethiopia", "slug=brazil"], "a start on an element the marquee covers: inside its parent");
    assert.deepEqual(r.liOverLi, [true, true], "an li dropped on an li goes beside it");
    assert.deepEqual(r.halfInView, [["slug=kenya", "slug=ethiopia", "slug=brazil"], ["card__name", "card__name", "card__name"]], "round the part in view: the cards; without a view, half a card is not inside (its titles are)");
    assert.deepEqual(r.gridFlow, { axis: "x", rev: false }, "a grid that wraps is a row");
    assert.deepEqual(r.listFlow, { axis: "y", rev: false });
    assert.deepEqual(r.rightOfCard0, { parent: "grid", before: "slug=ethiopia", axis: "x", x: 215 }, "the line in the middle of the gap");
    assert.deepEqual(r.leftOfOne, { parent: "row", before: "btn", axis: "x" });
    assert.deepEqual(r.intoEmpty, { parent: "empty", before: null, into: true });
    assert.equal(r.intoOwn, false, "never into what is dragged");
    assert.equal(r.noop, true); assert.equal(r.notNoop, false);
    assert.equal(r.afterDel, "slug=vietnam", "the last card deleted: the one before it");
    assert.equal(r.afterDelLast, "btn", "the last button deleted: the button before it");
    assert.equal(r.clean, '<a class="btn">One</a>', "no studio attributes on the clipboard");
  });
});
