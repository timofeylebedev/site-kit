// Pictures of the site's frames, taken in a headless Chromium: the snapshots of frames that sleep on the board, the
// pictures of a selected element in every frame of a board («Send to Claude»), and `site-kit studio shoot`. A page in
// a browser cannot paint an iframe into a picture, so this runs on the server. Playwright comes from the site's own
// node_modules (a peer dependency); without it the studio still works, with placeholders for sleeping frames.
//
// One browser, launched on first use; at most two pages at a time (AGENTS.md: keep at most two browser contexts).
import { createRequire } from "node:module";
import { join } from "node:path";

// no updater or background requests: a headless browser for pictures has nothing to fetch but the site
const GL = ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--hide-scrollbars", "--disable-component-update", "--disable-background-networking", "--no-pings", "--disable-domain-reliability"];

export function createShooter(cfg, { baseUrl = () => null, log = () => {}, max = 2 } = {}) {
  let browser = null, launching = null, why = null, busy = 0, lastError = null;
  const waiting = [];
  const cache = new Map();                                                 // "<page>|<w>x<h>|<gen>" → jpeg
  const launch = async () => {
    if (browser) return browser;
    if (launching) return launching;
    launching = (async () => {
      let pw;
      try { pw = createRequire(join(cfg.root, "package.json"))("playwright"); }
      catch { why = "Playwright is not installed in the site (npm install -D playwright)"; return null; }
      try { browser = await pw.chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: GL }); }
      catch (e) { why = `Chromium did not start: ${String(e.message).split("\n")[0]} (npx playwright install chromium)`; return null; }
      return browser;
    })();
    const b = await launching; launching = null; return b;
  };
  const slot = () => new Promise((ok) => { if (busy < max) { busy++; ok(); } else waiting.push(ok); });
  const free = () => { const next = waiting.shift(); if (next) next(); else busy--; };
  const urlOf = (base, page, query = "") => {
    const q = cfg.studio?.query != null ? cfg.studio.query : cfg.checks?.query || "";
    const u = new URL(page + q, base);
    for (const [k, v] of new URLSearchParams(query)) u.searchParams.set(k, v);   // the caller's own (?sk-proto-skip=…)
    return u.href;
  };

  /** open a page at w × h and run fn(page); null when there is no browser or no server */
  async function withPage(path, w, h, fn, { dpr = 1, base, query } = {}) {
    const b = await launch();
    const root = base || baseUrl();
    if (!b || !root) { if (!root) why = why || "the dev server's address is not known yet"; return null; }
    await slot();
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, reducedMotion: "reduce" });
    try {
      const page = await ctx.newPage();
      await page.goto(urlOf(root, path, query), { waitUntil: "load", timeout: 60000 });
      await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
      await page.waitForTimeout(250);
      return await fn(page);
    } catch (e) { lastError = String(e.message).split("\n")[0]; log(`shooter: ${path || "/"} ${w}×${h}: ${lastError}`); return null; }
    finally { await ctx.close().catch(() => {}); free(); }
  }

  return {
    why: () => why,
    lastError: () => lastError,
    /** the first screen of a frame, half size, as JPEG (cached by the server's generation of the look) */
    async snap(path, w, h, gen) {
      const key = `${path}|${w}x${h}|${gen}`;
      if (cache.has(key)) return cache.get(key);
      const p = withPage(path, w, h, (page) => page.screenshot({ type: "jpeg", quality: 72, scale: "device" }), { dpr: 0.5 });
      cache.set(key, p);
      const out = await p;
      if (!out) cache.delete(key);
      for (const k of cache.keys()) if (k.startsWith(`${path}|${w}x${h}|`) && k !== key) cache.delete(k);
      return out;
    },
    /** a picture of the first element matching `selector` at w × h (PNG), with a margin around it; or of the screen */
    async element(path, w, h, selector, { dpr = 1, base, pad = 16 } = {}) {
      return withPage(path, w, h, async (page) => {
        if (!selector) return { png: await page.screenshot({ type: "png" }), found: null };
        const el = await page.$(selector);
        if (!el) return { png: null, found: false };
        await el.scrollIntoViewIfNeeded().catch(() => {});
        await page.waitForTimeout(150);
        const box = await el.boundingBox();
        if (!box || box.width < 1 || box.height < 1) return { png: null, found: "hidden" };
        const font = await el.evaluate((n) => { const fs = parseFloat(getComputedStyle(n).fontSize); return Math.round(fs * 10) / 10 + "px"; }).catch(() => null);
        // every element of the kind on the page, not only the first: how many are shown, how many take more than a line
        const all = await page.$$eval(selector, (els) => {
          let shown = 0, multi = 0, most = 0;
          for (const n of els) {
            const r = n.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
            shown++;
            const cs = getComputedStyle(n), lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
            const lines = Math.max(1, Math.round(r.height / lh));
            if (lines > 1) multi++; most = Math.max(most, lines);
          }
          return { count: els.length, shown, multi, most };
        }).catch(() => null);
        const clip = { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: Math.min(w, box.width + 2 * pad), height: Math.min(h * 3, box.height + 2 * pad) };
        clip.width = Math.min(clip.width, w - clip.x); clip.height = Math.max(1, clip.height);
        return { png: await page.screenshot({ type: "png", clip, captureBeyondViewport: true }), found: true, box, font, all };
      }, { dpr, base });
    },
    /** the first screen of a frame at its device pixel ratio (PNG) */
    async screen(path, w, h, { dpr = 1, base, full = false } = {}) {
      return withPage(path, w, h, (page) => page.screenshot({ type: "png", fullPage: full }), { dpr, base });
    },
    /** open a page at w × h (with `query` added to its address) and run fn(page) on it; null when it cannot */
    withPage,
    /** run a script (its text: a function body's value) in a page of the dev server at w × h, and return its value */
    async evaluate(path, w, h, script, { base } = {}) {
      return withPage(path, w, h, (page) => page.evaluate(script), { base });
    },
    async close() { const b = browser; browser = null; if (b) await b.close().catch(() => {}); },
  };
}
