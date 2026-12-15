// Round 3's components in a real Chromium, on the test site: the components on top of the layers, with folders and
// All (12, 14); a click shows the main component; «Go to main component» (⌥⌘M, 22) from a selected instance; a row
// drags onto the canvas as an asset (§13); and a component's set drawn by the site at a width, for the canvas's set
// frames (13, 38).
//   SITE_KIT_BROWSER=1 node --test test/studio-components-r3.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { on, openStudio } from "./studio-harness.mjs";

const skip = !on && "set SITE_KIT_BROWSER=1";
const HOME = { page: "", w: 1440 };

describe("round 3's components", { skip }, () => {
  let s;
  before(async () => {
    s = await openStudio();
    if (await s.page.isVisible('#left-tabs [data-id="layers"]')) await s.page.click('#left-tabs [data-id="layers"]');
    await s.page.waitForSelector(".lc-row", { timeout: 30000 });
  }, { timeout: 90000 });
  after(async () => { await s?.close(); });

  test("the components sit on top of the layers, in folders with All (12, 14); the line between them is dragged", async () => {
    const r = await s.page.evaluate(() => {
      const comps = document.querySelector(".ly-comps").getBoundingClientRect(), tree = document.querySelector(".ly-scroll").getBoundingClientRect();
      return { above: comps.bottom <= tree.top + 1, folders: window.__studio.app.componentsList.folders(), rows: window.__studio.app.componentsList.rows() };
    });
    assert.ok(r.above, "the components above the tree");
    assert.equal(r.folders[0].name, "All");
    assert.ok(r.folders.length >= 2, `folders: ${JSON.stringify(r.folders)}`);
    assert.ok(r.rows.includes("btn") && r.rows.includes("card"), r.rows.join(", "));
    // drag the line down 60px: the components grow, the tree shrinks
    const g = await s.page.locator(".ly-grip").boundingBox();
    const h0 = await s.page.evaluate(() => document.querySelector(".ly-comps").getBoundingClientRect().height);
    await s.page.mouse.move(g.x + 40, g.y + 2); await s.page.mouse.down();
    await s.page.mouse.move(g.x + 40, g.y + 32, { steps: 4 }); await s.page.mouse.move(g.x + 40, g.y + 62, { steps: 4 }); await s.page.mouse.up();
    const h1 = await s.page.evaluate(() => document.querySelector(".ly-comps").getBoundingClientRect().height);
    assert.ok(Math.abs(h1 - h0 - 60) <= 2, `${h0} → ${h1}`);
    // a folder shows only its own
    const other = r.folders.find((f) => f.id !== "all");
    await s.page.click(".lc-folder");
    await s.page.click(`.ctl-pop [role=option]:has-text("${other.name}")`);
    await s.page.waitForFunction((n) => document.querySelectorAll(".lc-row").length === n, other.n);
    await s.page.click(".lc-folder");
    await s.page.click('.ctl-pop [role=option]:has-text("All")');
  });

  test("a click shows the main component; ⌥⌘M on a selected instance does too (22)", async () => {
    await s.page.click('.lc-row[data-name="card"]');
    await s.page.waitForFunction(() => document.body.dataset.view === "components" && window.__studio.app.components.data() && document.querySelector(".cv__head h2")?.textContent === "card", null, { timeout: 15000 });
    await s.page.click('#view-tabs [data-id="board"]');
    await s.clickIn(HOME, ".btn", { index: 0 });
    await s.waitSelection((x) => x[0]?.classes.includes("btn"));
    await s.press("Alt+Meta+m");
    await s.page.waitForFunction(() => document.body.dataset.view === "components" && document.querySelector(".cv__head h2")?.textContent === "btn", null, { timeout: 15000 });
    assert.equal(await s.page.evaluate(() => window.__studio.app.componentsList.picked()), "btn");
    assert.equal(await s.page.getAttribute('.lc-row[data-name="btn"]', "aria-selected"), "true");
    await s.page.click('#view-tabs [data-id="board"]');
  });

  test("a row drags as an asset: application/x-sk-asset with the instance's HTML and its page (§13)", async () => {
    const asset = await s.page.evaluate(() => {
      const row = document.querySelector('.lc-row[data-name="btn"]');
      const dt = new DataTransfer();
      row.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
      return JSON.parse(dt.getData("application/x-sk-asset"));
    });
    assert.equal(asset.kind, "component"); assert.equal(asset.id, "btn"); assert.equal(asset.name, "btn");
    assert.match(asset.html, /^<a[^>]+class="[^"]*\bbtn\b/);
    assert.equal(typeof asset.page, "string");
  });

  test("a component's set drawn by the site at a width, for a set frame on the canvas (13, 38)", async () => {
    const r = await s.page.evaluate(async () => {
      const list = window.__studio.app.components.sets();
      const box = document.createElement("div"); box.style.cssText = "position:fixed;left:0;top:0;width:800px;height:600px;opacity:0;pointer-events:none"; document.body.appendChild(box);
      const out = window.__studio.app.components.renderSet(box, "btn", { w: 800, h: 600 });
      await out.ready;
      const d = box.querySelector("iframe").contentDocument;
      const cells = [...d.querySelectorAll("[data-sk-cell]")].map((c) => c.getAttribute("data-sk-cell"));
      const hover = d.querySelector('[data-sk-cell$="|hover"] .btn');
      const bg = hover && d.defaultView.getComputedStyle(hover).backgroundColor;
      const plain = d.defaultView.getComputedStyle(d.querySelector('[data-sk-cell$="|"] .btn')).backgroundColor;
      const iw = box.querySelector("iframe").getBoundingClientRect().width;
      out.destroy(); box.remove();
      return { ids: list.map((x) => x.id), folder: list.find((x) => x.id === "btn")?.folder, cells, bg, plain, iw, h: out.height };
    });
    assert.ok(r.ids.includes("btn") && r.ids.includes("card"));
    assert.ok(r.folder, "a set names its folder");
    assert.ok(r.cells.some((c) => c.endsWith("|hover")), `a hover cell: ${r.cells.join(", ")}`);
    assert.notEqual(r.bg, r.plain, "the hover cell shows the site's own hover");
    assert.equal(r.iw, 800, "at the width asked");
    assert.ok(r.h > 0);
    assert.deepEqual(s.errors, []);
  });
});
