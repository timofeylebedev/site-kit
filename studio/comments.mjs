// Comments on the canvas: one JSON file per comment in the studio's own folder (the adapter's studio.comments, default
// design/studio/comments/<id>.json, which git never tracks; the format is CONTRACTS.md §7 and §16), so a person, the
// studio and an agent all read and write the same thing. The studio's server and the CLI write them only through this module.
//
//   { id, created, updated, by, page, anchor: Anchor | null, point: { x, y, dx?, dy? } | null, frame: { w, h } | null,
//     where?: { canvas, x, y } | { object, dx, dy }, context?: { frame, page, path, w, h, mode, scroll, state?, zoom },
//     forClaude, status: "open" | "resolved" | "done", kind?, request?, ops?, thread: [{ id, at, by, text, ops? }] }
//
// The point is where the comment was pinned, in the page's own coordinates (scrolled to the top) in the frame it was
// made in; dx, dy is the same point from the top left of its element's box, so the pin sits on the element where it
// was clicked, in every frame, and the page's point keeps it in place when the element is gone.
//
// Ids are readable and ASCII: c-<yyyymmdd>-<hhmm>-<first words> (a Russian text is transliterated), unique in the
// folder. Every write goes to a temporary file in the same folder, then is renamed (or, for a new comment, linked, so
// two writers can never take the same id) into place: the dev server's watcher never sees half a file, and the
// temporary name does not end in .json, so it is neither listed nor sent to the page.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync, linkSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { latin, slugOf } from "./request.mjs";

export const STATUSES = ["open", "resolved", "done"];
export const ID = /^c-\d{8}-\d{4}-[a-z0-9]+(-[a-z0-9]+)*$/;
const OP = /^o-[A-Za-z0-9_-]{1,60}$/;
const PEOPLE = /^[\p{L}\p{N} ._-]{1,40}$/u;

export class CommentError extends Error {
  constructor(message, code = 400) { super(message); this.code = code; }
}

const pad = (n) => String(n).padStart(2, "0");
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : null);
const num = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);

/** the words of an id: the text's first five words, transliterated, at most 32 characters */
export function wordsOf(text) {
  const words = latin(text).replace(/[^a-z0-9]+/gi, " ").trim().split(/\s+/).filter(Boolean).slice(0, 5);
  if (!words.length) return "comment";
  let out = words[0].slice(0, 32);                                         // whole words only, unless the first is too long
  for (const w of words.slice(1)) { if (out.length + 1 + w.length > 32) break; out += "-" + w; }
  return slugOf(out);
}

/** c-<yyyymmdd>-<hhmm>-<words>, in local time (as the requests' folders are) */
export function idOf(text, date = new Date()) {
  return `c-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}-${wordsOf(text)}`;
}

/** a page as people and agents type it ("", "/", "home", "catalog", "/catalog/") → its path in checks.pages */
export function pageOf(S, page) {
  if (page == null) throw new CommentError("a comment needs a page");
  const p = String(page).trim();
  if (/^draft:[a-z0-9][a-z0-9-]{0,60}$/.test(p)) return p;                 // a draft, an option or a new page (§7)
  if (/^(canvas|set):[\w.@-]{1,120}$/.test(p)) return p;                   // a spot on a canvas page, a component set (§16)
  const bare = p.replace(/^\/+/, "").replace(/\/+$/, "");
  const path = bare === "" || bare === "home" ? "" : bare + "/";
  const pages = S.pages || [];
  const hit = pages.find((x) => x.path === path) || pages.find((x) => (x.title || "").toLowerCase() === p.toLowerCase());
  if (!hit && pages.length) throw new CommentError(`no page «${p}»: ${pages.map((x) => x.path || "/").join(", ")} (or draft:<id>)`);
  return hit ? hit.path : path;
}

/** an anchor (CONTRACTS.md §2) as it is stored: its known fields, each of its kind and size; anything else dropped */
export function cleanAnchor(a, page) {
  if (!a || typeof a !== "object") return null;
  const out = { page: typeof a.page === "string" ? a.page.slice(0, 200) : page };
  out.k = str(a.k, 400);
  out.src = str(a.src, 300);
  out.items = Array.isArray(a.items) ? a.items.slice(0, 8).filter((i) => i && typeof i === "object").map((i) => ({ ptr: str(i.ptr, 300), ik: str(i.ik, 200) })) : [];
  out.n = Number.isInteger(a.n) && a.n >= 0 ? a.n : 0;
  out.p = str(a.p, 100);
  out.path = str(a.path, 1000);
  out.tag = str(a.tag, 40);
  out.classes = Array.isArray(a.classes) ? a.classes.filter((c) => typeof c === "string").slice(0, 20).map((c) => c.slice(0, 100)) : [];
  out.text = str(a.text, 200);
  if (!out.k && !out.path && !out.p && !out.tag) throw new CommentError("an anchor needs at least one of k, p, path or tag");
  return out;
}

const cleanPoint = (p) => {
  if (!p || num(p.x) == null || num(p.y) == null) return null;
  const out = { x: num(p.x), y: num(p.y) };
  if (num(p.dx) != null && num(p.dy) != null) { out.dx = num(p.dx); out.dy = num(p.dy); }
  return out;
};
/** where a comment sits off a page (CONTRACTS.md §16): a spot on a canvas page, or a point on an object of it */
const OBJ = /^[\w:.@-]{1,120}$/;
export const cleanWhere = (w) => {
  if (!w || typeof w !== "object") return null;
  if (typeof w.canvas === "string" && OBJ.test(w.canvas) && num(w.x) != null && num(w.y) != null) return { canvas: w.canvas, x: num(w.x), y: num(w.y) };
  if (typeof w.object === "string" && OBJ.test(w.object) && num(w.dx) != null && num(w.dy) != null) return { object: w.object, dx: num(w.dx), dy: num(w.dy) };
  throw new CommentError("where is { canvas, x, y } or { object, dx, dy }");
};
/** what the person saw when they wrote it (comment 37): the frame, its page and address, its size, the mode, the
 *  scroll, a held state, the zoom; an agent reads it with `comments <id>` and sees it with `shoot --comment <id>` */
export const cleanContext = (x, page) => {
  if (!x || typeof x !== "object") return null;
  const out = {};
  if (typeof x.frame === "string" && OBJ.test(x.frame)) out.frame = x.frame;
  if (typeof x.page === "string") out.page = x.page.slice(0, 200);
  if (typeof x.path === "string") out.path = x.path.slice(0, 400);
  if (num(x.w) > 0 && num(x.h) > 0) { out.w = Math.round(x.w); out.h = Math.round(x.h); }
  if (x.mode === "edit" || x.mode === "live") out.mode = x.mode;
  if (x.scroll && num(x.scroll.x) != null && num(x.scroll.y) != null) out.scroll = { x: Math.round(x.scroll.x), y: Math.round(x.scroll.y) };
  if (x.state && typeof x.state.state === "string" && /^[\w:.[\]="~ -]{1,60}$/.test(x.state.state)) {
    let anchor = null; try { anchor = cleanAnchor(x.state.anchor, page); } catch {}
    if (anchor) out.state = { anchor, state: x.state.state.replace(/^:/, "") };
  }
  if (num(x.zoom) > 0) out.zoom = Math.round(x.zoom * 1000) / 1000;
  return Object.keys(out).length ? out : null;
};
const cleanOps = (ops) => {
  if (ops == null) return undefined;
  const list = (Array.isArray(ops) ? ops : String(ops).split(",")).map((o) => String(o).trim()).filter(Boolean);
  const bad = list.find((o) => !OP.test(o));
  if (bad) throw new CommentError(`«${bad}» is not a prototype op's id (o-…)`);
  return list.length ? [...new Set(list)] : undefined;
};
const cleanBy = (by, fallback) => {
  const b = by == null || by === "" ? fallback : String(by).trim();
  if (!PEOPLE.test(b)) throw new CommentError(`«${b}» is not a name (letters, digits, spaces, at most 40)`);
  return b;
};
const cleanText = (text) => {
  const t = typeof text === "string" ? text.trim() : "";
  if (!t) throw new CommentError("a comment needs some text");
  if (t.length > 20000) throw new CommentError("a comment's text is at most 20 000 characters");
  return t;
};

/** the element a comment is on, in words: «hero › link «Контакты»», «card (slug=keniya…)», a CSS path, or the spot */
export function placeOf(c) {
  const a = c.anchor;
  if (!a && c.where?.object) return `on ${c.where.object}`;
  if (!a && c.where?.canvas) return `a spot on the canvas at ${Math.round(c.where.x)}, ${Math.round(c.where.y)}`;
  if (!a) return c.point ? `a spot at ${Math.round(c.point.x)}, ${Math.round(c.point.y)}${c.frame ? ` (${c.frame.w}×${c.frame.h})` : ""}` : "the page";
  const cls = a.classes || [];
  // a BEM name: the block, then the element without its block («hero__link» → «hero › link»), modifiers left out
  const main = cls.find((x) => x.includes("__")) || cls.find((x) => !x.includes("--")) || null;
  let name = main ? main.replace("__", " › ").replace(/--.*/, "") : a.tag || null;
  if (!name && a.path) name = a.path;
  const text = a.text ? ` «${a.text.replace(/\s+/g, " ").trim().slice(0, 40)}»` : "";
  const item = a.items?.length ? ` (${a.items.at(-1).ik || a.items.at(-1).ptr})` : "";
  const by = !a.k && a.path && name !== a.path ? ` [${a.path}]` : "";
  return `${name || "an element"}${text}${item}${by}`;
}

export function commentsStore(S, { now = () => new Date() } = {}) {
  const dir = resolve(S.root, S.comments || "design/studio/comments");
  const rel = S.comments || "design/studio/comments";
  const fileOf = (id) => {
    if (typeof id !== "string" || !ID.test(id)) throw new CommentError(`«${id}» is not a comment's id (c-<yyyymmdd>-<hhmm>-<words>)`);
    return join(dir, id + ".json");
  };
  const text = (c) => JSON.stringify(c, null, 2) + "\n";
  const write = (file, body, { fresh = false } = {}) => {
    mkdirSync(dir, { recursive: true });
    const tmp = join(dir, `.${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.tmp`);
    writeFileSync(tmp, body);
    try {
      if (!fresh) return renameSync(tmp, file);
      // linking fails when the file is there: an id is never taken twice, whoever writes at the same moment
      try { linkSync(tmp, file); }
      catch (e) {
        if (e.code === "EEXIST") throw e;
        if (existsSync(file)) { const x = new Error("exists"); x.code = "EEXIST"; throw x; }   // a disk without hard links
        renameSync(tmp, file);
      }
    } finally { rmSync(tmp, { force: true }); }
  };
  const read = (id) => {
    const file = fileOf(id);
    if (!existsSync(file)) return null;
    try { return JSON.parse(readFileSync(file, "utf8")); }
    catch (e) { throw new CommentError(`${rel}/${id}.json is not valid JSON (${e.message})`, 500); }
  };
  // a comment made by «Send to Claude» and its request folder point at each other, and share one status: the
  // comment is the truth (agents answer there), request.json follows it so the older guide's readers see the same
  const requestFile = (c, f) => (c.request ? resolve(S.root, c.request, f) : null);
  const touchRequest = (c, change) => {
    const f = requestFile(c, "request.json");
    if (!f || !existsSync(f)) return;
    try { const r = JSON.parse(readFileSync(f, "utf8")); change(r); writeFileSync(f, JSON.stringify(r, null, 2) + "\n"); } catch {}
  };
  const must = (id) => { const c = read(id); if (!c) throw new CommentError(`no comment ${id} in ${rel}/`, 404); return c; };
  const save = (c) => { c.updated = now().toISOString(); write(fileOf(c.id), text(c)); return c; };
  const entry = (c, { by, text: t, ops }) => {
    const n = c.thread.reduce((m, e) => Math.max(m, +String(e.id || "").replace(/^e-/, "") || 0), 0) + 1;
    const e = { id: `e-${n}`, at: now().toISOString(), by, text: t };
    if (ops) e.ops = ops;
    return e;
  };

  /** every comment, oldest first, and the files that could not be read (an editor's half-saved file) */
  function scan() {
    const comments = [], broken = [];
    if (!existsSync(dir)) return { comments, broken };
    for (const f of readdirSync(dir).sort()) {
      if (!f.endsWith(".json") || !ID.test(f.slice(0, -5))) continue;
      try {
        const c = JSON.parse(readFileSync(join(dir, f), "utf8"));
        if (!c || typeof c !== "object" || !Array.isArray(c.thread)) throw new Error("not a comment (no thread)");
        comments.push(c);
      } catch (e) { broken.push({ file: `${rel}/${f}`, error: e.message }); }
    }
    comments.sort((a, b) => String(a.created).localeCompare(String(b.created)) || a.id.localeCompare(b.id));
    return { comments, broken };
  }

  return {
    dir, rel, scan,
    fileOf: (id) => `${rel}/${fileOf(id).slice(dir.length + 1)}`,

    /** { open: only open ones, claude: only the ones for Claude, page: only on that page } */
    list({ open = false, claude = false, page = null } = {}) {
      return scan().comments.filter((c) => (!open || c.status === "open") && (!claude || c.forClaude) && (page == null || c.page === page));
    },

    get: (id) => read(id),

    create({ page, anchor = null, point = null, frame = null, where = null, context = null, text: t, by, forClaude = false, kind, ops, request } = {}) {
      const body = cleanText(t);
      const p = pageOf(S, page);
      const date = now();
      const c = {
        id: null, created: date.toISOString(), updated: date.toISOString(),
        by: cleanBy(by, "Tim"), page: p,
        anchor: cleanAnchor(anchor, p),
        point: cleanPoint(point),
        frame: frame && frame.w > 0 && frame.h > 0 ? { w: Math.round(frame.w), h: Math.round(frame.h) } : null,
        forClaude: !!forClaude, status: "open",
      };
      const wh = cleanWhere(where); if (wh) c.where = wh;
      const cx = cleanContext(context, p); if (cx) c.context = cx;
      if (kind != null) { if (!/^[a-z][a-z-]{0,30}$/.test(kind)) throw new CommentError(`«${kind}» is not a comment's kind`); c.kind = kind; }
      // the request folder is only ever the one writeRequest wrote (the route passes it), never a path from outside
      if (request != null) { if (!/^[\w./-]{1,200}$/.test(request) || request.includes("..")) throw new CommentError("not a request folder"); c.request = request; }
      const o = cleanOps(ops); if (o) c.ops = o;
      c.thread = [];
      c.thread.push(entry(c, { by: c.by, text: body }));
      const base = idOf(body, date);
      for (let n = 1; ; n++) {
        c.id = n === 1 ? base : `${base}-${n}`;
        try { write(fileOf(c.id), text(c), { fresh: true }); break; }
        catch (e) { if (e.code !== "EEXIST" || n > 500) throw e; }
      }
      if (c.request) {
        touchRequest(c, (r) => { r.comment = c.id; });
        const md = requestFile(c, "request.md");
        if (md && existsSync(md)) try {
          writeFileSync(md, readFileSync(md, "utf8") + `\n## Answering\n\nThis request is the comment \`${c.id}\` (\`${rel}/${c.id}.json\`). Answer there and mark it done when the change is checked:\n\n\`\`\`bash\nnpx site-kit studio reply ${c.id} "<what you did>" --ops <op ids>\nnpx site-kit studio done ${c.id}\n\`\`\`\n`);
        } catch {}
      }
      return c;
    },

    /** an answer in the thread. A person's answer to a comment that is resolved or done opens it again: they are
     *  saying it is not finished, and an agent looking for open comments must find it */
    reply(id, { by, text: t, ops } = {}) {
      const c = must(id);
      const who = cleanBy(by, "Tim");
      const e = entry(c, { by: who, text: cleanText(t), ops: cleanOps(ops) });
      c.thread.push(e);
      if (e.ops) c.ops = [...new Set([...(c.ops || []), ...e.ops])];
      if (who !== "Claude" && c.status !== "open") { c.status = "open"; touchRequest(c, (r) => { r.status = "open"; }); }
      return save(c);
    },

    /** what the page may change on a comment besides its thread: for Claude or not, and its anchor (a CSS path the
     *  studio found the element by becomes the element's full anchor) */
    update(id, { forClaude, anchor, point, where } = {}) {
      const c = must(id);
      if (where !== undefined) { const w = cleanWhere(where); if (w) c.where = w; else delete c.where; }
      if (forClaude != null) c.forClaude = !!forClaude;
      if (anchor !== undefined) c.anchor = cleanAnchor(anchor, c.page);
      if (point !== undefined) c.point = cleanPoint(point);
      return save(c);
    },

    status(id, status) {
      if (!STATUSES.includes(status)) throw new CommentError(`a comment's status is ${STATUSES.join(", ")}`);
      const c = must(id);
      c.status = status;
      save(c);
      touchRequest(c, (r) => { r.status = status; });
      return c;
    },
  };
}
