// The hover check (studio/hovercheck.mjs) where the page moves by itself, as qq's home does: the test site's about page
// has tiles that rise once they are well in view (qq's reel: the wheel check scrolls them in, and they rise after the
// screen was measured) and a cell that turns a new layer in every 1.5 s (qq's wall). The check must judge the studio
// on the page as it is when the mouse is there: no failure from a stale point, and none hidden either.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { on, makeSite, serveSite, launchBrowser } from "./studio-harness.mjs";
import { loadConfig } from "../lib/config.mjs";
import { hovercheck } from "../studio/hovercheck.mjs";

describe("the hover check on a page that moves by itself", { skip: !on && "set SITE_KIT_BROWSER=1" }, () => {
  let site, dev, browser;
  before(async () => { site = makeSite(); dev = await serveSite(site); browser = await launchBrowser(site); }, { timeout: 90000 });
  after(async () => { await browser?.close(); await dev?.close(); site?.cleanup(); });

  test("the about page at 844×390 (where the rise met the old check's real mouse) and 390×844: no failure", async () => {
    const cfg = await loadConfig(site.root);
    const lines = [];
    const r = await hovercheck(cfg, { url: dev.url, pages: ["about/"], sizes: [{ w: 844, h: 390 }, { w: 390, h: 844 }], browser, log: (l) => lines.push(l) });
    const fails = r.results.flatMap((x) => x.fails.map((f) => `${x.w}×${x.h} ${f.kind}: ${f.el} → ${f.got}`));
    assert.deepEqual(fails, [], lines.join("\n"));
    for (const x of r.results) {
      assert.ok(x.mouse.tried > 10, `${x.w}×${x.h}: the real mouse tried (${x.mouse.tried})`);
      assert.ok(x.wheel.tried > 5, `${x.w}×${x.h}: the outline after a scroll tried (${x.wheel.tried})`);
    }
    // the tiles rose on the way: the page did move under the check
    const risen = await (async () => { const ctx = await browser.newContext({ viewport: { width: 844, height: 390 } }); const p = await ctx.newPage(); await p.goto(new URL("about/", dev.url).href); const n0 = await p.evaluate(() => document.querySelectorAll(".tile--wait").length); await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await p.waitForFunction(() => document.querySelectorAll(".tile--wait").length < 14, null, { timeout: 5000 }); await ctx.close(); return n0; })();
    assert.ok(risen > 0, "tiles wait below until they are in view");
  });
});
