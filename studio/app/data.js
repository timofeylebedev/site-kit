// The Data tab of the left panel (comment 47): the site's data files as tables (api/data/tables: every array of objects
// in a data file, its true source named: «data/products.csv (build/data.mjs)»). Editing a cell is a prototype change
// (an op of kind "data", CONTRACTS.md §3): every card and page made from that item follows at once (the applier's
// applyData), the source untouched until «Make it real» writes that one cell (studio/data.mjs). A row and the
// selection follow each other: selecting an element made from an item marks its row; a click on a row selects its
// elements in the frame. The panel widens while the tab is shown (a table needs room), and narrows back after.
import { app, api, on, esc, store, toast } from "./state.js";
import { shell } from "./shell.js";
import { selectHTML, wireSelect } from "./controls.js";

const D = { el: null, tables: [], id: store.get("data:table", null), t: null, editing: null, sel: new Set(), width: null };
const WIDE = 520;
const cellText = (v) => (v == null ? "" : typeof v === "object" ? (Array.isArray(v) ? `[${v.length}]` : "{…}") : String(v));
const opsOn = () => (app.proto?.ops || []).filter((o) => o.kind === "data");
/** the value a cell shows: the data's, with the prototype's change of it */
function shown(row, col) {
  const v = row.cells[col];
  const op = opsOn().filter((o) => o.file === D.t?.file && (o.ik ? o.ik === row.ik : o.ptr === row.ptr) && o.field === col).at(-1);
  return op ? { text: typeof v === "string" ? v.split(op.from).join(op.value) : op.value, op } : { text: cellText(v), op: null };
}

async function loadTables() {
  const r = await api("data/tables").catch(() => null);
  D.tables = r?.tables || [];
  if (!D.tables.some((t) => t.id === D.id)) D.id = (D.tables.find((t) => t.source.generated) || D.tables[0])?.id || null;
  await loadTable();
}
async function loadTable() {
  if (!D.id) { D.t = null; draw(); return; }
  const r = await api("data/table?id=" + encodeURIComponent(D.id)).catch(() => null);
  D.t = r?.table || null;
  draw();
}

function draw() {
  const el = D.el; if (!el) return;
  const head = el.querySelector(".dt-head"), body = el.querySelector(".dt-body");
  const opts = D.tables.map((t) => ({ value: t.id, label: `${t.name} · ${t.rows}` }));
  head.innerHTML = `${opts.length ? selectHTML({ value: D.id, options: opts, aria: "Table", cls: "dt-pick" }) : ""}
    ${D.t ? `<p class="dt-src" title="Where it is really written: «Make it real» writes the cell there">Source <code>${esc(D.t.source.file)}</code>${D.t.source.via ? ` <span>via ${esc(D.t.source.via)}</span>` : ""}${D.t.source.generated ? ` <span>→ ${esc(D.t.file)}</span>` : ""}</p>` : ""}`;
  const pick = head.querySelector(".dt-pick");
  if (pick) wireSelect(pick, { options: opts, onChange: (v) => { D.id = v; store.set("data:table", v); D.sel.clear(); loadTable().then(syncSel); } });
  if (!D.t) { body.innerHTML = `<p class="dt-none">${D.tables.length ? "Reading the table…" : "No data files (a folder called data under src/, or the adapter's studio.sources)."}</p>`; return; }
  const cols = D.t.columns;
  const top = body.scrollTop, left = body.scrollLeft;
  body.innerHTML = `<table class="dt-grid"><thead><tr><th class="dt-n">#</th>${cols.map((c) => `<th class="${c.name === D.t.key ? "dt-key" : ""}${c.scalar ? "" : " dt-ro"}" title="${esc(c.name)}${c.scalar ? "" : ": a list or an object, not edited here"}">${esc(c.name)}</th>`).join("")}</tr></thead>
    <tbody>${D.t.rows.map((r, i) => `<tr data-i="${i}" class="${D.sel.has(r.ik || r.ptr) ? "sel" : ""}"><td class="dt-n">${i + 1}</td>${cols.map((c) => { const s = shown(r, c.name); return `<td data-c="${esc(c.name)}" class="${c.name === D.t.key ? "dt-key" : ""}${c.scalar ? "" : " dt-ro"}${s.op ? " dt-proto" : ""}" title="${esc(s.text)}${s.op ? " (changed in the prototype)" : ""}">${esc(s.text)}</td>`; }).join("")}</tr>`).join("")}</tbody></table>`;
  body.scrollTop = top; body.scrollLeft = left;
}

/** a cell edited: a data op, applied in every frame (the source untouched until «Make it real») */
async function commit(i, col, text) {
  const r = D.t.rows[i]; if (!r) return;
  const was = r.cells[col];
  if (typeof was !== "string" && typeof was !== "number") return;
  const prev = shown(r, col);
  const from = String(was);
  if (text === prev.text) return;
  if (prev.op) await app.proto.remove([prev.op.id]);
  if (text === from) { draw(); return; }
  await app.proto.edit({ kind: "data", table: D.t.id, file: D.t.file, ptr: r.ptr, ik: r.ik || undefined, field: col, from, value: text }, { label: `${D.t.name.split(" › ").pop()}: ${from.slice(0, 30)} → ${text.slice(0, 30)}` });
  draw();
}
function edit(td) {
  if (!td || td.classList.contains("dt-ro") || td.classList.contains("dt-n")) return;
  const i = +td.parentElement.dataset.i, col = td.dataset.c;
  const r = D.t.rows[i];
  const input = document.createElement("textarea");
  input.className = "dt-in"; input.rows = 1; input.value = shown(r, col).text; input.spellcheck = false;
  td.textContent = ""; td.appendChild(input); td.classList.add("editing");
  D.editing = { i, col };
  input.focus(); input.select();
  let done = false;
  const end = (save) => { if (done) return; done = true; D.editing = null; if (save) commit(i, col, input.value); else draw(); };
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); end(false); }
    else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); end(true); }
    else if (e.key === "Tab") { e.preventDefault(); end(true); const next = td.parentElement.querySelectorAll("td")[[...td.parentElement.children].indexOf(td) + (e.shiftKey ? -1 : 1)]; if (next) setTimeout(() => edit(D.el.querySelector(`tr[data-i="${i}"] td[data-c="${CSS.escape(next.dataset.c || "")}"]`)), 60); }
  });
  input.addEventListener("blur", () => end(true));
}

// ── the selection and the rows ──
const itemsOf = (el) => { const out = []; for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (n.hasAttribute("data-sk-item")) out.push(n); return out; };
function syncSel() {
  if (!D.t) return;
  D.sel.clear();
  for (const it of app.sel?.items || []) for (const h of itemsOf(it.el)) {
    const [file, ptr] = (h.getAttribute("data-sk-item") || "").split("#");
    if (file !== D.t.file) continue;
    const ik = h.getAttribute("data-sk-ik");
    const row = D.t.rows.find((r) => (ik && r.ik === ik) || r.ptr === ptr);
    if (row) D.sel.add(row.ik || row.ptr);
  }
  if (D.editing) return;
  draw();
  const tr = D.el?.querySelector("tr.sel");
  if (tr) { const b = D.el.querySelector(".dt-body"), r = tr.getBoundingClientRect(), br = b.getBoundingClientRect(); if (r.top < br.top + 24 || r.bottom > br.bottom) b.scrollTop += r.top - br.top - br.height / 3; }
}
/** a row's elements in a live frame: those made from the item (the outermost of each) */
function elementsOf(row) {
  // the selection's frame, else the frame with the table's items that is most in view (the one the person looks at)
  // (the frame under the canvas's middle first, then the most of it on screen)
  const shown = (x) => { const r = x.el?.getBoundingClientRect?.(), c = document.querySelector("#canvas")?.getBoundingClientRect(); if (!r || !c) return 0; const mx = c.left + c.width / 2, my = c.top + c.height / 2, mid = mx >= r.left && mx <= r.right && my >= r.top && my <= r.bottom; return (mid ? 1e12 : 0) + Math.max(0, Math.min(r.right, c.right) - Math.max(r.left, c.left)) * Math.max(0, Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top)); };
  const withItems = () => (app.board?.frames?.() || []).filter((x) => x.state === "live" && !x.hidden && x.doc()?.querySelector(`[data-sk-item^="${CSS.escape(D.t.file)}#"]`)).sort((a, b) => shown(b) - shown(a));
  const f = (app.sel?.primary?.frame?.state === "live" && app.sel.primary.frame) || withItems()[0];
  const doc = f?.doc(); if (!doc) return [];
  const all = [...doc.querySelectorAll("[data-sk-item]")].filter((h) => { const [file, ptr] = h.getAttribute("data-sk-item").split("#"); const ik = h.getAttribute("data-sk-ik"); return file === D.t.file && ((row.ik && ik === row.ik) || ptr === row.ptr); });
  return all.filter((h) => !all.some((o) => o !== h && o.contains(h))).map((el) => [f, el]);
}

function mount(el) {
  shell.sheet("data.css");
  D.el = el;
  el.classList.add("dt");
  el.innerHTML = `<div class="dt-head"></div><div class="dt-body" tabindex="0"></div>`;
  const body = el.querySelector(".dt-body");
  body.addEventListener("dblclick", (e) => edit(e.target.closest("td")));
  body.addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-i]"); if (!tr || e.target.closest(".dt-in")) return;
    const row = D.t.rows[+tr.dataset.i];
    const els = elementsOf(row);
    if (els.length) { app.sel.set(els); app.board?.reveal?.(); }
    else toast(`No element of this page is made from ${row.ik || row.ptr}`, { ms: 2200 });
  });
  body.addEventListener("keydown", (e) => {
    const cur = body.querySelector("tr.sel td:not(.dt-n):not(.dt-ro)");
    if (e.key === "Enter" && cur) { e.preventDefault(); e.stopPropagation(); edit(cur); }
  });
  on("selection", syncSel);
  on("proto", () => { if (!D.editing) draw(); });
  on("server", (ev) => { if (ev.type === "files" && D.t && (ev.file === D.t.file || ev.file === D.t.source.file)) setTimeout(loadTable, 200); });
  loadTables();
}
/** the left panel widens while the tab is shown, and goes back after */
function widen(on_) {
  const root = document.documentElement;
  if (on_) { const now = parseFloat(getComputedStyle(root).getPropertyValue("--left-w")) || 248; if (now < WIDE) { D.width = now; root.style.setProperty("--left-w", WIDE + "px"); } }
  else if (D.width) { root.style.setProperty("--left-w", D.width + "px"); D.width = null; }
}

on("ready", () => shell.left("data", { title: "Data", order: 30, mount, show: () => { widen(true); if (D.el) syncSel(); }, hide: () => widen(false) }));
app.data = {
  tables: () => D.tables.map((t) => t.id), table: () => D.t, open: async (id) => { D.id = id; await loadTable(); syncSel(); },
  rowsShown: () => [...(D.el?.querySelectorAll("tbody tr") || [])].map((tr) => [...tr.querySelectorAll("td:not(.dt-n)")].map((td) => td.textContent)),
  selected: () => [...D.sel], edit: (i, col) => edit(D.el.querySelector(`tr[data-i="${i}"] td[data-c="${CSS.escape(col)}"]`)),
};
