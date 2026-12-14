// What every part of the studio shares: the server's state, a small event bus, the API and the toasts.
export const app = {
  route: window.STUDIO_ROUTE || "/__studio/",
  name: window.STUDIO_NAME || "Studio",
  state: null,               // GET api/state
  mode: "edit",              // "edit" | "live" (the key E: tap to switch, hold to peek)
  selection: null,           // { page, selector, frameId, info }
  boardId: null,
  metrics: {},               // timings measured here: board load, the last edit (build, shown, built CSS everywhere), drag repaints
  keys: null,                // set by main.js: { down(e, fromFrame), up(e, fromFrame), blur() }
};

const subs = new Map();
export const on = (ev, fn) => { if (!subs.has(ev)) subs.set(ev, new Set()); subs.get(ev).add(fn); return () => subs.get(ev).delete(fn); };
export const emit = (ev, data) => { for (const fn of subs.get(ev) || []) { try { fn(data); } catch (e) { console.error(`studio: ${ev}:`, e); } } };

export async function api(path, body) {
  const res = await fetch(app.route + "api/" + path, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ ok: false, error: `the server answered ${res.status}` }));
  if (!res.ok && data.ok === undefined) data.ok = false;
  return data;
}

export const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const r1 = (v) => Math.round(v * 10) / 10;
export const r2 = (v) => Math.round(v * 100) / 100;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** a toast: text, with an optional block of detail (a build's message) and a command to copy; errors stay until dismissed */
export function toast(text, { kind = "ok", detail = "", copy = "", ms } = {}) {
  const box = document.getElementById("toasts");
  const t = document.createElement("div");
  t.className = "toast " + kind;
  t.innerHTML = `<span class="ic">${kind === "err" ? "●" : "✓"}</span><div>${esc(text)}${detail ? `<pre>${esc(detail)}</pre>` : ""}${copy ? `<button type="button" class="copy">Copy the command</button>` : ""}</div><button type="button" aria-label="Dismiss">✕</button>`;
  t.querySelector("[aria-label=Dismiss]").onclick = () => t.remove();
  const c = t.querySelector(".copy");
  if (c) c.onclick = () => navigator.clipboard.writeText(copy).then(() => { c.textContent = "Copied"; }, () => { c.textContent = "Select it above and copy"; });
  box.appendChild(t);
  const life = ms ?? (kind === "err" ? 0 : 2600);
  if (life) setTimeout(() => t.remove(), life);
  while (box.children.length > 4) box.firstChild.remove();
  return t;
}

/** the tooltip the chart borrows */
const tipEl = () => document.getElementById("tip");
export const tip = {
  show(e, html) {
    const t = tipEl(); t.innerHTML = html; t.hidden = false;
    const r = t.getBoundingClientRect(), pad = 14;
    let x = e.clientX + pad, y = e.clientY + pad;
    if (x + r.width > innerWidth - 8) x = e.clientX - r.width - pad;
    if (y + r.height > innerHeight - 8) y = e.clientY - r.height - pad;
    t.style.left = Math.max(4, x) + "px"; t.style.top = Math.max(4, y) + "px";
  },
  hide() { tipEl().hidden = true; },
};

export const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem("site-kit-studio:" + k)); return v == null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("site-kit-studio:" + k, JSON.stringify(v)); } catch {} },
};
