// The canvas on the command line (CONTRACTS.md §17; comment 48): an agent's pages, notes, frames, a diagram of boxes
// and arrows and a free page of its own, written straight into the folder when no dev server runs, and through the
// running one when it does (one undo step each, marked as Claude's; the open canvas is told at once). New objects
// never land on what is already there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import http from "node:http";
import { loadConfig } from "../lib/config.mjs";
import { createServer } from "../studio/server.mjs";
import { ROUTE, settingsOf } from "../studio/settings.mjs";
import { run, placeNear, placeFree, arrowPoints } from "../studio/commands/canvas.mjs";

async function site() {
  const root = mkdtempSync(join(tmpdir(), "kit-canvas-cli-"));
  for (const d of ["design", "src/styles"]) mkdirSync(join(root, d), { recursive: true });
  writeFileSync(join(root, "design/scale.json"), `{ "range": { "from": 320, "to": 1440 }, "ladder": { "steps": [[2, 24]] }, "type": { "roles": {} } }\n`);
  writeFileSync(join(root, "design/colors.json"), `{ "colors": { "ink": "#2d2f33" } }\n`);
  writeFileSync(join(root, "site-kit.config.mjs"), `export default {
  name: "Test site",
  checks: { pages: [{ path: "", title: "Home" }, { path: "catalog/", title: "Catalog" }], sizes: [{ w: 390, h: 844 }, { w: 1440, h: 900 }] },
  colours: { file: "design/colors.json" },
  studio: { tokens: ["node", "-e", "0"] },
};\n`);
  return { root, cfg: await loadConfig(root) };
}

/** run the command, its printed lines and exit code */
async function cli(cfg, ...args) {
  const out = [], err = [], log = console.log, error = console.error;
  console.log = (...a) => out.push(a.join(" ")); console.error = (...a) => err.push(a.join(" "));
  try { const code = await run("canvas", args, cfg); return { code, out, err, id: out[out.length - 1] }; } finally { console.log = log; console.error = error; }
}
const objFile = (root, id) => JSON.parse(readFileSync(join(root, "design/studio/canvas/objects", id + ".json"), "utf8"));
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test("placing: beside an object without covering another; under everything; an arrow from facing sides", () => {
  const a = { id: "a", x: 0, y: 0, w: 200, h: 100 }, b = { id: "b", x: 280, y: 0, w: 200, h: 100 };
  const p = placeNear([a, b], a, { w: 200, h: 100 }, { side: "right", gap: 80 });
  assert.ok(!overlap({ ...p, w: 200, h: 100 }, b), "not over b, which is where «right of a» would be");
  assert.equal(p.x, 280); assert.ok(p.y >= 180);
  assert.deepEqual(placeFree([a, b], { w: 10, h: 10 }), { x: 0, y: 260 });
  assert.deepEqual(placeFree([], { w: 10, h: 10 }), { x: 0, y: 0 });
  const r = arrowPoints(a, b);
  assert.deepEqual(r.points, [[200, 50], [280, 50]]); assert.equal(r.from, "right"); assert.equal(r.to, "left");
  const d = arrowPoints(a, { id: "c", x: 0, y: 300, w: 200, h: 100 });
  assert.deepEqual(d.points, [[100, 100], [100, 300]]); assert.equal(d.from, "bottom");
});

test("without a dev server: a page, a note, a diagram, a frame, a free page, set and rm, straight into the folder", async () => {
  const s = await site();
  try {
    // no studio of this site answers (a wrong --url is not taken for the folder: SITE_KIT_STUDIO_URL points nowhere)
    process.env.SITE_KIT_STUDIO_URL = "http://127.0.0.1:9/";
    const pages = await cli(s.cfg, "pages");
    assert.equal(pages.code, 0);
    assert.match(pages.out.join("\n"), /site-home .*Home .*not changed yet/);
    assert.match(pages.out.join("\n"), /no dev server of this site is running/);

    const pg = await cli(s.cfg, "page", "new", "Claude: the menu");
    assert.equal(pg.code, 0); const pid = pg.id; assert.match(pid, /^p-/);
    const n1 = await cli(s.cfg, "note", pid, "Why the menu moves");
    const box1 = await cli(s.cfg, "add", pid, "rect", "--name", "Catalog", "--near", n1.id, "--side", "right");
    const box2 = await cli(s.cfg, "add", pid, "rect", "--name", "Coffee", "--near", box1.id, "--side", "right");
    const arrow = await cli(s.cfg, "arrow", pid, "--from", box1.id, "--to", box2.id, "--label", "opens");
    const frame = await cli(s.cfg, "frame", pid, "catalog/", "--preset", "390x844");
    writeFileSync(join(s.root, "diagram.html"), "<!doctype html><svg width=200 height=100><circle cx=50 cy=50 r=40 /></svg>");
    const free = await cli(s.cfg, "add", pid, "free", "--html", join(s.root, "diagram.html"), "--name", "Flow");
    for (const r of [n1, box1, box2, arrow, frame, free]) assert.equal(r.code, 0, r.err.join("\n"));

    const objs = [n1, box1, box2, frame, free].map((r) => objFile(s.root, r.id));
    for (const o of objs) assert.equal(o.by, "Claude");
    for (let i = 0; i < objs.length; i++) for (let j = i + 1; j < objs.length; j++) assert.ok(!overlap(objs[i], objs[j]), `${objs[i].type} and ${objs[j].type} do not overlap`);
    const ar = objFile(s.root, arrow.id);
    assert.deepEqual([ar.from.id, ar.to.id, ar.label], [box1.id, box2.id, "opens"]);
    assert.deepEqual(objFile(s.root, frame.id).src, { page: "catalog/" });
    assert.match(objFile(s.root, free.id).html, /<circle/);

    const ls = await cli(s.cfg, "ls", pid);
    assert.equal(ls.out.length, 6);
    assert.equal((await cli(s.cfg, "set", box1.id, "fill=#b190ec", "w=240")).code, 0);
    assert.deepEqual([objFile(s.root, box1.id).fill, objFile(s.root, box1.id).w], ["#b190ec", 240]);
    assert.equal((await cli(s.cfg, "rm", box2.id)).code, 0);
    assert.equal(existsSync(join(s.root, "design/studio/canvas/objects", box2.id + ".json")), false);
    assert.equal(objFile(s.root, arrow.id).to, undefined, "an arrow tied to a removed object lets go");

    // made for a comment pinned on the canvas: it says so and sits beside the pin
    const cid = "c-20261215-1900-why-this";
    mkdirSync(join(s.root, "design/studio/comments"), { recursive: true });
    writeFileSync(join(s.root, "design/studio/comments", cid + ".json"), JSON.stringify({ id: cid, by: "Tim", page: "", where: { canvas: pid, x: 3000, y: 2000 }, forClaude: true, status: "open", thread: [{ id: "t-1", by: "Tim", text: "why?" }] }));
    const ans = await cli(s.cfg, "note", pid, "Because the column is narrow there", "--comment", cid);
    assert.equal(ans.code, 0, ans.err.join("\n"));
    const an = objFile(s.root, ans.id);
    assert.equal(an.comment, cid);
    assert.deepEqual([an.x, an.y], [3000 + 24 + 40, 2000], "beside the pin");
    assert.equal((await cli(s.cfg, "note", pid, "x", "--comment", "c-20261215-1900-nope")).code, 1);

    // refusals say why, and write nothing
    const bad = await cli(s.cfg, "frame", pid, "nowhere/");
    assert.equal(bad.code, 1); assert.match(bad.err[0], /the site has no page «nowhere\/»/);
    const nope = await cli(s.cfg, "note", "p-missing", "x");
    assert.equal(nope.code, 1); assert.match(nope.err[0], /no canvas page p-missing/);
  } finally { delete process.env.SITE_KIT_STUDIO_URL; rmSync(s.root, { recursive: true, force: true }); }
});

test("with the dev server running: through its API, one step each, marked as Claude's, the canvas told at once", async () => {
  const s = await site();
  const api = createServer(s.cfg);
  const srv = http.createServer((req, res) => api.handle(req, res, req.url.split("?")[0].replace(ROUTE + "api/", "")));
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const events = [], ac = new AbortController();
  (async () => { try { const r = await fetch(url + ROUTE.slice(1) + "api/events", { signal: ac.signal }); const dec = new TextDecoder(); for await (const c of r.body) for (const m of dec.decode(c).matchAll(/^data: (.*)$/gm)) events.push(JSON.parse(m[1])); } catch {} })();
  try {
    while (!events.length) await new Promise((ok) => setTimeout(ok, 10));
    process.env.SITE_KIT_STUDIO_URL = url;
    const n = await cli(s.cfg, "note", "site-catalog", "Claude was here", "--near", "site-catalog--1440x900", "--side", "below");
    assert.equal(n.code, 0, n.err.join("\n"));
    await new Promise((ok) => setTimeout(ok, 80));
    const ev = events.find((e) => e.type === "canvas" && e.ids?.includes(n.id));
    assert.ok(ev, "the open canvas is told"); assert.equal(ev.by, "Claude");
    const note = objFile(s.root, n.id);
    assert.equal(note.page, "site-catalog"); assert.ok(note.y >= 900, "below the frame, not over it");
    // Tim's ⌘Z does not take Claude's step: the server's history shows no person's step to undo
    const st = await (await fetch(url + ROUTE.slice(1) + "api/state")).json();
    assert.equal(st.root, settingsOf(s.cfg).root);
    assert.equal(st.history.undo, null);
    // a studio of another site at the address is not taken for this one
    process.env.SITE_KIT_STUDIO_URL = url;
    const other = await site();
    try {
      const r = await cli(other.cfg, "pages");
      assert.match(r.out.join("\n"), /no dev server of this site is running/);
    } finally { rmSync(other.root, { recursive: true, force: true }); }
  } finally { delete process.env.SITE_KIT_STUDIO_URL; ac.abort(); srv.close(); api.close(); rmSync(s.root, { recursive: true, force: true }); }
});
