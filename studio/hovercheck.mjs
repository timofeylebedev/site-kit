// The hover and click check (Tim's comment 43): every element of every page, at every screen, hovered and clicked
// through the studio's own canvas, before and after scrolling; the outline must land on the element each time.
//
//   site-kit studio hovercheck [--url <dev server>] [--pages "",catalog/] [--sizes 390x844,1440x900] [--out <dir>]
//                              [--steps <n>] [--no-click] [--no-deep]
//
// It runs in a headless Chromium against the site's dev server, with the studio open as a person has it, and drives
// the canvas the way a pointer does: pointer events on the frame's overlay at screen coordinates, so the zoom, the
// frame's place and the page's scroll all count.
//
// The oracle never asks the studio's picker. For each element it looks for a point in the element's own box that no
// descendant's box covers and where the element itself is what the browser paints on top, judged with every element
// made hittable and every ::before / ::after made transparent to the pointer (a stretched link's ::after covers a card,
// but it is not the element a person points at). That point is then hovered and clicked through the studio:
//   - hover: the hover outline's box on screen equals the element's box on screen (1.5 px);
//   - click: the studio's selection is that element, and its outline is on it;
//   - scroll: with an element hovered, the frame's page is scrolled by a wheel over it; the outline must then be on what
//     is under the pointer now, never left where the old element was (comment 31);
//   - deep (comment 34; --no-deep skips it): ⌘-click at a point where something is laid over a deeper element selects the deepest.
// An element with no such point (wholly covered by its children, or by something over it) is counted, not failed: it is
// reached with Esc from a child, or with ⌘-click. The page is walked a screen at a time, so elements below the fold are
// tested where a person would see them; each element once where it is first in view, and some of them again after
// every scroll.
//
// It reaches the studio through window.__studio, with `__studio.qa` when the studio offers it (round 3) and round 2's
// board otherwise, so the same check runs on the studio before and after a change. Exit 1 on any failure.
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { settingsOf, ROUTE } from "./settings.mjs";

export const CHROMIUM_ARGS = ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"];

/** the browser of the site's own Playwright (PLAYWRIGHT_CHROMIUM wins) */
export async function launch(root, { headless = true } = {}) {
  const req = createRequire(join(root, "package.json"));
  const pw = await import(req.resolve("playwright"));
  const chromium = pw.chromium || pw.default?.chromium;
  let executablePath = process.env.PLAYWRIGHT_CHROMIUM || undefined;
  if (!executablePath) { try { const { diagnose } = await import("./browser.mjs"); executablePath = diagnose({ root }).executable || undefined; } catch {} }
  return chromium.launch({ headless, executablePath, args: CHROMIUM_ARGS });
}

/** open the studio and show one frame of `page` at w × h, live, fitted; returns the frame's id */
async function show(p, page, w, h) {
  const id = await p.evaluate(async ({ page, w, h }) => {
    const S = window.__studio;
    if (S.qa?.show) return S.qa.show(page, w, h);
    // round 2: the board of one page at one screen, without its «any screen» frame
    S.board.setBoard({ pages: [page], sizes: [{ w, h }] });
    S.board.setScrubShown?.(false);
    const f = S.board.frames().find((x) => !x.hidden && x.kind !== "scrub");
    S.board.zoomToFrames([f], 24);
    return f.id;
  }, { page, w, h });
  // live, loaded, fonts in, and still for a moment
  await p.waitForFunction((id) => {
    const S = window.__studio, f = S.board.frames().find((x) => x.id === id);
    const d = f && f.state === "live" && f.doc();
    return !!(d && d.readyState === "complete" && d.body);
  }, id, { timeout: 60000, polling: 100 });
  await p.evaluate(async (id) => {
    const f = window.__studio.board.frames().find((x) => x.id === id);
    await f.doc().fonts?.ready;
  }, id);
  // still: a page's entrance (qq's hero splits its title into lines with GSAP for ~3 s, then puts it back) must be over
  // before the oracle measures, or the real mouse later meets another DOM. Still = no element added or removed and
  // no style or class changed outside an svg (a ticking countdown's segments) for 800 ms; 8 s at most
  await p.evaluate(async (id) => {
    const f = window.__studio.board.frames().find((x) => x.id === id), doc = f.doc(), win = f.win();
    let last = performance.now();
    const mo = new win.MutationObserver((list) => {
      if (list.some((m) => m.type === "childList" ? !m.target.closest?.("svg") : !(m.target.ownerSVGElement || m.target.localName === "svg"))) last = performance.now();
    });
    mo.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["style", "class"] });
    const start = performance.now();
    while (performance.now() - last < 800 && performance.now() - start < 8000) await new Promise((r) => setTimeout(r, 100));
    mo.disconnect();
  }, id);
  await p.waitForTimeout(200);
  return id;
}

/** in the studio's page: one screen's worth of the check (the frame scrolled to `y`); returns the records */
async function screen(p, id, { y, seen, again, click, deep, wheel }) {
  return p.evaluate(async ({ id, y, seenList, again, click, deep, wheel }) => {
    const S = window.__studio, board = S.board, qa = S.qa || {};
    const f = board.frames().find((x) => x.id === id);
    const doc = f.doc(), win = f.win();
    const hit = qa.hit ? qa.hit(f) : f.hit;
    const raf = () => new Promise((r) => requestAnimationFrame(() => win.requestAnimationFrame(() => r())));
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    // what the page animates by itself (a card rising into view, a photo turned over): finite animations only
    const settle = async () => { for (let i = 0; i < 20; i++) { const run = doc.getAnimations?.().filter((a) => a.playState === "running" && a.effect?.getTiming?.().iterations !== Infinity) || []; if (!run.length) break; await wait(100); } await raf(); };
    // scroll the page there and let what reveals on the way settle
    win.scrollTo({ top: y, left: 0, behavior: "instant" });
    await raf(); await wait(120);
    await settle();
    const scrollY = win.scrollY;

    const SKIP = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "LINK", "META", "HEAD", "TITLE", "BR", "WBR", "SOURCE", "TRACK", "PARAM"]);
    const svgRoot = (el) => { let s = el; while (s && s.ownerSVGElement) s = s.ownerSVGElement; return s; };
    const name = (el) => { const c = [...el.classList].slice(0, 3).map((x) => "." + x).join(""); const t = (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 32); return `${el.tagName.toLowerCase()}${c}${t ? ` «${t}»` : ""}`; };
    // a stable key per element across screens: its path of child indexes
    const keyOf = (el) => { const parts = []; for (let n = el; n && n !== doc.documentElement; n = n.parentElement) parts.unshift([...n.parentElement.children].indexOf(n)); return parts.join("."); };
    const els = [doc.body, ...doc.body.querySelectorAll("*")].filter((el) => !SKIP.has(el.tagName) && !el.ownerSVGElement && !el.closest("[data-sk-studio], [data-sk-proto]"));

    // ── the oracle: what is painted on top at a point, by its own box ──
    const ORACLE = "*{pointer-events:auto!important}*::before,*::after{pointer-events:none!important}";
    const withOracle = (fn) => { const st = doc.createElement("style"); st.textContent = ORACLE; doc.head.appendChild(st); try { return fn(); } finally { st.remove(); } };
    const top = (x, y) => { const e = doc.elementFromPoint(x, y); return e ? (e.tagName === "HTML" ? doc.body : svgRoot(e)) : null; };
    const deepest = (x, y) => {           // the deepest element whose own box holds the point, among all painted there
      const list = doc.elementsFromPoint(x, y).map(svgRoot).filter((e, i, a) => e && e.tagName !== "HTML" && a.indexOf(e) === i);
      const depth = (e) => { let d = 0; for (let n = e; n; n = n.parentElement) d++; return d; };
      return list.reduce((best, e) => (!best || depth(e) > depth(best) ? e : best), null);
    };
    const vw = win.innerWidth, vh = win.innerHeight;
    const rects = new Map(els.map((el) => [el, el.getBoundingClientRect()]));
    const inside = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    const seen = new Set(seenList);
    const todo = [], covered = [], deeps = [], filled = [];
    const why = { filled: [], under: [], unreachable: [] }, under = {};
    withOracle(() => {
      for (const el of els) {
        const r = rects.get(el);
        if (r.width < 1 || r.height < 1) continue;
        const x0 = Math.max(r.left, 0) + 0.5, y0 = Math.max(r.top, 0) + 0.5, x1 = Math.min(r.right, vw) - 0.5, y1 = Math.min(r.bottom, vh) - 0.5;
        if (x1 - x0 < 1 || y1 - y0 < 1) continue;                     // not on this screen
        const key = keyOf(el);
        const first = !seen.has(key);
        if (!first && !again.includes(key)) continue;
        const kids = el.tagName.toLowerCase() === "svg" ? [] : [...el.querySelectorAll("*")].filter((k) => !k.ownerSVGElement || k.tagName.toLowerCase() === "svg").map((k) => rects.get(k) || k.getBoundingClientRect()).filter((k) => k.width > 0 && k.height > 0);
        const N = 5, pts = [[(x0 + x1) / 2, (y0 + y1) / 2]];
        for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) pts.push([x0 + ((x1 - x0) * (i + 0.5)) / N, y0 + ((y1 - y0) * (j + 0.5)) / N]);
        let at = null, own = null, over = null;
        for (const [x, y] of pts) {
          if (kids.some((k) => inside(k, x, y))) continue;
          own = own || [x, y];
          const t = top(x, y);
          if (t === el) { at = [x, y]; break; }
          over = over || t;
        }
        if (at) {
          todo.push({ el, key, x: at[0], y: at[1], first });
          // something laid over a deeper element: at any of its points where it is on top, ⌘-click must see through
          if (deep) for (const [x, y] of pts) {
            if (kids.some((k) => inside(k, x, y)) || top(x, y) !== el) continue;
            const d = deepest(x, y);
            if (d && d !== el && !el.contains(d)) { deeps.push({ el: d, key: keyOf(d), x, y, over: el }); break; }
          }
        } else if (first) {
          covered.push(key);
          if (!own) { why.filled.push(key); filled.push({ el, key }); continue; }
          // under something else: ⌘-click must still reach it where it is the deepest element under the pointer
          const n = over ? name(over).replace(/ «.*/, "") : "?"; under[n] = (under[n] || 0) + 1;
          const p = pts.find(([x, y]) => !kids.some((k) => inside(k, x, y)) && deepest(x, y) === el);
          // the list keeps what a person needs to look again: the element, its key and what lies over it
          if (p) { why.under.push({ key, el: name(el), over: n }); if (deep) deeps.push({ el, key, x: p[0], y: p[1], over }); }
          else why.unreachable.push({ key, el: name(el), over: n, why: `under ${n} at every point of its own, and at none the deepest element painted there (⌘-click cannot reach it either)` });
        }
      }
    });

    // ── the studio's picker, as a pointer drives it ──
    const k = board.view.k;
    const pt = (x, y) => { const fr = f.el.getBoundingClientRect(); return { clientX: fr.left + x * k, clientY: fr.top + y * k }; };
    const fire = (type, x, y, extra = {}) => hit.dispatchEvent(new PointerEvent(type, { ...pt(x, y), bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: type === "pointerdown" ? 1 : 0, ...extra }));
    const hoverBox = () => (qa.hoverBox ? qa.hoverBox(f) : f.hl.querySelector(".hl.hover"));
    const onScreen = (el) => { const r = el.getBoundingClientRect(), fr = f.el.getBoundingClientRect(); return { left: fr.left + r.left * k, top: fr.top + r.top * k, width: r.width * k, height: r.height * k }; };
    const same = (a, b, tol = 1.5) => a && b && Math.abs(a.left - b.left) <= tol && Math.abs(a.top - b.top) <= tol && Math.abs(a.width - b.width) <= tol && Math.abs(a.height - b.height) <= tol;
    const R = (r) => r && { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) };
    const selected = () => (qa.selected ? qa.selected() : S.sel?.primary?.el || S.app?.selection?.el || null);
    const clear = () => (qa.clear ? qa.clear() : S.sel?.clear?.());
    const out = { scrollY, tested: 0, hover: 0, click: 0, moving: 0, covered: covered.length, coveredKeys: covered, seen: [], fails: [], wheel: { tried: 0, ok: 0 }, ms: 0 };
    const t0 = performance.now();
    for (const t of todo) {
      const r = t.el.getBoundingClientRect();
      if (!inside(r, t.x, t.y)) { out.moving++; continue; }                // it moved since (an animation): not judged
      out.tested++;
      if (t.first) out.seen.push(t.key);
      fire("pointermove", t.x, t.y);
      const box = hoverBox(), want = onScreen(t.el), got = box && box.getBoundingClientRect();
      if (same(got, want)) out.hover++;
      else out.fails.push({ kind: "hover", el: name(t.el), key: t.key, at: [Math.round(t.x), Math.round(t.y)], want: R(want), got: R(got), scrollY });
      if (click) {
        fire("pointerdown", t.x, t.y); fire("pointerup", t.x, t.y);
        const s = selected();
        if (s === t.el) out.click++;
        else out.fails.push({ kind: "click", el: name(t.el), key: t.key, at: [Math.round(t.x), Math.round(t.y)], got: s ? name(s) : null, scrollY });
        clear();
      }
    }
    // ── ⌘-click (34): the deepest element under the pointer, through what is laid over it ──
    out.deep = { tried: 0, ok: 0 };
    const deepSeen = new Set();
    for (const t of deeps) {
      if (deepSeen.has(t.key) || deepSeen.size >= 40) continue; deepSeen.add(t.key);
      if (!inside(t.el.getBoundingClientRect(), t.x, t.y)) continue;
      out.deep.tried++;
      fire("pointerdown", t.x, t.y, { metaKey: true, ctrlKey: true }); fire("pointerup", t.x, t.y, { metaKey: true, ctrlKey: true });
      const s = selected();
      if (s === t.el) out.deep.ok++;
      else out.fails.push({ kind: "deep", el: name(t.el), key: t.key, under: t.over ? name(t.over) : null, at: [Math.round(t.x), Math.round(t.y)], got: s ? name(s) : null, scrollY });
      clear();
    }
    // ── an element its children fill: reached with Esc from a child (a sample) ──
    out.esc = { tried: 0, ok: 0 };
    const tested = new Map(todo.map((t) => [t.el, t]));
    for (const c of filled.slice(0, 8)) {
      const child = [...tested.values()].find((t) => c.el.contains(t.el) && t.el !== c.el);
      if (!child) continue;
      let steps = 0; for (let n = child.el; n && n !== c.el; n = n.parentElement) steps++;
      out.esc.tried++;
      fire("pointerdown", child.x, child.y); fire("pointerup", child.x, child.y);
      for (let i = 0; i < steps; i++) window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
      const s = selected();
      if (s === c.el) out.esc.ok++;
      else out.fails.push({ kind: "esc", el: name(c.el), key: c.key, from: name(child.el), got: s ? name(s) : null, scrollY });
      clear();
    }
    fire("pointerleave", 0, 0);
    hit.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false }));
    // a few points for a real mouse (the Node side moves it): nothing of the studio may lie over the frame there
    out.mouse = todo.filter((t, i) => i % Math.max(1, Math.floor(todo.length / 8)) === 0).slice(0, 8).map((t) => ({ key: t.key, el: name(t.el), ...pt(t.x, t.y) }));
    out.why = why; out.under = under;

    // ── the outline after a scroll (31): hover, scroll by a wheel over it, the outline follows the pointer ──
    const max = doc.documentElement.scrollHeight - vh;
    const sample = todo.filter((t, i) => i % Math.max(1, Math.floor(todo.length / wheel)) === 0).slice(0, wheel);
    for (const t of sample) {
      if (max < 60) break;
      win.scrollTo({ top: scrollY, behavior: "instant" }); await raf();
      fire("pointermove", t.x, t.y);
      const before = hoverBox()?.getBoundingClientRect();
      if (!before) continue;
      const dy = scrollY + 200 <= max ? 200 : -200;
      hit.dispatchEvent(new WheelEvent("wheel", { ...pt(t.x, t.y), deltaY: dy, deltaMode: 0, bubbles: true, cancelable: true, composed: true }));
      // a scroll may reveal what rises into view under the pointer: the outline must be on what is there once it is still
      await raf(); await raf(); await wait(60); await settle();
      if (Math.abs(win.scrollY - scrollY) < 10) continue;                  // it did not scroll there (a box of its own)
      out.wheel.tried++;
      const now = withOracle(() => top(t.x, t.y));
      const box = hoverBox(), got = box && box.getBoundingClientRect(), want = now && onScreen(now);
      // the outline is on what is under the pointer now, or (a studio that clears it on scroll) gone; never left behind
      if (!box || same(got, want)) out.wheel.ok++;
      else out.fails.push({ kind: "scroll", el: name(t.el), now: now ? name(now) : null, at: [Math.round(t.x), Math.round(t.y)], scrolled: Math.round(win.scrollY - scrollY), want: R(want), got: R(got), stale: same(got, before) });
    }
    fire("pointerleave", 0, 0);
    win.scrollTo({ top: scrollY, behavior: "instant" });
    await raf(); await wait(60); await settle();
    out.ms = Math.round(performance.now() - t0);
    out.max = max; out.vh = vh;
    return out;
  }, { id, y, seenList: [...seen], again, click, deep, wheel });
}

// in the studio's page: the element of a key (a path of child indexes) in a frame
const findKey = `(doc, key) => { let n = doc.documentElement; for (const i of key.split(".").filter(Boolean).map(Number)) n = n && n.children[i]; return n; }`;
const mouseHover = new Function("a", `const S = window.__studio, f = S.board.frames().find((x) => x.id === a.id), qa = S.qa || {};
  const el = (${findKey})(f.doc(), a.key); const box = qa.hoverBox ? qa.hoverBox(f) : f.hl.querySelector(".hl.hover");
  const r = el.getBoundingClientRect(), fr = f.el.getBoundingClientRect(), k = S.board.view.k;
  const want = { left: fr.left + r.left * k, top: fr.top + r.top * k, width: r.width * k, height: r.height * k }, got = box && box.getBoundingClientRect();
  const ok = !!got && ["left", "top", "width", "height"].every((p) => Math.abs(got[p] - want[p]) <= 1.5);
  const c = { x: want.left + 1, y: want.top + 1 }; const over = document.elementFromPoint(c.x, c.y);
  return { ok, got: got ? [got.left, got.top, got.width, got.height].map(Math.round).join(",") : null, under: over ? over.tagName.toLowerCase() + "." + [...over.classList].join(".") : null };`);
// where the real mouse goes for an element now: the page still (finite animations over), the element's first point where
// the oracle (every element takes the pointer, no ::before / ::after) finds it on top, as the screen's check chose it;
// and from then on a watch of the page's changes, read by mouseChanged
const mousePoint = new Function("a", `return (async () => {
  const S = window.__studio, f = S.board.frames().find((x) => x.id === a.id), doc = f.doc(), win = f.win(), k = S.board.view.k;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 20; i++) { const run = doc.getAnimations().filter((x) => x.playState === "running" && x.effect?.getTiming?.().iterations !== Infinity); if (!run.length) break; await wait(100); }
  const el = (${findKey})(doc, a.key); if (!el || !el.isConnected) return null;
  const svgRoot = (e) => { let s = e; while (s && s.ownerSVGElement) s = s.ownerSVGElement; return s; };
  const st = doc.createElement("style"); st.textContent = "*{pointer-events:auto!important}*::before,*::after{pointer-events:none!important}"; doc.head.appendChild(st);
  let at = null;
  try {
    const r = el.getBoundingClientRect(), vw = win.innerWidth, vh = win.innerHeight;
    const x0 = Math.max(r.left, 0) + 0.5, y0 = Math.max(r.top, 0) + 0.5, x1 = Math.min(r.right, vw) - 0.5, y1 = Math.min(r.bottom, vh) - 0.5;
    const kids = [...el.querySelectorAll("*")].filter((c) => !c.ownerSVGElement || c.tagName.toLowerCase() === "svg").map((c) => c.getBoundingClientRect()).filter((c) => c.width > 0 && c.height > 0);
    const inside = (b, x, y) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
    const N = 5, pts = [[(x0 + x1) / 2, (y0 + y1) / 2]];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) pts.push([x0 + ((x1 - x0) * (i + 0.5)) / N, y0 + ((y1 - y0) * (j + 0.5)) / N]);
    if (x1 - x0 >= 1 && y1 - y0 >= 1) for (const [x, y] of pts) {
      if (el.tagName.toLowerCase() !== "svg" && kids.some((c) => inside(c, x, y))) continue;
      const t = doc.elementFromPoint(x, y);
      if (t && svgRoot(t) === el) { at = [x, y]; break; }
    }
  } finally { st.remove(); }
  if (!at) return null;
  win.__hcWatch?.disconnect();
  let changed = 0;
  win.__hcWatch = new win.MutationObserver((list) => { for (const m of list) { const t = m.target; if (t.closest?.("svg, [data-sk-studio], [data-sk-proto]") || t.ownerSVGElement) continue; changed++; } });
  win.__hcWatch.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["style", "class"] });
  win.__hcChanged = () => changed;
  const fr = f.el.getBoundingClientRect(), n = el.tagName.toLowerCase() + [...el.classList].slice(0, 2).map((c) => "." + c).join("");
  return { clientX: fr.left + at[0] * k, clientY: fr.top + at[1] * k, el: n };
})()`);
const mouseChanged = new Function("a", `const f = window.__studio.board.frames().find((x) => x.id === a.id), win = f.win();
  const n = win.__hcChanged ? win.__hcChanged() : 0; win.__hcWatch?.disconnect(); win.__hcWatch = null; win.__hcChanged = null; return n;`);
const mouseSelected = new Function("a", `const S = window.__studio, f = S.board.frames().find((x) => x.id === a.id), qa = S.qa || {};
  const el = (${findKey})(f.doc(), a.key); const s = qa.selected ? qa.selected() : S.sel?.primary?.el;
  const ok = s === el; if (qa.clear) qa.clear(); else S.sel?.clear?.();
  return { ok, got: s ? s.tagName.toLowerCase() + "." + [...s.classList].join(".") : null };`);

/**
 * run the check: { url, pages, sizes, out, steps, click, deep, log } → { ok, pages: [...], summary }
 * pages: page paths (""); sizes: [{ w, h }]
 */
export async function hovercheck(cfg, { url, pages, sizes, out = null, steps = 40, click = true, deep = true, wheel = 6, log = console.log, browser = null } = {}) {
  const S = settingsOf(cfg);
  pages = pages || S.pages.map((x) => x.path);
  sizes = sizes || S.sizes;
  const own = !browser;
  browser = browser || await launch(cfg.root);
  const ctx = await browser.newContext({ viewport: { width: 1680, height: 1050 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e.message || e).slice(0, 200)));
  const results = [];
  const t0 = Date.now();
  try {
    await p.goto(new URL(ROUTE, url).href);
    await p.waitForFunction(() => window.__studio && window.__studio.board, null, { timeout: 60000 });
    for (const page of pages) for (const z of sizes) {
      const t1 = Date.now();
      const id = await show(p, page, z.w, z.h);
      const seen = new Set(), rec = { page, w: z.w, h: z.h, screens: [], tested: 0, hover: 0, click: 0, covered: 0, moving: 0, wheel: { tried: 0, ok: 0 }, deep: { tried: 0, ok: 0 }, esc: { tried: 0, ok: 0 }, mouse: { tried: 0, ok: 0, moved: [], retried: [], gone: [] }, why: {}, whyKeys: {}, under: {}, fails: [] };
      let y = 0, last = -1, coveredKeys = new Set(), allKeys = [];
      for (let i = 0; i < steps; i++) {
        // after the first screen, some elements already tested are tested again (fixed and sticky ones move with it)
        const again = i === 0 ? [] : allKeys.filter((_, j) => j % 23 === i % 23).slice(0, 30);
        const r = await screen(p, id, { y, seen, again, click, deep, wheel: i === 0 ? wheel : Math.ceil(wheel / 2) });
        // the real mouse on a few of them: what the studio lays over its frames (pins, handles, bars) must not be there
        // The page may have changed since the screen was measured (qq: a reel's cards rise when the wheel check scrolls
        // them in; the wall turns a photo over every 2 s): the point is taken again, by the same oracle, just before the
        // mouse goes there, and a step during which the page changed (an element added or removed, a class or style
        // set) is tried again, twice at most. A failure on a still page stays a failure.
        for (const m of r.mouse) {
          let hv = null, ck = null, at = null;
          for (let attempt = 0; attempt < 3; attempt++) {
            at = await p.evaluate(mousePoint, { id, key: m.key });
            if (!at) break;
            if (attempt === 0 && Math.hypot(at.clientX - m.clientX, at.clientY - m.clientY) > 1) rec.mouse.moved.push({ el: m.el, key: m.key, from: [Math.round(m.clientX), Math.round(m.clientY)], to: [Math.round(at.clientX), Math.round(at.clientY)], now: at.el });
            await p.mouse.move(at.clientX, at.clientY);
            hv = await p.evaluate(mouseHover, { id, key: m.key });
            ck = null;
            if (click) { await p.mouse.down(); await p.mouse.up(); ck = await p.evaluate(mouseSelected, { id, key: m.key }); }
            const changed = await p.evaluate(mouseChanged, { id });
            if ((hv.ok && (!ck || ck.ok)) || !changed) break;
            rec.mouse.retried.push({ el: m.el, key: m.key, changed });
            await p.mouse.move(2, 2);
          }
          if (!at) { rec.mouse.gone.push({ el: m.el, key: m.key }); continue; }       // no longer on the page, or covered now
          rec.mouse.tried++;
          if (hv.ok) rec.mouse.ok++; else rec.fails.push({ kind: "mouse", el: m.el, key: m.key, got: hv.got, under: hv.under });
          if (ck && !ck.ok) rec.fails.push({ kind: "mouse-click", el: m.el, key: m.key, got: ck.got });
        }
        await p.mouse.move(2, 2);
        for (const [k, list] of Object.entries(r.why)) { rec.whyKeys[k] = rec.whyKeys[k] || new Map(); for (const x of list) { const e = typeof x === "string" ? { key: x } : x; if (!rec.whyKeys[k].has(e.key)) rec.whyKeys[k].set(e.key, e); } }
        for (const [k, n] of Object.entries(r.under)) rec.under[k] = (rec.under[k] || 0) + n;
        rec.deep.tried += r.deep.tried; rec.deep.ok += r.deep.ok; rec.esc.tried += r.esc.tried; rec.esc.ok += r.esc.ok;
        r.seen.forEach((k) => { seen.add(k); allKeys.push(k); });
        r.coveredKeys.forEach((k) => coveredKeys.add(k));
        rec.screens.push({ scrollY: r.scrollY, tested: r.tested, ms: r.ms });
        rec.tested += r.tested; rec.hover += r.hover; rec.click += r.click; rec.moving += r.moving;
        rec.wheel.tried += r.wheel.tried; rec.wheel.ok += r.wheel.ok;
        rec.fails.push(...r.fails);
        if (r.scrollY >= r.max - 1 || r.scrollY === last) break;
        last = r.scrollY;
        y = r.scrollY + Math.round(r.vh * 0.85);
      }
      for (const k of seen) coveredKeys.delete(k);
      // an element with no point of its own on one screen may have one on another: only those never tested count
      rec.unreachable = []; rec.underOnly = [];
      for (const [k, map] of Object.entries(rec.whyKeys)) { for (const x of seen) map.delete(x); rec.why[k] = map.size; if (k === "unreachable") rec.unreachable = [...map.values()]; if (k === "under") rec.underOnly = [...map.values()]; }
      delete rec.whyKeys;
      rec.covered = coveredKeys.size;
      rec.elements = seen.size;
      rec.ms = Date.now() - t1;
      results.push(rec);
      const bad = rec.fails.length;
      log(`${bad ? "✗" : "✓"} /${page} ${z.w}×${z.h}: ${rec.elements} elements on ${rec.screens.length} screens; hover ${rec.hover}/${rec.tested}${click ? `, click ${rec.click}/${rec.tested}` : ""}, outline after a scroll ${rec.wheel.ok}/${rec.wheel.tried}${deep ? `, ⌘-click ${rec.deep.ok}/${rec.deep.tried}` : ""}, Esc ${rec.esc.ok}/${rec.esc.tried}, real mouse ${rec.mouse.ok}/${rec.mouse.tried}${rec.mouse.moved.length || rec.mouse.retried.length || rec.mouse.gone.length ? ` (the page moved: ${rec.mouse.moved.length} points taken again, ${rec.mouse.retried.length} steps tried again, ${rec.mouse.gone.length} gone)` : ""}; ${rec.covered} with no point of their own (${rec.why.filled || 0} filled by children, ${rec.why.under || 0} under another, ${rec.why.unreachable || 0} unreachable)${rec.moving ? `, ${rec.moving} moving` : ""} (${(rec.ms / 1000).toFixed(1)} s)`);
      for (const f of rec.fails.slice(0, 6)) log(`    ${f.kind}: ${f.el}${f.got !== undefined && typeof f.got === "string" ? ` → picked ${f.got}` : f.got === null && f.kind === "click" ? " → nothing picked" : ""}${f.kind === "scroll" ? ` → after a scroll of ${f.scrolled}px the outline ${f.stale ? "stayed where it was" : "is elsewhere"}, over ${f.now || "nothing"}` : ""}${f.kind === "hover" ? ` → outline ${f.got ? `${f.got.width}×${f.got.height} at ${f.got.left},${f.got.top}` : "missing"}, want ${f.want.width}×${f.want.height} at ${f.want.left},${f.want.top}` : ""}`);
      if (rec.fails.length > 6) log(`    … and ${rec.fails.length - 6} more`);
    }
  } finally {
    await ctx.close();
    if (own) await browser.close();
  }
  const sum = (k) => results.reduce((a, r) => a + (typeof r[k] === "number" ? r[k] : 0), 0);
  const fails = results.reduce((a, r) => a + r.fails.length, 0);
  const byKind = {};
  for (const r of results) for (const f of r.fails) byKind[f.kind] = (byKind[f.kind] || 0) + 1;
  const tot = (k) => results.reduce((a, r) => ({ tried: a.tried + r[k].tried, ok: a.ok + r[k].ok }), { tried: 0, ok: 0 });
  const whyAll = {}; for (const r of results) for (const [k, n] of Object.entries(r.why)) whyAll[k] = (whyAll[k] || 0) + n;
  const summary = { deep: tot("deep"), esc: tot("esc"), mouse: tot("mouse"), why: whyAll, frames: results.length, elements: sum("elements"), tested: sum("tested"), hover: sum("hover"), click: sum("click"), covered: sum("covered"), fails, byKind, wheel: { tried: results.reduce((a, r) => a + r.wheel.tried, 0), ok: results.reduce((a, r) => a + r.wheel.ok, 0) }, ms: Date.now() - t0, errors: errors.slice(0, 10) };
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "hovercheck.json"), JSON.stringify({ at: new Date().toISOString(), url, summary, results }, null, 1) + "\n");
  }
  return { ok: fails === 0, results, summary };
}

/** "390x844,1440x900" → [{ w, h }]; "all" or nothing → null (the adapter's) */
export const parseSizes = (s) => (!s || s === "all" ? null : String(s).split(",").map((x) => { const [w, h] = x.toLowerCase().split("x").map(Number); return { w, h }; }));
/** "home,catalog/" → ["", "catalog/"] */
export const parsePages = (s) => (s == null || s === true ? null : String(s).split(",").map((x) => x.trim()).map((x) => (x === "" || x === "home" || x === "/" ? "" : x.replace(/^\/+/, "").replace(/\/?$/, "/"))));
export const outDir = (cfg, o) => resolve(cfg.root, o || join(".site-kit", "studio", "hovercheck"));
