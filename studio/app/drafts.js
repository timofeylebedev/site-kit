// Claude's work on the board (CONTRACTS.md §7, §8): every draft, option and new page in design/prototype/drafts/ is a
// row of live frames. An option or a draft sits right under its page's row, at the same screens, so its frames stand
// column by column under the original's (an aligned group; one row with the original and its options side by side
// would need the board's layout to place frames within a row by screen, which it does not). A new page has its own row
// at the end. Each row's label has Keep, Discard and Open, and says what Claude is waiting for (needs).
//
// The rows follow the server's news: a draft made by the CLI appears with no reload (and a quiet toast), its files
// edited reload only its own frames (the draft's page does that itself: drafts.mjs), a discard takes its frames away.
// A row is new until looked at: its frames live and on screen at a readable size for 1.5 s, or a click on its label.
//
// A draft's frames also show the prototype of its base page (server.mjs payload, drafts.mjs draftOps): proto.js asks
// app.proto.draftOps for their ops, and this part answers with the base page's ops too, leaving out the ones that land
// inside a section option's own markup, each op decided once per frame.
import { app, api, on, emit, toast, esc } from "./state.js";
import { shell } from "./shell.js";
import { popover, closePopover } from "./controls.js";
import { forPage, pagesOf } from "../kit/proto/ops.js";

const SEEN_MS = 1500;            // on screen this long at a readable size: looked at
const READABLE_PX = 200;         // a frame at least this wide on screen can be read
const REFRESH_MS = 120;          // server news come in bursts (a CLI writes several files): one refresh for them

let drafts = [];                 // GET api/drafts, oldest first
let known = null;                // ids seen in the last refresh (null before the first: no toasts for what was there)
const rows = new Map();          // draft id → its row object (the board keeps these; changed in place when only words change)
const pending = new Map();       // draft id → true: discarded, its request out (its row is gone already)
const inflight = new Map();      // draft id → the discard's promise (flush waits for them)
const seenSent = new Set();      // ids whose seen POST is out
const onScreen = new Map();      // draft id → since when its frames have been readable on screen

const kindWord = (d) => d.kind;   // after a look: its kind (page, option, draft); «new» before
const pageName = (page) => (app.state.pages.find((p) => p.path === page) || {}).title || (page ? "/" + page : "Home");
// the section's word: its block class (hero, card), else its tag
const sectionName = (d) => {
  const s = d.section;
  if (!s) return "";
  const c = (s.classes || []).find((x) => !/^(section|col)$/.test(x) && !x.includes("--"));
  return (c ? c.split("__")[0] : s.tag || "section").replace(/-/g, " ");
};
const shortName = (d) => { const n = String(d.name || d.id).replace(/^option\s+/i, ""); return n.length === 1 ? n.toLowerCase() : n; };
// the same section as drafts.mjs sameSection decides it: its key, its data items (an item by its own key in its list,
// else its pointer) and its place among those; a section without a key by its path (one helper writes several sections)
const sectionKey = (s) => (!s ? "" : s.k ? `${s.k}|${(s.items || []).map((x) => (x.ik ? `${String(x.ptr || "").replace(/\/[^/]*$/, "")}|${x.ik}` : x.ptr)).join(">")}|${s.n || 0}` : `path:${s.path || ""}`);
const group = (d) => `${d.kind}|${d.page}|${sectionKey(d.section)}`;
const urlOf = (d) => `/${d.page}?sk-draft=${d.id}`;

function titleOf(d) {
  if (d.kind === "page") return d.name || pageName(d.page);
  if (d.kind === "option") { const n = shortName(d); return `${sectionName(d) || pageName(d.page)} · ${n.length === 1 ? "option " + n : n}`; }
  return d.name;
}
function noteOf(d) {
  if (d.kind === "page") return `/${d.page}${d.from != null ? ` · laid out as ${pageName(d.from)}` : ""}`;
  return `${d.kind === "option" ? "option" : "draft"} of ${pageName(d.page)}${d.section ? "" : " (the whole page)"}`;
}
function actionsOf(d) {
  const kept = d.kept ? `<span class="dr-kept" title="The one to make real">✓ kept</span>` : `<button type="button" class="dr-btn" data-act="keep" title="Keep this one: it is the one to make real">Keep</button>`;
  const needs = (d.needs || []).map((n) => `<span class="dr-need" title="Claude is waiting for this change in the site's code">needs ${esc(n)} — waiting</span>`).join("");
  return `<span class="dr-acts" data-draft="${esc(d.id)}">${kept}<button type="button" class="dr-btn" data-act="discard" title="Throw it away: its folder, its prototype changes and its comments">Discard</button><button type="button" class="dr-btn" data-act="open" title="Open it in a new tab">Open ↗</button>${needs}</span>`;
}
function rowOf(d) {
  return {
    id: "draft:" + d.id, page: "draft:" + d.id, url: urlOf(d), draft: d.id,
    title: titleOf(d), note: noteOf(d), badge: d.seen ? kindWord(d) : "new", seen: !!d.seen,
    after: d.kind === "page" ? null : d.page, always: true, variant: true, actions: actionsOf(d),
  };
}

// ── the rows on the board ──
function order(list) {
  // options and drafts after their page, grouped by section (oldest first within), new pages last
  const shown = list.filter((d) => !pending.has(d.id));
  const pages = shown.filter((d) => d.kind === "page");
  const rest = shown.filter((d) => d.kind !== "page");
  const groups = [...new Set(rest.map(group))];
  return [...groups.flatMap((g) => rest.filter((d) => group(d) === g)), ...pages];
}
let shape = "";
function draw() {
  const b = app.board;
  const list = order(drafts);
  const next = list.map((d) => { const r = rowOf(d), was = rows.get(d.id); if (!was) return r; Object.assign(was, r); return was; });
  for (const id of [...rows.keys()]) if (!list.some((d) => d.id === id)) rows.delete(id);
  for (const r of next) rows.set(r.draft, r);
  // only a change in which rows there are reorders the board; a word or a badge is redrawn in place
  const s = next.map((r) => `${r.id}|${r.after}|${r.url}`).join("\n");
  if (s !== shape) { shape = s; b.setRows(next); }
  else {
    for (const f of b.frames()) if (f.row && f.row.draft && rows.get(f.row.draft)) f.title = f.row.title;
    b.apply();
  }
  paint();
}
// dimmed: the options of a section (or a page) one of which is kept
function paint() {
  const keptGroups = new Set(drafts.filter((d) => d.kept).map(group));
  const dim = new Set(drafts.filter((d) => !d.kept && keptGroups.has(group(d))).map((d) => "draft:" + d.id));
  for (const f of app.board.frames()) f.el.classList.toggle("dr-dim", dim.has(f.rowId));
  for (const el of document.querySelectorAll(".lab.row[data-row]")) el.classList.toggle("dr-dim", dim.has(el.dataset.row));
}

function say(d) {
  const who = !d.by || d.by === "claude" ? "Claude" : d.by === "studio" ? "The studio" : d.by[0].toUpperCase() + d.by.slice(1);
  if (d.kind === "page") return `${who} made a new page: ${d.name}`;
  if (d.kind === "draft") return `${who} made a draft of ${pageName(d.page)}`;
  return `${who} made an option of the ${sectionName(d) || pageName(d.page)}: ${shortName(d)}`;
}

// the list as the server has it now (any answer carries it): what is new to this page is said once, in a toast
function take(list) {
  drafts = list;
  if (known) for (const d of drafts) if (!known.has(d.id)) toast(say(d), { ms: 3200 });
  known = new Set(drafts.map((d) => d.id));
  draw();
}

let refreshing = null, again = false;
async function refresh() {
  if (refreshing) { again = true; return refreshing; }
  refreshing = (async () => {
    const r = await api("drafts");
    if (!r || !Array.isArray(r.drafts)) return;
    take(r.drafts);
    app.metrics.drafts = { rows: rows.size, at: performance.now() };
  })().finally(() => { refreshing = null; if (again) { again = false; refresh(); } });
  return refreshing;
}
let timer = 0;
const soon = () => { clearTimeout(timer); timer = setTimeout(refresh, REFRESH_MS); };

// ── Keep, Discard, Open ──
async function keep(d) {
  const r = await api("drafts/keep", { id: d.id });
  if (!r.ok) { toast(`Not kept: ${titleOf(d)}`, { kind: "err", detail: r.error || "" }); return; }
  if (Array.isArray(r.drafts)) take(r.drafts);
  emit("draft-keep", r.draft || d);
  toast(`Kept ${titleOf(d)}${drafts.some((x) => x.id !== d.id && group(x) === group(d)) ? "; the others are dimmed" : ""}`);
}
// Discard asks first (a popover at the button: Discard / Keep it), then goes at once: the row, its frames and its
// selection now, the files with the one request (no Undo's wait: Tim, round 3 — the old 6 s wait read as a slow button)
function askDiscard(d, from) {
  if (pending.has(d.id)) return;
  const el = popover(from, `<div class="dr-ask"><p>Discard <b>${esc(titleOf(d))}</b>?</p><p class="dr-ask__sub">Its folder, its prototype changes and its comments go. This cannot be undone.</p>
    <div class="dr-ask__btns"><button type="button" class="dr-btn" data-a="no">Keep it</button><button type="button" class="dr-btn dr-btn--danger" data-a="yes">Discard</button></div></div>`, { cls: "dr-ask-pop" });
  el.querySelector('[data-a="yes"]').onclick = () => { closePopover(false); discard(d); };
  el.querySelector('[data-a="no"]').onclick = () => closePopover();
  el.querySelector('[data-a="yes"]').focus();
}
function discard(d) {
  if (pending.has(d.id)) return;
  // a selection in its frames goes with them (an edit made then would land on a page that is no more)
  if (app.sel && app.sel.items.some((it) => it.frame && it.frame.rowId === "draft:" + d.id)) app.sel.clear();
  pending.set(d.id, true);
  draw();
  const p = commitDiscard(d.id, titleOf(d)).finally(() => inflight.delete(d.id));
  inflight.set(d.id, p);
  return p;
}
async function commitDiscard(id, title) {
  const r = await api("drafts/discard", { id });
  pending.delete(id);
  if (!r.ok) toast(`Not discarded: ${title}`, { kind: "err", detail: r.error || "" });
  else toast(`Discarded ${title}`);
  if (Array.isArray(r.drafts)) take(r.drafts); else draw();
}
const flush = () => Promise.all([...inflight.values()]);

function open(d) {
  window.open(urlOf(d), "_blank", "noopener");
  markSeen(d);
}

// ── new until looked at ──
async function markSeen(d) {
  if (!d || d.seen || seenSent.has(d.id) || pending.has(d.id)) return;
  seenSent.add(d.id);
  const r = await api("drafts/seen", { id: d.id });
  seenSent.delete(d.id);
  if (r.ok && Array.isArray(r.drafts)) take(r.drafts);
}
function watchSeen() {
  // a studio in a hidden tab (Tim talking to Claude elsewhere) looks at nothing
  if (document.visibilityState !== "visible") { onScreen.clear(); return; }
  const b = app.board, c = b.canvas.getBoundingClientRect(), now = performance.now();
  for (const d of drafts) {
    if (d.seen || pending.has(d.id)) { onScreen.delete(d.id); continue; }
    // one of its frames live, its page loaded, at least READABLE_PX wide and mostly inside the canvas
    const ok = b.frames().some((f) => {
      if (f.rowId !== "draft:" + d.id || f.hidden || f.state !== "live") return false;
      const doc = f.doc(); if (!doc || doc.readyState !== "complete") return false;
      const s = b.toScreen(f);
      if (s.w < READABLE_PX) return false;
      const w = Math.min(s.x + s.w, c.width) - Math.max(s.x, 0), h = Math.min(s.y + s.h, c.height) - Math.max(s.y, 0);
      return w > 0 && h > 0 && (w * h >= 0.4 * s.w * s.h || (w >= READABLE_PX && h >= 150));
    });
    if (!ok) { onScreen.delete(d.id); continue; }
    if (!onScreen.has(d.id)) onScreen.set(d.id, now);
    else if (now - onScreen.get(d.id) >= SEEN_MS) { onScreen.delete(d.id); markSeen(d); }
  }
}

// ── the base page's ops in a draft's frames (proto.js applyFrames asks) ──
const decided = new WeakMap();   // a frame's window → Map(op id → applies)
function draftOps(f, sk, page, was) {
  const base = was.base, ops = forPage(app.proto.ops, page, base);
  if (!was.section) return ops;
  const win = f.win(), doc = f.doc();
  if (!win || !doc) return ops.filter((o) => !(was.without || []).includes(o.id));
  let m = decided.get(win);
  if (!m) {                                                        // the server's decision first: what it left out, what it sent
    m = new Map();
    for (const id of was.without || []) m.set(id, false);
    for (const o of was.ops || []) m.set(o.id, true);
    decided.set(win, m);
  }
  return ops.filter((o) => {
    const ps = pagesOf(o);
    if (!ps || ps.includes(page) || !ps.includes(base)) return true;
    if (!m.has(o.id)) {
      const anchors = [].concat(o.targets || [], o.target || [], o.to?.parent || [], o.to?.before || []).filter((a) => a && a.page === base);
      m.set(o.id, !anchors.some((a) => { let el = null; try { el = sk.find(doc, a); } catch {} return !!el && !!el.closest("[data-sk-option]"); }));
    }
    return m.get(o.id);
  });
}

export function initDrafts() {
  shell.sheet("drafts.css");
  if (app.proto) app.proto.draftOps = draftOps;
  on("server", (ev) => { if (ev.type === "drafts" || (ev.type === "files" && String(ev.file || "").includes("/drafts/"))) soon(); });
  on("board", () => paint());                                      // a board opened again: its frames and labels are new
  on("row-click", ({ row, event }) => {
    const d = row && row.draft && drafts.find((x) => x.id === row.draft);
    if (!d) return;
    const btn = event.target.closest?.("[data-act]");
    const act = btn && btn.dataset.act;
    if (act === "keep") keep(d);
    else if (act === "discard") askDiscard(d, btn);
    else if (act === "open") open(d);
    else markSeen(d);
  });
  setInterval(watchSeen, 250);
  app.drafts = { refresh, flush, list: () => drafts, rows: () => [...rows.values()], pending: () => [...pending.keys()] };
  return refresh().catch((e) => console.error("studio: drafts", e));
}
