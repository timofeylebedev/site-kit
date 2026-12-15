// The Tokens page, round 3, in Chromium on the studio's test site with a system laid over it
// (test/studio-tokens-r3-site.mjs): comment 16 (no side panels), 44 (the chart with a strip of live frames that
// follows a drag), 50 (motion: curves drawn, played and dragged; an entrance played in the frames), 51 (the rest of
// the system: faces, weights, layers, shapes, steps, conditions; each value into the prototype, refused with the
// build's reason) and the page's three fixes (the dock's screen kept, labels from the site's own value, specimens
// from the page's text).
//   SITE_KIT_BROWSER=1 node --test test/studio-tokens-r3.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { openStudio } from "./studio-harness.mjs";
import { systemSite } from "./studio-tokens-r3-site.mjs";

const on = process.env.SITE_KIT_BROWSER === "1";
const SHOTS = process.env.SK_SHOTS || null;                                // evidence pictures for the report, when named
// the prototype's file: where the adapter puts it (the fixture keeps round 2's design/prototype), else the studio's folder
const ops = (root) => { for (const d of ["design/prototype", "design/studio"]) { const p = join(root, d, "prototype.json"); if (existsSync(p)) return JSON.parse(readFileSync(p, "utf8")).ops; } return []; };
const until = async (fn, ms = 20000) => { const t0 = Date.now(); while (!(await fn())) { if (Date.now() - t0 > ms) throw new Error("timed out: " + fn); await new Promise((ok) => setTimeout(ok, 80)); } };

async function open(viewport = { width: 1600, height: 1000 }) {
  const site = systemSite();
  execFileSync(process.execPath, ["build/tokens.mjs"], { cwd: site.root });
  const s = await openStudio({ site, viewport });
  // the evidence pictures at dpr 2, as on a Retina screen (the harness's context is dpr 1)
  if (SHOTS) { const cdp = await s.context.newCDPSession(s.page); await cdp.send("Emulation.setDeviceMetricsOverride", { width: viewport.width, height: viewport.height, deviceScaleFactor: 2, mobile: false }); }
  return s;
}
/** a value read in one of the strip's frames: fn(doc) in the frame of that width */
const inStrip = (page, w, fn, arg) => page.evaluate(([w, src, arg]) => {
  const fr = [...document.querySelectorAll("#tk-strip iframe")].find((f) => f.style.width === w + "px");
  if (!fr || !fr.contentDocument?.body) return null;
  return (0, eval)("(" + src + ")")(fr.contentDocument, arg);
}, [w, fn.toString(), arg ?? null]);
const stripReady = (page, n) => page.waitForFunction((n) => { const l = [...document.querySelectorAll("#tk-strip iframe")]; return l.length === n && l.every((f) => f.contentDocument?.readyState === "complete" && f.contentDocument.querySelector("main, body > *")); }, n, { timeout: 30000 });
const shot = async (page, name, sel = ".tk") => { if (SHOTS) await page.locator(sel).first().screenshot({ path: join(SHOTS, name + ".png") }); };

test("Tokens, round 3: the page alone (16), the dock's screen kept, the strip follows a drag on the chart (44), labels and specimens", { skip: !on && "set SITE_KIT_BROWSER=1", timeout: 240000 }, async () => {
  const s = await open();
  const { page } = s;
  try {
    // the dock's screen before the page opens: the page must not move it (fix 1)
    await page.evaluate(() => window.__studio.dock.setScreen(768, 1024));
    await page.click('#view-tabs button[data-id="tokens"]');
    await page.waitForSelector('.tk-row[data-role="type/h2"]', { timeout: 20000 });
    assert.deepEqual(await page.evaluate(() => ({ ...window.__studio.dock.screen })), { w: 768, h: 1024 }, "opening Tokens leaves the «any screen» frames where they were");
    assert.equal((await page.textContent("#tk-screen")).trim(), "768 × 1024 ▾");

    // 16: no left or right panel; the page takes the width
    const geo = await page.evaluate(() => ({ left: document.getElementById("left").getBoundingClientRect().width, side: document.getElementById("side").getBoundingClientRect().width, page: document.querySelector(".tk").getBoundingClientRect().width, vw: innerWidth, vis: getComputedStyle(document.getElementById("side")).visibility }));
    assert.equal(geo.left, 0); assert.equal(geo.side, 0); assert.equal(geo.vis, "hidden");
    assert.ok(geo.page >= geo.vw - 2, `the page is ${geo.page} of ${geo.vw}`);
    // and back on the board they are there again
    await page.click('#view-tabs button[data-id="board"]');
    assert.ok(await page.evaluate(() => document.getElementById("side").getBoundingClientRect().width > 100));
    await page.click('#view-tabs button[data-id="tokens"]');

    // 44: the strip, one frame per screen, the page's own
    await stripReady(page, 3);
    const h2At = (w) => inStrip(page, w, (doc) => parseFloat(doc.defaultView.getComputedStyle(doc.querySelector(".list__title")).fontSize));
    const before = [await h2At(390), await h2At(1440)];
    // drag type/h2's wide end up on the chart: every frame follows while the pointer moves, before the release
    await page.evaluate(() => { const b = document.querySelector('.dk-tabs [data-tab="type"]'); b?.click(); });
    const hd = page.locator('#tk-chart .hd[data-h="type/h2|1"]');
    await hd.scrollIntoViewIfNeeded();
    const box = await hd.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    // up until the wide end has moved a few ladder steps (40 → 44 or more), short of the hero's ×1.125
    let during = before;
    for (let i = 1; i <= 60 && during[1] < before[1] + 3; i++) { await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - i * 2); await page.waitForTimeout(40); during = [await h2At(390), await h2At(1440)]; }
    await shot(page, "44-chart-and-strip-while-dragging", ".tk-sec#tk-type");
    assert.ok(during[1] > before[1] + 1, `the 1440 frame follows the drag: ${before[1]} → ${during[1]}`);
    // each frame its own value at its own width: the 390 one moves only by its share of the line
    assert.ok(during[0] - before[0] < (during[1] - before[1]) / 4, `the 390 frame moves less: ${before[0]} → ${during[0]}`);
    await page.mouse.up();
    await until(() => ops(s.root).length === 1);
    const op = ops(s.root)[0];
    assert.equal(op.token.name, "type/h2");
    // fix 2: the label's «from» is the site's own value, also when the token is set again
    assert.match(op.label, /^type\/h2: 24–40 → 24–\d+$/);
    const row = '.tk-row[data-role="type/h2"]';
    await page.fill(`${row} input[data-end="1"]`, "48");
    await page.press(`${row} input[data-end="1"]`, "Enter");
    await until(() => ops(s.root).length === 1 && ops(s.root)[0].token.px[1] === 48);
    assert.equal(ops(s.root)[0].label, "type/h2: 24–40 → 24–48", "set again: from the site's 24–40, not the prototype's earlier value");
    // the range: changed here, the chart drawn again with it (51)
    await page.fill('input[data-range="from"]', "360");
    await page.press('input[data-range="from"]', "Enter");
    await until(() => ops(s.root).some((o) => o.token.kind === "range"));
    assert.match(ops(s.root).find((o) => o.token.kind === "range").label, /^range 320–1440, height 360–920 → 360–1440/);
    await page.waitForFunction(() => /360/.test(document.querySelector("#tk-height-rule").textContent), null, { timeout: 10000 });
    await page.waitForFunction(() => document.querySelector('#tk-chart input[data-f="w0"]').value === "360", null, { timeout: 10000 });   // the chart's own range follows

    // fix 3: the body role's specimen is the page's text, not the navbar's words
    await page.waitForFunction(() => document.querySelector('.tk-row[data-role="type/body"] [data-o="spec"]').title, null, { timeout: 15000 });
    const spec = await page.textContent('.tk-row[data-role="type/body"] [data-o="spec"]');
    const nav = await inStrip(page, 1440, (doc) => doc.querySelector("nav").textContent.replace(/\s+/g, " ").trim());
    assert.ok(!nav.startsWith(spec.slice(0, 8)), `the specimen «${spec}» is not the navbar's «${nav}»`);
    assert.ok(spec.split(" ").length >= 3, `a specimen with words: «${spec}»`);
    assert.deepEqual(s.errors, []);
  } finally { await s.close(); }
});

test("Tokens, round 3: the rest of the system (51) and motion (50), each value into the prototype or refused", { skip: !on && "set SITE_KIT_BROWSER=1", timeout: 240000 }, async () => {
  const s = await open();
  const { page } = s;
  try {
    await page.click('#view-tabs button[data-id="tokens"]');
    await page.waitForSelector('.tk-sys[data-name="--z-badge"]', { timeout: 20000 });
    await stripReady(page, 3);
    // every section the reader feeds is there; nothing for kinds it does not list
    for (const id of ["tk-faces", "tk-motion", "tk-effects", "tk-steps", "tk-layers", "tk-shapes"]) assert.equal(await page.isVisible("#" + id), true, id);
    assert.equal(await page.isHidden("#tk-other"), true);
    // the site's @font-face rules copied into the studio's page for the specimens, in a sheet of their own: the
    // section «Faces and weights» keeps its rows (it once shared the sheet's id and was overwritten by its text)
    await page.waitForFunction(() => /Fixture Face/.test(document.getElementById("tk-face-files")?.textContent || ""), null, { timeout: 20000 });
    assert.equal(await page.evaluate(() => document.getElementById("tk-faces").tagName), "SECTION");
    assert.ok(await page.isVisible('#tk-faces .tk-sys[data-name="--weight-bold"] [data-o="val"]'), "the weights' rows are still there");
    // faces and weights drawn in themselves
    assert.match(await page.getAttribute('.tk-sys[data-name="--sans"] .tk-face', "style"), /system-ui/);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.tk-sys[data-name="--weight-bold"] .tk-weight')).fontWeight), "700");
    // layers stacked in their order, the highest first
    assert.deepEqual(await page.$$eval('.tk-sys-group[data-group="layers"] .tk-sys', (l) => l.map((r) => r.dataset.name)), ["--z-badge", "--z-top", "--z-base"]);
    await shot(page, "51-layers", "#tk-layers"); await shot(page, "51-shapes", "#tk-shapes"); await shot(page, "51-type-faces-weights", "#tk-faces");

    // a layer: typed, refused with the build's reason, then kept and on the page
    const z = '.tk-sys[data-name="--z-badge"] [data-o="val"]';
    await page.fill(z, "high"); await page.press(z, "Enter");
    await page.waitForSelector('.tk-sys[data-name="--z-badge"] .tk-refused:not([hidden])', { timeout: 20000 });
    assert.match(await page.textContent('.tk-sys[data-name="--z-badge"] .tk-refused'), /--z-badge: high is not a number/);
    assert.deepEqual(ops(s.root), []);
    await page.focus(z); await page.keyboard.press("Escape");
    await page.waitForSelector('.tk-sys[data-name="--z-badge"] .tk-refused', { state: "hidden" });
    await page.fill(z, "3"); await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowUp");
    assert.equal(await page.inputValue(z), "5", "↑ steps a number");
    // while typed: in the strip's frames before it is kept
    assert.equal(await inStrip(page, 1440, (doc) => doc.documentElement.style.getPropertyValue("--z-badge")), "5");
    await page.press(z, "Enter");
    await until(() => ops(s.root).length === 1);
    assert.deepEqual(ops(s.root)[0].token, { kind: "value", name: "--z-badge", value: "5" });
    assert.equal(ops(s.root)[0].label, "--z-badge: 3 → 5");
    await page.waitForSelector('.tk-sys[data-name="--z-badge"] .tk-moved', { timeout: 20000 });
    // kept: the frames take it from the prototype (the board's and the strip's)
    await until(async () => (await inStrip(page, 1440, (doc) => { const b = doc.querySelector(".card__badge"); return b && doc.defaultView.getComputedStyle(b).zIndex; })) === "5");
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-group="layers"] .tk-card:last-child')).zIndex), "3", "the stack drawn again");

    // a step: every container query of its width moves in the strip's frames while it is typed; Esc puts it back
    const cols = (w) => inStrip(page, w, (doc) => doc.defaultView.getComputedStyle(doc.querySelector(".list__grid")).gridTemplateColumns.split(" ").length);
    const was = await cols(1440);
    const m = '.tk-sys[data-name="--L"] [data-o="val"]';
    await page.fill(m, "200rem");
    await until(async () => (await cols(1440)) < was);
    await shot(page, "51-breakpoints", "#tk-steps");
    await page.focus(m); await page.keyboard.press("Escape");
    await until(async () => (await cols(1440)) === was);

    // a condition forced in the frames: on in the narrow one, off in the wide one, then back to Auto
    await page.evaluate(() => window.__studio.app.tokensView.strip().page("about/"));
    await stripReady(page, 3);
    const outline = (w) => inStrip(page, w, (doc) => doc.defaultView.getComputedStyle(doc.querySelector(".about")).outlineStyle);
    assert.deepEqual([await outline(390), await outline(1440)], ["none", "solid"]);
    await page.click('.tk-sys[data-name="--wide"] [data-cond="on"]');
    await until(async () => (await outline(390)) === "solid");
    await shot(page, "51-conditions", "#tk-steps");
    await page.click('.tk-sys[data-name="--wide"] [data-cond="off"]');
    await until(async () => (await outline(1440)) === "none" && (await outline(390)) === "none");
    await page.click('.tk-sys[data-name="--wide"] [data-cond="auto"]');
    await until(async () => (await outline(390)) === "none" && (await outline(1440)) === "solid");

    // 50: an easing drawn as its curve and played; its handle dragged into the prototype
    const ease = '.tk-sys[data-name="--ease-out"]';
    assert.match(await page.getAttribute(`${ease} .line`, "d"), /^M12,108 C/);
    await page.click(`${ease} [data-play="curve"]`);
    await page.waitForFunction((sel) => document.querySelector(sel).dataset.playing === "1", ease);
    await page.waitForTimeout(200);
    await shot(page, "50-motion-curve-playing", "#tk-motion");
    await page.waitForFunction((sel) => !document.querySelector(sel).dataset.playing && document.querySelector(sel).dataset.progress === "1", ease, { timeout: 5000 });
    const hb = await page.locator(`${ease} .hd[data-hd="1"]`).boundingBox();
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2 + 10, hb.y + hb.height / 2, { steps: 4 }); await page.mouse.up();
    await until(() => ops(s.root).some((o) => o.token.name === "--ease-out"));
    assert.match(ops(s.root).find((o) => o.token.name === "--ease-out").token.value, /^cubic-bezier\(0\.16, 1, 0\.\d+, 1\)$/);
    // a duration played for as long as it says
    const dur = '.tk-sys[data-name="--t-out"]';
    const t0 = Date.now();
    await page.click(`${dur} [data-play="duration"]`);
    await page.waitForFunction((sel) => document.querySelector(sel).dataset.progress === "1" && !document.querySelector(sel).dataset.playing, dur, { timeout: 5000 });
    assert.ok(Date.now() - t0 >= 400, "0.45s played");
    // the entrance: its numbers played by the page's own function in the frames, with the values shown
    await page.fill('.tk-sys[data-name="block.duration"] [data-o="val"]', "0.9");
    await page.evaluate(() => { for (const f of document.querySelectorAll("#tk-strip iframe")) f.contentWindow.sfIntro = { play: (x) => { f.contentWindow.__played = x; } }; });
    await page.evaluate(() => window.__studio.app.tokensView.strip().page(""));
    await stripReady(page, 3);
    await page.evaluate(() => { for (const f of document.querySelectorAll("#tk-strip iframe")) f.contentWindow.sfIntro = { play: (x) => { f.contentWindow.__played = x; } }; });
    await page.click('[data-play-group="intro"]');
    const played = await page.evaluate(() => [...document.querySelectorAll("#tk-strip iframe")].map((f) => f.contentWindow.__played));
    assert.equal(played.length, 3);
    assert.deepEqual(played[0], { block: { at: 0.1, duration: 0.9, lift: 24, curve: [0.16, 1, 0.3, 1] } });
    await shot(page, "50-effects-and-entrance", "#tk-motion");

    // 50, effects: a fade drawn from its curve, an opacity, a ring shown as it is (read from a stylesheet: no field)
    const fade = '.tk-sys[data-name="fade.card"]';
    const drawn = await page.getAttribute(`${fade} .tk-fade`, "style");
    assert.match(drawn, /linear-gradient\(to bottom, rgb\(45 47 51 \/ 0\) 0%/);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.tk-sys[data-name="dim"] .tk-opacity i')).opacity), "0.6");
    assert.match(await page.getAttribute('.tk-sys[data-name=".btn:focus-visible"] .tk-ring', "style"), /inset 0 0 0 2px/);
    assert.equal(await page.isVisible('.tk-sys[data-name=".btn:focus-visible"] [data-o="val"]'), false, "a ring from a stylesheet is shown, not edited");
    // a curve typed: its stops drawn into the variable the build writes from it, in every frame of the strip, before it is kept
    await page.evaluate(() => window.__studio.app.tokensView.strip().page(""));
    await stripReady(page, 3);
    const fadeVar = (w) => inStrip(page, w, (doc) => doc.documentElement.style.getPropertyValue("--fade-card"));
    const site = await fadeVar(1440);
    await page.fill(`${fade} [data-o="val"]`, "0.1, 0, 0.9, 1");
    await until(async () => { const v = await fadeVar(1440); return v !== site && /^rgb\(45 47 51 \/ 0\) 0%, .* 100%$/.test(v || ""); });
    assert.equal(await fadeVar(390), await fadeVar(1440), "the same stops in every frame");
    const redrawn = await page.getAttribute(`${fade} .tk-fade`, "style");
    assert.match(redrawn, /linear-gradient\(.*12\.5%.*100%\)/);
    assert.notEqual(redrawn, drawn, "the row's gradient drawn again from the typed curve");
    await shot(page, "50-fades", "#tk-effects");
    await page.press(`${fade} [data-o="val"]`, "Enter");
    await until(() => ops(s.root).some((o) => o.token.name === "fade.card"));
    assert.deepEqual(ops(s.root).find((o) => o.token.name === "fade.card").token, { kind: "value", name: "fade.card", value: "0.1, 0, 0.9, 1" });
    assert.deepEqual(s.changed().filter((f) => !f.startsWith("design/studio")), [], "the site's own files are never written");
    assert.deepEqual(s.errors, []);
  } finally { await s.close(); }
});

test("Tokens, round 3: a step op moves the board's frames (the page has its width written in): 43rem → 40rem, and back when it goes", { skip: !on && "set SITE_KIT_BROWSER=1", timeout: 240000 }, async () => {
  const s = await open();
  const { page } = s;
  try {
    const any = "scrub::any";                                              // the «any screen» frame of the home page
    const live = () => page.waitForFunction(() => { const f = window.__studio.board.byId("scrub::any"), d = f && f.doc(); return d && d.readyState === "complete" && d.querySelector(".list__grid"); }, null, { timeout: 30000 });
    // null while the frame is between two documents (a screen change or a payload reloads it): the caller waits again
    const colRem = () => s.inFrame(any, (doc) => { const g = doc.querySelector(".list__grid"), c = g?.closest(".col"); if (!c || !doc.defaultView) return null; const cs = doc.defaultView.getComputedStyle(c); return (c.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) / 16; }).catch(() => null);
    const cols = () => s.inFrame(any, (doc) => { const g = doc.querySelector(".list__grid"); return g && doc.defaultView ? doc.defaultView.getComputedStyle(g).gridTemplateColumns.split(" ").length : null; }).catch(() => null);
    // the screen at which the column (the container) is `rem` wide: found by measuring, the gutter is fluid
    const screenFor = async (rem) => {
      let w = Math.round(rem * 16 + 60);
      for (let i = 0; i < 6; i++) {
        await page.evaluate((w) => window.__studio.dock.setScreen(w, 900), w);
        await live();
        await page.waitForFunction((w) => { const f = window.__studio.board.byId("scrub::any"); return f && f.doc()?.documentElement?.clientWidth === w; }, w, { timeout: 10000 });
        let got = null; for (let k = 0; k < 50 && got == null; k++) { got = await colRem(); if (got == null) await page.waitForTimeout(100); }
        if (Math.abs(got - rem) < 0.25) return w;
        w = Math.round(w + (rem - got) * 16 * 1.05);
      }
      throw new Error(`no screen with a ${rem}rem column`);
    };
    await live();
    const w41 = await screenFor(41), w39 = await screenFor(39);
    const at = async (w) => { await page.evaluate((w) => window.__studio.dock.setScreen(w, 900), w); await page.waitForFunction((w) => window.__studio.board.byId("scrub::any")?.doc()?.documentElement?.clientWidth === w, w, { timeout: 10000 }); let n = null; for (let k = 0; k < 50 && n == null; k++) { n = await cols(); if (n == null) await page.waitForTimeout(100); } return n; };
    assert.equal(await at(w41), 1, "below M (43rem): one column at 41rem");
    assert.equal(await at(w39), 1);

    // M at 40rem in the prototype: the frame's container rules of 43rem now read 40rem
    const res = await page.evaluate(() => window.__studio.proto.edit([{ kind: "style", scope: "token", token: { kind: "step", name: "M", value: "40rem" }, label: "--M: 43rem → 40rem" }], { label: "--M: 43rem → 40rem" }));
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual(ops(s.root).map((o) => o.token), [{ kind: "step", name: "M", value: "40rem" }]);
    assert.deepEqual(await page.evaluate(() => window.__studio.proto.tokens.media), { "--M": { from: "(width >= 43rem)", to: "(width >= 40rem)" } });
    await page.evaluate((w) => window.__studio.dock.setScreen(w, 900), w41);
    await until(async () => (await cols()) === 2);
    assert.equal(await at(w39), 1, "still one column at 39rem: the step moved to 40rem, not further");
    assert.equal(await at(w41), 2, "two columns at 41rem");
    // the wide step is untouched: 58rem still three columns only from 58rem
    assert.equal(await at(1440), 3);
    // a reload of the frame (its stylesheets anew) takes the moved step again from the page's payload
    await page.evaluate(() => window.__studio.board.byId("scrub::any").doc().defaultView.location.reload());
    await at(w41); await live();
    await until(async () => (await cols()) === 2);

    // the op taken away: the frame's rules back as they were
    await page.evaluate(() => window.__studio.proto.remove(window.__studio.proto.ops.map((o) => o.id), { label: "take M back" }));
    await until(async () => (await cols()) === 1);
    assert.equal(await at(w39), 1);
    assert.equal(await s.inFrame(any, (doc) => [...doc.styleSheets].some((sh) => { try { return [...sh.cssRules].some((r) => /40rem/.test(r.cssText)); } catch { return false; } })), false, "no rule of 40rem is left");
    assert.deepEqual(s.changed().filter((f) => !f.startsWith("design/studio") && !f.startsWith("design/prototype")), [], "the site's own files are never written");
    assert.deepEqual(s.errors, []);
  } finally { await s.close(); }
});
