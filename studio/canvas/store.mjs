// The canvas document (CONTRACTS.md §10): canvas pages, each a free surface of objects, kept as small JSON files in
// the studio's own folder (S.canvas, default design/studio/canvas), one file per page and one per object, so an agent,
// an editor and the studio can each change one thing without rewriting the rest. Node only: the server and the CLI.
//
//   createCanvas(S) → {
//     dir, pages() → { pages: [CanvasPage + { count, virtual, missing? }], broken: [{ file, error }] },
//     page(id) → { page, objects } | null,
//     apply(ops, { by }) → { ok, error?, changed: [{ file, before, after }] (the step), written (every file written,
//                            a default page made real included), made: [files], pages: [ids], ids: [object ids] },
//     newId(type), defaults() → the virtual pages with their frames,
//     asset(name, buffer) → { src }, free(id) → the html of a free object or null,
//   }
// A file's `before` / `after` is its text, or null when it does not exist: the server's undo journal takes them as
// they are (server.mjs). Default pages (one per page of the site) are virtual until something on them changes: the
// first change writes the page and its frames (their fixed ids), then the change.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { resolve, join, relative, extname, basename } from "node:path";
import { randomBytes } from "node:crypto";

export const TYPES = new Set(["frame", "element", "section", "rect", "ellipse", "polygon", "star", "line", "arrow", "path", "text", "note", "image", "video", "free"]);
const LETTER = { frame: "f", section: "s", element: "e", text: "t", note: "n", image: "i", video: "v", free: "x" };
export const GAP = 72;                                                     // the default frames' gap, as round 2's board
const PAGE_ID = /^(p-[a-z0-9]{6,24}|site-[a-z0-9-]{1,80})$/;
const OBJ_ID = /^([a-z]-[a-z0-9]{6,24}|site-[a-z0-9-]{1,80}--\d{2,5}x\d{2,5})$/;
const BY = new Set(["Tim", "Claude", "studio", "disk"]);

/** a site page's path → the slug of its default canvas page: "" → home, "coffee/ethiopia/" → coffee-ethiopia */
export const slugOf = (path) => (String(path || "").replace(/^\/+|\/+$/g, "").replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "home");
/** a new id: the type's letter (o for shapes), time base-36, a counter (ids made in one millisecond differ), eight
 *  random hex (two processes in one millisecond differ) */
let seq = 0;
export const newId = (type) => `${type === "page" ? "p" : LETTER[type] || "o"}-${Date.now().toString(36)}${(seq = (seq + 1) % 1296).toString(36).padStart(2, "0")}${randomBytes(4).toString("hex")}`;

const num = (v) => typeof v === "number" && Number.isFinite(v);
const str = (v, n = 2000) => typeof v === "string" && v.length <= n;

/** what is wrong with an object, or null */
export function invalidObj(o) {
  if (!o || typeof o !== "object") return "an object is an object";
  if (!OBJ_ID.test(o.id || "")) return `a bad id ${o.id}`;
  if (!PAGE_ID.test(o.page || "")) return `${o.id}: a bad page ${o.page}`;
  if (!TYPES.has(o.type)) return `${o.id}: unknown type ${o.type}`;
  for (const k of ["x", "y", "w", "h"]) if (!num(o[k])) return `${o.id}: ${k} is a number`;
  if (o.w < 0 || o.h < 0 || o.w > 100000 || o.h > 100000) return `${o.id}: a size from 0 to 100000`;
  if (o.z != null && !num(o.z)) return `${o.id}: z is a number`;
  if (o.parent != null && !OBJ_ID.test(o.parent)) return `${o.id}: a bad parent`;
  if (o.name != null && !str(o.name, 200)) return `${o.id}: a name is text`;
  if (o.type === "frame") {
    const s = o.src || {};
    if (!(str(s.page, 300) || str(s.draft, 80) || str(s.set, 200))) return `${o.id}: a frame's src is { page } | { draft } | { set }`;
    if (o.path != null && (!str(o.path, 600) || /^[a-z]+:|^\/\//i.test(o.path))) return `${o.id}: a frame's path is a path of the site`;
  }
  if (o.type === "element") { if (!o.src || !str(o.src.page ?? "", 300)) return `${o.id}: an element's src names its page`; if (o.src.html != null && !str(o.src.html, 200000)) return `${o.id}: html is text`; }
  if ((o.type === "line" || o.type === "arrow") && !(Array.isArray(o.points) && o.points.length >= 2 && o.points.every((p) => Array.isArray(p) && num(p[0]) && num(p[1])))) return `${o.id}: a line has points [[x, y], …]`;
  if (o.type === "path" && !str(o.d, 200000)) return `${o.id}: a path has d`;
  if ((o.type === "text" || o.type === "note") && !str(o.text ?? "", 20000)) return `${o.id}: text is text`;
  if ((o.type === "polygon" || o.type === "star") && o.sides != null && !(Number.isInteger(o.sides) && o.sides >= 3 && o.sides <= 12)) return `${o.id}: sides from 3 to 12`;
  if ((o.type === "image" || o.type === "video") && !(str(o.src, 600) && !/^[a-z]+:|^\/\//i.test(o.src) && !o.src.split("/").includes(".."))) return `${o.id}: an image's src is assets/<file> or a path of the site`;
  if (o.type === "free" && !(str(o.html ?? "", 500000) || str(o.file, 200))) return `${o.id}: a free object has html or a file`;
  if (o.type === "free" && o.file != null && !/^free\/[a-z0-9-]+\.html$/.test(o.file)) return `${o.id}: a free object's file is free/<id>.html`;
  return null;
}
export function invalidPage(p) {
  if (!p || typeof p !== "object") return "a page is an object";
  if (!PAGE_ID.test(p.id || "")) return `a bad page id ${p.id}`;
  if (p.name != null && !str(p.name, 200)) return "a page's name is text";
  if (p.order != null && !num(p.order)) return "a page's order is a number";
  if (p.view != null && !(num(p.view.x) && num(p.view.y) && num(p.view.k))) return "a page's view is { x, y, k }";
  return null;
}

/** text of a file as the store writes it: two spaces, keys in the order given, a newline at the end */
const fmt = (o) => JSON.stringify(o, null, 2) + "\n";

export function createCanvas(S, { boardSizes = null } = {}) {
  const dir = S.canvas;
  const abs = (rel) => resolve(S.root, rel);
  const pagesDir = join(dir, "pages"), objectsDir = join(dir, "objects"), assetsDir = join(dir, "assets"), freeDir = join(objectsDir, "free");
  // a file is only ever named by a checked id: nothing an op says can reach outside the canvas's folders
  const pageFile = (id) => { if (!PAGE_ID.test(String(id))) throw new Error(`a bad page id ${id}`); return join(pagesDir, id + ".json"); };
  const objFile = (id) => { if (!OBJ_ID.test(String(id))) throw new Error(`a bad id ${id}`); return join(objectsDir, id + ".json"); };
  const readText = (rel) => (existsSync(abs(rel)) ? readFileSync(abs(rel), "utf8") : null);
  const ensure = () => { for (const d of [pagesDir, objectsDir, assetsDir, freeDir]) mkdirSync(abs(d), { recursive: true }); };
  const writeAtomic = (rel, text) => {
    mkdirSync(abs(join(rel, "..")), { recursive: true });
    if (text == null) { try { rmSync(abs(rel)); } catch {} return; }
    const tmp = abs(join(rel, "..", `.${basename(rel)}.${process.pid}.${randomBytes(3).toString("hex")}.tmp`));
    writeFileSync(tmp, text); renameSync(tmp, abs(rel));
  };
  const list = (d) => { try { return readdirSync(abs(d)).filter((f) => f.endsWith(".json") && !f.startsWith(".")).sort(); } catch { return []; } };
  const parse = (rel, broken) => { try { return JSON.parse(readFileSync(abs(rel), "utf8")); } catch (e) { broken?.push({ file: rel, error: e.message }); return null; } };

  // ── the default pages: one per page of the site, its frames at the board's screens, in a row ──
  const sizes = () => {
    if (boardSizes) return boardSizes;
    let b = null; try { b = JSON.parse(readFileSync(abs(join(S.boards, "default.json")), "utf8")); } catch {}
    const z = b && Array.isArray(b.sizes) ? b.sizes.filter((s) => s && s.w > 0 && s.h > 0).map((s) => ({ w: Math.round(s.w), h: Math.round(s.h) })) : null;
    return z && z.length ? z : S.sizes.map((s) => ({ w: s.w, h: s.h }));
  };
  const defaults = () => {
    const zs = sizes();
    return S.pages.map((p, i) => {
      const id = "site-" + slugOf(p.path);
      let x = 0;
      const frames = zs.map((z, k) => { const f = { id: `${id}--${z.w}x${z.h}`, page: id, type: "frame", x, y: 0, w: z.w, h: z.h, z: k, src: { page: p.path }, preset: `${z.w}x${z.h}`, by: "studio", at: null }; x += z.w + GAP; return f; });
      return { page: { id, name: p.title || p.path || "Home", order: i, site: p.path, created: null, by: "studio" }, frames };
    });
  };

  const allObjects = (broken) => list(objectsDir).map((f) => parse(join(objectsDir, f), broken)).filter((o) => o && o.id && o.page);
  const realPage = (id) => (existsSync(abs(pageFile(id))) ? parse(pageFile(id)) : null);

  function pages() {
    const broken = [], objs = allObjects(broken), count = new Map();
    for (const o of objs) count.set(o.page, (count.get(o.page) || 0) + 1);
    const real = new Map();
    for (const f of list(pagesDir)) { const p = parse(join(pagesDir, f), broken); if (p && p.id) real.set(p.id, p); }
    const out = [];
    for (const d of defaults()) {
      const r = real.get(d.page.id);
      if (r) { real.delete(d.page.id); if (!r.removed) out.push({ ...r, count: count.get(r.id) || 0, virtual: false }); }
      else out.push({ ...d.page, count: d.frames.length, virtual: true });
    }
    for (const r of real.values()) {
      if (r.removed) continue;
      const missing = r.site != null && !S.pages.some((p) => p.path === r.site);
      out.push({ ...r, count: count.get(r.id) || 0, virtual: false, ...(missing ? { missing: `the site has no page ${r.site || "(home)"} any more` } : {}) });
    }
    out.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(b.id));
    return { pages: out, broken };
  }

  function page(id) {
    if (!PAGE_ID.test(id || "")) return null;
    const r = realPage(id);
    if (r && !r.removed) return { page: r, objects: allObjects().filter((o) => o.page === id).sort((a, b) => (a.z ?? 0) - (b.z ?? 0)) };
    if (r?.removed) return null;
    const d = defaults().find((x) => x.page.id === id);
    return d ? { page: { ...d.page, virtual: true }, objects: d.frames } : null;
  }

  /** apply ops in order, all or nothing: on a bad op nothing is written */
  function apply(ops, { by = "studio" } = {}) {
    if (!BY.has(by)) by = "studio";
    const at = new Date().toISOString();
    // the working set: file → new text (null: removed); read lazily from disk
    const next = new Map();
    const cur = (rel) => (next.has(rel) ? next.get(rel) : readText(rel));
    const getObj = (id) => { if (!OBJ_ID.test(String(id))) return null; const t = cur(objFile(id)); return t ? JSON.parse(t) : null; };
    const getPage = (id) => { if (!PAGE_ID.test(String(id))) return null; const t = cur(pageFile(id)); return t ? JSON.parse(t) : null; };
    const objsOf = (pid) => {
      const ids = new Set(list(objectsDir).map((f) => f.slice(0, -5)).filter((id) => OBJ_ID.test(id)));   // (a stray file is not an object)
      for (const rel of next.keys()) if (rel.startsWith(objectsDir + "/") && rel.endsWith(".json")) ids.add(basename(rel, ".json"));
      return [...ids].map(getObj).filter((o) => o && o.page === pid);
    };
    const pagesTouched = new Set(), idsTouched = new Set();
    // a default page made real is not part of the step: its files as made are the step's «before», so an undo puts the
    // frames back where they were and the page stays (an agent's object on it keeps its page)
    const made = new Map();
    /** a default page made real: its file and its frames, before the change on it */
    const materialise = (pid) => {
      const p = getPage(pid);
      if (p && !p.removed) return true;
      if (p?.removed) return false;
      const d = defaults().find((x) => x.page.id === pid);
      if (!d) return false;
      next.set(pageFile(pid), fmt({ ...d.page, created: at })); made.set(pageFile(pid), next.get(pageFile(pid)));
      for (const f of d.frames) if (!getObj(f.id)) { next.set(objFile(f.id), fmt({ ...f, at })); made.set(objFile(f.id), next.get(objFile(f.id))); }
      pagesTouched.add(pid);
      return true;
    };
    const pageExists = (pid) => { const p = getPage(pid); return (p && !p.removed) || (!p && defaults().some((x) => x.page.id === pid)); };
    const fail = (error) => ({ ok: false, error, changed: [], pages: [], ids: [] });
    // an id no object and no earlier op of this step has (a copy of many objects never lands two on one file)
    const freshId = (type) => { let id; do id = newId(type); while (next.has(objFile(id)) || existsSync(abs(objFile(id)))); return id; };
    const freshPage = () => { let id; do id = newId("page"); while (next.has(pageFile(id)) || existsSync(abs(pageFile(id)))); return id; };
    for (const op of [].concat(ops || [])) {
      if (!op || typeof op !== "object") return fail("an op is an object");
      // every id an op names is checked before anything is read or written with it
      const badId = (v, re, what) => v != null && !re.test(String(v)) ? `a bad ${what} ${v}` : null;
      const idErr = (op.set && (badId(op.set.id, OBJ_ID, "id") || (op.set.id == null ? "a set names its id" : null)))
        || (op.remove != null && badId(op.remove, OBJ_ID, "id"))
        || (op.page && badId(op.page.id, PAGE_ID, "page id"))
        || (op.removePage != null && badId(op.removePage, PAGE_ID, "page id"))
        || (op.duplicatePage != null && (badId(op.duplicatePage, PAGE_ID, "page id") || badId(op.as?.id, PAGE_ID, "page id")))
        || (op.put && op.put.id != null && badId(op.put.id, OBJ_ID, "id"));
      if (idErr) return fail(idErr);
      if (op.put) {
        const o = { ...op.put, by: op.put.by && BY.has(op.put.by) ? op.put.by : by, at };
        if (!o.id) o.id = freshId(o.type);
        const bad = invalidObj(o); if (bad) return fail(bad);
        if (!pageExists(o.page)) return fail(`no canvas page ${o.page}`);
        materialise(o.page);
        next.set(objFile(o.id), fmt(o)); pagesTouched.add(o.page); idsTouched.add(o.id);
      } else if (op.set) {
        const id = op.set.id;
        let o = getObj(id);
        if (!o) { const m = /^(site-[a-z0-9-]+)--\d+x\d+$/.exec(id || ""); if (m && materialise(m[1])) o = getObj(id); }
        if (!o) return fail(`no object ${id}`);
        const n = { ...o, ...op.set, id: o.id, by, at };
        for (const [k, v] of Object.entries(op.set)) if (v === null) delete n[k];
        if (n.page !== o.page && !pageExists(n.page)) return fail(`no canvas page ${n.page}`);
        if (n.page !== o.page) materialise(n.page);
        const bad = invalidObj(n); if (bad) return fail(bad);
        next.set(objFile(id), fmt(n)); pagesTouched.add(o.page); pagesTouched.add(n.page); idsTouched.add(id);
      } else if (op.remove) {
        const id = op.remove;
        let o = getObj(id);
        if (!o) { const m = /^(site-[a-z0-9-]+)--\d+x\d+$/.exec(id || ""); if (m && materialise(m[1])) o = getObj(id); }
        if (!o) return fail(`no object ${id}`);
        next.set(objFile(id), null); pagesTouched.add(o.page); idsTouched.add(id);
        if (o.type === "free" && o.file) next.set(join(objectsDir, o.file), null);
        // a section lets its children go; an arrow tied to it lets go too
        for (const c of objsOf(o.page)) {
          let n = null;
          if (c.parent === id) { n = { ...c }; delete n.parent; }
          if (c.from?.id === id || c.to?.id === id) { n = n || { ...c }; if (n.from?.id === id) delete n.from; if (n.to?.id === id) delete n.to; }
          if (n) { next.set(objFile(c.id), fmt({ ...n, at })); idsTouched.add(c.id); }
        }
      } else if (op.page) {
        const p0 = getPage(op.page.id);
        const isDefault = defaults().some((x) => x.page.id === op.page.id);
        if (!p0 && isDefault) materialise(op.page.id);
        const base = getPage(op.page.id) || { id: op.page.id || freshPage(), name: "Page", order: pages().pages.length, site: null, created: at, by };
        if (base.removed) { delete base.removed; }
        const n = { ...base, ...op.page, id: base.id };
        if (!n.id.startsWith("site-")) n.site = n.site ?? null;
        if (n.id.startsWith("site-") && !isDefault && !p0) return fail(`a page's own id starts with p-: ${n.id}`);
        const bad = invalidPage(n); if (bad) return fail(bad);
        next.set(pageFile(n.id), fmt(n)); pagesTouched.add(n.id);
      } else if (op.removePage) {
        const pid = op.removePage;
        if (!pageExists(pid)) return fail(`no canvas page ${pid}`);
        for (const o of objsOf(pid)) { next.set(objFile(o.id), null); if (o.type === "free" && o.file) next.set(join(objectsDir, o.file), null); idsTouched.add(o.id); }
        // a default page is kept as removed, so it is not listed again by itself
        next.set(pageFile(pid), defaults().some((x) => x.page.id === pid) ? fmt({ id: pid, removed: true, site: defaults().find((x) => x.page.id === pid).page.site, at, by }) : null);
        pagesTouched.add(pid);
      } else if (op.duplicatePage) {
        const src = page(op.duplicatePage);
        if (!src) return fail(`no canvas page ${op.duplicatePage}`);
        const pid = op.as?.id || freshPage();
        if (!/^p-/.test(pid) || getPage(pid)) return fail(`a bad new page id ${pid}`);
        const all = pages().pages, i = all.findIndex((p) => p.id === src.page.id), after = all[i + 1];
        const order = after ? ((src.page.order ?? i) + (after.order ?? i + 1)) / 2 : (src.page.order ?? i) + 1;
        const np = { id: pid, name: String(op.as?.name || `${src.page.name} copy`).slice(0, 200), order, site: null, created: at, by, ...(src.page.view ? { view: src.page.view } : {}) };
        next.set(pageFile(pid), fmt(np)); pagesTouched.add(pid);
        const map = new Map();
        for (const o of src.objects) { let id; do id = freshId(o.type); while ([...map.values()].includes(id)); map.set(o.id, id); }
        for (const o of src.objects) {
          const n = { ...o, id: map.get(o.id), page: pid, by, at };
          if (n.parent) n.parent = map.get(n.parent) || undefined;
          if (n.from?.id) n.from = map.has(n.from.id) ? { ...n.from, id: map.get(n.from.id) } : undefined;
          if (n.to?.id) n.to = map.has(n.to.id) ? { ...n.to, id: map.get(n.to.id) } : undefined;
          if (n.type === "free" && n.file) { const t = readText(join(objectsDir, n.file)); n.file = `free/${n.id}.html`; next.set(join(objectsDir, n.file), t ?? ""); }
          next.set(objFile(n.id), fmt(JSON.parse(JSON.stringify(n)))); idsTouched.add(n.id);
        }
      } else return fail("an op is put, set, remove, page, removePage or duplicatePage");
    }
    const changed = [], written = [];
    for (const [rel, after] of next) {
      const before = readText(rel);
      if (before === after) continue;
      written.push({ file: rel, before, after });
      const base = made.has(rel) ? made.get(rel) : before;
      if (base !== after) changed.push({ file: rel, before: base, after });
    }
    for (const c of written) writeAtomic(c.file, c.after);
    return { ok: true, changed, written, made: [...made.keys()], pages: [...pagesTouched], ids: [...idsTouched] };
  }

  /** an image or a video placed on the canvas: kept in assets/ under a safe name */
  function asset(name, buf) {
    const ext = (extname(String(name)).toLowerCase().match(/^\.(png|jpe?g|gif|webp|avif|svg|mp4|webm|mov)$/) || [])[0];
    if (!ext) return { ok: false, error: "an image (png, jpg, gif, webp, avif, svg) or a video (mp4, webm, mov)" };
    if (buf.length > 10 * 1024 * 1024) return { ok: false, error: "10 MB at most" };
    const base = basename(String(name), extname(String(name))).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "asset";
    const file = `${base}-${randomBytes(3).toString("hex")}${ext}`;
    ensure(); writeFileSync(abs(join(assetsDir, file)), buf);
    return { ok: true, src: `assets/${file}`, file: join(assetsDir, file) };
  }
  /** a free object's page: its html, or its file's */
  function free(id) {
    if (!OBJ_ID.test(id || "")) return null;
    const t = readText(objFile(id)); if (!t) return null;
    let o; try { o = JSON.parse(t); } catch { return null; }
    if (o.type !== "free") return null;
    if (o.file) return readText(join(objectsDir, o.file));
    return o.html ?? "";
  }
  const assetPath = (file) => (/^[a-z0-9-]+\.[a-z0-9]+$/.test(file || "") ? abs(join(assetsDir, file)) : null);
  /** which canvas page a file of the folder belongs to (for the watcher), or null */
  const pageOfFile = (rel) => {
    const r = relative(dir, rel);
    if (r.startsWith("pages/")) return { page: basename(r, ".json"), id: null };
    if (r.startsWith("objects/free/")) return { page: null, id: basename(r, ".html") };
    if (r.startsWith("objects/")) { const id = basename(r, ".json"); let p = null; try { p = JSON.parse(readFileSync(abs(rel), "utf8")).page; } catch {} return { page: p, id }; }
    return null;
  };
  return { dir, pagesDir, objectsDir, assetsDir, ensure, defaults, pages, page, apply, asset, free, assetPath, pageOfFile, newId, writeAtomic, readText };
}
