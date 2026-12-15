// The top bar's project menu (comments 19, 11): the site's name is a dropdown of the sites added by hand, with
// «Add a site…» (CONTRACTS.md §20: GET projects, POST projects/open, projects/add). Choosing another site opens its
// own dev server's studio (started for it when none runs). Every control here is the canvas's own dropdown.
import { app, api, toast } from "../state.js";

export function initTop({ dropdown }) {
  const btn = document.getElementById("project-btn");
  btn.addEventListener("click", async () => {
    if (btn.getAttribute("aria-expanded") === "true") return;
    const r = await api("projects").catch(() => null);
    const list = r && Array.isArray(r.projects) ? r.projects : [];
    const cur = r?.current;
    const items = [{ heading: "Projects" }];
    if (!list.length) items.push({ label: app.state.site, checked: true, run: () => {} });
    for (const p of list) items.push({ label: p.name, checked: p.id === cur, hint: p.running ? "" : p.ok === false ? p.why || "not a site" : "starts its server", disabled: p.ok === false, run: () => openProject(p) });
    items.push("-", { label: "Add a site…", run: addSite });
    dropdown(btn, items, { label: "Projects" });
  });
  async function openProject(p) {
    if (p.id === undefined) return;
    const t = toast(`Opening ${p.name}…`, { ms: 0 });
    const r = await api("projects/open", { id: p.id });
    t.remove();
    if (!r || !r.ok || !r.url) return toast(`Could not open ${p.name}`, { kind: "err", detail: r?.error || "" });
    location.href = r.url;
  }
  // «Add a site…»: the studio's own small dialog with one field (the site's folder)
  function addSite() {
    const modal = document.getElementById("modal");
    modal.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-label="Add a site"><header><h2>Add a site</h2><p class="sub">The folder of a site on site-kit (it has site-kit.config.mjs and a Vite config).</p></header>
      <div class="body"><input type="text" class="field" id="pj-root" placeholder="/Users/tim/Sites/another-site" aria-label="The site's folder"><input type="text" class="field" id="pj-name" placeholder="Its name (optional)" aria-label="Its name"></div>
      <footer><span class="hint" id="pj-msg"></span><button type="button" class="btn" id="pj-no">Cancel</button><button type="button" class="btn primary" id="pj-ok">Add</button></footer></div>`;
    modal.hidden = false;
    const root = modal.querySelector("#pj-root"), msg = modal.querySelector("#pj-msg");
    const close = () => { modal.hidden = true; modal.innerHTML = ""; removeEventListener("keydown", key, true); };
    const ok = async () => {
      const v = root.value.trim(); if (!v) { root.focus(); return; }
      msg.textContent = "Checking…";
      const r = await api("projects/add", { root: v, name: modal.querySelector("#pj-name").value.trim() || undefined }).catch((e) => ({ error: e.message }));
      if (!r || !r.ok) { msg.textContent = r?.error || "Not added"; return; }
      close(); toast(`Added ${r.project?.name || v}: choose it from the project menu`);
    };
    const key = (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } if (e.key === "Enter") { e.preventDefault(); ok(); } };
    addEventListener("keydown", key, true);
    modal.querySelector("#pj-no").onclick = close; modal.querySelector("#pj-ok").onclick = ok;
    modal.onpointerdown = (e) => { if (e.target === modal) close(); };
    root.focus();
  }
}
