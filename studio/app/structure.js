// Selection and structure on the canvas (Tim's round 2, item 5): a marquee on the empty canvas (or ⌘-drag over a frame),
// ⌘D, a drag of the selection with an insertion line, ⌥-drag to duplicate, ⌘C / ⌘X / ⌘V (also across pages), Delete.
// Every gesture is one call of app.proto.edit (one step of the prototype, one undo): applied at once in every live frame
// of the page, then kept by the server. The rules (what a marquee takes, where a drop lands, the labels) are in
// structure-core.js; this file draws them and turns them into ops (CONTRACTS.md §3 structure ops).
//
// Anchors of a batch are taken one op at a time, each after the ops before it were applied in the frame (stage()):
// elements a helper writes share a key and differ by their place among it (anchor `n`), and a move or a delete changes
// that place for the ops that follow.
import { app, on, emit, toast } from "./state.js";
import { shell } from "./shell.js";
import { sel, pageOf } from "./selection.js";
import { proto } from "./proto.js";
import { anchorOf, describe, find, sameAnchor, ATTR } from "../kit/anchor.js";
import { forPage, newId } from "../kit/proto/ops.js";
import { marqueePick, dropAt, isNoop, topmost, afterDelete, labelFor, cleanHtml, enterable, childrenOf } from "./structure-core.js";

const THRESHOLD = 4;                      // px on screen before a press counts as a drag (below it a click is a click)
let board = null;
let clip = null;                          // ⌘C: { items: [{ page, anchor, html, name }], at }
const editing = () => app.mode === "edit";
const nameOf = (el) => { try { return describe(el).name; } catch { return el.tagName.toLowerCase(); } };
const skOf = (f) => { try { return f.win()?.__skProto || null; } catch { return null; } };
const madeAnchor = (page, p, el) => ({ page, k: null, src: null, items: [], n: 0, p, path: null, tag: el ? el.tagName.toLowerCase() : null, classes: [], text: "" });

// ── ops, staged one at a time in a frame ──
/**
 * Build a batch of ops in one frame: each maker(doc) returns an op (or null) whose anchors are read from the frame as
 * it is after the ops before it; each op is applied in that frame before the next maker runs. Returns the ops.
 */
function stage(frame, makers) {
  const sk = skOf(frame), doc = frame.doc();
  if (!sk || !doc) return [];
  const page = pageOf(frame), base = forPage(proto.ops, page), ops = [];
  for (const make of makers) {
    const op = make(doc, page);
    if (!op) continue;
    op.id = op.id || newId();
    ops.push(op);
    try { sk.apply({ ...sk.payload(), ops: [...base, ...ops] }); } catch (e) { console.error("studio: staging an op", e); }
  }
  return ops;
}
/** the element-scope styles of the prototype an element wears now (data-sk-s), as one props object */
function stylesOn(el) {
  const ids = (el.getAttribute(ATTR.style) || "").split(/\s+/).filter(Boolean);
  if (!ids.length) return null;
  const props = {};
  for (const op of proto.ops) if (ids.includes(op.id) && op.kind === "style" && op.scope === "element") Object.assign(props, op.props);
  return Object.keys(props).length ? props : null;
}
/**
 * A copy wears what its original wore: the prototype's element styles on the original and its descendants, given to the
 * copy and its descendants as style ops of their own (so changing the copy later leaves the original alone, as in Figma).
 * The copy's descendants are numbered in querySelectorAll order, as the applier numbers them.
 */
function carryStyles(orig, copyId, page) {
  const out = [];
  const all = [orig, ...orig.querySelectorAll("*")];
  all.forEach((el, i) => {
    const props = stylesOn(el);
    if (!props) return;
    const p = i === 0 ? `${copyId}:0` : `${copyId}:0/${i - 1}`;
    out.push({ kind: "style", scope: "element", targets: [madeAnchor(page, p, el)], props });
  });
  return out;
}
/** send a batch: applied in every live frame of its page now, kept by the server; the label is the step's name */
function send(ops, label) {
  if (!ops.length) return null;
  for (const o of ops) o.label = o.label || label;
  const t0 = performance.now();
  const done = proto.edit(ops, { label });
  app.metrics.lastStructure = { label, ops: ops.length, shownMs: Math.round(performance.now() - t0) };
  done.then((r) => { app.metrics.lastStructure.keptMs = Math.round(performance.now() - t0); return r; }).catch(() => {});
  return done;
}
/** the elements ops made, in a frame: duplicates and inserts are "<op id>:<n>" */
function madeIn(frame, ops) {
  const doc = frame.doc(); if (!doc) return [];
  const out = [];
  for (const op of ops) {
    if (op.kind !== "structure") continue;
    if (op.op === "duplicate") { const el = doc.querySelector(`[${ATTR.made}="${op.id}:0"]`); if (el) out.push(el); }
    if (op.op === "insert") out.push(...doc.querySelectorAll(`[${ATTR.made}^="${op.id}:"]:not([${ATTR.made}*="/"])`));
  }
  return out;
}

// ── what the selection is, as elements of one frame per page ──
/** the selection, grouped by page: [{ frame, page, els }] (each item found again in its own frame; ancestors win) */
function groups(items = sel.items) {
  const by = new Map();
  for (const it of items) {
    const f = it.frame, doc = f && f.doc && f.doc();
    if (!doc) continue;
    const page = pageOf(f);
    let g = by.get(page);
    if (!g) { g = { frame: f, page, els: [] }; by.set(page, g); }
    const el = g.frame === f && it.el.isConnected ? it.el : find(g.frame.doc(), it.anchor);
    if (el && el !== doc.documentElement && el !== doc.body && el !== doc.head) g.els.push(el);
  }
  for (const g of by.values()) g.els = topmost(g.els);
  return [...by.values()].filter((g) => g.els.length);
}
const selectMade = (frame, ops) => { const els = madeIn(frame, ops); if (els.length) sel.set(els.map((el) => [frame, el])); };

// ── ⌘D ──
function duplicate() {
  const gs = groups();
  if (!gs.length) return false;
  const names = [], all = [];
  for (const g of gs) {
    const ops = stage(g.frame, g.els.map((el) => (doc, page) => ({ kind: "structure", op: "duplicate", target: anchorOf(el, page) })));
    const styles = ops.flatMap((op, i) => carryStyles(g.els[i], op.id, g.page));
    names.push(...g.els.map(nameOf));
    all.push({ g, ops: [...ops, ...styles] });
  }
  const ops = all.flatMap((x) => x.ops);
  send(ops, labelFor("duplicated", names));
  const first = all[0];
  selectMade(first.g.frame, first.ops);
  return true;
}

// ── Delete ──
function remove(items = sel.items) {
  const gs = groups(items);
  if (!gs.length) return false;
  if (gs.some((g) => g.els.some((el) => el.localName === "body" || el.localName === "html"))) { toast("The page itself cannot be deleted", { kind: "err" }); return true; }
  const primary = gs.find((g) => sel.primary && g.frame === sel.primary.frame) || gs[0];
  const next = afterDelete(primary.els);
  const names = [], ops = [];
  for (const g of gs) {
    names.push(...g.els.map(nameOf));
    ops.push(...stage(g.frame, g.els.map((el) => (doc, page) => ({ kind: "structure", op: "delete", target: anchorOf(el, page) }))));
  }
  send(ops, labelFor("deleted", names));
  sel.set(next && next.isConnected ? [[primary.frame, next]] : []);
  return true;
}

// ── ⌘C ⌘X ⌘V ──
async function toClipboard(text) {
  try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; } } catch {}
  // no Clipboard API here (an insecure origin, a frame that has the focus, permission refused): the old way
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy");
    ta.remove(); board.canvas.focus({ preventScroll: true });
    return ok;
  } catch { return false; }
}
function copy({ quiet = false } = {}) {
  const gs = groups();
  if (!gs.length) return false;
  const items = gs.flatMap((g) => g.els.map((el) => { const r = el.getBoundingClientRect(); return { page: g.page, anchor: anchorOf(el, g.page), html: cleanHtml(el), name: nameOf(el), w: Math.round(r.width), h: Math.round(r.height), frameW: g.frame.w, vw: g.frame.w, vh: g.frame.h }; }));
  clip = { items, at: Date.now() };
  const text = items.map((i) => i.html).join("\n");
  toClipboard(text).then((ok) => {
    if (quiet) return;
    toast(`Copied ${labelFor("", items.map((i) => i.name)).trim()}${ok ? "" : " (in the studio only: the system clipboard refused)"}`, { ms: 1600 });
  });
  return true;
}
function cut() {
  if (!copy({ quiet: true })) return false;
  remove();
  return true;
}
/** where a paste lands, from the selected element: into it at the end when it has children to enter (and is not one
 *  of the copied elements or their sibling, as in Figma), else right after it */
function pasteTo(target, page, doc) {
  const el = target;
  const copied = (clip.items || []).filter((c) => c.page === page).map((c) => find(doc, c.anchor)).filter(Boolean);
  const nextTo = copied.some((c) => c === el || c.parentElement === el.parentElement);
  if (enterable(el) && !nextTo) return { into: el, to: (pg) => ({ parent: anchorOf(el, pg), before: null }) };
  // the element after the target now: every pasted element goes before it, so they land in their order
  let n = el.nextElementSibling;
  while (n && /^(script|style|template|link)$/.test(n.localName)) n = n.nextElementSibling;
  return { into: el.parentElement, to: (pg) => ({ parent: anchorOf(el.parentElement, pg), before: n ? anchorOf(n, pg) : null }) };
}
function paste() {
  if (!clip || !clip.items.length) { toast("Nothing copied yet: select elements and press ⌘C", { ms: 1800 }); return true; }
  const t = sel.primary;
  if (!t || !t.frame.doc()) return false;                                  // nothing selected: the canvas pastes it loose
  const frame = t.frame, doc = frame.doc(), page = pageOf(frame);
  const tEl = t.el.isConnected ? t.el : find(doc, t.anchor);
  if (!tEl || tEl === doc.documentElement) return true;
  const where = tEl === doc.body ? { into: doc.body, to: (pg) => ({ parent: anchorOf(doc.body, pg), before: null }) } : pasteTo(tEl, page, doc);
  const ops = stage(frame, clip.items.map((c) => (d, pg) => {
    const src = c.page === pg ? find(d, c.anchor) : null;
    // the same page and the source is still there, as it was copied: a duplicate (it follows the source); else the
    // HTML as it was (the source was cut or changed since, or its anchor now names a neighbour)
    if (src && cleanHtml(src) === c.html) return { kind: "structure", op: "duplicate", target: anchorOf(src, pg), to: where.to(pg) };
    return { kind: "structure", op: "insert", html: c.html, to: where.to(pg), from: c.anchor };
  }));
  const styles = ops.flatMap((op) => {
    if (op.op !== "duplicate") return [];
    const src = find(doc, op.target);
    return src ? carryStyles(src, op.id, page) : [];
  });
  const into = where.into && where.into !== tEl.parentElement ? nameOf(where.into) : null;
  send([...ops, ...styles], labelFor("pasted", clip.items.map((c) => c.name), { into }));
  selectMade(frame, ops);
  return true;
}

// ── drawing on the frames and over the board ──
function clearDrawn() { for (const n of document.querySelectorAll(".sk-st")) n.remove(); }
function drawIn(frame, cls, r, styleExtra = "") {
  const b = document.createElement("div");
  b.className = "hl sk-st " + cls;
  b.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;${styleExtra}`;
  frame.hl.appendChild(b);
  return b;
}
function drawOver(cls, r) {
  const c = board.canvas.getBoundingClientRect();
  const b = document.createElement("div");
  b.className = "sk-st " + cls;
  b.style.cssText = `left:${r.left - c.left}px;top:${r.top - c.top}px;width:${r.width}px;height:${r.height}px`;
  board.over.appendChild(b);
  return b;
}

// ── the marquee ──
function startMarquee(e, frame0) {
  const x0 = e.clientX, y0 = e.clientY, add = e.shiftKey;
  const from = frame0 ? board.elementAt(frame0, e) : null;            // ⌘-drag in a frame: inside what it started in
  let moved = false, raf = 0, last = e, hits = [];
  document.body.classList.add("sk-marqueeing");
  try { getSelection().removeAllRanges(); } catch {}
  const rectNow = () => ({ left: Math.min(x0, last.clientX), top: Math.min(y0, last.clientY), right: Math.max(x0, last.clientX), bottom: Math.max(y0, last.clientY) });
  const compute = () => {
    raf = 0;
    clearDrawn();
    const r = rectNow();
    drawOver("sk-marquee", { left: r.left, top: r.top, width: r.right - r.left, height: r.bottom - r.top });
    hits = [];
    const k = board.view.k;
    for (const f of board.live()) {
      if (f.hidden) continue;
      const fr = f.el.getBoundingClientRect();
      if (r.right <= fr.left || r.left >= fr.right || r.bottom <= fr.top || r.top >= fr.bottom) continue;
      const doc = f.doc(); if (!doc) continue;
      // the rectangle in the frame's page; what it takes is judged by what the frame shows of each element (a card
      // taller than the screen is taken by a marquee round the part of it in view)
      const local = { left: (r.left - fr.left) / k, top: (r.top - fr.top) / k, right: (r.right - fr.left) / k, bottom: (r.bottom - fr.top) / k };
      for (const el of marqueePick(doc, local, { left: 0, top: 0, right: f.w, bottom: f.h }, f === frame0 ? from : null)) { hits.push([f, el]); drawIn(f, "sk-mq", el.getBoundingClientRect()); }
    }
  };
  const move = (ev) => {
    last = ev;
    if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < THRESHOLD) return;
    moved = true;
    if (!raf) raf = requestAnimationFrame(compute);
  };
  const end = (ev, cancel) => {
    removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true); removeEventListener("pointercancel", onCancel, true); removeEventListener("keydown", key, true);
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    document.body.classList.remove("sk-marqueeing");
    if (cancel) { clearDrawn(); return; }
    if (!moved) {
      clearDrawn();
      // a click: on a frame it selects (as the board would have), on the empty canvas it clears
      if (frame0) { const el = board.elementAt(frame0, ev); if (el) emitPick(frame0, el, ev.shiftKey); }
      else if (!ev.shiftKey) sel.clear();
      return;
    }
    last = ev; compute(); clearDrawn();
    const t0 = performance.now();
    // the same element seen in two frames of its page is one element
    const keep = add ? sel.items.slice() : [];
    const anchors = keep.map((i) => i.anchor);
    const pairs = [];
    for (const [f, el] of hits) {
      const a = anchorOf(el, pageOf(f));
      if (anchors.some((b) => sameAnchor(a, b))) continue;
      anchors.push(a); pairs.push([f, el]);
    }
    if (!pairs.length && !add) { sel.clear(); return; }
    sel.set([...keep, ...pairs]);
    app.metrics.lastMarquee = { elements: sel.items.length, ms: Math.round(performance.now() - t0) };
  };
  const up = (ev) => end(ev, false);
  const onCancel = (ev) => end(ev, true);
  const key = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopImmediatePropagation(); end(ev, true); } };
  addEventListener("pointermove", move, true); addEventListener("pointerup", up, true); addEventListener("pointercancel", onCancel, true); addEventListener("keydown", key, true);
  return true;
}
// a click the structure part took on a frame is still a click: the same "pick" the board would have sent (main.js)
const emitPick = (frame, el, add) => emit("pick", { frame, el, add });

// ── drag to move, ⌥-drag to duplicate ──
function selectedAncestor(frame, el) {
  const sels = board.selectedIn(frame);
  for (let n = el; n; n = n.parentElement) if (sels.includes(n)) return n;
  return null;
}
function startDrag(e, frame0, el0) {
  const x0 = e.clientX, y0 = e.clientY, page = pageOf(frame0);
  let moving = false, raf = 0, last = e, target = null, overFrame = null, subjects = [], anchors = [], ghosts = [], badge = null;
  const begin = () => {
    subjects = topmost(board.selectedIn(frame0).filter((el) => el !== el.ownerDocument.body && el !== el.ownerDocument.documentElement));
    if (!subjects.length) return false;
    anchors = subjects.map((el) => anchorOf(el, page));
    board.setHover(null, null);
    document.body.classList.add("sk-dragging");
    const fr = frame0.el.getBoundingClientRect(), k = board.view.k;
    ghosts = subjects.map((el) => { const r = el.getBoundingClientRect(); return { r: { left: fr.left + r.left * k, top: fr.top + r.top * k, width: r.width * k, height: r.height * k } }; });
    return true;
  };
  const compute = () => {
    raf = 0;
    clearDrawn();
    const dup = !!last.altKey;
    document.body.classList.toggle("sk-dup", dup);
    const dx = last.clientX - x0, dy = last.clientY - y0;
    for (const g of ghosts) drawOver("sk-ghost" + (dup ? " dup" : ""), { left: g.r.left + dx, top: g.r.top + dy, width: g.r.width, height: g.r.height });
    target = null; overFrame = null;
    const hit = board.frameAt(last.clientX, last.clientY);
    if (hit && hit.frame.state === "live" && pageOf(hit.frame) === page) {
      const f = hit.frame, doc = f.doc();
      const els = f === frame0 ? subjects : anchors.map((a) => find(doc, a)).filter(Boolean);
      const t = doc && els.length ? dropAt(doc, hit.x, hit.y, els) : null;
      if (t && !els.some((d) => d === t.parent || d.contains(t.parent))) {
        target = { ...t, els }; overFrame = f;
        if (t.parent !== doc.body) drawIn(f, "sk-drop", t.parent.getBoundingClientRect());
        if (t.line) {
          const L = t.line;
          drawIn(f, "sk-ins " + (L.axis === "x" ? "v" : "h"), { left: L.x, top: L.y, width: L.w, height: L.h });
        } else drawIn(f, "sk-into", t.box);
      }
    }
    const what = labelFor("", subjects.map(nameOf)).trim();
    const where = target ? (target.into || target.parent !== subjects[0].parentElement ? ` → ${nameOf(target.parent)}` : "") : "";
    badge = drawOver("sk-badge" + (dup ? " dup" : ""), { left: last.clientX + 14, top: last.clientY + 16, width: 0, height: 0 });
    badge.textContent = `${dup ? "+ " : ""}${what}${where}`;
  };
  const move = (ev) => {
    last = ev;
    if (!moving) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < THRESHOLD) return;
      if (!begin()) { end(ev, true); return; }
      moving = true;
    }
    if (!raf) raf = requestAnimationFrame(compute);
  };
  const keyChange = (ev) => {
    if (ev.key === "Escape" && (ev.type === "keydown")) { ev.preventDefault(); ev.stopImmediatePropagation(); end(ev, true); return; }
    if (ev.key === "Alt" && moving) { last = Object.assign({}, { clientX: last.clientX, clientY: last.clientY, altKey: ev.type === "keydown" }); if (!raf) raf = requestAnimationFrame(compute); }
  };
  const end = (ev, cancel) => {
    removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true); removeEventListener("pointercancel", onCancel, true);
    removeEventListener("keydown", keyChange, true); removeEventListener("keyup", keyChange, true);
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    document.body.classList.remove("sk-dragging", "sk-dup");
    if (cancel) { clearDrawn(); return; }
    if (!moving) { clearDrawn(); emitPick(frame0, el0, false); return; }
    last = ev; compute(); clearDrawn();
    if (!target) return;
    commitDrop(overFrame, target, !!ev.altKey);
  };
  const up = (ev) => end(ev, false);
  const onCancel = (ev) => end(ev, true);
  addEventListener("pointermove", move, true); addEventListener("pointerup", up, true); addEventListener("pointercancel", onCancel, true);
  addEventListener("keydown", keyChange, true); addEventListener("keyup", keyChange, true);
  return true;
}
/** a drop: one move op per element (or a duplicate with `to`, ⌥), in document order, each placed before the same
 *  element, so they land together in their order. The moved elements (or the copies) become the selection. */
function commitDrop(frame, t, dup) {
  const { els, parent, before } = t;
  if (!dup && isNoop(els, parent, before)) return;
  const names = els.map(nameOf);
  const changesParent = els.some((el) => el.parentElement !== parent);
  const into = changesParent ? nameOf(parent) : null;
  const ops = stage(frame, els.map((el) => (doc, page) => ({
    kind: "structure", op: dup ? "duplicate" : "move", target: anchorOf(el, page),
    to: { parent: anchorOf(parent, page), before: before ? anchorOf(before, page) : null },
  })));
  const page = pageOf(frame);
  const styles = dup ? ops.flatMap((op, i) => carryStyles(els[i], op.id, page)) : [];
  send([...ops, ...styles], labelFor(dup ? "duplicated" : "moved", names, { into }));
  if (dup) selectMade(frame, ops);
  else sel.set(els.map((el) => [frame, el]));
}

// ── the API other parts use (the layers panel moves with the same ops) ──
/**
 * app.structure = {
 *   move(frame, els, { parent, before }, { duplicate }) — the drop of a drag, from anywhere (layers): one step
 *   duplicate() · remove(items?) · copy() · cut() · paste() — the keys' actions on the selection
 *   dropAt(doc, x, y, els) — where a drag would land (structure-core.js)
 *   clipboard() — what ⌘C keeps: { items: [{ page, anchor, html, name }] } | null
 * }
 */
export const structure = {
  move: (frame, els, to, { duplicate: dup = false } = {}) => commitDrop(frame, { els: topmost(els), parent: to.parent, before: to.before || null }, dup),
  duplicate, remove, copy, cut, paste, dropAt, wrap, insertDrawn, insertHtml,
  clipboard: () => clip,
};

// ── wrap in a container (comment 45): a <div> where the first element was, the elements moved into it; one step ──
function wrap() {
  const gs = groups();
  if (!gs.length) return false;
  const g = gs.find((x) => sel.primary && x.frame === sel.primary.frame) || gs[0];
  const els = g.els.slice().sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const parent = els[0].parentElement;
  if (!parent || els.some((el) => el.localName === "body")) return false;
  const insId = newId();
  const ops = stage(g.frame, [
    (doc, page) => ({ id: insId, kind: "structure", op: "insert", html: "<div></div>", to: { parent: anchorOf(parent, page), before: anchorOf(els[0], page) } }),
    ...els.map((el) => (doc, page) => {
      const box = doc.querySelector(`[${ATTR.made}="${insId}:0"]`);
      return box ? { kind: "structure", op: "move", target: anchorOf(el, page), to: { parent: anchorOf(box, page), before: null } } : null;
    }),
  ]);
  if (ops.length < 2) return false;
  send(ops, labelFor("wrapped", els.map(nameOf)));
  const box = g.frame.doc()?.querySelector(`[${ATTR.made}="${insId}:0"]`);
  if (box) sel.set([[g.frame, box]]);
  return true;
}

/** a drawn shape, text or image put into a live frame's page (CONTRACTS.md §13): an insert where the drop or the
 *  drag's start lands, and an element style of its drawn size and fill (off the system, marked); one step.
 *  what: { type: "rect" | "ellipse" | "text" | "image", w, h, fill?, text?, src? } */
function insertDrawn(frame, x, y, what) {
  const doc = frame.doc(); if (!doc) return null;
  const t = dropAt(doc, x, y, []);
  if (!t) return null;
  const html = what.type === "text" ? `<p>${escHtml(what.text || "Text")}</p>` : what.type === "image" ? `<img src="${escHtml(what.src || "")}" alt="">` : "<div></div>";
  const props = {};
  const px = (v) => ({ value: Math.round(v) + "px", off: true });
  if (what.type !== "text") { props.width = px(what.w); props.height = px(what.h); }
  if (what.type === "rect" || what.type === "ellipse") props["background-color"] = { value: what.fill || "#d9d9d9", off: true };
  if (what.type === "ellipse") props["border-radius"] = { value: "50%" };
  if (what.type === "text" && what.size) props["font-size"] = px(what.size);
  if (what.type === "text" && what.color) props.color = { value: what.color, off: true };
  const page = pageOf(frame);
  const ops = stage(frame, [(d, pg) => ({ kind: "structure", op: "insert", html, to: { parent: anchorOf(t.parent, pg), before: t.before ? anchorOf(t.before, pg) : null } })]);
  if (!ops.length) return null;
  const made = doc.querySelector(`[${ATTR.made}="${ops[0].id}:0"]`);
  if (Object.keys(props).length) ops.push({ id: newId(), kind: "style", scope: "element", targets: [made ? anchorOf(made, page) : madeAnchor(page, `${ops[0].id}:0`, null)], props });
  const name = { rect: "rectangle", ellipse: "ellipse", text: "text", image: "image" }[what.type];
  send(ops, `${name} drawn into ${nameOf(t.parent)}`);
  if (made) sel.set([[frame, made]]);
  // a text drawn with T: typed into at once, as in Figma; what is typed is a text op of the new element (a step of its own)
  if (what.type === "text" && what.edit && made) typeInto(frame, `${ops[0].id}:0`, page);
  return ops;
}
/** the element an insert made (`<op id>:0`) editable in its frame until Enter, Esc or a click elsewhere; its words
 *  then go into the prototype as a text op. Looked up again when it ends: the frame may have drawn it anew meanwhile */
function typeInto(frame, madeId, page) {
  const doc = frame.doc(), win = frame.win(); if (!doc || !win) return;
  const el = doc.querySelector(`[${ATTR.made}="${madeId}"]`); if (!el) return;
  const was = el.textContent;
  el.contentEditable = "plaintext-only"; el.spellcheck = false;
  el.focus({ preventScroll: true });
  const r = doc.createRange(); r.selectNodeContents(el); win.getSelection().removeAllRanges(); win.getSelection().addRange(r);
  const key = (e) => { if (e.isComposing) return; if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) { e.preventDefault(); e.stopPropagation(); el.blur(); } };
  const done = () => {
    el.removeEventListener("keydown", key, true); el.removeEventListener("blur", done);
    const v = el.innerText.replace(/\s+$/, "");
    el.removeAttribute("contenteditable");
    const now = doc.querySelector(`[${ATTR.made}="${madeId}"]`) || el;
    // the words go back to what the insert made before the op is applied, so the op's undo returns to them (and an
    // emptied text is never left empty: no op, the drawn text stays)
    el.textContent = was; if (now !== el) now.textContent = was;
    if (v && v !== was) send([{ id: newId(), kind: "text", target: anchorOf(now, page), text: v }], `text «${v.length > 30 ? v.slice(0, 29) + "…" : v}»`);
  };
  el.addEventListener("keydown", key, true); el.addEventListener("blur", done);
}
/** HTML (a loose element, an asset) put into a live frame's page at (x, y): an insert, from its anchor when it has one */
function insertHtml(frame, x, y, html, from, label) {
  const doc = frame.doc(); if (!doc) return null;
  const t = dropAt(doc, x, y, []);
  if (!t) return null;
  const ops = stage(frame, [(d, pg) => ({ kind: "structure", op: "insert", html, to: { parent: anchorOf(t.parent, pg), before: t.before ? anchorOf(t.before, pg) : null }, ...(from ? { from } : {}) })]);
  if (!ops.length) return null;
  send(ops, label || labelFor("put", [nameOf(t.parent)]));
  selectMade(frame, ops);
  return ops;
}
const escHtml = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function init() {
  if (board) return;
  board = app.board;
  shell.sheet("structure.css");
  app.structure = structure;
  // a drag on the empty canvas draws a marquee; panning stays on Space-drag, the middle button and the trackpad
  const tool = () => document.body.classList.contains("sk-commenting");   // another tool has the pointer (comments' C)
  // with ⌘ held (Figma's deep select): the elements inside the frames; a plain drag selects canvas objects (canvas.js);
  // the temporary board (round 2's) has no objects: there a plain drag takes elements as before
  board.claimEmpty(({ e }) => (e.button === 0 && !e.altKey && !tool() && editing() && (e.metaKey || e.ctrlKey || board.mode() !== "canvas") ? startMarquee(e, null) : false));
  board.claim(({ frame, el, e }) => {
    if (e.button !== 0 || tool()) return false;
    if (e.metaKey || e.ctrlKey) return startMarquee(e, frame);          // ⌘-drag: a marquee over a frame
    if (e.shiftKey || !el) return false;                                  // ⇧-click: the board's add / take away
    if (!selectedAncestor(frame, el)) return false;                       // an unselected element: the board selects it
    return startDrag(e, frame, el);
  });
  const k = (combo, fn, help) => shell.key(combo, fn, { when: editing, help });
  k("mod+d", () => duplicate(), "Duplicate the selection (⌥-drag: duplicate where you drop it)");
  shell.key("mod+c", () => (sel.items.length ? copy() : false), { when: () => editing() && !textSelected(), help: "Copy the selection (also its HTML, to the system clipboard)" });
  shell.key("mod+x", () => (sel.items.length ? cut() : false), { when: () => editing() && !textSelected(), help: "Cut the selection" });
  shell.key("mod+v", () => (sel.items.length ? paste() : false), { when: editing, help: "Paste after the selection, or into a selected container (also on another page)" });
  k(["delete", "backspace"], () => (sel.items.length ? remove() : false), "Delete the selection");
}
const textSelected = () => { const s = getSelection(); return !!s && !s.isCollapsed && String(s).trim().length > 0; };

if (app.board) init(); else on("ready", init);
