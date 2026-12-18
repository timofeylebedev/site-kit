// The harness of the studio's browser tests: a copy of the test site (test/fixtures/studio-site, shaped like qq), its
// own Vite dev server with the studio of the kit under test, the studio open in Playwright's Chromium, and helpers
// that drive it as a person does (a click goes through the board's overlay, keys go to the page).
//
//   import { on, openStudio, makeSite, buildSite } from "./studio-harness.mjs";
//   test("…", { skip: !on && "set SITE_KIT_BROWSER=1" }, async () => {
//     const s = await openStudio();               // a copy of the site, its dev server, the studio, frames live
//     try {
//       await s.clickIn({ page: "", w: 1440 }, ".hero__label");
//       assert.match(await s.panelText(), /hero__label/);
//     } finally { await s.close(); }               // the browser, the server, the copy: all gone
//   });
//
// Every test file gets its own copy of the site in the system's temporary folder (node --test runs files in parallel,
// and a test may write the site's files), with node_modules/site-kit linked to this kit and the kit's own node_modules
// (the site's peer packages: vite, playwright, …) linked beside it. Nothing is written into the fixture itself.
//
// Everything a test knows about the studio's insides (window.__studio, the board, the panel's markup) is here, in
// one place, so a change of the page's shape is fixed once: see STUDIO_SURFACE at the end.
import { cpSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync, rmSync, symlinkSync, realpathSync, lstatSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, relative, sep } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { createServer as netServer } from "node:net";

// the studio lists the person's sites in ~/.site-kit (projects, CONTRACTS.md §20): never the tester's own home
process.env.SITE_KIT_HOME ||= mkdtempSync(join(tmpdir(), "kit-home-"));

export const on = process.env.SITE_KIT_BROWSER === "1";
export const KIT = resolve(import.meta.dirname, "..");
export const FIXTURE = join(KIT, "test/fixtures/studio-site");
export const ROUTE = "/__studio/";
export const CHROMIUM_ARGS = ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"];

/** what the fixture's builds and dev sessions write: never copied, never part of the fingerprint */
const GENERATED = ["node_modules", "dist", ".site-kit", "src/index.html", "src/about"];
/** the site's code: what «the site's code is untouched» means (templates, styles, scripts, data, tokens, builds) */
export const TRACKED = ["src/templates", "src/styles", "src/scripts", "src/data", "build", "design/scale.json", "design/colors.json", "site-kit.config.mjs", "vite.config.js", "package.json"];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── the site ──

/** a fresh copy of the test site, ready to serve: { root, require, cleanup() }. `files` adds or replaces files
 *  ({ "design/prototype/prototype.json": "…" }) before anything runs. */
export function makeSite({ files = {}, keep = !!process.env.SK_KEEP_SITE } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "sk-studio-site-")));   // real: the source map compares paths with it
  cpSync(FIXTURE, root, { recursive: true, filter: (src) => !GENERATED.some((g) => src === join(FIXTURE, g) || src.startsWith(join(FIXTURE, g) + sep)) });
  // node_modules: site-kit is the kit under test; every package the kit itself resolves (CI installs the peers into the
  // kit's node_modules without saving; here it may be a link to a shared folder) is linked beside it
  const nm = join(root, "node_modules");
  mkdirSync(nm);
  symlinkSync(KIT, join(nm, "site-kit"), "dir");
  const kitNm = join(KIT, "node_modules");
  if (existsSync(kitNm)) for (const e of readdirSync(kitNm)) {
    if (e === "site-kit" || e.startsWith(".")) continue;
    symlinkSync(realpathSync(join(kitNm, e)), join(nm, e), "dir");
  }
  for (const [p, text] of Object.entries(files)) { mkdirSync(join(root, p, ".."), { recursive: true }); writeFileSync(join(root, p), text); }
  const require = createRequire(join(root, "package.json"));
  return { root, require, cleanup: () => { if (!keep) rmSync(root, { recursive: true, force: true }); else console.log(`kept the site: ${root}`); } };
}

/** a sha1 per file of the site's code: { "src/templates/home.mjs": "…" } (TRACKED; symlinks and generated files left out) */
export function fingerprint(root, list = TRACKED) {
  const out = {};
  const walk = (rel) => {
    const abs = join(root, rel);
    if (!existsSync(abs)) return;
    const st = lstatSync(abs);
    if (st.isSymbolicLink() || GENERATED.includes(rel)) return;
    if (st.isDirectory()) { for (const f of readdirSync(abs).sort()) walk(rel ? `${rel}/${f}` : f); return; }
    out[rel] = createHash("sha1").update(readFileSync(abs)).digest("hex");
  };
  for (const p of list) walk(p);
  return out;
}
/** the files that differ between two fingerprints: [] when the code is untouched */
export function changedFiles(a, b) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f]).sort().map((f) => `${f}${!(f in a) ? " (new)" : !(f in b) ? " (gone)" : ""}`);
}

/** the site's prototype (design/prototype/prototype.json), or an empty one when there is none yet */
export function readPrototype(root, dir = "design/prototype") {
  const f = join(root, dir, "prototype.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : { version: 1, ops: [] };
}

/** a production build of the site in a child process (as `npx vite build` would), with or without the studio's
 *  plugin; returns { "<path in dist>": sha1 } */
export async function buildSite(root, { studio = true } = {}) {
  const vite = join(realpathSync(join(root, "node_modules/vite")), "bin/vite.js");
  await new Promise((ok, bad) => execFile(process.execPath, [vite, "build", "--logLevel", "error"], {
    cwd: root, env: { ...process.env, SITE_KIT_ROOT: root, SK_FIXTURE_STUDIO: studio ? "1" : "0" }, maxBuffer: 16 << 20,
  }, (e, stdout, stderr) => (e ? bad(new Error(`vite build failed: ${e.message}\n${stderr}`)) : ok())));
  const dist = join(root, "dist"), out = {};
  const walk = (d) => { for (const f of readdirSync(d).sort()) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else out[relative(dist, p).split(sep).join("/")] = createHash("sha1").update(readFileSync(p)).digest("hex"); } };
  walk(dist);
  return out;
}

/** a free TCP port on this machine */
export function freePort() {
  return new Promise((ok, bad) => { const s = netServer(); s.unref(); s.on("error", bad); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
}

/** the site's Vite dev server, started in this process with its own config (and so the studio's plugin from this kit):
 *  { server, url, logs, close() }. The site's pages are written with the source map, as `npm run dev` does. */
export async function serveSite(site, { port } = {}) {
  process.env.SITE_KIT_ROOT = site.root;                  // the studio's plugin and the source map read the site from here
  const { createServer } = await import(pathToFileURL(site.require.resolve("vite")).href);
  const logs = [];
  const say = (level) => (msg) => { logs.push(`[${level}] ${msg}`); if (process.env.SK_VITE_LOG) console.log(`vite ${level}: ${msg}`); };
  const customLogger = { info: say("info"), warn: say("warn"), warnOnce: say("warn"), error: say("error"), clearScreen() {}, hasErrorLogged: () => false, hasWarned: false };
  const server = await createServer({
    configFile: join(site.root, "vite.config.js"),
    server: { port: port || await freePort(), strictPort: true, host: "127.0.0.1", open: false },
    clearScreen: false, customLogger,
  });
  await server.listen();
  const url = (server.resolvedUrls?.local?.[0] || `http://127.0.0.1:${server.config.server.port}/`).replace(/\/?$/, "/");
  return { server, url, logs, close: () => server.close() };
}

/** Playwright's Chromium (PLAYWRIGHT_CHROMIUM when set), from the site's packages */
export async function launchBrowser(site) {
  const { chromium } = site.require("playwright");
  return chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: CHROMIUM_ARGS });
}

// a 1×1 transparent PNG: what a sleeping frame shows in the tests (the server would start a second Chromium for it)
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/**
 * The whole set-up: a copy of the site, its dev server, the studio open in Chromium with its frames live.
 *   openStudio({ files, viewport, snaps, live, site })
 *     files     files to add to the site's copy first ({ "design/prototype/prototype.json": "…" })
 *     viewport  the studio's window (default 1440 × 900)
 *     snaps     let the server take real pictures of sleeping frames (default false: a blank picture, no second browser)
 *     live      wait for the frames to go live (default true)
 *     port      the dev server's port (default: a free one)
 * Returns the helpers below; `close()` stops everything and deletes the copy.
 */
export async function openStudio({ files, viewport = { width: 1440, height: 900 }, snaps = false, live = true, site, canvas = false, port } = {}) {
  site = site || makeSite({ files });
  let dev = null, browser = null;
  try {
    dev = await serveSite(site, { port });
    browser = await launchBrowser(site);
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(`page error: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`); });
    if (!snaps) await page.route(/\/__studio\/api\/snap\b/, (r) => r.fulfill({ status: 200, contentType: "image/png", body: PIXEL }));
    const s = helpers({ site, dev, browser, context, page, errors, canvas });
    s.before = fingerprint(site.root);
    await s.open();
    if (live) await s.waitLive();
    return s;
  } catch (e) {
    await browser?.close().catch(() => {});
    await dev?.close().catch(() => {});
    site.cleanup();
    throw e;
  }
}

function helpers({ site, dev, browser, context, page, errors, canvas }) {
  const s = {
    site, root: site.root, dev, url: dev.url, browser, context, page, errors, logs: dev.logs,
    studioUrl: dev.url.replace(/\/$/, "") + ROUTE,

    /** open (or reopen) the studio and wait for its script to start. Round 3: the studio opens a canvas page; round
     *  2's tests see the board they were written for, the temporary board of the default board (`?board=default`,
     *  CONTRACTS.md §13: never saved); openStudio({ canvas: true }) opens the canvas as a person does. */
    async open(query = canvas ? "" : "?board=default") {
      await page.goto(s.studioUrl + query);
      await page.waitForFunction(() => window.__studio && window.__studio.board, null, { timeout: 20000 });
    },

    /** wait until every frame that should be live on the board is, with its page loaded; returns the frames */
    async waitLive({ timeout = 30000 } = {}) {
      await page.waitForFunction(() => {
        const b = window.__studio.board, fr = b.frames().filter((f) => !f.hidden && f.wantLive);
        return fr.length > 0 && fr.every((f) => { const d = f.state === "live" && f.doc(); return d && d.readyState === "complete"; });
      }, null, { timeout, polling: 100 });
      return s.frames();
    },

    /** the board's frames: [{ id, page, w, h, kind, state }] */
    frames: () => page.evaluate(() => window.__studio.board.frames().map((f) => ({ id: f.id, page: f.page, w: f.w, h: f.h, kind: f.kind, state: f.state, hidden: !!f.hidden }))),

    /** a frame's id: "board:<page>:<w>x<h>"; spec: an id, or { page, w } (h is the screen's own) */
    async frameId(spec) {
      if (typeof spec === "string") return spec;
      const all = await s.frames();
      const f = all.find((x) => x.kind === (spec.kind || "board") && x.page === (spec.page ?? "") && (spec.w == null || x.w === spec.w) && (spec.h == null || x.h === spec.h));
      if (!f) throw new Error(`no frame ${JSON.stringify(spec)} on the board (${all.map((x) => x.id).join(", ")})`);
      return f.id;
    },

    /** run fn(doc, arg) in a live frame's document (in the page: fn must be self-contained) */
    async inFrame(spec, fn, arg) {
      const id = await s.frameId(spec);
      return page.evaluate(([id, src, arg]) => {
        const f = window.__studio.board.byId(id), doc = f && f.doc();
        if (!doc) throw new Error(`frame ${id} is not live`);
        return (0, eval)(`(${src})`)(doc, arg);
      }, [id, fn.toString(), arg]);
    },

    /** the attributes of the elements matching a selector in a frame: [{ tag, classes, text, attrs: { name: value } }] */
    elements: (spec, selector) => s.inFrame(spec, (doc, sel) => [...doc.querySelectorAll(sel)].map((el) => ({
      tag: el.tagName.toLowerCase(), classes: [...el.classList], text: el.textContent.trim().slice(0, 80),
      attrs: Object.fromEntries([...el.attributes].map((a) => [a.name, a.value])),
    })), selector),

    /**
     * where an element of a frame is on the studio's screen: { x, y } (its middle, or `at: [fx, fy]` of its box).
     * The board is moved first when the point is not on the frame's overlay (off screen, under a panel), and the
     * element is scrolled into its frame's view. Throws when the overlay's pick there would not be this element.
     */
    async pointOf(spec, selector, { index = 0, at = [0.5, 0.5], inside = false } = {}) {
      const id = await s.frameId(spec);
      const r = await page.evaluate(([id, selector, index, at, inside]) => {
        const { board } = window.__studio;
        const f = board.byId(id), doc = f && f.doc();
        if (!doc) return { error: `frame ${id} is not live` };
        const el = doc.querySelectorAll(selector)[index];
        if (!el) return { error: `no ${selector} [${index}] in ${id}` };
        const win = f.win(), er0 = el.getBoundingClientRect();
        if (er0.top < 0 || er0.bottom > win.innerHeight || er0.left < 0 || er0.right > win.innerWidth) el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
        const where = () => {
          const er = el.getBoundingClientRect(), fr = f.el.getBoundingClientRect(), k = board.view.k;
          const fx = er.left + er.width * at[0], fy = er.top + er.height * at[1];
          return { x: fr.left + fx * k, y: fr.top + fy * k, fx, fy };
        };
        const onHit = (p) => document.elementFromPoint(p.x, p.y) === f.hit;
        let p = where();
        if (!onHit(p)) { board.zoomToFrames([f]); p = where(); }
        if (!onHit(p)) {                                                        // still covered: bring the point to the canvas's middle
          const c = document.querySelector("#canvas").getBoundingClientRect();
          board.view.tx += c.left + c.width / 2 - p.x; board.view.ty += c.top + c.height / 2 - p.y; board.apply(); p = where();
        }
        if (!onHit(p)) { const top = document.elementFromPoint(p.x, p.y); return { error: `the overlay of ${id} is covered at ${Math.round(p.x)},${Math.round(p.y)} by ${top ? top.tagName.toLowerCase() + "." + [...top.classList].join(".") : "nothing"}` }; }
        const hit = doc.elementFromPoint(p.fx, p.fy);
        if (hit !== el && !(inside && el.contains(hit))) return { error: `a click on ${selector} in ${id} would pick ${hit ? hit.tagName.toLowerCase() + "." + [...hit.classList].join(".") : "nothing"} (pass a leaf element, or inside: true)` };
        return { x: p.x, y: p.y };
      }, [id, selector, index, at, inside]);
      if (r.error) throw new Error(r.error);
      return r;
    },

    /** click an element inside a frame through the board's overlay, as a person does; modifiers: ["Shift"], ["Alt"], … */
    async clickIn(spec, selector, { modifiers = [], ...o } = {}) {
      const p = await s.pointOf(spec, selector, o);
      await page.mouse.move(p.x, p.y);
      for (const m of modifiers) await page.keyboard.down(m);
      await page.mouse.down(); await page.mouse.up();
      for (const m of [...modifiers].reverse()) await page.keyboard.up(m);
      return p;
    },

    /** drag from one point to another (points from pointOf, or { x, y }), in steps, holding modifiers */
    async drag(from, to, { modifiers = [], steps = 12 } = {}) {
      await page.mouse.move(from.x, from.y);
      for (const m of modifiers) await page.keyboard.down(m);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps });
      await page.mouse.up();
      for (const m of [...modifiers].reverse()) await page.keyboard.up(m);
    },

    /** press keys on the studio's page: "Escape", "Meta+d", "Tab", … (Playwright's names; "Mod" is Meta on a Mac, Control elsewhere) */
    async press(...keys) {
      for (const k of keys) await page.keyboard.press(k.replace(/\bMod\b/, process.platform === "darwin" ? "Meta" : "Control"));
    },

    /** what is selected: [{ frameId, page, tag, classes, text, sk, k, item, ik }] (the primary first) */
    selection: () => page.evaluate(() => {
      const { app } = window.__studio;
      const sum = (frame, el) => el && ({
        frameId: frame?.id ?? null, page: frame?.page ?? null, tag: el.tagName.toLowerCase(), classes: [...el.classList], text: el.textContent.trim().slice(0, 80),
        sk: el.getAttribute("data-sk"), k: el.getAttribute("data-sk-k"), item: el.getAttribute("data-sk-item"), ik: el.getAttribute("data-sk-ik"),
      });
      if (app.sel && Array.isArray(app.sel.items)) {                          // round 2 (CONTRACTS.md §8)
        const items = [...app.sel.items];
        if (app.sel.primary) items.sort((a, b) => (b === app.sel.primary) - (a === app.sel.primary));
        return items.map((x) => sum(x.frame, x.el)).filter(Boolean);
      }
      return app.selection ? [sum(app.selection.frame, app.selection.el)] : [];   // round 1
    }),

    /** wait until something is selected (and fn(selection) holds, when given); returns the selection */
    async waitSelection(fn = (sel) => sel.length > 0, { timeout = 5000 } = {}) {
      const t0 = Date.now();
      for (;;) {
        const sel = await s.selection();
        if (fn(sel)) return sel;
        if (Date.now() - t0 > timeout) throw new Error(`the selection did not come: ${JSON.stringify(sel)}`);
        await sleep(50);
      }
    },

    /** the right panel's text (the inspector, round 2's Design and Inspect tabs) */
    /** the text of a tab of the right panel (default: Inspect), shown first by a click on its tab as a person would */
    panelText: (tab = "inspect") => page.evaluate((tab) => {
      const b = document.querySelector(`#side-tabs button[data-id="${tab}"]`);
      if (b && b.getAttribute("aria-selected") !== "true") b.click();
      const pane = document.querySelector(`#side-body [data-pane="${tab}"]`) || document.querySelector("#side");
      return pane ? pane.innerText : "";
    }, tab),

    /** wait until a tab of the right panel (default: Inspect) says something that matches */
    async waitPanel(re, { timeout = 5000, tab = "inspect" } = {}) {
      const t0 = Date.now();
      for (;;) {
        const t = await s.panelText(tab);
        if (re.test(t)) return t;
        if (Date.now() - t0 > timeout) throw new Error(`the panel never said ${re}: ${t.slice(0, 400)}`);
        await sleep(50);
      }
    },

    /** the board's frames of a page: their ids ("board:<page>:<w>x<h>"), the «any screen» frame left out */
    framesOf: async (pg = "") => (await s.frames()).filter((f) => f.kind === "board" && f.page === pg).map((f) => f.id),

    /** a computed style of every element matching a selector in each frame of a page: { "<frame id>": [value, …] } */
    async computed(pg, selector, prop) {
      const out = {};
      for (const id of await s.framesOf(pg)) out[id] = await s.inFrame(id, (doc, [sel, prop]) => [...doc.querySelectorAll(sel)].map((e) => getComputedStyle(e).getPropertyValue(prop)), [selector, prop]);
      return out;
    },

    /** how many selection outlines each frame of a page draws: { "<frame id>": n } */
    highlights: (pg = "") => page.evaluate((pg) => Object.fromEntries(window.__studio.board.frames().filter((f) => f.kind === "board" && f.page === pg).map((f) => [f.id, f.hl.querySelectorAll(".sel").length])), pg),

    /** put a mark on every live frame's window; framesKept() says whether each one still has it (no reload, no navigation) */
    markFrames: () => page.evaluate(() => { for (const f of window.__studio.board.live()) f.win().__skTestMark = f.id; }),
    framesKept: () => page.evaluate(() => Object.fromEntries(window.__studio.board.frames().filter((f) => f.kind === "board").map((f) => { let w = null; try { w = f.win(); } catch {} return [f.id, !!w && w.__skTestMark === f.id]; }))),

    /** poll fn (in Node, may be async) until it returns something truthy; returns that, or throws with the last value */
    async until(fn, { timeout = 8000, every = 80, what = "the condition" } = {}) {
      const t0 = Date.now(); let last;
      for (;;) {
        try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
        if (Date.now() - t0 > timeout) throw new Error(`${what} did not hold in ${timeout} ms (last: ${typeof last === "string" ? last : JSON.stringify(last)})`);
        await sleep(every);
      }
    },

    /** run a `site-kit studio …` command in the site's folder against this dev server: { code, out } (stdout and stderr) */
    cli: (...args) => new Promise((ok) => execFile(process.execPath, [join(KIT, "bin/site-kit.mjs"), "studio", ...args, "--url", dev.url], {
      cwd: site.root, env: { ...process.env, SITE_KIT_ROOT: site.root }, maxBuffer: 16 << 20, timeout: 60000,
    }, (e, stdout, stderr) => ok({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, out: `${stdout}${stderr}` }))),

    /** the site's prototype as the server wrote it */
    prototype: (dir) => readPrototype(site.root, dir),
    /** the site's code now, by file; and what changed since opening (or since `since`) */
    fingerprint: () => fingerprint(site.root),
    changed: (since = s.before) => changedFiles(since, fingerprint(site.root)),

    /** a picture of the studio (for a failing test or a report) */
    shot: (file) => page.screenshot({ path: file }),

    /** stop everything: the browser, the dev server, the site's copy */
    async close() {
      await browser.close().catch(() => {});
      await dev.close().catch(() => {});
      site.cleanup();
    },
  };
  return s;
}

/** what the harness relies on in the studio's page: if one of these changes, change the helpers above */
export const STUDIO_SURFACE = [
  "the studio opened at ?board=default: round 2's board as a temporary canvas page (openStudio({ canvas: true }): the canvas)",
  "window.__studio.board: frames(), byId(id), view { k, tx, ty }, apply(), zoomToFrames(frames)",
  "a frame: id ('board:<page>:<w>x<h>'), page, w, h, kind ('board' | 'scrub'), state ('live'), hidden, wantLive, el, hit (the overlay), doc(), win()",
  "window.__studio.app.sel { items: [{ frame, el }], primary } (round 2), else app.selection { frame, el } (round 1)",
  "window.__studio.board: live(), frames' hl (the page-space overlay with .sel boxes for the selection)",
  "window.__studio.app.sel.primary.anchor; app.proto.edit(op); app.undo('undo' | 'redo')",
  "#canvas: the board's canvas; the right panel's tabs: #side-tabs button[data-id=…] over #side-body [data-pane=…] (inspect, design)",
  "bin/site-kit.mjs studio <style|text|token|proto> … --url <dev server>",
  "GET /__studio/api/snap: a sleeping frame's picture (answered with a blank PNG unless snaps: true)",
];
