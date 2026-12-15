// The canvas's menus (comments 45, 22, 11): one custom dropdown for every menu of the canvas and the top bar, and the
// right-click menu with every action for what is under the pointer — an element of a frame, objects on the canvas, or
// the empty canvas. Each action shows its shortcut, and the same action runs from its key. Other parts add their
// sections through `app.canvas.menu.add(section, (ctx) => [{ label, key, run, disabled }])` (CONTRACTS.md §13), e.g.
// the panels' «Go to main component».
import { app, on, emit, toast, esc } from "../state.js";
import { shell } from "../shell.js";
import { sel } from "../selection.js";
import { newId, boundsOf } from "./model.js";

const ORDER = ["clipboard", "structure", "component", "comment", "arrange", "frame", "view"];
const sections = new Map();                 // section → [fn(ctx) → items]
const KEYS = { "mod": "⌘", "alt": "⌥", "shift": "⇧" };
/** a key as the menus write it: "mod+alt+g" → "⌥⌘G" (Apple's order: ⌃⌥⇧⌘) */
export const keyLabel = (combo) => {
  if (!combo) return "";
  const p = combo.split("+"), k = p.pop();
  const mods = ["alt", "shift", "mod"].filter((m) => p.includes(m)).map((m) => KEYS[m]).join("");
  const name = { delete: "⌫", backspace: "⌫", escape: "Esc", enter: "↵", arrowleft: "←", arrowright: "→", arrowup: "↑", arrowdown: "↓", "\\": "\\", "[": "[", "]": "]", space: "Space" }[k] || k.toUpperCase();
  return mods + name;
};

// ── the dropdown: a list of items at a point or under a button; arrows, Enter, Esc; closes on a press outside ──
let openMenu = null;
/**
 * dropdown(at, items, { el, onClose, label }): at = a button (opens under it) or { x, y } (opens there).
 * items: [{ label, key?, run?, disabled?, checked?, hint?, aside? } | "-" | { heading }]; aside: { label, run }, a second
 * action of the item (a × shown while the item is hovered or focused)
 */
export function dropdown(at, items, { el = document.getElementById("ctx-menu"), onClose, label = "Menu" } = {}) {
  closeMenu();
  const list = items.filter((x, i, a) => !(x === "-" && (i === 0 || a[i - 1] === "-" || i === a.length - 1)));
  el.setAttribute("aria-label", label);
  el.innerHTML = list.map((x, i) => x === "-" ? `<hr>` : x.heading ? `<h4>${esc(x.heading)}</h4>`
    : `<button type="button" role="menuitem" data-i="${i}"${x.disabled ? " disabled aria-disabled=\"true\"" : ""}>${x.checked != null ? `<span class="check">${x.checked ? "✓" : ""}</span>` : ""}<span class="lbl">${esc(x.label)}</span>${x.hint ? `<i>${esc(x.hint)}</i>` : ""}<span class="k">${esc(x.key ? keyLabel(x.key) : x.keyText || "")}</span>${x.aside ? `<span class="aside" role="button" tabindex="-1" data-aside="${i}" title="${esc(x.aside.label)}" aria-label="${esc(x.aside.label)}">×</span>` : ""}</button>`).join("");
  el.hidden = false;
  const r = at instanceof Element ? at.getBoundingClientRect() : null;
  const x = r ? r.left : at.x, y = r ? r.bottom + 6 : at.y;
  el.style.left = Math.max(6, Math.min(x, innerWidth - el.offsetWidth - 6)) + "px";
  el.style.top = Math.max(6, Math.min(y, innerHeight - el.offsetHeight - 6)) + "px";
  if (r) at.setAttribute("aria-expanded", "true");
  const buttons = () => [...el.querySelectorAll("button:not([disabled])")];
  const close = () => {
    el.hidden = true; el.innerHTML = "";
    removeEventListener("pointerdown", outside, true); removeEventListener("keydown", keys, true); removeEventListener("blur", close);
    if (r) at.setAttribute("aria-expanded", "false");
    openMenu = null; onClose?.();
  };
  const outside = (e) => { if (!el.contains(e.target) && !(r && at.contains(e.target))) close(); };
  const keys = (e) => {
    const bs = buttons(), i = bs.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); if (r) at.focus(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopImmediatePropagation(); const n = bs[(i + (e.key === "ArrowDown" ? 1 : -1) + bs.length) % bs.length]; n?.focus(); return; }
    if (e.key === "Tab") { e.preventDefault(); close(); }
  };
  el.onclick = (e) => {
    const a = e.target.closest("[data-aside]");
    if (a) { e.stopPropagation(); const it = list[+a.dataset.aside]; close(); try { it.aside.run(); } catch (err) { console.error(err); toast(`${it.aside.label}: ${err.message}`, { kind: "err" }); } return; }
    const b = e.target.closest("button[data-i]"); if (!b || b.disabled) return;
    const it = list[+b.dataset.i]; close();
    try { it.run?.(); } catch (err) { console.error(err); toast(`${it.label}: ${err.message}`, { kind: "err" }); }
  };
  addEventListener("pointerdown", outside, true); addEventListener("keydown", keys, true); addEventListener("blur", close);
  const me = openMenu = { el, close };
  setTimeout(() => { if (openMenu === me) (r && buttons()[0] || el).focus({ preventScroll: true }); }, 0);   // not if already chosen
  if (!r) el.tabIndex = -1;
  return close;
}
export const closeMenu = () => openMenu?.close();
export const menuOpen = () => !!openMenu;

// ── the actions: each is one function, its key and its label, run from the menu or the key ──
let objClip = null;                         // ⌘C of canvas objects: { objs, at }
const C = () => app.canvas;
const editing = () => app.mode === "edit";
const objsSel = () => C()?.selection() || [];
const elSel = () => sel.items.length > 0;

function copyObjects() {
  const objs = objsSel(); if (!objs.length) return false;
  const ids = new Set(objs.map((o) => o.id));
  for (const o of C().objects()) if (o.parent && ids.has(o.parent)) ids.add(o.id);
  objClip = { objs: [...ids].map(C().byId).map((o) => JSON.parse(JSON.stringify(o))), at: Date.now() };
  toast(`Copied ${objs.length === 1 ? C().nameOf(objs[0]) : objs.length + " objects"}`, { ms: 1400 });
  return true;
}
/** paste canvas objects: at the point (a right-click), else beside where they were, 24 px down and right */
function pasteObjects(at) {
  if (!objClip) return false;
  const map = new Map(objClip.objs.map((o) => [o.id, newId(o.type)]));
  const b = boundsOf(objClip.objs);
  const dx = at ? Math.round(at.x - b.x) : 24, dy = at ? Math.round(at.y - b.y) : 24;
  const objs = objClip.objs.map((o) => ({ ...o, id: map.get(o.id), x: o.x + dx, y: o.y + dy, z: C().nextZ(), parent: o.parent ? map.get(o.parent) || undefined : undefined,
    ...(o.points ? { points: o.points.map((p) => [p[0] + dx, p[1] + dy]) } : {}), ...(o.from ? { from: map.has(o.from.id) ? { ...o.from, id: map.get(o.from.id) } : o.from } : {}), ...(o.to ? { to: map.has(o.to.id) ? { ...o.to, id: map.get(o.to.id) } : o.to } : {}) }));
  C().commit(objs.map((o) => ({ put: o })), `Pasted ${objs.length === 1 ? C().nameOf(objs[0]) : objs.length + " objects"}`).then(() => C().select(objs.filter((o) => !o.parent || !map.has(objClip.objs.find((x) => map.get(x.id) === o.id)?.parent)).map((o) => o.id)));
  return true;
}
/** an element of a frame, copied (⌘C), pasted on the empty canvas as a loose element (comments 15, 36) */
function pasteElementLoose(at) {
  const clip = app.structure?.clipboard?.(); if (!clip || !clip.items.length) return false;
  return app.canvas.looseFromClip(clip, at);
}
function paste(at) {
  const sc = app.structure?.clipboard?.();
  const elNewer = sc && (!objClip || sc.at > objClip.at);
  if (elNewer && elSel()) return app.structure.paste();             // into the page, after the selected element
  if (elNewer) return pasteElementLoose(at);
  return pasteObjects(at);
}
function duplicateObjects() {
  const objs = objsSel(); if (!objs.length) return false;
  const was = objClip; copyObjects(); pasteObjects(null); objClip = was;
  return true;
}
function deleteObjects() {
  const objs = objsSel().filter((o) => !o.locked); if (!objs.length) return false;
  C().remove(objs.map((o) => o.id), `Deleted ${objs.length === 1 ? C().nameOf(objs[0]) : objs.length + " objects"}`);
  C().select([]);
  return true;
}
function arrange(how) {
  const objs = objsSel(); if (!objs.length) return false;
  const all = C().objects().slice().sort((a, b) => (a.z || 0) - (b.z || 0));
  const ids = new Set(objs.map((o) => o.id));
  let order = all.filter((o) => !ids.has(o.id));
  const mine = all.filter((o) => ids.has(o.id));
  if (how === "front") order = [...order, ...mine];
  else if (how === "back") order = [...mine, ...order];
  else {
    // one step: past the next object above (or below) the selection
    const seq = all.slice();
    const idx = (o) => seq.indexOf(o);
    if (how === "forward") { const top = Math.max(...mine.map(idx)); const next = seq.slice(top + 1).find((o) => !ids.has(o.id)); order = next ? seq.filter((o) => !ids.has(o.id)) : seq; if (next) { const at = order.indexOf(next) + 1; order.splice(at, 0, ...mine); } }
    else { const low = Math.min(...mine.map(idx)); const prev = seq.slice(0, low).reverse().find((o) => !ids.has(o.id)); order = prev ? seq.filter((o) => !ids.has(o.id)) : seq; if (prev) { const at = order.indexOf(prev); order.splice(at, 0, ...mine); } }
  }
  const ops = order.map((o, i) => ((o.z || 0) !== i ? { set: { id: o.id, z: i } } : null)).filter(Boolean);
  if (ops.length) C().commit(ops, { front: "Brought to the front", back: "Sent to the back", forward: "Brought forward", backward: "Sent backward" }[how]);
  return true;
}
function toggle(field) {
  const objs = objsSel(); if (!objs.length) return false;
  const v = !objs.every((o) => o[field]);
  C().commit(objs.map((o) => ({ set: { id: o.id, [field]: v ? true : null } })), `${v ? (field === "locked" ? "Locked" : "Hid") : field === "locked" ? "Unlocked" : "Showed"} ${objs.length === 1 ? C().nameOf(objs[0]) : objs.length + " objects"}`);
  if (field === "hidden" && v) C().select([]);
  return true;
}
function nudge(dx, dy) {
  const objs = objsSel().filter((o) => !o.locked); if (!objs.length) return false;
  C().commit(objs.map((o) => ({ set: { id: o.id, x: o.x + dx, y: o.y + dy, ...(o.points ? { points: o.points.map((p) => [p[0] + dx, p[1] + dy]) } : {}) } })), "Nudged");
  return true;
}
function commentHere(ctx) {
  if (app.comments?.here) return app.comments.here(ctx);
  emit("comment-here", ctx);
  const b = document.getElementById("comment-btn");
  if (b && b.getAttribute("aria-pressed") !== "true") b.click();
  return true;
}
/** wrap the selected elements of a frame in a new <div> (an insert and moves into it: one step) */
const wrap = () => (elSel() && app.structure?.wrap ? app.structure.wrap() : false);
const frameOfSel = () => { const o = objsSel(); return o.length === 1 && o[0].type === "frame" ? app.board.byId(o[0].id) : null; };

/** the built-in sections */
function builtins(ctx) {
  const out = [];
  if (ctx.kind === "element") {
    out.push(["clipboard", [
      { label: "Copy", key: "mod+c", run: () => app.structure.copy() },
      { label: "Cut", key: "mod+x", run: () => app.structure.cut() },
      { label: "Paste", key: "mod+v", run: () => paste(), disabled: !app.structure?.clipboard?.() && !objClip },
      { label: "Duplicate", key: "mod+d", run: () => app.structure.duplicate() },
      { label: "Copy to the canvas", key: "alt+mod+c", run: () => app.canvas.looseFromSelection(), hint: "a loose element" },
    ]]);
    out.push(["structure", [
      { label: "Wrap in a container", key: "alt+mod+g", run: wrap },
      { label: "Select the parent", key: "escape", run: () => emit("select-parent") },
      { label: "Delete", key: "delete", run: () => app.structure.remove() },
    ]]);
    out.push(["comment", [{ label: "Comment here", key: "c", run: () => commentHere(ctx) }]]);
  } else if (ctx.kind === "objects") {
    const f = frameOfSel();
    out.push(["clipboard", [
      { label: "Copy", key: "mod+c", run: copyObjects },
      { label: "Paste", key: "mod+v", run: () => paste(ctx.point), disabled: !objClip && !app.structure?.clipboard?.() },
      { label: "Duplicate", key: "mod+d", run: duplicateObjects },
      { label: "Delete", key: "delete", run: deleteObjects },
    ]]);
    out.push(["arrange", [
      { label: "Bring to front", key: "alt+mod+]", run: () => arrange("front") },
      { label: "Bring forward", key: "mod+]", run: () => arrange("forward") },
      { label: "Send backward", key: "mod+[", run: () => arrange("backward") },
      { label: "Send to back", key: "alt+mod+[", run: () => arrange("back") },
      { label: ctx.objects.every((o) => o.locked) ? "Unlock" : "Lock", key: "shift+mod+l", run: () => toggle("locked") },
      { label: "Hide", key: "shift+mod+h", run: () => toggle("hidden") },
    ]]);
    if (f) out.push(["frame", [
      { label: "Back", key: "mod+arrowleft", run: () => app.board.navigate(f, -1), disabled: !(f.history.i > 0) },
      { label: "Forward", key: "mod+arrowright", run: () => app.board.navigate(f, 1), disabled: !(f.history.i < f.history.list.length - 1) },
      { label: "Reload the frame", key: "mod+r", run: () => { app.board.sleep(f); app.board.apply(); } },
      { label: "Open in a new tab", run: () => open("/" + (f.path || f.page), "_blank") },
    ]]);
    out.push(["comment", [{ label: "Comment here", key: "c", run: () => commentHere(ctx) }]]);
    out.push(["view", [{ label: "Zoom to the selection", key: "shift+2", run: () => app.board.zoomToFrames(ctx.objects.map((o) => app.canvas.boxOf(o))) }]]);
  } else {
    out.push(["clipboard", [{ label: "Paste here", key: "mod+v", run: () => paste(ctx.point), disabled: !objClip && !app.structure?.clipboard?.() }]]);
    out.push(["comment", [{ label: "Comment here", key: "c", run: () => commentHere(ctx) }]]);
    out.push(["view", [
      { label: "Zoom to fit", key: "shift+1", run: () => app.canvas.fitAll() },
      { label: "Zoom to 100%", key: "shift+0", run: () => app.board.zoomTo(1) },
      { label: document.body.classList.contains("bare") ? "Show the panels" : "Hide the panels", key: "mod+\\", run: () => app.togglePanels?.() },
    ]]);
  }
  return out;
}

/** the menu for a context: { kind: "element" | "objects" | "canvas", e, frame?, el?, objects, point } */
export function menuItems(ctx) {
  const by = new Map(ORDER.map((s) => [s, []]));
  for (const [s, items] of builtins(ctx)) by.get(s).push(...items);
  for (const [s, fns] of sections) for (const fn of fns) { try { const items = fn(ctx) || []; if (!by.has(s)) by.set(s, []); by.get(s).push(...items); } catch (e) { console.error(e); } }
  const out = [];
  for (const items of by.values()) if (items.length) { if (out.length) out.push("-"); out.push(...items); }
  return out;
}

export function initMenus() {
  const board = app.board, canvas = board.canvas;
  app.canvas.menu = {
    add(section, fn) { if (!sections.has(section)) sections.set(section, []); sections.get(section).push(fn); },
    items: menuItems, open: (ctx, at) => dropdown(at, menuItems(ctx), { label: "Actions" }), keyLabel,
  };
  // the right-click: never the browser's own menu on the canvas
  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    if (app.mode === "live" && e.target.closest(".frame .hit")) return;
    const point = app.canvas.toCanvas(e.clientX, e.clientY);
    let ctx;
    const objEl = e.target.closest(".obj"), hit = e.target.closest(".frame .hit"), lab = e.target.closest(".lab.fl");
    if (hit && board.mode() === "canvas" || hit && board.mode() === "board") {
      const f = board.frames().find((x) => x.hit === hit);
      const el = f && board.elementAt(f, e);
      if (f && el && el !== f.doc()?.documentElement) {
        if (!sel.items.some((i) => i.el === el)) emit("pick", { frame: f, el, add: false });
        ctx = { kind: "element", e, frame: f, el, objects: [], point };
      }
    }
    if (!ctx && (objEl || lab)) {
      const id = objEl ? objEl.dataset.obj : board.frames().find((f) => f.lab === lab)?.id;
      if (id && app.canvas.byId(id)) { if (!app.canvas.selection().some((o) => o.id === id)) app.canvas.select([id]); ctx = { kind: "objects", e, objects: app.canvas.selection(), point }; }
    }
    if (!ctx && app.canvas.selection().length && app.canvas.objectAt(e.clientX, e.clientY)) ctx = { kind: "objects", e, objects: app.canvas.selection(), point };
    if (!ctx) ctx = { kind: "canvas", e, objects: [], point };
    app.metrics.lastMenu = { kind: ctx.kind, items: menuItems(ctx).filter((x) => x !== "-").map((x) => x.label) };
    dropdown({ x: e.clientX, y: e.clientY }, menuItems(ctx), { label: "Actions" });
  });
  // the labels and handles of the canvas are not the frames': their right-click comes here too
  document.getElementById("labels").addEventListener("contextmenu", (e) => e.preventDefault());

  // the keys of the object actions (the elements' are structure.js's; theirs come first when elements are selected)
  const k = (combo, fn, help) => shell.key(combo, fn, { when: () => editing() && !elSel(), help });
  k("mod+c", copyObjects, "Copy the selected objects");
  k("mod+v", () => paste(), "Paste: objects, or an element copied from a frame onto the canvas (a loose element)");
  k("mod+d", duplicateObjects, "Duplicate the selected objects");
  k(["delete", "backspace"], deleteObjects, "Delete the selected objects");
  k("alt+mod+]", () => arrange("front"), "Bring to front"); k("mod+]", () => arrange("forward"), "Bring forward");
  k("mod+[", () => arrange("backward"), "Send backward"); k("alt+mod+[", () => arrange("back"), "Send to back");
  k("shift+mod+l", () => toggle("locked"), "Lock or unlock"); k("shift+mod+h", () => toggle("hidden"), "Hide or show");
  for (const [key, dx, dy] of [["arrowleft", -1, 0], ["arrowright", 1, 0], ["arrowup", 0, -1], ["arrowdown", 0, 1]]) {
    shell.key(key, () => nudge(dx, dy), { when: () => editing() && !elSel() && objsSel().length > 0 });
    shell.key("shift+" + key, () => nudge(dx * 10, dy * 10), { when: () => editing() && !elSel() && objsSel().length > 0 });
  }
  shell.key("escape", () => { if (!objsSel().length) return false; app.canvas.select([]); }, { help: "Clear the selection of objects" });
  shell.key("mod+a", () => { if (board.mode() !== "canvas") return false; app.canvas.select(app.canvas.objects().filter((o) => !o.hidden && !o.locked && !o.parent).map((o) => o.id)); }, { when: () => editing() && !elSel(), help: "Select every object of the page" });
  // a frame's history, as a browser's keys (comment 21)
  const navFrame = () => frameOfSel() || (sel.primary?.frame?.history ? sel.primary.frame : null);
  shell.key("mod+arrowleft", () => { const f = navFrame(); return f ? board.navigate(f, -1) : false; }, { help: "Back inside the selected frame" });
  shell.key("mod+arrowright", () => { const f = navFrame(); return f ? board.navigate(f, 1) : false; }, { help: "Forward inside the selected frame" });
  shell.key("alt+mod+g", () => wrap(), { when: () => editing() && elSel(), help: "Wrap the selected elements in a container" });
  shell.key("alt+mod+c", () => (elSel() ? app.canvas.looseFromSelection() : false), { when: editing, help: "Copy the selected element to the canvas, as a loose element" });
  on("canvas-page", () => closeMenu());
}
