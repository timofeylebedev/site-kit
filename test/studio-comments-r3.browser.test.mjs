// Round 3's comments in a real Chromium, on the test site: the panel is a tab on the right (1); C and a click on the
// empty canvas pins a comment to that spot of the canvas page, on a frame's label to the frame (3); a comment
// remembers what was seen, a held state included, and opening it shows that again (37); Claude's answer shows as a
// card beside its pin, in one frame only (§16).
//   SITE_KIT_BROWSER=1 node --test test/studio-comments-r3.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { on, openStudio, KIT } from "./studio-harness.mjs";

const skip = !on && "set SITE_KIT_BROWSER=1";
const HOME = { page: "", w: 1440 };

describe("round 3's comments", { skip }, () => {
  let s;
  const comments = () => (existsSync(join(s.root, "design/comments")) ? readdirSync(join(s.root, "design/comments")).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(s.root, "design/comments", f), "utf8"))) : []);
  const byText = (t) => comments().find((c) => c.thread[0].text === t);
  const cli = (...args) => spawnSync(process.execPath, [join(KIT, "bin/site-kit.mjs"), "studio", ...args], { cwd: s.root, encoding: "utf8", env: { ...process.env, SITE_KIT_ROOT: s.root } });
  const write = async (text) => {
    await s.page.waitForSelector(".ccompose textarea:focus", { timeout: 3000 });
    await s.page.keyboard.type(text);
    await s.page.keyboard.press("Enter");
    await s.page.waitForFunction(() => !document.querySelector(".ccompose"), null, { timeout: 5000 });
    for (let t = 0; t < 50 && !byText(text); t++) await new Promise((r) => setTimeout(r, 60));
    return byText(text);
  };
  before(async () => { s = await openStudio(); }, { timeout: 90000 });
  after(async () => { await s?.close(); });

  test("the Comments panel is a tab of the right panel, shown when C is pressed (1)", async () => {
    assert.equal(await s.page.locator('#side-tabs [data-id="comments"]').count(), 1, "a right tab");
    assert.equal(await s.page.locator('#left-tabs [data-id="comments"]').count(), 0, "not on the left");
    await s.press("c");
    await s.page.waitForFunction(() => document.querySelector('#side-tabs [data-id="comments"]')?.getAttribute("aria-selected") === "true", null, { timeout: 3000 });
    await s.press("Escape");
  });

  test("a click on the empty canvas: a spot of the canvas page, its pin where it was clicked (3)", async () => {
    const pt = await s.page.evaluate(() => {
      const r = document.querySelector("#canvas").getBoundingClientRect();
      for (let y = r.bottom - 30; y > r.top + 30; y -= 20) for (let x = r.right - 30; x > r.left + 30; x -= 20) {
        const el = document.elementFromPoint(x, y);
        if (el && (el.id === "canvas" || el === window.__studio.board.world)) return { x, y };
      }
      return null;
    });
    assert.ok(pt, "an empty spot on the canvas");
    await s.press("c");
    await s.page.mouse.click(pt.x, pt.y);
    const c = await write("A note beside the frames");
    assert.ok(c, "written");
    assert.equal(c.page, "canvas:board");
    assert.equal(c.anchor, null);
    assert.equal(c.where.canvas, "board");
    assert.equal(c.context.mode, "edit");
    const pin = await s.page.waitForFunction((cid) => { const p = window.__studio.board.world.querySelector(`:scope > .cpin.is-canvas[data-id="${cid}"]`); if (!p) return null; const r = p.getBoundingClientRect(); return { left: r.left, bottom: r.bottom }; }, c.id, { timeout: 5000 }).then((h) => h.jsonValue());
    assert.ok(Math.abs(pin.left - pt.x) < 2 && Math.abs(pin.bottom - pt.y) < 2, `the pin's point is the click: ${JSON.stringify(pin)} vs ${JSON.stringify(pt)}`);
    await s.page.waitForFunction(() => /Canvas[\s\S]*A note beside the frames/i.test(document.querySelector(".cpanel")?.innerText || ""), null, { timeout: 5000 })
      .catch(async (e) => { throw new Error(`${e.message}: ${await s.page.evaluate(() => document.querySelector(".cpanel")?.innerText)}`); });
  });

  test("a click on a frame's label: a comment on that frame, its pin follows the frame (3)", async () => {
    const lab = await s.page.evaluate(() => { const f = window.__studio.board.byId("board::1440x900"); const r = f.lab.getBoundingClientRect(); return { x: r.left + 6, y: r.top + r.height / 2 }; });
    await s.press("c");
    await s.page.mouse.click(lab.x, lab.y);
    const c = await write("This frame is too tall");
    assert.ok(c, "written");
    assert.deepEqual([c.page, c.where.object], ["", "board::1440x900"]);
    await s.page.waitForFunction((cid) => window.__studio.board.world.querySelector(`:scope > .cpin[data-id="${cid}"]`), c.id, { timeout: 5000 });
    assert.equal(await s.page.evaluate((cid) => window.__studio.board.frames().filter((f) => f.hl.querySelector(`.cpin[data-id="${cid}"]`)).length, c.id), 0, "not in the frames: on the canvas");
  });

  test("a comment remembers what was seen, a held hover included, and opening it shows that again (37)", async () => {
    await s.clickIn(HOME, ".btn", { index: 0 });
    await s.page.click('#side-tabs [data-id="design"]');
    await s.page.waitForSelector('.dz [data-f="state"] .ctl-select');
    await s.page.click('.dz [data-f="state"] .ctl-select');
    await s.page.click('.ctl-pop [role=option]:has-text("Hover")');
    await s.page.waitForSelector(".dz-staterow.is-held");
    const scroll = await s.inFrame(HOME, (doc) => doc.defaultView.scrollY);
    await s.press("c");
    await s.clickIn(HOME, ".btn", { index: 0 });
    const c = await write("The hover is too strong");
    assert.ok(c, "written");
    assert.equal(c.context.frame, "board::1440x900");
    assert.deepEqual([c.context.w, c.context.h, c.context.mode], [1440, 900, "edit"]);
    assert.equal(c.context.scroll.y, Math.round(scroll));
    assert.ok(c.context.zoom > 0);
    assert.equal(c.context.state?.state, "hover", "the held state");
    assert.ok(c.context.state.anchor.classes.includes("btn"));
    // let go, scroll away, then open it from the panel: the frame scrolled back, the hover held again
    await s.page.click('#side-tabs [data-id="design"]');
    await s.page.click('.dz [data-f="state"] .ctl-select');
    await s.page.click('.ctl-pop [role=option]:has-text("Default")');
    await s.page.waitForFunction(() => !document.querySelector(".dz-staterow.is-held"));
    assert.equal(await s.inFrame(HOME, (doc) => doc.querySelector(".btn").hasAttribute("data-sk-hold")), false);
    await s.page.click('#side-tabs [data-id="comments"]');
    await s.page.click(`.crow[data-id="${c.id}"]`);
    await s.page.waitForSelector(".cthread");
    assert.equal(await s.inFrame(HOME, (doc) => doc.querySelector(".btn").getAttribute("data-sk-hold")), "hover", "held again while its thread is open");
    await s.press("Escape");
    await s.page.waitForFunction(() => !document.querySelector(".cthread"));
    assert.equal(await s.inFrame(HOME, (doc) => doc.querySelector(".btn").hasAttribute("data-sk-hold")), false, "let go with the thread");
  });

  test("Claude's answer shows as a card beside its pin, in one frame only (§16); Tim's reply puts it away", async () => {
    const el = byText("The hover is too strong"), spot = byText("A note beside the frames");
    assert.equal(cli("reply", el.id, "Softened the hover: lavender at 60%.").status, 0);
    assert.equal(cli("reply", spot.id, "Noted.").status, 0);
    await s.page.waitForFunction((cid) => document.querySelectorAll(`.cnote[data-for="${cid}"]`).length === 1, el.id, { timeout: 8000 });
    const where = await s.page.evaluate((cid) => { const n = document.querySelector(`.cnote[data-for="${cid}"]`); const f = window.__studio.board.frames().find((x) => x.hl.contains(n)); const p = f.hl.querySelector(`.cpin[data-id="${cid}"]`); return { frame: f.id, card: n.getBoundingClientRect().left, pin: p.getBoundingClientRect().right, text: n.innerText }; }, el.id);
    assert.equal(where.frame, "board::1440x900", "the frame it was written in");
    assert.ok(where.card >= where.pin, "beside the pin, on its right");
    assert.match(where.text, /Claude[\s\S]*Softened the hover/);
    await s.page.waitForFunction((cid) => window.__studio.board.world.querySelector(`:scope > .cnote[data-for="${cid}"]`), spot.id, { timeout: 8000 });
    // a click on the card opens the thread; Tim's answer is the last word: no card
    await s.page.click(`.cnote[data-for="${el.id}"]`);
    await s.page.waitForSelector(".cthread");
    await s.page.fill(".cthread .cpop__text", "Better");
    await s.page.keyboard.press("Enter");
    await s.press("Escape");
    await s.page.waitForFunction((cid) => !document.querySelector(`.cnote[data-for="${cid}"]`), el.id, { timeout: 5000 });
    assert.deepEqual(s.changed(), []);
    assert.deepEqual(s.errors, []);
  });
});
