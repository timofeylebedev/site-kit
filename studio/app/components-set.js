// A component as a set (comments 23, 13, 38): its real variants (the modifier sets it is used with) in rows and its
// states (default, hover, focus-visible, …) in columns, each cell a copy of a real instance drawn by the site's own
// CSS, never a picture or a mock.
//
//   specimenInto(doc, inst, { variants, states, width })   builds the grid inside `doc` (a page of the site, or a
//                                                          copy of one) from the instance `inst` (an element of doc)
//   specimenFrame(frame, el, spec) → { el, ready, destroy }  the right panel's preview: an <iframe srcdoc> that carries
//                                                          the frame's stylesheets as they are now (the prototype's
//                                                          component changes included) at the frame's own viewport,
//                                                          scaled to the panel
//   renderSet(container, setId, { w, h }) → { destroy(), ready, height }   a canvas frame of a component's set
//                                                          (CONTRACTS.md §13): the real page at w × h in an iframe,
//                                                          its body replaced by the set
//   sets() → [{ id, name, folder, kinds, states }]         what the canvas's «Components» page lists
//
// Each cell keeps the instance's ancestors as a shell (the same tag, classes, data-ground, data-tone, lang), with their
// boxes taken away, so the grounds' colours and the column's container queries still apply; a state is held with the
// page's own rules for it (applier-hold.js).
import { app, esc } from "./state.js";
import { holdState, HOLD_ATTR } from "./applier-hold.js";
import { components, folders, exampleOf, load as loadComponents } from "./components-data.js";
import { find } from "../kit/anchor.js";

const NEUTRAL = "display:block;margin:0;padding:0;border:0;width:auto;height:auto;min-height:0;min-width:0;max-width:none;max-height:none;position:static;inset:auto;transform:none;grid-template-columns:none;grid-template-rows:none;overflow:visible;flex:none;";
const SHELL_ATTRS = ["class", "data-ground", "data-tone", "lang", "dir", "data-theme"];

/** the shell of an element: copies of its ancestors up to <body>, innermost last; returns { outer, inner } */
function shellOf(doc, inst) {
  const chain = [];
  for (let n = inst.parentElement; n && n.tagName !== "BODY" && n.tagName !== "HTML"; n = n.parentElement) chain.unshift(n);
  let outer = null, inner = null;
  for (const a of chain) {
    const c = doc.createElement(a.tagName.toLowerCase() === "a" ? "div" : a.tagName.toLowerCase());
    for (const name of SHELL_ATTRS) { const v = a.getAttribute(name); if (v != null) c.setAttribute(name, v); }
    c.setAttribute("style", NEUTRAL);
    if (inner) inner.appendChild(c); else outer = c;
    inner = c;
  }
  return { outer, inner };
}

/** the variants a component offers: its kinds (the modifier sets used on the pages), the plain one first */
export function variantsOf(comp) {
  const out = [{ label: comp.name, modifiers: [] }];
  for (const k of comp.kinds || []) { const mods = k.modifiers || []; if (mods.length && !out.some((v) => v.modifiers.join(" ") === mods.join(" "))) out.push({ label: mods.map((m) => m.replace(comp.name, "")).join(" "), modifiers: mods, count: k.count }); }
  for (const m of comp.modifiers || []) if (!m.of && !out.some((v) => v.modifiers.length === 1 && v.modifiers[0] === m.name)) out.push({ label: m.name.replace(comp.name, ""), modifiers: [m.name], count: m.count });
  return out.slice(0, 8);
}
/** the states a component has rules for, on itself (hover, focus-visible, …), default first */
export function statesOfComp(comp) {
  const ok = new Set(["hover", "focus-visible", "focus", "active", "focus-within", "checked", "open", "disabled"]);
  const out = [""];
  for (const s of comp.states || []) { const name = String(s.state).replace(/^:/, ""); if (ok.has(name) && !out.includes(name)) out.push(name); }
  return out.slice(0, 5);
}

/** the grid of cells inside doc's body (rows: variants, columns: states); returns the grid element */
export function specimenInto(doc, inst, { variants = [{ label: "", modifiers: [] }], states = [""], block = null, width = null, labels = true } = {}) {
  const w = width || Math.ceil(inst.getBoundingClientRect().width) || 200;
  const grid = doc.createElement("div");
  grid.setAttribute("data-sk-set", "");
  grid.setAttribute("style", `display:grid;grid-template-columns:repeat(${states.length}, ${w}px);gap:28px 24px;padding:20px 24px 24px;align-items:start;width:max-content;font:11px/1.3 -apple-system, system-ui, sans-serif;`);
  const lab = (t, extra = "") => { const d = doc.createElement("div"); d.textContent = t; d.setAttribute("style", `color:#8a8d93;font:500 11px/1.3 -apple-system, system-ui, sans-serif;letter-spacing:0;text-transform:none;margin:0 0 6px;${extra}`); return d; };
  const held = new Set();
  for (const v of variants) {
    for (const st of states) {
      const cell = doc.createElement("div");
      cell.setAttribute("data-sk-cell", `${v.modifiers.join(" ")}|${st}`);
      cell.setAttribute("style", `width:${w}px;min-width:0;`);
      if (labels) cell.appendChild(lab(`${v.label || block || ""}${st ? " · " + st : ""}`));
      const { outer, inner } = shellOf(doc, inst);
      const copy = inst.cloneNode(true);
      copy.removeAttribute("id");
      for (const n of [copy, ...copy.querySelectorAll("[id]")]) n.removeAttribute("id");
      // the main component, not this instance: its own changes (element ops), a preview and a held state stay behind
      for (const n of [copy, ...copy.querySelectorAll(`[data-sk-s], [data-sk-pv], [${HOLD_ATTR}]`)]) for (const a of ["data-sk-s", "data-sk-pv", HOLD_ATTR]) n.removeAttribute(a);
      if (block) { for (const c of [...copy.classList]) if (c.startsWith(block + "--")) copy.classList.remove(c); for (const m of v.modifiers) copy.classList.add(m); }
      (inner || cell).appendChild(copy);
      if (outer) cell.appendChild(outer);
      grid.appendChild(cell);
      if (st) {
        if (!held.has(st)) { held.add(st); holdState(doc, copy, st); }
        else copy.setAttribute(HOLD_ATTR, ((copy.getAttribute(HOLD_ATTR) || "") + " " + st).trim());
      }
    }
  }
  doc.body.appendChild(grid);
  return grid;
}

/** an <svg> of symbols only (an icon sprite): what the page's <use> icons draw from */
const isSprite = (n) => n.localName === "svg" && n.querySelector("symbol") && !n.querySelector(":scope > :not(symbol, defs)");

/** the frame's styles as they are now: every sheet's rules (the prototype's changes made in the CSSOM included) */
function stylesOf(doc) {
  let out = "";
  for (const sh of doc.styleSheets) {
    const n = sh.ownerNode;
    if (n && n.hasAttribute && n.hasAttribute("data-sk-studio")) continue;            // the studio's pick style
    try { out += `<style>${[...sh.cssRules].map((r) => r.cssText).join("\n").replace(/<\/style/gi, "<\\/style")}</style>\n`; }
    catch { if (sh.href) out += `<link rel="stylesheet" href="${esc(sh.href)}">\n`; }
  }
  return out;
}
const attrsOf = (el) => [...el.attributes].filter((a) => !/^data-sk/.test(a.name)).map((a) => `${a.name}="${esc(a.value)}"`).join(" ");

/** the right panel's preview of an element's set, at its frame's viewport, scaled to fit `box` */
export function specimenFrame(frame, el, spec, box) {
  const doc = el.ownerDocument, win = doc.defaultView;
  const vw = win.innerWidth, vh = win.innerHeight;
  const ifr = document.createElement("iframe");
  ifr.className = "dz-spec__frame";
  ifr.setAttribute("aria-hidden", "true"); ifr.tabIndex = -1;
  ifr.style.cssText = `width:${vw}px;height:${vh}px;border:0;transform-origin:0 0;position:absolute;left:0;top:0;pointer-events:none;`;
  ifr.srcdoc = `<!doctype html><html ${attrsOf(doc.documentElement)}><head><meta charset="utf-8"><base href="${esc(win.location.href)}">${stylesOf(doc)}<style>html,body{overflow:hidden!important;scrollbar-width:none}body{margin:0!important;min-height:0!important}</style></head><body ${attrsOf(doc.body)}></body></html>`;
  box.appendChild(ifr);
  let dead = false;
  const ready = new Promise((ok) => ifr.addEventListener("load", () => {
    if (dead) return ok(null);
    const d = ifr.contentDocument; if (!d) return ok(null);
    for (const sp of doc.querySelectorAll("svg")) if (isSprite(sp)) d.body.appendChild(d.importNode(sp, true));   // the icons' symbols
    const grid = specimenInto(d, el, spec);                             // copies of the live element, adopted here
    // the frame is the page's screen (its vh holds the sizes): kinds whose row would run past it are left to the
    // Components view, never cut in half, never a blank box under what is shown (the first kind always stays)
    let more = 0;
    const cells = [...grid.querySelectorAll(":scope > [data-sk-cell]")], kindOf = (c) => c.dataset.skCell.split("|")[0];
    const cut = new Set(cells.filter((c) => c.getBoundingClientRect().bottom > vh).map(kindOf));
    if (cells.length) cut.delete(kindOf(cells[0]));
    if (cut.size) { for (const c of cells) if (cut.has(kindOf(c))) c.remove(); more = cut.size; }
    const r = grid.getBoundingClientRect();
    const k = Math.min(1, (box.clientWidth || 260) / Math.max(1, r.width));
    ifr.style.transform = `scale(${k})`;
    box.style.height = Math.ceil(Math.min(r.height, vh) * k) + "px";
    ok({ grid, k, w: r.width, h: r.height, more });
  }, { once: true }));
  return { el: ifr, ready, destroy() { dead = true; ifr.remove(); } };
}

// ── the canvas's set frames ──
export function sets() {
  const fs = folders();
  return components().filter((c) => !c.partOf && exampleOf(c)).map((c) => ({ id: c.name, name: c.name, folder: (fs.find((f) => f.id !== "all" && f.ids.includes(c.name)) || {}).name || "Other", kinds: variantsOf(c).length, states: statesOfComp(c).length, pages: Object.keys(c.pages || {}) }));
}

/** a canvas frame of a component's set: the real page at w × h, its body replaced by the set (CONTRACTS.md §13) */
export function renderSet(container, setId, { w = 1440, h = 900 } = {}) {
  let dead = false, ifr = null;
  const out = { height: 0, destroy() { dead = true; ifr?.remove(); } };
  out.ready = (async () => {
    if (!components().length) await loadComponents();
    const comp = components().find((c) => c.name === setId);
    const ex = comp && exampleOf(comp);
    if (!comp || !ex || dead) { container.innerHTML = `<p style="padding:16px;color:#888;font:12px system-ui">No instance of ${esc(setId)} on the pages.</p>`; return out; }
    ifr = document.createElement("iframe");
    ifr.style.cssText = `width:${w}px;height:${h}px;border:0;display:block;background:#fff;`;
    ifr.setAttribute("title", `${setId}: its variants and states`);
    ifr.src = "/" + ex.page + (ex.page.includes("?") ? "&" : "?") + "sk-set=" + encodeURIComponent(setId);
    container.appendChild(ifr);
    await new Promise((ok) => ifr.addEventListener("load", ok, { once: true }));
    if (dead) return out;
    const d = ifr.contentDocument;
    await new Promise((ok) => setTimeout(ok, 120));                     // the site's scripts start
    const inst = find(d, ex.anchor);
    if (!inst) { d.body.innerHTML = `<p style="padding:16px;font:12px system-ui">${esc(setId)}: its example is not on /${esc(ex.page)} now.</p>`; return out; }
    const instW = Math.ceil(inst.getBoundingClientRect().width) || null;  // its width on the page, before the page goes
    const copy = inst.cloneNode(true);
    const keepShell = shellOf(d, inst);                                  // before the page goes
    const host = d.createElement("div");
    host.appendChild(copy);
    if (keepShell.outer) { keepShell.inner.appendChild(host); }
    // everything but the set goes: the page's own sections, its fixed bars
    const anchorEl = d.createElement("div"); anchorEl.setAttribute("style", NEUTRAL);
    if (keepShell.outer) anchorEl.appendChild(keepShell.outer); else anchorEl.appendChild(host);
    // (the page's icon sprite stays: the set's icons are <use> of its symbols)
    for (const n of [...d.body.children]) if (n.tagName !== "SCRIPT" && n.tagName !== "STYLE" && !isSprite(n)) n.remove();
    d.body.appendChild(anchorEl);
    d.body.style.cssText += ";margin:0;min-height:0;overflow:hidden;";
    const grid = specimenInto(d, copy, { variants: variantsOf(comp), states: statesOfComp(comp), block: comp.name, width: instW });
    anchorEl.remove();
    out.height = Math.ceil(grid.getBoundingClientRect().height);
    out.bottom = Math.ceil(grid.getBoundingClientRect().bottom);          // where the set ends in the frame (its frame hugs it)
    out.width = Math.ceil(grid.getBoundingClientRect().width);
    return out;
  })();
  return out;
}
