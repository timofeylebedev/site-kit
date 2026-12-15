// The studio page's registration points (CONTRACTS.md §8): views in the middle (Board, Components, Tokens), panels on
// the left (Layers) and on the right (Design, Inspect), and the keys. A part registers itself here and never edits
// main.js or index.html beyond its slot.
import { app, emit, store, esc } from "./state.js";

const $ = (s) => document.querySelector(s);
const views = new Map(), lefts = new Map(), rights = new Map(), keys = [];

/** a tab strip over a body: one pane shown at a time; mounts each pane the first time it is shown */
function tabs(map, strip, body, storeKey, onShow) {
  let current = null;
  const wanted = store.get(storeKey);                              // the tab chosen last time: shown once it registers
  const draw = () => {
    const list = [...map.values()].sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
    strip.innerHTML = list.map((p) => `<button type="button" role="tab" data-id="${esc(p.id)}" aria-selected="${p.id === current}"${p.key ? ` title="${esc(p.title)} (${esc(p.key)})"` : ""}>${esc(p.title)}${p.badge ? `<span class="badge">${esc(p.badge)}</span>` : ""}</button>`).join("");
    strip.hidden = list.length < 2 && !strip.dataset.always;
  };
  // remember: a choice (a click, a part's showView); the first tab shown while the others register is not one
  const show = (id, remember = true) => {
    const p = map.get(id); if (!p) return;
    if (current === id) return;
    const was = map.get(current);
    if (was) { was.el.hidden = true; try { was.hide?.(); } catch (e) { console.error(e); } }
    current = id; if (remember) store.set(storeKey, id);
    if (!p.mounted) { p.mounted = true; try { p.mount?.(p.el); } catch (e) { console.error(`studio: ${id}:`, e); p.el.innerHTML = `<p class="mount-err">${esc(id)} did not start: ${esc(e.message)}</p>`; } }
    p.el.hidden = false;
    try { p.show?.(); } catch (e) { console.error(e); }
    draw(); onShow?.(id);
  };
  const add = (id, spec) => {
    const el = spec.el || document.createElement("div");
    el.classList.add("pane"); el.dataset.pane = id; el.hidden = true; el.setAttribute("role", "tabpanel");
    if (!el.parentNode) body.appendChild(el);
    map.set(id, { id, el, mounted: false, ...spec });
    draw();
    // the tab chosen last time; until there is one, the lowest order (Layers before Comments, Design before Inspect)
    const ord = (x) => x?.order ?? 50;
    if (!current || (wanted === id && current !== wanted) || (!map.has(wanted) && current !== wanted && ord(map.get(id)) < ord(map.get(current)))) show(id, false);
    return map.get(id);
  };
  strip.addEventListener("click", (e) => { const b = e.target.closest("button[data-id]"); if (b) show(b.dataset.id); });
  return { add, show, current: () => current, redraw: draw, get: (id) => map.get(id) };
}

let V, L, R;
function init() {
  V = tabs(views, $("#view-tabs"), $("#views"), "view", (id) => { document.body.dataset.view = id; emit("view-shown", id); });
  L = tabs(lefts, $("#left-tabs"), $("#left-body"), "left");
  R = tabs(rights, $("#side-tabs"), $("#side-body"), "right");
  // the left panel's width: drag its edge
  document.documentElement.style.setProperty("--left-w", store.get("left-w", 248) + "px");
  $("#left-grip").addEventListener("pointerdown", (e) => {
    const x0 = e.clientX, w0 = $("#left").getBoundingClientRect().width;
    const move = (ev) => document.documentElement.style.setProperty("--left-w", Math.max(180, Math.min(520, w0 + ev.clientX - x0)) + "px");
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); store.set("left-w", Math.round($("#left").getBoundingClientRect().width)); };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  });
}

/** a key's name as the registry writes it: "mod+alt+shift+<key>", key from the code for letters and digits */
export function comboOf(e) {
  const k = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : /^Digit\d$/.test(e.code) ? e.code.slice(5) : (e.key || "").toLowerCase();
  return [(e.metaKey || e.ctrlKey) && "mod", e.altKey && "alt", e.shiftKey && "shift", k === " " ? "space" : k].filter(Boolean).join("+");
}
const norm = (c) => { const p = c.toLowerCase().split("+"); const k = p.pop(); return ["mod", "alt", "shift"].filter((m) => p.includes(m)).concat(k).join("+"); };

const sheets = new Set();
export const shell = {
  init,
  /** a part's own stylesheet, app/<name> (CONTRACTS.md §8) */
  sheet(name) { if (sheets.has(name)) return; sheets.add(name); const l = document.createElement("link"); l.rel = "stylesheet"; l.href = app.route + "app/" + name; document.head.appendChild(l); },
  /** a view in the middle: { title, mount(el), show(), hide(), order, key } */
  view(id, spec) { return V.add(id, spec); },
  showView(id) { V.show(id); },
  currentView: () => V.current(),
  /** a panel on the left: { title, mount(el), show(), hide(), order } */
  left(id, spec) { const p = L.add(id, spec); emit("left-added", id); return p; },
  /** a tab of the right panel: { title, mount(el), show(), hide(), order } */
  right(id, spec) { return R.add(id, spec); },
  showRight(id) { R.show(id); },
  currentRight: () => R.current(),
  /** a key: combo "mod+d", "shift+tab", "delete", "c"; fn(e) returns false to let the next handler have it;
   *  when() decides if it applies now; view: only in that view (default "board"; "*" everywhere); help: for the ? list */
  key(combo, fn, { when, help, view = "board", frames = false } = {}) {
    for (const c of [].concat(combo)) keys.unshift({ combo: norm(c), fn, when, help, view, frames });
  },
  /** run the keys registered for this event; true when one took it */
  runKey(e, fromFrame) {
    const c = comboOf(e);
    for (const k of keys) {
      if (k.combo !== c) continue;
      if (k.view !== "*" && k.view !== V.current()) continue;
      if (fromFrame && app.mode === "live" && !k.frames) continue;
      if (k.when && !k.when(e)) continue;
      if (k.fn(e) === false) continue;
      e.preventDefault();
      return true;
    }
    return false;
  },
  keys: () => keys.filter((k) => k.help).map((k) => [k.combo, k.help]),
};
app.shell = shell;
