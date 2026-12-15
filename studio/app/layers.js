// The layers (CONTRACTS.md §8: shell.left "layers"): the tree of a page of the board, as a designer reads it. Each
// element is named by its block and element («hero › link»), its text when it has no class, or its tag; siblings with
// the same source key are one group («25 × card»); elements hidden at the tree's screen are dimmed, and those that show
// at some screens only are marked («from 768»). It follows the canvas both ways: a row hovered marks the element in
// every frame, a click selects, a selection on the canvas opens and scrolls to its row. A row dragged to another place
// is a structure op of the prototype (a move), which the applier shows in every frame of the page.
//
// The tree is the DOM of one live frame (the selection's, else the first live frame of the chosen page), built lazily
// (a node's children only when it is opened) and drawn as a virtual list: qq's catalog has some 2500 elements. Anchors
// (anchor.js) are made only when one is needed (hover, click, drop), never for the whole tree.
import { mountComponentsList } from "./components-list.js";
import "./assets.js";                                                   // the Assets tab (24), beside Layers
import "./data.js";                                                     // the Data tab (47)
import { app, on, esc, store } from "./state.js";
import { shell } from "./shell.js";
import { anchorOf, describe, find } from "../kit/anchor.js";
import { rootOf, kidsOf, rowsOf, hasKids, allBelow, pathTo, search, dropAt, screensMark, kindOf, isLayer } from "./layers-tree.js";

const ROW = 24, INDENT = 12, PAD = 8, OVERSCAN = 8;

const ICONS = {
  container: `<path d="M5 2.5v11M11 2.5v11M2.5 5h11M2.5 11h11" />`,
  text: `<path d="M3.5 4V3h9v1M8 3v10M6 13h4" />`,
  image: `<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="m3 11.5 3.2-3.2 2.3 2.3 1.6-1.6 2.9 2.9"/><circle cx="10.5" cy="6" r="1"/>`,
  svg: `<path d="M3 13c1.5-6 4-9 10-10M3 13l2.2-.6M13 3l-.6 2.2"/><circle cx="3" cy="13" r="1.2"/><circle cx="13" cy="3" r="1.2"/>`,
  link: `<path d="M7 9a2.5 2.5 0 0 0 3.5 0l2-2A2.5 2.5 0 0 0 9 3.5l-.8.8M9 7a2.5 2.5 0 0 0-3.5 0l-2 2A2.5 2.5 0 0 0 7 12.5l.8-.8"/>`,
  button: `<rect x="2" y="4.5" width="12" height="7" rx="3.5"/><path d="M6 8h4"/>`,
  repeat: `<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1"/><rect x="9" y="9" width="4.5" height="4.5" rx="1"/>`,
};
const icon = (k) => `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">${ICONS[k] || ICONS.container}</svg>`;
const CHEVRON = `<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M3.5 2 6.5 5l-3 3" /></svg>`;

const L = {
  pane: null, scroller: null, sizer: null, list: null, line: null, pick: null, q: null, count: null, empty: null,
  rowId: null,              // the board row (page) the tree shows; null: the board's first
  frame: null,              // the live frame whose DOM the tree is
  root: null, index: new WeakMap(), rows: [], drawn: new Map(),
  openBy: new Map(),        // row id → Set of open node keys (kept across rebuilds)
  scrollBy: new Map(),      // row id → the list's scroll
  query: "", found: null,
  cursor: null,             // the focused row's key
  selEls: new Set(), selAnc: new Set(), hoverEl: null,
  protoEls: new Set(),
  names: new WeakMap(), anchors: new WeakMap(), vis: new Map(), visWas: new Map(), others: new Map(),
  mo: null, timer: 0, drag: null,
  stats: { nodes: 0, buildMs: 0, drawMs: 0, fullMs: 0 },
};
const board = () => app.board;
/** an element of the page the tree's frame shows now (a reloaded frame's old elements still say isConnected) */
const here = (el) => !!el && el.isConnected && !!L.frame && el.ownerDocument === L.frame.doc();
/** the tree is of the frame's current document */
const fresh = () => !!L.root && here(L.root.el);
const openSet = () => { const id = curRow(); if (!L.openBy.has(id)) L.openBy.set(id, new Set()); return L.openBy.get(id); };
/** a frame's row: the board's row id (round 2), else the page it shows (the canvas's frames) */
const rowOf = (f) => (f ? f.rowId ?? f.page : null);
const rowsNow = () => { const b = board(); const rows = typeof b?.rows === "function" ? b.rows() || [] : []; if (rows.length) return rows; const seen = new Map(); for (const f of b?.live?.() || []) if (!seen.has(rowOf(f))) seen.set(rowOf(f), { id: rowOf(f), page: f.page, title: null, kind: "page" }); return [...seen.values()]; };
// the canvas's open page decides first; then the last chosen; then the first
const curRow = () => { const rows = rowsNow(); return rows.some((r) => r.id === L.rowId) ? L.rowId : rows[0]?.id ?? null; };
const pageKeyOf = (f) => board().pageKey(f);

// ── names ──

/** what describe() names, without its count of the repeats around a data item (a scan of the whole page per item:
 *  a third of a second for qq's catalog): a detached copy without the item's mark, its text kept for a leaf */
function nameable(el) {
  if (!el.hasAttribute("data-sk-item")) return el;
  const c = el.cloneNode(!el.children.length);
  c.removeAttribute("data-sk-item");
  return c;
}
/** a group's name: what its members are («li», «card»), never the first one's text */
function groupName(n) {
  const el = n.members[0];
  let name; try { name = describe(nameable(el)).name; } catch { name = ""; }
  if (/^«/.test(name) || !name) name = el.tagName.toLowerCase();
  return `${n.members.length} × ${name}`;
}
/** the layer's name: describe()'s, and for an element without a class whose text is short, that text */
function nameOf(el) {
  let n = L.names.get(el);
  if (n) return n;
  try { n = describe(nameable(el)).name; } catch { n = el.tagName.toLowerCase(); }
  if (n === el.tagName.toLowerCase() && el.children.length) {
    // its text, when it is short and in one or two pieces («Корзина 0»), each piece apart (textContent runs them together)
    const parts = [], walk = el.ownerDocument.createTreeWalker(el, 4);
    for (let t = walk.nextNode(); t && parts.length < 3; t = walk.nextNode()) { const s = t.data.trim().replace(/\s+/g, " "); if (s) parts.push(s); }
    const t = parts.join(" ");
    if (parts.length && parts.length <= 2 && t.length <= 32) n = `«${t}»`;
  }
  L.names.set(el, n);
  return n;
}
const anchorFor = (el) => { let a = L.anchors.get(el); if (!a) { a = anchorOf(el, pageKeyOf(L.frame)); L.anchors.set(el, a); } return a; };
const fileOf = (ptr) => String(ptr || "").split("#")[0].split("/").pop();

// ── which frame ──

/** the frame the tree shows: the one it has while it lives, else the first live frame of the row (board sizes before
 *  the «any screen» frame) */
function pickFrame() {
  const b = board(); if (!b) return null;
  const id = curRow();
  const live = b.live().filter((f) => rowOf(f) === id && !f.hidden && f.doc()?.body);
  const sized = live.find((f) => f.kind !== "scrub");
  // the «any screen» frame changes its size with the dock: kept only while it is the selection's
  if (L.frame && live.includes(L.frame) && (L.frame.kind !== "scrub" || !sized || app.sel?.primary?.frame === L.frame)) return L.frame;
  return sized || live[0] || null;
}
function setFrame(f, { force = false } = {}) {
  if (f === L.frame && !force && fresh()) return false;
  if (!f || !L.frame || rowOf(f) !== rowOf(L.frame)) { L.vis = new Map(); L.visWas = new Map(); }   // another page: its own marks
  L.frame = f;
  rebuild();
  return true;
}

// ── building ──

function observe() {
  L.mo?.disconnect(); L.mo = null;
  const doc = L.frame?.doc(); if (!doc?.body) return;
  const win = L.frame.win();
  // structure only: the countdown, the hero's animation and the applier's marks write attributes and text, not elements
  L.mo = new win.MutationObserver((list) => {
    for (const m of list) for (const n of [...m.addedNodes, ...m.removedNodes]) if (n.nodeType === 1 && isLayer(n)) { schedule(); return; }
  });
  L.mo.observe(doc.body, { childList: true, subtree: true });
}
function schedule(ms = 120) { clearTimeout(L.timer); L.timer = setTimeout(() => refresh(), ms); }

/** read the tree again from the frame (kept: what was open, the focused row, the scroll) */
function rebuild() {
  const t0 = performance.now();
  L.root = null; L.index = new WeakMap(); L.names = new WeakMap(); L.anchors = new WeakMap(); L.others = new Map();
  forgetVis();
  const doc = L.frame?.doc();
  if (doc?.body) {
    L.root = rootOf(doc.body);
    readProto();
    readSelection();
  }
  observe();
  layout();
  L.stats.buildMs = Math.round((performance.now() - t0) * 10) / 10;
  L.stats.builds = (L.stats.builds || 0) + 1;
  drawPicker();
}

/** the elements of this page that the prototype changed or made */
function readProto() {
  L.protoEls = new Set();
  const doc = L.frame?.doc(); if (!doc) return;
  const page = pageKeyOf(L.frame);
  for (const op of app.proto?.ops || []) {
    for (const a of [...(op.targets || []), op.target].filter(Boolean)) {
      if (a.page !== page) continue;
      const el = find(doc, a); if (el) L.protoEls.add(el);
    }
  }
}

/** the rows to show now: the open tree, or the search's hits with their ancestors */
function layout() {
  const t0 = performance.now();
  if (!L.root) { L.rows = []; L.found = null; draw(); return; }
  if (L.query) {
    L.found = search(L.root, L.query, (el, n) => (n?.group ? groupName(n) : nameOf(el)), L.index);
    L.rows = rowsOf(L.root, null, L.index, { force: L.found.open, only: L.found.show });
  } else {
    L.found = null;
    // a page seen for the first time with one wrapper at the top (qq's div.page): that one open, as Figma opens a frame
    const open = openSet(), top = kidsOf(L.root, L.index);
    if (!open.size && !open.seen && top.length === 1) open.add(top[0].key);
    open.seen = true;
    L.rows = rowsOf(L.root, open, L.index);
  }
  L.stats.nodes = countBuilt();
  draw();
  L.stats.drawMs = Math.round((performance.now() - t0) * 10) / 10;
}
const countBuilt = () => { let n = 0; const walk = (x) => { if (!x.kids) return; for (const k of x.kids) { n++; walk(k); } }; if (L.root) walk(L.root); return n; };

/** refresh: the right frame (it may have slept or gone), and the tree read again */
function refresh() {
  const f = pickFrame();
  if (f !== L.frame || !fresh()) setFrame(f, { force: true });
  else rebuild();
}

// ── drawing ──

const isOpen = (n) => (L.found ? L.found.open.has(n) : openSet().has(n.key));

function rowHTML(n, i) {
  const el = n.group ? n.members[0] : n.el;
  const kids = hasKids(n), open = kids && isOpen(n);
  const cls = ["ly-row"];
  let sel = false;
  if (n.group) {
    const inSel = n.members.filter((m) => L.selEls.has(m)).length;
    if (inSel === n.members.length) cls.push("sel"); else if (inSel || n.members.some((m) => L.selAnc.has(m))) cls.push("insel");
    if (n.members.some((m) => L.protoEls.has(m) || m.hasAttribute("data-sk-p"))) cls.push("proto");
  } else {
    if (L.selEls.has(el)) { cls.push("sel"); sel = true; } else if (L.selAnc.has(el)) cls.push("insel");
    if (L.protoEls.has(el)) cls.push("proto");
    if (el.closest("[data-sk-p]")) cls.push("proto", "made");
  }
  if (n.key === L.cursor) cls.push("cursor");
  if (L.hoverEl && (n.group ? n.members.includes(L.hoverEl) : n.el === L.hoverEl)) cls.push("chover");
  if (L.found?.hits.has(n)) cls.push("hit");
  const v = L.vis.get(n.key) || L.visWas.get(n.key);
  if (v?.hidden) cls.push("hidden");
  const kind = n.group ? "repeat" : kindOf(el);
  const name = mark(n.group ? groupName(n) : nameOf(el));
  let meta = "", title = n.group ? groupName(n) : nameOf(el);
  const src = el.getAttribute("data-sk");
  if (n.group) {
    const from = fileOf(el.getAttribute("data-sk-item"));
    if (from) { meta = `<span class="ly-meta">${esc(from)}</span>`; title += `, from ${from}`; }
  } else if (n.parent?.group) {
    const ik = (el.getAttribute("data-sk-ik") || "").replace(/^[^=]*=/, "");
    const i = n.parent.members.indexOf(el) + 1, of = n.parent.members.length, from = fileOf(el.getAttribute("data-sk-item"));
    title += ` · ${i} of ${of}${from ? `, from ${from}` : ""}`;
    if (ik && !nameOf(el).includes(ik)) meta = `<span class="ly-meta">${esc(ik)}</span>`;
  }
  if (el.closest("[data-sk-p]")) title += " · made in the prototype";
  else if (L.protoEls.has(el)) title += " · changed in the prototype";
  if (!src && !el.closest("[data-sk-p]") && !n.group) title += " · written by a script";
  if (src) title += `\n${src}`;
  if (v?.hidden) title += `\nHidden at ${L.frame.w}: ${v.hidden}`;
  const scr = v?.mark ? `<span class="ly-scr" title="${esc(v.mark.title)}">${esc(v.mark.text)}</span>` : "";
  const depth = Math.max(0, n.depth);
  return `<div class="${cls.join(" ")}" role="treeitem" id="ly-r${i}" data-i="${i}" aria-level="${depth + 1}"${kids ? ` aria-expanded="${open}"` : ""} aria-selected="${sel}" style="top:${i * ROW}px" title="${esc(title)}">`
    + `<span class="ly-guides" style="width:${depth * INDENT}px"></span>`
    + `<span class="ly-tw${kids ? "" : " none"}${open ? " open" : ""}" data-tw="1">${kids ? CHEVRON : ""}</span>`
    + `<span class="ly-ic ly-ic--${kind}">${icon(kind)}</span>`
    + `<span class="ly-name">${name}</span>${scr}${meta}</div>`;
}
/** the search's words marked in a name */
function mark(name) {
  const e = esc(name);
  if (!L.query) return e;
  const words = L.query.trim().toLowerCase().split(/\s+/).filter(Boolean).map((w) => esc(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return e;
  return e.replace(new RegExp(`(${words.join("|")})`, "gi"), "<mark>$1</mark>");
}

let drawRaf = 0;
function draw() {
  if (!L.list) return;
  const t0 = performance.now();
  drawEmpty();
  L.sizer.style.height = L.rows.length * ROW + "px";
  const top = L.scroller.scrollTop, h = L.scroller.clientHeight || 600;
  const a = Math.max(0, Math.floor(top / ROW) - OVERSCAN), b = Math.min(L.rows.length, Math.ceil((top + h) / ROW) + OVERSCAN);
  // a row whose markup is the same stays the same element (a press on it is never lost to a redraw)
  const next = new Map(), tpl = document.createElement("template");
  for (let i = a; i < b; i++) {
    const html = rowHTML(L.rows[i], i), was = L.drawn.get(i);
    if (was && was._html === html) { next.set(i, was); continue; }
    tpl.innerHTML = html;
    const r = tpl.content.firstElementChild; r._html = html;
    if (was) was.replaceWith(r); else L.list.appendChild(r);
    next.set(i, r);
  }
  for (const [i, r] of L.drawn) if (!next.has(i)) r.remove();
  L.drawn = next;
  const ci = L.rows.findIndex((n) => n.key === L.cursor);
  if (ci >= 0) L.scroller.setAttribute("aria-activedescendant", "ly-r" + ci); else L.scroller.removeAttribute("aria-activedescendant");
  drawDrop();
  if (L.query) L.count.textContent = L.found?.hits.size ? `${L.found.hits.size}` : "0";
  L.count.hidden = !L.query;
  L.stats.paintMs = Math.round((performance.now() - t0) * 10) / 10;
  visSoon(a, b);
}
const redraw = () => { if (!drawRaf) drawRaf = requestAnimationFrame(() => { drawRaf = 0; draw(); }); };

function drawEmpty() {
  let msg = "";
  const b = board();
  if (!b || !rowsNow().length) msg = "No live frame on this canvas page.";
  else if (!L.frame) msg = `Layers show when a frame of ${esc(titleOf(curRow()))} is live. <button type="button" class="ly-link" data-zoom="1">Show it</button>`;
  else if (!L.root) msg = "This frame is loading…";
  else if (L.query && !L.rows.length) msg = `No layer matches «${esc(L.query)}».`;
  else if (!L.rows.length) msg = "This page has no layers.";
  L.empty.innerHTML = msg; L.empty.hidden = !msg;
}

function titleOf(rowId) {
  const r = rowsNow().find((x) => x.id === rowId);
  if (!r) return "this page";
  return r.title || (app.state.pages.find((p) => p.path === r.page) || {}).title || "/" + r.page;
}
function drawPicker() {
  if (!L.pick || !L.screen) return;
  const rows = board()?.rows() || [];
  const id = curRow();
  const html = rows.map((r) => `<option value="${esc(r.id)}"${r.id === id ? " selected" : ""}>${esc(titleOf(r.id))}${r.kind === "page" ? "" : " · " + esc(r.badge || r.kind || "draft")}</option>`).join("");
  if (L.pick.dataset.html !== html) { L.pick.innerHTML = html; L.pick.dataset.html = html; }
  L.pick.value = id ?? "";
  const f = L.frame;
  L.screen.textContent = f ? (f.kind === "scrub" ? "any screen" : `${f.w}`) : "";
  L.screen.title = f ? `The tree of the frame at ${f.w} × ${f.h}: what is hidden there is dimmed` : "";
}

// ── visibility: hidden at the tree's screen, shown at some screens only (rendered rows, after paint) ──

function hiddenIn(el, win) {
  if (!el || !win) return null;
  const cs = win.getComputedStyle(el);
  if (cs.display === "none") return "display: none";
  if (cs.visibility === "hidden" || cs.visibility === "collapse") return "visibility: hidden";
  if (cs.display === "contents") return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return "no size";
  return null;
}
/** the same node in another frame of the page: its own lazy tree, walked by the node's keys */
function counterpart(n, f) {
  let t = L.others.get(f.id);
  const doc = f.doc();
  if (!t || t.doc !== doc) { if (!doc?.body) return null; t = { doc, root: rootOf(doc.body), index: new WeakMap() }; L.others.set(f.id, t); }
  const chain = [];
  for (let x = n; x && x !== L.root; x = x.parent) chain.unshift(x.key);
  let cur = t.root;
  for (const key of chain) { cur = kidsOf(cur, t.index).find((k) => k.key === key); if (!cur) return null; }
  return cur;
}
function visOf(n) {
  let v = L.vis.get(n.key);
  if (v) return v;
  const win = L.frame?.win();
  v = { hidden: null, mark: null, sig: "" };
  if (n.group) {
    const hs = n.members.map((m) => hiddenIn(m, win));
    v.hidden = hs.every(Boolean) ? hs[0] : null;
  } else {
    v.hidden = hiddenIn(n.el, win);
    // the other live frames of this page (not the «any screen» one): where does it show?
    const others = board().live().filter((f) => f !== L.frame && rowOf(f) === rowOf(L.frame) && f.kind !== "scrub" && !f.hidden);
    if (others.length) {
      const list = [{ w: L.frame.w, shown: !v.hidden }];
      for (const f of others) { const c = counterpart(n, f); if (c && c.el) list.push({ w: f.w, shown: !hiddenIn(c.el, f.win()) }); }
      v.sig = list.map((x) => x.w + (x.shown ? "+" : "-")).sort().join(",");
      const m = screensMark(list);
      // marked once, where it starts: not again on the children of a parent that shows at the same screens
      const parentSig = n.parent && n.parent !== L.root && !n.parent.group ? visOf(n.parent).sig : n.parent?.group && n.parent.parent !== L.root ? visOf(n.parent.parent).sig : "";
      if (m && v.sig !== parentSig) v.mark = m;
    }
  }
  L.vis.set(n.key, v);
  return v;
}
/** read the marks again (a rebuild, a new frame to compare with): the old ones stay shown until each is read again, so a
 *  row is redrawn only when its mark changes */
function forgetVis() { if (L.visWas.size > 20000) L.visWas = new Map(); for (const [k, v] of L.vis) L.visWas.set(k, v); L.vis = new Map(); }
let visTimer = 0;
function visSoon(a, b) {
  cancelAnimationFrame(visTimer);
  visTimer = requestAnimationFrame(() => {
    if (!L.frame?.win()) return;
    const t0 = performance.now();
    let changed = false;
    for (let i = a; i < b; i++) {
      const n = L.rows[i]; if (!n || L.vis.has(n.key)) continue;
      let v; try { v = visOf(n); } catch { continue; }
      const was = L.visWas.get(n.key);
      if (!was ? v.hidden || v.mark : was.hidden !== v.hidden || was.mark?.text !== v.mark?.text) changed = true;
    }
    L.stats.visMs = Math.round((performance.now() - t0) * 10) / 10;
    if (changed) draw();
  });
}

// ── selection, hover: both ways ──

function readSelection() {
  L.selEls = new Set(); L.selAnc = new Set();
  const doc = L.frame?.doc(); if (!doc) return;
  const page = pageKeyOf(L.frame);
  for (const it of app.sel?.items || []) {
    const el = it.frame === L.frame ? it.el : it.anchor && it.anchor.page === page ? find(doc, it.anchor) : null;
    if (el && el.ownerDocument === doc) L.selEls.add(el);
  }
  for (const el of L.selEls) for (let p = el.parentElement; p && p !== doc.body; p = p.parentElement) L.selAnc.add(p);
}

function onSelection() {
  const p = app.sel?.primary;
  if (p && p.frame && p.frame.state === "live") {
    if (rowOf(p.frame) !== curRow()) { saveScroll(); L.rowId = rowOf(p.frame); store.set("layers-row", L.rowId); L.frame = null; }
    if (p.frame !== L.frame) { setFrame(p.frame); restoreScroll(); }
  }
  readSelection();
  if (p) reveal(p);
  draw();
}

/** open the rows above the selected element and scroll its row into view */
function reveal(p) {
  if (!L.root) return;
  const doc = L.frame.doc();
  const el = p.frame === L.frame ? p.el : find(doc, p.anchor);
  if (!el || el.ownerDocument !== doc) return;
  const chain = pathTo(L.root, el, L.index);
  if (!chain) return;
  const last = chain[chain.length - 1];
  if (L.query && !L.found?.show.has(last)) { L.query = ""; L.q.value = ""; }
  for (const n of chain.slice(0, -1)) openSet().add(n.key);
  L.cursor = last.key;
  layout();
  scrollToRow(L.rows.indexOf(last));
}
function scrollToRow(i) {
  if (i < 0) return;
  const top = i * ROW, h = L.scroller.clientHeight;
  if (top < L.scroller.scrollTop + ROW) L.scroller.scrollTop = Math.max(0, top - ROW * 2);
  else if (top + ROW > L.scroller.scrollTop + h - ROW) L.scroller.scrollTop = top - h + ROW * 3;
  draw();
}
const saveScroll = () => { if (L.scroller) L.scrollBy.set(curRow(), L.scroller.scrollTop); };
const restoreScroll = () => { const t = L.scrollBy.get(curRow()); if (t != null) { L.scroller.scrollTop = t; draw(); } };

/** a hover on the canvas: the same element in the tree's frame, its row lit lightly (if it is drawn) */
function onCanvasHover(h) {
  let el = null;
  if (h && L.frame && rowOf(h.frame) === rowOf(L.frame)) {
    if (h.frame === L.frame) el = h.el;
    else { const c = sameByPath(h.el, L.frame.doc()); el = c; }
  }
  if (el === L.hoverEl) return;
  L.hoverEl = el;
  for (const [i, r] of L.drawn) { const n = L.rows[i]; r.classList.toggle("chover", !!el && (n.group ? n.members.includes(el) : n.el === el)); }
}
/** the same element in another document of the same page, by its place among its parents' children (cheap, for a
 *  hover); checked by its tag and source key */
function sameByPath(el, doc) {
  if (!el || !doc) return null;
  const idx = [];
  for (let x = el; x && x.parentElement && x !== x.ownerDocument.body; x = x.parentElement) idx.unshift([...x.parentElement.children].indexOf(x));
  let cur = doc.body;
  for (const i of idx) { cur = cur?.children[i]; if (!cur) return null; }
  return cur && cur.tagName === el.tagName && cur.getAttribute("data-sk-k") === el.getAttribute("data-sk-k") ? cur : null;
}

function hoverRow(n) {
  if (!n) { board()?.hoverAnchors([]); return; }
  const els = n.group ? n.members.slice(0, 60) : [n.el];
  try { board().hoverAnchors(els.filter(here).map(anchorFor)); } catch (e) { console.error(e); }
}

function selectRow(n, { add = false } = {}) {
  if (!n || !L.frame) return;
  const els = (n.group ? n.members : [n.el]).filter(here);
  if (!els.length) { refresh(); return; }
  L.cursor = n.key;
  if (add) for (const el of els) app.sel.toggle([L.frame, el]);
  else app.sel.set(els.map((el) => [L.frame, el]));
  // the canvas shows it: in its own frame too (the board's reveal scrolls only the other frames)
  const el = els[0], win = L.frame.win();
  try { const r = el.getBoundingClientRect(); if (win && (r.bottom < 0 || r.top > win.innerHeight)) el.scrollIntoView({ block: "center", behavior: "instant" }); } catch {}
}

function toggle(n, deep = false) {
  if (!hasKids(n) || L.found) return;
  const open = openSet(), was = open.has(n.key);
  if (deep) {
    const all = [n, ...allBelow(n, L.index)].filter(hasKids);
    for (const x of all) was ? open.delete(x.key) : open.add(x.key);
  } else was ? open.delete(n.key) : open.add(n.key);
  layout();
}

// ── drag to reorder or to move into another container ──

function dropFor(clientY) {
  const r = L.scroller.getBoundingClientRect();
  const y = clientY - r.top + L.scroller.scrollTop;
  const i = Math.max(0, Math.min(L.rows.length - 1, Math.floor(y / ROW)));
  const n = L.rows[i]; if (!n) return null;
  const frac = (y - i * ROW) / ROW;
  const next = L.rows[i + 1];
  const open = !!next && next.depth > n.depth;
  const d = dropAt(n, Math.max(0, Math.min(1, frac)), { open, dragged: L.drag.node.el });
  if (!d) return null;
  d.row = i;
  d.y = d.mode === "into" ? null : (d.mode === "before" && (d.before === n.el || (n.group && d.before === n.members[0])) ? i : i + 1) * ROW;
  return d;
}
function drawDrop() {
  const d = L.drag?.drop;
  for (const r of L.list.querySelectorAll(".drop-into")) r.classList.remove("drop-into");
  if (!d || !L.drag.moving) { L.line.hidden = true; return; }
  if (d.mode === "into") { L.line.hidden = true; L.drawn.get(d.row)?.classList.add("drop-into"); return; }
  L.line.hidden = false;
  L.line.style.top = d.y - 1 + "px";
  L.line.style.left = PAD + 16 + d.depth * INDENT + "px";
}
function autoscroll() {
  if (!L.drag?.moving) return;
  const r = L.scroller.getBoundingClientRect(), y = L.drag.y;
  const dy = y < r.top + ROW ? -Math.ceil((r.top + ROW - y) / 3) : y > r.bottom - ROW ? Math.ceil((y - r.bottom + ROW) / 3) : 0;
  if (dy) { L.scroller.scrollTop += dy; L.drag.drop = dropFor(y); draw(); }
  L.drag.raf = requestAnimationFrame(autoscroll);
}
async function finishDrop() {
  const { node, drop } = L.drag;
  if (!drop || !L.frame) return;
  const el = node.el, page = pageKeyOf(L.frame);
  const words = drop.mode === "into" ? `into ${nameOf(drop.parent)}` : drop.before ? `before ${nameOf(drop.before)}` : `to the end of ${nameOf(drop.parent)}`;
  const op = { kind: "structure", op: "move", target: anchorOf(el, page), to: { parent: anchorOf(drop.parent, page), before: drop.before ? anchorOf(drop.before, page) : null } };
  if (drop.mode === "into") openSet().add(node.parent && drop.parent === node.parent.el ? node.parent.key : keyOfEl(drop.parent));
  await app.proto.edit(op, { label: `${nameOf(el)} moved ${words}` });
  if (here(el)) app.sel.set([[L.frame, el]]);
}
const keyOfEl = (el) => { const c = L.root && pathTo(L.root, el, L.index); return c ? c[c.length - 1].key : ""; };

// ── keys ──

function moveCursor(step) {
  const i = L.rows.findIndex((n) => n.key === L.cursor);
  const j = Math.max(0, Math.min(L.rows.length - 1, i < 0 ? 0 : i + step));
  const n = L.rows[j]; if (!n) return;
  selectRow(n);
  scrollToRow(j);
}
function onKey(e) {
  if (e.target !== L.scroller) return;
  const i = L.rows.findIndex((n) => n.key === L.cursor), n = L.rows[i];
  const stop = () => { e.preventDefault(); e.stopPropagation(); };
  if (e.key === "Escape" && L.drag) { cancelDrag(); stop(); return; }
  if (e.metaKey || e.ctrlKey) return;
  if (e.key === "Enter" && n) { stop(); treeStep(n, e.shiftKey ? "parent" : "child"); return; }
  if (e.key === "Tab" && n) { stop(); treeStep(n, e.shiftKey ? "prev" : "next"); return; }
  if (e.key === "ArrowDown") { stop(); moveCursor(1); }
  else if (e.key === "ArrowUp") { stop(); moveCursor(-1); }
  else if (e.key === "ArrowRight" && n) {
    stop();
    if (hasKids(n) && !isOpen(n)) toggle(n, e.altKey);
    else if (hasKids(n)) moveCursor(1);
  } else if (e.key === "ArrowLeft" && n) {
    stop();
    if (hasKids(n) && isOpen(n)) toggle(n, e.altKey);
    else {
      // the parent element (a group of repeats is not one: ← from a card goes to the grid, as Esc does on the canvas)
      let p = n.parent; if (p?.group) p = p.parent;
      const pi = p && p !== L.root ? L.rows.indexOf(p) : -1;
      if (pi >= 0) { selectRow(p); scrollToRow(pi); }
    }
  }
}

/** Enter: the first child (opened); ⇧Enter: the parent; Tab / ⇧Tab: the next / previous sibling (round, as Figma) */
function treeStep(n, dir) {
  let to = null;
  if (dir === "child") {
    if (!hasKids(n)) return;
    if (!isOpen(n)) toggle(n);
    // the first child; a group of repeats is not a layer: into its first member
    for (let at = n; at && !to;) {
      const i = L.rows.indexOf(at), next = L.rows[i + 1];
      if (!next || next.parent !== at) break;
      if (next.group && hasKids(next)) { if (!isOpen(next)) toggle(next); at = next; } else to = next;
    }
  } else if (dir === "parent") {
    let p = n.parent; if (p?.group) p = p.parent;
    to = p && p !== L.root ? p : null;
  } else {
    const sibs = L.rows.filter((x) => x.parent === n.parent);
    const i = sibs.indexOf(n);
    if (sibs.length > 1) to = sibs[(i + (dir === "next" ? 1 : sibs.length - 1)) % sibs.length];
  }
  if (!to) return;
  const j = L.rows.indexOf(to);
  if (to.group) { L.cursor = to.key; draw(); } else selectRow(to);
  scrollToRow(j);
}

// ── the pane ──

function mount(pane) {
  shell.sheet("layers.css");
  L.pane = pane;
  pane.classList.add("ly");
  pane.innerHTML = `
    <section class="ly-comps" aria-label="Components"></section>
    <div class="ly-grip" role="separator" aria-orientation="horizontal" aria-label="Share the height between the components and the layers" tabindex="0"></div>
    <div class="ly-search"><svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg><input type="search" placeholder="Find a layer" aria-label="Find a layer by name, class, text or tag" spellcheck="false" autocomplete="off"><span class="ly-count" hidden></span></div>
    <div class="ly-scroll" tabindex="0" role="tree" aria-label="Layers">
      <div class="ly-sizer"><div class="ly-list"></div><div class="ly-line" hidden></div></div>
      <p class="ly-empty" hidden></p>
    </div>`;
  // the components on top, the tree below (comment 12): the line between them shares the height (kept)
  const comps = pane.querySelector(".ly-comps"), grip = pane.querySelector(".ly-grip");
  mountComponentsList(comps);
  // at most the pane's height less room for the tree (the pane is measured once shown: hidden, it has none)
  const setH = (h) => { const ph = pane.clientHeight; h = Math.round(Math.max(64, ph ? Math.min(Math.max(80, ph - 120), h) : h)); pane.style.setProperty("--comps-h", h + "px"); return h; };
  setH(store.get("layers:comps-h", 200));
  grip.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || comps.dataset.open === "false") return;
    e.preventDefault(); grip.setPointerCapture(e.pointerId);
    const y0 = e.clientY, h0 = comps.getBoundingClientRect().height;
    const move = (ev) => setH(h0 + ev.clientY - y0);
    const up = (ev) => { grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", up); store.set("layers:comps-h", setH(h0 + ev.clientY - y0)); redraw(); };
    grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", up);
  });
  grip.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault(); e.stopPropagation();
    store.set("layers:comps-h", setH(comps.getBoundingClientRect().height + (e.key === "ArrowUp" ? -24 : 24))); redraw();
  });
  comps.addEventListener("lc-fold", () => redraw());
  L.pick = null; L.screen = null;                                     // no frame row above the search (comment 27): the tree follows the selection and the canvas
  L.q = pane.querySelector(".ly-search input"); L.count = pane.querySelector(".ly-count");
  L.scroller = pane.querySelector(".ly-scroll"); L.sizer = pane.querySelector(".ly-sizer"); L.list = pane.querySelector(".ly-list");
  L.line = pane.querySelector(".ly-line"); L.empty = pane.querySelector(".ly-empty");
  L.rowId = store.get("layers-row", null);

  // a frame chosen on the canvas (an object, not an element inside it) shows its tree; another canvas page: its first
  on("canvas-selection", (objs) => { const o = (objs || []).find((x) => x.type === "frame"); const f = o && board()?.byId?.(o.id); if (f && rowOf(f) !== curRow()) { saveScroll(); L.rowId = rowOf(f); L.frame = null; refresh(); restoreScroll(); } });
  on("canvas-page", () => { L.frame = null; schedule(60); });
  let qt = 0;
  L.q.oninput = () => { clearTimeout(qt); qt = setTimeout(() => { L.query = L.q.value; L.scroller.scrollTop = 0; layout(); }, 60); };
  L.q.onkeydown = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); if (L.q.value) { L.q.value = ""; L.query = ""; layout(); } else L.scroller.focus(); }
    else if (e.key === "ArrowDown" || e.key === "Enter") {
      e.preventDefault(); e.stopPropagation();
      clearTimeout(qt); L.query = L.q.value; layout();
      const n = L.rows.find((x) => L.found?.hits.has(x)) || L.rows[0];
      if (n) { selectRow(n); scrollToRow(L.rows.indexOf(n)); }
      if (e.key === "ArrowDown") L.scroller.focus();
    }
  };
  L.scroller.addEventListener("scroll", redraw, { passive: true });
  L.scroller.addEventListener("keydown", onKey);
  L.empty.addEventListener("click", (e) => {
    if (!e.target.closest("[data-zoom]")) return;
    const fs = board().frames().filter((f) => rowOf(f) === curRow() && !f.hidden);
    if (fs.length) board().zoomToFrames(fs);
  });

  // hover: the element in every frame
  let hoverI = -1;
  L.list.addEventListener("pointerover", (e) => {
    if (L.drag?.moving) return;
    const r = e.target.closest(".ly-row"); const i = r ? +r.dataset.i : -1;
    if (i === hoverI) return;
    hoverI = i; hoverRow(L.rows[i]);
  });
  L.scroller.addEventListener("pointerleave", () => { hoverI = -1; hoverRow(null); });

  // press: the disclosure toggles (⌥: everything below); a click selects (⇧: adds); a drag moves
  L.list.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const r = e.target.closest(".ly-row"); if (!r) return;
    const n = L.rows[+r.dataset.i]; if (!n) return;
    if (e.target.closest("[data-tw]")) { e.preventDefault(); L.cursor = n.key; toggle(n, e.altKey); L.scroller.focus({ preventScroll: true }); return; }
    e.preventDefault();
    L.scroller.focus({ preventScroll: true });
    L.drag = { node: n, x: e.clientX, y: e.clientY, y0: e.clientY, moving: false, drop: null, id: e.pointerId, shift: e.shiftKey };
    L.scroller.setPointerCapture(e.pointerId);
  });
  L.scroller.addEventListener("pointermove", (e) => {
    const d = L.drag; if (!d || e.pointerId !== d.id) return;
    d.y = e.clientY;
    if (!d.moving) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y0) < 4) return;
      if (d.node.group || !here(d.node.el)) return;            // a group moves as its members, one by one
      d.moving = true; L.pane.classList.add("dragging"); hoverRow(null);
      d.raf = requestAnimationFrame(autoscroll);
    }
    d.drop = dropFor(e.clientY);
    drawDrop();
  });
  const end = async (e) => {
    const d = L.drag; if (!d || (e && e.pointerId !== d.id)) return;
    cancelAnimationFrame(d.raf);
    try { L.scroller.releasePointerCapture(d.id); } catch {}
    L.pane.classList.remove("dragging");
    if (d.moving) { d.moving = false; const drop = d.drop; L.drag = { ...d, drop }; drawDrop(); try { if (e?.type === "pointerup" && drop) await finishDrop(); } finally { L.drag = null; drawDrop(); } return; }
    L.drag = null;
    if (e?.type === "pointerup") selectRow(d.node, { add: d.shift });
  };
  L.scroller.addEventListener("pointerup", end);
  L.scroller.addEventListener("pointercancel", end);
  L.scroller.addEventListener("lostpointercapture", (e) => { if (L.drag && !L.drag.moving) return; end(e); });

  // the studio's news
  on("selection", onSelection);
  on("canvas-hover", onCanvasHover);
  on("frame-live", (f) => {
    if (f === L.frame || !L.frame || !fresh() || (L.frame.kind === "scrub" && rowOf(f) === rowOf(L.frame))) { schedule(30); return; }
    if (rowOf(f) === rowOf(L.frame)) { forgetVis(); L.others.delete(f.id); redraw(); }   // a new screen to compare with
  });
  on("proto", () => schedule(60));
  on("board", () => { L.frame = null; schedule(60); });
  on("view", () => { if (L.frame && (L.frame.state !== "live" || !L.frame.doc()?.body)) schedule(200); else if (!L.frame) schedule(400); });
  refresh();
}
function cancelDrag() { if (!L.drag) return; cancelAnimationFrame(L.drag.raf); L.drag = null; L.pane.classList.remove("dragging"); drawDrop(); }

/** for tests and timings: the rows as text, a full build, the frame, the numbers */
app.layers = {
  rows: () => L.rows.map((n) => ({ key: n.key, depth: n.depth, name: n.group ? groupName(n) : nameOf(n.el), group: n.group, hidden: L.vis.get(n.key)?.hidden || null, mark: L.vis.get(n.key)?.mark?.text || null, sel: n.group ? false : L.selEls.has(n.el) })),
  frame: () => L.frame,
  stats: () => ({ ...L.stats }),
  refresh,
  search(q) { if (!L.list) return 0; L.q.value = q; L.query = q; L.scroller.scrollTop = 0; layout(); return L.rows.length; },
  /** every node built (what a search does): its time in ms */
  buildAll() { const t0 = performance.now(); rebuild(); const n = L.root ? allBelow(L.root, L.index).length : 0; L.stats.fullMs = Math.round((performance.now() - t0) * 10) / 10; return { nodes: n, ms: L.stats.fullMs }; },
  expandAll() { if (!L.list || !L.root) return 0; for (const n of allBelow(L.root, L.index)) if (hasKids(n)) openSet().add(n.key); layout(); return L.rows.length; },
  collapseAll() { if (!L.list) return; openSet().clear(); layout(); },
  rowOf: (el) => { const c = L.root && pathTo(L.root, el, L.index); return c ? L.rows.indexOf(c[c.length - 1]) : -1; },
};

// shown again after another left tab: the list's height may have changed while it was hidden
on("ready", () => shell.left("layers", { title: "Layers", order: 10, mount, show: () => { if (L.list) { refresh(); } } }));
