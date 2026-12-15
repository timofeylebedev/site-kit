// The site's components as the studio's parts read them (api/components, studio/components.mjs), kept once and read
// again when a file they come from changes: which component an element is an instance of (comments 23, 39, 22), the
// folders of the components list (14), and the assets (24).
import { app, api, on, emit } from "./state.js";

let data = null, loading = null;
export async function load({ fresh = false } = {}) {
  if (loading && !fresh) return loading;
  loading = api("components" + (fresh ? "?fresh=1" : "")).then((r) => { if (r && r.components) { data = r; emit("components-data", r); } return data; }).catch(() => data);
  return loading;
}
export const components = () => data?.components || [];
export const loaded = () => data;
on("server", (ev) => { if (ev.type === "files" && /\.(css|mjs|html)$/.test(ev.file || "")) { loading = null; if (data) load(); } });

/** the components a list shows (a part of another block is shown with it) */
export const listed = () => components().filter((c) => !c.partOf && (c.count || c.inTemplates || c.written !== "none"));

/**
 * the component an element belongs to: the nearest element (itself or up) with a block's class.
 * { comp, root, part: "card__title" | null, modifiers: ["card--half"], el }
 */
export function componentOf(el) {
  const names = new Map(components().filter((c) => !c.partOf).map((c) => [c.name, c]));
  if (!names.size || !el) return null;
  let part = null;
  for (let n = el; n && n.nodeType === 1 && n.tagName !== "BODY"; n = n.parentElement) {
    for (const cls of n.classList) {
      const c = names.get(cls);
      if (c) return { comp: c, root: n, part, modifiers: [...n.classList].filter((x) => x.startsWith(cls + "--")), el };
      if (!part) { const m = /^([\w-]+?)__([\w-]+)$/.exec(cls); if (m && names.has(m[1])) part = cls; }
    }
  }
  return null;
}

/**
 * the folders of the components list: All, then one for each folder of the files a component's own rules are in
 * («components», «sections», …), «Written by scripts» and «Not used». [{ id, name, ids: [component names] }]
 */
export function folders(list = listed()) {
  const out = [{ id: "all", name: "All", ids: list.map((c) => c.name) }];
  const by = new Map();
  for (const c of list) {
    const own = (c.rules || []).filter((r) => r.role === "own").map((r) => r.file);
    const file = own[0] || (c.files || [])[0] || "";
    const dir = file.split("/").slice(0, -1).pop() || "";
    const name = dir ? dir[0].toUpperCase() + dir.slice(1).replace(/[-_]/g, " ") : "Other";
    if (!by.has(name)) by.set(name, []);
    by.get(name).push(c.name);
  }
  for (const [name, ids] of [...by].sort((a, b) => a[0].localeCompare(b[0]))) out.push({ id: "f:" + name.toLowerCase(), name, ids });
  const script = list.filter((c) => /script/.test(c.written)).map((c) => c.name);
  if (script.length) out.push({ id: "script", name: "Written by scripts", ids: script });
  const unused = list.filter((c) => !c.count && !c.inTemplates).map((c) => c.name);
  if (unused.length) out.push({ id: "unused", name: "Not on a page", ids: unused });
  return out;
}

/** a component's first instance to show: its most used kind's first example on the board */
export function exampleOf(comp) {
  for (const k of comp.kinds || []) for (const ex of k.examples || []) if (ex.anchor && !ex.hidden) return { ...ex, kind: k };
  return null;
}
app.componentsData = { load, components, componentOf, folders, listed };
