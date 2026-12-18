// The components beside the layers (comments 12, 14): the left panel's Layers tab is split in two, the site's
// components on top and the tree below, the line between them dragged to share the height (kept). Folders (one per
// folder of the files a component's own rules are in, «Written by scripts», «Not on a page») and All; a search; each
// component a row with how often it is used. A click shows its main component: its set on the canvas when the canvas
// has one (a frame object with src.set), else the Components view with it chosen; «Go to main component» (the canvas's
// right-click menu, ⌥⌘M) arrives here as "go-main". A row drags onto the canvas as an asset (CONTRACTS.md §13:
// `application/x-sk-asset`). «Sets on the canvas» puts the folder's sets on the open canvas page (comments 13, 38).
import { app, on, store, esc, toast } from "./state.js";
import { shell } from "./shell.js";
import { find } from "../kit/anchor.js";
import { load, listed, folders, exampleOf, components } from "./components-data.js";
import { selectHTML, wireSelect } from "./controls.js";
import { sets, renderSet } from "./components-set.js";

const $ = (s, el = document) => el.querySelector(s);
const C = { el: null, folder: store.get("comps:folder", "all"), q: "", open: store.get("comps:open", true), picked: null };

/** the HTML of a component's first instance, as a live frame of its page draws it (null when none is live) */
export function htmlOf(comp) {
  const ex = exampleOf(comp);
  if (!ex) return { html: null, page: null, anchor: null };
  for (const f of app.board?.frames?.() || []) {
    if (f.state !== "live" || (app.board.pageKey?.(f) ?? f.page) !== ex.page) continue;
    const doc = f.doc(); const el = doc && find(doc, ex.anchor);
    if (el) return { html: el.outerHTML, page: ex.page, anchor: ex.anchor };
  }
  return { html: null, page: ex.page, anchor: ex.anchor };
}
/** a drag of an asset onto the canvas (CONTRACTS.md §13): { kind, id, name, html, page } (+ anchor, a help) */
export function dragAsset(e, asset) {
  e.dataTransfer.effectAllowed = "copy";
  e.dataTransfer.setData("application/x-sk-asset", JSON.stringify(asset));
  e.dataTransfer.setData("text/plain", asset.name);
}

/** the set frame of a component on the open canvas page, if the canvas has one */
const setObject = (name) => { try { return (app.canvas?.objects?.() || []).find((o) => o.type === "frame" && o.src?.set === name) || null; } catch { return null; } };

/** the main component: its set on the canvas, else the Components view with it chosen */
export function showMain(name) {
  C.picked = name;
  const o = setObject(name);
  if (o) {
    app.canvas.select([o.id]);
    const f = app.board?.byId?.(o.id);
    if (f) app.board.zoomToFrames([f]);
    draw();
    return "canvas";
  }
  store.set("components:pick", name);                    // the view's first harvest opens on it (a pick before it is lost)
  if (shell.currentView() !== "components") shell.showView("components");
  setTimeout(() => app.components?.pick?.(name), 0);
  draw();
  return "view";
}

/** a set's frame hugs its set, as a component set's frame does in Figma: the set laid out once out of sight at 1440 × 900, measured */
async function setHeight(id) {
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;left:-20000px;top:0;width:1440px;height:900px;overflow:hidden;visibility:hidden;pointer-events:none;";
  document.body.appendChild(box);
  const measure = async (h) => { box.style.height = h + "px"; const r = renderSet(box, id, { w: 1440, h }); await r.ready; r.destroy(); return Math.ceil(r.bottom || r.height || 0); };
  try {
    let h = await measure(900);
    if (h > 900) h = await measure(h);                                    // a taller set is laid out on a taller screen (sizes count the height)
    return Math.max(240, h) || 900;
  }
  catch (e) { console.error(e); return 900; }
  finally { box.remove(); }
}

/** the sets of a folder put on the open canvas page in a row, each at its component's widest screen */
async function setsOnCanvas() {
  const fold = folders().find((f) => f.id === C.folder) || folders()[0];
  const want = sets().filter((s) => fold.ids.includes(s.id));
  if (!app.canvas?.put) { showMain(want[0]?.id); toast("The canvas is not here yet: the Components view shows the sets", { ms: 3000 }); return; }
  const have = new Set((app.canvas.objects?.() || []).filter((o) => o.src?.set).map((o) => o.src.set));
  const objs = app.canvas.objects?.() || [];
  let x = objs.length ? Math.max(...objs.map((o) => o.x + (o.w || 0))) + 160 : 0, y = objs.length ? Math.min(...objs.map((o) => o.y)) : 0;
  const put = [];
  for (const s of want) {
    if (have.has(s.id)) continue;
    put.push({ type: "frame", src: { set: s.id }, name: s.name, x, y, w: 1440, h: await setHeight(s.id), by: "Tim" });
    x += 1440 + 72;
  }
  if (!put.length) { toast("Every set of this folder is on the canvas already", { ms: 2400 }); return; }
  await app.canvas.put(put, `${put.length} component set${put.length > 1 ? "s" : ""}`);
}

function rows() {
  const fold = folders().find((f) => f.id === C.folder) || folders()[0];
  const q = C.q.toLowerCase();
  return listed().filter((c) => fold.ids.includes(c.name) && (!q || c.name.includes(q) || c.modifiers?.some((m) => m.name.includes(q))));
}
function draw() {
  const el = C.el; if (!el) return;
  const list = el.querySelector(".lc-list");
  if (!components().length) { list.innerHTML = `<p class="lc-none">Reading the site's components…</p>`; return; }
  const fs = folders();
  const btn = el.querySelector(".lc-folder");
  const opts = fs.map((f) => ({ value: f.id, label: `${f.name} · ${f.ids.length}` }));
  if (btn.dataset.v !== C.folder + "|" + opts.length) {
    btn.outerHTML = selectHTML({ value: C.folder, options: opts, aria: "Folder of components", cls: "lc-folder" });
    const b = el.querySelector(".lc-folder"); b.dataset.v = C.folder + "|" + opts.length;
    wireSelect(b, { options: opts, onChange: (v) => { C.folder = v; store.set("comps:folder", v); draw(); } });
  }
  const r = rows();
  list.innerHTML = r.map((c) => `<div class="lc-row${C.picked === c.name ? " sel" : ""}" role="option" draggable="true" tabindex="-1" data-name="${esc(c.name)}" aria-selected="${C.picked === c.name}" title="${esc(c.name)}: click for its main component, drag onto the canvas">
      <svg class="lc-ic" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M6 1 11 6 6 11 1 6Z"/></svg>
      <span class="lc-name">${esc(c.name)}</span><span class="lc-n">${c.count || (c.inTemplates ? "fn" : "–")}</span></div>`).join("")
    || `<p class="lc-none">${C.q ? `No component «${esc(C.q)}»` : "No components in this folder"}</p>`;
}

export function mountComponentsList(host) {
  C.el = host;
  host.classList.add("lc");
  host.innerHTML = `<header class="lc-head">
      <button type="button" class="lc-fold" aria-expanded="${C.open}" title="Show or hide the components"><svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M3 2 7 5 3 8" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>Components</button>
      <button type="button" class="lc-folder" data-v="">All</button>
      <button type="button" class="lc-sets" title="Put this folder's sets on the canvas: every variant and state at its width">Sets on the canvas</button>
    </header>
    <div class="lc-body">
      <div class="lc-find"><input type="search" placeholder="Find a component" aria-label="Find a component" spellcheck="false" autocomplete="off"></div>
      <div class="lc-list" role="listbox" aria-label="Components"></div>
    </div>`;
  host.dataset.open = C.open;
  $(".lc-fold", host).onclick = () => { C.open = !C.open; store.set("comps:open", C.open); host.dataset.open = C.open; $(".lc-fold", host).setAttribute("aria-expanded", C.open); host.dispatchEvent(new CustomEvent("lc-fold")); };
  $(".lc-sets", host).onclick = () => setsOnCanvas();
  const q = $(".lc-find input", host);
  q.oninput = () => { C.q = q.value.trim(); draw(); };
  q.onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); q.value = ""; C.q = ""; draw(); } else if (e.key === "Enter") { const r = rows()[0]; if (r) showMain(r.name); } };
  const list = $(".lc-list", host);
  list.addEventListener("click", (e) => { const r = e.target.closest(".lc-row"); if (r) showMain(r.dataset.name); });
  list.addEventListener("dragstart", (e) => {
    const r = e.target.closest(".lc-row"); if (!r) return;
    const c = components().find((x) => x.name === r.dataset.name); if (!c) return;
    const h = htmlOf(c);
    dragAsset(e, { kind: "component", id: c.name, name: c.name, html: h.html, page: h.page, anchor: h.anchor });
  });
  on("components-data", draw);
  on("go-main", (m) => { if (!m?.name) return; C.q = ""; q.value = ""; const fold = folders().find((f) => f.id === C.folder); if (fold && !fold.ids.includes(m.name)) { C.folder = "all"; } showMain(m.name); const row = list.querySelector(`[data-name="${CSS.escape(m.name)}"]`); row?.scrollIntoView({ block: "nearest" }); });
  load();
  draw();
}

/** for tests */
app.componentsList = { rows: () => rows().map((c) => c.name), folders: () => folders().map((f) => ({ id: f.id, name: f.name, n: f.ids.length })), setFolder: (id) => { C.folder = id; draw(); }, picked: () => C.picked, showMain };
export { renderSet, sets };
