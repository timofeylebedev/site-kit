// The Design tab in a real Chromium, on the test site (test/fixtures/studio-site, shaped like qq): a label picked on
// the board turns lavender from the palette, only that label and in every frame of its page, as one element op of the
// prototype and no change to the site's code, and ⌘Z takes it back; a gap steps along the scale's roles with ↑ and is
// written once; a multi-selection shows what differs as «Mixed» and edits every element with one op; the panel keeps
// its own keys. Needs a browser, so it runs only when asked:
//   SITE_KIT_BROWSER=1 node --test test/studio-design.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { on, openStudio } from "./studio-harness.mjs";

const skip = !on && "set SITE_KIT_BROWSER=1";
const HOME = { page: "", w: 1440 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe("the Design tab on the test site", { skip }, () => {
  let s;
  before(async () => { s = await openStudio(); }, { timeout: 120000 });
  after(async () => { await s?.close(); });

  const ops = () => s.page.evaluate(() => window.__studio.proto.ops.map((o) => ({ kind: o.kind, scope: o.scope, label: o.label, props: o.props, targets: (o.targets || []).length })));
  const waitOps = async (n) => {
    try { await s.page.waitForFunction((n) => window.__studio.proto.ops.length === n, n, { timeout: 10000 }); }
    catch { assert.fail(`waited for ${n} op(s) of the prototype, found: ${JSON.stringify((await ops()).map((o) => o.label))}`); }
  };
  const field = (f) => s.page.evaluate((f) => { const b = document.querySelector(`.dz [data-f="${f}"]`); const i = b && b.querySelector("input"); return b && { value: i ? i.value : null, placeholder: i ? i.placeholder : null, token: b.classList.contains("is-tok"), off: b.classList.contains("is-off") }; }, f);
  const labels = () => s.page.evaluate(() => window.__studio.board.frames().filter((f) => f.page === "" && f.kind === "board" && f.state === "live").map((f) => [...f.doc().querySelectorAll(".hero__label")].map((l) => f.win().getComputedStyle(l).color)));

  test("Design is the first tab of the right panel", async () => {
    const tabs = await s.page.evaluate(() => [...document.querySelectorAll("#side-tabs button")].map((b) => [b.dataset.id, b.getAttribute("aria-selected")]));
    assert.deepEqual(tabs, [["design", "true"], ["inspect", "false"]]);
  });

  test("a label picked on the board turns lavender: only it, in every frame, as one element op; ⌘Z takes it back", async () => {
    const before = await labels();
    await s.clickIn(HOME, ".hero__label", { index: 2 });
    await s.waitPanel(/hero › label/, { tab: "design" });
    assert.match(await s.panelText("design"), /In 3 of 3 .*src\/data\/site\.json, item Contacts/, "made from data: said at the top");
    await s.page.click('.dz [data-f="color"] .dz-cbtn');
    await s.page.click('.dz-sw[data-name="lavender"]');
    await waitOps(1);
    const [op] = await ops();
    assert.deepEqual({ ...op, label: undefined }, { kind: "style", scope: "element", label: undefined, props: { color: { value: "var(--c-lavender)", token: "lavender" } }, targets: 1 });
    assert.match(op.label, /^hero › label: colour → lavender$/);
    await sleep(300);
    const after = await labels();
    assert.ok(after.length >= 3, "the home page's frames are live");
    for (const [i, frame] of after.entries()) {
      assert.equal(frame[2], "rgb(177, 144, 236)", "the third label is lavender in every frame");
      assert.deepEqual(frame.slice(0, 2), before[i].slice(0, 2), "the other labels are as they were");
    }
    assert.deepEqual(s.changed(), [], "the site's code is untouched");
    assert.equal(s.prototype().ops.length, 1);
    await s.page.waitForFunction(() => /lavender/.test(document.querySelector('.dz [data-f="color"]').textContent), null, { timeout: 5000 });
    await s.page.focus("#canvas");
    await s.press("Mod+z");
    await waitOps(0);
    await sleep(300);
    assert.deepEqual(await labels(), before, "undone in every frame");
  });

  test("a gap steps to the next space role with ↑, written once after the pause", async () => {
    // the links' row is all children under the pointer: selected as Esc (the parent) would from a link
    await s.clickIn(HOME, ".hero__label", { index: 0 });
    await s.press("Escape", "Escape");
    await s.waitPanel(/hero › links/, { tab: "design" });
    const was = await field("gap");
    assert.deepEqual(was, { value: "grid/gap", placeholder: "", token: true, off: false });
    await s.page.focus('.dz [data-f="gap"] input');
    await s.press("ArrowUp");
    assert.equal((await ops()).length, 0, "a preview while the key is pressed: nothing written yet");
    await waitOps(1);
    const [op] = await ops();
    assert.equal(op.props.gap.token, "block/pad", "the next role above grid/gap at 1440 (24 → 32)");
    assert.equal(op.props.gap.value, "var(--block-pad)");
    await sleep(1200);
    assert.equal((await ops()).length, 1, "one op for the gesture");
    assert.equal((await field("gap")).value, "block/pad");
    assert.deepEqual(s.changed(), []);
    await s.page.focus("#canvas");
    await s.press("Mod+z");
    await waitOps(0);
    await s.page.waitForFunction(() => document.querySelector('.dz [data-f="gap"] input')?.value === "grid/gap", null, { timeout: 5000 });
  });

  test("a value typed off the ladder is kept and marked off the system", async () => {
    await s.page.focus('.dz [data-f="gap"] input');
    await s.page.keyboard.type("25");
    await s.press("Enter");
    await waitOps(1);
    const [op] = await ops();
    assert.deepEqual(op.props.gap, { value: "25px", off: true });
    await s.page.waitForFunction(() => document.querySelector('.dz [data-f="gap"]')?.classList.contains("is-off"), null, { timeout: 5000 });
    await s.page.focus("#canvas");
    await s.press("Mod+z");
    await waitOps(0);
    await s.page.waitForFunction(() => document.querySelector('.dz [data-f="gap"] input')?.value === "grid/gap", null, { timeout: 5000 });
  });

  test("a multi-selection shows «Mixed» where the elements differ and edits them all with one op", async () => {
    await s.clickIn(HOME, ".hero__title");
    await s.clickIn(HOME, ".hero__label", { index: 0, modifiers: ["Shift"] });
    await s.waitSelection((x) => x.length === 2);
    await s.waitPanel(/2 elements/, { tab: "design" });
    assert.equal((await field("font-size")).placeholder, "Mixed");
    await s.page.focus('.dz [data-f="font-size"] input');
    await s.page.keyboard.type("type/h2");
    await s.press("Enter");
    await waitOps(1);
    const [op] = await ops();
    assert.equal(op.targets, 2);
    assert.deepEqual(op.props["font-size"], { value: "var(--type-h2)", token: "type/h2" });
    await s.page.waitForFunction(() => document.querySelector('.dz [data-f="font-size"] input')?.value === "type/h2", null, { timeout: 5000 });
    await s.page.focus("#canvas");
    await s.press("Mod+z");
    await waitOps(0);
  });

  test("the panel keeps its keys: Tab moves between fields, Enter opens the palette, Esc closes it", async () => {
    await s.clickIn(HOME, ".hero__label", { index: 1 });
    await s.waitSelection((x) => x.length === 1 && x[0].text === "About");
    await s.waitPanel(/hero › label/, { tab: "design" });
    await s.page.focus('.dz [data-f="color"] .dz-cbtn');
    await s.press("Tab");
    assert.equal(await s.page.evaluate(() => document.activeElement.closest("[data-f]")?.dataset.f), "background-color");
    assert.equal((await s.selection()).length, 1, "Tab did not move the selection");
    const colour = () => s.inFrame(HOME, (doc) => doc.defaultView.getComputedStyle(doc.querySelectorAll(".hero__label")[1]).color);
    const was = await colour();
    await s.press("Shift+Tab", "Enter");
    await s.page.waitForSelector(".dz-pop .dz-sw");
    await s.press("ArrowRight");
    assert.notEqual(await colour(), was, "moving onto a swatch previews it in the frames");
    await s.press("Escape");
    assert.equal(await s.page.evaluate(() => !!document.querySelector(".dz-pop")), false);
    assert.equal(await colour(), was, "Esc takes the preview back");
    assert.equal((await s.selection())[0].text, "About", "Esc closed the palette, not the selection");
    assert.equal((await ops()).length, 0, "looking is not editing");
    assert.deepEqual(s.errors, []);
  });

  test("on the components page the tab edits the component's rule: one component op, every .btn follows; back on the board it is the selection again", async () => {
    await s.clickIn(HOME, ".hero__label", { index: 0 });
    await s.waitPanel(/hero › label/, { tab: "design" });
    await s.page.click('#view-tabs button[data-id="components"]');
    await s.page.waitForFunction(() => window.__studio.app.components?.data(), null, { timeout: 30000 });
    await s.page.fill(".cv__search", "btn");
    await s.page.keyboard.press("Enter");
    await s.waitPanel(/Component[\s\S]*\.btn[\s\S]*components\/btn\.css:\d+/i, { tab: "design" });
    await s.page.waitForFunction(() => document.querySelector('.dz [data-f="font-size"] input')?.value === "type/control", null, { timeout: 30000 });
    const sizes = () => s.page.evaluate(() => window.__studio.board.live().flatMap((f) => { const d = f.doc(); return d ? [...d.querySelectorAll(".btn")].map((el) => d.defaultView.getComputedStyle(el).fontSize) : []; }));
    const was = await sizes();
    assert.ok(was.length >= 1, "buttons on the board");
    await s.page.focus('.dz [data-f="font-size"] input');
    await s.press("ArrowUp");
    await waitOps(1);
    const [op] = await s.page.evaluate(() => window.__studio.proto.ops.map((o) => ({ scope: o.scope, rule: o.rule, label: o.label, props: o.props })));
    assert.equal(op.scope, "component");
    assert.equal(op.rule.selector, ".btn");
    assert.match(op.rule.file, /components\/btn\.css$/);
    assert.match(op.label, /^\.btn: .+ → type\/\S+ \(component\)$/);
    await s.page.waitForFunction((was) => { const now = window.__studio.board.live().flatMap((f) => { const d = f.doc(); return d ? [...d.querySelectorAll(".btn")].map((el) => d.defaultView.getComputedStyle(el).fontSize) : []; }); return now.length && now.every((x, i) => x !== was[i]); }, was, { timeout: 10000 });
    assert.deepEqual(s.changed(), [], "the site's code is untouched");
    await s.page.click('#view-tabs button[data-id="board"]');
    await s.waitPanel(/hero › label/, { tab: "design" });
    assert.doesNotMatch(await s.panelText("design"), /^component/im);
    await s.page.focus("#canvas");
    await s.press("Mod+z");
    await waitOps(0);
    await s.page.waitForFunction((was) => { const now = window.__studio.board.live().flatMap((f) => { const d = f.doc(); return d ? [...d.querySelectorAll(".btn")].map((el) => d.defaultView.getComputedStyle(el).fontSize) : []; }); return now.length && now.every((x, i) => x === was[i]); }, was, { timeout: 10000 })
      .catch(async () => assert.fail(`undone: ${JSON.stringify(await sizes())} vs ${JSON.stringify(was)}; ops ${await s.page.evaluate(() => window.__studio.proto.ops.length)}`));
    assert.deepEqual(s.errors, []);
  });
});
