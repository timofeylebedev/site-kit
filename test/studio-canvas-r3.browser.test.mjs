// The canvas of round 3 (CONTRACTS.md §10–§15; Tim's comments 17, 33, 20, 36, 15, 49, 21, 45, 25, 42, 30, 4, 2, 5,
// 28, 29, 11, 18) on the test site, driven as a person does: the studio opens on a canvas page, its frames are
// objects that move and resize, pages are listed and arranged, the tools draw, the menus act.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { on } from "./studio-harness.mjs";
import { openCanvas } from "./studio-canvas-harness.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe("the canvas", { skip: !on && "set SITE_KIT_BROWSER=1" }, () => {
  let s;
  before(async () => { s = await openCanvas(); }, { timeout: 90000 });
  after(async () => { await s?.close(); });
  // each test starts in the canvas view with no menu open, on the home page's canvas page when the canvas is shown,
  // so one that fails half-way (or an action that opens another view) leaves nothing to the next
  beforeEach(async () => {
    if (!s) return;
    if (await s.page.evaluate(() => !!document.querySelector(".menu:not([hidden])"))) await s.page.keyboard.press("Escape");
    await s.page.evaluate(async () => {
      const S = window.__studio;
      if (S.shell.currentView() !== "board") S.shell.showView("board");
      if (S.board.mode() === "canvas" && S.canvas.page()?.id !== "site-home" && S.canvas.pages().some((p) => p.id === "site-home")) await S.canvas.open("site-home");
    });
  });

  test("it opens on the home page's canvas page: its frames are objects; no dots, logo, separators or board status; no frame row above the layers' search; Pages is a tab (4, 5, 28, 29, 27, 2)", async () => {
    const st = await s.state();
    assert.equal(st.page.id, "site-home");
    const frames = st.objects.filter((o) => o.type === "frame");
    assert.deepEqual(frames.map((o) => o.id).sort(), ["site-home--1440x900", "site-home--390x844", "site-home--768x1024"]);
    const fr = await s.frames();
    assert.ok(fr.every((f) => f.kind === "frame" && f.page === ""), JSON.stringify(fr));
    const chrome = await s.page.evaluate(() => ({
      bg: getComputedStyle(document.querySelector("#canvas")).backgroundImage,
      brand: !!document.querySelector(".brand, .brand__mark"), seps: document.querySelectorAll(".top .sep").length,
      meta: !!document.querySelector("#board-meta, #board-btn"), pages: !!document.querySelector('#left-tabs [data-id="pages"]'),
      selects: document.querySelectorAll(".top select, #toolbar select").length,
      // round 2's row above the layers' search: the frame icon, the page's dropdown and the width («# Favourites ˅ 320»)
      frameRow: !!document.querySelector(".ly-head, .ly-page, .ly-screen"), search: !!document.querySelector(".ly-search input"),
    }));
    assert.deepEqual(chrome, { bg: "none", brand: false, seps: 0, meta: false, pages: true, selects: 0, frameRow: false, search: true });
    // the temporary board of round 2 is never written; nothing is written by opening either
    assert.ok(!existsSync(join(s.root, "design/studio/canvas/pages")) || readdirSync(join(s.root, "design/studio/canvas/pages")).length === 0);
    assert.deepEqual(s.errors, []);
  });

  test("a frame is selected and dragged by its name; it lands where it was dropped, on the server too (17)", async () => {
    await s.zoomTo(["site-home--390x844"], 200);
    await sleep(200);
    const l = await s.labelOf("site-home--390x844");
    assert.ok(l.shown, "the frame's name is shown");
    const before = (await s.state()).objects.find((o) => o.id === "site-home--390x844");
    await s.drag(l, { x: l.x + 120, y: l.y + 60 }, { steps: 10 });
    const st = await s.waitObjects((objs) => objs.find((o) => o.id === "site-home--390x844").x !== before.x, "the frame moved");
    const moved = st.objects.find((o) => o.id === "site-home--390x844");
    assert.deepEqual(st.selected, ["site-home--390x844"], "the frame is selected");
    const k = await s.page.evaluate(() => window.__studio.board.view.k);
    assert.ok(Math.abs(moved.x - before.x - 120 / k) < 8 / k && Math.abs(moved.y - before.y - 60 / k) < 8 / k, JSON.stringify({ before, moved, k }));
    const srv = await s.until(async () => { const r = await s.server("site-home"); const o = r.objects.find((x) => x.id === "site-home--390x844"); return o && o.x === moved.x ? r : null; }, { what: "the server keeps it" });
    assert.ok(!srv.page.virtual, "the first change made the default page real");
    // the size under the selection sits below its outline with a gap (30)
    const gap = await s.page.evaluate(() => { const o = document.querySelector(".cv-out.main").getBoundingClientRect(), z = document.querySelector(".cv-size").getBoundingClientRect(); return { gap: z.top - o.bottom, text: document.querySelector(".cv-size").textContent }; });
    assert.ok(gap.gap >= 6, JSON.stringify(gap));
    assert.equal(gap.text, "390 × 844");
    // an element's size too («125 × 40»): under its outline, centred, with a gap, not on it (30)
    await s.zoomTo(["site-home--1440x900"], 100);
    const bp = await s.pointOf({ page: "", w: 1440, kind: "frame" }, ".list__more .btn");
    await s.page.mouse.click(bp.x, bp.y);
    const et = await s.until(() => s.page.evaluate(() => { const t = document.querySelector(".hl.sel .tag"); if (!t) return null; const o = t.parentElement.getBoundingClientRect(), z = t.getBoundingClientRect(); return { gap: z.top - o.bottom, mid: (z.left + z.right) / 2 - (o.left + o.right) / 2, text: t.textContent }; }), { what: "the element's size label" });
    assert.ok(et.gap >= 4 && et.gap <= 12, `under the outline with a gap: ${JSON.stringify(et)}`);
    assert.ok(Math.abs(et.mid) < 2, `centred: ${JSON.stringify(et)}`);
    assert.match(et.text, /^\d+ × \d+$/);
    await s.press("Escape"); await s.press("Escape");
    // ⌘Z puts it back (one step)
    await s.press("Mod+z");
    await s.waitObjects((objs) => objs.find((o) => o.id === "site-home--390x844").x === before.x, "undone");
  });

  test("a frame resized by its edge lays its page out at every step: width and height live, fluid sizes follow; presets (33)", async () => {
    const id = "site-home--390x844";
    await s.page.evaluate((id) => window.__studio.canvas.select([id]), id);
    await s.zoomTo([id], 260);
    await sleep(200);
    const e = await s.handle("e");
    const fluid = () => s.page.evaluate((id) => { const f = window.__studio.board.byId(id), d = f.doc(); return { w: d.documentElement.clientWidth, font: parseFloat(getComputedStyle(d.querySelector("h1, h2")).fontSize), label: document.querySelector(".cv-size")?.textContent }; }, id);
    const f0 = await fluid();
    await s.page.mouse.move(e.x, e.y); await s.page.mouse.down();
    await s.page.mouse.move(e.x + 60, e.y, { steps: 6 });
    await sleep(150);
    const mid = await fluid();
    await s.page.mouse.move(e.x + 140, e.y, { steps: 6 });
    await sleep(150);
    const mid2 = await fluid();
    await s.page.mouse.up();
    assert.ok(mid.w > f0.w && mid2.w > mid.w, `the page's width follows the drag: ${f0.w} → ${mid.w} → ${mid2.w}`);
    assert.match(mid2.label, new RegExp(`^${mid2.w} × 844$`), "the size label is live");
    assert.ok(mid2.font >= f0.font, `a fluid size follows (${f0.font} → ${mid2.font})`);
    const st = await s.waitObjects((objs) => objs.find((o) => o.id === id).w === mid2.w, "kept at its new width");
    assert.equal(st.objects.find((o) => o.id === id).preset, undefined, "off the presets");
    // a preset from the properties (the Design tab's body: props.render)
    await s.page.evaluate((id) => { const d = document.createElement("div"); d.id = "sk-props-test"; document.body.appendChild(d); window.__studio.canvas.props.render(d, [window.__studio.canvas.byId(id)]); }, id);
    await s.page.click('#sk-props-test [data-sel="preset"]');
    const items = await s.page.evaluate(() => [...document.querySelectorAll("#ctx-menu button, .ctl-list [role=option]")].map((b) => b.textContent.trim()));
    assert.ok(items.some((t) => /1440 × 900/.test(t)) && items.some((t) => /390 × 844/.test(t)), items.join(" | "));
    await s.page.evaluate(() => [...document.querySelectorAll("#ctx-menu button, .ctl-list [role=option]")].find((b) => /768 × 1024/.test(b.textContent)).click());
    const st2 = await s.waitObjects((objs) => { const o = objs.find((x) => x.id === id); return o.w === 768 && o.h === 1024; }, "the preset applied");
    assert.equal(st2.objects.find((o) => o.id === id).preset, "768x1024");
    assert.equal(await s.page.evaluate((id) => window.__studio.board.byId(id).iframe.width, id), "768");
    await s.page.evaluate(() => document.getElementById("sk-props-test").remove());
    await s.press("Mod+z"); await s.press("Mod+z");
    await s.waitObjects((objs) => objs.find((o) => o.id === id).w === 390, "both undone");
  });

  test("Pages: every site page and one's own; add, rename, duplicate, reorder; the site's pages untouched (20, 2)", async () => {
    await s.page.click('#left-tabs [data-id="pages"]');
    const names = () => s.page.evaluate(() => [...document.querySelectorAll(".pg-list li[data-id]")].map((li) => li.dataset.id));
    const ids = await names();
    assert.deepEqual(ids.slice(0, 2), ["site-home", "site-about"], ids.join(","));
    await s.page.click("#pg-add");
    await s.page.waitForSelector(".pg-list .pn-edit");
    await s.page.keyboard.press("ControlOrMeta+a");
    await s.page.keyboard.type("Ideas");
    await s.page.keyboard.press("Enter");
    const mine = await s.until(async () => { const r = await s.pagesOnServer(); return r.pages.find((p) => p.name === "Ideas"); }, { what: "the new page on the server" });
    assert.equal(mine.site, null);
    assert.equal((await s.state()).page.id, mine.id, "the new page is open");
    // duplicate «About» from its menu
    await s.page.click('.pg-list li[data-id="site-about"]', { button: "right" });
    await s.page.evaluate(() => [...document.querySelectorAll("#ctx-menu button")].find((b) => /Duplicate/.test(b.textContent)).click());
    const dup = await s.until(async () => (await s.pagesOnServer()).pages.find((p) => p.name === "About copy"), { what: "the copy" });
    const dupObjs = (await s.server(dup.id)).objects;
    assert.equal(dupObjs.filter((o) => o.type === "frame").length, 3, "the copy has the page's frames");
    assert.ok(dupObjs.every((o) => !o.id.startsWith("site-")), "with new ids");
    // drag «Ideas» to the top
    const from = await s.page.evaluate((id) => { const r = document.querySelector(`.pg-list li[data-id="${id}"]`).getBoundingClientRect(); return { x: r.left + 30, y: r.top + r.height / 2 }; }, mine.id);
    const to = await s.page.evaluate(() => { const r = document.querySelector(".pg-list li[data-id]").getBoundingClientRect(); return { x: r.left + 30, y: r.top + 3 }; });
    await s.drag(from, to, { steps: 8 });
    await s.until(async () => (await names())[0] === mine.id, { what: "Ideas first" });
    assert.deepEqual(s.changed(), [], "the site's own pages and code are untouched");
    await s.page.click('.pg-list li[data-id="site-home"]');
    await s.until(async () => (await s.state()).page.id === "site-home", { what: "back home" });
  });

  test("the floating bar has every tool with its key; drawn on the canvas a shape stays a canvas object, inside a frame it becomes an element (49)", async () => {
    const tools = await s.page.evaluate(() => [...document.querySelectorAll("#toolbar .tl")].map((b) => b.getAttribute("title")));
    assert.ok(tools.length >= 6, tools.join(" | "));
    for (const [key, tool] of [["v", "move"], ["h", "hand"], ["k", "scale"], ["f", "frame"], ["Shift+s", "section"], ["p", "pen"], ["Shift+p", "pencil"], ["r", "rect"], ["l", "line"], ["Shift+l", "arrow"], ["o", "ellipse"], ["t", "text"]]) {
      await s.page.locator("#canvas").focus();
      await s.press(key);
      assert.equal((await s.state()).tool, tool, `${key} → ${tool}`);
    }
    const shown = await s.page.evaluate(() => document.querySelector("#toolbar .tl.on").getAttribute("title"));
    assert.equal(shown, "Text (T)");
    await s.press("Escape");
    // a rectangle on the empty canvas, left of the frames
    const all = (await s.state()).objects, fr = all.find((o) => o.id === "site-home--1440x900");
    const left = Math.min(...all.map((o) => o.x)) - 60;   // the canvas left of every frame: empty
    await s.zoomTo(["site-home--390x844", "site-home--1440x900"], 160);
    await sleep(150);
    const k = await s.page.evaluate(() => window.__studio.board.view.k);
    await s.page.evaluate(([x, y]) => { const b = window.__studio.board, r = b.canvas.getBoundingClientRect(); b.view.tx = r.width / 2 - x * b.view.k; b.view.ty = r.height / 2 - y * b.view.k; b.apply(); }, [left - 200, fr.y + 300]);
    await sleep(100);
    const a = await s.emptyNear(left - 300, fr.y + 100);
    await s.press("r");
    await s.drag(a, { x: a.x + 160 * k, y: a.y + 100 * k }, { steps: 6 });
    let st = await s.waitObjects((objs) => objs.some((o) => o.type === "rect"), "a rectangle");
    const rect = st.objects.find((o) => o.type === "rect");
    assert.ok(Math.abs(rect.w - 160) < 4 && Math.abs(rect.h - 100) < 4, JSON.stringify(rect));
    assert.equal(st.tool, "move", "back to Move after drawing");
    // an arrow from the rectangle to the frame: tied to both
    const r0 = await s.screenOf(rect.x + rect.w / 2, rect.y + rect.h / 2), f390 = all.find((o) => o.id === "site-home--390x844"), r1 = await s.screenOf(f390.x + 100, f390.y + 100);
    await s.press("Shift+l");
    await s.drag(r0, r1, { steps: 8 });
    st = await s.waitObjects((objs) => objs.some((o) => o.type === "arrow"), "an arrow");
    const arrow = st.objects.find((o) => o.type === "arrow");
    assert.deepEqual([arrow.from?.id, arrow.to?.id], [rect.id, "site-home--390x844"]);
    // a pencil line on the empty canvas
    const b = await s.emptyNear(left - 300, fr.y + 400);
    await s.press("Shift+p");
    await s.page.mouse.move(b.x, b.y); await s.page.mouse.down();
    for (let i = 1; i <= 12; i++) await s.page.mouse.move(b.x + i * 8, b.y + Math.sin(i / 2) * 20);
    await s.page.mouse.up();
    st = await s.waitObjects((objs) => objs.some((o) => o.type === "path"), "a pencil path");
    assert.match(st.objects.find((o) => o.type === "path").d, /^M[\d.\s-]+ Q/);
    // a rectangle drawn inside the 1440 frame: an insert and a style op of the prototype, not a canvas object
    const ops0 = s.prototype().ops.length;
    await s.zoomTo(["site-home--1440x900"], 80);
    await sleep(200);
    const k2 = await s.page.evaluate(() => window.__studio.board.view.k);
    const p = await s.pointOf({ page: "", w: 1440, kind: "frame" }, "main, body", { inside: true, at: [0.3, 0.1] }).catch(() => null) || await s.screenOf(fr.x + 300, fr.y + 200);
    const rects = st.objects.filter((o) => o.type === "rect").length;
    await s.press("r");
    await s.drag(p, { x: p.x + 80 * k2, y: p.y + 40 * k2 }, { steps: 5 });
    await s.until(() => s.prototype().ops.length >= ops0 + 2, { what: "the drawn rectangle in the prototype" });
    const ops = s.prototype().ops.slice(ops0);
    assert.deepEqual(ops.map((o) => [o.kind, o.op || o.scope]), [["structure", "insert"], ["style", "element"]]);
    assert.equal(ops[0].html, "<div></div>");
    assert.ok(ops[1].props.width && ops[1].props.height && ops[1].props["background-color"], JSON.stringify(ops[1].props));
    assert.equal((await s.state()).objects.filter((o) => o.type === "rect").length, rects, "no canvas object for it");
    assert.equal((await s.selection())[0]?.tag, "div", "the new element is selected");
    await s.press("Escape");
    await s.press("Escape");
    // a text drawn inside the frame (T and a drag): a <p> typed into at once, as in Figma; the words are a text op of it
    const ops1 = s.prototype().ops.length;
    const q = await s.pointOf({ page: "", w: 1440, kind: "frame" }, "main, body", { inside: true, at: [0.6, 0.1] }).catch(() => null) || await s.screenOf(fr.x + 800, fr.y + 200);
    await s.press("t");
    await s.drag(q, { x: q.x + 120 * k2, y: q.y + 30 * k2 }, { steps: 4 });
    await s.until(() => s.prototype().ops.length >= ops1 + 1, { what: "the drawn text in the prototype" });
    assert.equal(s.prototype().ops[ops1].html, "<p>Text</p>");
    await sleep(150);
    await s.page.keyboard.type("Hello page");
    await s.page.keyboard.press("Enter");
    await s.until(() => s.prototype().ops.slice(ops1).some((o) => o.kind === "text" && o.text === "Hello page"), { what: "the typed words, a text op" });
    const words = (t) => s.page.waitForFunction((t) => [...window.__studio.board.byId("site-home--1440x900").doc().querySelectorAll("p")].some((x) => x.textContent === t && !x.isContentEditable), t, { timeout: 5000 }).then(() => true, () => false);
    assert.ok(await words("Hello page"), "the frame's page shows the typed words, no longer editable");
    assert.equal((await s.state()).objects.filter((o) => o.type === "text" && o.text === "Hello page").length, 0, "no canvas text for it");
    assert.equal(await s.page.evaluate(() => window.__studio.app.mode), "edit", "the letters typed were not taken as keys (L is live)");
    // one undo takes the words back to the drawn «Text», in the frame too (the op's undo must not keep what was typed)
    await s.page.evaluate(() => window.__studio.app.undo("undo"));
    await s.until(() => !s.prototype().ops.some((o) => o.kind === "text"), { what: "the text op undone" });
    assert.ok(await words("Text"), "the frame shows «Text» again after the undo");
    assert.ok(!(await words("Hello page")), "and not the typed words");
    await s.press("Escape");
    // a second text, emptied and ended with Esc: no op, the drawn «Text» stays (never an empty <p>), and it stays selected
    const ops2 = s.prototype().ops.length;
    const blanks = () => s.page.evaluate(() => [...window.__studio.board.byId("site-home--1440x900").doc().querySelectorAll("p")].filter((x) => !x.textContent.trim()).length);
    const blank0 = await blanks();
    const q2 = { x: q.x, y: q.y + 60 * k2 };
    await s.press("t");
    await s.drag(q2, { x: q2.x + 120 * k2, y: q2.y + 30 * k2 }, { steps: 4 });
    await s.until(() => s.prototype().ops.length >= ops2 + 1, { what: "the second drawn text" });
    await sleep(150);
    await s.page.keyboard.press("Backspace");
    await s.page.keyboard.press("Escape");
    await sleep(300);
    assert.equal(s.prototype().ops.length, ops2 + 1, "an emptied text sends no op");
    assert.equal(await blanks(), blank0, "no empty <p> left in the frame");
    assert.equal((await s.selection())[0]?.tag, "p", "Esc ends the typing and keeps the text selected");
    await s.press("Escape");
    // undo all of it: the second text, the first text's element, the rectangle in the frame (two ops, one step), the pencil, the arrow, the rectangle
    for (let i = 0; i < 6; i++) { await s.page.evaluate(() => window.__studio.app.undo("undo")); await sleep(250); }
    await s.waitObjects((objs) => !objs.some((o) => ["rect", "arrow", "path"].includes(o.type)), "every drawing undone");
    assert.equal(s.prototype().ops.length, ops0);
  });

  test("right-click on an element: one menu with every action and its key; Go to main component comes from the registry; wrap (45, 22)", async () => {
    // the registry: an action registered here is listed with its key and runs on the right-clicked element
    await s.page.evaluate(() => window.__studio.canvas.menu.add("test-registered", (ctx) => (ctx.kind === "element" ? [{ label: "A registered action", key: "alt+mod+k", run: () => { window.__skWent = ctx.el.className; } }] : [])));
    const p = await s.pointOf({ page: "", w: 1440, kind: "frame" }, ".list__more .btn");
    await s.page.mouse.click(p.x, p.y, { button: "right" });
    await s.page.waitForSelector("#ctx-menu:not([hidden]) button");
    const items = await s.menu();
    const labels = items.map((x) => x[0]);
    for (const l of ["Copy", "Paste", "Duplicate", "Wrap in a container", "A registered action", "Comment here", "Copy to the canvas", "Delete"]) assert.ok(labels.includes(l), `${l} in ${labels.join(", ")}`);
    assert.deepEqual(items.find((x) => x[0] === "Copy")[1], "⌘C");
    assert.deepEqual(items.find((x) => x[0] === "Wrap in a container")[1], "⌥⌘G");
    assert.deepEqual(items.find((x) => x[0] === "A registered action")[1], "⌥⌘K");
    // the panels' own «Go to main component» (design.js registers it): once, with its key
    const main = items.filter((x) => /^Go to main component/.test(x[0]));
    assert.equal(main.length, 1, labels.join(", "));
    assert.match(main[0][0], /^Go to main component · btn$/);
    assert.equal(main[0][1], "⌥⌘M");
    assert.equal((await s.selection())[0]?.classes.includes("btn"), true, "the right-clicked element is selected");
    await s.page.evaluate(() => [...document.querySelectorAll("#ctx-menu button")].find((b) => /A registered action/.test(b.textContent)).click());
    assert.match(await s.page.evaluate(() => window.__skWent), /btn/);
    // wrap: an insert and a move, one step; the new box selected around the button
    const ops0 = s.prototype().ops.length;
    await s.page.mouse.click(p.x, p.y, { button: "right" });
    await s.page.evaluate(() => [...document.querySelectorAll("#ctx-menu button")].find((b) => /Wrap in a container/.test(b.textContent)).click());
    await s.until(() => s.prototype().ops.length === ops0 + 2, { what: "the wrap ops" });
    const sel = await s.selection();
    assert.equal(sel[0].tag, "div");
    const wrapped = await s.inFrame({ page: "", w: 1440, kind: "frame" }, (d) => { const b = d.querySelector(".list__more .btn"); return b.parentElement.hasAttribute("data-sk-p") && b.parentElement.localName; });
    assert.equal(wrapped, "div");
    await s.page.evaluate(() => window.__studio.app.undo("undo"));
    await s.until(() => s.prototype().ops.length === ops0, { what: "undone" });
    await s.press("Escape");
  });

  test("an element copied out of its frame sits loose on the canvas, then goes back into a page (36, 15)", async () => {
    await s.clickIn({ page: "", w: 1440, kind: "frame" }, ".list__more .btn");
    await s.waitSelection((x) => x[0]?.classes.includes("btn"));
    await s.press("Alt+Mod+c");
    const st = await s.waitObjects((objs) => objs.some((o) => o.type === "element"), "a loose element");
    const el = st.objects.find((o) => o.type === "element");
    assert.equal(el.src.page, "");
    assert.ok(el.src.anchor && /btn/.test(el.src.html), JSON.stringify(el.src).slice(0, 200));
    const f = await s.page.evaluate((id) => { const f = window.__studio.board.byId(id); return { kind: f.kind, url: f.iframe?.src || null }; }, el.id);
    assert.equal(f.kind, "element");
    // its frame shows that one element alone (the applier's shell, §15) and takes the element's height from it
    const h0 = await s.inFrame({ page: "", w: 1440, kind: "frame" }, (d) => d.querySelector(".list__more .btn").getBoundingClientRect().height);
    await s.page.evaluate((id) => { const b = window.__studio.board; b.zoomToFrames([b.byId(id)], 200); }, el.id);
    const alone = await s.until(() => s.page.evaluate((id) => { const f = window.__studio.board.byId(id), d = f.state === "live" && f.doc(); const sh = d && d.querySelector("[data-sk-loose-shell]"); return sh && d.documentElement.hasAttribute("data-sk-loose") ? { n: sh.querySelectorAll(".btn").length, fh: f.h, oh: window.__studio.canvas.byId(id).h, ih: f.iframe.getBoundingClientRect().height / window.__studio.board.view.k } : null; }, el.id), { what: "the loose frame live, its element alone", timeout: 20000 });
    assert.equal(alone.n, 1, "the one element");
    const sized = await s.until(() => s.page.evaluate((id) => { const f = window.__studio.board.byId(id), sh = f.doc()?.querySelector("[data-sk-loose-shell]"), h = sh && Math.ceil(sh.getBoundingClientRect().height); return h && f.h === h && window.__studio.canvas.byId(id).h === h ? { h, el: sh.querySelector(".btn").getBoundingClientRect().height } : null; }, el.id), { what: "the frame at its shell's height, the object too" });
    // it keeps the look of the frame it came from (src.vw × src.vh): as tall as in its 1440 frame, its page laid out at 1440 × 900
    assert.deepEqual([el.src.vw, el.src.vh], [1440, 900]);
    assert.ok(Math.abs(sized.el - h0) < 1 && sized.el <= sized.h, `as tall as in its frame (${h0}): ${JSON.stringify(sized)}`);
    const screen = await s.page.evaluate((id) => { const f = window.__studio.board.byId(id); return { iw: +f.iframe.width, ih: +f.iframe.height, inner: f.win().innerWidth, boxW: f.el.getBoundingClientRect().width / window.__studio.board.view.k, w: f.w }; }, el.id);
    assert.deepEqual([screen.iw, screen.ih, screen.inner], [1440, 900, 1440], "its page at the frame's screen");
    assert.ok(Math.abs(screen.boxW - screen.w) < 1, `the object's box clips it at its own width: ${JSON.stringify(screen)}`);
    // widened past the screen it came from: its page grows with it, so the element is never cut at 1440
    const w0 = screen.w;
    await s.page.evaluate((id) => window.__studio.canvas.set(id, { w: 1800 }), el.id);
    const wide = await s.until(() => s.page.evaluate((id) => { const f = window.__studio.board.byId(id), d = f.doc(), b = d && d.querySelector("[data-sk-loose-shell] .btn"); if (!b || f.win().innerWidth < 1800) return null; const r = b.parentElement.getBoundingClientRect(); return { right: r.right, inner: f.win().innerWidth, w: r.width }; }, el.id), { what: "the loose page as wide as the object" });
    assert.ok(wide.w >= 1799 && wide.right <= wide.inner + 0.5, `its box laid out at 1800 and inside its page: ${JSON.stringify(wide)}`);
    await s.page.evaluate(([id, w]) => window.__studio.canvas.set(id, { w }), [el.id, w0]);
    await s.until(() => s.page.evaluate((id) => window.__studio.board.byId(id).win().innerWidth === 1440, el.id), { what: "back at its screen, 1440" });
    // into the 390 frame: dragged by its name onto it
    await s.zoomTo([el.id, "site-home--390x844"], 120);
    await sleep(300);
    const lab = await s.labelOf(el.id);
    const target = await s.pointOf({ page: "", w: 390, kind: "frame" }, ".band", { inside: true }).catch(async () => { const o = (await s.state()).objects.find((x) => x.id === "site-home--390x844"); return s.screenOf(o.x + 195, o.y + 300); });
    const ops0 = s.prototype().ops.length;
    await s.drag(lab, target, { steps: 14 });
    await s.until(() => s.prototype().ops.length === ops0 + 1, { what: "the insert" });
    const op = s.prototype().ops.at(-1);
    assert.equal(op.op, "insert");
    assert.match(op.html, /btn/);
    assert.ok(op.from, "it keeps where it came from");
    await s.waitObjects((objs) => !objs.some((o) => o.id === el.id), "the loose element left the canvas");
    await s.page.evaluate(() => window.__studio.app.undo("undo")); await sleep(300);
    await s.page.evaluate(() => window.__studio.app.undo("undo")); await sleep(300);
    await s.page.evaluate(() => window.__studio.app.undo("undo"));
    await s.until(() => s.prototype().ops.length === ops0, { what: "the insert undone" });
  });

  test("a frame has its own history: back and forward with straight arrows (21)", async () => {
    const id = "site-home--1440x900";
    await s.page.evaluate((id) => { window.__studio.canvas.select([id]); window.__studio.board.byId(id).win().location.href = "/about/"; }, id);
    await s.until(() => s.page.evaluate((id) => { const f = window.__studio.board.byId(id); return f.state === "live" && f.path === "about/"; }, id), { what: "navigated" });
    await s.zoomTo([id], 200);
    const arrows = await s.page.evaluate((id) => { const f = window.__studio.board.byId(id); return [...f.lab.querySelectorAll("button[data-nav]")].map((b) => [b.dataset.nav, b.disabled, b.querySelector("path").getAttribute("d")]); }, id);
    assert.deepEqual(arrows.map((a) => [a[0], a[1]]), [["back", false], ["fwd", true]]);
    assert.ok(arrows.every((a) => !/[QCAqca]/.test(a[2])), "straight arrows (no curves)");
    await s.page.evaluate((id) => window.__studio.board.byId(id).lab.querySelector('[data-nav="back"]').click(), id);
    await s.until(() => s.page.evaluate((id) => window.__studio.board.byId(id).path === "", id), { what: "back home" });
    await s.press("Mod+ArrowRight");
    await s.until(() => s.page.evaluate((id) => window.__studio.board.byId(id).path === "about/", id), { what: "forward with ⌘→" });
    await s.press("Mod+ArrowLeft");
    await s.until(() => s.page.evaluate((id) => window.__studio.board.byId(id).path === "", id), { what: "back with ⌘←" });
  });

  test("keys: ⌥2 live, ⌥1 edit (25); ⌘\\ hides every panel and brings them back (42); still, the world is not on its own layer (18)", async () => {
    await s.page.locator("#canvas").focus();
    await s.press("Alt+2");
    assert.equal(await s.page.evaluate(() => window.__studio.app.mode), "live");
    await s.press("Alt+1");
    assert.equal(await s.page.evaluate(() => window.__studio.app.mode), "edit");
    const shown = () => s.page.evaluate(() => ["#left", "#side", ".top", "#toolbar"].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(document.querySelector(q)).visibility !== "hidden"; }));
    assert.deepEqual(await shown(), [true, true, true, true]);
    await s.press("Mod+Backslash");
    assert.deepEqual(await shown(), [false, false, false, false]);
    const cw = await s.page.evaluate(() => document.querySelector("#canvas").getBoundingClientRect().width);
    assert.equal(cw, 1440, "the canvas takes the whole window");
    await s.press("Mod+Backslash");
    assert.deepEqual(await shown(), [true, true, true, true]);
    await sleep(400);
    assert.equal(await s.page.evaluate(() => getComputedStyle(document.querySelector("#world")).willChange), "auto");
    await s.page.evaluate(() => window.__studio.board.zoomBy(1.1));
    assert.equal(await s.page.evaluate(() => getComputedStyle(document.querySelector("#world")).willChange), "transform", "only while it moves");
    await sleep(400);
    assert.equal(await s.page.evaluate(() => getComputedStyle(document.querySelector("#world")).willChange), "auto");
  });

  test("a plain drag on the empty canvas selects the objects it touches; with ⌘, the elements inside the frame", async () => {
    const o = (await s.state()).objects.find((x) => x.id === "site-home--390x844");
    await s.zoomTo([o.id], 200);
    await sleep(200);
    const a = await s.emptyNear(o.x - 60, o.y - 60);
    const b = await s.screenOf(o.x + 100, o.y + 100);
    await s.drag(a, b, { steps: 6 });
    assert.deepEqual((await s.state()).selected, [o.id]);
    await s.page.mouse.click(a.x, a.y);
    assert.deepEqual((await s.state()).selected, []);
    await s.drag(a, await s.screenOf(o.x + o.w + 20, o.y + o.h + 20), { steps: 6, modifiers: [process.platform === "darwin" ? "Meta" : "Control"] });
    const sel = await s.waitSelection((x) => x.length > 0);
    assert.ok(sel.every((x) => x.frameId === o.id));
    assert.deepEqual((await s.state()).selected, [], "elements and objects are never selected together");
    await s.page.mouse.click(a.x, a.y);
    assert.deepEqual(s.errors, []);
  });

  test("the rest of the bar: a section holds what it is drawn round; the pen draws corners and curves; polygon and star from the group's list; a picture placed from a file (49)", async () => {
    const all = (await s.state()).objects, left = Math.min(...all.map((o) => o.x)) - 60, top = Math.min(...all.map((o) => o.y));
    await s.page.evaluate(([x, y]) => { const b = window.__studio.board, r = b.canvas.getBoundingClientRect(); b.view.k = 0.5; b.view.tx = r.width / 2 - x * 0.5; b.view.ty = r.height / 2 - y * 0.5; b.apply(); }, [left - 600, top + 400]);
    await sleep(100);
    // a rectangle, then a section drawn round it
    const r0 = await s.emptyNear(left - 700, top + 300);
    await s.press("r");
    await s.drag(r0, { x: r0.x + 50, y: r0.y + 40 }, { steps: 4 });
    const rect = (await s.waitObjects((o) => o.some((x) => x.type === "rect"), "a rectangle")).objects.find((x) => x.type === "rect");
    const a = await s.emptyNear(left - 900, top + 100);
    await s.press("Shift+s");
    await s.drag(a, { x: a.x + 300, y: a.y + 300 }, { steps: 6 });
    let st = await s.waitObjects((o) => o.some((x) => x.type === "section"), "a section");
    const sec = st.objects.find((x) => x.type === "section");
    assert.equal(st.objects.find((x) => x.id === rect.id).parent, sec.id, "the rectangle is the section's");
    // moving the section moves what it holds
    const lab = await s.page.evaluate((id) => { const r = document.querySelector(`[data-obj="${id}"] .sec-name`).getBoundingClientRect(); return { x: r.left + 10, y: r.top + r.height / 2 }; }, sec.id);
    await s.drag(lab, { x: lab.x + 40, y: lab.y }, { steps: 5 });
    st = await s.waitObjects((o) => o.find((x) => x.id === sec.id).x !== sec.x, "the section moved");
    assert.equal(st.objects.find((x) => x.id === rect.id).x - rect.x, st.objects.find((x) => x.id === sec.id).x - sec.x);
    // the pen: two corners and a curve, closed on its first point
    await s.press("Escape");
    const p0 = await s.emptyNear(left - 200, top + 250);
    await s.press("p");
    await s.page.mouse.click(p0.x, p0.y);
    await s.page.mouse.click(p0.x + 60, p0.y);
    await s.drag({ x: p0.x + 60, y: p0.y + 60 }, { x: p0.x + 90, y: p0.y + 80 }, { steps: 4 });
    await s.page.mouse.click(p0.x, p0.y);
    st = await s.waitObjects((o) => o.some((x) => x.type === "path" && x.tool === "pen"), "a pen path");
    const pen = st.objects.find((x) => x.type === "path" && x.tool === "pen");
    assert.match(pen.d, /C/, "a curve where it was dragged");
    assert.match(pen.d, /Z$/, "closed");
    // polygon and star from the shapes' chevron
    for (const [tool, sides] of [["polygon", 3], ["star", 5]]) {
      await s.page.click('#toolbar .tc[data-g="3"]');
      await s.page.evaluate((label) => [...document.querySelectorAll("#ctx-menu button")].find((b) => b.textContent.includes(label)).click(), tool === "polygon" ? "Polygon" : "Star");
      assert.equal((await s.state()).tool, tool);
      const q = await s.emptyNear(left - 1100 + (tool === "star" ? 150 : 0), top - 100);
      await s.drag(q, { x: q.x + 50, y: q.y + 50 }, { steps: 4 });
      st = await s.waitObjects((o) => o.some((x) => x.type === tool), tool);
      assert.equal(st.objects.find((x) => x.type === tool).sides, sides);
      assert.equal(await s.page.evaluate(() => document.querySelector('#toolbar .tg[data-g="3"] .tl').dataset.tool), tool, "the group shows the tool used last");
    }
    // a picture from a file: uploaded to the canvas's assets, placed at its size
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwHwQZGBgAJ/wF+3K+ZUsAAAAASUVORK5CYII=", "base64");
    const chooser = s.page.waitForEvent("filechooser");
    await s.press("Shift+Mod+k");
    await (await chooser).setFiles({ name: "dot.png", mimeType: "image/png", buffer: png });
    st = await s.waitObjects((o) => o.some((x) => x.type === "image"), "a picture");
    const img = st.objects.find((x) => x.type === "image");
    assert.match(img.src, /^assets\/.+\.png$/);
    assert.equal(img.w / img.h, 2, "its own proportions");
    assert.ok(existsSync(join(s.root, "design/studio/canvas", img.src)), "the file is in the canvas's assets");
    assert.equal(await s.page.evaluate((id) => document.querySelector(`[data-obj="${id}"] img`).naturalWidth, img.id), 2, "and shown");
    assert.deepEqual(s.changed(), [], "the site's own files untouched");
  });

  test("the project menu (11, 19): this site checked; «Add a site…» in the studio's own dialog; another site listed, opened and removed (§20)", async () => {
    // a second site: an adapter, node_modules/vite, and a `studio` script standing in for its studio
    const other = mkdtempSync(join(tmpdir(), "kit-other-site-"));
    mkdirSync(join(other, "node_modules/vite"), { recursive: true });
    writeFileSync(join(other, "site-kit.config.mjs"), `export default { name: "Other", checks: { pages: [{ path: "" }], sizes: [{ w: 390, h: 844 }] } };\n`);
    writeFileSync(join(other, "studio.mjs"), `import http from "node:http";\nconst s = http.createServer((q, r) => { if (q.url.includes("/api/state")) { r.setHeader("content-type", "application/json"); return r.end(JSON.stringify({ root: process.cwd() })); } r.setHeader("content-type", "text/html"); r.end("<!doctype html><title>Other studio</title><p>the other site's studio"); });\ns.listen(0, "127.0.0.1", () => console.log("The studio: http://127.0.0.1:" + s.address().port + "/__studio/"));\n`);
    writeFileSync(join(other, "package.json"), JSON.stringify({ name: "other", private: true, scripts: { studio: "node studio.mjs" } }));
    const runs = () => { try { return JSON.parse(readFileSync(join(process.env.SITE_KIT_HOME, "studio/running.json"), "utf8")); } catch { return {}; } };
    try {
      await s.page.click("#project-btn");
      await s.page.waitForSelector("#ctx-menu:not([hidden]) button");
      let items = await s.page.evaluate(() => [...document.querySelectorAll("#ctx-menu button")].map((b) => ({ label: b.querySelector(".lbl").textContent, checked: b.querySelector(".check")?.textContent || "", aside: !!b.querySelector(".aside") })));
      const site = await s.page.evaluate(() => window.__studio.app.state.site);
      assert.deepEqual(items.find((x) => x.checked === "✓")?.label, site, JSON.stringify(items));
      assert.equal(items.find((x) => x.checked === "✓").aside, false, "the site open now cannot be removed");
      // «Add a site…»: a folder that is not a site is refused in the dialog; the other site is added
      await s.page.evaluate(() => [...document.querySelectorAll("#ctx-menu button")].find((b) => /Add a site/.test(b.textContent)).click());
      await s.page.waitForSelector("#pj-root");
      assert.equal(await s.page.evaluate(() => document.activeElement.id), "pj-root", "the field has the focus");
      await s.page.fill("#pj-root", tmpdir());
      await s.press("Enter");
      await s.page.waitForFunction(() => /site-kit\.config|not a site|no /i.test(document.getElementById("pj-msg")?.textContent || ""));
      await s.page.fill("#pj-root", other);
      await s.page.fill("#pj-name", "Other");
      await s.press("Enter");
      await s.page.waitForSelector("#pj-root", { state: "detached" });
      await s.page.click("#project-btn");
      await s.page.waitForSelector("#ctx-menu:not([hidden]) button");
      items = await s.page.evaluate(() => [...document.querySelectorAll("#ctx-menu button")].map((b) => ({ label: b.querySelector(".lbl").textContent, hint: b.querySelector("i")?.textContent || "", aside: !!b.querySelector(".aside") })));
      const it = items.find((x) => x.label === "Other");
      assert.ok(it, JSON.stringify(items));
      assert.deepEqual([it.hint, it.aside], ["starts its studio", true]);
      // its × (shown on hover) takes it off the list
      const row = s.page.locator("#ctx-menu button", { hasText: "Other" });
      await row.hover();
      assert.equal(await row.locator(".aside").evaluate((n) => getComputedStyle(n).visibility), "visible");
      await row.locator(".aside").click();
      await s.until(async () => !(await s.page.evaluate(async () => (await (await fetch(window.__studio.app.route + "api/projects")).json()).projects.some((p) => p.name === "Other"))), { what: "removed" });
      // added again and opened: its studio is started, the page goes there
      await s.page.evaluate(async (root) => fetch(window.__studio.app.route + "api/projects/add", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ root, name: "Other" }) }), other);
      await s.page.click("#project-btn");
      await s.page.waitForSelector("#ctx-menu:not([hidden]) button");
      await s.page.locator("#ctx-menu button", { hasText: "Other" }).click();
      await s.page.waitForURL(/\/__studio\/$/, { timeout: 60000, waitUntil: "load" }).catch(() => {});
      await s.page.waitForFunction(() => document.title === "Other studio", null, { timeout: 60000 });
      assert.match(s.page.url(), /^http:\/\/127\.0\.0\.1:\d+\/__studio\/$/);
    } finally {
      for (const [root, r] of Object.entries(runs())) if (root.includes("kit-other-site-") && r.pid) { try { process.kill(-r.pid, "SIGKILL"); } catch {} try { process.kill(r.pid, "SIGKILL"); } catch {} }
      rmSync(other, { recursive: true, force: true });
      await s.open("");
      await s.until(async () => (await s.state()).page?.id === "site-home", { what: "back on the canvas" });
    }
  });

  test("the temporary board (?board=default) is never saved: moving round it writes no canvas file", async () => {
    const files = () => { const d = join(s.root, "design/studio/canvas"); const out = []; const walk = (p) => { if (!existsSync(p)) return; for (const f of readdirSync(p, { withFileTypes: true })) f.isDirectory() ? walk(join(p, f.name)) : out.push(join(p, f.name).slice(d.length)); }; walk(d); return out.sort(); };
    const before = files();
    await s.open("?board=default");
    await s.waitLive();
    assert.equal(await s.page.evaluate(() => window.__studio.board.mode()), "board");
    const fr = await s.frames();
    assert.ok(fr.some((f) => f.kind === "board"), "round 2's frames");
    await s.page.evaluate(() => { const b = window.__studio.board; b.zoomBy(0.8); b.setScrub(900, 700); });
    await s.clickIn({ page: "", w: 1440 }, ".list__more .btn");
    await s.press("Escape");
    await sleep(400);
    assert.deepEqual(files(), before);
  });

  test("an arrow's label (§10, comment 48): small mono type at its middle, on the canvas's ground, moving with it", async () => {
    await s.open("");
    await s.until(async () => (await s.state()).page?.id === "site-home", { what: "the canvas again" });
    const all = (await s.state()).objects, left = Math.min(...all.map((o) => o.x)) - 600, top = Math.min(...all.map((o) => o.y));
    const r = { id: "o-labtest1", type: "rect", x: left, y: top, w: 100, h: 60, fill: "#d9d9d9", z: 50 };
    const a = { id: "o-labtest2", type: "arrow", x: 0, y: 0, w: 1, h: 1, points: [[0, 0], [1, 1]], from: { id: r.id }, to: { id: "site-home--390x844" }, label: "opens", z: 51 };
    await s.page.evaluate(([r, a]) => window.__studio.canvas.commit([{ put: r }, { put: a }], "Arrow with a label"), [r, a]);
    await s.zoomTo([r.id, "site-home--390x844"], 80);
    await sleep(200);
    const look = () => s.page.evaluate((id) => {
      const t = document.querySelector(`[data-obj="${id}"] text.a-label`), line = document.querySelector(`[data-obj="${id}"] path`);
      const tb = t.getBoundingClientRect(), d = line.getAttribute("d").match(/-?[\d.]+/g).map(Number), m = line.getScreenCTM();
      const mid = new DOMPoint((d[0] + d[2]) / 2, (d[1] + d[3]) / 2).matrixTransform(m);
      const cs = getComputedStyle(t);
      return { text: t.textContent, cx: tb.left + tb.width / 2, cy: tb.top + tb.height / 2, mx: mid.x, my: mid.y, font: cs.fontFamily, size: parseFloat(cs.fontSize), stroke: cs.stroke, ground: getComputedStyle(document.querySelector("#canvas")).backgroundColor, order: cs.paintOrder };
    }, a.id);
    const l0 = await look();
    assert.equal(l0.text, "opens");
    assert.ok(Math.abs(l0.cx - l0.mx) < 2 && Math.abs(l0.cy - l0.my) < 3, `centred on the arrow: ${JSON.stringify(l0)}`);
    assert.match(l0.font, /mono|Menlo|Consolas/i);
    assert.ok(l0.size <= 13);
    assert.equal(l0.stroke, l0.ground, "on the canvas's ground");
    assert.match(l0.order, /^stroke/);
    // the rectangle moves: the arrow's end and its label go with it
    await s.page.evaluate((id) => window.__studio.canvas.set(id, { y: window.__studio.canvas.byId(id).y + 300 }), r.id);
    await sleep(150);
    const l1 = await look();
    assert.ok(Math.abs(l1.cx - l1.mx) < 2 && Math.abs(l1.cy - l1.my) < 3 && Math.abs(l1.cy - l0.cy) > 10, JSON.stringify({ l0, l1 }));
    await s.page.evaluate((ids) => window.__studio.canvas.remove(ids), [r.id, a.id]);
  });

  test("an asset dragged from the panels (application/x-sk-asset): on the empty canvas a loose element, on a frame an insert (§13)", async () => {
    const all = (await s.state()).objects, left = Math.min(...all.map((o) => o.x)), top = Math.min(...all.map((o) => o.y));
    await s.zoomTo(["site-home--390x844"], 200);
    await sleep(200);
    const asset = { kind: "component", id: "button", name: "Button", html: '<a class="btn">Каталог</a>', page: "" };
    const drop = (x, y) => s.page.evaluate(([x, y, asset]) => {
      const dt = new DataTransfer(); dt.setData("application/x-sk-asset", JSON.stringify(asset));
      const cv = document.getElementById("canvas"), at = { clientX: x, clientY: y, bubbles: true, cancelable: true, dataTransfer: dt };
      cv.dispatchEvent(new DragEvent("dragenter", at)); const over = !cv.dispatchEvent(new DragEvent("dragover", at)); cv.dispatchEvent(new DragEvent("drop", at));
      return over;
    }, [x, y, asset]);
    const e = await s.emptyNear(left - 150, top + 100);
    assert.equal(await drop(e.x, e.y), true, "the canvas takes the drag");
    const st = await s.waitObjects((o) => o.some((x) => x.type === "element" && x.src?.from === "component:button"), "a loose element");
    const el = st.objects.find((x) => x.src?.from === "component:button");
    assert.equal(el.src.page, "");
    assert.match(el.src.html, /class="btn"/);
    const ops0 = s.prototype().ops.length;
    const f = await s.pointOf({ page: "", w: 390, kind: "frame" }, "main, body", { inside: true, at: [0.5, 0.3] }).catch(async () => { const o = all.find((x) => x.id === "site-home--390x844"); return s.screenOf(o.x + 195, o.y + 250); });
    await drop(f.x, f.y);
    await s.until(() => s.prototype().ops.length === ops0 + 1, { what: "the insert" });
    const op = s.prototype().ops.at(-1);
    assert.equal(op.op, "insert");
    assert.match(op.html, /class="btn"/);
    await s.page.evaluate(() => window.__studio.app.undo("undo"));
    await s.until(() => s.prototype().ops.length === ops0, { what: "undone" });
    await s.page.evaluate((id) => window.__studio.canvas.remove([id]), el.id);
  });

  test("Claude's free object is isolated (comment 48): drawn from the route under its policy, it cannot reach another host", async () => {
    const html = `<p id="out">waiting</p><script>
      const seen = [];
      document.addEventListener("securitypolicyviolation", (e) => { seen.push(e.violatedDirective + " " + e.blockedURI); document.getElementById("out").dataset.blocked = seen.join(" | "); });
      fetch("https://example.org/").then(() => "fetched", (e) => "fetch failed").then((r) => { document.getElementById("out").textContent = r; });
      const img = new Image(); img.onload = () => document.body.dataset.img = "loaded"; img.onerror = () => document.body.dataset.img = "failed"; img.src = "https://example.org/x.png";
    <\/script>`;
    const all = (await s.state()).objects, left = Math.min(...all.map((o) => o.x)), top = Math.min(...all.map((o) => o.y));
    // Chromium names a request the policy stops (requestWillBeSent) and then fails it as blocked: none may get an answer
    const requests = [], answered = [];
    const onReq = (r) => { if (/example\.org/.test(r.url())) requests.push(r); };
    const onRes = (r) => { if (/example\.org/.test(r.url())) answered.push(r.url()); };
    s.page.on("request", onReq); s.page.on("response", onRes);
    const id = "x-isolationtest1";
    await s.page.evaluate(([id, html, x, y]) => window.__studio.canvas.commit([{ put: { id, type: "free", x, y, w: 300, h: 200, html, z: 60 } }], "A free object"), [id, html, left - 500, top]);
    await s.zoomTo([id], 120);
    const iframe = await s.page.evaluate((id) => { const f = document.querySelector(`[data-obj="${id}"] iframe`); return { src: f.getAttribute("src"), srcdoc: f.hasAttribute("srcdoc"), sandbox: f.getAttribute("sandbox") }; }, id);
    assert.equal(iframe.srcdoc, false, "never srcdoc");
    assert.match(iframe.src, new RegExp(`api/canvas/free/${id}\\?v=`));
    assert.equal(iframe.sandbox, "allow-scripts", "no allow-same-origin");
    const frame = await s.until(() => s.page.frames().find((f) => f.url().includes(`api/canvas/free/${id}`)), { what: "the free object's frame" });
    const got = await s.until(async () => { const r = await frame.evaluate(() => ({ out: document.getElementById("out")?.textContent, img: document.body.dataset.img || null, blocked: document.getElementById("out")?.dataset.blocked || "" })).catch(() => null); return r && r.out !== "waiting" && r.img ? r : null; }, { what: "the object's attempts", timeout: 15000 });
    assert.equal(got.out, "fetch failed");
    assert.equal(got.img, "failed");
    assert.match(got.blocked, /connect-src https:\/\/example\.org/, "the fetch is stopped by the route's policy");
    assert.match(got.blocked, /img-src https:\/\/example\.org/, "and the picture");
    assert.equal(await s.page.evaluate(() => { try { return window.frames.length >= 0 && document.querySelector("iframe.free").contentDocument; } catch { return "denied"; } }), null, "the studio's page cannot read it, nor it the studio's");
    await sleep(300);
    s.page.off("request", onReq); s.page.off("response", onRes);
    assert.deepEqual(answered, [], "no request for another host was answered");
    for (const r of requests) assert.match(r.failure()?.errorText || "", /BLOCKED_BY_CSP|csp/i, `${r.url()} stopped by the policy, not sent`);
    await s.page.evaluate((id) => window.__studio.canvas.remove([id]), id);
  });

  // comment 18: the world is on its own layer only while it moves, so still frames are drawn again sharp at their zoom
  test("sharpness (18): after every kind of zoom, and a pan that cuts into one, the world leaves its layer within 400 ms", async () => {
    await s.open("");
    await s.page.locator("#canvas").focus();
    await s.press("Shift+Digit1");                           // the view kept from the last test may show none of the frames
    await s.waitLive();
    await s.press("Escape");
    const world = () => s.page.evaluate(() => { const w = document.querySelector("#world"); return { moving: w.classList.contains("moving"), will: getComputedStyle(w).willChange, k: window.__studio.board.view.k }; });
    // the world must be still (no class, will-change auto) by 400 ms after the last move, and stay so
    const settles = async (what, act) => {
      const k0 = (await world()).k;
      await act();
      const r = await s.page.evaluate(() => new Promise((res) => {
        const w = document.querySelector("#world"), t0 = performance.now();
        const still = () => !w.classList.contains("moving") && getComputedStyle(w).willChange === "auto";
        (function poll() { if (still()) res({ ok: true, t: Math.round(performance.now() - t0) }); else if (performance.now() - t0 > 400) res({ ok: false, t: 400 }); else requestAnimationFrame(poll); })();
      }));
      assert.ok(r.ok, `${what}: the world is still on its own layer 400 ms after it stopped`);
      await sleep(250);
      const after = await world();
      assert.deepEqual([after.moving, after.will], [false, "auto"], `${what}: it stays off`);
      return { k0, k: after.k, t: r.t };
    };
    const c = await s.page.evaluate(() => { const r = document.querySelector("#canvas").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 3 }; });
    await s.page.mouse.move(c.x, c.y);
    let z = await settles("⌃ + wheel", async () => { await s.page.keyboard.down("Control"); for (let i = 0; i < 4; i++) await s.page.mouse.wheel(0, -60); await s.page.keyboard.up("Control"); });
    assert.ok(z.k > z.k0, "⌃ + wheel zoomed in");
    await s.page.locator("#canvas").focus();
    z = await settles("⌘+", () => s.press("Mod+Equal"));
    assert.ok(z.k > z.k0, "⌘+ zoomed in");
    z = await settles("⌘−", () => s.press("Mod+Minus"));
    assert.ok(z.k < z.k0, "⌘− zoomed out");
    z = await settles("⇧0", () => s.press("Shift+Digit0"));
    assert.equal(z.k, 1, "⇧0 is 100%");
    z = await settles("⇧1", () => s.press("Shift+Digit1"));
    assert.notEqual(z.k, 1, "⇧1 fits");
    const fromMenu = async (label) => { await s.page.click("#zoom-btn"); await s.page.locator("#zoom-menu button", { hasText: label }).first().click(); };
    z = await settles("the menu's 200%", () => fromMenu("200%"));
    assert.equal(z.k, 2);
    z = await settles("the menu's Zoom to fit", () => fromMenu("Zoom to fit"));
    assert.ok(z.k < 2, "fitted");
    z = await settles("the menu's Zoom in", () => fromMenu("Zoom in"));
    assert.ok(z.k > z.k0);
    // a pan that cuts into a zoom: wheel-zoom, and while it is on its layer, a drag with the middle button and a wheel pan
    z = await settles("a pan inside a zoom", async () => {
      await s.page.mouse.move(c.x, c.y);
      await s.page.keyboard.down("Control"); await s.page.mouse.wheel(0, -60); await s.page.keyboard.up("Control");
      assert.equal((await world()).moving, true, "on its layer while it moves");
      await s.page.mouse.down({ button: "middle" });
      for (let i = 1; i <= 6; i++) await s.page.mouse.move(c.x + i * 20, c.y + i * 8);
      await s.page.mouse.wheel(0, 80);
      await s.page.mouse.up({ button: "middle" });
    });
    await s.press("Shift+Digit1");
  });

  test("sharpness (18): a frame that is a picture far out is live once it is large on screen, also one beyond the budget of live frames", async () => {
    // a temporary board (nothing saved) of more frames than the budget (36), all small screens
    const n = await s.page.evaluate(() => {
      const pages = window.__studio.app.state.pages.map((p) => p.path).slice(0, 6);
      const per = Math.ceil(42 / pages.length), sizes = Array.from({ length: per }, (_, i) => ({ w: 320 + 2 * i, h: 300 }));
      const b = window.__studio.board; b.setBoard({ pages, sizes }); b.zoomTo(0.08);
      return b.frames().filter((f) => !f.hidden && f.kind === "board").length;
    });
    assert.ok(n > 36, `more frames than the budget (${n})`);
    const info = (fn, a) => s.page.evaluate(fn, a);
    // far out every frame is under 56 px: after the time a live frame is kept small (4 s), none is live
    await sleep(4800);
    const far = await info(() => { const b = window.__studio.board; const fs = b.frames().filter((f) => !f.hidden && f.kind === "board" && f.visible); fs.sort((a, c) => a.x - c.x || a.y - c.y); const f = fs[Math.floor(fs.length / 2)]; return { id: f.id, w: b.toScreen(f).w, state: f.state, picture: !!f.img || !f.iframe, live: b.live().length }; });
    assert.ok(far.w < 56, `small on screen (${far.w} px)`);
    assert.notEqual(far.state, "live", "far out, it is a picture");
    assert.ok(far.picture);
    const liveWhenLarge = async (id, what) => {
      await s.page.evaluate((id) => { const b = window.__studio.board; b.zoomToFrames([b.byId(id)], 40); }, id);
      const got = await s.until(() => info((id) => { const b = window.__studio.board, f = b.byId(id); return f.state === "live" && f.iframe ? { w: b.toScreen(f).w } : null; }, id), { what: `${what} live`, timeout: 15000 });
      assert.ok(got.w > 150, `${what} is large on screen (${Math.round(got.w)} px)`);
      await sleep(1200);
      assert.equal(await info((id) => window.__studio.board.byId(id).state, id), "live", `${what} stays live`);
    };
    await liveWhenLarge(far.id, "the frame that was a picture far out");
    // fitted so that more than 36 frames are 56 px or wider: the farthest from the middle are pictures, over the budget
    const over = await info(() => {
      const b = window.__studio.board, fs = b.frames().filter((f) => !f.hidden && f.kind === "board"), c = b.canvas.getBoundingClientRect();
      const box = b.bounds(fs), k = 0.19;                      // a 320 px screen is 61 px wide
      b.view.k = k; b.view.tx = (c.width - box.w * k) / 2 - box.x * k; b.view.ty = (c.height - box.h * k) / 2 - box.y * k; b.apply();
      b.apply();
      const m = 240, inView = (r) => r.x < c.width + m && r.x + r.w > -m && r.y < c.height + m && r.y + r.h > -m;
      return { k, big: fs.filter((f) => { const r = b.toScreen(f); return r.w >= 56 && inView(r); }).length, c: [Math.round(c.width), Math.round(c.height)], box: [Math.round(box.w), Math.round(box.h)] };
    });
    assert.ok(over.big > 36, `more than 36 frames of 56 px or wider in view (${over.big}, the canvas ${over.c}, the frames ${over.box})`);
    await sleep(4800);
    const beyond = await info(() => { const b = window.__studio.board; const fs = b.frames().filter((f) => !f.hidden && f.kind === "board" && f.visible && b.toScreen(f).w >= 56 && !f.wantLive); return { n: fs.length, live: b.live().length, id: fs[0]?.id, state: fs[0]?.state }; });
    assert.ok(beyond.n > 0, "some frames in view are over the budget");
    assert.ok(beyond.live <= 36, `the budget holds (${beyond.live} live)`);
    assert.notEqual(beyond.state, "live", "one beyond the budget is a picture");
    await liveWhenLarge(beyond.id, "the frame beyond the budget");
    await s.open("");
  });
});
