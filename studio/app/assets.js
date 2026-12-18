// The Assets tab of the left panel (comment 24): the site's components and icons, each dragged onto the canvas (an
// element of the canvas) or into a live frame (an insert at the insertion line): an HTML5 drag whose dataTransfer
// has `application/x-sk-asset`, { kind: "component" | "icon", id, name, html, page } (CONTRACTS.md §13; the canvas
// takes the drop). Components come from api/components (their first instance's HTML from a live frame), icons from
// the site's icon files (api/assets/icons) and the sprites of the live frames (a <symbol> the files do not have).
import { app, api, on, esc } from "./state.js";
import { shell } from "./shell.js";
import { load, listed, folders, components } from "./components-data.js";
import { htmlOf, dragAsset, showMain } from "./components-list.js";

const A = { el: null, q: "", icons: [], loaded: false };

async function loadIcons() {
  const r = await api("assets/icons").catch(() => null);
  A.icons = (r && r.icons) || [];
  A.loaded = true;
  draw();
}
/** the icons of the live frames' sprites, by name («i-heart» → heart), those the files did not give */
function spriteIcons() {
  const have = new Set(A.icons.map((i) => i.name)), out = [];
  for (const f of app.board?.frames?.() || []) {
    if (f.state !== "live") continue;
    const doc = f.doc(); if (!doc) continue;
    for (const s of doc.querySelectorAll("svg symbol[id]")) {
      const name = s.id.replace(/^i-/, "");
      if (have.has(name)) continue;
      have.add(name);
      out.push({ name, file: null, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${esc(s.getAttribute("viewBox") || "0 0 24 24")}"${["fill", "stroke", "stroke-width"].map((a) => s.hasAttribute(a) ? ` ${a}="${esc(s.getAttribute(a))}"` : "").join("")}>${s.innerHTML}</svg>` });
    }
  }
  return out;
}
const icons = () => [...A.icons, ...spriteIcons()];

function draw() {
  const el = A.el; if (!el) return;
  const q = A.q.toLowerCase();
  const comps = listed().filter((c) => !q || c.name.includes(q));
  const ics = icons().filter((i) => !q || i.name.toLowerCase().includes(q));
  const fs = folders(comps).filter((f) => f.id !== "all" && f.ids.length);
  const body = el.querySelector(".as-body");
  const top = body.scrollTop;
  body.innerHTML = `
    <section class="as-sect"><h4>Components <span>${comps.length}</span></h4>
      ${!components().length ? `<p class="as-none">Reading the site's components…</p>` : fs.map((f) => `<h5>${esc(f.name)}</h5><div class="as-grid as-grid--c">${f.ids.map((n) => `<div class="as-tile as-comp" draggable="true" data-kind="component" data-id="${esc(n)}" title="${esc(n)}: drag onto the canvas or into a frame; click for its main component"><svg viewBox="0 0 12 12" width="14" height="14" aria-hidden="true"><path d="M6 1 11 6 6 11 1 6Z"/></svg><span>${esc(n)}</span></div>`).join("")}</div>`).join("") || `<p class="as-none">No component «${esc(A.q)}»</p>`}
    </section>
    <section class="as-sect"><h4>Icons <span>${ics.length}</span></h4>
      ${!A.loaded ? `<p class="as-none">Reading the icons…</p>` : ics.length ? `<div class="as-grid as-grid--i">${ics.map((i) => `<div class="as-tile as-icon" draggable="true" data-kind="icon" data-id="${esc(i.name)}" title="${esc(i.name)}${i.file ? ` · ${esc(i.file)}` : " · from a page's sprite"}">${i.svg}<span>${esc(i.name)}</span></div>`).join("")}</div>` : `<p class="as-none">${A.q ? `No icon «${esc(A.q)}»` : "No icon files (a folder called icons under src/) and no sprite on the live pages"}</p>`}
    </section>`;
  body.scrollTop = top;
}

function mount(el) {
  shell.sheet("assets.css");
  A.el = el;
  el.classList.add("as");
  el.innerHTML = `<div class="as-find"><input type="search" placeholder="Find an asset" aria-label="Find a component or an icon" spellcheck="false" autocomplete="off"></div><div class="as-body"></div>`;
  const q = el.querySelector("input");
  q.oninput = () => { A.q = q.value.trim(); draw(); };
  q.onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); q.value = ""; A.q = ""; draw(); } };
  const body = el.querySelector(".as-body");
  body.addEventListener("dragstart", (e) => {
    const t = e.target.closest(".as-tile"); if (!t) return;
    if (t.dataset.kind === "component") {
      const c = components().find((x) => x.name === t.dataset.id); if (!c) return;
      const h = htmlOf(c);
      dragAsset(e, { kind: "component", id: c.name, name: c.name, html: h.html, page: h.page, anchor: h.anchor });
    } else {
      const i = icons().find((x) => x.name === t.dataset.id); if (!i) return;
      dragAsset(e, { kind: "icon", id: i.name, name: i.name, html: i.svg, page: null, file: i.file });
    }
  });
  body.addEventListener("click", (e) => { const t = e.target.closest(".as-comp"); if (t) showMain(t.dataset.id); });
  on("components-data", draw);
  on("frame-live", () => { if (!el.hidden) draw(); });
  on("server", (ev) => { if (ev.type === "files" && /\.svg$/.test(ev.file || "")) loadIcons(); });
  load(); loadIcons();
  draw();
}

on("ready", () => shell.left("assets", { title: "Assets", order: 20, mount, show: () => draw() }));
app.assets = { icons: () => icons().map((i) => i.name), reload: loadIcons };
