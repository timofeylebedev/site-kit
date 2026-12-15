// The Tokens page's strip of live frames (comment 44): one page of the site at a few screens, under the chart, so a
// drag of a role's end, a range or height change, a value typed into a row, a step moved or a condition switched is
// seen at once at each screen. The frames are the page's own (the prototype applied, as on the board); what is not
// kept yet is laid over them here:
//
//   vars(fn)          fn({ w, h }) → { "--type-h2": "40px" } set on each frame's root (the board's preview, per frame)
//   steps(map)        { "43rem": "44rem" }: every container rule whose condition names a width is put back with the
//                     new one (deleted and inserted again: a rule's condition cannot be set); {} puts them all back
//   conditions(map)   { "(width >= 48em)": "on" | "off" }: each @media rule that holds the condition (or its opposite)
//                     is matched as if it held, or did not; {} puts them back
//   play(call, args)  calls a function of the page (`qqIntro.play`) in each frame, with the settings
//
// moveRules(sheets, { steps, conditions }) → restore() is exported for the same rewrite in another frame (the board's
// applier, with the prototype's moved @custom-media).
import { app, on, esc, store } from "./state.js";

import { moveRules } from "./applier-media.js";
export { moveRules };

export function createStrip(host) {
  const S = { page: store.get("tokens-strip-page", app.state.pages[0]?.path || ""), shown: store.get("tokens-strip-shown", true), vars: null, steps: {}, conditions: {}, names: new Set() };
  const list = [];                                                  // [{ w, h, el, ifr, ready }]
  const HEIGHT = 230;

  // the screens: the board's sizes, five at most, spread from the narrowest to the widest
  const screens = () => {
    const all = [...app.state.sizes].sort((a, b) => a.w - b.w);
    if (all.length <= 5) return all;
    const pick = [0, 0.3, 0.55, 0.8, 1].map((k) => all[Math.round(k * (all.length - 1))]);
    return [...new Set(pick)];
  };
  const urlOf = () => {
    const u = new URL("/" + S.page, location.origin);
    for (const [k, v] of new URLSearchParams(app.state.query || "")) if (!u.searchParams.has(k)) u.searchParams.set(k, v);
    return u.href;
  };

  host.classList.add("tk-strip");
  host.innerHTML = `
    <div class="tk-strip__head">
      <b>Live frames</b>
      <button type="button" class="tk-pick" id="tk-strip-page" aria-haspopup="listbox" title="The page the frames show"></button>
      <span class="tk-faint" id="tk-strip-note"></span>
      <label class="tk-switch" title="Show the frames (H)"><input type="checkbox" id="tk-strip-on"${S.shown ? " checked" : ""}><span>Show</span></label>
    </div>
    <div class="tk-strip__row" id="tk-strip-row"></div>`;
  const row = host.querySelector("#tk-strip-row");
  host.querySelector("#tk-strip-on").addEventListener("change", (e) => { S.shown = e.target.checked; store.set("tokens-strip-shown", S.shown); draw(); });
  host.querySelector("#tk-strip-page").addEventListener("click", (e) => {
    pickFrom(e.currentTarget, app.state.pages.map((p) => ({ value: p.path, label: p.title || p.path || "Home" })), S.page, (v) => { S.page = v; store.set("tokens-strip-page", v); draw(); });
  });

  function draw() {
    const pg = app.state.pages.find((p) => p.path === S.page) || app.state.pages[0];
    host.querySelector("#tk-strip-page").textContent = (pg?.title || "Home") + " ▾";
    row.hidden = !S.shown;
    host.querySelector("#tk-strip-note").textContent = S.shown ? "drag on the chart, type a value: every frame follows" : "";
    row.textContent = ""; list.length = 0;
    if (!S.shown) return;
    for (const z of screens()) {
      const k = HEIGHT / z.h;
      const el = document.createElement("figure");
      el.className = "tk-frame";
      el.style.width = Math.round(z.w * k) + "px";
      el.innerHTML = `<div class="tk-frame__box" style="width:${z.w * k}px;height:${HEIGHT}px"><iframe title="${esc((pg?.title || "Home") + " at " + z.w + " × " + z.h)}" tabindex="-1" style="width:${z.w}px;height:${z.h}px;transform:scale(${k})"></iframe></div><figcaption>${z.w} × ${z.h}</figcaption>`;
      const ifr = el.querySelector("iframe");
      const f = { w: z.w, h: z.h, el, ifr, ready: false, doc: () => { try { return ifr.contentDocument; } catch { return null; } }, win: () => ifr.contentWindow };
      ifr.addEventListener("load", () => { f.ready = true; apply(f); });
      ifr.src = urlOf();
      row.appendChild(el); list.push(f);
    }
  }
  // what is not kept yet, laid over one frame
  function apply(f) {
    const doc = f.doc(); if (!doc || !doc.documentElement) return;
    const st = doc.documentElement.style;
    for (const n of S.names) st.removeProperty(n);
    if (S.vars) { const v = S.vars(f) || {}; for (const [n, x] of Object.entries(v)) { st.setProperty(n, x); S.names.add(n); } }
    try { f.restore?.(); f.restore = moveRules(doc.styleSheets, { steps: S.steps, conditions: S.conditions }); } catch (e) { console.warn("studio tokens: the strip's rules", e); }
  }
  const applyAll = () => { for (const f of list) if (f.ready) apply(f); };

  on("pages", draw);
  draw();
  return {
    host, frames: () => list.slice(), redraw: draw,
    vars(fn) { S.vars = fn; applyAll(); },
    endVars() { S.vars = null; applyAll(); },
    steps(map) { S.steps = { ...map }; applyAll(); },
    conditions(map) { S.conditions = { ...map }; applyAll(); },
    state: () => ({ page: S.page, shown: S.shown, steps: { ...S.steps }, conditions: { ...S.conditions } }),
    page(p) { S.page = p; store.set("tokens-strip-page", p); draw(); },
    /** a function of the page, called in each frame (the entrance's play): how many frames had it */
    play(call, args) {
      let n = 0;
      for (const f of list) {
        const win = f.win(); if (!win) continue;
        const parts = String(call).split("."), fn = parts.reduce((o, k) => (o == null ? o : o[k]), win), self = parts.slice(0, -1).reduce((o, k) => (o == null ? o : o[k]), win);
        if (typeof fn === "function") { try { fn.call(self, args); n++; } catch (e) { console.warn(`studio tokens: ${call}`, e); } }
      }
      return n;
    },
  };
}

/** a list to pick from, as a popover under its button (no native select): ↑↓, Enter, Esc */
export function pickFrom(btn, items, current, done) {
  document.querySelectorAll(".tk-pop").forEach((p) => p.remove());
  const pop = document.createElement("div");
  pop.className = "tk-pop"; pop.setAttribute("role", "listbox"); pop.tabIndex = -1;
  pop.innerHTML = items.map((it) => `<button type="button" role="option" data-v="${esc(it.value)}" aria-selected="${it.value === current}">${esc(it.label)}${it.note ? `<span>${esc(it.note)}</span>` : ""}</button>`).join("");
  document.body.appendChild(pop);
  const r = btn.getBoundingClientRect();
  pop.style.left = Math.min(r.left, innerWidth - pop.offsetWidth - 8) + "px";
  pop.style.top = Math.min(r.bottom + 4, innerHeight - pop.offsetHeight - 8) + "px";
  const opts = [...pop.querySelectorAll("[role=option]")];
  (opts.find((o) => o.getAttribute("aria-selected") === "true") || opts[0])?.focus();
  const close = () => { pop.remove(); removeEventListener("pointerdown", outside, true); btn.focus(); };
  const outside = (e) => { if (!pop.contains(e.target)) close(); };
  addEventListener("pointerdown", outside, true);
  pop.addEventListener("click", (e) => { const o = e.target.closest("[role=option]"); if (!o) return; close(); done(o.dataset.v); });
  pop.addEventListener("keydown", (e) => {
    const i = opts.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); opts[(i + (e.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length].focus(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Enter" && i >= 0) { e.preventDefault(); opts[i].click(); }
  });
  return pop;
}
