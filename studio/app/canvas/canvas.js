// The canvas (CONTRACTS.md §10, §13): canvas pages of objects placed anywhere — live frames, sections, loose elements,
// shapes, lines and arrows, pen and pencil paths, text, notes, images and video, Claude's free objects. This file keeps
// the open page, draws its objects (draw.js; frames are the engine's), selects, moves and resizes them, and writes
// every gesture as one POST canvas/ops (one undo step). The tools (tools.js), the menus (menu.js), the Pages tab
// (pages.js) and the properties (props.js) build on `app.canvas`.
import { app, on, emit, toast, store } from "../state.js";
import { sel } from "../selection.js";
import { cstore } from "./store.js";
import { drawObject, DRAWN } from "./draw.js";
import { newId, applyOps, boundsOf, snapTo, presetOf, pointsBox } from "./model.js";

const THRESHOLD = 3;
const LIVE = new Set(["frame", "element"]);                 // drawn by the engine (live pages)

export function createCanvas(board) {
  const E = board;
  const C = { pages: [], page: null, objects: [], selected: [], tool: "move", ownGen: 0, busy: 0, dirty: false };
  const els = new Map();                                    // object id → its element in the world
  const ui = document.createElement("div"); ui.className = "cv-ui"; ui.setAttribute("aria-hidden", "true");
  E.canvas.appendChild(ui);
  const byId = (id) => C.objects.find((o) => o.id === id) || null;
  const frameOf = (id) => E.byId(id);

  // ── coordinates ──
  const toCanvas = (cx, cy) => { const r = E.canvas.getBoundingClientRect(), v = E.view; return { x: (cx - r.left - v.tx) / v.k, y: (cy - r.top - v.ty) / v.k }; };
  const toScreen = (x, y) => { const r = E.canvas.getBoundingClientRect(), v = E.view; return { x: r.left + v.tx + x * v.k, y: r.top + v.ty + y * v.k }; };
  const nextZ = () => Math.max(0, ...C.objects.map((o) => o.z || 0)) + 1;

  // ── the pages ──
  async function loadPages() {
    const r = await cstore.pages();
    if (r && Array.isArray(r.pages)) { C.pages = r.pages.slice().sort((a, b) => a.order - b.order); emit("canvas-pages", C.pages); }
    return C.pages;
  }
  const saveView = () => { if (C.page && E.mode() === "canvas") store.set("cview:" + C.page.id, { k: E.view.k, tx: E.view.tx, ty: E.view.ty }); };
  let viewTimer = 0;
  on("view", () => { if (E.mode() !== "canvas") return; clearTimeout(viewTimer); viewTimer = setTimeout(saveView, 300); drawSel(); drawArrowsTied(); });

  async function open(id, { fit = false } = {}) {
    if (!C.pages.length) await loadPages();
    const p = C.pages.find((x) => x.id === id) || C.pages[0];
    if (!p) return;
    saveView();
    const r = await cstore.page(p.id);
    if (!r || !r.page) { toast(`Could not open the canvas page ${p.name}`, { kind: "err", detail: r?.error || "" }); return; }
    const again = C.page && C.page.id === r.page.id && E.mode() === "canvas";
    C.page = r.page; C.objects = r.objects || [];
    if (!again) { C.selected = []; sel.clear(); }
    store.set("canvas-page", C.page.id);
    render({ fresh: !again });
    if (!again || fit) {
      const v = store.get("cview:" + C.page.id);
      requestAnimationFrame(() => { if (v && !fit) { Object.assign(E.view, v); E.apply(); } else fitAll(); });
    }
    emit("canvas-page", C.page);
  }
  // our own steps the server may not have shown yet in a page it sends (see reload)
  let inflight = [], answered = 0, asking = 0;
  async function reload() {
    if (!C.page || E.mode() !== "canvas") return;
    if (C.busy) { C.dirty = true; return; }
    const from = answered, id = C.page.id;
    asking++;
    const r = await cstore.page(id).finally(() => asking--);
    if (!r || !r.page) { await loadPages(); return open(C.pages[0]?.id); }
    if (!C.page || C.page.id !== id) return;
    // the server's answer may be older than our own steps: one still on its way, or one answered after this was asked
    // (an earlier step's event reloads while a put is in flight): they are laid on it again, or the object would vanish
    const late = inflight.filter((x) => x.page === id && (!x.done || x.done > from));
    inflight = inflight.filter((x) => !x.done || x.done > from);
    C.page = r.page; C.objects = late.reduce((objs, x) => applyOps(objs, x.ops, id), r.objects || []);
    C.selected = C.selected.filter((id) => byId(id));
    render();
  }
  function fitAll() {
    const fs = E.frames().filter((f) => !f.hidden);
    const all = [...fs, ...C.objects.filter((o) => DRAWN.has(o.type) && !o.hidden)];
    if (!all.length) { Object.assign(E.view, { k: 0.5, tx: 80, ty: 80 }); E.apply(); return; }
    E.zoomToFrames(all);
  }

  // ── drawing ──
  const unsaved = new Set();                               // free objects put here and not yet on the server
  const drawCtx = { byId, assetUrl: cstore.assetUrl, freeUrl: cstore.freeUrl, unsaved };
  function render({ fresh = false } = {}) {
    if (!C.page) return;
    const seen = new Set();
    for (const o of C.objects) {
      if (!DRAWN.has(o.type)) continue;
      seen.add(o.id);
      const el = drawObject(els.get(o.id), o, drawCtx);
      if (!el.parentNode) E.world.appendChild(el);
      els.set(o.id, el);
    }
    for (const [id, el] of els) if (!seen.has(id)) { el.remove(); els.delete(id); }
    E.showObjects(C.page, C.objects.filter((o) => LIVE.has(o.type)), { fresh });
    markFrames();
    drawSel();
    emit("canvas-objects", { page: C.page.id, ids: C.objects.map((o) => o.id) });
  }
  // the temporary board (?board=, the hover check) shows round 2's frames only: the canvas page's drawings leave the
  // world while it is open, and come back with the page
  on("board-mode", (m) => {
    if (m === "canvas") return;
    for (const el of els.values()) el.remove();
    els.clear(); C.selected = []; drawSel();
  });
  // a loose element's frame takes its element's height (its page tells it, §15): the object follows here, not as a step
  on("loose-size", ({ frame, h }) => { const o = byId(frame.id); if (o && o.h !== h) { o.h = h; drawArrowsTied(); drawSel(); } });
  function drawArrowsTied() { for (const o of C.objects) if ((o.from || o.to) && els.get(o.id)) drawObject(els.get(o.id), o, drawCtx); }
  function markFrames() { for (const f of E.frames()) { const on = C.selected.includes(f.id); if (f.sel !== on) { f.sel = on; E.drawLabel(f); } } }

  // ── writing: applied here at once, then one step on the server ──
  async function commit(ops, label) {
    if (!ops.length || !C.page) return null;
    for (const op of ops) if (op.put) op.put = { by: "studio", at: new Date().toISOString(), page: C.page.id, ...op.put };
    const mine = ops.filter((o) => o.put || o.set || o.remove), step = { page: C.page.id, ops: mine, done: 0 };
    C.objects = applyOps(C.objects, mine, C.page.id);
    inflight.push(step);
    const free = ops.filter((o) => (o.put?.type === "free") || (o.set && byId(o.set.id)?.type === "free" && ("html" in o.set || "file" in o.set))).map((o) => (o.put || o.set).id);
    for (const id of free) unsaved.add(id);
    render();
    const r = await cstore.ops(ops, { label });
    step.done = ++answered;
    if (!r || r.ok === false || r.error || !asking) inflight = inflight.filter((x) => x !== step && (!x.done || asking));
    // the server has them now: their pages are asked for (a free object is always its route's page, §10)
    for (const id of free) { unsaved.delete(id); const f = els.get(id)?.querySelector("iframe.free[data-src]"); if (f && r && r.ok !== false && !r.error) { f.src = f.dataset.src; f.removeAttribute("data-src"); } }
    if (!r || r.ok === false || r.error) { toast(`Not kept: ${label}`, { kind: "err", detail: r?.error || "" }); await reload(); return r; }
    C.ownGen = Math.max(C.ownGen, r.gen || 0);
    if (r.history) { app.state.history = r.history; emit("history"); }
    if (r.pages) { C.pages = r.pages.slice().sort((a, b) => a.order - b.order); emit("canvas-pages", C.pages); const p = C.pages.find((x) => x.id === C.page.id); if (p) C.page = p; }
    return r;
  }
  const put = (objs, label) => commit([].concat(objs).map((o) => ({ put: { id: o.id || newId(o.type), z: o.z ?? nextZ(), ...o } })), label || `Added ${[].concat(objs).length === 1 ? [].concat(objs)[0].type : "objects"}`);
  const set = (id, fields, label) => commit([{ set: { id, ...fields } }], label || "Changed " + (byId(id)?.name || byId(id)?.type || "object"));
  const remove = (ids, label) => commit([].concat(ids).map((id) => ({ remove: id })), label || "Deleted");

  on("server", (ev) => {
    if (ev.type !== "canvas") return;
    if (ev.by === "studio" && ev.gen && ev.gen <= C.ownGen) return;     // our own step, already drawn
    loadPages();
    if (!C.page || ev.page == null || ev.page === C.page.id) reload();
  });

  // ── the selection of objects (the element selection is app.sel: selecting one clears the other) ──
  function select(ids, { add = false } = {}) {
    ids = [].concat(ids || []).filter((id) => byId(id));
    C.selected = add ? [...new Set([...C.selected, ...ids])] : ids;
    if (C.selected.length && sel.items.length) sel.clear();
    markFrames(); drawSel();
    emit("canvas-selection", selection());
  }
  const selection = () => C.selected.map(byId).filter(Boolean);
  on("selection", (s) => { if (s && s.items && s.items.length && C.selected.length) { C.selected = []; markFrames(); drawSel(); emit("canvas-selection", []); } });
  on("pick", (p) => { if (!p && C.selected.length) select([]); });

  // the outline, the handles, the size below it (with a gap: comment 30)
  const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  function boxOf(o) { const f = LIVE.has(o.type) ? frameOf(o.id) : null; return f ? { x: f.x, y: f.y, w: f.w, h: f.h } : (o.type === "line" || o.type === "arrow" || o.type === "path") && o.points ? { ...pointsBox(o.points) } : { x: o.x, y: o.y, w: o.w, h: o.h }; }
  function drawSel() {
    ui.textContent = "";
    if (E.mode() !== "canvas") return;
    const objs = selection();
    if (!objs.length) return;
    const c = E.canvas.getBoundingClientRect();
    const scr = (b) => { const p = toScreen(b.x, b.y); return { left: p.x - c.left, top: p.y - c.top, width: b.w * E.view.k, height: b.h * E.view.k }; };
    for (const o of objs) if (objs.length > 1) { const b = scr(boxOf(o)); ui.insertAdjacentHTML("beforeend", `<div class="cv-out" style="left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px"></div>`); }
    const all = boundsOf(objs.map(boxOf)), b = scr(all);
    const line = objs.length === 1 && (objs[0].type === "line" || objs[0].type === "arrow");
    let html = "";
    if (line) {
      const o = objs[0], pts = o.points || [[o.x, o.y], [o.x + o.w, o.y + o.h]];
      html += pts.map((p, i) => { const s = toScreen(p[0], p[1]); return i === 0 || i === pts.length - 1 ? `<div class="cv-h cv-pt" data-pt="${i}" style="left:${s.x - c.left}px;top:${s.y - c.top}px"></div>` : ""; }).join("");
    } else {
      html += `<div class="cv-out main" style="left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px">`
        + (objs.some((o) => o.locked) ? "" : HANDLES.map((h) => `<div class="cv-h" data-h="${h}"></div>`).join("")) + `</div>`;
    }
    const w = Math.round(all.w), h = Math.round(all.h);
    html += `<div class="cv-size" style="left:${b.left + b.width / 2}px;top:${b.top + b.height + 8}px">${w} × ${h}</div>`;
    ui.insertAdjacentHTML("beforeend", html);
  }

  // ── pointer: objects drawn here (shapes, text, sections…) ──
  E.world.addEventListener("pointerdown", (e) => {
    const el = e.target.closest(".obj"); if (!el || E.isSpace() || e.button === 2) return;
    if (e.button !== 0) return;
    const o = byId(el.dataset.obj); if (!o) return;
    if (C.tool !== "move" && C.tool !== "scale") return;           // a drawing tool draws over objects too (tools.js)
    e.stopPropagation(); e.preventDefault();
    E.canvas.focus({ preventScroll: true });
    pressObject(o, e);
  });
  E.world.addEventListener("dblclick", (e) => {
    const el = e.target.closest(".obj"); if (!el) return;
    const o = byId(el.dataset.obj);
    if (o && (o.type === "text" || o.type === "note" || o.type === "section")) editText(o);
  });
  // a frame's name: select the frame, drag it (comment 17)
  E.hooks.label = (f, e) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    E.canvas.focus({ preventScroll: true });
    if (f.draftRow) return pressDraftRow(f, e);
    const o = byId(f.id); if (o) pressObject(o, e);
  };
  function pressObject(o, e) {
    // a section's or a frame's child selected first stays selected when its parent is pressed again (Figma)
    if (e.shiftKey) { if (C.selected.includes(o.id)) select(C.selected.filter((x) => x !== o.id)); else select([o.id], { add: true }); return; }
    if (!C.selected.includes(o.id)) select([o.id]);
    startMove(e, e.altKey);
  }
  function pressDraftRow(f, e) {
    // a draft's frames laid out by the studio: moved by hand, they become frame objects (src.draft) where they stand
    const row = E.frames().filter((x) => x.rowId === f.rowId && x.draftRow);
    const objs = row.map((x) => ({ id: newId("frame"), type: "frame", src: { draft: f.row?.draft }, x: Math.round(x.x), y: Math.round(x.y), w: x.w, h: x.h, z: nextZ(), name: f.row?.title || "draft" }));
    commit(objs.map((o) => ({ put: o })), "Placed a draft on the canvas").then(() => { const mine = objs[row.indexOf(f)]; if (mine) select([mine.id]); });
  }

  // ── move: the selection (and what sits in a selected section) follows the pointer, snapped to the others' edges ──
  function startMove(e, dup) {
    const x0 = e.clientX, y0 = e.clientY;
    let moving = false, raf = 0, last = e;
    let subjects = [], start = new Map(), guides = [];
    const begin = () => {
      const ids = new Set(selection().filter((o) => !o.locked).map((o) => o.id));
      for (const o of C.objects) if (o.parent && ids.has(o.parent)) ids.add(o.id);
      subjects = [...ids].map(byId).filter(Boolean);
      if (!subjects.length) return false;
      start = new Map(subjects.map((o) => [o.id, { x: o.x, y: o.y, points: o.points && o.points.map((p) => p.slice()) }]));
      const others = C.objects.filter((o) => !ids.has(o.id) && !o.hidden);
      guides = { xs: others.flatMap((o) => { const b = boxOf(o); return [b.x, b.x + b.w / 2, b.x + b.w]; }), ys: others.flatMap((o) => { const b = boxOf(o); return [b.y, b.y + b.h / 2, b.y + b.h]; }) };
      C.busy++; document.body.classList.add("cv-moving");
      return true;
    };
    const frameNow = () => {
      raf = 0;
      const k = E.view.k;
      let dx = (last.clientX - x0) / k, dy = (last.clientY - y0) / k;
      if (last.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      // snap the selection's box to the others' edges and middles (6 px on screen)
      const sb = boundsOf(subjects.filter((o) => selection().includes(o)).map((o) => ({ ...boxOf({ ...o, ...start.get(o.id) }) })));
      const tol = 6 / k, lines = [];
      if (!last.metaKey && !last.ctrlKey) {
        const sx = [sb.x + dx, sb.x + sb.w / 2 + dx, sb.x + sb.w + dx].map((v) => snapTo(v, guides.xs, tol));
        const bx = sx.filter((s) => s.t != null).sort((a, b) => a.d - b.d)[0];
        if (bx) { dx += bx.v - [sb.x + dx, sb.x + sb.w / 2 + dx, sb.x + sb.w + dx][sx.indexOf(bx)]; lines.push({ x: bx.v }); }
        const sy = [sb.y + dy, sb.y + sb.h / 2 + dy, sb.y + sb.h + dy].map((v) => snapTo(v, guides.ys, tol));
        const by = sy.filter((s) => s.t != null).sort((a, b) => a.d - b.d)[0];
        if (by) { dy += by.v - [sb.y + dy, sb.y + sb.h / 2 + dy, sb.y + sb.h + dy][sy.indexOf(by)]; lines.push({ y: by.v }); }
      }
      dx = Math.round(dx); dy = Math.round(dy);
      for (const o of subjects) {
        const s = start.get(o.id);
        o.x = s.x + dx; o.y = s.y + dy;
        if (s.points) o.points = s.points.map((p) => [p[0] + dx, p[1] + dy]);
        const f = frameOf(o.id);
        if (f) { f.x = o.x; f.y = o.y; E.place(f); } else if (els.get(o.id)) drawObject(els.get(o.id), o, drawCtx);
      }
      drawArrowsTied(); drawSel(); drawGuides(lines);
      dropHint = intoFrameAt(last, subjects);
    };
    let dropHint = null;
    const move = (ev) => {
      last = ev;
      if (!moving) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < THRESHOLD) return; if (!begin()) return end(ev, true); moving = true; }
      if (!raf) raf = requestAnimationFrame(frameNow);
    };
    const end = async (ev, cancel) => {
      removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true); removeEventListener("keydown", key, true);
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      drawGuides([]); clearDropHint();
      if (!moving) return;
      document.body.classList.remove("cv-moving");
      C.busy = Math.max(0, C.busy - 1);
      if (cancel) { for (const o of subjects) { const s = start.get(o.id); o.x = s.x; o.y = s.y; if (s.points) o.points = s.points; } render(); return; }
      last = ev; frameNow(); clearDropHint();
      const moved = subjects.filter((o) => { const s = start.get(o.id); return s.x !== o.x || s.y !== o.y; });
      // dropped on a live frame: a loose element or a drawn shape becomes part of that page (§13, §15)
      if (dropHint && app.canvas.dropInto) { const done = await app.canvas.dropInto(dropHint, subjects.map((o) => ({ ...o, ...start.get(o.id) }))); if (done) { C.dirty = false; return; } }
      const ops = [];
      if (dup) {
        // ⌥-drag: copies where it was dropped, the originals back where they were
        const map = new Map(subjects.map((o) => [o.id, newId(o.type)]));
        for (const o of subjects) { const s = start.get(o.id); ops.push({ put: { ...o, id: map.get(o.id), parent: o.parent && map.get(o.parent) || o.parent, z: nextZ() } }); o.x = s.x; o.y = s.y; if (s.points) o.points = s.points; }
        render();
        await commit(ops, `Duplicated ${subjects.length === 1 ? nameOf(subjects[0]) : subjects.length + " objects"}`);
        select(subjects.filter((o) => C.selected.includes(o.id)).map((o) => map.get(o.id)));
      } else if (moved.length) {
        for (const o of moved) ops.push({ set: { id: o.id, x: o.x, y: o.y, ...(o.points ? { points: o.points } : {}) } });
        // into a section, or out of one: the smallest section that holds the object's whole box
        const secs = C.objects.filter((s) => s.type === "section" && !subjects.includes(s));
        for (const o of selection()) {
          if (o.type === "section") continue;
          const b = boxOf(o);
          const home = secs.filter((s) => b.x >= s.x && b.y >= s.y && b.x + b.w <= s.x + s.w && b.y + b.h <= s.y + s.h).sort((a, c) => a.w * a.h - c.w * c.h)[0];
          if ((home?.id || null) !== (o.parent || null)) { const op = ops.find((x) => x.set?.id === o.id) || (ops.push({ set: { id: o.id } }), ops[ops.length - 1]); op.set.parent = home ? home.id : null; }
        }
        await commit(ops, `Moved ${moved.length === 1 ? nameOf(moved[0]) : moved.length + " objects"}`);
      }
      if (C.dirty) { C.dirty = false; reload(); }
    };
    const up = (ev) => end(ev, false);
    const key = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopImmediatePropagation(); end(ev, true); } };
    addEventListener("pointermove", move, true); addEventListener("pointerup", up, true); addEventListener("keydown", key, true);
  }
  function drawGuides(lines) {
    for (const n of ui.querySelectorAll(".cv-guide")) n.remove();
    const c = E.canvas.getBoundingClientRect();
    for (const l of lines) {
      if (l.x != null) { const s = toScreen(l.x, 0); ui.insertAdjacentHTML("beforeend", `<div class="cv-guide v" style="left:${s.x - c.left}px"></div>`); }
      else { const s = toScreen(0, l.y); ui.insertAdjacentHTML("beforeend", `<div class="cv-guide h" style="top:${s.y - c.top}px"></div>`); }
    }
  }
  // a live frame under the pointer that the moved objects could go into (not one of them)
  function intoFrameAt(ev, subjects) {
    clearDropHint();
    const ok = subjects.length && subjects.every((o) => ["element", "rect", "ellipse", "text", "image"].includes(o.type));
    if (!ok) return null;
    const ids = new Set(subjects.map((o) => o.id));
    const hit = E.frames().find((f) => !ids.has(f.id) && f.state === "live" && f.kind !== "element" && f.doc() && (() => { const r = f.el.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom; })());
    if (!hit) return null;
    const r = hit.el.getBoundingClientRect(), k = E.view.k;
    const x = (ev.clientX - r.left) / k, y = (ev.clientY - r.top) / k;
    const els_ = subjects.map((o) => o);
    const t = app.canvas.dropTarget?.(hit, x, y, els_);
    if (t) app.canvas.drawDropTarget?.(hit, t);
    return t ? { frame: hit, x, y, target: t } : null;
  }
  const clearDropHint = () => { for (const n of document.querySelectorAll(".sk-st")) n.remove(); };

  // ── resize by the handles: a frame's page lays out again at every step, so fluid sizes follow (comment 33) ──
  ui.addEventListener("pointerdown", (e) => {
    const h = e.target.closest(".cv-h"); if (!h || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    if (h.dataset.pt != null) return dragPoint(e, +h.dataset.pt);
    startResize(e, h.dataset.h);
  });
  function startResize(e, handle) {
    const objs = selection().filter((o) => !o.locked);
    if (!objs.length) return;
    const b0 = boundsOf(objs.map(boxOf)), x0 = e.clientX, y0 = e.clientY;
    const starts = new Map(objs.map((o) => { const b = boxOf(o); return [o.id, { ...b, points: o.points && o.points.map((p) => p.slice()), size: o.size }]; }));
    let raf = 0, last = e, moved = false;
    C.busy++; document.body.classList.add("cv-resizing"); document.body.dataset.cvh = handle;
    const frameNow = () => {
      raf = 0;
      const k = E.view.k;
      let dx = (last.clientX - x0) / k, dy = (last.clientY - y0) / k;
      let { x, y, w, h } = b0;
      if (handle.includes("e")) w = b0.w + dx; if (handle.includes("w")) { w = b0.w - dx; x = b0.x + dx; }
      if (handle.includes("s")) h = b0.h + dy; if (handle.includes("n")) { h = b0.h - dy; y = b0.y + dy; }
      if (last.shiftKey && b0.w && b0.h) {                     // keep the ratio
        const r = b0.w / b0.h;
        if (handle === "n" || handle === "s") { w = h * r; x = b0.x + (b0.w - w) / 2; }
        else if (handle === "e" || handle === "w") { h = w / r; y = b0.y + (b0.h - h) / 2; }
        else { if (Math.abs(w / b0.w) > Math.abs(h / b0.h)) h = w / r; else w = h * r; if (handle.includes("w")) x = b0.x + b0.w - w; if (handle.includes("n")) y = b0.y + b0.h - h; }
      }
      if (last.altKey) { const cx = b0.x + b0.w / 2, cy = b0.y + b0.h / 2; w = Math.abs(w - b0.w) * 2 * Math.sign(w - b0.w) + b0.w; h = Math.abs(h - b0.h) * 2 * Math.sign(h - b0.h) + b0.h; x = cx - w / 2; y = cy - h / 2; }
      const min = objs.some((o) => o.type === "frame") ? 120 : 1;
      if (w < min) { if (handle.includes("w")) x -= min - w; w = min; }
      if (h < (objs.some((o) => o.type === "frame") ? 120 : 1)) { const m = objs.some((o) => o.type === "frame") ? 120 : 1; if (handle.includes("n")) y -= m - h; h = m; }
      const sx = w / (b0.w || 1), sy = h / (b0.h || 1);
      for (const o of objs) {
        const s = starts.get(o.id);
        o.x = Math.round(x + (s.x - b0.x) * sx); o.y = Math.round(y + (s.y - b0.y) * sy);
        o.w = Math.max(1, Math.round(s.w * sx)); o.h = Math.max(1, Math.round(s.h * sy));
        if (s.points) o.points = s.points.map((p) => [Math.round(x + (p[0] - b0.x) * sx), Math.round(y + (p[1] - b0.y) * sy)]);
        if (C.tool === "scale" && o.type === "text" && s.size) o.size = Math.max(4, Math.round(s.size * sy));
        if (o.type === "frame") o.preset = presetOf(o.w, o.h, app.state.sizes) || undefined;
        const f = frameOf(o.id);
        if (f) { f.x = o.x; f.y = o.y; f.w = o.w; if (o.type !== "element") f.h = o.h; E.place(f); }
        else if (els.get(o.id)) drawObject(els.get(o.id), o, drawCtx);
      }
      drawArrowsTied(); drawSel();
      moved = true;
      app.metrics.lastResize = { w: Math.round(w), h: Math.round(h), at: performance.now() };
    };
    const move = (ev) => { last = ev; if (!raf) raf = requestAnimationFrame(frameNow); };
    const up = async (ev) => {
      removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true);
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      C.busy = Math.max(0, C.busy - 1); document.body.classList.remove("cv-resizing"); delete document.body.dataset.cvh;
      if (!moved) return;
      last = ev; frameNow();
      await commit(objs.map((o) => ({ set: { id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, ...(o.points ? { points: o.points } : {}), ...(o.type === "text" ? { size: o.size } : {}), ...(o.type === "frame" ? { preset: o.preset || null } : {}) } })), `Resized ${objs.length === 1 ? nameOf(objs[0]) : objs.length + " objects"} to ${objs.length === 1 ? `${objs[0].w} × ${objs[0].h}` : ""}`.trim());
      if (C.dirty) { C.dirty = false; reload(); }
    };
    addEventListener("pointermove", move, true); addEventListener("pointerup", up, true);
  }
  function dragPoint(e, i) {
    const o = selection()[0]; if (!o) return;
    const pts = (o.points || [[o.x, o.y], [o.x + o.w, o.y + o.h]]).map((p) => p.slice());
    let raf = 0, last = e; C.busy++;
    const frameNow = () => {
      raf = 0; const p = toCanvas(last.clientX, last.clientY);
      pts[i] = [Math.round(p.x), Math.round(p.y)];
      Object.assign(o, pointsBox(pts), { points: pts.map((q) => q.slice()) });
      drawObject(els.get(o.id), o, drawCtx); drawSel();
    };
    const move = (ev) => { last = ev; if (!raf) raf = requestAnimationFrame(frameNow); };
    const up = async (ev) => {
      removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true);
      C.busy = Math.max(0, C.busy - 1); last = ev; frameNow();
      // an end let go over another object ties the arrow to it
      const tie = objectAt(ev.clientX, ev.clientY, [o.id]);
      const end = i === 0 ? "from" : "to";
      await commit([{ set: { id: o.id, points: o.points, x: o.x, y: o.y, w: o.w, h: o.h, [end]: tie ? { id: tie.id } : null } }], `Moved the ${i === 0 ? "start" : "end"} of ${nameOf(o)}`);
    };
    addEventListener("pointermove", move, true); addEventListener("pointerup", up, true);
  }
  /** the topmost object under a point of the screen (frames and drawn objects), leaving out some ids */
  function objectAt(cx, cy, not = []) {
    const p = toCanvas(cx, cy);
    return C.objects.filter((o) => !not.includes(o.id) && !o.hidden && o.type !== "line" && o.type !== "arrow").map((o) => [o, boxOf(o)])
      .filter(([, b]) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h).sort((a, b) => (b[0].z || 0) - (a[0].z || 0))[0]?.[0] || null;
  }

  // ── the marquee on the empty canvas: objects it touches (Figma; ⌘-drag: elements inside frames, structure.js) ──
  E.claimEmpty(({ e }) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.altKey || E.mode() !== "canvas") return false;
    if (C.tool !== "move" && C.tool !== "scale") return false;
    if (document.body.classList.contains("sk-commenting")) return false;
    return startMarquee(e);
  });
  function startMarquee(e) {
    const x0 = e.clientX, y0 = e.clientY, add = e.shiftKey, keep = add ? C.selected.slice() : [];
    let moved = false, raf = 0, last = e, box = null;
    const frameNow = () => {
      raf = 0;
      const c = E.canvas.getBoundingClientRect();
      const l = Math.min(x0, last.clientX), t = Math.min(y0, last.clientY), r = Math.max(x0, last.clientX), b = Math.max(y0, last.clientY);
      if (!box) { box = document.createElement("div"); box.className = "sk-marquee cv-mq"; ui.appendChild(box); }
      box.style.cssText = `left:${l - c.left}px;top:${t - c.top}px;width:${r - l}px;height:${b - t}px`;
      const p0 = toCanvas(l, t), p1 = toCanvas(r, b);
      const hits = C.objects.filter((o) => !o.hidden && !o.locked && !(o.parent && C.objects.some((s) => s.id === o.parent))).filter((o) => { const q = boxOf(o); return q.x < p1.x && q.x + q.w > p0.x && q.y < p1.y && q.y + q.h > p0.y; })
        // a section is taken only when the marquee holds it whole (else a drag inside a section would always take it)
        .filter((o) => o.type !== "section" || (o.x >= p0.x && o.y >= p0.y && o.x + o.w <= p1.x && o.y + o.h <= p1.y));
      C.selected = [...new Set([...keep, ...hits.map((o) => o.id)])];
      markFrames(); drawSel(); if (box && !box.parentNode) ui.appendChild(box);
    };
    const move = (ev) => { last = ev; if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < THRESHOLD) return; moved = true; if (!raf) raf = requestAnimationFrame(frameNow); };
    const up = (ev) => {
      removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true);
      if (raf) cancelAnimationFrame(raf);
      box?.remove();
      if (!moved) { if (!add) { select([]); sel.clear(); } return; }
      last = ev; frameNow(); box?.remove();
      if (C.selected.length) sel.clear();
      app.metrics.lastMarquee = { objects: C.selected.length };
      emit("canvas-selection", selection());
    };
    addEventListener("pointermove", move, true); addEventListener("pointerup", up, true);
    return true;
  }

  // ── text in place ──
  function editText(o) {
    const el = els.get(o.id); if (!el) return;
    const t = el.querySelector(o.type === "section" ? ".sec-name span" : ".txt, .note-in"); if (!t) return;
    el._editing = true;
    t.contentEditable = "plaintext-only"; t.spellcheck = false; t.focus();
    const r = document.createRange(); r.selectNodeContents(t); getSelection().removeAllRanges(); getSelection().addRange(r);
    const done = (save) => {
      t.removeEventListener("blur", blur); t.removeEventListener("keydown", key);
      t.contentEditable = "false"; el._editing = false; el._sig = null;
      const v = t.innerText.replace(/\n$/, "");
      const field = o.type === "section" ? "name" : "text";
      if (save && v !== (o[field] || "")) {
        const fields = { [field]: v };
        if (o.type === "text") { const k = E.view.k, bx = t.getBoundingClientRect(); fields.w = Math.max(o.w, Math.ceil(bx.width / k)); fields.h = Math.ceil(bx.height / k); }
        set(o.id, fields, `Edited the ${o.type === "section" ? "section's name" : o.type}`);
      } else render();
      E.canvas.focus({ preventScroll: true });
    };
    const blur = () => done(true);
    const key = (e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); done(true); } if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); done(true); } };
    t.addEventListener("blur", blur); t.addEventListener("keydown", key);
  }

  const nameOf = (o) => o.name || (o.type === "frame" ? `${(app.state.pages.find((p) => p.path === o.src?.page) || {}).title || "frame"} ${o.w} × ${o.h}` : o.type);

  const api = {
    pages: () => C.pages, page: () => C.page, open, reload, loadPages, fitAll,
    objects: () => C.objects, byId, selection, select, put, set, remove, commit, render, editText, objectAt, boxOf, nameOf,
    tool: () => C.tool,
    setTool(name) { if (C.tool === name) return; C.tool = name; E.setHand(name === "hand"); document.body.dataset.tool = name; emit("tool", name); },
    toCanvas, toScreen, nextZ, els, drawSel, ui, state: C,
  };
  return api;
}
