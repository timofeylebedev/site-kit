// The studio's components page in a browser, on the test site (test/fixtures/studio-site: .btn with --light and a
// :hover, .card): open the view, pick btn, change its padding through its declarations (a component op), and every
// instance of both kinds in the view and every .btn on the board follows, while the site's code stays as it was.
import { test } from "node:test";
import assert from "node:assert/strict";
import { on, openStudio } from "./studio-harness.mjs";

const PAD = "11px 37px";

test("components page: btn picked, its padding changed once, every instance in the view and on the board follows", { skip: !on && "set SITE_KIT_BROWSER=1", timeout: 180000 }, async () => {
  const s = await openStudio();
  const { page } = s;
  try {
    await page.click('#view-tabs button[data-id="components"]');
    await page.waitForFunction(() => window.__studio.app.components?.data(), null, { timeout: 30000 });
    const list = await page.evaluate(() => window.__studio.app.components.data().components.map((c) => c.name));
    assert.ok(list.includes("btn") && list.includes("card"), `btn and card are found: ${list.join(", ")}`);

    await page.fill(".cv__search", "btn");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector(".cv__main h2")?.textContent === "btn", null, { timeout: 10000 });
    // both kinds have live instances (the plain button and --light), and none of the ones in view is left loading
    await page.waitForFunction(() => {
      const c = window.__studio.app.components.cells();
      const live = (k) => c.some((x) => x.state === "live" && x.classes.join(" ") === k);
      return live("btn") && live("btn btn--light") && !c.some((x) => x.state === "loading");
    }, null, { timeout: 60000, polling: 200 });

    // the view targets .btn's own rule, and its declarations are read from a live instance
    const target = await page.evaluate(() => window.__studio.app.components.target());
    assert.equal(target.rule.selector, ".btn");
    assert.match(target.rule.file, /components\/btn\.css$/);
    await page.waitForSelector('.cv__decls input[data-prop="padding"]', { timeout: 10000 });

    const instances = () => page.evaluate(() => window.__studio.app.components.cells().filter((c) => c.state === "live" && c.inst?.isConnected)
      .map((c) => ({ kind: c.classes.join(" "), w: c.w, pad: getComputedStyle(c.inst).padding, box: c.box && Math.round(c.box.w) })));
    const board = () => page.evaluate(() => window.__studio.board.live().flatMap((f) => {
      const d = f.doc(); return d ? [...d.querySelectorAll(".btn")].map((el) => ({ frame: `${f.page}@${f.w}`, pad: d.defaultView.getComputedStyle(el).padding })) : [];
    }));
    const before = await instances(), boardBefore = await board();
    assert.ok(before.length >= 2 && boardBefore.length >= 1, `instances live (${before.length}) and buttons on the board (${boardBefore.length})`);
    assert.ok(before.every((x) => x.pad !== PAD) && boardBefore.every((x) => x.pad !== PAD));

    // the change: typed into .btn's padding and kept with Enter
    const input = page.locator('.cv__decls input[data-prop="padding"]');
    await input.fill(PAD);
    await input.press("Enter");
    await page.waitForFunction((pad) => window.__studio.app.proto.ops.some((o) => o.kind === "style" && o.scope === "component" && o.rule.selector === ".btn" && o.props.padding?.value === pad), PAD, { timeout: 10000 });
    const ops = await page.evaluate(() => window.__studio.app.proto.ops.map((o) => ({ kind: o.kind, scope: o.scope, selector: o.rule?.selector, file: o.rule?.file })));
    assert.equal(ops.length, 1, JSON.stringify(ops));
    assert.match(ops[0].file, /components\/btn\.css$/);

    // every instance of both kinds in the view, and every .btn on the board, has the new padding
    await page.waitForFunction((pad) => {
      const c = window.__studio.app.components.cells().filter((x) => x.state === "live" && x.inst?.isConnected);
      const b = window.__studio.board.live().flatMap((f) => { const d = f.doc(); return d ? [...d.querySelectorAll(".btn")].map((el) => d.defaultView.getComputedStyle(el).padding) : []; });
      return c.length && c.every((x) => getComputedStyle(x.inst).padding === pad) && b.length && b.every((p) => p === pad);
    }, PAD, { timeout: 10000, polling: 100 }).catch(() => {});
    const after = await instances(), boardAfter = await board();
    for (const kind of ["btn", "btn btn--light"]) assert.ok(after.some((x) => x.kind === kind), `a live ${kind} after the change`);
    assert.deepEqual(after.filter((x) => x.pad !== PAD), [], "every instance in the view follows");
    assert.deepEqual(boardAfter.filter((x) => x.pad !== PAD), [], "every .btn on the board follows");
    assert.ok(boardAfter.length >= boardBefore.length);
    // clipped again to the new size: a box measured after the change is wider than before (37px a side)
    const wider = after.filter((a) => { const b = before.find((x) => x.kind === a.kind && x.w === a.w); return b && a.box > b.box; });
    assert.ok(wider.length >= 1, `instances clipped anew: ${JSON.stringify(after)} vs ${JSON.stringify(before)}`);

    // the prototype only: the site's code is untouched
    assert.deepEqual(s.changed(), []);
    assert.deepEqual(s.errors, []);
  } finally { await s.close(); }
});
