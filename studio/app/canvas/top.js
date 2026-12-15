// The top bar's project menu (comments 19, 11): the site's name is a dropdown of the sites added by hand, with
// «Add a site…» (CONTRACTS.md §20: GET projects, POST projects/open, projects/add, projects/remove). Choosing another site opens its
// own dev server's studio (started for it when none runs). Every control here is the canvas's own dropdown.
import { app, api, toast } from "../state.js";

export function initTop({ dropdown }) {
  const btn = document.getElementById("project-btn");
  btn.addEventListener("click", async () => {
    if (btn.getAttribute("aria-expanded") === "true") return;
    const r = await api("projects").catch(() => null);
    const list = r && Array.isArray(r.projects) ? r.projects : [];
    const items = [{ heading: "Projects" }];
    if (!list.length) items.push({ label: app.state.site, checked: true, run: () => {} });
    for (const p of list) items.push({
      label: p.name, checked: !!p.current, disabled: p.ok === false,
      hint: p.ok === false ? p.why || "not a site" : p.current ? "" : p.running ? "running" : "starts its studio",
      run: () => openProject(p),
      ...(p.current ? {} : { aside: { label: `Remove ${p.name} from the list`, run: () => removeProject(p) } }),
    });
    items.push("-", { label: "Add a site…", run: addSite });
    dropdown(btn, items, { label: "Projects" });
  });
  async function openProject(p) {
    if (p.current || p.id === undefined) return;
    // the other site's studio: started for it when none runs (its own npm run studio, up to a minute and a half)
    const t = toast(p.running ? `Opening ${p.name}…` : `Starting ${p.name}'s studio… (the first time takes up to a minute and a half)`, { ms: 0 });
    const t0 = Date.now(), tick = setInterval(() => { const n = t.querySelector("div"); if (n && !p.running) n.textContent = `Starting ${p.name}'s studio… ${Math.round((Date.now() - t0) / 1000)} s`; }, 1000);
    const r = await api("projects/open", { id: p.id }).catch((e) => ({ ok: false, error: e.message }));
    clearInterval(tick); t.remove();
    const to = r && r.ok && (r.studio || r.url);
    if (!to) return toast(`Could not open ${p.name}`, { kind: "err", detail: r?.error || "" });
    location.href = to;
  }
  async function removeProject(p) {
    const r = await api("projects/remove", { id: p.id }).catch((e) => ({ ok: false, error: e.message }));
    if (!r || !r.ok) return toast(`Could not remove ${p.name}`, { kind: "err", detail: r?.error || "" });
    toast(`${p.name} is off the list (its folder is left as it is)`);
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
      const r = await api("projects/add", { root: v, name: modal.querySelector("#pj-name").value.trim() || undefined }).catch((e) => ({ ok: false, error: e.message }));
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
