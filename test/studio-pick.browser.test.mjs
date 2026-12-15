// The picker (studio/app/pick.js; CONTRACTS.md §14; comments 32, 34) on a card shaped like qq's: the name's link
// stretched over the card by its ::after, a row over the picture that lets clicks through, a badge over the link, an
// icon drawn with <use>. Without the pick style the link takes every point (round 2's bug); with it each part is its own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { on, CHROMIUM_ARGS } from "./studio-harness.mjs";

const PICK = readFileSync(new URL("../studio/app/pick.js", import.meta.url), "utf8").replace(/^export\s+/gm, "");
const CARD = `<!doctype html><style>
  body { margin: 0; font: 16px/1.4 sans-serif }
  .card { position: relative; width: 300px; padding: 10px; }
  .card__pic { display: block; width: 280px; height: 200px; background: #eee; }
  .card__top { position: absolute; z-index: 2; inset: 10px 10px auto 10px; height: 40px; pointer-events: none; display: flex; justify-content: flex-end; }
  .card__heart { pointer-events: auto; width: 32px; height: 32px; }
  .card__name a::after { content: ""; position: absolute; inset: 0; z-index: 1; }
  .card__badge { position: absolute; z-index: 3; left: 20px; top: 160px; background: #b190ec; }
  .card__text { margin: 0; }
</style>
<div class="card">
  <div class="card__top"><svg class="card__heart" viewBox="0 0 10 10"><use href="#h"/></svg></div>
  <span class="card__pic"></span>
  <span class="card__badge">Special</span>
  <h3 class="card__name"><a href="#x">Эфиопия Бекеле</a></h3>
  <p class="card__text">Чай с бергамотом</p>
</div>
<svg width="0" height="0"><symbol id="h" viewBox="0 0 10 10"><path d="M1 1h8v8H1z"/></symbol></svg>`;

test("pick: every part of a card with a stretched link is its own; ⌘ picks the deepest; svg parts are their svg", { skip: !on && "set SITE_KIT_BROWSER=1" }, async () => {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: CHROMIUM_ARGS });
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 500 } });
    await page.setContent(CARD);
    await page.addScriptTag({ content: PICK + "\nwindow.pk = { pickAt, pickStyle, pickable };" });
    const at = (x, y, deep = false) => page.evaluate(([x, y, deep]) => { const el = pk.pickAt(document, x, y, { deep }); return el ? (el.className.baseVal ?? el.className) || el.tagName : null; }, [x, y, deep]);
    const plain = (x, y) => page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return (el.className.baseVal ?? el.className) || el.tagName; }, [x, y]);
    // round 2: the stretched link takes the picture, the text and the row
    assert.equal(await plain(100, 120), "A");                             // the link, by its ::after
    assert.equal(await plain(100, 290), "A");
    // now: each is its own
    assert.equal(await at(100, 120), "card__pic");
    assert.equal(await at(100, 290 + 4), "card__text");
    assert.equal(await at(100, 30), "card__top", "a row that lets clicks through is picked");
    assert.equal(await at(290, 30), "card__heart", "the icon is its svg, not its <use>");
    assert.equal(await at(30, 172), "card__badge");
    // deep: under the badge, the picture (the deepest painted there; the badge and the picture are as deep: the topmost)
    assert.equal(await at(30, 172, true), "card__badge");
    assert.equal(await at(100, 120, true), "card__pic");
    // the style is the caller's to keep: pickAt leaves the page as it was
    assert.equal(await page.evaluate(() => !!document.querySelector('style[data-sk-studio="pick"]')), false);
    await page.evaluate(() => pk.pickStyle(document, true));
    assert.equal(await plain(100, 120), "card__pic", "with the edit-mode style on, the page itself hits the picture");
    await page.evaluate(() => pk.pickStyle(document, false));
    assert.equal(await plain(100, 120), "A", "live mode: the page as its CSS says");
  } finally { await browser.close(); }
});
