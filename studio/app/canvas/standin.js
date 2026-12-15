// A stand-in for the canvas routes (CONTRACTS.md §11) while the dev server has none: the same answers, kept in this
// browser's localStorage, with an undo of its own. One module, deleted when every kit has the routes.
import { app, store } from "../state.js";
import { applyOps, inverseOps, sitePageId, defaultFrames } from "./model.js";

const KEY = () => "canvas-standin:" + (app.state?.site || "site");
let gen = 1;
const load = () => store.get(KEY(), { pages: {}, objects: {} });
const save = (d) => store.set(KEY(), d);
const undos = [], redos = [];

function sizes() {
  const b = (app.state.boards || {})[app.state.board || "default"] || (app.state.boards || {}).default || {};
  return b.sizes && b.sizes !== "all" ? b.sizes : app.state.sizes;
}
function virtual() {
  return app.state.pages.filter((p) => !p.status).map((p, i) => ({ id: sitePageId(p.path), name: p.title || p.path || "Home", order: i, site: p.path, by: "studio", virtual: true }));
}
function allPages(d) {
  const out = new Map(virtual().map((p) => [p.id, p]));
  for (const p of Object.values(d.pages)) out.set(p.id, { ...out.get(p.id), ...p, virtual: false });
  for (const id of d.removed || []) out.delete(id);
  return [...out.values()].sort((a, b) => a.order - b.order);
}
function objectsOf(d, id) {
  if (d.objects[id]) return d.objects[id];
  const p = allPages(d).find((x) => x.id === id);
  return p && p.site != null ? defaultFrames(id, p.site, sizes()) : [];
}

export const standin = {
  pages() { const d = load(); return { pages: allPages(d).map((p) => ({ ...p, count: objectsOf(d, p.id).length })), gen, standin: true }; },
  page(id) { const d = load(); const p = allPages(d).find((x) => x.id === id); return p ? { page: p, objects: objectsOf(d, id) } : { error: "no such page" }; },
  ops(ops, { label, by }, record = true) {
    const d = load();
    const before = { pages: JSON.parse(JSON.stringify(d.pages)), objects: JSON.parse(JSON.stringify(d.objects)), removed: [...(d.removed || [])] };
    const touched = new Set();
    for (const op of ops) {
      if (op.page) { const was = allPages(d).find((p) => p.id === op.page.id) || {}; d.pages[op.page.id] = { ...was, ...op.page, virtual: undefined }; delete d.pages[op.page.id].virtual; d.removed = (d.removed || []).filter((x) => x !== op.page.id); touched.add(op.page.id); if (!d.objects[op.page.id]) d.objects[op.page.id] = objectsOf(d, op.page.id); continue; }
      if (op.removePage) { delete d.pages[op.removePage]; delete d.objects[op.removePage]; d.removed = [...new Set([...(d.removed || []), op.removePage])]; continue; }
      if (op.duplicatePage) {
        const src = allPages(d).find((p) => p.id === op.duplicatePage); if (!src) continue;
        const id = op.as?.id || "p-" + Date.now().toString(36);
        const map = new Map();
        const objs = objectsOf(d, src.id).map((o) => { const n = { ...o, id: o.id.replace(/^(site-[^-]+(?:-[^-]+)*--)/, "f-") + "-" + Math.random().toString(16).slice(2, 6), page: id }; map.set(o.id, n.id); return n; });
        for (const o of objs) { if (o.parent) o.parent = map.get(o.parent) || o.parent; if (o.from?.id) o.from = { ...o.from, id: map.get(o.from.id) || o.from.id }; if (o.to?.id) o.to = { ...o.to, id: map.get(o.to.id) || o.to.id }; }
        d.pages[id] = { id, name: op.as?.name || src.name + " copy", order: src.order + 0.5, site: null, by, created: new Date().toISOString() };
        d.objects[id] = objs; touched.add(id);
        continue;
      }
      const pid = op.put?.page || (op.set && Object.keys(d.objects).find((k) => d.objects[k].some((o) => o.id === op.set.id))) || (op.remove && Object.keys(d.objects).find((k) => d.objects[k].some((o) => o.id === op.remove))) || op.pageOf;
      const page = pid || (op.set?.id || op.remove || "").split("--")[0];
      if (!page) continue;
      d.objects[page] = applyOps(objectsOf(d, page), [op], page);
      if (!d.pages[page]) { const p = allPages(d).find((x) => x.id === page); if (p) d.pages[page] = { ...p }; delete d.pages[page]?.virtual; }
      touched.add(page);
    }
    save(d); gen++;
    if (record) { undos.push({ label, before, after: JSON.parse(JSON.stringify({ pages: d.pages, objects: d.objects, removed: d.removed || [] })) }); redos.length = 0; }
    setTimeout(() => window.dispatchEvent(new CustomEvent("sk-canvas-standin", { detail: { type: "canvas", pages: [...touched], by, gen } })), 0);
    return { ok: true, gen, pages: allPages(d), objects: [...touched].flatMap((id) => d.objects[id] || []) };
  },
  canUndo: (dir) => (dir === "undo" ? undos.length : redos.length) > 0,
  undo(dir) {
    const from = dir === "undo" ? undos : redos, to = dir === "undo" ? redos : undos;
    const step = from.pop(); if (!step) return null;
    const d = load();
    const state = dir === "undo" ? step.before : step.after;
    d.pages = state.pages; d.objects = state.objects; d.removed = state.removed;
    save(d); gen++; to.push(step);
    setTimeout(() => window.dispatchEvent(new CustomEvent("sk-canvas-standin", { detail: { type: "canvas", by: "studio", gen, all: true } })), 0);
    return { ok: true, label: step.label };
  },
  inverse: inverseOps,
};
