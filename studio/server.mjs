// The studio's server: the API the page talks to, mounted on the site's own Vite dev server by studio/vite.js. Every
// endpoint takes names and numbers, never a path or a command; only the scale and the colours file are ever written
// (and the boards and requests, in their own folders).
//
//   GET  api/state                 the site, its pages and screens, the scale, the colours, the boards, undo/redo
//   POST api/scale    { edits: [{ path, value }], label }      edit scale.json as text, run the tokens build
//   POST api/colour   { name, value, label }                   edit a colour, run the tokens build
//   POST api/undo, api/redo                                    the tool's own edits, across files
//   POST api/where    { rules: [{ selector, at }] }            where each CSS rule is written (file, line)
//   POST api/template { classes, tag, id }                     where the markup is written (candidates)
//   GET  api/boards, POST api/board { id, board }              the boards (design/boards/*.json)
//   POST api/request  { note, selection, board }               «Send to Claude»: a request folder with pictures
//   GET  api/snap?page=&w=&h=                                  a picture of a frame (sleeping frames)
//   GET  api/events                                            server-sent events: files changed, builds done
//
// When the tokens build refuses an edit, the file goes back to what it was and the build's message is returned, so the
// dev server is never left with a scale its own build rejects.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { resolve, join, relative, extname } from "node:path";
import { spawn } from "node:child_process";
import { setIn, findKey } from "./jsonedit.mjs";
import { indexCss, locate, usesOf } from "./cssindex.mjs";
import { customMediaOf } from "./components.mjs";
import { diffDecls } from "./patch.mjs";
import { settingsOf, boardsOf } from "./settings.mjs";
import { createShooter } from "./shooter.mjs";
import { writeRequest } from "./request.mjs";
import { readdir } from "node:fs/promises";
import { createStore } from "./proto/store.mjs";

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((ok, bad) => { let s = ""; req.on("data", (c) => { s += c; if (s.length > 4e6) bad(new Error("too big")); }); req.on("end", () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { bad(e); } }); req.on("error", bad); });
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
  const files = { scale: S.scale, colours: S.colours };
  const journal = { done: [], undone: [] };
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
  const write = (rel, text) => { own.set(rel, text); writeFileSync(abs(rel), text); };
  const read = (rel) => readFileSync(abs(rel), "utf8");

  /** apply new texts to files, run the build; on refusal put every file back. Returns { ok, message, ms } */
  const commit = async (changes, label, { record = true } = {}) => {
    const before = changes.map((c) => ({ file: c.file, text: read(c.file) }));
    const changed = changes.filter((c, i) => c.text !== before[i].text);
    if (!changed.length) return { ok: true, ms: 0, unchanged: true };
    for (const c of changed) write(c.file, c.text);
    // a step of the prototype only (undo, redo): no tokens build; the pages hear of it
    if (!changed.some((c) => c.file === S.scale || c.file === S.colours)) {
      gen++;
      if (record) { journal.done.push({ label, files: changed.map((c) => ({ file: c.file, before: before.find((x) => x.file === c.file).text, after: c.text })) }); journal.undone.length = 0; }
      if (changed.some((c) => c.file === store.file)) protoChanged();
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
    if (record) { journal.done.push({ label, files: changed.map((c) => ({ file: c.file, before: before.find((x) => x.file === c.file).text, after: c.text })) }); journal.undone.length = 0; }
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
  const recordStep = (label, files) => { journal.done.push({ label, files }); journal.undone.length = 0; for (const f of files) own.set(f.file, f.after); };
  const store = createStore(S, { record: recordStep });
  let pgen = 1;                                                             // the prototype's generation
  let tokens = null;                                                        // studio/proto/tokens.mjs, when there
  const tokensReady = import("./proto/tokens.mjs").then((m) => { tokens = m.createTokens(S, { log }); }).catch((e) => { if (e.code !== "ERR_MODULE_NOT_FOUND") log(`${S.slug}: tokens check: ${e.message}`); });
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
  const payload = async (page) => ({ gen: pgen, page, ...(await opsOf(page)), tokensCss: (await tokensCss()).css || "", customMedia: customMediaNow() });
  const touchesTokens = (e) => !!e && e.files.some((f) => f.file === S.scale || f.file === S.colours);
  const history = () => ({ undo: journal.done.at(-1)?.label || null, redo: journal.undone.at(-1)?.label || null, done: journal.done.length, undone: journal.undone.length,
    undoTokens: touchesTokens(journal.done.at(-1)), redoTokens: touchesTokens(journal.undone.at(-1)) });

  const step = async (from, to, dir) => {
    const e = from.at(-1);
    if (!e) return { ok: false, message: `nothing to ${dir}` };
    const key = dir === "undo" ? "after" : "before", put = dir === "undo" ? "before" : "after";
    const moved = e.files.filter((f) => read(f.file) !== f[key]);
    if (moved.length) { from.pop(); return { ok: false, message: `${moved.map((f) => f.file).join(", ")} changed on disk since «${e.label}»; that step is dropped (git has the rest)` }; }
    const r = await commit(e.files.map((f) => ({ file: f.file, text: f[put] })), `${dir} ${e.label}`, { record: false });
    if (r.ok) { from.pop(); to.push(e); }
    return { ...r, label: e.label };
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
    name: S.name, slug: S.slug, route: S.route, site: S.site, gen,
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
    for (const d of [S.prototype, S.comments]) if (d) try { mkdirSync(abs(d), { recursive: true }); } catch {}
    return [S.scale, S.colours, S.prototype, S.comments].filter(Boolean).map((f) => abs(f));
  };
  const onFile = async (file) => {
    const rel = relative(S.root, file);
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
  const ctx = { S, cfg, root: S.root, abs, json, readBody, send: (ev) => send(ev), log, read, write, commit, journal, history, record: recordStep, store, protoChanged, payload, tokensCss, tokens: () => tokens, shooter: null, bump: () => ++gen, gen: () => gen, pgen: () => pgen, extra };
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
      if (req.method !== "POST") return json(res, 404, { error: "no such endpoint" });
      // writes come only from the studio's own page: JSON (a form or a no-cors fetch cannot send that type without a
      // preflight the server never answers), and from this host when the browser says where it comes from
      const origin = req.headers.origin;
      if (origin && origin !== "null") { let host = null; try { host = new URL(origin).host; } catch {} if (host !== req.headers.host) return json(res, 403, { error: "writes come only from the studio's own page" }); }
      if (!/^application\/json\b/i.test(req.headers["content-type"] || "")) return json(res, 415, { error: "send JSON (content-type: application/json)" });
      const body = await readBody(req);
      if (R["POST " + path]) return await R["POST " + path](req, res, { url, q, body });
      if (path === "scale") {
        const edits = (body.edits || []).filter((e) => Array.isArray(e.path) && e.path.length && e.path.every((k) => typeof k === "string" || Number.isInteger(k)) && Number.isFinite(e.value));
        if (!edits.length) return json(res, 400, { error: "no edits" });
        const r = await serial(async () => {
          let text = read(S.scale);
          for (const e of edits) text = setIn(text, e.path, typeof e.value === "number" ? Math.round(e.value * 100) / 100 : e.value);
          return commit([{ file: S.scale, text }], String(body.label || "Edit the scale").slice(0, 120));
        });
        return json(res, 200, { ...r, scale: JSON.parse(read(S.scale)), history: history(), gen });
      }
      if (path === "colour") {
        if (!S.colours) return json(res, 400, { error: "the adapter names no colours file" });
        if (!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(body.value || "")) return json(res, 400, { error: `${body.value} is not a colour (#rrggbb or #rrggbbaa)` });
        const c = colourList().find((x) => x.name === body.name);
        if (!c || !c.path) return json(res, 400, { error: `no colour ${body.name} in ${S.colours}` });
        const r = await serial(() => commit([{ file: S.colours, text: setIn(read(S.colours), c.path, body.value.toLowerCase()) }], String(body.label || `${body.name} → ${body.value}`).slice(0, 120)));
        return json(res, 200, { ...r, colours: colourList(), history: history(), gen });
      }
      if (path === "undo" || path === "redo") {
        const r = await serial(() => (path === "undo" ? step(journal.done, journal.undone, "undo") : step(journal.undone, journal.done, "redo")));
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
  return { settings: S, ctx, payload, store, handle, onFile, hotUpdate, watched, state, runTokens, shooter, close: () => { for (const c of clients) c.end(); shooter.close(); try { tokens?.close(); } catch {} } };
}

export const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
export const mimeOf = (f) => MIME[extname(f)] || "application/octet-stream";
