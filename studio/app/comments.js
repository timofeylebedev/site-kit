// Comments on the canvas (CONTRACTS.md §7, §8, §16): C arms the tool, a click on an element or a spot of a frame opens
// a small composer there, and the comment is pinned beside that element (its anchor) in every live frame of its page,
// never over it (comment 3); a click on the empty canvas pins it to that spot of the canvas page, a click on a frame's
// label to the frame (`where`). Each remembers what the person saw (`context`, comment 37: the frame, its address and
// size, the mode, the scroll, a held state, the zoom) and opening it from the panel shows that again. A click on a pin
// opens its thread: the answers (Tim's and Claude's), a reply box, Resolve or Reopen and «For Claude»; Claude's last
// answer shows as a card beside its pin. The Comments panel is a tab of the right panel (comment 1), listed by page. The files are design/studio/comments/<id>.json (studio/comments.mjs);
// an agent answers through the CLI, the server's watcher says so ({ type: "comments" }), and the page reads them again,
// so an answer shows here without a reload.
import { app, api, on, toast, store, esc } from "./state.js";
import { shell } from "./shell.js";
import { find, anchorOf, describe } from "../kit/anchor.js";

const $ = (s, el = document) => el.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

let list = [];                    // every comment, oldest first (its number is its place here)
let known = null;                 // "<comment id>#<entry id>" already seen: a new one by Claude is news
let loaded = false;
let armed = false;
let composer = null;              // { el, pin, frame, … } while a comment is written
let thread = null;                // { id, el, frameId } while a thread is open
let filter = store.get("comments:filter", "open");   // the panel's filter: open · claude · resolved
let panel = null;                 // the panel's body, once mounted
const gone = new Map();           // id → true: its element is in none of the live frames of its page
const upgraded = new Set();       // comments whose CSS path was turned into a full anchor
const docs = new WeakSet();       // frame documents whose scroll redraws the pins

const pageTitle = (p) => String(p).startsWith("draft:") ? p.slice(6) : String(p).startsWith("canvas:") ? "Canvas" : (app.state.pages.find((x) => x.path === p) || {}).title || "/" + p;
let holdNow = null;               // the state the Design tab holds now ({ anchor, state, frame }): a comment remembers it
let restored = null;              // a state held again to show a comment as it was seen: { win } (let go with its thread)
let homes = new Map();            // comment id → the frame id where Claude's answer card shows (one frame, not all)
/** the canvas page open now (the canvas's; round 2's board is one page, "board") */
const canvasId = () => { try { const p = app.canvas?.page?.(); return (typeof p === "string" ? p : p?.id) || "board"; } catch { return "board"; } };
const zoomNow = () => app.board?.view?.k || 1;
/** a point of the screen on the canvas (world coordinates) */
function toWorld(cx, cy) {
  if (app.canvas?.toCanvas) return app.canvas.toCanvas(cx, cy);
  const r = app.board.canvas.getBoundingClientRect(), v = app.board.view;
  return { x: (cx - r.left - v.tx) / v.k, y: (cy - r.top - v.ty) / v.k };
}
/** the pin's size in a frame's (or the world's) own pixels: 24 on the screen, at most 64 (comments.css) */
const pinSize = () => Math.min(24 / zoomNow(), 64);
const numOf = (c) => list.indexOf(c) + 1;
const byId = (id) => list.find((c) => c.id === id);
// resolved is put away; done (Claude made the change) stays in view, with its ✓, until Tim resolves it
const closed = (c) => c.status === "resolved";
const forClaudeNow = (c) => !closed(c) && c.forClaude && c.status !== "done";   // done: Claude's part is over, Tim's look is left (it stays under Open)
const stateOf = (c) => (c.status === "done" ? "done" : c.status === "resolved" ? "resolved" : c.forClaude ? "claude" : "open");
const shownOnBoard = (c) => !closed(c) || filter === "resolved" || thread?.id === c.id;
const when = (iso) => {
  const t = Date.parse(iso); if (!t) return "";
  const s = (Date.now() - t) / 1000;
  if (s < 50) return "now";
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const opLabel = (id) => { const op = (app.proto?.ops || []).find((o) => o.id === id); return op ? op.label || op.kind : `${id} (no longer in the prototype)`; };

// ── reading ──
async function load({ quiet = false } = {}) {
  const r = await api("comments");
  if (!Array.isArray(r.comments)) return;
  const seen = new Set();
  const news = [];
  for (const c of r.comments) for (const e of c.thread) {
    const key = `${c.id}#${e.id}`;
    seen.add(key);
    if (known && !known.has(key) && e.by === "Claude") news.push({ c, e });
  }
  known = seen;
  list = r.comments;
  loaded = true;
  if (!quiet) for (const { c, e } of news.slice(-3)) {
    const t = toast(`Claude answered #${numOf(byId(c.id))}: ${e.text.replace(/\s+/g, " ").slice(0, 90)}${e.text.length > 90 ? "…" : ""}`, { ms: 7000 });
    t.classList.add("ctoast"); t.style.cursor = "pointer";
    t.addEventListener("click", (ev) => { if (!ev.target.closest("button")) focusComment(c.id); });
  }
  for (const b of r.broken || []) console.warn(`studio: ${b.file}: ${b.error}`);
  redraw();
}
let reloadTimer = 0;
const reload = () => { clearTimeout(reloadTimer); reloadTimer = setTimeout(() => load(), 80); };
/** a write of ours: the comment as the server wrote it, its entries known (no news about our own words) */
function took(res) {
  if (!res || !res.ok) { toast("The comment was not saved", { kind: "err", detail: res?.error || "" }); return null; }
  const c = { ...res.comment, place: byId(res.comment.id)?.place || res.comment.place };
  const i = list.findIndex((x) => x.id === c.id);
  if (i >= 0) list[i] = c; else list.push(c);
  for (const e of c.thread) known?.add(`${c.id}#${e.id}`);
  redraw();
  reload();                                              // and the server's view of it (the place in words)
  return c;
}

// ── where a comment sits in a frame ──
/** { x, y } in the frame (its viewport's pixels, as frame.hl draws), the element, and how it was placed */
function placeIn(c, f) {
  const doc = f.doc(), win = f.win();
  if (!doc || !win) return null;
  const p = c.point;
  if (c.where) return null;                                              // on the canvas or an object: drawCanvas
  if (c.anchor) {
    const el = find(doc, c.anchor);
    if (el) {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return { el, hidden: true };            // not shown at this screen
      return { ...beside(r, win, stackOf(c, f, el)), el };
    }
  }
  // a spot, or an element that is gone: the page's own point keeps the pin where it was, in the frames of the screen
  // it was made at (the same point means another place at another width)
  if (p) {
    if (c.frame && (c.frame.w !== f.w || c.frame.h !== f.h)) return { gone: !!c.anchor, elsewhere: true };
    return { x: p.x - win.scrollX, y: p.y - win.scrollY, gone: !!c.anchor };
  }
  if (!c.anchor) return { x: 14, y: 14 + 30 * (list.filter((x) => x.page === c.page && !x.anchor && !x.point).indexOf(c)), page: true };
  return { gone: true };
}

/** where a pin goes beside its element's box (comment 3: never over it): right of its top right corner, else left of
 *  its top left one, else above or below its right end, and only when none fits in the frame, inside its corner. Pins
 *  of one element stack. x, y: the pin's bottom left (comments.css lifts it by its height) */
function beside(r, win, i = 0) {
  const s = pinSize(), gap = s / 4, step = s + s / 8;
  const W = win.innerWidth, H = Math.max(win.innerHeight, win.document.documentElement.scrollHeight - win.scrollY);
  if (r.right + gap + s <= W) return { x: r.right + gap, y: r.top + s + i * step, side: "right" };
  if (r.left - gap - s >= 0) return { x: r.left - gap - s, y: r.top + s + i * step, side: "left" };
  const x = Math.max(r.left, r.right - s - i * step);
  if (r.top - gap - s >= -win.scrollY) return { x, y: r.top - gap, side: "above" };
  if (r.bottom + gap + s <= H) return { x, y: r.bottom + gap + s, side: "below" };
  return { x: r.right - s - gap - i * step, y: r.top + s + gap, side: "inside" };
}
/** the place of a comment among those on the same element in this frame (they stack beside it) */
function stackOf(c, f, el) {
  const doc = f.doc();
  const same = list.filter((x) => x.page === c.page && x.anchor && !x.where && shownOnBoard(x) && (x === c || find(doc, x.anchor) === el));
  return Math.max(0, same.indexOf(c));
}
/** Claude's last answer, while it is the last word on an open comment and its thread is not open */
const claudeSaid = (c) => { const e = c.thread.at(-1); return !closed(c) && e?.by === "Claude" && thread?.id !== c.id ? e : null; };
/** a card beside a pin with Claude's answer (CONTRACTS.md §16); one per comment, in its home frame */
function noteFor(layer, c, x, y, keep) {
  const e = claudeSaid(c);
  let n = keep.get(c.id);
  if (!e) return;
  if (n) keep.delete(c.id);
  else {
    n = document.createElement("button");
    n.type = "button"; n.className = "cnote"; n.dataset.for = c.id;
    n.addEventListener("pointerdown", (ev) => { ev.stopPropagation(); ev.preventDefault(); });
    n.addEventListener("click", (ev) => { ev.stopPropagation(); openThread(c.id, null); });
    layer.appendChild(n);
  }
  const txt = e.text.replace(/\s+/g, " ").trim();
  const html = `<b>Claude</b> ${esc(txt.length > 140 ? txt.slice(0, 140) + "…" : txt)}${e.ops?.length ? `<span class="cnote__ops">${e.ops.length} change${e.ops.length > 1 ? "s" : ""} in the prototype</span>` : ""}`;
  if (n.dataset.html !== html) { n.innerHTML = html; n.dataset.html = html; }
  const s = pinSize();
  n.style.left = x + s + s / 4 + "px"; n.style.top = y - s + "px";
}

function drawFrame(f) {
  // pins are kept and moved, never redrawn: a pin replaced between a press and its release would lose the click
  const old = new Map([...f.hl.querySelectorAll(".cpin:not(.is-new)")].map((n) => [n.dataset.id, n]));
  const notes = new Map([...f.hl.querySelectorAll(".cnote")].map((n) => [n.dataset.for, n]));
  const seen = {};
  if (f.state === "live") {
    const page = app.board.pageKey(f);
    for (const c of list) {
      if (c.page !== page) continue;
      const at = placeIn(c, f);
      if (!at) continue;
      if (!at.elsewhere) seen[c.id] = !!at.el;
      if (at.el && c.anchor && !c.anchor.k && !c.anchor.p && at.el.hasAttribute("data-sk-k") && !upgraded.has(c.id)) upgrade(c, at.el, page);
      if (at.x == null || !shownOnBoard(c)) continue;
      let pin = old.get(c.id);
      if (pin) old.delete(c.id);
      else {
        pin = document.createElement("button");
        pin.type = "button"; pin.dataset.id = c.id;
        pin.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); });
        pin.addEventListener("click", (e) => { e.stopPropagation(); openThread(c.id, f); });
        f.hl.appendChild(pin);
      }
      const cls = `cpin is-${stateOf(c)}${at.gone ? " is-gone" : ""}${thread?.id === c.id ? " is-open" : ""}`;
      if (pin.className !== cls) pin.className = cls;
      const left = at.x + "px", top = at.y + "px";
      if (pin.style.left !== left) pin.style.left = left;
      if (pin.style.top !== top) pin.style.top = top;
      pin.dataset.side = at.side || "";
      if (homes.get(c.id) === f.id) noteFor(f.hl, c, at.x, at.y, notes);
      const label = c.status === "done" ? "✓" : String(numOf(c));
      if (pin.textContent !== label) pin.textContent = label;
      pin.title = `#${numOf(c)} ${c.thread[0]?.text.slice(0, 80) || ""}${at.gone ? " (its element is not on the page)" : ""}`;
    }
  }
  for (const n of old.values()) n.remove();
  for (const n of notes.values()) n.remove();
  return seen;
}

/** the comments on the canvas itself (`where`): a spot of the open canvas page, or a point on an object */
function placeOnCanvas(c) {
  const w = c.where; if (!w) return null;
  if (w.canvas != null) return w.canvas === canvasId() ? { x: w.x, y: w.y } : null;
  const f = app.board.byId?.(w.object);
  if (f?.el) return { x: (f.x ?? f.el.offsetLeft) + w.dx, y: (f.y ?? f.el.offsetTop) + w.dy };
  const o = app.canvas?.byId?.(w.object);
  return o && Number.isFinite(o.x) ? { x: o.x + w.dx, y: o.y + w.dy } : null;
}
function drawCanvas() {
  const layer = app.board?.world; if (!layer) return;
  const old = new Map([...layer.querySelectorAll(":scope > .cpin.is-canvas:not(.is-new)")].map((n) => [n.dataset.id, n]));
  const notes = new Map([...layer.querySelectorAll(":scope > .cnote")].map((n) => [n.dataset.for, n]));
  for (const c of list) {
    if (!c.where || !shownOnBoard(c)) continue;
    const at = placeOnCanvas(c); if (!at) continue;
    let pin = old.get(c.id);
    if (pin) old.delete(c.id);
    else {
      pin = document.createElement("button");
      pin.type = "button"; pin.dataset.id = c.id;
      pin.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); });
      pin.addEventListener("click", (e) => { e.stopPropagation(); openThread(c.id, null); });
      layer.appendChild(pin);
    }
    const cls = `cpin is-canvas is-${stateOf(c)}${thread?.id === c.id ? " is-open" : ""}`;
    if (pin.className !== cls) pin.className = cls;
    pin.style.left = at.x + "px"; pin.style.top = at.y + "px";
    const label = c.status === "done" ? "✓" : String(numOf(c));
    if (pin.textContent !== label) pin.textContent = label;
    pin.title = `#${numOf(c)} ${c.thread[0]?.text.slice(0, 80) || ""}`;
    noteFor(layer, c, at.x, at.y, notes);
  }
  for (const n of old.values()) n.remove();
  for (const n of notes.values()) n.remove();
}
/** the one frame where a comment's answer card shows: the frame it was written in, else one of its size, else the first */
function homesNow() {
  const live = app.board.frames().filter((f) => f.state === "live" && !f.hidden);
  const out = new Map();
  for (const c of list) {
    if (c.where || !claudeSaid(c)) continue;
    const mine = live.filter((f) => app.board.pageKey(f) === c.page);
    const f = mine.find((x) => x.id === c.context?.frame) || mine.find((x) => c.frame && x.w === c.frame.w && x.h === c.frame.h) || mine[0];
    if (f) out.set(c.id, f.id);
  }
  return out;
}
/** a comment the CLI pinned by a CSS path: once the studio finds its element, the full anchor is stored */
async function upgrade(c, el, page) {
  upgraded.add(c.id);
  const anchor = anchorOf(el, page);
  if (!anchor.k) return;
  const r = await api("comments/update", { id: c.id, anchor });
  if (r.ok) took(r);
}

function drawPins() {
  const seen = new Map();
  homes = homesNow();
  drawCanvas();
  for (const f of app.board.frames()) {
    const s = drawFrame(f);
    for (const [id, ok] of Object.entries(s)) seen.set(id, seen.get(id) || ok);
  }
  for (const c of list) if (c.anchor && seen.has(c.id)) gone.set(c.id, !seen.get(c.id));
}
function redraw() {
  if (!app.board) return;
  drawPins();
  drawPanel();
  drawThread();
  drawButton();
}

// ── the tool: C, then a click ──
function drawButton() {
  const b = $("#comment-btn"); if (!b) return;
  b.setAttribute("aria-pressed", String(armed));
  const n = list.filter((c) => !closed(c)).length;
  b.dataset.count = n || "";
}
function arm(on = !armed) {
  if (on && app.mode !== "edit") { toast("Comments are placed in edit mode: press E, then C", { ms: 2400 }); return; }
  armed = on;
  document.body.classList.toggle("sk-commenting", armed);
  if (armed && shell.currentRight?.() !== "comments") shell.showRight("comments");     // as in Figma: the comments beside
  if (!armed) closeComposer();
  drawButton();
}

function claim({ frame, el, e, x, y }) {
  if (!armed) return false;
  if (composer) { closeComposer(); }
  const win = frame.win();
  const sx = win ? win.scrollX : 0, sy = win ? win.scrollY : 0;
  const page = app.board.pageKey(frame);
  // a click on an element anchors to it; on the page itself (or with ⌥) it is a spot on the page
  let anchor = null, point = { x: x + sx, y: y + sy }, about = null;
  const spot = e.altKey || !el || el.tagName === "BODY" || el.tagName === "HTML";
  if (!spot) {
    const it = app.sel.item(frame, el);
    if (it) {
      anchor = it.anchor; about = it.about;
      const r = el.getBoundingClientRect();
      point = { ...point, dx: x - r.left, dy: y - r.top };
    }
  }
  let path = page;
  try { path = win ? win.location.pathname + win.location.search : page; } catch {}
  const state = holdNow && holdNow.anchor && (!holdNow.frame || holdNow.frame === frame.id) ? { anchor: holdNow.anchor, state: holdNow.state } : undefined;
  const context = { frame: frame.id, page, path, w: frame.w, h: frame.h, mode: app.mode === "live" ? "live" : "edit", scroll: { x: sx, y: sy }, state, zoom: zoomNow() };
  // the pin of the composer where the comment's own pin will be: beside its element
  let fx = x, fy = y;
  if (anchor && el && win) { const b = beside(el.getBoundingClientRect(), win, list.filter((c) => c.anchor && !c.where && c.page === page && find(frame.doc(), c.anchor) === el && shownOnBoard(c)).length); fx = b.x; fy = b.y; }
  openComposer({ frame, page, anchor, point, about, context, cx: e.clientX, cy: e.clientY, fx, fy });
  return true;
}
/** C, then a click on the empty canvas: a spot of the canvas page; on a frame's label: a point on that frame */
function claimCanvas({ e }) {
  if (!armed) return false;
  if (composer) closeComposer();
  const at = toWorld(e.clientX, e.clientY), id = canvasId();
  openComposer({ frame: null, layer: app.board.world, page: `canvas:${id}`, anchor: null, point: null, where: { canvas: id, x: at.x, y: at.y },
    context: { page: `canvas:${id}`, mode: app.mode === "live" ? "live" : "edit", zoom: zoomNow() }, cx: e.clientX, cy: e.clientY, fx: at.x, fy: at.y, what: "a spot on the canvas" });
  return true;
}
function claimLabel(e) {
  if (!armed || e.button !== 0) return;
  const lab = e.target.closest?.(".lab"); if (!lab) return;
  const f = app.board.frames().find((x) => x.lab === lab); if (!f) return;
  e.stopPropagation(); e.preventDefault(); e.__skComment = true;   // (the closer below lets this press be)
  if (composer) closeComposer();
  const at = toWorld(e.clientX, e.clientY);
  const fx0 = f.x ?? f.el.offsetLeft, fy0 = f.y ?? f.el.offsetTop;
  const page = app.board.pageKey(f);
  openComposer({ frame: null, layer: app.board.world, page, anchor: null, point: null, where: { object: f.id, dx: at.x - fx0, dy: at.y - fy0 },
    context: { frame: f.id, page, w: f.w, h: f.h, mode: app.mode === "live" ? "live" : "edit", zoom: zoomNow() }, cx: e.clientX, cy: e.clientY, fx: at.x, fy: at.y, what: `the frame ${f.w}×${f.h}` });
}

function openComposer(o) {
  const pin = document.createElement("div");
  pin.className = "cpin is-new";
  pin.style.left = o.fx + "px"; pin.style.top = o.fy + "px";
  (o.layer || o.frame.hl).appendChild(pin);
  const el = document.createElement("div");
  el.className = "cpop ccompose";
  el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "New comment");
  const forClaude = store.get("comments:for-claude", false);
  el.innerHTML = `<div class="cpop__where">${esc(pageTitle(o.page))} · ${o.anchor ? esc(o.about?.name || o.anchor.tag) : esc(o.what || "a spot on the page")}${o.context?.state ? ` · ${esc(o.context.state.state)}` : ""}</div>
    <textarea class="cpop__text" rows="2" placeholder="Add a comment" aria-label="Comment"></textarea>
    <div class="cpop__row"><label class="cpop__claude"><input type="checkbox"${forClaude ? " checked" : ""}> For Claude</label>
    <span class="cpop__hint"><kbd>↵</kbd> send · <kbd>⇧↵</kbd> new line</span>
    <button type="button" class="cbtn primary" disabled>Comment</button></div>`;
  document.body.appendChild(el);
  place(el, o.cx + 14, o.cy - 18);
  const ta = $("textarea", el), send = $(".cbtn", el), box = $("input", el);
  ta.addEventListener("input", () => { send.disabled = !ta.value.trim(); });
  box.addEventListener("change", () => store.set("comments:for-claude", box.checked));
  const go = async () => {
    const text = ta.value.trim();
    if (!text) return;
    send.disabled = true; ta.disabled = true;
    const res = await api("comments", { page: o.page, anchor: o.anchor, point: o.point, frame: o.frame ? { w: o.frame.w, h: o.frame.h } : null, where: o.where, context: o.context, text, by: "Tim", forClaude: box.checked });
    const c = took(res);
    if (!c) { send.disabled = false; ta.disabled = false; return; }
    closeComposer();
    arm(false);                                            // one comment, then the tool is put down (as in Figma)
    if (c.forClaude) toast(`#${numOf(c)} for Claude: an agent finds it with «site-kit studio comments --open --claude»`, { ms: 5000 });
  };
  send.onclick = go;
  el.addEventListener("keydown", (e) => {
    e.stopPropagation();                                   // the studio's keys (E, S, C …) are not typed here
    if (e.key === "Escape") { e.preventDefault(); closeComposer(); }
    else if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); }
  });
  composer = { el, pin, ...o };
  setTimeout(() => ta.focus(), 0);
}
function closeComposer() {
  if (!composer) return;
  composer.el.remove(); composer.pin.remove();
  composer = null;
}

/** a popover at a point of the screen, kept inside the window */
function place(el, x, y) {
  const r = el.getBoundingClientRect();
  el.style.left = clamp(x, 8, innerWidth - r.width - 8) + "px";
  el.style.top = clamp(y, 48, innerHeight - r.height - 8) + "px";
}

// ── a thread ──
function pinOf(id, frameId) {
  const all = app.board.frames().filter((f) => f.state === "live").map((f) => [f, f.hl.querySelector(`.cpin[data-id="${CSS.escape(id)}"]`)]).filter(([, p]) => p);
  const onCanvas = app.board.world?.querySelector(`:scope > .cpin[data-id="${CSS.escape(id)}"]`);
  if (onCanvas) all.unshift([{ id: null }, onCanvas]);
  const canvas = app.board.canvas.getBoundingClientRect();
  const inView = ([, p]) => { const r = p.getBoundingClientRect(); return r.right > canvas.left && r.left < canvas.right && r.bottom > canvas.top && r.top < canvas.bottom; };
  return (all.find(([f, p]) => f.id === frameId && inView([f, p])) || all.find(inView) || [])[1] || null;
}
function openThread(id, frame) {
  closeComposer();
  if (thread?.id !== id) { thread?.el.remove(); thread = { id, frameId: frame?.id || null, el: null }; }
  drawPins();
  drawThread({ focus: true });
  drawPanel();
}
function letGo() { if (restored) { try { restored.win.__skProto?.hold?.(null); } catch {} restored = null; } }
function closeThread() {
  letGo();
  if (!thread) return;
  thread.el?.remove(); thread = null;
  drawPins(); drawPanel();
}
function drawThread({ focus = false } = {}) {
  if (!thread) return;
  const c = byId(thread.id);
  if (!c) { closeThread(); return; }
  let el = thread.el;
  const was = el ? $(".cpop__text", el) : null;
  const draft = was?.value || "", caret = was ? [was.selectionStart, was.selectionEnd] : null;
  const hadFocus = el && el.contains(document.activeElement) && document.activeElement.matches("textarea");
  if (!el) {
    el = thread.el = document.createElement("div");
    el.className = "cpop cthread"; el.setAttribute("role", "dialog");
    el.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); closeThread(); }
      else if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.target.matches("textarea")) { e.preventDefault(); reply(); }
    });
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    document.body.appendChild(el);
  }
  el.setAttribute("aria-label", `Comment ${numOf(c)}`);
  el.dataset.id = c.id;                                              // which comment (real.js adds «Check now» by it)
  const isGone = gone.get(c.id);
  el.innerHTML = `<header class="cpop__head">
      <span class="cnum is-${stateOf(c)}">${numOf(c)}</span>
      <span class="cpop__title"><b>${esc(pageTitle(c.page))}</b> · ${esc(c.place || "")}${isGone ? ` <span class="cgone">element not found</span>` : ""}</span>
      <button type="button" class="cic" data-act="status" title="${closed(c) ? "Reopen" : "Resolve"}" aria-label="${closed(c) ? "Reopen" : "Resolve"}">${closed(c) ? "↺" : "✓"}</button>
      <button type="button" class="cic" data-act="close" title="Close (Esc)" aria-label="Close">✕</button>
    </header>
    ${c.status !== "open" ? `<div class="cpop__status">${c.status === "done" ? "Done: Claude made the change" : "Resolved"}${c.request ? ` · <code>${esc(c.request)}/</code>` : ""}</div>` : c.request ? `<div class="cpop__status">Request <code>${esc(c.request)}/</code></div>` : ""}
    <ol class="centries">${c.thread.map((e) => `<li class="centry${e.by === "Claude" ? " is-claude" : ""}">
      <div class="centry__by"><span class="cav">${esc((e.by || "?")[0])}</span><b>${esc(e.by)}</b><time datetime="${esc(e.at)}" title="${esc(new Date(e.at).toLocaleString())}">${esc(when(e.at))}</time></div>
      <div class="centry__text">${esc(e.text)}</div>
      ${e.ops?.length ? `<ul class="cops">${e.ops.map((o) => `<li title="${esc(o)}">${esc(opLabel(o))}</li>`).join("")}</ul>` : ""}
    </li>`).join("")}</ol>
    <div class="cpop__reply">
      <textarea class="cpop__text" rows="1" placeholder="Reply" aria-label="Reply"></textarea>
      <div class="cpop__row"><label class="cpop__claude"><input type="checkbox" data-act="claude"${c.forClaude ? " checked" : ""}> For Claude</label>
      <span class="cpop__hint"><kbd>↵</kbd> send</span><button type="button" class="cbtn primary" data-act="reply"${draft.trim() ? "" : " disabled"}>Reply</button></div>
    </div>`;
  const ta = $(".cpop__text", el);
  ta.value = draft;
  ta.addEventListener("input", () => { $("[data-act=reply]", el).disabled = !ta.value.trim(); });
  $("[data-act=close]", el).onclick = closeThread;
  $("[data-act=reply]", el).onclick = reply;
  $("[data-act=status]", el).onclick = async () => took(await api("comments/status", { id: c.id, status: closed(c) ? "open" : "resolved" }));   // done → resolved
  $("[data-act=claude]", el).onchange = async (e) => took(await api("comments/update", { id: c.id, forClaude: e.target.checked }));
  const list_ = $(".centries", el); list_.scrollTop = list_.scrollHeight;
  positionThread();
  if (hadFocus) { ta.focus(); if (caret) ta.setSelectionRange(caret[0], caret[1]); }   // an answer arriving mid-sentence
  else if (focus) setTimeout(() => ta.focus(), 0);
}
async function reply() {
  const c = byId(thread?.id); if (!c) return;
  const ta = $(".cpop__text", thread.el), text = ta.value.trim();
  if (!text) return;
  ta.disabled = true;
  const r = await api("comments/reply", { id: c.id, text, by: "Tim" });
  ta.disabled = false;
  if (took(r) && thread?.el) { $(".cpop__text", thread.el).value = ""; $("[data-act=reply]", thread.el).disabled = true; $(".cpop__text", thread.el).focus(); }
}
function positionThread() {
  if (!thread?.el) return;
  const pin = pinOf(thread.id, thread.frameId);
  if (pin) { const r = pin.getBoundingClientRect(); place(thread.el, r.right + 10, r.top - 6); return; }
  if (!thread.el.style.left) { const c = app.board.canvas.getBoundingClientRect(); place(thread.el, c.right - 340, c.top + 16); }
}

/** the board shows the comment: a frame of its page (the one it was made in, if the board has it), its element in
 *  view, its thread open */
async function focusComment(id) {
  const c = byId(id); if (!c) return;
  const b = app.board;
  if (shell.currentView() !== "board") shell.showView("board");
  letGo();
  if (c.where) {                                             // on the canvas: that canvas page, the spot in the middle
    if (c.where.canvas != null && c.where.canvas !== canvasId() && app.canvas?.open) { await app.canvas.open(c.where.canvas); await sleep(60); }
    const at = placeOnCanvas(c);
    if (!at) { toast("This comment's place is not on the open canvas page", { ms: 3000 }); return; }
    const r = b.canvas.getBoundingClientRect(), k = c.context?.zoom || b.view.k;
    b.view.k = k; b.view.tx = r.width / 2 - at.x * k; b.view.ty = r.height / 2 - at.y * k;
    b.apply();
    await sleep(30);
    openThread(c.id, null);
    return;
  }
  const frames = b.frames().filter((f) => !f.hidden && (b.pageKey(f) === c.page || f.page === c.page));
  if (!frames.length) { toast(`«${pageTitle(c.page)}» is not on this board: its comments show when a board holds it`, { ms: 3200 }); return; }
  // the frame it was made in; else the widest up to a desktop's (a comment from the CLI names no frame)
  const fixed = frames.filter((x) => x.kind !== "scrub");
  const f = frames.find((x) => x.id === c.context?.frame) || fixed.find((x) => c.frame && x.w === c.frame.w && x.h === c.frame.h)
    || fixed.filter((x) => x.w <= 1440).sort((a, b) => b.w - a.w)[0] || fixed[0] || frames[0];
  b.zoomToFrames([f]);
  for (let t = 0; t < 80 && f.state !== "live"; t++) await sleep(100);
  const doc = f.doc(), win = f.win();
  if (doc && win) {
    const el = c.anchor && find(doc, c.anchor);
    const sc = c.context?.scroll;
    // what the person saw (comment 37): the frame scrolled as it was (when the element is still in that view)
    const inView = (y) => { if (!el) return true; const r = el.getBoundingClientRect(), top = r.top + win.scrollY; return top + r.height > y && top < y + win.innerHeight; };
    if (sc && c.context.frame === f.id && inView(sc.y)) win.scrollTo({ left: sc.x, top: sc.y, behavior: "instant" });
    else if (el) el.scrollIntoView({ block: "center", behavior: "instant" });
    else if (c.point) win.scrollTo({ top: Math.max(0, c.point.y - win.innerHeight / 2), behavior: "instant" });
    // a state it was written in, held again until the thread closes
    const st = c.context?.state;
    if (st && win.__skProto?.hold) { try { if (win.__skProto.hold(st.anchor, st.state)) restored = { win }; } catch {} }
  }
  await sleep(30);
  openThread(c.id, f);
}

// ── the panel ──
function drawPanel() {
  if (!panel) return;
  const counts = { open: list.filter((c) => !closed(c)).length, claude: list.filter(forClaudeNow).length, resolved: list.filter(closed).length };
  const keep = (c) => (filter === "open" ? !closed(c) : filter === "claude" ? forClaudeNow(c) : closed(c));
  const shown = list.filter(keep);
  const pages = [...new Set(shown.map((c) => c.page))].sort((a, b) => {
    const i = (p) => { const k = app.state.pages.findIndex((x) => x.path === p); return k < 0 ? 1e3 : k; };
    return i(a) - i(b) || String(a).localeCompare(String(b));
  });
  const scroll = $(".clist", panel)?.scrollTop || 0;
  panel.innerHTML = `<div class="chead">
      <div class="cfilter" role="radiogroup" aria-label="Show">${[["open", "Open"], ["claude", "For Claude"], ["resolved", "Resolved"]].map(([k, t]) => `<button type="button" role="radio" data-f="${k}" aria-checked="${filter === k}">${t}<span class="n">${counts[k] || ""}</span></button>`).join("")}</div>
    </div>
    <div class="clist">${!loaded ? `<p class="cempty">Reading the comments…</p>` : shown.length ? pages.map((p) => `<section><h4>${esc(pageTitle(p))}</h4>${shown.filter((c) => c.page === p).map((c) => {
      const last = c.thread.at(-1) || {}, first = c.thread[0] || {};
      const live = liveName(c);
      return `<button type="button" class="crow${thread?.id === c.id ? " is-open" : ""}" data-id="${esc(c.id)}">
        <span class="cnum is-${stateOf(c)}">${c.status === "done" ? "✓" : numOf(c)}</span>
        <span class="crow__body"><span class="crow__text">${esc(first.text)}</span>
        <span class="crow__meta">${esc(first.by)} · ${esc(when(first.at))}${c.thread.length > 1 ? ` · ${c.thread.length - 1} ${c.thread.length === 2 ? "reply" : "replies"}${last.by === "Claude" ? ", last by Claude" : ""}` : ""}</span>
        <span class="crow__place">${esc(live || c.place || "")}${gone.get(c.id) ? ` <span class="cgone">element not found</span>` : ""}</span></span></button>`;
    }).join("")}</section>`).join("")
      : `<p class="cempty">${filter === "resolved" ? "Nothing resolved yet." : filter === "claude" ? "No open comments for Claude." : "No open comments."}<br>Press <kbd>C</kbd>, then click an element or a spot on the board.</p>`}</div>`;
  $(".clist", panel).scrollTop = scroll;
  panel.querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { filter = b.dataset.f; store.set("comments:filter", filter); redraw(); }));
  panel.querySelectorAll(".crow").forEach((b) => (b.onclick = () => focusComment(b.dataset.id)));
}
/** the element in words from a live frame («card», «1 of 6 cards, from items.json»), else the server's words */
function liveName(c) {
  if (!c.anchor) return null;
  for (const f of app.board.frames()) {
    if (f.state !== "live" || app.board.pageKey(f) !== c.page) continue;
    const doc = f.doc(); const el = doc && find(doc, c.anchor);
    if (!el) continue;
    const d = describe(el);
    return d.repeat ? `${d.name} · ${d.repeat.i} of ${d.repeat.of}, from ${d.repeat.from.split("/").pop()}` : d.name;
  }
  return null;
}

// ── start ──
export function initComments() {
  shell.sheet("comments.css");
  const b = app.board;
  b.claim(claim);
  b.claimEmpty?.(claimCanvas);
  addEventListener("pointerdown", claimLabel, true);
  shell.key("c", () => arm(), { help: "Comment: click an element or a spot (Esc to stop)" });
  shell.key("escape", () => { if (composer) { closeComposer(); return; } if (thread) { closeThread(); return; } if (!armed) return false; arm(false); }, { frames: true });
  $("#comment-btn")?.addEventListener("click", () => arm());
  shell.right("comments", { title: "Comments", order: 30, mount: (el) => { panel = el; el.classList.add("cpanel"); drawPanel(); } });

  on("server", (ev) => { if (ev.type === "comments" || (ev.type === "files" && /comments\//.test(ev.file || ""))) reload(); });
  on("frame-live", (f) => {
    const doc = f.doc();
    if (doc && !docs.has(doc)) { docs.add(doc); doc.addEventListener("scroll", () => { drawFrame(f); positionThread(); }, { passive: true, capture: true }); }
    drawFrame(f);
  });
  on("proto", () => setTimeout(drawPins, 80));
  on("hold", (h) => { holdNow = h || null; });
  on("canvas-page", () => drawPins());
  on("canvas-objects", () => drawPins());
  on("view", () => positionThread());
  on("mode", (m) => { if (m !== "edit" && armed) arm(false); });
  // layouts move (fonts, scripts, the site's own reveals): the pins follow, as the highlights do
  setInterval(() => { if (list.length && !document.hidden) { drawPins(); positionThread(); } }, 500);
  setInterval(() => { if (panel && !panel.hidden && list.length) drawPanel(); }, 60000);   // «5 min» ages
  // a click outside a thread or the composer puts it away (an empty composer only: written words are kept)
  addEventListener("pointerdown", (e) => {
    if (thread?.el && !thread.el.contains(e.target) && !e.target.closest?.(".cpin, .crow, .cnote")) closeThread();
    if (composer && !e.__skComment && !composer.el.contains(e.target) && !$("textarea", composer.el).value.trim()) closeComposer();
  }, true);
  load({ quiet: true });
  app.comments = { load, list: () => list, focus: focusComment, arm, open: openThread };
}
