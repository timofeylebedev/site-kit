// Comments on the canvas (CONTRACTS.md §7, §8): C arms the tool, a click on an element or a spot of a frame opens a
// small composer there, and the comment is pinned to that element (its anchor) in every live frame of its page. A
// click on a pin opens its thread: the answers (Tim's and Claude's), a reply box, Resolve or Reopen and «For Claude».
// The Comments panel on the left lists them by page. The files are design/comments/<id>.json (studio/comments.mjs);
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

const pageTitle = (p) => String(p).startsWith("draft:") ? p.slice(6) : (app.state.pages.find((x) => x.path === p) || {}).title || "/" + p;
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
  if (c.anchor) {
    const el = find(doc, c.anchor);
    if (el) {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return { el, hidden: true };            // not shown at this screen
      const x = r.left + (p && p.dx != null ? clamp(p.dx, 0, r.width) : Math.min(8, r.width / 2));
      const y = r.top + (p && p.dy != null ? clamp(p.dy, 0, r.height) : Math.min(8, r.height / 2));
      return { x, y, el };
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

function drawFrame(f) {
  // pins are kept and moved, never redrawn: a pin replaced between a press and its release would lose the click
  const old = new Map([...f.hl.querySelectorAll(".cpin:not(.is-new)")].map((n) => [n.dataset.id, n]));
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
      const label = c.status === "done" ? "✓" : String(numOf(c));
      if (pin.textContent !== label) pin.textContent = label;
      pin.title = `#${numOf(c)} ${c.thread[0]?.text.slice(0, 80) || ""}${at.gone ? " (its element is not on the page)" : ""}`;
    }
  }
  for (const n of old.values()) n.remove();
  return seen;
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
  openComposer({ frame, page, anchor, point, about, cx: e.clientX, cy: e.clientY, fx: x, fy: y });
  return true;
}

function openComposer(o) {
  const pin = document.createElement("div");
  pin.className = "cpin is-new";
  pin.style.left = o.fx + "px"; pin.style.top = o.fy + "px";
  o.frame.hl.appendChild(pin);
  const el = document.createElement("div");
  el.className = "cpop ccompose";
  el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "New comment");
  const forClaude = store.get("comments:for-claude", false);
  el.innerHTML = `<div class="cpop__where">${esc(pageTitle(o.page))} · ${o.anchor ? esc(o.about?.name || o.anchor.tag) : "a spot on the page"}</div>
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
    const res = await api("comments", { page: o.page, anchor: o.anchor, point: o.point, frame: { w: o.frame.w, h: o.frame.h }, text, by: "Tim", forClaude: box.checked });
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
function closeThread() {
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
  if (took(r)) { $(".cpop__text", thread.el).value = ""; $("[data-act=reply]", thread.el).disabled = true; $(".cpop__text", thread.el).focus(); }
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
  const frames = b.frames().filter((f) => !f.hidden && (b.pageKey(f) === c.page || f.page === c.page));
  if (!frames.length) { toast(`«${pageTitle(c.page)}» is not on this board: its comments show when a board holds it`, { ms: 3200 }); return; }
  // the frame it was made in; else the widest up to a desktop's (a comment from the CLI names no frame)
  const fixed = frames.filter((x) => x.kind !== "scrub");
  const f = fixed.find((x) => c.frame && x.w === c.frame.w && x.h === c.frame.h)
    || fixed.filter((x) => x.w <= 1440).sort((a, b) => b.w - a.w)[0] || fixed[0] || frames[0];
  b.zoomToFrames([f]);
  for (let t = 0; t < 80 && f.state !== "live"; t++) await sleep(100);
  const doc = f.doc(), win = f.win();
  if (doc && win) {
    const el = c.anchor && find(doc, c.anchor);
    if (el) el.scrollIntoView({ block: "center", behavior: "instant" });
    else if (c.point) win.scrollTo({ top: Math.max(0, c.point.y - win.innerHeight / 2), behavior: "instant" });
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
  shell.key("c", () => arm(), { help: "Comment: click an element or a spot (Esc to stop)" });
  shell.key("escape", () => { if (composer) { closeComposer(); return; } if (thread) { closeThread(); return; } if (!armed) return false; arm(false); }, { frames: true });
  $("#comment-btn")?.addEventListener("click", () => arm());
  shell.left("comments", { title: "Comments", order: 20, mount: (el) => { panel = el; el.classList.add("cpanel"); drawPanel(); } });

  on("server", (ev) => { if (ev.type === "comments" || (ev.type === "files" && /comments\//.test(ev.file || ""))) reload(); });
  on("frame-live", (f) => {
    const doc = f.doc();
    if (doc && !docs.has(doc)) { docs.add(doc); doc.addEventListener("scroll", () => { drawFrame(f); positionThread(); }, { passive: true, capture: true }); }
    drawFrame(f);
  });
  on("proto", () => setTimeout(drawPins, 80));
  on("view", () => positionThread());
  on("mode", (m) => { if (m !== "edit" && armed) arm(false); });
  // layouts move (fonts, scripts, the site's own reveals): the pins follow, as the highlights do
  setInterval(() => { if (list.length && !document.hidden) { drawPins(); positionThread(); } }, 500);
  setInterval(() => { if (panel && !panel.hidden && list.length) drawPanel(); }, 60000);   // «5 min» ages
  // a click outside a thread or the composer puts it away (an empty composer only: written words are kept)
  addEventListener("pointerdown", (e) => {
    if (thread?.el && !thread.el.contains(e.target) && !e.target.closest?.(".cpin, .crow")) closeThread();
    if (composer && !composer.el.contains(e.target) && !$("textarea", composer.el).value.trim()) closeComposer();
  }, true);
  load({ quiet: true });
  app.comments = { load, list: () => list, focus: focusComment, arm, open: openThread };
}
