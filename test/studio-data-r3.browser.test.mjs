// The Data tab (comment 47) in a real Chromium, on the test site: the data files as tables with their true sources;
// a selected card marks its row and a click on a row selects its card; a cell edited is a prototype change every card
// follows at once; «Make it real» writes that one value into the file and the change leaves the prototype.
//   SITE_KIT_BROWSER=1 node --test test/studio-data-r3.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { on, openStudio } from "./studio-harness.mjs";

const skip = !on && "set SITE_KIT_BROWSER=1";
const HOME = { page: "", w: 1440 };

describe("the Data tab", { skip }, () => {
  let s, original;
  before(async () => {
    s = await openStudio();
    original = readFileSync(join(s.root, "src/data/items.json"), "utf8");
    await s.page.click('#left-tabs [data-id="data"]');
    await s.page.waitForFunction(() => window.__studio.app.data?.table(), null, { timeout: 15000 });
  }, { timeout: 90000 });
  after(async () => { await s?.close(); });
  const names = () => s.page.evaluate(() => window.__studio.board.live().filter((f) => f.page === "").map((f) => [...f.doc().querySelectorAll(".card__link")].map((a) => a.textContent.trim())));

  test("the data files as tables, with their sources; the panel widens while the tab is shown", async () => {
    const r = await s.page.evaluate(() => ({ tables: window.__studio.app.data.tables(), t: window.__studio.app.data.table(), w: document.querySelector("#left").getBoundingClientRect().width, src: document.querySelector(".dt-src")?.innerText }));
    assert.ok(r.tables.includes("src/data/items.json#/items") && r.tables.includes("src/data/site.json#/nav"), r.tables.join(", "));
    assert.ok(r.w >= 500, `the panel at ${r.w}px`);
    await s.page.evaluate(() => window.__studio.app.data.open("src/data/items.json#/items"));
    const t = await s.page.evaluate(() => window.__studio.app.data.table());
    assert.equal(t.key, "slug");
    assert.deepEqual(t.columns.slice(0, 3).map((c) => c.name), ["slug", "name", "note"]);
    assert.match(await s.page.innerText(".dt-src"), /Source src\/data\/items\.json/);
    const shown = await s.page.evaluate(() => window.__studio.app.data.rowsShown());
    assert.deepEqual(shown[0].slice(0, 2), ["kenya-kisii", "Kenya Kisii"]);
  });

  test("a selected card marks its row; a click on a row selects its card", async () => {
    await s.clickIn(HOME, ".card__link", { index: 2 });
    await s.page.waitForFunction(() => window.__studio.app.data.selected().join() === "slug=brazil-santa-maria", null, { timeout: 5000 });
    assert.equal(await s.page.locator(".dt-grid tbody tr.sel").count(), 1);
    await s.page.click('.dt-grid tbody tr[data-i="3"] td[data-c="price"]');
    await s.waitSelection((x) => x.length === 1 && x[0].ik === "slug=colombia-alta");
  });

  test("with nothing selected, a row selects its card in the frame most in view", async () => {
    for (const w of [1440, 390]) {
      await s.page.evaluate((w) => { const st = window.__studio; st.app.sel.clear(); const f = st.board.live().find((x) => x.page === "" && x.w === w); st.board.zoomToFrames([f]); }, w);
      await s.page.waitForTimeout(300);
      await s.page.click('.dt-grid tbody tr[data-i="2"] td[data-c="price"]');
      await s.page.waitForFunction(() => window.__studio.app.sel.items.length === 1, null, { timeout: 5000 });
      assert.equal(await s.page.evaluate(() => window.__studio.app.sel.items[0].frame.w), w, `the card of the ${w} frame, the one in view`);
    }
    await s.page.evaluate(() => window.__studio.app.sel.clear());
  });

  test("a cell edited: every card follows at once; «Make it real» writes only that value into the file", async () => {
    const before = await names();
    assert.ok(before.every((n) => n.includes("Kenya Kisii")));
    await s.page.evaluate(() => window.__studio.app.data.edit(0, "name"));
    await s.page.waitForSelector(".dt-in:focus");
    await s.page.keyboard.press("Control+a");
    await s.page.keyboard.type("Kenya Kisii AA");
    await s.page.keyboard.press("Enter");
    await s.page.waitForFunction(() => window.__studio.proto.ops.length === 1, null, { timeout: 5000 });
    const op = await s.page.evaluate(() => window.__studio.proto.ops[0]);
    assert.deepEqual([op.kind, op.file, op.ik, op.field, op.from, op.value], ["data", "src/data/items.json", "slug=kenya-kisii", "name", "Kenya Kisii", "Kenya Kisii AA"]);
    await s.page.waitForFunction(() => window.__studio.board.live().filter((f) => f.page === "").every((f) => [...f.doc().querySelectorAll(".card__link")].some((a) => a.textContent.trim() === "Kenya Kisii AA")), null, { timeout: 5000 });
    assert.equal(readFileSync(join(s.root, "src/data/items.json"), "utf8"), original, "the file untouched until it is made real");
    assert.match(await s.page.innerText('.dt-grid tr[data-i="0"] td[data-c="name"]'), /Kenya Kisii AA/);
    // the plan says the studio writes it; then it is written
    const plan = await s.page.evaluate(async () => (await fetch(window.__studio.app.route + "api/real/plan")).json());
    assert.deepEqual(plan.items.map((i) => [i.group, i.writes]), [["data", "studio"]]);
    // through the dialog, as Tim does it: it says what the studio writes (a data cell, not a token) and then writes it
    const answers = [];
    s.page.on("response", async (res) => { if (/\/api\/real\/start$/.test(res.url())) answers.push(await res.json().catch(() => null)); });
    await s.page.evaluate(() => window.__studio.app.real.open());
    await s.page.waitForSelector(".rdialog .ritem input");
    assert.match(await s.page.innerText(".rdialog .rsplit"), /Written now by the studio 1 data cell, into items\.json \(only those cells\): one step/);
    await s.page.click('.rdialog [data-act="go"]');
    await s.page.waitForFunction(() => window.__studio.app.real.state().stage === "done", null, { timeout: 15000 });
    assert.match(await s.page.innerText(".rdialog .rsteps"), /Written by the studio: 1 data cell in items\.json[\s\S]*Made real: 1 data cell/);
    const r = answers[0];
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.data.removed, [op.id]);
    assert.equal(r.request, null, "nothing for Claude");
    await s.page.evaluate(() => window.__studio.app.real.close());
    assert.equal(readFileSync(join(s.root, "src/data/items.json"), "utf8"), original.replace('"name": "Kenya Kisii"', '"name": "Kenya Kisii AA"'), "one value written, the rest of the file as it was");
    await s.page.waitForFunction(() => window.__studio.proto.ops.length === 0, null, { timeout: 5000 });
    assert.deepEqual(s.errors, []);
  });
});
