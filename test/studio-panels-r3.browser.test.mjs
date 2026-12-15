// Round 3's panels in a real Chromium, on the test site: the custom controls (11), the Design tab's element kind (7),
// gap and size tokens (8, 9), no separators (26), a custom property (6), a held state and an op in it (35), the
// component's set and what differs from it, with reset (23, 39), and a data op that every card follows (47).
//   SITE_KIT_BROWSER=1 node --test test/studio-panels-r3.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { on, openStudio } from "./studio-harness.mjs";

const skip = !on && "set SITE_KIT_BROWSER=1";
const HOME = { page: "", w: 1440 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe("round 3's panels on the test site", { skip }, () => {
  let s;
  before(async () => { s = await openStudio(); }, { timeout: 120000 });
  after(async () => { await s?.close(); });

  const ops = () => s.page.evaluate(() => window.__studio.proto.ops.map((o) => ({ id: o.id, kind: o.kind, scope: o.scope, state: o.state, label: o.label, props: o.props })));
  const waitOps = async (n) => {
    try { await s.page.waitForFunction((n) => window.__studio.proto.ops.length === n, n, { timeout: 10000 }); }
    catch { assert.fail(`waited for ${n} op(s) of the prototype, found: ${JSON.stringify((await ops()).map((o) => o.label))}`); }
  };
  const undoAll = async () => {
    await s.page.evaluate(async () => { const ids = window.__studio.proto.ops.map((o) => o.id); if (ids.length) await window.__studio.proto.remove(ids); });
    await waitOps(0);
  };

  test("no native select or colour picker in the panels (11); no separators in the Design tab (26); the element's kind (7)", async () => {
    await s.clickIn(HOME, ".btn", { index: 0 });
    await s.waitPanel(/btn/, { tab: "design" });
    const r = await s.page.evaluate(() => ({
      selects: document.querySelectorAll("#side select, #left select, .ctl-pop select, .dz-pop select").length,
      colours: document.querySelectorAll('input[type="color"]').length,
      borders: [...document.querySelectorAll(".dz .sect")].map((x) => getComputedStyle(x).borderBottomWidth).filter((w) => w !== "0px").length,
      kind: document.querySelector(".dz-kindrow")?.textContent.trim(),
    }));
    assert.equal(r.selects, 0, "no <select> in the panels");
    assert.equal(r.borders, 0, "no lines between the Design tab's sections");
    assert.match(r.kind, /^Link\s*<a>/, "a link says it is a link, with its tag");
    // the palette's «any colour» is the studio's own picker
    await s.page.click('.dz [data-f="color"] .dz-cbtn');
    await s.page.click(".dz-anyc");
    await s.page.waitForSelector(".ctl-colour .ctl-sv");
    assert.equal(await s.page.evaluate(() => document.querySelectorAll('input[type="color"]').length), 0, "no native colour input, open or closed");
    await s.press("Escape");
    assert.equal((await ops()).length, 0, "looking is not editing");
  });

  test("width and height list the scale's tokens (9): sizes first, then spaces", async () => {
    await s.page.click('.dz [data-f="width"] .dz-dd');
    await s.page.waitForSelector(".dz-pop [role=option]");
    const list = await s.page.evaluate(() => ({ heads: [...document.querySelectorAll(".dz-pop .dz-lh")].map((h) => h.textContent), roles: [...document.querySelectorAll(".dz-pop [role=option]")].map((b) => b.dataset.v) }));
    assert.ok(list.roles.length >= 3, "the roles are listed: " + list.roles.join(", "));
    assert.ok(list.heads.some((h) => /Spaces/.test(h)), "grouped");
    await s.press("Escape");
  });

  test("a flex container's gap lists only the gap tokens (8)", async () => {
    await s.page.evaluate(() => { const st = window.__studio, f = st.board.live().find((x) => x.page === "" && x.w === 1440); st.app.sel.set([[f, f.doc().querySelector(".hero__links")]]); });
    await s.waitPanel(/hero/, { tab: "design" });
    await s.page.waitForSelector('.dz [data-f="gap"] .dz-dd');
    await s.page.click('.dz [data-f="gap"] .dz-dd');
    await s.page.waitForSelector(".dz-pop [role=option]");
    const list = await s.page.evaluate(() => ({ head: document.querySelector(".dz-pop .dz-lh")?.textContent, roles: [...document.querySelectorAll(".dz-pop [role=option]")].map((b) => b.dataset.v) }));
    assert.match(list.head, /^Gap roles/);
    assert.deepEqual(list.roles, ["grid/gap"], "only the gap roles of the scale (not block/pad, page/gutter, section/pad-y)");
    await s.press("Escape");
    await s.clickIn(HOME, ".btn", { index: 0 });
    await s.waitPanel(/btn/, { tab: "design" });
  });

  test("a custom CSS property on the selected element (6): written as an element op, shown in every frame", async () => {
    await s.page.click('.dz [data-act="add-prop"]');
    await s.page.fill(".dz-np-name", "outline");
    await s.press("Tab");
    await s.page.fill(".dz-np-val", "3px solid rgb(255, 0, 0)");
    await s.press("Enter");
    await waitOps(1);
    const [op] = await ops();
    assert.deepEqual(op.props, { outline: { value: "3px solid rgb(255, 0, 0)" } });
    const out = await s.inFrame(HOME, (doc) => doc.defaultView.getComputedStyle(doc.querySelector(".btn")).outlineColor);
    assert.equal(out, "rgb(255, 0, 0)");
    await s.page.waitForSelector('.dz-cprop[data-prop="outline"]');
    await s.page.click('.dz-cprop[data-prop="outline"] .dz-x');
    await waitOps(0);
  });

  test("a held hover (35): the frame holds it, the panel reads it, an edit lands in that state only", async () => {
    await s.clickIn(HOME, ".btn", { index: 0 });
    await s.page.waitForSelector('.dz [data-f="state"] .ctl-select');
    await s.page.click('.dz [data-f="state"] .ctl-select');
    await s.page.click('.ctl-pop [role=option]:has-text("Hover")');
    await s.page.waitForSelector(".dz-staterow.is-held");
    const bg = () => s.inFrame(HOME, (doc) => doc.defaultView.getComputedStyle(doc.querySelector(".btn")).backgroundColor);
    // the panel marks the row held as it asks the frame to hold: the frame's style may follow a moment later (seen in CI,
    // two test files at a time), so it is waited for; a hold that never shows still fails here
    const held = await s.page.waitForFunction(() => { const f = window.__studio.board.live().find((x) => x.page === "" && x.w === 1440); const b = f?.doc()?.querySelector(".btn"); const v = b && f.win().getComputedStyle(b).backgroundColor; return v && v !== "rgba(0, 0, 0, 0)" ? v : null; }, null, { timeout: 5000 }).then((h) => h.jsonValue(), () => bg());
    assert.notEqual(held, "rgba(0, 0, 0, 0)", "the hover's ink background shows while held");
    // an edit now is an op in the hover state
    await s.page.click('.dz [data-f="background-color"] .dz-cbtn');
    await s.page.click('.dz-sw[data-name="lavender"]');
    await waitOps(1);
    const [op] = await ops();
    assert.equal(op.state, "hover");
    assert.match(op.label, /\(hover\)$/);
    await s.page.waitForFunction(() => { const f = window.__studio.board.live().find((x) => x.page === "" && x.w === 1440); const b = f.doc().querySelector(".btn"); return f.win().getComputedStyle(b).backgroundColor === "rgb(177, 144, 236)"; }, null, { timeout: 8000 });
    // let go: the default state does not have it
    await s.page.click('.dz [data-f="state"] .ctl-select');
    await s.page.click('.ctl-pop [role=option]:has-text("Default")');
    await s.page.waitForFunction(() => !document.querySelector(".dz-staterow.is-held"));
    // (the site's own transition takes the colour back over its --t-out)
    let now; for (let t = 0; t < 40 && (now = await bg()) !== "rgba(0, 0, 0, 0)"; t++) await sleep(50);
    assert.equal(now, "rgba(0, 0, 0, 0)", "not held: the default state is as it was");
    await undoAll();
  });

  test("hiding the panels (⌘\\) closes a list open in them (the state picker)", async () => {
    await s.clickIn(HOME, ".btn", { index: 0 });
    await s.page.waitForSelector('.dz [data-f="state"] .ctl-select');
    await s.page.click('.dz [data-f="state"] .ctl-select');
    await s.page.waitForSelector(".ctl-pop");
    await s.page.evaluate(() => window.__studio.app.togglePanels(true));
    assert.equal(await s.page.locator(".ctl-pop").count(), 0, "no list left over the canvas");
    await s.page.evaluate(() => window.__studio.app.togglePanels(false));
    await s.page.keyboard.press("Escape");
  });

  test("a hover written on a block for its insides (`.card:hover .x`) is the block's hover: offered and held on the block", async () => {
    await s.inFrame(HOME, (doc) => { const st = doc.createElement("style"); st.id = "zz-hover"; st.textContent = ".card:hover .card__link { color: rgb(255, 0, 0); }"; doc.head.appendChild(st); });
    await s.page.evaluate(() => { const st = window.__studio, f = st.board.live().find((x) => x.page === "" && x.w === 1440); st.app.sel.set([[f, f.doc().querySelector(".card")]]); });
    await s.page.waitForSelector('.dz [data-f="state"] .ctl-select');
    await s.page.click('.dz [data-f="state"] .ctl-select');
    const opts = await s.page.evaluate(() => [...document.querySelectorAll(".ctl-pop [role=option]")].map((o) => o.textContent.trim()));
    assert.ok(opts.includes("Hover"), `the card's states: ${opts.join(", ")}`);
    await s.page.click('.ctl-pop [role=option]:has-text("Hover")');
    await s.page.waitForSelector(".dz-staterow.is-held");
    const col = () => s.inFrame(HOME, (doc) => doc.defaultView.getComputedStyle(doc.querySelector(".card .card__link")).color);
    assert.equal(await col(), "rgb(255, 0, 0)", "held on the card, its link takes the hover's colour");
    await s.page.click('.dz [data-f="state"] .ctl-select');
    await s.page.click('.ctl-pop [role=option]:has-text("Default")');
    await s.page.waitForFunction(() => !document.querySelector(".dz-staterow.is-held"));
    await s.inFrame(HOME, (doc) => doc.getElementById("zz-hover")?.remove());
    await s.page.keyboard.press("Escape");
  });

  test("the component of the selection (23, 39): its set drawn by the site, what differs from it, reset", async () => {
    await s.clickIn(HOME, ".btn", { index: 0 });
    await s.page.waitForSelector(".dz-comp [data-spec] iframe", { timeout: 15000 });
    const cells = await s.page.waitForFunction(() => { const f = document.querySelector(".dz-comp [data-spec] iframe"); const d = f?.contentDocument; const n = d?.querySelectorAll("[data-sk-cell]").length; return n > 1 && n; }, null, { timeout: 10000 });
    assert.ok(await cells.jsonValue() >= 2, "variants × states as cells");
    const held = await s.page.evaluate(() => { const d = document.querySelector(".dz-comp [data-spec] iframe").contentDocument; const c = [...d.querySelectorAll("[data-sk-cell]")].find((x) => /\|hover$/.test(x.dataset.skCell)); return c && d.defaultView.getComputedStyle(c.querySelector(".btn")).backgroundColor; });
    assert.notEqual(held, "rgba(0, 0, 0, 0)", "the hover cell shows the hover, by the site's own rules");
    // a change on the element: it differs from the component, and reset takes it back
    await s.page.evaluate(async () => { const it = window.__studio.app.sel.primary; await window.__studio.proto.edit({ kind: "style", scope: "element", targets: [it.anchor], props: { "text-transform": { value: "none" }, "letter-spacing": { value: "0.2em", off: true } } }, { label: "btn: two changes" }); });
    await waitOps(1);
    await s.page.waitForFunction(() => document.querySelectorAll(".dz-difflist li").length === 2, null, { timeout: 8000 });
    // the set beside it is the main component: this element's own changes are not in its cells, and its box holds
    // only what the frame's screen shows (no blank under the cells)
    const spec = await s.page.waitForFunction(() => {
      const f = document.querySelector(".dz-comp [data-spec] iframe"), d = f?.contentDocument, c = d?.querySelector('[data-sk-cell$="|"] .btn');
      if (!c) return null;
      const box = f.parentElement, k = f.getBoundingClientRect().width / f.offsetWidth;
      return { tt: d.defaultView.getComputedStyle(c).textTransform, boxH: box.clientHeight, gridH: Math.min(d.querySelector("[data-sk-set]").getBoundingClientRect().height, f.offsetHeight) * k };
    }, null, { timeout: 10000 }).then((h) => h.jsonValue());
    assert.equal(spec.tt, "uppercase", "the set's default cell is the component's, not this element's «none»");
    assert.ok(Math.abs(spec.boxH - spec.gridH) <= 2, `the set's box is as tall as what it shows: ${JSON.stringify(spec)}`);
    await s.page.click('.dz-difflist li:has-text("text-transform") [data-reset]');
    await s.page.waitForFunction(() => window.__studio.proto.ops.length === 1 && Object.keys(window.__studio.proto.ops[0].props).join() === "letter-spacing", null, { timeout: 8000 });
    assert.equal(await s.inFrame(HOME, (doc) => doc.defaultView.getComputedStyle(doc.querySelector(".btn")).textTransform), "uppercase", "the component's own value again");
    await undoAll();
  });

  test("the set beside a selected element draws its icons: the page's sprite comes with it", async () => {
    await s.inFrame(HOME, (doc) => {
      const NS = "http://www.w3.org/2000/svg";
      const sp = doc.createElementNS(NS, "svg"); sp.id = "zz-sprite"; sp.setAttribute("style", "display:none");
      sp.innerHTML = '<symbol id="zz-i" viewBox="0 0 10 10"><rect width="10" height="10"/></symbol>';
      doc.body.prepend(sp);
      const ic = doc.createElementNS(NS, "svg"); ic.setAttribute("class", "zz-icon"); ic.setAttribute("width", "10"); ic.setAttribute("height", "10");
      ic.innerHTML = '<use href="#zz-i"/>';
      doc.querySelector(".btn").appendChild(ic);
    });
    await s.page.evaluate(() => { const st = window.__studio, f = st.board.live().find((x) => x.page === "" && x.w === 1440); st.app.sel.set([[f, f.doc().querySelector(".btn")]]); });
    const box = await s.page.waitForFunction(() => {
      const d = document.querySelector(".dz-comp [data-spec] iframe")?.contentDocument, u = d?.querySelector("[data-sk-cell] .zz-icon use");
      return u && JSON.stringify({ symbol: !!d.getElementById("zz-i"), w: u.getBBox().width });
    }, null, { timeout: 15000 }).then((h) => h.jsonValue()).then(JSON.parse);
    assert.deepEqual(box, { symbol: true, w: 10 }, "the icon is drawn from the page's sprite");
    await s.inFrame(HOME, (doc) => { doc.getElementById("zz-sprite")?.remove(); doc.querySelector(".zz-icon")?.remove(); });
    await s.page.evaluate(() => window.__studio.app.sel.clear());
  });

  test("a data op (47): every card with the item follows at once, and taking it away puts the name back", async () => {
    const names = () => s.page.evaluate(() => window.__studio.board.live().filter((f) => f.page === "").map((f) => [...f.doc().querySelectorAll(".card__link")].map((a) => a.textContent.trim())));
    const before = await names();
    assert.ok(before.flat().includes("Kenya Kisii"));
    await s.page.evaluate(async () => { await window.__studio.proto.edit({ kind: "data", table: "src/data/items.json", file: "src/data/items.json", ik: "slug=kenya-kisii", field: "name", from: "Kenya Kisii", value: "Kenya Kisii AA" }, { label: "items: Kenya Kisii → Kenya Kisii AA" }); });
    await waitOps(1);
    await s.page.waitForFunction(() => window.__studio.board.live().filter((f) => f.page === "").every((f) => [...f.doc().querySelectorAll(".card__link")].some((a) => a.textContent.trim() === "Kenya Kisii AA")), null, { timeout: 8000 });
    const now = await names();
    for (const f of now) { assert.ok(f.includes("Kenya Kisii AA")); assert.ok(!f.includes("Kenya Kisii")); }
    await undoAll();
    await s.page.waitForFunction((b) => JSON.stringify(window.__studio.board.live().filter((f) => f.page === "").map((f) => [...f.doc().querySelectorAll(".card__link")].map((a) => a.textContent.trim()))) === JSON.stringify(b), before, { timeout: 8000 });
    assert.deepEqual(s.changed(), [], "the site's code is untouched");
    assert.deepEqual(s.errors, []);
  });

  test("Inspect says where each value comes from (41): a token through a component, this page's change; no native colour picker", async () => {
    await s.clickIn(HOME, ".btn", { index: 0 });
    await s.page.click('#side-tabs [data-id="inspect"]');
    await s.waitPanel(/btn/);
    const vals = () => s.page.evaluate(() => Object.fromEntries([...document.querySelectorAll(".ix-val")].map((v) => [v.dataset.prop, { kind: v.dataset.kind, text: v.querySelector(".ix-vs").innerText.replace(/\s+/g, " ").trim(), title: v.querySelector(".ix-chip").title }])));
    await s.page.waitForFunction(() => document.querySelector('.ix-val[data-prop="padding"] a.src'), null, { timeout: 8000 });
    let v = await vals();
    assert.equal(v.padding.kind, "token");
    assert.match(v.padding.text, /token block\/pad/);
    assert.match(v.padding.title, /component btn/);
    assert.match(v.padding.text, /btn\.css:\d+/, "with the rule's file and line");
    assert.equal(v["font-size"].kind, "token", "a type role, in the font shorthand of the component");
    assert.match(v["font-size"].text, /token type\/control/);
    assert.equal(v["text-transform"], undefined);
    assert.equal(await s.page.locator('#side input[type="color"]').count(), 0, "the colour tokens' picker is the studio's own");
    // a change on this page: the background is the prototype's
    await s.page.click('#side-tabs [data-id="design"]');
    await s.page.click('.dz [data-f="background-color"] .dz-cbtn');
    await s.page.click('.dz-sw[data-name="lavender"]');
    await waitOps(1);
    await s.page.click('#side-tabs [data-id="inspect"]');
    await s.page.waitForFunction(() => document.querySelector('.ix-val[data-prop="background"]')?.dataset.kind === "change", null, { timeout: 8000 });
    v = await vals();
    assert.match(v.background.text, /this page's change/);
    await undoAll();
    await s.page.click('#side-tabs [data-id="design"]');
  });

  test("⌥ measurements (10, 40): distances named by their space tokens, one off the system marked", async () => {
    const r = await s.page.evaluate(async () => {
      const f = window.__studio.board.live().find((x) => x.page === "" && x.w === 1440), d = f.doc();
      const cards = d.querySelectorAll(".card");
      window.__studio.app.sel.set([[f, cards[0]]]);
      const between = window.__studio.app.measure.at(f, cards[1]);
      window.__studio.app.sel.set([[f, cards[0].querySelector(".card__name")]]);
      const inside = window.__studio.app.measure.at(f, cards[0]);
      const m = await import(window.__studio.app.route + "app/design-measure.js");
      const off = m.nameOf(23, [{ name: "grid/gap", px: 24 }]), on = m.nameOf(24.2, [{ name: "grid/gap", px: 24 }]);
      window.__studio.app.measure.clear();
      return { between, inside, off, on };
    });
    assert.equal(r.between.length, 1, JSON.stringify(r.between));
    assert.equal(r.between[0].dir, "h");
    assert.equal(r.between[0].token, "grid/gap", "the cards' gap is the grid's gap token");
    assert.match(r.between[0].text, /^grid\/gap · \d/);
    const left = r.inside.find((l) => l.dir === "h");
    assert.equal(left.token, "block/pad", "the name inside the card: the card's padding");
    assert.deepEqual([r.off.text, r.off.off], ["23 · off", true]);
    assert.equal(r.on.token, "grid/gap");
    // with the real keys and pointer: ⌥ held over the second card's link while the first card's link is selected
    const want = await s.page.evaluate(() => { const f = window.__studio.board.live().find((x) => x.page === "" && x.w === 1440); const l = f.doc().querySelectorAll(".card__link"); window.__studio.app.sel.set([[f, l[0]]]); return l.length; });
    // a link no row lies over: in edit mode the picker's style makes the special card's .card__top (pointer-events:
    // none, laid over its name) take the pointer (CONTRACTS.md §14, comment 32), so over that link the studio picks the row
    const p = await s.pointOf(HOME, ".card:not(.card--special) .card__link", { index: 1 });
    await s.page.keyboard.down("Alt");
    await s.page.mouse.move(p.x, p.y);
    await s.page.mouse.move(p.x + 1, p.y);
    await s.page.waitForFunction(() => document.querySelector(".mz-lab"), null, { timeout: 3000 });
    const labs = await s.page.evaluate(() => ({ labs: [...document.querySelectorAll(".mz-lab")].map((l) => +l.dataset.px), shown: window.__studio.app.measure.shown().map((l) => l.px) }));
    assert.deepEqual(labs.labs, labs.shown, "drawn on the frame as measured");
    assert.ok(want > 0);
    await s.page.keyboard.up("Alt");
    await s.page.waitForFunction(() => !document.querySelector(".mz"), null, { timeout: 3000 });
  });
});
