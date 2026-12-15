// The canvas document (CONTRACTS.md §9–§12): the studio's own folder, the canvas store and its routes, the undo
// journal (per author, semantic for the prototype, git's HEAD), the snapshots in refs/studio/work and round 2's move.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, readdirSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import http from "node:http";
import { settingsOf } from "../studio/settings.mjs";
import { createCanvas, slugOf, invalidObj } from "../studio/canvas/store.mjs";
import { createServer } from "../studio/server.mjs";
import { snapshot, snapshots, restore, REF, refOf } from "../studio/history.mjs";
import { migrate } from "../studio/migrate.mjs";
import { protoDiff, protoApply } from "../studio/undo.mjs";
import { format } from "../studio/proto/store.mjs";
import { loadConfig } from "../lib/config.mjs";

async function site({ studio = {}, git = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "kit-canvas-"));
  for (const d of ["design", "src/styles", "src/templates"]) mkdirSync(join(root, d), { recursive: true });
  writeFileSync(join(root, "design/scale.json"), `{ "range": { "from": 320, "to": 1440 }, "ladder": { "steps": [[2, 24]] }, "type": { "roles": {} } }\n`);
  writeFileSync(join(root, "design/colors.json"), `{ "colors": { "ink": "#2d2f33" } }\n`);
  writeFileSync(join(root, "src/styles/card.css"), `.card { color: var(--c-ink); }\n`);
  writeFileSync(join(root, "site-kit.config.mjs"), `export default {
  name: "Test site",
  checks: { pages: [{ path: "", title: "Home" }, { path: "catalog/", title: "Catalog" }], sizes: [{ w: 390, h: 844 }, { w: 1440, h: 900 }] },
  colours: { file: "design/colors.json" },
  studio: ${JSON.stringify({ tokens: ["node", "-e", "0"], ...studio })},
};\n`);
  if (git) {
    writeFileSync(join(root, ".gitignore"), "design/studio/\n");
    const g = (...a) => execFileSync("git", a, { cwd: root, stdio: "pipe" });
    g("init", "-q", "-b", "main"); g("config", "user.email", "t@example.com"); g("config", "user.name", "T");
    g("add", "-A"); g("commit", "-qm", "one");
  }
  return { root, cfg: await loadConfig(root) };
}

async function serve(cfg, options = {}) {
  const api = createServer(cfg, options);
  const srv = http.createServer((req, res) => api.handle(req, res, req.url.split("?")[0].replace(/^\/api\//, "")));
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${srv.address().port}/api/`;
  const events = [], ac = new AbortController();
  (async () => { try { const r = await fetch(base + "events", { signal: ac.signal }); const dec = new TextDecoder(); for await (const chunk of r.body) for (const m of dec.decode(chunk).matchAll(/^data: (.*)$/gm)) events.push(JSON.parse(m[1])); } catch {} })();
  while (!events.length) await new Promise((ok) => setTimeout(ok, 10));
  const post = async (path, body = {}) => { const r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
  const get = async (path) => { const r = await fetch(base + path); const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status, text: t, headers: r.headers }; } };
  const settle = () => new Promise((ok) => setTimeout(ok, 60));
  return { api, base, post, get, events, settle, close: () => { ac.abort(); srv.close(); api.close(); } };
}

test("settings: the studio's own folder by default; round 2's places kept when the adapter names them", () => {
  const S = settingsOf({ root: "/x", checks: {} });
  assert.equal(S.dir, "design/studio");
  assert.equal(S.prototype, "design/studio");
  assert.equal(S.comments, "design/studio/comments");
  assert.equal(S.canvas, "design/studio/canvas");
  const old = settingsOf({ root: "/x", studio: { prototype: "design/prototype", comments: "design/comments" } });
  assert.equal(old.prototype, "design/prototype"); assert.equal(old.comments, "design/comments"); assert.equal(old.canvas, "design/studio/canvas");
  assert.equal(settingsOf({ root: "/x", studio: { dir: ".studio" } }).comments, ".studio/comments");
});

test("the canvas: default pages are virtual, one per site page, frames in a row 72 px apart; the first change makes one real", async () => {
  const { root, cfg } = await site();
  const S = settingsOf(cfg), c = createCanvas(S);
  assert.equal(slugOf(""), "home"); assert.equal(slugOf("coffee/ethiopia-bekele/"), "coffee-ethiopia-bekele");
  const { pages } = c.pages();
  assert.deepEqual(pages.map((p) => [p.id, p.name, p.virtual, p.count]), [["site-home", "Home", true, 2], ["site-catalog", "Catalog", true, 2]]);
  const home = c.page("site-home");
  assert.deepEqual(home.objects.map((o) => [o.id, o.x, o.w, o.h, o.src.page]), [["site-home--390x844", 0, 390, 844, ""], ["site-home--1440x900", 462, 1440, 900, ""]]);
  assert.equal(existsSync(join(root, "design/studio/canvas/pages")), false, "nothing written by reading");
  // a frame moved: its page and both frames are written, then the move
  const r = c.apply([{ set: { id: "site-home--390x844", x: -500, y: 40 } }], { by: "Tim" });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(readdirSync(join(root, "design/studio/canvas/objects")).filter((f) => f.endsWith(".json")).sort(), ["site-home--1440x900.json", "site-home--390x844.json"]);
  assert.equal(c.page("site-home").page.virtual, undefined);
  assert.deepEqual(c.page("site-home").objects.find((o) => o.id === "site-home--390x844").x, -500);
  assert.equal(c.pages().pages[0].virtual, false);
  assert.deepEqual(r.written.map((f) => f.file).sort(), ["design/studio/canvas/objects/site-home--1440x900.json", "design/studio/canvas/objects/site-home--390x844.json", "design/studio/canvas/pages/site-home.json"]);
  assert.deepEqual(r.changed.map((f) => [f.file, JSON.parse(f.before).x, JSON.parse(f.after).x]), [["design/studio/canvas/objects/site-home--390x844.json", 0, -500]], "the step is the move only");
});

test("the canvas: objects of every type, sections, arrows tied to objects, pages renamed, moved, duplicated, removed", async () => {
  const { root, cfg } = await site();
  const c = createCanvas(settingsOf(cfg));
  const p = c.apply([{ page: { id: "p-mine000001", name: "Ideas", order: 0.5 } }], { by: "Tim" });
  assert.equal(p.ok, true, p.error);
  assert.deepEqual(c.pages().pages.map((x) => x.id), ["site-home", "p-mine000001", "site-catalog"]);
  const ops = [
    { put: { id: "s-sect000001", page: "p-mine000001", type: "section", x: 0, y: 0, w: 2000, h: 1200, name: "Hero options" } },
    { put: { id: "f-frame00001", page: "p-mine000001", type: "frame", x: 40, y: 80, w: 390, h: 844, src: { page: "catalog/" }, preset: "390x844", parent: "s-sect000001" } },
    { put: { id: "n-note000001", page: "p-mine000001", type: "note", x: 500, y: 80, w: 240, h: 120, text: "Why this one" } },
    { put: { id: "o-arrow00001", page: "p-mine000001", type: "arrow", x: 0, y: 0, w: 0, h: 0, points: [[500, 140], [430, 140]], head: "end", from: { id: "n-note000001" }, to: { id: "f-frame00001", side: "right" } } },
    { put: { id: "o-rect000001", page: "p-mine000001", type: "rect", x: 900, y: 80, w: 100, h: 60, fill: "#b190ec" } },
    { put: { id: "x-free000001", page: "p-mine000001", type: "free", x: 900, y: 300, w: 400, h: 300, html: "<svg viewBox='0 0 10 10'><circle cx='5' cy='5' r='4'/></svg>" } },
  ];
  assert.equal(c.apply(ops, { by: "Claude" }).ok, true);
  const objs = c.page("p-mine000001").objects;
  assert.equal(objs.length, 6);
  assert.ok(objs.every((o) => o.by === "Claude" && o.at));
  // all or nothing: a bad op writes nothing
  const before = readdirSync(join(root, "design/studio/canvas/objects")).length;
  const bad = c.apply([{ put: { id: "o-rect000002", page: "p-mine000001", type: "rect", x: 0, y: 0, w: 1, h: 1 } }, { put: { id: "o-bad", page: "p-mine000001", type: "blob", x: 0, y: 0, w: 1, h: 1 } }]);
  assert.equal(bad.ok, false); assert.match(bad.error, /bad id|unknown type/);
  assert.equal(readdirSync(join(root, "design/studio/canvas/objects")).length, before);
  assert.match(invalidObj({ id: "i-img0000001", page: "p-mine000001", type: "image", x: 0, y: 0, w: 1, h: 1, src: "https://evil.example/x.png" }), /assets/);
  assert.match(invalidObj({ id: "f-frame00002", page: "p-mine000001", type: "frame", x: 0, y: 0, w: 1, h: 1, src: { page: "" }, path: "//evil.example/" }), /path of the site/);
  // duplicate: new ids, the arrow tied to the copies, the section's child moved along
  const d = c.apply([{ duplicatePage: "p-mine000001", as: { name: "Ideas 2" } }], { by: "Tim" });
  assert.equal(d.ok, true, d.error);
  const pid = c.pages().pages.find((x) => x.name === "Ideas 2").id;
  const copy = c.page(pid).objects;
  assert.equal(copy.length, 6);
  const arrow = copy.find((o) => o.type === "arrow"), note = copy.find((o) => o.type === "note"), frame = copy.find((o) => o.type === "frame"), sect = copy.find((o) => o.type === "section");
  assert.equal(arrow.from.id, note.id); assert.equal(arrow.to.id, frame.id); assert.equal(arrow.to.side, "right"); assert.equal(frame.parent, sect.id);
  assert.ok(copy.every((o) => !objs.some((x) => x.id === o.id)));
  const order = c.pages().pages.map((x) => x.id);
  assert.deepEqual(order.slice(1, 3), ["p-mine000001", pid], "the copy right after its page");
  // a section removed lets its children go; an arrow tied to a removed object lets go
  assert.equal(c.apply([{ remove: "s-sect000001" }, { remove: "n-note000001" }]).ok, true);
  const left = c.page("p-mine000001").objects;
  assert.equal(left.find((o) => o.id === "f-frame00001").parent, undefined);
  assert.equal(left.find((o) => o.id === "o-arrow00001").from, undefined);
  // a page renamed and moved; a default page removed stays removed; a page of mine removed takes its objects
  assert.equal(c.apply([{ page: { id: "site-catalog", name: "Каталог", order: -1 } }]).ok, true);
  assert.deepEqual(c.pages().pages.slice(0, 1).map((x) => [x.id, x.name]), [["site-catalog", "Каталог"]]);
  assert.equal(c.apply([{ removePage: "site-catalog" }]).ok, true);
  assert.equal(c.pages().pages.some((x) => x.id === "site-catalog"), false);
  assert.equal(c.page("site-catalog"), null);
  assert.equal(c.apply([{ removePage: pid }]).ok, true);
  assert.equal(c.page(pid), null);
  assert.equal(readdirSync(join(root, "design/studio/canvas/objects")).filter((f) => f.endsWith(".json")).length, 5 - 1 + 2 - 2, "the copies gone with their page");
  // a broken file is listed and left alone
  writeFileSync(join(root, "design/studio/canvas/pages/p-broken00001.json"), "{ half");
  assert.deepEqual(c.pages().broken.map((b) => b.file), ["design/studio/canvas/pages/p-broken00001.json"]);
  assert.ok(readdirSync(join(root, "design/studio/canvas/objects")).every((f) => !f.endsWith(".tmp")), "no temporary files left");
});

test("the canvas: an op's ids never reach outside its folders; ids made in one go never collide (independent review)", async () => {
  const { root, cfg } = await site();
  const S = settingsOf(cfg), c = createCanvas(S);
  writeFileSync(join(root, "package.json"), "{}\n");
  mkdirSync(join(root, S.canvas, "pages"), { recursive: true });
  writeFileSync(join(root, S.canvas, "other.json"), "{}\n");
  for (const ops of [
    [{ remove: "../../../../package" }], [{ remove: "../../../package" }],
    [{ set: { id: "../../../../package", x: 1 } }],
    [{ removePage: "../../../../other" }], [{ removePage: "../other" }],
    [{ page: { id: "../escaped", name: "x" } }],
    [{ duplicatePage: "site-home", as: { id: "p-/../../../../escaped" } }],
    [{ put: { id: "../../x", page: "site-home", type: "rect", x: 0, y: 0, w: 1, h: 1 } }],
  ]) {
    const r = c.apply(ops, { by: "Claude" });
    assert.equal(r.ok, false, JSON.stringify(ops));
    assert.match(r.error, /bad/);
  }
  assert.ok(existsSync(join(root, "package.json")), "the site's package.json is still there");
  assert.ok(existsSync(join(root, S.canvas, "other.json")));
  assert.ok(!existsSync(join(root, "design/escaped.json")) && !existsSync(join(root, S.canvas, "escaped.json")));
  // 300 objects, copied 20 times in one process: every copy whole
  const put = [];
  for (let i = 0; i < 300; i++) put.push({ page: "site-home", type: "rect", x: i, y: 0, w: 1, h: 1 });
  assert.equal(c.apply(put, { by: "Claude" }).ok, true);
  const n0 = c.page("site-home").objects.length;
  for (let k = 0; k < 20; k++) {
    const r = c.apply([{ duplicatePage: "site-home" }], { by: "Tim" });
    assert.equal(r.ok, true, r.error);
    const copy = c.pages().pages.find((p) => p.id === r.pages.find((id) => id !== "site-home"));
    assert.equal(c.page(copy.id).objects.length, n0, `copy ${k} has every object`);
  }
  const ids = Array.from({ length: 5000 }, () => c.newId("rect"));
  assert.equal(new Set(ids).size, ids.length, "5,000 ids made at once are all different");
});

test("the canvas routes: pages, ops as one undo step each, the studio hears, a file on disk reaches it, free objects isolated", async () => {
  const { root, cfg } = await site();
  const s = await serve(cfg);
  try {
    const list = await s.get("canvas");
    assert.deepEqual(list.pages.map((p) => p.id), ["site-home", "site-catalog"]);
    const r = await s.post("canvas/ops", { label: "Move a frame", ops: [{ set: { id: "site-catalog--1440x900", x: 0, y: 1000 } }] });
    assert.equal(r.ok, true, r.error);
    await s.settle();
    const ev = s.events.filter((e) => e.type === "canvas");
    assert.ok(ev.some((e) => e.page === "site-catalog" && e.by === "studio" && e.ids.includes("site-catalog--1440x900")), JSON.stringify(ev));
    assert.equal(r.history.undo, "Move a frame");
    // Claude's step is left alone by ⌘Z; Tim's is undone even after it
    const cl = await s.post("canvas/ops", { by: "claude", label: "Claude's note", ops: [{ put: { id: "n-claude00001", page: "site-catalog", type: "note", x: 0, y: -200, w: 200, h: 80, text: "Look here" } }] });
    assert.equal(cl.ok, true, cl.error);
    assert.equal(cl.history.undo, "Move a frame", "the undo button names a person's step");
    const u = await s.post("undo");
    assert.equal(u.ok, true, u.message); assert.equal(u.label, "Move a frame");
    const page = await s.get("canvas/page?id=site-catalog");
    assert.equal(page.objects.find((o) => o.id === "site-catalog--1440x900").x, 462, "the frame back where it was");
    assert.ok(page.objects.some((o) => o.id === "n-claude00001"), "Claude's note stays");
    // the first change made the page real; undoing the change keeps it real (the frames back where they were)
    assert.equal(existsSync(join(root, "design/studio/canvas/pages/site-catalog.json")), true, "the page stays real");
    const redo = await s.post("redo"); assert.equal(redo.ok, true, redo.message);
    // a file written by an agent reaches the studio
    const n0 = s.events.length;
    const f = join(root, "design/studio/canvas/objects/o-disk00000001.json");
    writeFileSync(f, JSON.stringify({ id: "o-disk00000001", page: "site-home", type: "rect", x: 0, y: 0, w: 10, h: 10, by: "Claude" }));
    await s.api.onFile(f); await s.settle();
    assert.ok(s.events.slice(n0).some((e) => e.type === "canvas" && e.page === "site-home" && e.by === "disk" && e.ids.includes("o-disk00000001")));
    // our own writes are not announced twice
    const n1 = s.events.length;
    await s.api.onFile(join(root, "design/studio/canvas/objects/n-claude00001.json")); await s.settle();
    assert.equal(s.events.slice(n1).filter((e) => e.type === "canvas").length, 0);
    // a free object: its page, with a policy that loads nothing from outside the site
    assert.equal((await s.post("canvas/ops", { by: "claude", ops: [{ put: { id: "x-free000001", page: "site-home", type: "free", x: 0, y: 0, w: 100, h: 100, html: "<p id=hi>hi</p><script>fetch('https://evil.example')</script>" } }] })).ok, true);
    const fr = await fetch(s.base + "canvas/free/x-free000001");
    assert.equal(fr.status, 200);
    assert.match(fr.headers.get("content-security-policy"), /default-src 'none'.*connect-src 'none'/);
    assert.match(fr.headers.get("content-security-policy"), /sandbox allow-scripts/, "opened on its own, still on no origin of the studio's");
    assert.match(await fr.text(), /<p id=hi>/);
    assert.equal((await fetch(s.base + "canvas/free/../../server.mjs")).status, 404);
    // an asset: stored under a safe name, served with a policy that runs nothing
    const a = await s.post("canvas/asset", { name: "../My Photo.PNG", data: Buffer.from("png!").toString("base64") });
    assert.equal(a.ok, true); assert.match(a.src, /^assets\/my-photo-[0-9a-f]{6}\.png$/);
    const ar = await fetch(s.base + "canvas/" + a.src);
    assert.equal(ar.status, 200); assert.equal(await ar.text(), "png!"); assert.match(ar.headers.get("content-security-policy"), /sandbox/);
    assert.equal((await s.post("canvas/asset", { name: "x.html", data: "PGgxPg==" })).ok, false);
    // a picture of 3.2 MB (4.3 million characters of JSON) goes in; one over 10 MB is told the limit (413)
    const big = await s.post("canvas/asset", { name: "big.png", data: Buffer.alloc(3.2e6, 7).toString("base64") });
    assert.equal(big.ok, true, big.error);
    const huge = await s.post("canvas/asset", { name: "huge.png", data: Buffer.alloc(11e6, 7).toString("base64") });
    assert.equal(huge.status, 413); assert.match(huge.error, /10 MB/);
    // a path named like an object's own keys gets the usual limit too (the second review: «constructor» read without one)
    for (const path of ["constructor", "toString", "__proto__"]) {
      const r = await s.post(path, { data: "x".repeat(4.2e6) });
      assert.equal(r.status, 413, `${path}: ${r.status}`);
    }
    // refused ops say why and change nothing
    const bad = await s.post("canvas/ops", { ops: [{ remove: "o-nothing0001" }] });
    assert.equal(bad.status, 400); assert.match(bad.error, /no object/);
  } finally { s.close(); }
});

test("undo: a person's prototype step undone after Claude wrote to the same file (semantic, not «changed on disk»)", async () => {
  const before = format({ version: 1, ops: [{ id: "o-a", kind: "text", target: { p: 1 }, text: "A" }] });
  const after = format({ version: 1, ops: [{ id: "o-a", kind: "text", target: { p: 1 }, text: "A" }, { id: "o-tim", kind: "text", target: { p: 2 }, text: "Tim" }] });
  const d = protoDiff(before, after);
  assert.deepEqual(d.added.map((o) => o.id), ["o-tim"]); assert.deepEqual(d.removed, []);
  const now = format({ version: 1, ops: [...JSON.parse(after).ops, { id: "o-claude", kind: "text", target: { p: 3 }, text: "C" }] });
  assert.deepEqual(JSON.parse(protoApply(now, d, "undo", format)).ops.map((o) => o.id), ["o-a", "o-claude"]);
  assert.deepEqual(JSON.parse(protoApply(protoApply(now, d, "undo", format), d, "redo", format)).ops.map((o) => o.id), ["o-a", "o-claude", "o-tim"]);
  // a removal undone comes back where it stood
  const rm = protoDiff(after, format({ version: 1, ops: [JSON.parse(after).ops[1]] }));
  assert.deepEqual(JSON.parse(protoApply(format({ version: 1, ops: [JSON.parse(after).ops[1]] }), rm, "undo", format)).ops.map((o) => o.id), ["o-a", "o-tim"]);
  // through the server
  const { root, cfg } = await site();
  const s = await serve(cfg);
  try {
    assert.equal((await s.post("proto/ops", { add: [{ kind: "text", target: { p: 2 }, text: "Tim" }], label: "Tim's text" })).ok, true);
    assert.equal((await s.post("proto/ops", { by: "claude", add: [{ kind: "text", target: { p: 3 }, text: "C" }], label: "Claude's text" })).ok, true);
    const u = await s.post("undo");
    assert.equal(u.ok, true, u.message); assert.equal(u.label, "Tim's text");
    const ops = JSON.parse(readFileSync(join(root, "design/studio/prototype.json"), "utf8")).ops;
    assert.deepEqual(ops.map((o) => o.text), ["C"], "Claude's op stays, Tim's is gone");
    assert.equal((await s.post("undo")).ok, false, "Claude's step is not undone by ⌘Z");
  } finally { s.close(); }
});

test("undo: when git's HEAD moves, the steps on files it changed are dropped and the next undo says so once", async () => {
  const { root, cfg } = await site({ git: true });
  const s = await serve(cfg);
  const g = (...a) => execFileSync("git", a, { cwd: root, stdio: "pipe" }).toString();
  try {
    // a step on a tracked file (the colours, through «make it real»'s commit path) and one in the studio's folder
    await s.api.ctx.commit([{ file: "design/colors.json", text: `{ "colors": { "ink": "#000000" } }\n` }], "Ink darker");
    assert.equal((await s.post("canvas/ops", { label: "Move", ops: [{ set: { id: "site-home--390x844", x: 10 } }] })).ok, true);
    // a checkout that changes the colours file
    g("stash", "-q"); g("checkout", "-q", "-b", "other"); writeFileSync(join(root, "design/colors.json"), `{ "colors": { "ink": "#111111" } }\n`); g("commit", "-qam", "two"); g("checkout", "-q", "main");
    g("checkout", "-q", "other");
    const u = await s.post("undo");
    assert.equal(u.ok, true, u.message); assert.equal(u.label, "Move"); assert.match(u.note, /HEAD moved.*1 step/);
    const u2 = await s.post("undo");
    assert.equal(u2.ok, false); assert.doesNotMatch(u2.message, /HEAD/, "said once");
    assert.equal(readFileSync(join(root, "design/colors.json"), "utf8"), `{ "colors": { "ink": "#111111" } }\n`, "git's file never written over");
  } finally { s.close(); }
});

test("snapshots: refs/studio/work keeps the studio's folder; git status, the index and the branch untouched; restore", async () => {
  const { root, cfg } = await site({ git: true });
  const S = settingsOf(cfg);
  const g = (...a) => execFileSync("git", a, { cwd: root, stdio: "pipe" }).toString().trim();
  const c = createCanvas(S);
  c.apply([{ page: { id: "p-mine000001", name: "One" } }]);
  const statusBefore = g("status", "--porcelain"), headBefore = g("rev-parse", "HEAD");
  const a = snapshot(S, "first");
  assert.equal(a.ok, true, a.error); assert.ok(a.sha);
  assert.equal(snapshot(S, "again").skipped, "unchanged");
  c.apply([{ page: { id: "p-mine000002", name: "Two" } }]);
  // the migration's mark, made after the first snapshot, is never taken away by restoring it (the second review)
  writeFileSync(join(root, "design/studio/.migrated"), "looked once\n");
  const b = snapshot(S, "second");
  assert.equal(g("status", "--porcelain"), statusBefore); assert.equal(g("rev-parse", "HEAD"), headBefore);
  assert.equal(g("diff", "--cached", "--name-only"), "");
  assert.equal(g("rev-parse", REF), b.sha);
  const list = snapshots(S);
  assert.deepEqual(list.map((x) => x.label), ["second", "first"]);
  assert.equal(list[0].files, 3, "two pages and the mark");
  // the studio's work survives a checkout of an old commit and back, and a pull --rebase
  g("checkout", "-q", "--detach", "HEAD"); g("checkout", "-q", "main");
  assert.equal(existsSync(join(root, "design/studio/canvas/pages/p-mine000002.json")), true);
  const dry = restore(S, 2, { dryRun: true });
  assert.deepEqual(dry.remove, ["design/studio/canvas/pages/p-mine000002.json"]);
  const r = restore(S, "2");
  assert.equal(r.ok, true, r.error);
  assert.equal(existsSync(join(root, "design/studio/canvas/pages/p-mine000002.json")), false);
  assert.equal(existsSync(join(root, "design/studio/.migrated")), true, "the migration's mark stays");
  assert.equal(r.before, b.sha, "the state before a restore is kept (here the latest snapshot already is it)");
  // the server takes snapshots by itself after a change
  const s = await serve(cfg, { snapshotEvery: 50 });
  try {
    await s.post("canvas/ops", { ops: [{ page: { id: "p-mine000003", name: "Three" } }] });
    await new Promise((ok) => setTimeout(ok, 400));
    assert.ok(g("ls-tree", "-r", "--name-only", REF).includes("design/studio/canvas/pages/p-mine000003.json"));
  } finally { s.close(); }
  // a linked worktree of the same repository keeps its own snapshots (independent review: they were interleaved)
  const wt = mkdtempSync(join(tmpdir(), "kit-canvas-wt-"));
  rmSync(wt, { recursive: true, force: true });
  g("worktree", "add", "-q", "--detach", wt);
  const S2 = { ...S, root: wt };
  assert.equal(refOf(root), REF); assert.match(refOf(wt), /^refs\/studio\/work-./);
  mkdirSync(join(wt, "design/studio"), { recursive: true }); writeFileSync(join(wt, "design/studio/x.json"), "{}");
  const w = snapshot(S2, "in the worktree");
  assert.equal(w.ok, true, w.error);
  assert.deepEqual(snapshots(S2).map((x) => x.label), ["in the worktree"], "the worktree sees only its own");
  assert.ok(!snapshots(S).some((x) => x.label === "in the worktree"), "the main checkout does not see it");
  g("worktree", "remove", "--force", wt);
  // no git: nothing, quietly
  const { cfg: plain } = await site();
  assert.equal(snapshot(settingsOf(plain)).ok, false);
});

test("migration: round 2's prototype, drafts and comments are copied into the studio's folder once; the old files stay", async () => {
  const { root, cfg } = await site();
  mkdirSync(join(root, "design/prototype/drafts/home-b"), { recursive: true });
  writeFileSync(join(root, "design/prototype/prototype.json"), format({ version: 1, ops: [{ id: "o-1", kind: "text", target: { p: 1 }, text: "x" }] }));
  writeFileSync(join(root, "design/prototype/drafts/home-b/draft.json"), "{}");
  mkdirSync(join(root, "design/comments")); writeFileSync(join(root, "design/comments/c-20261201-1200-a.json"), "{}");
  const S = settingsOf(cfg);
  const line = migrate(S);
  assert.match(line, /moved round 2's work into design\/studio\/.*the prototype.*1 draft file.*1 comment/);
  assert.equal(readFileSync(join(root, "design/studio/prototype.json"), "utf8"), readFileSync(join(root, "design/prototype/prototype.json"), "utf8"));
  assert.ok(existsSync(join(root, "design/studio/drafts/home-b/draft.json")));
  assert.ok(existsSync(join(root, "design/studio/comments/c-20261201-1200-a.json")));
  assert.ok(existsSync(join(root, "design/prototype/prototype.json")), "the old file left for git");
  assert.equal(migrate(S), null, "once");
  // once for good: the prototype undone to nothing (its file removed) and every comment deleted stay so at the next start
  rmSync(join(root, "design/studio/prototype.json")); rmSync(join(root, "design/studio/comments"), { recursive: true });
  assert.equal(migrate(S), null, "round 2's old work does not come back");
  assert.ok(!existsSync(join(root, "design/studio/prototype.json")) && !existsSync(join(root, "design/studio/comments")));
  // an adapter that names round 2's places keeps them: nothing moves
  const { root: r2, cfg: c2 } = await site({ studio: { prototype: "design/prototype", comments: "design/comments" } });
  mkdirSync(join(r2, "design/prototype")); writeFileSync(join(r2, "design/prototype/prototype.json"), format({ version: 1, ops: [] }));
  assert.equal(migrate(settingsOf(c2)), null);
  rmSync(r2, { recursive: true, force: true });
});
