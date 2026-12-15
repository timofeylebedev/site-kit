// Toasts (studio/app/state.js): round 2's error toasts stayed until closed. Now every toast goes by itself: an error
// after 8–30 s (20 s with a command to copy), never while the pointer is on it, and its time starts again when the
// pointer leaves. Time is Playwright's clock, so the test takes a second.
//   SITE_KIT_BROWSER=1 node --test test/studio-toast.browser.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { on, CHROMIUM_ARGS } from "./studio-harness.mjs";

const STATE = readFileSync(new URL("../studio/app/state.js", import.meta.url), "utf8");

test("toasts: an error goes by itself, but not while the pointer is on it", { skip: !on && "set SITE_KIT_BROWSER=1" }, async () => {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: CHROMIUM_ARGS });
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.clock.install();
    await page.route("http://studio.test/state.js", (r) => r.fulfill({ contentType: "text/javascript", body: STATE }));
    await page.route("http://studio.test/", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><div id="toasts" style="position:fixed;right:0;bottom:0;width:300px"></div><script type="module">import { toast } from "/state.js"; window.toast = toast;</script>` }));
    await page.goto("http://studio.test/");
    await page.waitForFunction(() => typeof window.toast === "function");
    const count = () => page.locator("#toasts .toast").count();

    // an ok toast: 2.6 s
    await page.evaluate(() => toast("Saved"));
    await page.clock.runFor(2700);
    assert.equal(await count(), 0, "an ok toast goes after 2.6 s");

    // a short error: still there at 7 s, gone at 9 s (round 2: there for ever)
    await page.evaluate(() => toast("The check failed", { kind: "err" }));
    await page.clock.runFor(7000);
    assert.equal(await count(), 1, "an error stays long enough to read");
    await page.clock.runFor(3000);
    assert.equal(await count(), 0, "an error goes by itself");

    // an error with a command to copy: 20 s
    await page.evaluate(() => toast("No browser for the pictures", { kind: "err", copy: "npx playwright install chromium" }));
    await page.clock.runFor(15000);
    assert.equal(await count(), 1, "a command to copy keeps it longer");
    await page.clock.runFor(6000);
    assert.equal(await count(), 0);

    // the pointer on it stops the time; leaving starts it again from the beginning
    await page.mouse.move(10, 10);
    await page.evaluate(() => toast("The check failed", { kind: "err" }));
    const box = await page.locator("#toasts .toast").boundingBox();
    await page.mouse.move(box.x + 20, box.y + box.height / 2);
    await page.clock.runFor(60000);
    assert.equal(await count(), 1, "never while the pointer is on it");
    await page.mouse.move(10, 10);
    await page.clock.runFor(7000);
    assert.equal(await count(), 1, "its time starts again when the pointer leaves");
    await page.clock.runFor(3000);
    assert.equal(await count(), 0);
  } finally { await browser.close(); }
});
