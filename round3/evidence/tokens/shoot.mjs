// The pixel proof of qq's tokens PR (comment 51): every page of the adapter (21 pages and the 404) at each of its nine
// screens, shot from a built dist/ served as GitHub Pages serves it, so a dist/ before and a dist/ after can be
// compared pixel by pixel (compare.mjs).
//
//   node shoot.mjs --dist <qq>/dist --site <qq> --out <dir> [--port 5331] [--pages "",catalog/] [--sizes 390x844,…] [--reduce]
//   (--reduce: with «reduce motion», where motion.css sets every time to 0s)
//
// What makes two runs of one dist/ the same, so that a difference is the CSS's:
//   - one fixed clock (Playwright's page.clock), so the countdown shows one time and GSAP's intro (requestAnimationFrame
//     on that clock) is run to its end before the picture;
//   - the page scrolled to its foot and back once (cards rise into place, lazy pictures load), then the clock run on;
//   - CSS animations and transitions finished (`animations: "disabled"`), the caret hidden;
//   - the hero's video hidden (it plays on its own clock); there is no WebGL here (no GPU: the curl is off);
//   - the fonts and every picture loaded.
// Each page is shot whole (full page, deviceScaleFactor 1: a full page at 3× passes Chromium's 16384px limit) and
// its first screen at the size's own pixel ratio.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { join, extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const DIST = resolve(arg("dist", "dist")), SITE = resolve(arg("site", ".")), OUT = resolve(arg("out", "shots")), PORT = +arg("port", 5331);
const cfg = (await import(pathToFileURL(join(SITE, "site-kit.config.mjs")).href)).default;
let pages = cfg.checks.pages;
if (process.argv.includes("--pages")) { const want = arg("pages").split(","); pages = pages.filter((p) => want.includes(p.path)); }
let sizes = cfg.checks.sizes;
if (process.argv.includes("--sizes")) { const want = arg("sizes").split(","); sizes = sizes.filter((z) => want.includes(`${z.w}x${z.h}`)); }

const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif", ".woff2": "font/woff2", ".mp4": "video/mp4", ".webm": "video/webm", ".ico": "image/x-icon", ".txt": "text/plain", ".xml": "application/xml", ".webmanifest": "application/manifest+json" };
const NOT_FOUND = "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><title>404</title><body style=\"font:16px system-ui;margin:40px\"><h1>404</h1><p>There isn't a GitHub Pages site here.</p></body></html>";
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let f = join(DIST, p);
  if (existsSync(f) && statSync(f).isDirectory()) f = join(f, "index.html");
  if (!f.startsWith(DIST) || !existsSync(f)) { res.writeHead(404, { "content-type": "text/html; charset=utf-8" }); return res.end(NOT_FOUND); }
  res.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream", "cache-control": "no-store" });
  res.end(readFileSync(f));
});
await new Promise((ok) => server.listen(PORT, "127.0.0.1", ok));
const base = `http://127.0.0.1:${PORT}/`;

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--hide-scrollbars", "--font-render-hinting=none"] });
const FIXED = new Date("2026-12-15T09:30:00+03:00");
const STYLE = "video{visibility:hidden!important}*{caret-color:transparent!important}";
const LOG = process.argv.includes("--log");
const T0 = Date.now(), step = (m) => { if (process.argv.includes("--trace")) console.log(Date.now() - T0, m); };
// the computed values the pictures cannot show (layers, weights, faces, shapes, timings) of every element and its
// ::before and ::after, in document order: a second proof that the tokens hold the same values
const PROPS = ["z-index", "font-weight", "font-family", "border-top-left-radius", "border-bottom-right-radius", "aspect-ratio", "stroke-width", "opacity", "transition-duration", "transition-timing-function", "transition-delay", "animation-duration", "animation-timing-function", "animation-name", "font-size", "line-height", "letter-spacing"];
const STYLES = (PROPS) => { const out = []; let i = 0; for (const el of document.querySelectorAll("body *")) { i++; for (const pe of [null, "::before", "::after"]) { const cs = getComputedStyle(el, pe); if (pe && cs.content === "none") continue; out.push([i, el.tagName.toLowerCase() + (pe || ""), ...PROPS.map((p) => cs.getPropertyValue(p))]); } } return { props: PROPS, rows: out }; };
mkdirSync(OUT, { recursive: true });
const index = [];
const t0 = Date.now();
for (const z of sizes) {
  for (const dpr of [...new Set([1, z.dpr || 1])]) {
    const ctx = await browser.newContext({ viewport: { width: z.w, height: z.h }, deviceScaleFactor: dpr, hasTouch: !!z.touch, isMobile: false, reducedMotion: process.argv.includes("--reduce") ? "reduce" : "no-preference", bypassCSP: true, locale: "ru-RU", timezoneId: "Europe/Moscow" });
    for (const pg of pages) {
      const page = await ctx.newPage();
      const t1 = Date.now();
      await page.clock.install({ time: FIXED }); step("installed");
      const res = await page.goto(base + pg.path, { waitUntil: "load", timeout: 60000 });
      await page.clock.pauseAt(new Date(FIXED.getTime() + 30000));                 // any load takes less: one instant for every page
      await page.addStyleTag({ content: STYLE }); step("styled");
      await page.evaluate(() => document.fonts.ready);
      // the page top to bottom and back (reveals, lazy pictures), the clock run on after each step
      const height = await page.evaluate(() => document.documentElement.scrollHeight); step("height " + height);
      for (let y = 0; y < height; y += Math.round(z.h * 0.8)) { await page.evaluate((v) => window.scrollTo(0, v), y); await page.clock.runFor(300); }
      await page.evaluate(() => window.scrollTo(0, 0)); await page.clock.runFor(6000); step("scrolled");
      // every picture that is going to load (one inside something hidden may never: two seconds at most)
      // (the page's own timers are on the paused clock: the two seconds are counted here)
      await Promise.race([page.evaluate(() => Promise.all([...document.images].filter((i) => i.getClientRects().length).map((i) => (i.complete ? i.decode().catch(() => {}) : new Promise((ok) => { i.onload = i.onerror = ok; })))).then(() => document.fonts.ready).then(() => true)), new Promise((ok) => setTimeout(ok, 2000))]);
      await page.clock.runFor(1000); step("loaded");
      const name = `${pg.path.replace(/\/$/, "").replace(/\//g, "_") || "home"}--${z.w}x${z.h}`;
      const shots = [];
      if (dpr === 1) {
        await page.screenshot({ path: join(OUT, name + "--full.png"), fullPage: true, animations: "disabled", caret: "hide", timeout: 60000 }); shots.push("full");
        writeFileSync(join(OUT, name + "--styles.json"), JSON.stringify(await page.evaluate(STYLES, PROPS)));
      }
      if (dpr === (z.dpr || 1)) { await page.screenshot({ path: join(OUT, name + `--top@${dpr}x.png`), animations: "disabled", caret: "hide" }); shots.push(`top@${dpr}x`); }
      index.push({ page: pg.path, size: `${z.w}x${z.h}`, dpr, status: res?.status(), height, shots, ms: Date.now() - t1 });
      if (LOG) console.log(name, dpr + "x", Date.now() - t1, "ms");
      await page.close();
    }
    await ctx.close();
  }
}
await browser.close(); server.close();
writeFileSync(join(OUT, "index.json"), JSON.stringify({ dist: DIST, at: new Date().toISOString(), ms: Date.now() - t0, shots: index }, null, 1));
console.log(`${index.length} page loads, ${index.reduce((s, x) => s + x.shots.length, 0)} pictures in ${Math.round((Date.now() - t0) / 1000)} s → ${OUT}`);
