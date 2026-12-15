// The components page (CONTRACTS.md §8, Tim's «All components»): every component of the site, each shown as real
// instances harvested from the real pages (api/components, studio/components.mjs), never a mock.
//
// The list on the left: every block, searchable, with how often it is used. The main area: one component, its kinds
// (the sets of modifiers it is used with) in rows and the board's screens in columns. Each cell is a live instance: an
// <iframe> of the real page at that screen's width and height (so container queries, `--vp` and the page's own styles
// hold), scrolled to the instance and clipped to its box. Only cells in view are live (at most LIVE_MAX, LOADING_MAX
// loading at a time); a cell out of view for FREE_AFTER ms gives its frame back.
//
// States (hover, focus, current, …) are shown without a pointer: the frame's rules for :hover are copied, inside the
// same @media / @container, to :is([data-sk-state~="hover"], :has([data-sk-state~="hover"])) (the same specificity; the
// ancestors match as with a real hover) and the element named by the state's part gets data-sk-state; a state
// attribute or class is set on it. Measured on qq: the copy takes 4–9 ms a frame and the computed styles equal a real
// hover's.
//
// Editing here changes the component, so every instance on every page: choosing a component, a kind, an element or a
// state emits "component-target" with its CSS rule; the Design tab edits that rule, and so does the small list of
// declarations here. Every change is a component op of the prototype (app.proto.edit), applied in these frames at once
// (and previews through "proto-preview"); then every instance is measured and clipped again, so all kinds show the new
// value at every screen together.
import { sets, renderSet } from "./components-set.js";
import { app, api, on, emit, esc, store, toast } from "./state.js";
import { shell } from "./shell.js";
import { find } from "../kit/anchor.js";
import { forPage } from "../kit/proto/ops.js";

const LIVE_MAX = 16, LOADING_MAX = 4, FREE_AFTER = 4000, PAD = 8;
const COLS = { s: 220, m: 320, l: 480 };
const STATE = "data-sk-state";
const $ = (s, el = document) => el.querySelector(s);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const openSrc = (file, line) => `${location.origin}/__open-in-editor?file=${encodeURIComponent(`${app.state.root || ""}${file}:${line || 1}`)}`;
const fileLine = (f, l) => `${f.split("/").pop()}:${l}`;

let data = null;                  // api/components
let root = null, listEl = null, mainEl = null, gridEl = null, declEl = null;
let comp = null;                  // the component shown
let target = null;                // { rule, label, kind: "block" | "modifier" | "element" | "state" }
let stateOn = null;               // the state forced in every instance: { state, on } | null
let cells = [];                   // the instances of the component shown
let io = null, ticker = 0, shownAt = 0;
let colKey = store.get("components:col", "m");
let query = "";

export function initComponents() {
  shell.sheet("components.css");
  shell.view("components", { title: "Components", order: 10, mount, show, hide });
  shell.key("/", () => { if (!root) return false; $(".cv__search", root).focus(); }, { view: "components", help: "Find a component" });
  shell.key(["arrowdown", "j"], () => step(1), { view: "components", help: "The next component", when: () => !!comp });
  shell.key(["arrowup", "k"], () => step(-1), { view: "components", help: "The previous component", when: () => !!comp });
  // the prototype changed (an edit here, on the board, an undo, an agent): every live instance takes it and is clipped anew
  on("proto", () => { for (const c of cells) if (c.state === "live") syncFrame(c); schedule(); drawDecls(); });
  on("proto-preview", (spec) => { for (const c of cells) if (c.state === "live") previewIn(c, spec); schedule(); });
  // a stylesheet changed on disk (Vite swaps it in each frame, and our state copies are lost): copy again, measure again
  on("server", (ev) => {
    if (ev.type === "files" && /\.css$/.test(ev.file || "")) setTimeout(() => { for (const c of cells) if (c.state === "live") { forceState(c); } schedule(); }, 400);
    if (ev.type === "files" && /\.(css|m?js|html)$/.test(ev.file || "") && shell.currentView() === "components") reload();
  });
}

// ── the view ──
function mount(el) {
  root = el;
  el.classList.add("cv");
  el.innerHTML = `
    <aside class="cv__list" aria-label="Components">
      <div class="cv__find"><input type="search" class="cv__search" placeholder="Find a component" aria-label="Find a component" spellcheck="false"></div>
      <div class="cv__items" role="listbox" aria-label="Components" tabindex="0"></div>
      <p class="cv__foot"></p>
    </aside>
    <section class="cv__main" aria-label="The component"><p class="cv__empty">Reading the site's components…</p></section>`;
  listEl = $(".cv__items", el); mainEl = $(".cv__main", el);
  $(".cv__search", el).addEventListener("input", (e) => { query = e.target.value.trim().toLowerCase(); drawList(); });
  $(".cv__search", el).addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "Enter") { e.preventDefault(); const first = $("[data-name]", listEl); if (first) pick(first.dataset.name); listEl.focus(); }
    if (e.key === "Escape") { e.target.value = ""; query = ""; drawList(); listEl.focus(); }
  });
  listEl.addEventListener("click", (e) => { const b = e.target.closest("[data-name]"); if (b) pick(b.dataset.name); });
  io = new IntersectionObserver((list) => {
    const now = performance.now();
    for (const en of list) { const c = en.target.__cell; if (!c) continue; c.visible = en.isIntersecting; c.lastSeen = now; }
    pump();
  }, { root: mainEl, rootMargin: "240px" });
  guardScroll();
  ticker = setInterval(tick, 1000);
  load();
}

/** a page in a frame that scrolls something into view (qq's order page, a focus) scrolls the frame's ancestors in this
 *  document too: the view's scroller is put back unless a person moved it, and a box that only clips is kept at 0 */
let kept = { top: 0, left: 0 };      // where the view's scroller is meant to be
function guardScroll() {
  // a person's scroll: a wheel or a key in the last 1.5 s, or a pointer held down (a scrollbar dragged, a touch)
  let input = 0, held = false;
  const touched = () => (input = performance.now());
  for (const t of ["wheel", "keydown"]) mainEl.addEventListener(t, touched, { passive: true, capture: true });
  root.ownerDocument.addEventListener("keydown", touched, { capture: true, passive: true });
  mainEl.addEventListener("pointerdown", () => { held = true; touched(); }, { passive: true, capture: true });
  for (const t of ["pointerup", "pointercancel"]) root.ownerDocument.defaultView.addEventListener(t, () => { if (held) { held = false; touched(); } }, { passive: true, capture: true });
  root.ownerDocument.addEventListener("scroll", (e) => {
    const t = e.target;
    if (t === mainEl) {
      // (a scroll that goes on from a person's, a touch's momentum, stays theirs)
      if (held || performance.now() - input < 1500) { kept = { top: mainEl.scrollTop, left: mainEl.scrollLeft }; input = performance.now(); }
      else if (mainEl.scrollTop !== kept.top || mainEl.scrollLeft !== kept.left) mainEl.scrollTo({ ...kept, behavior: "instant" });
    } else if (t instanceof Element && (root.contains(t) || t.contains(root)) && t !== listEl && !t.closest(".cv__list") && !(t.scrollTop === 0 && t.scrollLeft === 0)) {
      if (!/auto|scroll/.test(getComputedStyle(t).overflowY + getComputedStyle(t).overflowX)) { t.scrollTop = 0; t.scrollLeft = 0; }
    }
  }, { capture: true, passive: true });
}

function show() {
  shownAt = performance.now();
  if (data) { reload(); if (comp) emitTarget(); }
  requestAnimationFrame(() => pump());
}
function hide() { for (const c of cells) c.visible = false; }

async function load() {
  const t0 = performance.now();
  const r = await api("components");
  if (!r || !r.components) { mainEl.innerHTML = `<p class="cv__empty">The components could not be read: ${esc(r?.error || "no answer")}</p>`; return; }
  data = r;
  app.metrics.components = { harvestMs: r.ms, fetchMs: Math.round(performance.now() - t0), cached: r.cached };
  seedStorage(r.storage);
  drawList();
  const want = store.get("components:pick");
  pick(visibleList().some((c) => c.name === want) ? want : firstPick()?.name);
}
/** the harvest again (a template or a stylesheet changed): redrawn only when it differs */
async function reload() {
  const r = await api("components");
  if (!r || !r.components || (data && r.sig === data.sig)) return;
  data = r;
  drawList();
  if (comp) { const next = data.components.find((c) => c.name === comp.name); if (next) pick(next.name, { keepState: true }); }
}

/** what the site's audit puts into a browser (qq: a bag and favourites): only keys this browser does not have yet, so a
 *  visitor's own bag on the dev site is never replaced */
function seedStorage(storage) {
  if (!storage || typeof storage !== "object") return;
  for (const [k, v] of Object.entries(storage)) { try { if (localStorage.getItem(k) == null) localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)); } catch {} }
}

// ── the list ──
// alphabetical, as a designer looks a component up (Figma's assets); the counts say how much each is used
const visibleList = () => (data?.components || []).filter((c) => !c.partOf).sort((a, b) => a.name.localeCompare(b.name));
/** the first one shown: the most used component with variants on the board */
const firstPick = () => [...visibleList()].sort((a, b) => ((b.kinds.length > 1) - (a.kinds.length > 1)) || (b.onBoard - a.onBoard))[0];
function countsOf(c) {
  if (!c.count && c.inTemplates) return `${c.inTemplates} drawn by a script`;
  if (!c.count) return c.written === "script" || c.written === "script?" ? "written by a script" : "not on any page";
  return `${c.onBoard} on the board · ${c.count} in all`;
}
function drawList() {
  if (!data) return;
  // the name itself first (exactly, then its start, then anywhere), then a component whose modifier or element matches
  const rank = (c) => (!query ? 0 : c.name === query ? 0 : c.name.startsWith(query) ? 1 : c.name.includes(query) ? 2 : c.modifiers.some((m) => m.name.includes(query)) || c.elements.some((e) => e.name.includes(query)) ? 3 : 9);
  const list = visibleList().map((c) => [rank(c), c]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0]).map(([, c]) => c);
  listEl.innerHTML = list.map((c) => `<button type="button" role="option" class="cv__item" data-name="${esc(c.name)}" aria-selected="${comp?.name === c.name}">
      <span class="cv__name">${esc(c.name)}${c.kind === "function" ? `<span class="cv__tag" title="Written by a function of the component templates; no component rule of its own">fn</span>` : ""}</span>
      <span class="cv__count">${esc(countsOf(c))}</span></button>`).join("") || `<p class="cv__none">No component is called «${esc(query)}»</p>`;
  $(".cv__foot", root).textContent = `${visibleList().length} components · ${data.pages.filter((p) => p.board).length} board pages of ${data.pages.length} · harvested in ${data.ms} ms`;
}
function step(d) {
  const list = [...listEl.querySelectorAll("[data-name]")];
  const i = list.findIndex((b) => b.dataset.name === comp?.name);
  const next = list[Math.max(0, Math.min(list.length - 1, i + d))];
  if (next && next.dataset.name !== comp?.name) { pick(next.dataset.name); next.scrollIntoView({ block: "nearest" }); }
}

// ── one component ──
const sizes = () => { const z = app.board?.sizesList?.() || []; return z.length ? z : app.state.sizes; };
const short = (cls, name) => (cls === name ? name : cls.startsWith(name) ? cls.slice(name.length) : cls);

function pick(name, { keepState = false } = {}) {
  const c = data?.components.find((x) => x.name === name);
  if (!c) return;
  freeAll();
  comp = c;
  if (!keepState || !stateOn || !c.states.some((s) => s.state === stateOn.state && s.on === stateOn.on)) stateOn = null;
  store.set("components:pick", name);
  listEl.querySelectorAll("[data-name]").forEach((b) => b.setAttribute("aria-selected", b.dataset.name === name));
  drawMain();
  target = null;
  setTarget(baseTarget());
}

function drawMain() {
  const c = comp, Z = sizes();
  const parts = data.components.filter((x) => x.partOf === c.name);
  const rule0 = c.rules.find((r) => r.role === "own") || c.rules[0];
  const pages = Object.entries(c.pages).sort((a, b) => b[1] - a[1]);
  const boardPages = new Set(data.pages.filter((p) => p.board).map((p) => p.page));
  const forceable = (s) => /^:(hover|active|focus|focus-visible|focus-within|checked|disabled|open)$/.test(s.state) || /^\[/.test(s.state) || /^\./.test(s.state);
  const states = [...new Map(c.states.map((s) => [s.state + "|" + s.on, s])).values()];
  mainEl.innerHTML = `
    <header class="cv__head">
      <div class="cv__title">
        <h2>${esc(c.name)}</h2>
        <span class="cv__sum">${esc(countsOf(c))}${c.inTemplates && c.count ? ` · ${c.inTemplates} more drawn by a script` : ""} · ${pages.length} page${pages.length === 1 ? "" : "s"}</span>
        <span class="cv__live" aria-live="polite"></span>
        <div class="cv__tools">
          <div class="cv__size" role="radiogroup" aria-label="Instance size">${Object.keys(COLS).map((k) => `<button type="button" role="radio" data-col="${k}" aria-checked="${k === colKey}" title="Columns ${COLS[k]}px">${k.toUpperCase()}</button>`).join("")}</div>
          ${c.onBoard ? `<button type="button" class="cv__btn" data-act="board" title="Select every instance in the board's live frames">Show ${c.onBoard} on the board</button>` : ""}
        </div>
      </div>
      <dl class="cv__facts">
        ${rule0 ? `<dt>Rules</dt><dd>${c.rules.filter((r) => r.role === "own").slice(0, 6).map((r) => `<a href="${openSrc(r.file, r.line)}" target="_blank" class="cv__src" title="${esc(r.selector)}${r.at.length ? " in " + esc(r.at.join(" ")) : ""}">${esc(fileLine(r.file, r.line))}</a>`).join("")}${c.rules.filter((r) => r.role === "own").length > 6 ? `<span class="cv__more">+${c.rules.filter((r) => r.role === "own").length - 6}</span>` : ""}${c.rules.some((r) => r.role === "elsewhere") ? `<span class="cv__more" title="${esc(c.rules.filter((r) => r.role === "elsewhere").map((r) => `${r.selector} (${fileLine(r.file, r.line)})`).join("\n"))}">${c.rules.filter((r) => r.role === "elsewhere").length} elsewhere</span>` : ""}</dd>` : ""}
        ${c.writers.length || c.functions.length ? `<dt>Written by</dt><dd>${(c.writers.length ? c.writers : c.functions.map((f) => ({ ...f, src: `${f.file}:${f.line}:1` }))).slice(0, 6).map((w) => { const [f, l] = (w.src || `${w.file}:1`).split(":"); return `<a href="${openSrc(f, l)}" target="_blank" class="cv__src" title="${esc(w.src || w.file)}">${esc(w.fn ? w.fn + "()" : "")} <span>${esc(fileLine(f, l))}</span></a>${w.count ? `<span class="cv__n">× ${w.count}</span>` : ""}`; }).join("")}</dd>` : ""}
        ${c.written === "script" || c.written === "script?" || (c.script || []).some((s) => s.writes) ? `<dt>Script</dt><dd>${(c.script || []).filter((s) => s.writes || !c.count).slice(0, 4).map((s) => `<a href="${openSrc(s.file, s.line)}" target="_blank" class="cv__src">${esc(fileLine(s.file, s.line))}</a>`).join("")}</dd>` : ""}
        ${pages.length ? `<dt>Used on</dt><dd class="cv__pages">${pages.slice(0, 14).map(([p, n]) => `<span class="cv__page${boardPages.has(p) ? " on" : ""}" title="${boardPages.has(p) ? "On the board" : "Not on the board"}">/${esc(p)} <span class="cv__n">${n}</span></span>`).join("")}${pages.length > 14 ? `<span class="cv__more">+${pages.length - 14} pages</span>` : ""}</dd>` : ""}
        ${c.elements.length || parts.length ? `<dt>Elements</dt><dd>${c.elements.map((e) => `<button type="button" class="cv__chip" data-el="${esc(e.name)}" title="Edit .${esc(e.name)}${e.rules.length ? "" : " (no rule of its own)"}">${esc(short(e.name, c.name))} <span class="cv__n">${e.count}</span></button>`).join("")}${parts.map((p) => `<span class="cv__chip cv__chip--part" title="${esc(p.name)}: its rules all sit inside .${esc(c.name)}">${esc(p.name)} <span class="cv__n">${p.count}</span></span>`).join("")}</dd>` : ""}
      </dl>
      ${states.length ? `<div class="cv__states" role="radiogroup" aria-label="State shown in every instance">
        <button type="button" role="radio" data-state="" aria-checked="${!stateOn}">Default</button>
        ${states.map((s) => `<button type="button" role="radio" data-state="${esc(s.state)}" data-on="${esc(s.on)}" aria-checked="${!!stateOn && stateOn.state === s.state && stateOn.on === s.on}"${forceable(s) ? "" : ` disabled title="This state cannot be shown without a visitor"`}>${esc(s.state)}${s.on !== c.name ? `<span class="cv__on">${esc(short(s.on, c.name))}</span>` : ""}</button>`).join("")}
      </div>` : ""}
      <div class="cv__target"></div>
    </header>
    ${c.kinds.length ? `<div class="cv__grid" style="--cols:${Z.length}; --colw:${COLS[colKey]}px">
      <div class="cv__corner">Kind</div>
      ${Z.map((z) => `<div class="cv__col">${z.w} × ${z.h}</div>`).join("")}
      ${c.kinds.map((k, ki) => `<button type="button" class="cv__kind" data-kind="${ki}" title="${esc(k.classes.join(" "))}: edit ${k.modifiers.length ? "." + esc(k.modifiers[k.modifiers.length - 1]) : "." + esc(c.name)}">
          <span class="cv__kname">${k.modifiers.length ? k.modifiers.map((m) => `<span>${esc(short(m, c.name))}</span>`).join("") : esc(c.name)}</span>
          <span class="cv__n">${k.onBoard} on the board · ${k.count}</span></button>
        ${Z.map((z, zi) => `<div class="cv__cell" data-kind="${ki}" data-z="${zi}" style="--pw:${Math.min(160, COLS[colKey], z.w)}px"><span class="cv__ph" title="Shown when in view and one of the ${LIVE_MAX} frames is free; a click shows it now">${z.w} × ${z.h}</span></div>`).join("")}`).join("")}
    </div>` : `<p class="cv__empty">${c.inTemplates ? "Its instances are in <template>s that a script clones (" + c.inTemplates + "); none is on a page as it is served." : c.written.startsWith("script") ? "A script writes it in the browser; no page has it as served." : "No page uses it."}</p>`}`;
  gridEl = $(".cv__grid", mainEl);
  declEl = $(".cv__target", mainEl);
  mainEl.scrollTop = 0; kept = { top: 0, left: 0 };
  cells = [];
  if (gridEl) for (const el of gridEl.querySelectorAll(".cv__cell")) {
    const kind = c.kinds[+el.dataset.kind];
    const cell = { el, kind, ki: +el.dataset.kind, zi: +el.dataset.z, z: Z[+el.dataset.z], ei: 0, state: "idle", visible: false, lastSeen: 0, frame: null, inst: null, box: null };
    el.__cell = cell; cells.push(cell); io.observe(el);
    el.addEventListener("click", () => {
      setTarget(kindTarget(cell.ki));
      // a placeholder clicked comes alive, in place of the last live one if all are taken
      if (cell.state === "idle") { cell.wanted = performance.now(); pump(); }
    });
  }
  mainEl.querySelectorAll("[data-col]").forEach((b) => (b.onclick = () => { colKey = b.dataset.col; store.set("components:col", colKey); mainEl.querySelectorAll("[data-col]").forEach((x) => x.setAttribute("aria-checked", x === b)); gridEl?.style.setProperty("--colw", COLS[colKey] + "px"); cells.forEach((x) => x.el.style.setProperty("--pw", Math.min(160, COLS[colKey], x.z.w) + "px")); schedule(); }));
  mainEl.querySelectorAll("[data-kind].cv__kind").forEach((b) => (b.onclick = () => setTarget(kindTarget(+b.dataset.kind))));
  mainEl.querySelectorAll("[data-el]").forEach((b) => (b.onclick = () => setTarget(elementTarget(b.dataset.el))));
  mainEl.querySelectorAll("[data-state]").forEach((b) => (b.onclick = () => {
    stateOn = b.dataset.state ? { state: b.dataset.state, on: b.dataset.on } : null;
    mainEl.querySelectorAll("[data-state]").forEach((x) => x.setAttribute("aria-checked", x === b));
    for (const cell of cells) if (cell.state === "live") forceState(cell);
    schedule();
    setTarget(stateOn ? stateTarget(stateOn) || baseTarget() : baseTarget());
  }));
  $("[data-act=board]", mainEl)?.addEventListener("click", showOnBoard);
  drawLive();
}

// ── targets: which CSS rule an edit here changes ──
const ruleOf = (r) => r && { selector: r.selector, file: r.file, line: r.line, at: r.at || [] };
const own = () => comp.rules.filter((r) => r.role === "own");
function best(list, exact) { return list.find((r) => r.selector === exact && !r.at.length) || list.find((r) => r.selector === exact) || list.find((r) => !r.at.length) || list[0] || null; }
function baseTarget() {
  const r = best(own(), "." + comp.name) || best(comp.rules.filter((x) => x.role !== "context"), "." + comp.name);
  return r && { kind: "block", label: "." + comp.name, rule: r };
}
function kindTarget(ki) {
  const k = comp.kinds[ki];
  const m = k.modifiers[k.modifiers.length - 1];
  if (!m) return baseTarget();
  const list = own().filter((r) => r.parts.includes(m));
  const r = best(list, "." + m) || best(comp.rules.filter((x) => x.parts.includes(m) && x.role !== "context"), "." + m);
  return r ? { kind: "modifier", label: "." + m, rule: r } : { kind: "modifier", label: "." + m, rule: null, missing: `.${m} has no rule of its own yet` };
}
function elementTarget(name) {
  const r = best(own().filter((x) => x.parts.includes(name)), "." + name) || best(comp.rules.filter((x) => x.parts.includes(name) && x.role !== "context"), "." + name);
  return r ? { kind: "element", label: "." + name, rule: r } : { kind: "element", label: "." + name, rule: null, missing: `.${name} has no rule of its own` };
}
function stateTarget(s) {
  // the state's rule on exactly what the button names (.btn:hover for btn), else on one of its modifiers
  const exact = (r) => r.states.includes(s.state) && r.parts.includes(s.on);
  const has = (r) => r.states.includes(s.state) && r.parts.some((p) => p === s.on || p.startsWith(s.on + "--") || (s.on === comp.name && !p.includes("__")));
  const r = own().find(exact) || own().find(has) || comp.rules.find((x) => has(x) && x.role !== "context");
  return r && { kind: "state", label: r.selector, rule: r };
}
function setTarget(t) {
  target = t;
  emitTarget();
  drawDecls();
  mainEl.querySelectorAll(".cv__kind").forEach((b) => b.classList.toggle("on", t?.kind === "modifier" && +b.dataset.kind === comp.kinds.findIndex((k) => k.modifiers.length && "." + k.modifiers[k.modifiers.length - 1] === t.label)));
  mainEl.querySelectorAll("[data-el]").forEach((b) => b.classList.toggle("on", t?.kind === "element" && t.label === "." + b.dataset.el));
}
function emitTarget() {
  if (!comp) return;
  const rules = own().filter((r) => r !== target?.rule).map(ruleOf);
  emit("component-target", { name: comp.name, rule: ruleOf(target?.rule) || null, rules, component: comp, label: target?.label || null });
}

// ── the declarations of the target rule, read from a live instance's own stylesheet, editable ──
const norm = (s) => String(s || "").replace(/\s*([>+~,])\s*/g, "$1").replace(/["']/g, "").replace(/\s+/g, " ").trim();
const normAt = (s) => String(s || "").replace(/^@(media|container|supports)\s*/, "").replace(/\s+/g, " ").replace(/\(\s*/g, "(").replace(/\s*\)/g, ")").trim();
/** a condition as the page's CSSOM has it: a custom media name (qq's (--mouse)) put back to what it stands for */
const resolveAt = (s) => String(s || "").replace(/\((--[\w-]+)\)/g, (m, name) => data?.customMedia?.[name] ?? m);
const sameAt = (live, written) => normAt(live) === normAt(written) || normAt(live) === normAt(resolveAt(written));
/** the rules of a document with this selector inside these at-rules (as the applier finds a component op's rule) */
function rulesIn(doc, selector, at = []) {
  const want = norm(selector), out = [];
  const walk = (rules, chain) => {
    for (const r of rules) {
      if (r.selectorText != null && r.style) { if (norm(r.selectorText) === want && chain.length === at.length && chain.every((c, i) => sameAt(c, at[i]))) out.push(r); }
      else if (r.cssRules && (r.conditionText != null || r.media)) walk(r.cssRules, chain.concat((r.constructor.name === "CSSContainerRule" ? "@container " : r.constructor.name === "CSSSupportsRule" ? "@supports " : "@media ") + (r.conditionText || (r.media && r.media.mediaText) || "")));
      else if (r.cssRules) walk(r.cssRules, chain);
    }
  };
  for (const sh of doc.styleSheets) { const o = sh.ownerNode; if (o && o.hasAttribute && [...o.attributes].some((a) => a.name.startsWith("data-sk"))) continue; try { walk(sh.cssRules, []); } catch {} }
  return out;
}
/** a rule's declarations as written (shorthands kept): [[prop, value, important]] */
function declsOf(rule) {
  const out = [];
  let depth = 0, cur = "";
  for (const ch of rule.style.cssText + ";") {
    if (ch === "(") depth++; else if (ch === ")") depth--;
    if (ch === ";" && depth === 0) { const i = cur.indexOf(":"); if (i > 0) { const v = cur.slice(i + 1).trim(); out.push([cur.slice(0, i).trim(), v.replace(/\s*!important$/, ""), /!important$/.test(v)]); } cur = ""; } else cur += ch;
  }
  return out;
}
function liveRule() {
  if (!target?.rule) return null;
  for (const c of cells) if (c.state === "live") { try { const r = rulesIn(c.frame.contentDocument, target.rule.selector, target.rule.at)[0]; if (r) return r; } catch {} }
  return null;
}
const tokenOf = (v) => { const m = /^var\(\s*--([\w-]+)\s*\)$/.exec(v.trim()); return m ? m[1] : null; };
const tokenChips = (v) => esc(v).replace(/var\(--([\w-]+)\)/g, (m, n) => `<span class="cv__tok" title="var(--${n})">${n}</span>`);
/** the next value of the scale's ladder after (or before) px: steps of 2 up to 24, 4 up to 64 … (scale.json ladder) */
function ladderStep(px, dir) {
  const steps = app.state.scale?.ladder?.steps || [];
  const values = [0];
  let at = 0;
  for (const [step, upto] of steps) { for (let v = at + step; v <= upto; v += step) values.push(v); at = upto; }
  if (values.length < 2) return px + dir;
  if (dir > 0) return values.find((v) => v > px + 0.01) ?? px + dir;
  return [...values].reverse().find((v) => v < px - 0.01) ?? Math.max(0, px - 1);
}
function drawDecls() {
  if (!declEl || !comp) return;
  if (!target) { declEl.innerHTML = ""; return; }
  if (!target.rule) { declEl.innerHTML = `<div class="cv__trow"><span class="cv__tlabel">Editing</span><code>${esc(target.label)}</code><span class="cv__muted">${esc(target.missing || "")}</span></div>`; return; }
  const r = target.rule, live = liveRule();
  const changed = new Set(app.proto.ops.filter((o) => o.kind === "style" && o.scope === "component" && norm(o.rule?.selector) === norm(r.selector) && JSON.stringify(o.rule?.at || []) === JSON.stringify(r.at || [])).flatMap((o) => Object.keys(o.props || {})));
  const decls = live ? declsOf(live) : [];
  declEl.innerHTML = `<div class="cv__trow"><span class="cv__tlabel">Editing</span><code title="${esc(r.file)}:${r.line}">${esc(r.selector)}</code>${r.at.length ? `<span class="cv__at">${esc(r.at.join(" "))}</span>` : ""}<a class="cv__src" href="${openSrc(r.file, r.line)}" target="_blank">${esc(fileLine(r.file, r.line))}</a><span class="cv__muted">every instance on every page</span></div>
    ${live ? `<div class="cv__decls">${decls.map(([p, v]) => `<label class="cv__decl${changed.has(p) ? " proto" : ""}"><span class="cv__prop">${esc(p)}</span><span class="cv__val"><input type="text" data-prop="${esc(p)}" value="${esc(v)}" spellcheck="false" aria-label="${esc(p)}"><span class="cv__shown">${tokenChips(v)}</span></span></label>`).join("")}
      <label class="cv__decl cv__decl--new"><span class="cv__prop"><input type="text" data-new-prop placeholder="+ property" spellcheck="false" aria-label="A new property"></span><span class="cv__val"><input type="text" data-new-val placeholder="value" spellcheck="false" aria-label="Its value"></span></label></div>`
      : `<p class="cv__muted">The declarations show when an instance is live.</p>`}`;
  declEl.querySelectorAll("input[data-prop]").forEach((inp) => wireValue(inp, inp.dataset.prop));
  const np = $("[data-new-prop]", declEl), nv = $("[data-new-val]", declEl);
  if (nv) nv.addEventListener("keydown", (e) => { if (e.key === "Enter" && np.value.trim() && nv.value.trim()) commit(np.value.trim(), nv.value.trim()); });
}
function wireValue(inp, prop) {
  const was = inp.value;
  const op = (value) => ({ kind: "style", scope: "component", rule: ruleOf(target.rule), props: { [prop]: { value, ...(tokenOf(value) ? { token: tokenOf(value) } : {}) } } });
  let previewing = false;
  inp.addEventListener("focus", () => inp.select());
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { inp.value = was; if (previewing) { app.proto.endPreview(); previewing = false; } inp.blur(); return; }
    if (e.key === "Enter") { e.preventDefault(); inp.blur(); return; }
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    // the last plain number of the value (16px, the 8px of calc(var(--x) + 8px)) steps along the ladder
    const m = [...inp.value.matchAll(/(-?\d*\.?\d+)px/g)].pop();
    if (!m) return;
    e.preventDefault();
    const dir = e.key === "ArrowUp" ? 1 : -1;
    let v = +m[1];
    for (let i = 0; i < (e.shiftKey ? 3 : 1); i++) v = ladderStep(v, dir);
    inp.value = inp.value.slice(0, m.index) + `${v}px` + inp.value.slice(m.index + m[0].length);
    previewing = true;
    app.proto.preview({ ops: [op(inp.value)] });
  });
  inp.addEventListener("blur", () => {
    if (previewing) { app.proto.endPreview(); previewing = false; }
    if (inp.value.trim() && inp.value.trim() !== was) commit(prop, inp.value.trim());
  });
}
async function commit(prop, value) {
  if (!target?.rule) return;
  const label = `${target.rule.selector}: ${prop} → ${value}`;
  const t0 = performance.now();
  await app.proto.edit({ kind: "style", scope: "component", rule: ruleOf(target.rule), props: { [prop]: { value, ...(tokenOf(value) ? { token: tokenOf(value) } : {}) } } }, { label });
  app.metrics.componentEdit = { ms: Math.round(performance.now() - t0), label };
}

// ── the instances ──
function urlOf(page) { return new URL(page + (data?.query ?? app.state.query ?? ""), location.origin + "/").href; }
const liveCount = () => cells.filter((c) => c.state === "live" || c.state === "loading").length;
function drawLive() {
  const el = mainEl && $(".cv__live", mainEl); if (!el) return;
  const live = cells.filter((c) => c.state === "live").length, loading = cells.filter((c) => c.state === "loading").length;
  el.textContent = cells.length ? `${live} live${loading ? ` · ${loading} loading` : ""} of ${cells.length}` : "";
}
// which cell comes alive first when more are in view than LIVE_MAX: one clicked, then column by column (every kind at
// the narrower screens before one kind at all of them), so the variants can be compared side by side
const order = (a, b) => (b.wanted || 0) - (a.wanted || 0) || a.zi - b.zi || a.ki - b.ki;
function pump() {
  const want = cells.filter((c) => c.visible && c.state === "idle").sort(order);
  if (!want.length) return drawLive();
  while (want.length && cells.filter((c) => c.state === "loading").length < LOADING_MAX) {
    if (liveCount() >= LIVE_MAX) {
      // make room: the frame out of view longest goes first; for a clicked cell, the last live one in the order
      let away = cells.filter((c) => c.state === "live" && !c.visible).sort((a, b) => a.lastSeen - b.lastSeen)[0];
      if (!away && want[0].wanted) away = cells.filter((c) => c.state === "live" && !c.wanted).sort(order).at(-1);
      if (!away) break;
      free(away);
    }
    start(want.shift());
  }
  drawLive();
}
function tick() {
  const now = performance.now();
  for (const c of cells) if ((c.state === "live" || c.state === "none") && !c.visible && now - c.lastSeen > FREE_AFTER) free(c);
  // an instance that moved after it was clipped (a bar that slides in, a late picture) or that a page script drew again
  // (qq's filter menus: the old element is left behind) is found anew and clipped
  if (cells.some((c) => c.state === "live" && c.inst && (!c.inst.isConnected || keyOf(boxOf(c.inst)) !== c.at))) schedule();
}
function free(c) {
  if (c.frame) c.frame.remove();
  c.el.querySelector(".cv__clip")?.remove();
  c.frame = null; c.inst = null; c.box = null;
  if (c.state !== "none") c.state = "idle";
  c.el.classList.remove("live", "loading");
  drawLive();
}
function freeAll() { for (const c of cells) { io?.unobserve(c.el); if (c.frame) c.frame.remove(); } cells = []; }

function start(c) {
  c.state = "loading"; c.t0 = performance.now();
  c.el.classList.add("loading");
  const clip = document.createElement("div"); clip.className = "cv__clip";
  const f = document.createElement("iframe");
  f.width = c.z.w; f.height = c.z.h; f.tabIndex = -1; f.setAttribute("aria-hidden", "true");
  f.title = `${comp.name} at ${c.z.w} × ${c.z.h}`;
  clip.appendChild(f); c.el.appendChild(clip);
  c.frame = f;
  const ex = c.kind.examples[c.ei];
  f.addEventListener("load", () => settle(c, f), { once: true });
  f.src = urlOf(ex.page);
}
async function settle(c, f) {
  if (c.frame !== f) return;
  const doc = f.contentDocument, win = f.contentWindow;
  try { await Promise.race([doc.fonts.ready, sleep(1500)]); } catch {}
  if (c.frame !== f) return;
  // the example, or the next one of this kind (on the same page: found here; on another: loaded there)
  let el = null;
  for (;;) {
    const ex = c.kind.examples[c.ei];
    el = find(doc, ex.anchor);
    if (el) { open(el); reveal(el, win); if (boxOf(el).width > 0) break; }
    if (c.ei + 1 >= c.kind.examples.length) break;
    c.ei++;
    const next = c.kind.examples[c.ei];
    if (next.page !== c.kind.examples[c.ei - 1].page) { f.addEventListener("load", () => settle(c, f), { once: true }); f.src = urlOf(next.page); return; }
  }
  if (!el || boxOf(el).width === 0 || boxOf(el).height === 0) {
    c.state = "none"; c.el.classList.remove("loading");
    c.el.querySelector(".cv__clip")?.remove(); c.frame = null;
    c.el.querySelector(".cv__ph").textContent = el ? `Not drawn at ${c.z.w} × ${c.z.h}` : "Not found on its page";
    c.el.classList.add("none");
    drawLive(); pump();
    return;
  }
  c.inst = el; c.page = c.kind.examples[c.ei].page;
  syncFrame(c, { measure: false });
  // wait until its box stops moving (fonts, pictures, an entrance), at most 1.2 s
  let last = "", same = 0;
  const t1 = performance.now();
  while (same < 3 && performance.now() - t1 < 1200) {
    await new Promise((ok) => requestAnimationFrame(ok));
    if (c.frame !== f) return;
    place(c);
    const key = keyOf(boxOf(el));
    same = key === last ? same + 1 : 0; last = key;
  }
  c.state = "live"; c.el.classList.remove("loading"); c.el.classList.add("live");
  c.ms = Math.round(performance.now() - c.t0);
  c.el.title = `/${c.page} · ${c.kind.classes.join(" ")} · live in ${c.ms} ms`;
  clip(c);
  if (!app.metrics.componentsFirst && shownAt) app.metrics.componentsFirst = Math.round(performance.now() - shownAt);
  app.metrics.componentsLast = Math.round(performance.now() - (shownAt || c.t0));
  if (target && !$(".cv__decls", declEl)) drawDecls();
  drawLive(); pump();
}
const boxOf = (el) => el.getBoundingClientRect();
const keyOf = (r) => [r.left, r.top, r.width, r.height].map(Math.round).join(",");
/** a closed <details> or <dialog> around the instance is opened in its frame (the filter menus, the review dialog) */
function open(el) {
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    if (n.tagName === "DETAILS" && !n.open) n.open = true;
    if (n.tagName === "DIALOG" && !n.open) { try { n.show(); } catch { n.setAttribute("open", ""); } }
  }
}
/** an entrance that keeps the instance clear until it is scrolled to (qq's rising cards): its ancestors shown as they rest */
function reveal(el, win) {
  for (let n = el.parentElement; n && n.nodeType === 1 && n !== el.ownerDocument.body; n = n.parentElement) {
    const cs = win.getComputedStyle(n);
    if (+cs.opacity < 0.01 || cs.visibility === "hidden") { n.style.setProperty("opacity", "1", "important"); n.style.setProperty("transform", "none", "important"); n.style.setProperty("visibility", "visible", "important"); n.setAttribute("data-sk-reveal", ""); }
  }
}
/** scroll the frame so the instance is in the middle of the screen (or its top at the top, when it is taller) */
function place(c) {
  const el = c.inst, win = c.frame?.contentWindow; if (!el || !win) return;
  let r = boxOf(el);
  // a row that scrolls sideways (a reel) brings it in first
  if (r.left < 0 || r.right > c.z.w) {
    for (let n = el.parentElement; n && n !== el.ownerDocument.body; n = n.parentElement) {
      if (n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(win.getComputedStyle(n).overflowX)) { n.scrollBy({ left: r.left - Math.max(0, (c.z.w - r.width) / 2), behavior: "instant" }); break; }
    }
    r = boxOf(el);
  }
  const want = r.height < c.z.h ? (c.z.h - r.height) / 2 : PAD;
  // instantly: a site's smooth scrolling (qq's html) would leave the box measured mid-way, and a sticky bar would follow
  if (Math.abs(r.top - want) > 1) win.scrollBy({ top: r.top - want, behavior: "instant" });
}
/** clip the cell to the instance's box (with a little room for its focus ring), scaled to the column */
function clip(c) {
  const el = c.inst, f = c.frame; if (!el || !f) return;
  const r = boxOf(el);
  c.at = keyOf(r);
  const x0 = Math.max(0, r.left - PAD), y0 = Math.max(0, r.top - PAD);
  const x1 = Math.min(c.z.w, r.right + PAD), y1 = Math.min(c.z.h, r.bottom + PAD);
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
  const k = Math.min(1, COLS[colKey] / w);
  c.box = { x: x0, y: y0, w, h, k, cut: r.height > c.z.h };
  const box = c.el.querySelector(".cv__clip");
  c.el.style.width = Math.round(w * k) + "px"; c.el.style.height = Math.round(h * k) + "px";
  box.style.width = w + "px"; box.style.height = h + "px"; box.style.transform = `scale(${k})`;
  f.style.left = -x0 + "px"; f.style.top = -y0 + "px";
  c.el.classList.toggle("cut", c.box.cut);
}
let raf = 0;
/** measure and clip every live instance again on the next frame (an edit, a preview, a column size) */
function schedule() {
  if (raf) return;
  raf = requestAnimationFrame(() => { raf = 0; for (const c of cells) if (c.state === "live" && c.inst?.isConnected) { place(c); clip(c); } else if (c.state === "live" && c.frame) { const el = find(c.frame.contentDocument, c.kind.examples[c.ei].anchor); if (el) { c.inst = el; place(c); clip(c); } } });
}

// ── the prototype in these frames ──
const skOf = (c) => { try { return c.frame?.contentWindow?.__skProto || null; } catch { return null; } };
function syncFrame(c, { measure = true } = {}) {
  const sk = skOf(c);
  if (sk) {
    const was = sk.payload();
    try { sk.apply({ ...was, gen: app.proto.gen, ops: forPage(app.proto.ops, c.page ?? was.page), tokensCss: app.proto.tokens?.css ?? was.tokensCss, tokensMedia: app.proto.tokens?.media ?? was.tokensMedia }); } catch (e) { console.error("studio: the prototype in an instance", e); }
  }
  forceState(c);
  if (measure) schedule();
}
function previewIn(c, spec) {
  const sk = skOf(c); if (!sk) return;
  try {
    if (!spec) sk.endPreview();
    else sk.preview({ ...spec, ops: (spec.ops || []).filter((o) => o.scope !== "element" || (o.targets || []).some((a) => a.page === c.page)) });
  } catch (e) { console.error(e); }
  forceState(c);
}

// ── states ──
const PSEUDO = { hover: true, active: true, "focus-within": true, focus: false, "focus-visible": false };
/** show the forced state in one instance: copies of the frame's rules for a pseudo-class, or the attribute or class */
function forceState(c) {
  const doc = c.frame?.contentDocument;
  if (!doc || !c.inst) return;
  // take back what was forced before
  for (const u of c.undo || []) { try { u(); } catch {} }
  c.undo = [];
  if (!stateOn) return;
  const { state, on } = stateOn;
  const el = on === comp.name || c.inst.classList.contains(on) ? c.inst : c.inst.querySelector("." + CSS.escape(on)) || c.inst;
  const undo = c.undo;
  let m;
  if ((m = /^:([\w-]+)$/.exec(state)) && m[1] in PSEUDO) {
    const name = m[1], up = PSEUDO[name];
    const sub = up ? `:is([${STATE}~="${name}"], :has([${STATE}~="${name}"]))` : `[${STATE}~="${name}"]`;
    const re = new RegExp(`:${name}(?![\\w-])`, "g"), has = new RegExp(`:${name}(?![\\w-])`);
    const made = [];
    const walk = (list, parent) => {
      for (let i = list.length - 1; i >= 0; i--) {
        const r = list[i];
        if (r.selectorText == null && r.cssRules) { walk(r.cssRules, r); continue; }
        if (r.selectorText != null && has.test(r.selectorText) && !r.__skCopy) {
          try { const at = (parent || r.parentStyleSheet).insertRule(`${r.selectorText.replace(re, sub)} { ${r.style.cssText} }`, i + 1); const copy = (parent || r.parentStyleSheet).cssRules[at]; copy.__skCopy = true; made.push({ owner: parent || r.parentStyleSheet, copy }); } catch {}
        }
      }
    };
    for (const sh of doc.styleSheets) { try { walk(sh.cssRules, null); } catch {} }
    undo.push(() => { for (const { owner, copy } of made) { const i = [...owner.cssRules].indexOf(copy); if (i >= 0) owner.deleteRule(i); } });
    const before = el.getAttribute(STATE);
    el.setAttribute(STATE, ((before || "") + " " + name).trim());
    undo.push(() => { if (before == null) el.removeAttribute(STATE); else el.setAttribute(STATE, before); });
  } else if (state === ":checked" || state === ":disabled") {
    const p = state.slice(1), was = el[p];
    el[p] = true; undo.push(() => { el[p] = was; });
  } else if (state === ":open") {
    const was = el.hasAttribute("open"); el.setAttribute("open", ""); undo.push(() => { if (!was) el.removeAttribute("open"); });
  } else if ((m = /^\[([^\]=~|^$*]+)(?:[~|^$*]?=(.*))?\]$/.exec(state))) {
    const name = m[1].trim(), value = m[2] != null ? m[2].replace(/^["']|["']$/g, "") : "";
    const was = el.getAttribute(name);
    el.setAttribute(name, value); undo.push(() => { if (was == null) el.removeAttribute(name); else el.setAttribute(name, was); });
  } else if (state[0] === ".") {
    const cls = state.slice(1), had = el.classList.contains(cls);
    el.classList.add(cls); undo.push(() => { if (!had) el.classList.remove(cls); });
  }
}

// ── on the board: every instance in the board's live frames, selected, and the board zoomed to them ──
function showOnBoard() {
  const board = app.board;
  shell.showView("board");
  const items = [];
  for (const f of board.live()) {
    const doc = f.doc(); if (!doc) continue;
    for (const el of doc.querySelectorAll("." + CSS.escape(comp.name))) { if (items.length < 120) items.push([f, el]); }
  }
  if (!items.length) { toast(`No ${comp.name} in the board's live frames`, { ms: 2000 }); return; }
  app.sel.set(items);
  requestAnimationFrame(() => board.zoomToFrames([...new Set(items.map((x) => x[0]))]));
}

/** for tests and the curious */
export const componentsView = {
  cells: () => cells.map((c) => ({ kind: c.ki, classes: c.kind.classes, w: c.z.w, h: c.z.h, state: c.state, page: c.page ?? null, box: c.box, ms: c.ms ?? null, visible: c.visible, frame: c.frame, inst: c.inst })),
  pick: (name) => pick(name), target: () => target, state: (s) => { const b = mainEl && [...mainEl.querySelectorAll("[data-state]")].find((x) => x.dataset.state === (s?.state || "") && (!s || x.dataset.on === s.on)); b?.click(); },
  data: () => data, commit, setTarget: (t) => setTarget(t), kindTarget, elementTarget, baseTarget,
};
app.components = componentsView;
// the canvas's set frames (CONTRACTS.md §13, comments 13, 38): a frame object with src.set calls renderSet
componentsView.sets = sets;
componentsView.renderSet = renderSet;
