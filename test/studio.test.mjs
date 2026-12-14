// studio/: the JSON edits that keep every other byte, the CSS index and patches, the shoot's helpers, and the server
// on a small site of its own (its tokens build refuses a size over 100): edit, refusal, undo, redo, the patch Vite
// is kept from sending.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import http from "node:http";
import { setIn, getIn, spans, findKey } from "../studio/jsonedit.mjs";
import { indexCss, locate, normSelector, splitList } from "../studio/cssindex.mjs";
import { declsOf, diffDecls } from "../studio/patch.mjs";
import { settingsOf, boardsOf, boardOf, ROUTE, NAME } from "../studio/settings.mjs";
import { createServer, buildMessage } from "../studio/server.mjs";
import { loadConfig } from "../lib/config.mjs";

const SCALE = `{
  "$about": ["The sizes.", "Two lines."],
  "range": { "from": 320, "to": 1440, "height": { "from": 360, "to": 920 } },
  "ladder": { "steps": [[2, 24], [4, 64], [8, 128]] },
  "type": {
    "roles": {
      "type/h1":   { "px": [32, 64], "use": "titles" },
      "type/body": { "px": [16, 18] }
    },
    "relations": [["type/h1", "type/body"]]
  },
  "space": { "roles": { "gutter": { "px": [16, 40], "css": "--gutter" } } }
}
`;

test("jsonedit: a value changes and nothing else; the reverse edit gives the same bytes", () => {
  const a = setIn(SCALE, ["type", "roles", "type/h1", "px", 1], 72);
  assert.notEqual(a, SCALE);
  assert.equal(a.length, SCALE.length, "one number for another of the same length");
  assert.equal(a.replace('"px": [32, 72]', '"px": [32, 64]'), SCALE);
  assert.deepEqual(getIn(JSON.parse(a), ["type", "roles", "type/h1", "px"]), [32, 72]);
  assert.equal(setIn(a, ["type", "roles", "type/h1", "px", 1], 64), SCALE);
  const b = setIn(SCALE, ["range", "height", "to"], 1000);
  assert.match(b, /"to": 1000 \}/);
  assert.equal(setIn(b, ["range", "height", "to"], 920), SCALE);
  assert.throws(() => setIn(SCALE, ["type", "roles", "nope", "px", 0], 1));
  assert.ok(spans(SCALE).size > 10);
  assert.deepEqual(findKey({ colors: { ink: "#000", groups: { paper: "#fff" } } }, "paper"), ["colors", "groups", "paper"], "a colour by its name, at any depth");
  assert.equal(findKey(JSON.parse(SCALE), "$about"), null, "keys that start with $ are notes, not values");
});

test("cssindex: rules found by selector and at-rule, nesting followed, browser spellings matched", () => {
  const files = {
    "src/styles/a.css": `.card { color: red; }\n@media (min-width: 40em) {\n  .card__title, .tile h3 { font-size: var(--type-h1); }\n}\n.nav {\n  & a { color: blue; }\n  &:hover { color: green; }\n}\n@keyframes x { from { opacity: 0 } to { opacity: 1 } }\n`,
    "src/styles/b.css": `[data-ground="black"] .btn { color: white; }\n`,
  };
  const idx = indexCss(files);
  assert.equal(locate(idx, ".card")[0].line, 1);
  const t = locate(idx, ".card__title, .tile h3", ["@media (min-width: 40em)"])[0];
  assert.deepEqual([t.file, t.line, t.exact], ["src/styles/a.css", 3, true]);
  const one = locate(idx, ".card__title", ["@media (min-width: 40em)"])[0];
  assert.equal(one.line, 3); assert.equal(one.exact, false, "found by a selector of the list");
  assert.equal(locate(idx, ".nav a")[0].line, 6);
  assert.equal(locate(idx, ".nav:hover")[0].line, 7);
  assert.equal(locate(idx, '[data-ground=black] .btn')[0].file, "src/styles/b.css");
  assert.ok(!idx.some((e) => /^(from|to)$/.test(e.selector)), "keyframe steps are not rules");
  assert.equal(normSelector("a>b  +  c::before"), "a > b + c::before");
  assert.deepEqual(splitList(":is(a, b), c"), [":is(a, b)", "c"]);
});

test("patch: only values changed → the declarations; anything else → null", () => {
  const a = `/* gen */\n:root {\n  --a: 1px;\n  --b: clamp(1rem, calc(1rem + (var(--vp) - 20rem) * 4 / 1120), 2rem); /* note; with a semicolon */\n}\n@media (min-height: 40em) { :root { --a: 2px; } }\n`;
  assert.equal(declsOf(a).size, 3);
  assert.deepEqual(diffDecls(a, a), []);
  const b = a.replace("* 4 /", "* 8 /").replace("--a: 2px", "--a: 3px");
  assert.deepEqual(diffDecls(a, b), [
    { at: [], selector: ":root", prop: "--b", value: "clamp(1rem, calc(1rem + (var(--vp) - 20rem) * 8 / 1120), 2rem)" },
    { at: ["@media (min-height: 40em)"], selector: ":root", prop: "--a", value: "3px" },
  ]);
  assert.equal(diffDecls(a, a.replace("--a: 1px;", "--a: 1px; --c: 0;")), null, "a declaration added");
  assert.equal(diffDecls(a, a.replace(":root {", ".x {")), null, "a rule changed");
});

test("buildMessage: the error's lines, without node's stack", () => {
  const out = `file:///x/build/tokens.mjs:60\n  if (errors.length) throw new Error("…");\n\nError: design/ breaks its own rules:\n  type/h1 at 1440: 120 is over 100\n  type/body too\n    at check (file:///x:60:28)\n    at generate (file:///x:95:3)\n\nNode.js v22`;
  assert.equal(buildMessage(out), "design/ breaks its own rules:\ntype/h1 at 1440: 120 is over 100\ntype/body too");
  assert.equal(buildMessage("plain failure\n"), "plain failure");
});

/** a small site: a scale, colours, a tokens build that refuses a size over 100, a stylesheet, a template, boards */
async function site() {
  const root = mkdtempSync(join(tmpdir(), "kit-studio-"));
  for (const d of ["design/boards", "src/styles", "src/templates"]) mkdirSync(join(root, d), { recursive: true });
  writeFileSync(join(root, "design/scale.json"), SCALE);
  writeFileSync(join(root, "design/colors.json"), `{\n  "colors": {\n    "ink":   "#2d2f33",\n    "paper": "#ffffff"\n  }\n}\n`);
  writeFileSync(join(root, "tokens.mjs"), `import { readFileSync, writeFileSync } from "node:fs";
const sc = JSON.parse(readFileSync("design/scale.json", "utf8")), co = JSON.parse(readFileSync("design/colors.json", "utf8")).colors;
const errors = [];
for (const [n, r] of Object.entries(sc.type.roles)) if (r.px[1] > 100) errors.push(n + " at 1440: " + r.px[1] + " is over 100");
if (errors.length) throw new Error("design/ breaks its own rules:\\n  " + errors.join("\\n  "));
const lines = Object.entries(sc.type.roles).map(([n, r]) => "  --" + n.replace("/", "-") + ": clamp(" + r.px[0] / 16 + "rem, calc(" + r.px[0] / 16 + "rem + (var(--vp) - 20rem) * " + (r.px[1] - r.px[0]) + " / 1120), " + r.px[1] / 16 + "rem);");
for (const [n, v] of Object.entries(co)) lines.push("  --c-" + n + ": " + v + ";");
writeFileSync("src/styles/tokens.gen.css", "/* generated */\\n:root {\\n" + lines.join("\\n") + "\\n}\\n");
`);
  writeFileSync(join(root, "src/styles/card.css"), `.card__title { font-size: var(--type-h1); color: var(--c-ink); }\n`);
  writeFileSync(join(root, "src/templates/card.mjs"), "export const card = (p) => `<article class=\"card\"><h2 class=\"card__title\">${p.name}</h2></article>`;\n");
  writeFileSync(join(root, "design/boards/two.json"), JSON.stringify({ name: "Two", pages: ["", "nope/"], sizes: [{ w: 390, h: 844 }] }));
  writeFileSync(join(root, "site-kit.config.mjs"), `export default {
  name: "Test site",
  checks: { pages: [{ path: "", title: "Home" }, { path: "about/", title: "About" }, { path: "gone/", title: "Gone", status: 404 }], sizes: [{ w: 390, h: 844 }, { w: 1440, h: 900 }] },
  colours: { file: "design/colors.json" },
  studio: { tokens: ["node", "tokens.mjs"] },
};\n`);
  const cfg = await loadConfig(root);
  const api = createServer(cfg);
  await api.runTokens();
  const srv = http.createServer((req, res) => api.handle(req, res, req.url.split("?")[0].replace(/^\/api\//, "")));
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${srv.address().port}/api/`;
  const post = async (path, body = {}) => (await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  const get = async (path) => (await fetch(base + path)).json();
  const read = (p) => readFileSync(join(root, p), "utf8");
  return { root, cfg, api, post, get, read, base, close: () => { srv.close(); api.close(); } };
}

test("settings and boards: the working name in one place, pages without a status, a board's own pages and screens", async () => {
  const s = await site();
  try {
    const S = settingsOf(s.cfg);
    assert.equal(ROUTE, "/__studio/"); assert.equal(NAME, "Studio");
    assert.deepEqual(S.pages.map((p) => p.path), ["", "about/"], "the not-found page is not a frame");
    const all = boardsOf(S);
    assert.ok(all.default && all.two);
    assert.deepEqual(boardOf(S, all.default).pages, ["", "about/"]);
    const two = boardOf(S, all.two);
    assert.deepEqual(two.pages, [""], "a page the adapter does not list is left out");
    assert.deepEqual(two.sizes.map((z) => [z.w, z.h]), [[390, 844]]);
    assert.equal(boardOf(S, all.default).sizes.length, 2);
  } finally { s.close(); }
});

test("server: a commit is written as text and built; the build's patch; a refusal puts the file back; undo and redo across files", async () => {
  const s = await site();
  try {
    const st = await s.get("state");
    assert.equal(st.site, "Test site"); assert.equal(st.scaleFile, "design/scale.json");
    assert.deepEqual(st.colours.map((c) => c.name), ["ink", "paper"]);
    assert.equal(st.history.undo, null);
    const css0 = s.read("src/styles/tokens.gen.css");
    // the tokens are written only through ctx.commit («Make it real» takes this path)
    const ctx = s.api.ctx;
    const edit = async (file, path, value, label) => ({ ...(await ctx.commit([{ file, text: setIn(ctx.read(file), path, value) }], label)), history: ctx.history() });

    // an edit: only the value changes in the file; the stylesheet's change comes back as a patch
    const r1 = await edit("design/scale.json", ["type", "roles", "type/h1", "px", 1], 72, "h1 to 72");
    assert.equal(r1.ok, true);
    assert.equal(s.read("design/scale.json"), SCALE.replace('"px": [32, 64]', '"px": [32, 72]'));
    assert.equal(r1.hmr, false);
    assert.deepEqual(r1.patches.map((p) => [p.file, p.decls.map((d) => d.prop)]), [["src/styles/tokens.gen.css", ["--type-h1"]]]);
    assert.match(r1.patches[0].decls[0].value, /4\.5rem\)$/);
    assert.equal(r1.history.undo, "h1 to 72");
    // Vite is kept from sending the patched sheet once, then sends as usual
    const file = join(s.root, "src/styles/tokens.gen.css");
    assert.deepEqual(await s.api.hotUpdate(file, async () => readFileSync(file, "utf8")), []);
    assert.equal(await s.api.hotUpdate(file, async () => readFileSync(file, "utf8")), null);
    assert.equal(await s.api.hotUpdate(join(s.root, "src/styles/card.css"), async () => ""), null);

    // a colour, then a refusal: the build's message, and the file as it was
    const c = await edit("design/colors.json", ["colors", "paper"], "#fbfbf9", "paper");
    assert.equal(c.ok, true);
    assert.match(s.read("design/colors.json"), /"paper": "#fbfbf9"/);
    assert.equal((await s.post("scale", { edits: [] })).error, "no such endpoint", "no endpoint writes the tokens directly");
    const before = s.read("design/scale.json");
    const bad = await edit("design/scale.json", ["type", "roles", "type/h1", "px", 1], 120, "too big");
    assert.equal(bad.ok, false);
    assert.equal(bad.message, "design/ breaks its own rules:\ntype/h1 at 1440: 120 is over 100");
    assert.equal(s.read("design/scale.json"), before);
    assert.equal(bad.history.undo, "paper", "a refused edit is not in the history");

    // undo twice: both files exactly as they were; redo once
    assert.equal((await s.post("undo")).ok, true);
    assert.match(s.read("design/colors.json"), /"paper": "#ffffff"/);
    const u2 = await s.post("undo");
    assert.equal(u2.ok, true); assert.equal(u2.history.undo, null); assert.equal(u2.history.redo, "h1 to 72");
    assert.equal(s.read("design/scale.json"), SCALE);
    assert.equal(s.read("src/styles/tokens.gen.css"), css0);
    assert.equal((await s.post("undo")).ok, false);
    assert.equal((await s.post("redo")).ok, true);
    assert.match(s.read("design/scale.json"), /"px": \[32, 72\]/);
    // a file changed on disk since: that step is dropped, never written over
    writeFileSync(join(s.root, "design/scale.json"), SCALE);
    const lost = await s.post("undo");
    assert.equal(lost.ok, false); assert.match(lost.message, /changed on disk/);
    assert.equal(s.read("design/scale.json"), SCALE);
  } finally { s.close(); }
});

test("server: where a rule is written, the template that writes an element, boards saved as files", async () => {
  const s = await site();
  try {
    const w = await s.post("where", { rules: [{ selector: ".card__title", at: [] }, { selector: ".nope", at: [] }] });
    const hit = w.where[0][0]; assert.deepEqual([hit.file, hit.line, hit.exact], ["src/styles/card.css", 1, true]);
    assert.deepEqual(w.where[1], []);
    const t = await s.post("template", { classes: ["card__title"], context: ["card"] });
    assert.equal(t.hits[0].file, "src/templates/card.mjs"); assert.equal(t.hits[0].by, ".card__title");
    const saved = await s.post("board", { id: "mine", board: { name: "Mine", pages: ["about/"], sizes: [{ w: 1440, h: 900 }] } });
    assert.equal(saved.ok, true);
    assert.deepEqual(JSON.parse(s.read("design/boards/mine.json")).pages, ["about/"]);
    const badId = await s.post("board", { id: "../x", board: { pages: [""] } });
    assert.ok(badId.error, "a board's id is a plain name");
  } finally { s.close(); }
});

test("the plugin: development only, so a site's production build never sees it", async () => {
  const { studio } = await import("../studio/vite.js");
  const [p, guard] = studio({ root: tmpdir() });
  assert.equal(p.name, "site-kit-studio");
  // the build's guard: only in a build, never changes a page, refuses a page the dev server wrote with the source map
  assert.equal(guard.apply, "build");
  assert.equal(guard.transformIndexHtml.handler('<p class="a">x</p>', { path: "/index.html" }), undefined);
  assert.throws(() => guard.transformIndexHtml.handler('<p class="a" data-sk="src/t.mjs:1:2" data-sk-k="x">x</p>', { path: "/index.html" }), /source map/);
  assert.equal(p.apply, "serve");
  assert.equal(typeof p.configureServer, "function");
  assert.equal(typeof p.handleHotUpdate, "function");
  // round 2: it adds the prototype to every page the dev server serves; `apply: "serve"` keeps that out of a build too
  assert.equal(typeof p.transformIndexHtml.handler, "function");
  assert.equal(p.transform, undefined); assert.equal(p.generateBundle, undefined); assert.equal(p.renderChunk, undefined);
});

test("the plugin: a malformed address under the studio is answered 400, never thrown inside the dev server", async () => {
  const s = await site();
  s.close();
  const { studio } = await import("../studio/vite.js");
  const [p] = studio({ root: s.root });
  let mw = null, onClose = null;
  const warns = [];
  const server = {
    config: { logger: { warn: (m) => warns.push(m), info() {} } },
    httpServer: { once: (ev, fn) => { if (ev === "close") onClose = fn; } },
    ws: { on() {}, send() {}, clients: new Set() }, watcher: { add() {}, on() {} },
    middlewares: { use: (fn) => { mw = fn; } }, resolvedUrls: { local: ["http://localhost:5173/"] },
  };
  await p.configureServer(server);
  try {
    assert.equal(typeof mw, "function", warns.join("; "));
    const answer = (url) => new Promise((ok, fail) => {
      const res = { code: null, writeHead(c) { this.code = c; return this; }, end() { ok(this.code); }, setHeader() {} };
      Promise.resolve(mw({ url, method: "GET", headers: {} }, res, () => ok("next"))).catch(fail);
    });
    assert.equal(await answer(`${ROUTE}%`), 400);
    assert.equal(await answer(`${ROUTE}draft/%E0%A4%A`), 400);
    assert.equal(await answer("/about/"), "next", "the site's own pages pass by");
  } finally { onClose?.(); }
});

test("the plugin: the CSS update that tabs outside the studio still get after a patched edit", async () => {
  const { cssUpdates } = await import("../studio/vite.js");
  const page = { url: "/main.js", type: "js", importers: new Set() };
  const sheet = { url: "/styles/main.css", type: "css", importers: new Set([page]) };
  const linked = { url: "/styles/main.css?direct", type: "css", importers: new Set() };
  const part = { url: "/styles/tokens.gen.css", type: "css", importers: new Set([sheet]) };
  const ups = cssUpdates([linked, part], 7).map((u) => [u.type, u.path, u.timestamp]);
  assert.deepEqual(ups, [["css-update", "/styles/main.css?direct", 7], ["js-update", "/styles/main.css", 7]]);
});

test("cssindex: the rules that read a custom property, not those of a longer name", async () => {
  const { indexCss, usesOf } = await import("../studio/cssindex.mjs");
  const files = { "a.css": ".x {\n  font-size: var(--type-card-title);\n}\n.y { font: var(--type-card-title-big); }\n@media (min-width: 40em) {\n  .z { margin: calc(var( --type-card-title) / 2); }\n}\n" };
  const u = usesOf(files, indexCss(files), "--type-card-title");
  assert.deepEqual(u.map((x) => [x.selector, x.line, x.at]), [[".x", 2, []], [".z", 6, ["@media (min-width: 40em)"]]]);
});

test("request: a token's value at every screen (held by its height marked) and the rules that read it; no browser, still written", async () => {
  const { writeRequest } = await import("../studio/request.mjs");
  const root = mkdtempSync(join(tmpdir(), "sk-rq-"));
  const scale = { range: { from: 320, to: 1440, height: { from: 360, to: 920 } }, type: { roles: { "type/t": { px: [18, 24] } } } };
  const S = { requests: "r", pages: [{ path: "p/", title: "P" }], sizes: [{ w: 320, h: 568 }, { w: 1440, h: 900 }, { w: 1920, h: 1080 }], scale: "s.json", slug: "studio" };
  const shooter = { element: async () => null, why: () => "no browser", lastError: () => null };
  const r = await writeRequest({ root }, S, shooter, { note: "bigger", board: { pages: ["p/"] }, selection: { page: "p/", selector: "a", kind: ".a", frame: { w: 1440, h: 900 }, tokens: [{ css: "--type-t", role: "type/t", now: 23.8 }] } },
    { scale, uses: () => [{ selector: ".t", file: "t.css", line: 3, at: [] }, { selector: ".u", file: "u.css", line: 9, at: [] }] });
  assert.equal(r.ok, true); assert.equal(r.shots, 0); assert.equal(r.failed, 3); assert.equal(r.why, "no browser");
  const md = readFileSync(join(root, "r", r.id, "request.md"), "utf8");
  assert.match(md, /320×568 \*\*18\*\* · 1440×900 \*\*23\.8\*\* \(held by its height\) · 1920×1080 \*\*24\*\*/);
  assert.match(md, /Read by 2 rules in the site's CSS: changing the token changes all of them/);
  assert.match(md, /```bash\nnpx site-kit studio shoot --selector '\.a'\n```/);
  const json = JSON.parse(readFileSync(join(root, "r", r.id, "request.json"), "utf8"));
  assert.equal(json.selection.tokens[0].usedBy.length, 2);
});

test("request: the id is the date and the note in ASCII, a Russian note transliterated", async () => {
  const { writeRequest } = await import("../studio/request.mjs");
  const root = mkdtempSync(join(tmpdir(), "sk-rq-"));
  const S = { requests: "r", pages: [{ path: "", title: "H" }], sizes: [{ w: 320, h: 568 }], scale: "s.json", slug: "studio" };
  const shooter = { element: async () => null, why: () => "no browser", lastError: () => null };
  const id = async (note) => (await writeRequest({ root }, S, shooter, { note, board: { pages: [""] } }, {})).id;
  assert.match(await id("Заголовки карточек мельче пачек"), /^\d{4}-\d\d-\d\d-\d{6}-zagolovki-kartochek-melche-pachek$/);
  assert.match(await id("Make the titles bigger!"), /-make-the-titles-bigger$/);
  assert.match(await id("???"), /-request$/);
});

test("server: writes only from the studio's own page, as JSON, with numbers", async () => {
  const s = await site();
  try {
    const raw = (headers, body) => fetch(s.base + "board", { method: "POST", headers, body: JSON.stringify(body) });
    const edit = { id: "evil", board: { name: "Evil", pages: [], sizes: [] } };
    assert.equal((await raw({ "content-type": "text/plain" }, edit)).status, 415);
    assert.equal((await raw({ "content-type": "application/json", origin: "https://evil.example" }, edit)).status, 403);
    assert.equal((await raw({ "content-type": "application/json" }, { id: "../x", board: {} })).status, 400);
    assert.equal(existsSync(join(s.root, "design/boards/evil.json")), false);
  } finally { s.close(); }
});
