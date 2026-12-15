// A data op finds its old value in a typeset page (independent review's demo 8: qq's cards did not follow a renamed
// coffee): the typesetter writes «Q-⁠Optimistic» with a word joiner and names with no-break spaces, so the page's text
// is not the data's text letter for letter.
//   SITE_KIT_BROWSER=1 node --test test/studio-data-typeset.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { on } from "./studio-harness.mjs";

test("a data op replaces its value through the typesetter's word joiners, soft hyphens and no-break spaces", { skip: !on && "set SITE_KIT_BROWSER=1" }, async () => {
  const { chromium } = await import("playwright");
  const b = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ["--no-sandbox"] });
  try {
    const p = await b.newPage();
    await p.setContent(`<title>Q-⁠Optimistic — QQ</title>
      <article data-sk-item="src/data/products.json#/products/0" data-sk-ik="slug=q-optimistic"><a class="card__link">Q-⁠Optimistic</a><img alt="Q-⁠Optimistic"></article>
      <p id="whole">Бразилия Санта Мария</p><p id="other">Optimistic</p>`);
    const src = readFileSync(new URL("../studio/app/applier-data.js", import.meta.url), "utf8").replace(/^export /gm, "");
    await p.addScriptTag({ content: src + "\nwindow.applyData = applyData;" });
    const r = await p.evaluate(() => {
      const undo = window.applyData(document, [
        { kind: "data", file: "src/data/products.json", ik: "slug=q-optimistic", ptr: "/products/0", field: "name", from: "Q-Optimistic", value: "Q-Optimistic Plus" },
        { kind: "data", file: "src/data/products.json", ik: "slug=brazil", field: "name", from: "Бразилия Санта Мария", value: "Бразилия" },
      ]);
      const now = { link: document.querySelector(".card__link").textContent, alt: document.querySelector("img").alt, title: document.title, whole: document.getElementById("whole").textContent, other: document.getElementById("other").textContent };
      undo();
      return { now, back: document.querySelector(".card__link").textContent };
    });
    assert.deepEqual(r.now, { link: "Q-Optimistic Plus", alt: "Q-Optimistic Plus", title: "Q-Optimistic Plus — QQ", whole: "Бразилия", other: "Optimistic" });
    assert.equal(r.back, "Q-⁠Optimistic", "undo puts the typeset text back");
  } finally { await b.close(); }
});
