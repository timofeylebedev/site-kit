// Where the things that run on their own clock are drawn, per picture of shoot.mjs: the footer's flame is an animated
// SVG (SMIL) in an <img>, which keeps its own time (Playwright's page clock does not reach it), so two runs of one
// build differ inside its box (compare.mjs --mask). Measured on one build: its box in the full page (dpr 1) and in
// the first screen (at the size's own pixel ratio), as shoot.mjs names its pictures.
//
//   node boxes.mjs --dist <qq>/dist --site <qq> --out boxes.json [--port 5336] [--selector ".footer__mark img"]
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, writeFileSync } from "node:fs";
import { join, extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const DIST = resolve(arg("dist", "dist")), SITE = resolve(arg("site", ".")), OUT = resolve(arg("out", "boxes.json")), PORT = +arg("port", 5336), SEL = arg("selector", ".footer__mark img");
const cfg = (await import(pathToFileURL(join(SITE, "site-kit.config.mjs")).href)).default;
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".webp": "image/webp", ".avif": "image/avif", ".woff2": "font/woff2", ".json": "application/json" };
const server = createServer((req, res) => {
  let f = join(DIST, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (existsSync(f) && statSync(f).isDirectory()) f = join(f, "index.html");
  if (!f.startsWith(DIST) || !existsSync(f)) { res.writeHead(404, { "content-type": "text/html" }); return res.end("<!doctype html><title>404</title><h1>404</h1>"); }
  res.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream" }); res.end(readFileSync(f));
});
await new Promise((ok) => server.listen(PORT, "127.0.0.1", ok));
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--hide-scrollbars", "--font-render-hinting=none"] });
const out = {};
for (const z of cfg.checks.sizes) {
  const ctx = await browser.newContext({ viewport: { width: z.w, height: z.h }, hasTouch: !!z.touch, reducedMotion: "no-preference", bypassCSP: true, locale: "ru-RU", timezoneId: "Europe/Moscow" });
  for (const pg of cfg.checks.pages) {
    const page = await ctx.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/${pg.path}`, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    const r = await page.evaluate((sel) => { window.scrollTo(0, 0); return [...document.querySelectorAll(sel)].map((e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }); }, SEL);
    const name = `${pg.path.replace(/\/$/, "").replace(/\//g, "_") || "home"}--${z.w}x${z.h}`, dpr = z.dpr || 1;
    const grow = (b, k) => [Math.floor(b[0] * k) - 1, Math.floor(b[1] * k) - 1, Math.ceil(b[2] * k) + 1, Math.ceil(b[3] * k) + 1];
    out[name + "--full.png"] = r.map((b) => grow(b, 1));
    out[name + `--top@${dpr}x.png`] = r.map((b) => grow(b, dpr));
    await page.close();
  }
  await ctx.close();
}
await browser.close(); server.close();
writeFileSync(OUT, JSON.stringify({ selector: SEL, dist: DIST, boxes: out }, null, 1));
console.log(`${Object.keys(out).length} pictures, ${SEL} → ${OUT}`);
