// Helpers of the canvas's browser tests (round 3: app/canvas/*), on top of studio-harness.mjs. What a test knows of
// the canvas's insides is here: window.__studio.canvas (app.canvas, CONTRACTS.md §13), the frames' names (.lab.fl),
// the selection's handles (.cv-h), the floating bar (#toolbar), the menus (#ctx-menu).
import { openStudio } from "./studio-harness.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** the studio opened on its canvas (not round 2's temporary board), the frames of the open page live */
export async function openCanvas(o = {}) {
  const s = await openStudio({ canvas: true, ...o });
  if (process.env.SK_STACKS) s.page.on("pageerror", (e) => console.log(`page error stack: ${e.stack}`));
  return Object.assign(s, canvasHelpers(s));
}

export function canvasHelpers(s) {
  const page = s.page;
  const c = {
    /** the open canvas page and its objects as the page holds them */
    state: () => page.evaluate(() => { const C = window.__studio.canvas; return { page: C.page(), objects: C.objects(), selected: C.selection().map((o) => o.id), tool: C.tool() }; }),
    /** the server's copy of a canvas page: { page, objects } */
    server: (id) => page.evaluate(async (id) => (await fetch(window.__studio.app.route + "api/canvas/page?id=" + encodeURIComponent(id), { cache: "no-store" })).json(), id),
    pagesOnServer: () => page.evaluate(async () => (await fetch(window.__studio.app.route + "api/canvas", { cache: "no-store" })).json()),
    /** where a point of the canvas is on the screen */
    screenOf: (x, y) => page.evaluate(([x, y]) => window.__studio.canvas.toScreen(x, y), [x, y]),
    /** the middle of a frame's name (its handle) */
    labelOf: (id) => page.evaluate((id) => { const f = window.__studio.board.byId(id); const r = f.lab.getBoundingClientRect(); const b = f.lab.querySelector("b").getBoundingClientRect(); return { x: b.left + Math.min(b.width / 2, 20), y: r.top + r.height / 2, shown: r.width > 0 && getComputedStyle(f.lab).display !== "none" }; }, id),
    /** a handle of the selection: "e", "se", … */
    handle: (h) => page.evaluate((h) => { const el = document.querySelector(`.cv-h[data-h="${h}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, h),
    /** zoom so these frames or objects fill the canvas */
    zoomTo: (ids, pad = 80) => page.evaluate(([ids, pad]) => { const C = window.__studio.canvas; window.__studio.board.zoomToFrames(ids.map((id) => C.boxOf(C.byId(id))), pad); }, [ids, pad]),
    /** an empty point of the canvas (on the canvas itself, nothing drawn there) near a canvas point */
    async emptyNear(x, y) {
      const p = await c.screenOf(x, y);
      const hit = await page.evaluate(([x, y]) => { const t = document.elementFromPoint(x, y); return !t ? "nothing" : (t.id === "canvas" || t.id === "world") ? "" : t.tagName.toLowerCase() + (t.id ? "#" + t.id : "") + "." + [...t.classList].join("."); }, [p.x, p.y]);
      if (hit) throw new Error(`the point ${x},${y} of the canvas (${Math.round(p.x)},${Math.round(p.y)} on screen) is not empty: ${hit}`);
      return p;
    },
    /** the items of the open menu: [label, shortcut] */
    menu: () => page.evaluate(() => [...document.querySelectorAll("#ctx-menu button")].map((b) => [b.querySelector(".lbl")?.textContent, b.querySelector(".k")?.textContent || "", b.disabled])),
    async waitObjects(fn, what = "the objects") { return s.until(async () => { const st = await c.state(); return fn(st.objects, st) ? st : null; }, { what, timeout: 10000 }); },
    sleep,
  };
  return c;
}
