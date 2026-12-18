// The Pages tab of the left panel (comments 2, 20): every canvas page — one per page of the site, and the person's
// own — as Figma lists them. A click opens one; drag to reorder; double-click (or Enter) to rename; the menu duplicates,
// deletes, adds. None of it touches the site's own pages: a canvas page is only a surface (CONTRACTS.md §10).
import { app, on, toast, esc } from "../state.js";
import { shell } from "../shell.js";
import { cstore } from "./store.js";
import { dropdown } from "./menu.js";
import { newPageId, orderBetween } from "./model.js";

export function initPages() {
  const C = app.canvas;
  let root = null, list = null;
  async function op(ops, label) {
    const r = await cstore.ops(ops, { label });
    if (!r || r.ok === false || r.error) { toast(`Not kept: ${label}`, { kind: "err", detail: r?.error || "" }); return null; }
    if (r.history) { app.state.history = r.history; }
    await C.loadPages();
    return r;
  }
  const pages = () => C.pages();
  function draw() {
    if (!list) return;
    const cur = C.page()?.id, temp = app.board.mode() !== "canvas";
    list.innerHTML = pages().map((p) => `<li role="option" tabindex="-1" data-id="${esc(p.id)}" aria-selected="${!temp && p.id === cur}" draggable="false"${p.missing ? ` class="missing" title="Its site page is no longer in the adapter"` : ""}>
      <svg class="pi" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">${p.site != null ? '<rect x="1.5" y="2" width="9" height="8" rx="1" fill="none" stroke="currentColor"/><path d="M1.5 4.5h9" stroke="currentColor"/>' : '<path d="M3 1.5h4.5L10 4v6.5H3z" fill="none" stroke="currentColor"/>'}</svg>
      <span class="pn">${esc(p.name)}</span>${p.site != null ? `<i>/${esc(p.site)}</i>` : ""}${p.virtual ? "" : `<b class="pc" title="${p.count ?? ""} objects">${p.count ?? ""}</b>`}</li>`).join("");
    if (temp) list.insertAdjacentHTML("afterbegin", `<li class="temp" aria-selected="true">Board · ${esc(app.board.name())}<i>not saved</i></li>`);
  }
  async function open(id) { await C.open(id); draw(); }
  function rename(id) {
    const li = list.querySelector(`li[data-id="${CSS.escape(id)}"]`), p = pages().find((x) => x.id === id);
    if (!li || !p) return;
    const span = li.querySelector(".pn");
    const input = document.createElement("input");
    input.className = "pn-edit"; input.value = p.name; input.setAttribute("aria-label", "Page name");
    span.replaceWith(input); input.focus(); input.select();
    let done = false;
    const end = async (save) => {
      if (done) return; done = true;
      const v = input.value.trim();
      if (save && v && v !== p.name) await op([{ page: { id, name: v } }], `Renamed the page «${p.name}» to «${v}»`);
      draw();
    };
    input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") end(true); if (e.key === "Escape") end(false); });
    input.addEventListener("blur", () => end(true));
  }
  async function duplicate(id) {
    const p = pages().find((x) => x.id === id); if (!p) return;
    const nid = newPageId();
    const r = await op([{ duplicatePage: id, as: { id: nid, name: `${p.name} copy` } }], `Duplicated the page «${p.name}»`);
    if (r) open(pages().find((x) => x.id === nid)?.id || nid);
  }
  async function add() {
    const ps = pages(), at = ps.findIndex((x) => x.id === C.page()?.id);
    const order = orderBetween(ps[at]?.order ?? ps[ps.length - 1]?.order, ps[at + 1]?.order);
    const n = ps.filter((x) => x.site == null).length + 1;
    const id = newPageId();
    const r = await op([{ page: { id, name: `Page ${n}`, order, site: null, by: "Tim", created: new Date().toISOString() } }], `Added the page «Page ${n}»`);
    if (r) { await open(id); rename(id); }
  }
  async function remove(id) {
    const p = pages().find((x) => x.id === id); if (!p) return;
    if (p.site != null && p.virtual) { toast("A site page's canvas page comes back as it was: nothing to delete", { ms: 2200 }); return; }
    const r = await op([{ removePage: id }], `Deleted the page «${p.name}»`);
    if (r && C.page()?.id === id) open(pages()[0]?.id);
  }
  function menu(id, at) {
    const p = pages().find((x) => x.id === id); if (!p) return;
    dropdown(at, [
      { label: "Rename", keyText: "↵", run: () => rename(id) },
      { label: "Duplicate", run: () => duplicate(id) },
      { label: p.site != null ? "Reset to the site page" : "Delete", disabled: p.site != null && p.virtual, run: () => remove(id) },
      "-",
      { label: "Add a page", run: add },
    ], { label: `Page ${p.name}` });
  }
  // drag to reorder: the line shows where it goes; its order becomes the midpoint of its new neighbours
  function startDrag(li, e) {
    const id = li.dataset.id, y0 = e.clientY;
    let moving = false, to = null;
    const line = document.createElement("div"); line.className = "pg-line";
    const move = (ev) => {
      if (!moving && Math.abs(ev.clientY - y0) < 4) return;
      moving = true; li.classList.add("dragging");
      const items = [...list.querySelectorAll("li[data-id]")];
      let i = items.findIndex((x) => { const r = x.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
      if (i < 0) i = items.length;
      to = i;
      const r = (items[i] || items[items.length - 1]).getBoundingClientRect(), lr = list.getBoundingClientRect();
      line.style.top = (i < items.length ? r.top : r.bottom) - lr.top + list.scrollTop - 1 + "px";
      if (!line.parentNode) list.appendChild(line);
    };
    const up = async () => {
      removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true);
      line.remove(); li.classList.remove("dragging");
      if (!moving || to == null) return;
      const ps = pages().filter((x) => x.id !== id);
      const from = pages().findIndex((x) => x.id === id), idx = to > from ? to - 1 : to;
      if (idx === from) return;
      const order = orderBetween(ps[idx - 1]?.order, ps[idx]?.order);
      const p = pages().find((x) => x.id === id);
      await op([{ page: { id, order } }], `Moved the page «${p.name}»`);
      draw();
    };
    addEventListener("pointermove", move, true); addEventListener("pointerup", up, true);
  }
  function mount(el) {
    root = el; root.classList.add("pages-pane");
    root.innerHTML = `<div class="pg-head"><span>Pages</span><button type="button" class="ibtn" id="pg-add" title="Add a page" aria-label="Add a page"><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M6 2v8M2 6h8" stroke="currentColor" stroke-width="1.3"/></svg></button></div><ul class="pg-list" role="listbox" aria-label="Canvas pages"></ul>`;
    list = root.querySelector(".pg-list");
    root.querySelector("#pg-add").onclick = add;
    list.addEventListener("pointerdown", (e) => { const li = e.target.closest("li[data-id]"); if (!li || e.button !== 0 || e.target.closest("input")) return; startDrag(li, e); });
    list.addEventListener("click", (e) => { const li = e.target.closest("li[data-id]"); if (li && !e.target.closest("input") && !li.classList.contains("dragging")) open(li.dataset.id); });
    list.addEventListener("dblclick", (e) => { const li = e.target.closest("li[data-id]"); if (li) rename(li.dataset.id); });
    list.addEventListener("contextmenu", (e) => { const li = e.target.closest("li[data-id]"); e.preventDefault(); if (li) menu(li.dataset.id, { x: e.clientX, y: e.clientY }); else dropdown({ x: e.clientX, y: e.clientY }, [{ label: "Add a page", run: add }], { label: "Pages" }); });
    list.addEventListener("keydown", (e) => {
      const li = e.target.closest("li[data-id]"); if (!li) return;
      const items = [...list.querySelectorAll("li[data-id]")], i = items.indexOf(li);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); const n = items[i + (e.key === "ArrowDown" ? 1 : -1)]; if (n) { n.focus(); open(n.dataset.id); } }
      if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); rename(li.dataset.id); }
    });
    draw();
  }
  on("canvas-pages", draw);
  on("canvas-page", draw);
  on("board-mode", draw);
  shell.left("pages", { title: "Pages", order: 15, mount, show: draw });
  app.canvas.pagesPanel = { draw, add, rename, duplicate, remove, open };
}
