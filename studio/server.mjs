// The studio's server: the API the page talks to, mounted on the site's own Vite dev server by studio/vite.js. Every
// endpoint takes names and numbers, never a path or a command. Edits are prototype ops (design/prototype/, routes/
// proto.mjs); the scale and the colours file are written only by «Make it real» (routes/real.mjs, through ctx.commit),
// and the boards, comments and requests in their own folders.
//
//   GET  api/state                 the site, its pages and screens, the scale, the colours, the boards, undo/redo
//   POST api/undo, api/redo                                    the tool's own edits, across files
//   the routes in routes/*.mjs                                 the prototype, comments, drafts, components, make it real
//   POST api/where    { rules: [{ selector, at }] }            where each CSS rule is written (file, line)
//   POST api/template { classes, tag, id }                     where the markup is written (candidates)
//   GET  api/boards, POST api/board { id, board }              the boards (design/boards/*.json)
//   POST api/request  { note, selection, board }               «Send to Claude»: a request folder with pictures
//   GET  api/snap?page=&w=&h=                                  a picture of a frame (sleeping frames)
//   GET  api/events                                            server-sent events: files changed, builds done
//
// When the tokens build refuses a commit, the file goes back to what it was and the build's message is returned, so the
// dev server is never left with a scale its own build rejects.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, rmSync } from "node:fs";
import { resolve, join, relative, extname } from "node:path";
import { spawn } from "node:child_process";
import { findKey } from "./jsonedit.mjs";
import { indexCss, locate, usesOf } from "./cssindex.mjs";
import { customMediaOf } from "./components.mjs";
import { diffDecls } from "./patch.mjs";
import { settingsOf, boardsOf } from "./settings.mjs";
import { createShooter } from "./shooter.mjs";
import { writeRequest } from "./request.mjs";
import { readdir } from "node:fs/promises";
import { createStore, format as protoFormat } from "./proto/store.mjs";
import { createJournal, isClaude } from "./undo.mjs";
import { createCanvas } from "./canvas/store.mjs";
import { createSnapshots } from "./history.mjs";
import { migrate } from "./migrate.mjs";

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
// a body's most: an asset's 10 MB as base64 (4/3) and its JSON; everything else is small
const BODY_MAX = { "canvas/asset": 14.5e6 }, BODY_DEFAULT = 4e6;
const readBody = (req, max = BODY_DEFAULT) => new Promise((ok, bad) => { let s = "", over = false; req.on("data", (c) => { if (over) return; s += c; if (s.length > max) { over = true; s = ""; const e = new Error(`too big: ${Math.round(max / 1e6 * 10) / 10} million characters at most`); e.status = 413; bad(e); } }); req.on("end", () => { if (over) return; try { ok(s ? JSON.parse(s) : {}); } catch (e) { bad(e); } }); req.on("error", bad); });
const ID = /^[a-z0-9][a-z0-9-]{0,60}$/;

/** the message of a failed build: the error's own lines, without node's stack */
export function buildMessage(out) {
  const lines = String(out).split("\n");
  const i = lines.findIndex((l) => /^\w*Error: /.test(l));
  if (i < 0) return lines.filter((l) => l.trim() && !/^\s+at /.test(l) && !/^node:/.test(l)).slice(-8).join("\n").trim() || "the build failed";
  const msg = [lines[i].replace(/^\w*Error: /, "")];
  for (const l of lines.slice(i + 1)) { if (/^\s+at /.test(l) || !l.trim()) break; msg.push(l.trim()); }
  return msg.join("\n");
}

export function createServer(cfg, options = {}) {
  const { baseUrl = () => null, log = () => {} } = options;
  const S = settingsOf(cfg);
  const abs = (p) => resolve(S.root, p);
  // round 2's work moves into the studio's own folder once (CONTRACTS.md §9)
  try { const m = migrate(S); if (m) log(m); } catch (e) { log(`${S.slug}: moving round 2's work: ${e.message}`); }
  // the canvas document (§10) and the snapshots of the studio's folder in refs/studio/work (§9)
  const canvas = createCanvas(S);
  const snaps = createSnapshots(S, { log, every: options.snapshotEvery ?? 10000 });
  const snapshotSoon = (label) => snaps.soon(label);
  let cgen = 1;                                                             // the canvas's generation
  /** files of the canvas changed (an op, an undo, a file on disk): the studio hears which pages and objects */
  const canvasFiles = (list, by = "studio") => {
    const under = S.canvas.replace(/\/?$/, "/");
    const hits = list.filter((f) => f.startsWith(under));
    if (!hits.length) return;
    const pages = new Set(), ids = new Set();
    for (const f of hits) { const w = canvas.pageOfFile(f); if (!w) continue; if (w.page) pages.add(w.page); if (w.id) ids.add(w.id); }
    cgen++;
    for (const page of pages.size ? pages : [null]) send({ type: "canvas", page, ids: [...ids], by, gen: cgen });
    snapshotSoon();
  };
  const files = { scale: S.scale, colours: S.colours };
  const own = new Map();                                                    // file → the text we last wrote
  const expect = new Map();                                                 // a stylesheet patched in the frames → its new text
  let building = null;                                                      // a tokens build of the studio's, while it runs
  const clients = new Set();
  const send = (ev) => { const s = `data: ${JSON.stringify(ev)}\n\n`; for (const c of clients) c.write(s); };
  let gen = 1;                                                              // bumps whenever the look may have changed
  let queue = Promise.resolve();
  const serial = (fn) => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };

  // ── the tokens build ──
  const tokensCmd = () => {
    if (S.tokens) return [].concat(S.tokens);
    const pkg = existsSync(abs("package.json")) ? JSON.parse(readFileSync(abs("package.json"), "utf8")) : {};
    return pkg.scripts?.tokens ? ["npm", "run", "--silent", "tokens"] : null;
  };
  const runTokens = () => new Promise((done) => {
    const cmd = tokensCmd();
    if (!cmd) return done({ ok: true, ms: 0, skipped: true });
    const t0 = Date.now();
    const [bin, ...args] = cmd;
    const p = spawn(bin === "node" ? process.execPath : bin, args, { cwd: S.root, env: process.env });
    let out = "";
    p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; });
    const timer = setTimeout(() => p.kill(), 60000);
    p.on("error", (e) => { clearTimeout(timer); done({ ok: false, ms: Date.now() - t0, message: `could not run ${cmd.join(" ")}: ${e.message}` }); });
    p.on("close", (code) => { clearTimeout(timer); done(code === 0 ? { ok: true, ms: Date.now() - t0, out: out.trim() } : { ok: false, ms: Date.now() - t0, message: buildMessage(out) }); });
  });
  const write = (rel, text) => { own.set(rel, text); if (text == null) { try { rmSync(abs(rel)); } catch {} return; } mkdirSync(abs(join(rel, "..")), { recursive: true }); writeFileSync(abs(rel), text); };
  const read = (rel) => readFileSync(abs(rel), "utf8");
  const readOr = (rel) => { try { return readFileSync(abs(rel), "utf8"); } catch { return null; } };
  // the undo journal (CONTRACTS.md §12, studio/undo.mjs): steps of whole files, the prototype's also as ops
  const journal = createJournal({ root: S.root, read: readOr, protoFile: join(S.prototype, "prototype.json"), format: protoFormat });

  /** apply new texts to files, run the build; on refusal put every file back. Returns { ok, message, ms } */
  const commit = async (changes, label, { record = true, by = "studio" } = {}) => {
    const before = changes.map((c) => ({ file: c.file, text: readOr(c.file) }));
    const changed = changes.filter((c, i) => c.text !== before[i].text);
    if (!changed.length) return { ok: true, ms: 0, unchanged: true };
    for (const c of changed) write(c.file, c.text);
    // a step of the prototype only (undo, redo): no tokens build; the pages hear of it
    if (!changed.some((c) => isTokenFile(c.file))) {
      gen++;
      if (record) journal.record({ label, by, files: changed.map((c) => ({ file: c.file, before: before.find((x) => x.file === c.file).text, after: c.text })) });
      if (changed.some((c) => c.file === store.file)) protoChanged();
      canvasFiles(changed.map((c) => c.file), by);
      return { ok: true, ms: 0 };
    }
    const cssBefore = cssFiles();
    let built;
    building = new Promise((ok) => { built = ok; });
    const b = await runTokens();
    if (!b.ok) {
      for (const x of before) if (changed.some((c) => c.file === x.file)) write(x.file, x.text);
      built(); building = null;
      send({ type: "refused", label, message: b.message });
      return { ok: false, message: b.message, ms: b.ms };
    }
    // what the build changed in the stylesheets: values only → the frames take them as patches, not from Vite
    const cssAfter = cssFiles(), patches = [];
    let hmr = false;
    for (const [file, text] of Object.entries(cssAfter)) {
      if (cssBefore[file] === text) continue;
      const d = cssBefore[file] == null ? null : diffDecls(cssBefore[file], text);
      if (d) { patches.push({ file, decls: d }); expect.set(abs(file), text); setTimeout(() => { if (expect.get(abs(file)) === text) expect.delete(abs(file)); }, 10000); }
      else hmr = true;
    }
    built(); building = null;
    gen++;
    if (record) journal.record({ label, by, files: changed.map((c) => ({ file: c.file, before: before.find((x) => x.file === c.file).text, after: c.text })) });
    send({ type: "built", label, ms: b.ms, gen });
    // a step that wrote the tokens and the prototype together («make it real»), and its undo and redo: the pages hear of it
    if (changed.some((c) => c.file === store.file)) protoChanged();
    return { ok: true, ms: b.ms, patches, hmr };
  };
  /** Vite's handleHotUpdate: a stylesheet the studio patched in the frames itself is not sent to them (null: as usual) */
  const hotUpdate = async (file, readNew) => {
    if (!file.endsWith(".css")) return null;
    if (building) await building;
    const want = expect.get(file);
    if (want == null) return null;
    expect.delete(file);
    const text = await readNew();
    return text === want ? [] : null;
  };
  // ── the prototype (CONTRACTS.md §3–§6) ──
  const recordStep = (label, files, { by = "studio" } = {}) => { journal.record({ label, by, files }); for (const f of files) own.set(f.file, f.after); snapshotSoon(); };
  const store = createStore(S, { record: recordStep });
  let pgen = 1;                                                             // the prototype's generation
  let tokens = null;                                                        // studio/proto/tokens.mjs, when there
  const tokensReady = import("./proto/tokens.mjs").then((m) => { tokens = m.createTokens(S, { log }); }).catch((e) => { if (e.code !== "ERR_MODULE_NOT_FOUND") log(`${S.slug}: tokens check: ${e.message}`); });
  // the files the tokens build reads: the scale, the colours and the rest of the system (studio/tokens/system.mjs)
  let systemFilesOf = () => [];
  import("./tokens/system.mjs").then((m) => { systemFilesOf = () => { try { return m.systemFiles(S); } catch { return []; } }; }).catch(() => {});
  const isTokenFile = (f) => f === S.scale || f === S.colours || systemFilesOf().includes(f);
  const tokensCss = async () => { await tokensReady; if (!tokens) return { ok: true, css: "" }; const ops = store.tokenOps(); if (!ops.length) return { ok: true, css: "" }; return tokens.check(ops.map((o) => o.token)); };
  /** the prototype changed (an edit, an undo, an agent's CLI): the studio's page by SSE, every served page by Vite's socket */
  const protoChanged = () => { pgen++; gen++; send({ type: "proto", gen: pgen }); try { options.hot?.({ gen: pgen }); } catch {} };
  /** what a page's applier needs (CONTRACTS.md §4) */
  // the custom media queries of the styles («--mouse» → «(hover: hover) and (pointer: fine)»): an op names a rule's
  // at-rule as the source writes it, the page has it resolved, so the applier needs both
  let customMedia = null;
  const customMediaNow = () => (customMedia ??= customMediaOf(cssFiles()));
  // a draft's page (draft:<id>) also takes its base page's ops: studio/drafts.mjs draftOps (CONTRACTS.md §8)
  const opsOf = async (page) => (page.startsWith("draft:") ? (await import("./drafts.mjs")).draftOps(cfg, page, store.read().ops) : { ops: store.forPage(page) });
  const payload = async (page) => ({ gen: pgen, page, ...(await opsOf(page)), ...(await tokensCss().then((t) => ({ tokensCss: t.css || "", tokensMedia: t.media || {} }))), customMedia: customMediaNow() });
  const touchesTokens = (e) => !!e && e.files.some((f) => isTokenFile(f.file));
  const mine = (list) => [...list].reverse().find((e) => !isClaude(e.by));          // a person's latest step
  const history = () => { const u = mine(journal.done), r = mine(journal.undone); return { undo: u?.label || null, redo: r?.label || null, done: journal.done.filter((e) => !isClaude(e.by)).length, undone: journal.undone.filter((e) => !isClaude(e.by)).length,
    undoTokens: touchesTokens(u), redoTokens: touchesTokens(r) }; };

  const step = async (dir) => {
    const { step: e, index, notes } = journal.pick(dir);
    const note = notes.length ? notes.join("; ") : null;
    if (!e) return { ok: false, message: note || `nothing to ${dir}` };
    const t = journal.texts(e, dir);
    if (t.error) { journal.drop(dir, index); return { ok: false, message: note ? `${note}; ${t.error}` : t.error }; }
    const r = await commit(t, `${dir} ${e.label}`, { record: false });
    if (r.ok) { journal.move(dir, index); snapshotSoon(); }
    return { ...r, label: e.label, ...(note ? { note } : {}) };
  };

  // ── state ──
  const boardsDir = abs(S.boards);
  const boards = () => boardsOf(S);
  const colourList = () => {
    if (!S.colours || !existsSync(abs(S.colours))) return [];
    const data = JSON.parse(read(S.colours));
    const list = S.readColours ? S.readColours(data) : Object.entries(data.colors || {}).map(([name, value]) => ({ name, value, css: `--c-${name}` }));
    return list.map((c) => ({ ...c, path: findKey(data, c.name) }));
  };
  const state = () => ({
    name: S.name, slug: S.slug, route: S.route, site: S.site, root: S.root, gen,           // root: the CLI checks it talks to its own site
    pages: S.pages, sizes: S.sizes, query: S.query, column: S.column,
    scaleFile: S.scale, scale: JSON.parse(read(S.scale)),
    coloursFile: S.colours, colours: colourList(),
    boards: boards(), board: S.board, history: history(),
    tokens: tokensCmd()?.join(" ") || null,
    requests: S.requests, boardsDir: S.boards,
  });

  // ── where things are written ──
  let cssIndex = null;
  const cssFiles = () => { const out = {}; const walk = (p) => { if (!existsSync(abs(p))) return; if (statSync(abs(p)).isDirectory()) { for (const f of readdirSync(abs(p)).sort()) walk(join(p, f)); } else if (p.endsWith(".css")) out[p] = read(p); }; S.styles.forEach(walk); return out; };
  const where = (rules) => { if (!cssIndex) cssIndex = indexCss(cssFiles()); return rules.map((r) => locate(cssIndex, r.selector, r.at || [])); };
  let tplCache = null;
  const templates = () => {
    if (tplCache) return tplCache;
    const out = [];
    const walk = (p) => { if (!existsSync(abs(p))) return; if (statSync(abs(p)).isDirectory()) { for (const f of readdirSync(abs(p)).sort()) walk(join(p, f)); } else if (/\.(m?js|html|njk|hbs|ts)$/.test(p)) out.push({ file: p, lines: read(p).split("\n") }); };
    S.templates.forEach(walk);
    return (tplCache = out);
  };
  /** the lines that write an element: its id, then its classes, most specific first (BEM elements and modifiers) */
  const template = ({ classes = [], id, context = [] }) => {
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const order = [...classes].sort((a, b) => (b.includes("__") - a.includes("__")) || (b.includes("--") - a.includes("--")) || b.length - a.length);
    const needles = [...(id ? [{ kind: "id", word: id, re: new RegExp(`id=["'\`]?${esc(id)}\\b`) }] : []), ...order.map((c) => ({ kind: "class", word: c, re: new RegExp(`(^|[\\s"'\`{(>])${esc(c)}(?=[\\s"'\`}$)<]|$)`) }))];
    const hits = [];
    for (const n of needles) {
      for (const t of templates()) t.lines.forEach((l, i) => { if (n.re.test(l) && /class|id=|<|`/.test(l)) hits.push({ file: t.file, line: i + 1, by: n.kind === "id" ? `#${n.word}` : `.${n.word}`, text: l.trim().slice(0, 160) }); });
      if (hits.length) break;                                                // the most specific word that is found anywhere
    }
    // the ancestors' classes near a hit say which of several places writes this element
    if (hits.length > 1 && context.length) {
      const lines = new Map(templates().map((t) => [t.file, t.lines]));
      const near = (h) => { const ls = lines.get(h.file); let n = 0; for (const [k, c] of context.entries()) { for (let j = Math.max(0, h.line - 4); j < Math.min(ls.length, h.line + 1); j++) if (ls[j].includes(c)) { n += 1 / (k + 1); break; } } return n; };
      hits.forEach((h) => { h.score = near(h); });
      hits.sort((a, b) => b.score - a.score);
      hits.forEach((h) => { delete h.score; });
    }
    return hits.slice(0, 6);
  };

  // ── pictures ──
  const shooter = createShooter(cfg, { baseUrl, log });

  // ── watching: a scale or colours file changed by someone else (an editor, Claude): build again, tell the page ──
  // the prototype and the comments are outside Vite's root: watched explicitly (agents and the CLI write them)
  // their folders are made here, before the watcher is given them: a folder that does not exist when the dev server
  // starts is never watched (Vite 8's watcher sees neither it nor its files when it appears later)
  const watched = () => {
    for (const d of [S.dir, S.prototype, S.comments]) if (d) try { mkdirSync(abs(d), { recursive: true }); } catch {}
    try { canvas.ensure(); } catch {}
    return [...new Set([S.scale, S.colours, S.dir, S.prototype, S.comments, S.canvas].filter(Boolean).map((f) => abs(f)))];
  };
  const onFile = async (file) => {
    const rel = relative(S.root, file);
    if (/(^|\/)\.[^/]*\.tmp$|\.tmp$/.test(rel)) return;                          // a write on its way (atomic writes)
    if (S.dir && rel.startsWith(S.dir.replace(/\/?$/, "/"))) snapshotSoon();
    // the canvas: a file written by anyone else (an agent, an editor) reaches the open canvas within a second
    if (S.canvas && rel.startsWith(S.canvas.replace(/\/?$/, "/"))) { let t = null; try { t = read(rel); } catch {} if (own.get(rel) === t) return; own.set(rel, t); canvasFiles([rel], "disk"); return; }
    // a comment changes nothing on the page: no new gen (that would retake every sleeping frame's picture), only news
    if (S.comments && rel.startsWith(S.comments.replace(/\/?$/, "/"))) { const m = /([^/]+)\.json$/.exec(rel); if (m) send({ type: "comments", id: m[1], file: rel }); return; }
    if (rel.startsWith(".site-kit") || rel.startsWith("node_modules")) return;   // the kit's own work files (the tokens copy)
    // a draft's files: the draft's own page reloads itself (drafts.mjs); the board hears of it, no new gen for every frame
    if (rel.startsWith(S.prototype.replace(/\/?$/, "/") + "drafts/")) { send({ type: "files", file: rel, gen }); return; }
    if (S.styles.some((d) => rel.startsWith(d))) { cssIndex = null; customMedia = null; }
    if (S.templates.some((d) => rel.startsWith(d))) tplCache = null;
    if (/\.(css|html|m?js|json)$/.test(rel)) gen++;
    if (rel === store.file) { let t = null; try { t = read(rel); } catch {} if (own.get(rel) !== t) { own.set(rel, t); protoChanged(); } return; }
    if (![S.scale, S.colours].includes(rel)) { if (/\.(css|m?js|json|html)$/.test(rel) && !rel.startsWith(".site-kit")) send({ type: "files", file: rel, gen }); return; }
    let text; try { text = read(rel); } catch { return; }
    if (own.get(rel) === text) return;                                       // our own write
    own.set(rel, text);
    await serial(async () => { const b = await runTokens(); if (b.ok) { gen++; send({ type: "external", file: rel, ms: b.ms, gen }); } else send({ type: "refused", label: `${rel} (changed on disk)`, message: b.message }); });
  };

  // ── the parts' routes: studio/routes/*.mjs, each `export default (ctx) => ({ "GET comments": handler, … })`
  //    (CONTRACTS.md §6); a handler is (req, res, { url, q, body }) and answers with ctx.json ──
  const extra = { ...(options.ctx || {}) };
  const ctx = { S, cfg, root: S.root, abs, json, readBody, send: (ev) => send(ev), log, read, readOr, write, commit, journal, history, record: recordStep, store, protoChanged, payload, tokensCss, tokens: () => tokens, shooter: null, bump: () => ++gen, gen: () => gen, pgen: () => pgen, canvas, canvasFiles, cgen: () => cgen, own, snapshotSoon, snapshots: snaps, serial, extra, baseUrl, projects: options.projects || null };
  let routes = null;
  const loadRoutes = async () => {
    if (routes) return routes;
    const dir = new URL("./routes/", import.meta.url);
    const out = {};
    let names = [];
    try { names = (await readdir(dir)).filter((f) => f.endsWith(".mjs")).sort(); } catch {}
    for (const f of names) {
      try { const m = await import(new URL(f, dir)); Object.assign(out, await m.default(ctx)); }
      catch (e) { log(`${S.slug}: routes/${f}: ${e.stack || e}`); }
    }
    return (routes = out);
  };
  loadRoutes().catch(() => {});

  async function handle(req, res, path) {
    const url = new URL(req.url, "http://x");
    const q = (k) => url.searchParams.get(k);
    try {
      if (path === "state") return json(res, 200, state());
      if (path === "events") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
        res.write(`data: ${JSON.stringify({ type: "hello", gen })}\n\n`);
        clients.add(res);
        const ping = setInterval(() => res.write(": ping\n\n"), 25000);
        req.on("close", () => { clearInterval(ping); clients.delete(res); });
        return;
      }
      if (path === "boards") return json(res, 200, boards());
      if (path === "snap") {
        const w = +q("w"), h = +q("h"), page = q("page") || "";
        if (!(w > 100 && w < 5000 && h > 100 && h < 5000)) return json(res, 400, { error: "no such frame" });
        // a draft's frame (draft:<id>): its page with ?sk-draft=<id>, the picture kept until its files change
        let path = page, query = "", stamp = gen;
        if (page.startsWith("draft:")) {
          const { draftsStore } = await import("./drafts.mjs"), st = draftsStore(cfg), d = st.get(page.slice(6));
          if (!d) return json(res, 400, { error: "no such draft" });
          path = d.page; query = `sk-draft=${d.id}`;
          const f = join(st.dir, d.id);
          stamp = `${gen}.${pgen}.` + readdirSync(f).map((x) => { try { return statSync(join(f, x)).mtimeMs; } catch { return 0; } }).join(".");
        } else if (!S.pages.some((p) => p.path === page)) return json(res, 400, { error: "no such frame" });
        const png = await shooter.snap(path, w, h, stamp, query);
        if (!png) return json(res, 503, { error: shooter.explain() || "no browser", command: shooter.problem()?.command || null });
        res.writeHead(200, { "content-type": "image/jpeg", "cache-control": "no-store" }); res.end(png); return;
      }
      const R = await loadRoutes();
      if (req.method === "GET" && R["GET " + path]) return await R["GET " + path](req, res, { url, q });
      // a route of a folder (canvas/free/<id>, canvas/assets/<file>): the route of its folder, given the name in the url
      const folder = path.replace(/\/[^/]+$/, "");
      if (req.method === "GET" && folder !== path && R["GET " + folder] && /^(canvas\/free|canvas\/assets)$/.test(folder)) return await R["GET " + folder](req, res, { url, q });
      if (req.method !== "POST") return json(res, 404, { error: "no such endpoint" });
      // writes come only from the studio's own page: JSON (a form or a no-cors fetch cannot send that type without a
      // preflight the server never answers), and from this host when the browser says where it comes from
      const origin = req.headers.origin;
      if (origin && origin !== "null") { let host = null; try { host = new URL(origin).host; } catch {} if (host !== req.headers.host) return json(res, 403, { error: "writes come only from the studio's own page" }); }
      if (!/^application\/json\b/i.test(req.headers["content-type"] || "")) return json(res, 415, { error: "send JSON (content-type: application/json)" });
      let body;
      try { body = await readBody(req, (Object.hasOwn(BODY_MAX, path) && BODY_MAX[path]) || BODY_DEFAULT); }
      catch (e) { return json(res, e.status || 400, { ok: false, error: e.status ? e.message + (path === "canvas/asset" ? " (a picture or video of 10 MB at most)" : "") : "the body is not JSON" }); }
      if (R["POST " + path]) return await R["POST " + path](req, res, { url, q, body });
      if (path === "undo" || path === "redo") {
        const r = await serial(() => step(path));
        return json(res, 200, { ...r, scale: JSON.parse(read(S.scale)), colours: colourList(), history: history(), gen });
      }
      if (path === "where") return json(res, 200, { where: where((body.rules || []).slice(0, 200)) });
      if (path === "template") return json(res, 200, { hits: template({ classes: (body.classes || []).filter((c) => typeof c === "string").slice(0, 30), id: typeof body.id === "string" ? body.id : null, context: (body.context || []).filter((c) => typeof c === "string").slice(0, 12) }) });
      if (path === "board") {
        if (!ID.test(body.id || "")) return json(res, 400, { error: "a board's id is lowercase letters, digits and dashes" });
        const b = body.board || {};
        const clean = { name: String(b.name || body.id).slice(0, 80), pages: (b.pages || []).filter((p) => S.pages.some((x) => x.path === p)), sizes: b.sizes === "all" ? "all" : (b.sizes || []).filter((z) => z && z.w > 0 && z.h > 0).map((z) => ({ w: Math.round(z.w), h: Math.round(z.h) })) };
        mkdirSync(boardsDir, { recursive: true });
        writeFileSync(join(boardsDir, body.id + ".json"), JSON.stringify(clean, null, 2) + "\n");
        return json(res, 200, { ok: true, boards: boards() });
      }
      if (path === "request") {
        const files = cssFiles(); if (!cssIndex) cssIndex = indexCss(files);
        const r = await writeRequest(cfg, S, shooter, body, { scale: JSON.parse(read(S.scale)), column: S.column, uses: (name) => usesOf(files, cssIndex, name) });
        return json(res, 200, r);
      }
      return json(res, 404, { error: "no such endpoint" });
    } catch (e) {
      log(`${S.slug}: ${path}: ${e.stack || e}`);
      return json(res, 500, { ok: false, error: e.message });
    }
  }

  ctx.shooter = shooter;
  return { settings: S, ctx, payload, store, handle, onFile, hotUpdate, watched, state, runTokens, shooter, close: () => { for (const c of clients) c.end(); shooter.close(); try { tokens?.close(); } catch {} snaps.close(); } };
}

export const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".json": "application/json" };
export const mimeOf = (f) => MIME[extname(f)] || "application/octet-stream";
