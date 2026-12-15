// Demo 6: the Tokens page on qq (comments 44, 50, 51), shot at deviceScaleFactor 2. The studio must be running.
//   PLAYWRIGHT_CHROMIUM=… node demo.mjs --url http://localhost:5338/ --out <dir>
// It leaves no op behind: every op it adds is taken away at the end, and it fails if one is left.
import { chromium } from "playwright";
import { join } from "node:path";
import { mkdirSync } from "node:fs";

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const URL = arg("url", "http://localhost:5338/").replace(/\/?$/, "/"), OUT = arg("out", ".");
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const shot = (name, sel) => (sel ? page.locator(sel).first().screenshot({ path: join(OUT, name + ".png") }) : page.screenshot({ path: join(OUT, name + ".png") }));
// a section taller than the window: the window made as tall as it for the picture (the page scrolls in its own box,
// so a picture of a part out of view would be blank), then the window as it was
const tall = async (name, sel) => {
  const h = await page.locator(sel).first().evaluate((e) => e.getBoundingClientRect().height);
  await page.setViewportSize({ width: 1600, height: Math.max(1000, Math.ceil(h) + 800) });
  await page.locator(sel).first().evaluate((e) => e.scrollIntoView({ block: "end" }));
  await page.waitForTimeout(400);
  await shot(name, sel);
  await page.setViewportSize({ width: 1600, height: 1000 });
};
const stripReady = () => page.waitForFunction(() => { const l = [...document.querySelectorAll("#tk-strip iframe")]; return l.length > 0 && l.every((f) => f.contentDocument?.readyState === "complete" && f.contentDocument.querySelector("main, body > *")); }, null, { timeout: 60000 });
const opsNow = () => page.evaluate(() => window.__studio.proto.ops.length);
try {
  await page.goto(URL + "__studio/");
  await page.waitForFunction(() => window.__studio && window.__studio.board, null, { timeout: 60000 });
  const before = await opsNow();
  if (before) throw new Error(`the prototype already holds ${before} op(s): start from an empty one`);
  // the board's pictures of sleeping frames need the Chromium build of the site's own Playwright, which this machine
  // lacks: its error toast would lie over the strip, so toasts are hidden in these pictures (nothing else is)
  await page.addStyleTag({ content: ".toast { display: none !important; }" });
  await page.click('#view-tabs button[data-id="tokens"]');
  await page.waitForSelector(".tk-sys", { timeout: 60000 });
  await page.evaluate(() => window.__studio.app.tokensView.strip().page("catalog/"));
  await stripReady(); await page.waitForTimeout(1500);

  // 1. the system's groups: the page's sections, the strip of live frames above them
  await shot("01-tokens-page");
  await shot("02-strip-catalog", ".tk-strip, #tk-strip");
  for (const id of ["tk-faces", "tk-layers", "tk-shapes", "tk-steps", "tk-motion", "tk-effects"]) await tall("03-group-" + id.slice(3), "#" + id);

  // 2. a value: the bold weight typed as 500, in every frame while typed, then kept in the prototype with Enter
  const w = '.tk-sys[data-name="--weight-bold"] [data-o="val"]';
  await page.locator(w).scrollIntoViewIfNeeded();
  await page.fill(w, "500");
  await page.waitForTimeout(800);
  await shot("04-value-weight-bold-500-strip", "#tk-strip");
  await page.press(w, "Enter");
  await page.waitForFunction(() => window.__studio.proto.ops.some((o) => o.token?.name === "--weight-bold"), null, { timeout: 60000 });
  await page.waitForSelector('.tk-sys[data-name="--weight-bold"] .tk-moved', { timeout: 60000 });
  await tall("05-value-kept", "#tk-faces");

  // 3. a step: M from 43rem to 50rem while typed — the 768 frame's column (about 44rem) drops below it
  const m = '.tk-sys[data-name="--M"] [data-o="val"]';
  await page.locator(m).scrollIntoViewIfNeeded();
  await shot("06-step-before-strip", "#tk-strip");
  await page.fill(m, "50rem");
  await page.waitForTimeout(800);
  await shot("07-step-M-50rem-strip", "#tk-strip");
  await tall("08-steps-ruler", "#tk-steps");
  await page.focus(m); await page.keyboard.press("Escape");

  // 4. the fade curves
  await tall("09-fades", "#tk-effects");

  // 5. the hero's entrance replayed in the frames from design/intro.json (qqIntro.play), a few frames of it
  await page.evaluate(() => window.__studio.app.tokensView.strip().page(""));
  await stripReady(); await page.waitForTimeout(3000);
  const play = page.locator('[data-play-group="intro"]');
  await play.scrollIntoViewIfNeeded();
  await play.click();
  for (const [i, ms] of [[0, 0], [1, 250], [2, 600], [3, 1200], [4, 2600]].map(([i, ms], k, a) => [i, ms - (k ? a[k - 1][1] : 0)])) { await page.waitForTimeout(ms); await shot(`10-intro-${i}`, "#tk-strip"); }
  await tall("11-intro-settings", "#tk-motion");

  // undo: every op this demo added
  await page.evaluate(() => window.__studio.proto.remove(window.__studio.proto.ops.map((o) => o.id), { label: "demo 6: back" }));
  const left = await opsNow();
  if (left) throw new Error(`${left} op(s) left`);
  console.log(JSON.stringify({ ok: true, opsLeft: left, errors }));
} finally { await browser.close(); }
