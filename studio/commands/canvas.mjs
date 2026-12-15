// site-kit studio canvas …   the canvas document from the command line (CONTRACTS.md §10, §17): how an agent puts its
// own objects on Tim's canvas — a note, a frame of a page, a diagram of boxes and arrows, a free page of its own — and
// reads what is there. Through the site's running dev server when there is one (the open canvas shows it at once and
// the step goes into the studio's undo, marked as Claude's, so Tim's ⌘Z never takes it), else straight into the folder
// (the dev server's watcher sends it on when it starts). Every new object is placed where nothing is yet: beside the
// object --near names, else under everything on the page.
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, basename, dirname } from "node:path";
import { SLUG, settingsOf, ROUTE } from "../settings.mjs";
import { createCanvas, newId, GAP } from "../canvas/store.mjs";
import { studioUrls } from "../cli.mjs";

const USAGE = `site-kit ${SLUG} canvas pages                                 the canvas pages (the site's own, virtual until changed, and Tim's)
site-kit ${SLUG} canvas page new "<name>" [--after <page id>]  a page of one's own; prints its id
site-kit ${SLUG} canvas page rename <page id> "<name>"
site-kit ${SLUG} canvas page duplicate <page id> ["<name>"]   prints the copy's id
site-kit ${SLUG} canvas page remove <page id>
site-kit ${SLUG} canvas ls <page id> [--json]                  its objects: id, type, x, y, w, h, name
site-kit ${SLUG} canvas add <page id> <type> [--x --y --w --h] [--near <id> [--side right|below|left|above] [--gap 80]]
                 [--text "…"] [--html <file>|-] [--src <file>] [--name --fill --stroke --color --size …]   prints the id
    types: note, text, rect, ellipse, polygon, star (--sides), section, image, video, free (a page of your own: --html),
           element (--html, --page). A note shows its text; a rect's --name is its layer name, not drawn (as in Figma)
site-kit ${SLUG} canvas frame <page id> <site page> [--w 1440 --h 900 | --preset 390x844] [--draft <id>] [--near …]
site-kit ${SLUG} canvas arrow <page id> --from <id> --to <id> [--label "…"] [--head end|both|none]
site-kit ${SLUG} canvas note <page id> "<text>" [--near <id> --side below]
site-kit ${SLUG} canvas set <id> field=value …                 a value that reads as JSON is JSON (w=400, hidden=true)
site-kit ${SLUG} canvas rm <id> …
site-kit ${SLUG} canvas shot <page id> [--out <file.png>] [--w 1600 --h 1000]   a picture of the page as the studio draws it,
                 fitted, without panels (needs the studio running); prints the file (default .site-kit/${SLUG}/shots/)
  --comment <id> on add, note, frame: made for that comment (it says so, and sits by the comment's pin on the canvas)
  options: --url <dev server> (else the running studio of this site (the address it recorded, or 5173–5182), else the folder; \`pages\` says which),
           --by Claude|Tim (default Claude), --json
  colours: text and arrows #e8e8ea, rect fill #d9d9d9, notes yellow (--color for another), on the canvas's dark ground`;

const VALUED = ["x", "y", "w", "h", "near", "side", "gap", "text", "html", "src", "name", "fill", "stroke", "color", "size", "weight", "after", "preset", "draft", "from", "to", "label", "head", "url", "by", "page", "z", "parent", "strokeWidth", "sides", "comment", "out", "dpr"];

export function parseArgs(args) {
  const pos = [], flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) { const k = a.slice(2); if (VALUED.includes(k)) { flags[k] = args[i + 1]; i++; } else flags[k] = true; }
    else pos.push(a);
  }
  return { pos, flags };
}

// ── where a new object goes: never over what is already on the page ──
const overlaps = (a, b, pad = 0) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
const boxes = (objs) => objs.filter((o) => o.type !== "arrow" && o.type !== "line" && !o.parent && Number.isFinite(o.w) && Number.isFinite(o.h));

/** beside `target` on `side`, moved along that side until it overlaps nothing (CONTRACTS.md §17 --near) */
export function placeNear(objs, target, { w, h }, { side = "right", gap = 80 } = {}) {
  const others = boxes(objs).filter((o) => o.id !== target.id);
  let x, y;
  if (side === "right") { x = target.x + target.w + gap; y = target.y; }
  else if (side === "left") { x = target.x - gap - w; y = target.y; }
  else if (side === "above") { x = target.x; y = target.y - gap - h; }
  else { x = target.x; y = target.y + target.h + gap; }
  const along = side === "right" || side === "left" ? "y" : "x";
  for (let i = 0; i < 500; i++) {
    const hit = others.find((o) => overlaps({ x, y, w, h }, o, gap / 2));
    if (!hit) break;
    if (along === "y") y = hit.y + hit.h + gap; else x = hit.x + hit.w + gap;
  }
  return { x: Math.round(x), y: Math.round(y) };
}

/** under everything on the page, at its left edge (an empty page: the origin) */
export function placeFree(objs, { w, h }, { gap = 160 } = {}) {
  const b = boxes(objs);
  if (!b.length) return { x: 0, y: 0 };
  return { x: Math.round(Math.min(...b.map((o) => o.x))), y: Math.round(Math.max(...b.map((o) => o.y + o.h)) + gap) };
}

/** the two points of an arrow between two objects: from the side of `a` that faces `b` to the side of `b` facing `a` */
export function arrowPoints(a, b) {
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 }, cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const dx = cb.x - ca.x, dy = cb.y - ca.y;
  if (Math.abs(dx) * (a.h + b.h) >= Math.abs(dy) * (a.w + b.w)) {
    const s = Math.sign(dx) || 1;
    return { points: [[s > 0 ? a.x + a.w : a.x, ca.y], [s > 0 ? b.x : b.x + b.w, cb.y]], from: s > 0 ? "right" : "left", to: s > 0 ? "left" : "right" };
  }
  const s = Math.sign(dy) || 1;
  return { points: [[ca.x, s > 0 ? a.y + a.h : a.y], [cb.x, s > 0 ? b.y : b.y + b.h]], from: s > 0 ? "bottom" : "top", to: s > 0 ? "top" : "bottom" };
}

const SIZE = { note: [240, 160], text: [360, 40], rect: [200, 120], ellipse: [160, 160], polygon: [160, 160], star: [160, 160], section: [960, 640], image: [480, 320], video: [640, 360], free: [640, 420], element: [600, 240] };
const json = (v) => { try { return JSON.parse(v); } catch { return v; } };
const read = (f) => (f === "-" ? readFileSync(0, "utf8") : readFileSync(resolve(f), "utf8"));

/** a running dev server of this site (its studio answers and names this root), or null */
export async function serverOf(S, url) {
  const urls = url ? [url] : (process.env.SITE_KIT_STUDIO_URL ? [process.env.SITE_KIT_STUDIO_URL] : studioUrls(S.root));
  for (const u0 of urls) {
    const u = u0.replace(/\/?$/, "/");
    try {
      const r = await fetch(new URL(ROUTE + "api/state", u), { signal: AbortSignal.timeout(1200) });
      if (!r.ok) continue;
      const st = await r.json();
      if (url || !st.root || resolve(st.root) === resolve(S.root)) return u;   // another site's studio is not ours
    } catch {}
  }
  return null;
}

/** the canvas, through the server or the folder: { pages, page, apply, asset } */
async function canvasOf(S, flags) {
  const by = flags.by || "Claude";
  const url = await serverOf(S, flags.url);
  if (url) {
    const api = async (path, body) => {
      const r = await fetch(new URL(ROUTE + "api/" + path, url), body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = { error: t }; }
      if (!r.ok) return { ok: false, ...j, error: j.error || `${r.status}` };
      return { ok: true, ...j };
    };
    return {
      where: url,
      pages: async () => (await api("canvas")).pages || [],
      page: async (id) => { const r = await api("canvas/page?id=" + encodeURIComponent(id)); return r.ok ? r : null; },
      apply: (ops, label) => api("canvas/ops", { ops, label, by }),
      asset: async (file) => api("canvas/asset", { name: basename(file), data: readFileSync(file).toString("base64") }),
      shot: async (id, o) => {
        const r = await fetch(new URL(ROUTE + `api/canvas/shot?page=${encodeURIComponent(id)}&w=${o.w}&h=${o.h}&dpr=${o.dpr}`, url), { signal: AbortSignal.timeout(120000) });
        if (!r.ok) { let e = `${r.status}`; try { e = (await r.json()).error || e; } catch {} return { ok: false, error: e }; }
        return { ok: true, png: Buffer.from(await r.arrayBuffer()) };
      },
    };
  }
  const c = createCanvas(S);
  c.ensure();
  return {
    where: null,
    pages: async () => c.pages().pages,
    page: async (id) => c.page(id),
    apply: async (ops) => c.apply(ops, { by }),
    asset: async (file) => { const r = c.asset(basename(file), readFileSync(file)); return r.ok ? { ok: true, src: r.src } : r; },
    shot: async () => ({ ok: false, error: `a picture needs the studio running (npm run studio, or --url <its address>)` }),
  };
}

const say = (flags, obj, text) => console.log(flags.json ? JSON.stringify(obj) : text);

export async function run(sub, args, cfg) {
  if (args.includes("--help") || !args.length) { console.log(USAGE); return args.length ? 0 : 2; }
  const S = settingsOf(cfg);
  const { pos, flags } = parseArgs(args);
  const [verb, ...rest] = pos;
  const cv = await canvasOf(S, flags);
  const fail = (m) => { console.error(`${SLUG} canvas ${verb}: ${m}`); return 1; };
  const done = (r, label, print) => { if (!r.ok) return fail(r.error || "refused"); print(); return 0; };
  const objectsOf = async (pid) => { const p = await cv.page(pid); if (!p) throw new Error(`no canvas page ${pid} (see: site-kit ${SLUG} canvas pages)`); return p.objects; };
  const num = (k, d) => (flags[k] != null && flags[k] !== true && Number.isFinite(+flags[k]) ? +flags[k] : d);

  // --comment: the comment it answers; on the canvas its pin is the place to be beside (CONTRACTS.md §16)
  let comment = null;
  if (flags.comment) {
    try { comment = JSON.parse(readFileSync(resolve(S.root, S.comments, `${flags.comment}.json`), "utf8")); }
    catch { return fail(`no comment ${flags.comment} (see: site-kit ${SLUG} comments --open --claude)`); }
  }
  /** a new object's place and size: --x/--y, else beside --near, else by its comment's pin, else under everything */
  const placed = async (pid, type, w, h) => {
    const objs = await objectsOf(pid);
    if (flags.x != null || flags.y != null) return { x: num("x", 0), y: num("y", 0), w, h };
    const wh = comment?.where;
    if (!flags.near && wh) {
      const pin = wh.canvas === pid && Number.isFinite(wh.x) ? { id: "pin", x: wh.x, y: wh.y, w: 24, h: 24 }
        : wh.object ? objs.find((o) => o.id === wh.object) : null;
      if (pin) return { ...placeNear(objs, pin, { w, h }, { side: flags.side || "right", gap: num("gap", 40) }), w, h };
    }
    if (flags.near) {
      const t = objs.find((o) => o.id === flags.near);
      if (!t) throw new Error(`no object ${flags.near} on ${pid}`);
      return { ...placeNear(objs, t, { w, h }, { side: flags.side || "right", gap: num("gap", 80) }), w, h };
    }
    return { ...placeFree(objs, { w, h }), w, h };
  };
  const zTop = async (pid) => Math.max(0, ...(await objectsOf(pid)).map((o) => o.z ?? 0)) + 1;

  try {
    if (verb === "pages") {
      const list = await cv.pages();
      if (flags.json) { console.log(JSON.stringify(list, null, 2)); return 0; }
      for (const p of list) console.log(`${p.id.padEnd(22)} ${String(p.count ?? "").padStart(3)} objects  ${p.name}${p.site != null ? `  /${p.site}` : ""}${p.virtual ? "  (the site's page, not changed yet)" : p.site != null ? "  (the site's page)" : ""}${p.missing ? `  — ${p.missing}` : ""}`);
      console.log(cv.where ? `(through the studio at ${cv.where})` : `(no dev server of this site is running: read from ${S.canvas}/)`);
      return 0;
    }

    if (verb === "page") {
      const [what, id, name] = rest;
      if (what === "new") {
        const title = id; if (!title) return fail(`page new "<name>"`);
        const list = await cv.pages(), i = flags.after ? list.findIndex((p) => p.id === flags.after) : -1;
        if (flags.after && i < 0) return fail(`no canvas page ${flags.after}`);
        const order = i >= 0 ? (list[i + 1] ? ((list[i].order ?? i) + (list[i + 1].order ?? i + 1)) / 2 : (list[i].order ?? i) + 1) : Math.max(-1, ...list.map((p) => p.order ?? 0)) + 1;
        const pid = newId("page");
        const r = await cv.apply([{ page: { id: pid, name: title, order, site: null, created: new Date().toISOString(), by: flags.by || "Claude" } }], `New page ${title}`);
        return done(r, "", () => say(flags, { id: pid }, pid));
      }
      if (what === "rename") { if (!id || !name) return fail(`page rename <page id> "<name>"`); const r = await cv.apply([{ page: { id, name } }], `Rename page ${name}`); return done(r, "", () => say(flags, { id }, `${id} is «${name}»`)); }
      if (what === "duplicate") {
        if (!id) return fail("page duplicate <page id>");
        const pid = newId("page");
        const r = await cv.apply([{ duplicatePage: id, as: { id: pid, ...(name ? { name } : {}) } }], `Duplicate page`);
        return done(r, "", () => say(flags, { id: pid }, pid));
      }
      if (what === "remove") { if (!id) return fail("page remove <page id>"); const r = await cv.apply([{ removePage: id }], `Remove page`); return done(r, "", () => say(flags, { id }, `removed ${id}`)); }
      return fail(`page new | rename | duplicate | remove`);
    }

    if (verb === "ls") {
      const [pid] = rest; if (!pid) return fail("ls <page id>");
      const objs = await objectsOf(pid);
      if (flags.json) { console.log(JSON.stringify(objs, null, 2)); return 0; }
      for (const o of objs) console.log(`${o.id.padEnd(30)} ${o.type.padEnd(8)} ${[o.x, o.y, o.w, o.h].map((v) => String(Math.round(v ?? 0)).padStart(6)).join("")}  ${o.name || o.text?.slice(0, 40).replace(/\s+/g, " ") || o.src?.page || o.src?.draft || o.src?.set || ""}${o.by && o.by !== "studio" ? `  · ${o.by}` : ""}`);
      if (!objs.length) console.log("(no objects)");
      return 0;
    }

    if (verb === "add" || verb === "note") {
      const pid = rest[0];
      const type = verb === "note" ? "note" : rest[1];
      if (!pid || !type) return fail(verb === "note" ? `note <page id> "<text>"` : "add <page id> <type>");
      if (!SIZE[type]) return fail(`a type of: ${Object.keys(SIZE).join(", ")} (frames: canvas frame; arrows: canvas arrow)`);
      const text = verb === "note" ? rest[1] : flags.text;
      const [w0, h0] = SIZE[type];
      const box = await placed(pid, type, num("w", w0), num("h", h0));
      const o = { id: newId(type), page: pid, type, ...box, z: await zTop(pid) };
      if (flags.name) o.name = flags.name;
      if (flags.parent) o.parent = flags.parent;
      if (comment) o.comment = comment.id;
      if (type === "note") { o.text = text || ""; if (flags.color) o.color = flags.color; }
      if (type === "text") Object.assign(o, { text: text || "", size: num("size", 24), weight: num("weight", 400), color: flags.color || "#e8e8ea" });
      if (["rect", "ellipse", "polygon", "star"].includes(type)) Object.assign(o, { fill: flags.fill || "#d9d9d9", stroke: flags.stroke || "none", strokeWidth: num("strokeWidth", 1) }, type === "polygon" || type === "star" ? { sides: num("sides", type === "star" ? 5 : 6) } : {});
      if (type === "section" && flags.fill) o.fill = flags.fill;
      if (type === "image" || type === "video") {
        if (!flags.src) return fail(`${type} needs --src <file> (or a path of the site)`);
        if (existsSync(resolve(flags.src))) { const a = await cv.asset(resolve(flags.src)); if (!a.ok) return fail(a.error); o.src = a.src; }
        else o.src = flags.src;
      }
      if (type === "free") { if (!flags.html) return fail("free needs --html <file> or --html - (stdin): a page of your own, run sandboxed"); o.html = read(flags.html); if (flags.name) o.title = flags.name; }
      if (type === "element") { if (!flags.html) return fail("element needs --html <file>|- and --page <site page>"); o.src = { page: flags.page ?? "", anchor: null, html: read(flags.html) }; }
      const r = await cv.apply([{ put: o }], `${type === "note" ? "Note" : "Add " + type}${o.name ? " " + o.name : ""}`);
      return done(r, "", () => say(flags, { id: o.id, ...box }, o.id));
    }

    if (verb === "frame") {
      const [pid, sitePage] = rest;
      if (!pid || (sitePage == null && !flags.draft)) return fail("frame <page id> <site page> [--preset 390x844]");
      const pre = /^(\d+)x(\d+)$/.exec(flags.preset || "");
      const w = pre ? +pre[1] : num("w", 1440), h = pre ? +pre[2] : num("h", 900);
      const path = sitePage === "/" || sitePage === "home" ? "" : String(sitePage ?? "").replace(/^\/+/, "");
      if (!flags.draft && !S.pages.some((p) => p.path === path.replace(/\?.*$/, ""))) return fail(`the site has no page «${sitePage}» (its pages: ${S.pages.map((p) => p.path || "/").join(", ")})`);
      const box = await placed(pid, "frame", w, h);
      const o = { id: newId("frame"), page: pid, type: "frame", ...box, z: 0, src: flags.draft ? { draft: flags.draft } : { page: path.replace(/\?.*$/, "") }, preset: `${w}x${h}` };
      if (/\?/.test(path)) o.path = path;
      if (flags.name) o.name = flags.name;
      if (comment) o.comment = comment.id;
      const r = await cv.apply([{ put: o }], `Frame ${sitePage ?? flags.draft} ${w}×${h}`);
      return done(r, "", () => say(flags, { id: o.id, ...box }, o.id));
    }

    if (verb === "arrow") {
      const [pid] = rest;
      if (!pid || !flags.from || !flags.to) return fail("arrow <page id> --from <id> --to <id>");
      const objs = await objectsOf(pid);
      const a = objs.find((o) => o.id === flags.from), b = objs.find((o) => o.id === flags.to);
      if (!a || !b) return fail(`no object ${!a ? flags.from : flags.to} on ${pid}`);
      const p = arrowPoints(a, b);
      const xs = p.points.map((q) => q[0]), ys = p.points.map((q) => q[1]);
      const o = { id: newId("arrow"), page: pid, type: "arrow", x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), z: await zTop(pid),
        points: p.points, stroke: flags.stroke || "#e8e8ea", strokeWidth: num("strokeWidth", 2), head: flags.head || "end", from: { id: a.id, side: p.from }, to: { id: b.id, side: p.to } };
      if (flags.label) o.label = String(flags.label);
      const r = await cv.apply([{ put: o }], `Arrow`);
      return done(r, "", () => say(flags, { id: o.id }, o.id));
    }

    if (verb === "set") {
      const [id, ...pairs] = rest;
      if (!id || !pairs.length) return fail("set <id> field=value …");
      const fields = {};
      for (const p of pairs) { const i = p.indexOf("="); if (i < 1) return fail(`field=value, not «${p}»`); fields[p.slice(0, i)] = json(p.slice(i + 1)); }
      if ("id" in fields) return fail("an object's id stays");
      const r = await cv.apply([{ set: { id, ...fields } }], `Change ${Object.keys(fields).join(", ")}`);
      return done(r, "", () => say(flags, { id }, `${id}: ${Object.keys(fields).join(", ")}`));
    }

    if (verb === "shot") {
      const [pid] = rest;
      if (!pid) return fail("shot <page id> [--out <file.png>]");
      await objectsOf(pid);
      const r = await cv.shot(pid, { w: num("w", 1600), h: num("h", 1000), dpr: num("dpr", 2) });
      if (!r.ok) return fail(r.error);
      const out = resolve(flags.out && flags.out !== true ? flags.out : resolve(S.root, ".site-kit", SLUG, "shots", `${pid}.png`));
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, r.png);
      return done({ ok: true }, "", () => say(flags, { file: out, bytes: r.png.length }, out));
    }
    if (verb === "rm") {
      if (!rest.length) return fail("rm <id> …");
      const r = await cv.apply(rest.map((id) => ({ remove: id })), `Remove ${rest.length} object${rest.length === 1 ? "" : "s"}`);
      return done(r, "", () => say(flags, { ids: rest }, `removed ${rest.join(", ")}`));
    }
  } catch (e) { return fail(e.message); }

  console.error(USAGE);
  return 2;
}

export { GAP };
