// studio/comments.mjs, its routes and its commands: readable unique ids, the store (threads, statuses, a person's
// answer opening a comment again), writes that a reader never sees half of, the routes through the server (and the
// events the page hears), «Send to Claude» as a comment with the same request files, and the CLI through bin/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import { commentsStore, wordsOf, idOf, pageOf, placeOf, ID, CommentError } from "../studio/comments.mjs";
import { parseArgs } from "../studio/commands/comments.mjs";
import { settingsOf } from "../studio/settings.mjs";
import { createServer } from "../studio/server.mjs";
import { loadConfig } from "../lib/config.mjs";

const KIT = resolve(import.meta.dirname, "..");

/** a small site: two pages, a stylesheet, a colours file; no tokens build (comments never run it) */
async function site() {
  const root = mkdtempSync(join(tmpdir(), "kit-comments-"));
  for (const d of ["design", "src/styles", "src/templates"]) mkdirSync(join(root, d), { recursive: true });
  writeFileSync(join(root, "design/scale.json"), `{ "range": { "from": 320, "to": 1440 }, "ladder": { "steps": [[2, 24]] }, "type": { "roles": {} } }\n`);
  writeFileSync(join(root, "design/colors.json"), `{ "colors": { "ink": "#2d2f33", "paper": "#ffffff", "lavender": "#b190ec" } }\n`);
  writeFileSync(join(root, "src/styles/card.css"), `.card__title { color: var(--c-ink); }\n.hero__link { color: var(--c-paper); }\n`);
  writeFileSync(join(root, "site-kit.config.mjs"), `export default {
  name: "Test site",
  checks: { pages: [{ path: "", title: "Home" }, { path: "catalog/", title: "Catalog" }], sizes: [{ w: 390, h: 844 }] },
  colours: { file: "design/colors.json" },
  studio: { tokens: ["node", "-e", "0"], prototype: "design/prototype", comments: "design/comments" },   // round 2's places, named (the default is design/studio: test/studio-canvas.test.mjs)
};\n`);
  return { root, cfg: await loadConfig(root) };
}

/** a clock that starts at a fixed minute and moves a second per call */
const clock = (iso = "2026-12-14T15:32:00") => { let t = new Date(iso).getTime(); return () => new Date((t += 1000)); };

test("ids: readable, ASCII, transliterated, cut at a word, with a word when the text has none", () => {
  assert.equal(wordsOf("Сделать подпись «Контакты» лавандовой"), "sdelat-podpis-kontakty");
  assert.equal(wordsOf("Make the hero title one step bigger please"), "make-the-hero-title-one");
  assert.equal(wordsOf("!!! ???"), "comment");
  assert.equal(wordsOf("Ёжик"), "ezhik");
  assert.ok(wordsOf("a".repeat(80)).length <= 32);
  const id = idOf("Сделать подпись лавандовой", new Date(2026, 11, 4, 9, 5));
  assert.equal(id, "c-20261204-0905-sdelat-podpis-lavandovoy");
  assert.match(id, ID);
  assert.ok(!ID.test("../../etc/passwd") && !ID.test("c-20261204-0905-x/../y") && !ID.test("c-1-2-x"));
});

test("pages as people type them; anchors kept to their fields; the element in words", async () => {
  const { cfg } = await site();
  const S = settingsOf(cfg);
  for (const p of ["", "/", "home", "Home"]) assert.equal(pageOf(S, p), "");
  for (const p of ["catalog", "/catalog/", "catalog/", "Catalog"]) assert.equal(pageOf(S, p), "catalog/");
  assert.equal(pageOf(S, "draft:hero-a"), "draft:hero-a");
  assert.throws(() => pageOf(S, "nowhere"), /no page «nowhere»: \/, catalog\//);
  assert.equal(placeOf({ anchor: { classes: ["hero__link", "hero__link--soft"], text: "Контакты", items: [{ ptr: "data/site.json#/hero/links/2", ik: "0=Контакты" }] } }), "hero › link «Контакты» (0=Контакты)");
  assert.equal(placeOf({ anchor: { classes: ["card"], k: "x" } }), "card");
  assert.equal(placeOf({ anchor: { k: null, path: ".card__price", classes: [] } }), ".card__price");
  assert.equal(placeOf({ anchor: null, point: { x: 120.4, y: 80 }, frame: { w: 390, h: 844 } }), "a spot at 120, 80 (390×844)");
  assert.equal(placeOf({ anchor: null, point: null }), "the page");
});

test("store: create, list, get, reply, status; entries with ids and times; a person's answer opens it again", async () => {
  const { root, cfg } = await site();
  const store = commentsStore(settingsOf(cfg), { now: clock() });
  assert.deepEqual(store.list(), [], "no folder yet: no comments");
  const anchor = { page: "", k: "src/templates/home.mjs|hero|a.hero__link|0", src: "src/templates/home.mjs:47:87", items: [{ ptr: "data/site.json#/hero/links/2", ik: "0=Контакты" }], n: 0, p: null, path: "section.hero > a:nth-child(3)", tag: "a", classes: ["hero__link"], text: "Контакты", extra: "dropped" };
  const a = store.create({ page: "/", anchor, frame: { w: 1440, h: 900 }, text: "Сделать лавандовой", forClaude: true });
  assert.equal(a.id, "c-20261214-1532-sdelat-lavandovoy");
  assert.equal(a.by, "Tim"); assert.equal(a.status, "open"); assert.equal(a.page, "");
  assert.equal(a.anchor.extra, undefined, "only the anchor's own fields are kept");
  assert.equal(a.anchor.k, anchor.k);
  assert.deepEqual(a.thread.map((e) => [e.id, e.by, e.text]), [["e-1", "Tim", "Сделать лавандовой"]]);
  assert.ok(!Number.isNaN(Date.parse(a.thread[0].at)));
  const onDisk = JSON.parse(readFileSync(join(root, "design/comments", a.id + ".json"), "utf8"));
  assert.deepEqual(onDisk, a);

  // the same words in the same minute: a second id, never the first file written over
  const b = store.create({ page: "catalog", point: { x: 10, y: 20 }, text: "Сделать лавандовой" });
  assert.equal(b.id, a.id + "-2");
  assert.deepEqual(b.point, { x: 10, y: 20 }); assert.equal(b.forClaude, false); assert.equal(b.anchor, null);
  assert.equal(store.get(a.id).thread[0].text, "Сделать лавандовой", "the first is untouched");

  assert.deepEqual(store.list({ claude: true }).map((c) => c.id), [a.id]);
  assert.deepEqual(store.list({ page: "catalog/" }).map((c) => c.id), [b.id]);

  const r = store.reply(a.id, { by: "Claude", text: "Сделал", ops: "o-1,o-2" });
  assert.deepEqual(r.thread.map((e) => e.id), ["e-1", "e-2"]);
  assert.deepEqual(r.thread[1].ops, ["o-1", "o-2"]); assert.deepEqual(r.ops, ["o-1", "o-2"]);
  assert.equal(store.status(a.id, "done").status, "done");
  assert.deepEqual(store.list({ open: true }).map((c) => c.id), [b.id]);
  assert.equal(store.reply(a.id, { by: "Claude", text: "ещё" }).status, "done", "Claude's answer keeps the status");
  const again = store.reply(a.id, { by: "Tim", text: "Не совсем: темнее" });
  assert.equal(again.status, "open", "Tim's answer to a closed comment opens it");
  assert.deepEqual(again.thread.map((e) => e.id), ["e-1", "e-2", "e-3", "e-4"]);
  assert.ok(Date.parse(again.updated) > Date.parse(again.created));

  // refusals: a CommentError with a reason, nothing written
  const n = readdirSync(join(root, "design/comments")).length;
  assert.throws(() => store.create({ page: "", text: "  " }), /needs some text/);
  assert.throws(() => store.create({ page: "nope", text: "x" }), CommentError);
  assert.throws(() => store.create({ page: "", text: "x", anchor: { classes: [] } }), /an anchor needs/);
  assert.throws(() => store.create({ page: "", text: "x", ops: ["rm -rf"] }), /not a prototype op/);
  assert.throws(() => store.create({ page: "", text: "x", request: "../../etc" }), /not a request folder/);
  assert.throws(() => store.reply("../../package", { text: "x" }), /not a comment's id/);
  assert.throws(() => store.reply("c-20261214-1532-nope", { text: "x" }), (e) => e.code === 404);
  assert.throws(() => store.status(a.id, "closed"), /open, resolved, done/);
  assert.equal(readdirSync(join(root, "design/comments")).length, n);

  // only c-*.json is a comment; temporary files are never left; a broken file is reported, not fatal
  assert.ok(readdirSync(join(root, "design/comments")).every((f) => ID.test(f.replace(/\.json$/, ""))), "no temporary files left");
  writeFileSync(join(root, "design/comments/c-20261214-1600-broken.json"), "{ half");
  writeFileSync(join(root, "design/comments/notes.json"), "{}");
  writeFileSync(join(root, "design/comments/.x.tmp"), "{ half");
  const { comments, broken } = store.scan();
  assert.equal(comments.length, 2);
  assert.deepEqual(broken.map((x) => x.file), ["design/comments/c-20261214-1600-broken.json"]);
});

test("writes are atomic: a reader polling the file while another process answers 150 times never sees half of it", async () => {
  const { root, cfg } = await site();
  const store = commentsStore(settingsOf(cfg));
  const c = store.create({ page: "", text: "Start " + "x".repeat(20000 - 10) });
  const file = join(root, "design/comments", c.id + ".json");
  const writer = spawn(process.execPath, ["--input-type=module", "-e", `
    import { commentsStore } from ${JSON.stringify(join(KIT, "studio/comments.mjs"))};
    import { settingsOf } from ${JSON.stringify(join(KIT, "studio/settings.mjs"))};
    const store = commentsStore(settingsOf({ root: ${JSON.stringify(root)}, studio: { comments: "design/comments" }, checks: { pages: [{ path: "", title: "Home" }] } }));
    for (let i = 0; i < 150; i++) store.reply(${JSON.stringify(c.id)}, { by: "Claude", text: "answer " + i + " " + "y".repeat(3000) });
  `], { stdio: "inherit" });
  const ended = new Promise((ok) => writer.on("exit", ok));
  let reads = 0, bad = 0, running = true;
  ended.then(() => { running = false; });
  while (running) {
    try { JSON.parse(readFileSync(file, "utf8")); } catch { bad++; }
    reads++;
    await new Promise((ok) => setImmediate(ok));
  }
  assert.equal(await ended, 0);
  assert.equal(bad, 0, `${bad} of ${reads} reads saw half a file`);
  assert.ok(reads > 10, `the reader read ${reads} times`);
  assert.equal(store.get(c.id).thread.length, 151);
  assert.deepEqual(readdirSync(join(root, "design/comments")), [c.id + ".json"], "no temporary file left");
});

/** the server of the site on a port, its events collected */
async function serve(cfg) {
  const api = createServer(cfg);
  const srv = http.createServer((req, res) => api.handle(req, res, req.url.split("?")[0].replace(/^\/api\//, "")));
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${srv.address().port}/api/`;
  const events = [];
  const ac = new AbortController();
  (async () => {
    try {
      const r = await fetch(base + "events", { signal: ac.signal });
      const dec = new TextDecoder();
      for await (const chunk of r.body) for (const m of dec.decode(chunk).matchAll(/^data: (.*)$/gm)) events.push(JSON.parse(m[1]));
    } catch {}
  })();
  while (!events.length) await new Promise((ok) => setTimeout(ok, 10));   // hello: subscribed
  const post = async (path, body = {}) => { const r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
  const get = async (path) => { const r = await fetch(base + path); return { status: r.status, ...(await r.json()) }; };
  const settle = () => new Promise((ok) => setTimeout(ok, 50));
  return { api, base, post, get, events, settle, close: () => { ac.abort(); srv.close(); api.close(); } };
}

test("routes: list, create, reply, status through the server; the page hears every write; refusals explained", async () => {
  const { root, cfg } = await site();
  const s = await serve(cfg);
  try {
    const empty = await s.get("comments");
    assert.equal(empty.status, 200, "the comments' routes are loaded");
    assert.deepEqual(empty.comments, []); assert.equal(empty.dir, "design/comments");
    const made = await s.post("comments", { page: "", anchor: { k: "a|b|span|0", tag: "span", classes: ["hero__label"], text: "КОНТАКТЫ" }, point: { x: 4, y: 6 }, frame: { w: 390, h: 844 }, text: "Сделать лавандовой", forClaude: true, request: "design/requests/forged" });
    assert.equal(made.status, 200); assert.equal(made.ok, true);
    const id = made.comment.id;
    assert.equal(made.comment.request, undefined, "a request folder never comes from the body");
    assert.ok(existsSync(join(root, "design/comments", id + ".json")));
    const other = await s.post("comments", { page: "catalog/", text: "А тут?" });
    assert.equal((await s.post("comments/reply", { id, by: "Claude", text: "Готово", ops: ["o-9"] })).comment.thread.length, 2);
    assert.equal((await s.post("comments/status", { id, status: "done" })).comment.status, "done");
    await s.settle();
    assert.deepEqual(s.events.filter((e) => e.type === "comments").map((e) => e.id), [id, other.comment.id, id, id]);
    // a comment written by someone else (the CLI, an editor): the watcher's news, and no new gen (the frames' pictures stay)
    const gen = s.api.state().gen;
    await s.api.onFile(join(root, "design/comments", other.comment.id + ".json"));
    await s.api.onFile(join(root, "design/comments", ".1-x.tmp"));
    await s.settle();
    assert.deepEqual(s.events.at(-1), { type: "comments", id: other.comment.id, file: `design/comments/${other.comment.id}.json` });
    assert.equal(s.api.state().gen, gen);

    assert.deepEqual((await s.get("comments?open=1")).comments.map((c) => c.id), [other.comment.id]);
    assert.deepEqual((await s.get("comments?claude=1")).comments.map((c) => c.id), [id]);
    assert.deepEqual((await s.get("comments?page=catalog/")).comments.map((c) => c.id), [other.comment.id]);
    assert.equal((await s.get(`comments?id=${id}`)).comment.thread[1].ops[0], "o-9");
    assert.equal((await s.get("comments?id=c-20990101-0000-none")).status, 404);

    // what the page may change besides the thread: for Claude, a better anchor, the point (with its place on the element)
    const up = await s.post("comments/update", { id: other.comment.id, forClaude: true, anchor: { k: "f|g|h2.card__title|0", tag: "h2", classes: ["card__title"], items: [{ ptr: "src/data/items.json#/items/1", ik: "slug=b" }] }, point: { x: 10, y: 20, dx: 3, dy: 4, junk: 1 } });
    assert.equal(up.status, 200);
    assert.deepEqual([up.comment.forClaude, up.comment.anchor.k, up.comment.anchor.page, up.comment.point], [true, "f|g|h2.card__title|0", "catalog/", { x: 10, y: 20, dx: 3, dy: 4 }]);
    assert.equal(up.comment.thread.length, 1, "the thread is untouched");
    assert.equal((await s.post("comments/update", { id: other.comment.id, anchor: { classes: [] } })).status, 400);
    assert.equal((await s.get("comments?page=catalog/")).comments[0].place, "card › title (slug=b)", "the list's words for the element");
    const bad = await s.post("comments", { page: "nope/", text: "x" });
    assert.equal(bad.status, 400); assert.match(bad.error, /no page «nope\/»/);
    assert.equal((await s.post("comments/reply", { id: "../../x", text: "x" })).status, 400);
    assert.equal((await s.post("comments/reply", { id: "c-20990101-0000-none", text: "x" })).status, 404);
    assert.equal((await s.post("comments/status", { id, status: "gone" })).status, 400);
  } finally { s.close(); }
});

test("«Send to Claude» through comments: the same request folder as api/request, and a comment for Claude that points at it", async () => {
  const { root, cfg } = await site();
  const s = await serve(cfg);
  try {
    const selection = { page: "", selector: "section.hero a.hero__link", kind: ".hero__link", tag: "a", text: "Контакты", classes: ["hero__link"], frame: { w: 390, h: 844 }, tokens: [{ css: "--c-paper", kind: "colour", value: "#ffffff", prop: "color" }], rules: [{ selector: ".hero__link", at: [], file: "src/styles/card.css", line: 2 }], template: [] };
    const board = { pages: [""], sizes: [{ w: 390, h: 844 }] };
    const note = "Сделать ссылку лавандовой";
    const viaComment = await s.post("comments", { request: true, selection, board, note });
    assert.equal(viaComment.status, 200, viaComment.error);
    const c = viaComment.comment;
    assert.equal(c.forClaude, true); assert.equal(c.request, viaComment.request.dir);
    assert.deepEqual(c.thread.map((e) => [e.by, e.text]), [["Tim", note]], "the note is the first entry");
    assert.equal(c.anchor.path, selection.selector); assert.deepEqual(c.anchor.classes, ["hero__link"]);
    assert.deepEqual(c.frame, { w: 390, h: 844 });
    await new Promise((ok) => setTimeout(ok, 1100));                           // another second: another request folder
    const plain = await s.post("request", { selection, board, note });
    const norm = (dir) => JSON.parse(readFileSync(join(root, dir, "request.json"), "utf8"));
    const a = norm(c.request), b = norm(plain.dir);
    assert.equal(a.comment, c.id, "request.json names its comment");
    for (const x of [a, b]) { delete x.id; delete x.created; delete x.comment; }
    assert.deepEqual(a, b, "the same request as api/request writes");
    assert.ok(a.selection.tokens[0].usedBy?.length, "the token's users are listed, as api/request lists them");
    assert.match(readFileSync(join(root, c.request, "request.md"), "utf8"), new RegExp(`studio reply ${c.id}`));
    // every frame failed for one reason (here: no dev server's address): said once
    const md = readFileSync(join(root, c.request, "request.md"), "utf8");
    assert.equal(md.match(/No picture could be taken/g)?.length, 1, md);
    assert.match(md, /- \/ at 390×844: no picture \(above\)/);
    // the command is the shooter's own diagnosis: none where the browser is fine, the fix where it is not (CI runs this
    // file before it installs Chromium)
    assert.equal(viaComment.command, s.api.ctx.shooter.problem()?.command ?? null, "the command is the diagnosis's");
    // a browser that is missing: the answer carries the command that fixes it, and request.md says it once
    const real = s.api.ctx.shooter;
    s.api.ctx.shooter = { element: async () => null, why: () => "Chromium is not installed.", lastError: () => null, problem: () => ({ problem: "no-browser", command: "npx playwright install chromium" }) };
    try {
      const nob = await s.post("comments", { request: true, selection, board: { pages: [""], sizes: [{ w: 390, h: 844 }, { w: 1440, h: 900 }] }, note: "Без браузера" });
      assert.equal(nob.command, "npx playwright install chromium");
      const md2 = readFileSync(join(root, nob.comment.request, "request.md"), "utf8");
      assert.equal(md2.match(/Chromium is not installed/g)?.length, 1, md2);
      assert.equal(md2.match(/npx playwright install chromium/g)?.length, 1);
    } finally { s.api.ctx.shooter = real; }
    // the comment's status is the request's
    await s.post("comments/status", { id: c.id, status: "done" });
    assert.equal(norm(c.request).status, "done");
    assert.equal((await s.post("comments", { request: true, selection, board, note: " " })).status, 400, "a request needs a note");
  } finally { s.close(); }
});

test("CLI through bin/site-kit.mjs: comment, list, read one, reply, done, resolve; errors with exit codes", async () => {
  const { root } = await site();
  const cli = (...args) => spawnSync(process.execPath, [join(KIT, "bin/site-kit.mjs"), "studio", ...args], { cwd: root, encoding: "utf8", env: { ...process.env, SITE_KIT_ROOT: root } });
  let r = cli("comments");
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /none in design\/comments\//);
  r = cli("comment", "catalog", "Две цены: какая остаётся?", "--selector", ".card__price", "--claude");
  assert.equal(r.status, 0, r.stderr);
  const id = /comment: (c-\S+)/.exec(r.stdout)[1];
  assert.match(r.stdout, /on Catalog \(\/catalog\/\) at \.card__price, for Claude/);
  const c = JSON.parse(readFileSync(join(root, "design/comments", id + ".json"), "utf8"));
  assert.deepEqual([c.by, c.page, c.anchor.path, c.anchor.k, c.forClaude], ["Claude", "catalog/", ".card__price", null, true]);
  cli("comment", "/", "Просто заметка", "--by", "Tim");

  r = cli("comments", "--open", "--claude");
  assert.match(r.stdout, /1 comment \(open, for Claude\)/);
  assert.match(r.stdout, new RegExp(`${id}  open  for Claude\\n  Catalog \\(/catalog/\\) · \\.card__price\\n  Claude, .*: Две цены`));
  r = cli("reply", id, "Остаётся", "старая", "--ops", "o-1,o-2");
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /\[e-2\] by Claude/);
  r = cli("comments", id);
  assert.match(r.stdout, /css path: \.card__price/); assert.match(r.stdout, /\[e-2\] Claude, .* \(ops o-1, o-2\)\n    Остаётся старая/);
  assert.match(r.stdout, /answer: npx site-kit studio reply/);
  assert.equal(JSON.parse(cli("comments", id, "--json").stdout).thread.length, 2);
  r = cli("done", id, "Сделано");
  assert.equal(r.status, 0); assert.match(r.stdout, /is done/);
  const after = JSON.parse(readFileSync(join(root, "design/comments", id + ".json"), "utf8"));
  assert.deepEqual([after.status, after.thread.length, after.thread[2].by], ["done", 3, "Claude"]);
  const list = JSON.parse(cli("comments", "--json").stdout);
  assert.equal(list.length, 2);
  const other = list.find((x) => x.id !== id).id;
  assert.equal(cli("resolve", other).status, 0);
  assert.equal(JSON.parse(cli("comments", other, "--json").stdout).status, "resolved");
  assert.match(cli("comments", "--open").stdout, /none \(open\)/);

  r = cli("reply", "c-20990101-0000-none", "x"); assert.equal(r.status, 1); assert.match(r.stderr, /no comment/);
  r = cli("reply", id); assert.equal(r.status, 2); assert.match(r.stderr, /usage/);
  r = cli("comment", "nowhere", "x"); assert.equal(r.status, 2); assert.match(r.stderr, /no page «nowhere»/);
  r = cli("comments", "--frob"); assert.equal(r.status, 2); assert.match(r.stderr, /no option --frob/);
});

test("parseArgs: words and options, a valued option takes the next word", () => {
  assert.deepEqual(parseArgs(["c-1", "two", "words", "--ops", "o-1,o-2", "--claude"]), { pos: ["c-1", "two", "words"], opt: { ops: "o-1,o-2", claude: true } });
  assert.deepEqual(parseArgs(["/", "--selector", ".a > .b", "--by=Tim"]).opt, { selector: ".a > .b", by: "Tim" });
  assert.deepEqual(parseArgs(["x", "--", "--not-an-option"]).pos, ["x", "--not-an-option"]);
  assert.throws(() => parseArgs(["--ops"]), /needs a value/);
});
