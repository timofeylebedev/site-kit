// studio/drafts.mjs, its routes and its commands: options of a section and of a page, drafts, new pages, kept and
// discarded, on a small site of their own whose pages carry the source map (data-sk, data-sk-k, data-sk-item). The
// browser test (SITE_KIT_BROWSER=1) serves them from a real Vite dev server with the studio's plugin: an option looks
// exactly like its original, an edit to its file reloads it, and the server's events tell the board.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync, readdirSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import http from "node:http";
import { loadConfig } from "../lib/config.mjs";
import { draftsStore, sameSection, select, normPage, slugOf, dress, serve, findNode, anchorOfNode, looksLikeSelector, viteRootOf, draftOf } from "../studio/drafts.mjs";
import { createServer } from "../studio/server.mjs";
import { run } from "../studio/commands/drafts.mjs";
import { parse } from "parse5";
import { settingsOf } from "../studio/settings.mjs";
import protoRoutes, { targetPage } from "../studio/routes/proto.mjs";

const sk = (file, line, k) => ` data-sk="src/templates/${file}:${line}:1" data-sk-k="${k}"`;
const LAYOUT = (main, title = "Home — Test") => `<!doctype html>
<html lang="ru" data-root="./">
<head>
<meta charset="utf-8">
<title>${title}</title>
<link rel="stylesheet" href="/styles/main.css">
</head>
<body${sk("layout.mjs", 1, "page|body|0")}>
<header class="nav"${sk("layout.mjs", 2, "navbar|header.nav|0")}><a class="nav__logo" href="./"${sk("layout.mjs", 3, "navbar|a.nav__logo|0")}><svg data-icon="logo"></svg></a></header>
${main}
<footer class="footer"${sk("layout.mjs", 9, "footer|footer.footer|0")}><p${sk("layout.mjs", 10, "footer|p|0")}>QQ</p></footer>
</body>
</html>
`;
const HOME_MAIN = `<main id="main" class="home"${sk("layout.mjs", 5, "page|main|0")}>
<section class="hero" data-ground="black"${sk("home.mjs", 1, "hero|section.hero|0")}>
  <h1 class="hero__title"${sk("home.mjs", 2, "hero|h1.hero__title|0")}>Кофе свежей обжарки</h1>
  <ul class="hero__links"${sk("home.mjs", 3, "hero|ul.hero__links|0")}>
    <li data-sk-item="data/site.json#/hero/links/0" data-sk-ik="0=Каталог"${sk("home.mjs", 4, "hero|li|0")}><a href="catalog/"${sk("home.mjs", 4, "hero|a|0")}>Каталог</a></li>
    <li data-sk-item="data/site.json#/hero/links/1" data-sk-ik="0=Контакты"${sk("home.mjs", 4, "hero|li|0")}><a href="#contacts"${sk("home.mjs", 4, "hero|a|0")}>Контакты</a></li>
  </ul>
</section>
<section class="section promo" data-ground="paper"${sk("home.mjs", 8, "promo|section.section.promo|0")}><h2 class="promo__title"${sk("home.mjs", 9, "promo|h2.promo__title|0")}>Скидка</h2><p class="card"${sk("home.mjs", 10, "promo|p.card|0")}>a</p><p class="card"${sk("home.mjs", 10, "promo|p.card|0")}>b</p></section>
</main>`;
const CSS = `* { margin: 0; } body { font: 16px/1.4 sans-serif; } .hero { background: #111; color: #fff; padding: 40px; } .hero__title { font-size: 40px; }
.hero__links { display: flex; gap: 12px; list-style: none; padding: 0; } .promo { padding: 24px; } .card { display: inline-block; width: 120px; }
.nav { height: 48px; } .nav svg { width: 24px; height: 24px; } .footer { padding: 20px; }\n`;

function site() {
  const root = mkdtempSync(join(tmpdir(), "sk-drafts-"));
  for (const d of ["src/catalog", "src/styles", "src/templates", "design", "data"]) mkdirSync(join(root, d), { recursive: true });
  writeFileSync(join(root, "src/index.html"), LAYOUT(HOME_MAIN));
  writeFileSync(join(root, "src/catalog/index.html"), LAYOUT(`<main id="main"${sk("layout.mjs", 5, "page|main|0")}><h1${sk("catalog.mjs", 1, "catalog|h1|0")}>Каталог</h1><a href="../"${sk("catalog.mjs", 2, "catalog|a|0")}>home</a></main>`, "Каталог — Test").replace('href="./"', 'href="../"'));
  writeFileSync(join(root, "src/styles/main.css"), CSS);
  writeFileSync(join(root, "design/scale.json"), JSON.stringify({ range: { from: 320, to: 1440 }, type: { roles: {} } }));
  writeFileSync(join(root, "site-kit.config.mjs"), `export default {
  name: "Test site",
  checks: { pages: [{ path: "", title: "Home" }, { path: "catalog/", title: "Catalog" }], sizes: [{ w: 390, h: 844 }, { w: 1440, h: 900 }] },
  studio: { prototype: "design/prototype", comments: "design/comments" },   // round 2's places, named (the default is design/studio: test/studio-canvas.test.mjs)
};\n`);
  return root;
}
const read = (root, p) => readFileSync(join(root, p), "utf8");

test("drafts: names, pages and the small selector engine", () => {
  assert.equal(normPage("home"), ""); assert.equal(normPage("/"), ""); assert.equal(normPage(""), "");
  assert.equal(normPage("catalog"), "catalog/"); assert.equal(normPage("/coffee/x/index.html"), "coffee/x/");
  assert.equal(slugOf("Подарочные наборы"), "podarochnye-nabory");
  assert.equal(slugOf("Big title!"), "big-title");
  const doc = parse(LAYOUT(HOME_MAIN), { sourceCodeLocationInfo: true });
  assert.equal(select(doc, ".hero").length, 1);
  assert.equal(select(doc, "main > section").length, 2);
  assert.equal(select(doc, "main section:nth-of-type(2)")[0].attrs.find((a) => a.name === "class").value, "section promo");
  assert.equal(select(doc, "body > section").length, 0, "«>» is a child, not a descendant");
  assert.equal(select(doc, "[data-ground=black] li").length, 2);
  assert.equal(select(doc, "#main .card:last-child")[0].childNodes[0].value, "b");
  assert.equal(select(doc, ".hero__title, .promo__title").length, 2);
  assert.throws(() => select(doc, "a ~ b"), /can't read the selector/);
  assert.ok(looksLikeSelector(".hero") && looksLikeSelector("section") && looksLikeSelector("main > section"));
  assert.ok(!looksLikeSelector("hero") && !looksLikeSelector("calm"));
});

test("drafts: an anchor in a parsed page (k, items outermost first, n) finds its element after the list is reordered", () => {
  const html = LAYOUT(HOME_MAIN);
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const a2 = select(doc, ".hero__links li:nth-of-type(2) a")[0];
  const anc = anchorOfNode(doc, a2, "");
  assert.equal(anc.k, "hero|a|0");
  assert.deepEqual(anc.items, [{ ptr: "data/site.json#/hero/links/1", ik: "0=Контакты" }]);
  assert.equal(anc.n, 0, "the only hero|a inside its item");
  assert.equal(anc.text, "Контакты");
  assert.equal(anc.path, "li:nth-of-type(2) > a", "the shortest path that is unique, as anchor.js makes it");
  // the list reordered (and a pointer changed): still the same element, by its item's key
  const swapped = html.replace(/(<li data-sk-item="data\/site.json#\/hero\/links\/0"[^]*?<\/li>)\s*(<li data-sk-item="data\/site.json#\/hero\/links\/1"[^]*?<\/li>)/, "$2\n$1").replace("links/1\" data-sk-ik=\"0=Контакты", "links/0\" data-sk-ik=\"0=Контакты");
  const doc2 = parse(swapped, { sourceCodeLocationInfo: true });
  assert.equal(findNode(doc2, anc).childNodes[0].value, "Контакты");
  // the second of two elements with the same key and no item: its n
  const b = select(doc, ".promo .card")[1];
  assert.equal(anchorOfNode(doc, b, "").n, 1);
  assert.equal(findNode(doc, anchorOfNode(doc, b, "")), b);
  // no k (written by a script): the path
  assert.equal(findNode(doc, { path: "main#main > section.hero > h1.hero__title" }), select(doc, ".hero__title")[0]);
});

test("drafts: a <template>'s content is not counted, as the browser does not count it (an anchor's n)", () => {
  // the same key inside a <template> before the two cards: the browser's querySelectorAll (anchor.js stampPlaces) never
  // sees it, so the first card is n 0 there and must be here too
  const tpl = `<template${sk("home.mjs", 7, "promo|template|0")}><p class="card"${sk("home.mjs", 10, "promo|p.card|0")}>t</p></template>`;
  const doc = parse(LAYOUT(HOME_MAIN.replace('<p class="card"', tpl + '<p class="card"')), { sourceCodeLocationInfo: true });
  const cards = select(doc, ".card");
  assert.equal(cards.length, 2, "the template's card is not an element of the page");
  assert.equal(select(doc, "template").length, 1, "the template itself is");
  assert.equal(anchorOfNode(doc, cards[0], "").n, 0);
  assert.equal(anchorOfNode(doc, cards[1], "").n, 1);
  assert.equal(findNode(doc, { k: "promo|p.card|0", items: [], n: 0 }), cards[0]);
  assert.equal(findNode(doc, { k: "promo|p.card|0", items: [], n: 1 }), cards[1]);
});

test("drafts: an option of a section is its outer HTML only; served, the page is the original until it is edited", async () => {
  const root = site(), cfg = await loadConfig(root);
  const s = draftsStore(cfg, { viteRoot: join(root, "src") });
  const d = s.createOption("home", ".hero");
  assert.equal(d.id, "home-hero-b"); assert.equal(d.kind, "option"); assert.equal(d.page, ""); assert.equal(d.name, "Option B");
  assert.equal(d.seen, false); assert.equal(d.kept, false); assert.deepEqual(d.needs, []); assert.equal(d.by, "claude");
  assert.equal(d.section.k, "hero|section.hero|0"); assert.equal(d.section.page, "");
  assert.deepEqual(d.files, ["section.html"]);
  assert.deepEqual(Object.keys(JSON.parse(read(root, "design/prototype/drafts/home-hero-b/draft.json"))).slice(0, 7), ["id", "kind", "page", "section", "name", "by", "created"]);
  const sec = read(root, "design/prototype/drafts/home-hero-b/section.html");
  assert.ok(sec.startsWith('<section class="hero"') && sec.trimEnd().endsWith("</section>"));
  assert.ok(LAYOUT(HOME_MAIN).includes(sec.trimEnd()), "the very bytes of the page");
  assert.equal(s.html("home-hero-b").html, LAYOUT(HOME_MAIN).replace('<section class="hero"', '<section data-sk-option="home-hero-b" class="hero"'), "untouched: the original, byte for byte, but for the mark on the option's own markup");
  // edited: only that section changes; the page around it is read fresh (a change to the base page shows too)
  writeFileSync(join(root, "design/prototype/drafts/home-hero-b/section.html"), sec.replace("Кофе свежей обжарки", "Новое"));
  writeFileSync(join(root, "src/index.html"), LAYOUT(HOME_MAIN).replace("Скидка", "Скидка −10%"));
  const out = s.html("home-hero-b").html;
  assert.ok(out.includes(">Новое</h1>") && !out.includes("Кофе свежей обжарки") && out.includes("Скидка −10%"));
  // the next ones are lettered, a name makes its own id, Russian transliterated
  assert.equal(s.createOption("", ".hero").id, "home-hero-c");
  assert.equal(s.createOption("", ".hero", "Большой заголовок").id, "home-hero-bolshoy-zagolovok");
  assert.equal(s.createOption("", ".hero", "Большой заголовок").id, "home-hero-bolshoy-zagolovok-2");
  // a whole page
  const p = s.createOption("catalog/", null, "Calm");
  assert.equal(p.id, "catalog-calm"); assert.deepEqual(p.files, ["index.html"]); assert.equal(p.section, null);
  assert.equal(read(root, "design/prototype/drafts/catalog-calm/index.html"), read(root, "src/catalog/index.html"));
  // the section gone from the page: the option is still shown, at the end of <main>, and says so
  writeFileSync(join(root, "src/index.html"), LAYOUT(HOME_MAIN.replace(/<section class="hero"[^]*?<\/section>/, "")));
  const gone = s.html("home-hero-b");
  assert.equal(gone.missing, true); assert.match(gone.html, /no longer in home -->\n<section data-sk-option="home-hero-b" class="hero"[^]*<\/main>/);
});

test("drafts: a draft's page takes its base page's ops too, but not those inside a section option's own markup", async () => {
  const root = site(), cfg = await loadConfig(root);
  const s = draftsStore(cfg, { viteRoot: join(root, "src") });
  const doc = parse(LAYOUT(HOME_MAIN), { sourceCodeLocationInfo: true });
  const at = (sel, page = "") => anchorOfNode(doc, select(doc, sel)[0], page);
  const opt = s.createOption("", ".hero"), whole = s.createDraft(""), pg = s.createPage("gifts", "Gifts");
  const style = (id, a) => ({ id, kind: "style", scope: "element", targets: [a], props: { color: { value: "red" } } });
  const ops = [
    style("o-card", at("p.card")),                                                  // home, outside the hero
    style("o-title", at("h1.hero__title")),                                         // home, inside the hero
    { id: "o-move", kind: "structure", op: "move", target: at("p.card"), to: { parent: at("ul.hero__links"), before: null } },   // into the hero
    style("o-mine", { ...at("h1.hero__title"), page: `draft:${opt.id}` }),           // made in the option itself
    style("o-catalog", { tag: "h1", page: "catalog/" }),                                // another page
    { id: "o-comp", kind: "style", scope: "component", rule: { selector: ".btn" }, props: {} },
    { id: "o-tok", kind: "style", scope: "token", token: { kind: "colour", name: "lavender", value: "#000" } },
  ];
  const { draftOps } = await import("../studio/drafts.mjs");
  const o = draftOps(cfg, `draft:${opt.id}`, ops);
  assert.deepEqual(o.ops.map((x) => x.id), ["o-card", "o-mine", "o-comp"], "the base page's ops outside the hero, its own, every component op, in order");
  assert.deepEqual([o.base, o.section, o.without], ["", true, ["o-title", "o-move"]]);
  const w = draftOps(cfg, `draft:${whole.id}`, ops);
  assert.deepEqual(w.ops.map((x) => x.id), ["o-card", "o-title", "o-move", "o-comp"], "a draft of the whole page: all of its base page's");
  assert.deepEqual([w.base, w.section, w.without], ["", false, []]);
  const p = draftOps(cfg, `draft:${pg.id}`, ops);
  assert.deepEqual(p, { ops: [ops[5]] }, "a new page has no base page");
  assert.deepEqual(draftOps(cfg, "draft:no-such", ops), { ops: [ops[5]] });
  // the server's payload is that (the page's applier and its refetch read it)
  const srv = createServer(cfg, { baseUrl: () => null });
  try {
    const { createStore } = await import("../studio/proto/store.mjs");
    createStore(srv.settings).add(ops.slice(0, 5));
    const pl = await srv.payload(`draft:${opt.id}`);
    assert.deepEqual([pl.page, pl.ops.map((x) => x.id), pl.base, pl.section, pl.without], [`draft:${opt.id}`, ["o-card", "o-mine"], "", true, ["o-title", "o-move"]]);
    assert.deepEqual((await srv.payload("")).ops.map((x) => x.id), ["o-card", "o-title", "o-move"], "the page itself: unchanged");
  } finally { srv.close(); }
});

test("drafts: a selector on a draft's page is found at the draft's own address; only the site's pages and drafts that exist", async () => {
  const root = site(), cfg = await loadConfig(root), S = settingsOf(cfg);
  const s = draftsStore(cfg, { viteRoot: join(root, "src") });
  const d = s.createOption("catalog/", null, "Calm");
  // the translation: draft:<id> → its page and ?sk-draft=<id>; a listed page as it is; anything else refused
  assert.deepEqual(targetPage(S, `draft:${d.id}`, (id) => s.get(id)), { path: "catalog/", query: "sk-draft=catalog-calm" });
  assert.deepEqual(targetPage(S, "catalog/", () => null), { path: "catalog/", query: "" });
  assert.deepEqual(targetPage(S, "", () => null), { path: "", query: "" });
  for (const bad of ["https://example.com/", "//example.com/", "http:x", "nope/", "../", "/catalog/"]) assert.throws(() => targetPage(S, bad, () => null), /no page/, bad);
  assert.throws(() => targetPage(S, "draft:nope", (id) => s.get(id)), /no draft «nope»/);
  // through the route (POST proto/ops), with a stand-in browser that says where it was asked to open
  const calls = [], added = [];
  const ctx = {
    S, cfg, json: (res, code, body) => ({ code, body }), tokens: () => null, protoChanged() {}, pgen: () => 1, history: () => [],
    store: { add: (ops) => { added.push(...ops); return { ok: true, ops }; } },
    shooter: { evaluate: async (path, w, h, script, o = {}) => { calls.push({ path, query: o.query, page: /anchorOf\(el, ("[^"]*")\)/.exec(script)?.[1] }); return [{ page: "draft:catalog-calm", k: "catalog|h1|0", n: 0 }]; }, why: () => null, lastError: () => null },
  };
  const R = protoRoutes(ctx);
  const ok = await R["POST proto/ops"]({}, {}, { body: { add: [{ kind: "text", target: { page: `draft:${d.id}`, selector: "h1" }, text: "Новое" }] } });
  assert.equal(ok.code, 200, JSON.stringify(ok.body));
  assert.deepEqual(calls, [{ path: "catalog/", query: "sk-draft=catalog-calm", page: '"draft:catalog-calm"' }], "the draft's page and ?sk-draft, the anchor still on draft:<id>");
  assert.equal(added[0].target.page, "draft:catalog-calm");
  for (const page of ["https://example.com/", "draft:nope", "gone/"]) {
    const r = await R["POST proto/ops"]({}, {}, { body: { add: [{ kind: "text", target: { page, selector: "h1" }, text: "x" }] } });
    assert.equal(r.code, 400, page); assert.match(r.body.message, /no (page|draft)/);
  }
  assert.equal(calls.length, 1, "a refused page never opens a browser");
});

test("drafts: keeping an option un-keeps only the options of the very same section (one helper writes several)", async () => {
  const root = site(), cfg = await loadConfig(root);
  const s = draftsStore(cfg, { viteRoot: join(root, "src") });
  // the two cards: one key (promo|p.card|0), n 0 and 1; the two links' items: one key, other items
  const a = s.createOption("", ".promo p:nth-of-type(1)", "first"), b = s.createOption("", ".promo p:nth-of-type(2)", "second");
  const a2 = s.createOption("", ".promo p:nth-of-type(1)", "first again");
  const l1 = s.createOption("", "li[data-sk-ik='0=Каталог']", "catalog"), l2 = s.createOption("", "li[data-sk-ik='0=Контакты']", "contacts");
  assert.equal(a.section.k, b.section.k, "one helper's key");
  assert.equal(sameSection(a.section, b.section), false);
  assert.equal(sameSection(a.section, a2.section), true);
  assert.equal(sameSection(l1.section, l2.section), false, "the same key and n, other data");
  assert.equal(sameSection(null, null), true); assert.equal(sameSection(a.section, null), false);
  assert.equal(sameSection({ path: "main > section" }, { path: "main > section" }), true, "no key: by its path");
  assert.equal(sameSection({ path: "main > section" }, { path: "main > div" }), false);
  s.keep(a.id); s.keep(b.id); s.keep(l1.id); s.keep(l2.id);
  assert.deepEqual([a, b, l1, l2].map((x) => s.get(x.id).kept), [true, true, true, true], "each card and each link keeps its own option");
  s.keep(a2.id);
  assert.deepEqual([a, a2, b].map((x) => s.get(x.id).kept), [false, true, true], "the same card: the other option of it goes; the other card's stays");
  // the board (app/drafts.js) groups and dims options by the same rule: its key function agrees with sameSection
  const line = readFileSync(new URL("../studio/app/drafts.js", import.meta.url), "utf8").split("\n").find((l) => l.startsWith("const sectionKey = "));
  const sectionKey = new Function(`${line}; return sectionKey;`)();
  const all = [a, b, a2, l1, l2].map((x) => x.section).concat([null, { path: "main > section" }, { path: "main > div" }]);
  for (const x of all) for (const y of all) assert.equal(sectionKey(x) === sectionKey(y), sameSection(x, y), `${JSON.stringify(x?.k ?? x)} / ${JSON.stringify(y?.k ?? y)}`);
});

test("drafts: what cannot be made says why", async () => {
  const root = site(), cfg = await loadConfig(root);
  const s = draftsStore(cfg, { viteRoot: join(root, "src") });
  assert.throws(() => s.createOption("", ".card"), /matches 2 elements in home; name one:\n  p\.card:nth-of-type\(1\)\n  p\.card:nth-of-type\(2\)$/);
  assert.throws(() => s.createOption("", ".nope"), /no element «.nope»/);
  assert.throws(() => s.createOption("about/"), /no page «about\/»[^]*the site's pages: home, catalog\//);
  assert.throws(() => s.createPage("catalog/"), /there is a page at catalog\/ already/);
  writeFileSync(join(root, "src/index.html"), "<!doctype html><html><body><main><section class=hero></section></main></body></html>");
  assert.throws(() => s.createOption("", ".hero"), /no source map/);
  assert.throws(() => s.get("../x"), /not a draft's id/);
  assert.equal(existsSync(join(root, "design/prototype/drafts")), false, "nothing half made");
});

test("drafts: a draft of a page, a new page from the layout, seen, kept, needs, discarded with its prototype ops", async () => {
  const root = site(), cfg = await loadConfig(root);
  const s = draftsStore(cfg, { viteRoot: join(root, "src") });
  const d = s.createDraft("", "Delivery section");
  assert.equal(d.id, "home-delivery-section"); assert.equal(d.kind, "draft"); assert.equal(d.title, "Home");
  assert.equal(read(root, "design/prototype/drafts/home-delivery-section/index.html"), LAYOUT(HOME_MAIN));
  assert.equal(s.createDraft("catalog").name, "Draft of Catalog");

  const p = s.createPage("gifts", "Подарочные наборы");
  assert.equal(p.id, "page-gifts"); assert.equal(p.kind, "page"); assert.equal(p.page, "gifts/"); assert.equal(p.from, "catalog/", "the layout of a page as deep as the new one"); assert.equal(p.title, "Подарочные наборы");
  const ph = read(root, "design/prototype/drafts/page-gifts/index.html");
  assert.match(ph, /<title>Подарочные наборы<\/title>/);
  assert.match(ph, /<main id="main" data-sk="[^"]+" data-sk-k="page\|main\|0">\n<!-- the new page's sections go here -->\n<\/main>/, "<main> emptied, without its page's class");
  assert.ok(ph.includes('<header class="nav"') && ph.includes('<footer class="footer"') && !ph.includes("hero"), "the navbar and the footer kept");
  assert.equal(s.createPage("about/", "About", { from: "catalog/" }).from, "catalog/");
  assert.throws(() => s.createPage("sets/", "Sets", { from: "home" }), /--from home is 0 folders deep and sets\/ is 1/);
  assert.throws(() => s.createPage("gifts/sets/"), /no page of the site is 2 folders deep/);

  const o1 = s.createOption("", ".hero"), o2 = s.createOption("", ".hero"), o3 = s.createOption("", ".promo");
  s.keep(o1.id); s.keep(o3.id);
  assert.equal(s.get(o1.id).kept, true); assert.equal(s.get(o1.id).seen, true);
  s.keep(o2.id);
  assert.equal(s.get(o1.id).kept, false, "keeping one option of a section un-keeps the others");
  assert.equal(s.get(o3.id).kept, true, "an option of another section is not touched");
  s.seen("page-gifts"); assert.equal(s.get("page-gifts").seen, true);
  // the agent writes it again after Tim looked: new again, until he looks at what it is now
  const later = new Date(Date.now() + 60000);
  utimesSync(join(s.dir, "page-gifts", "index.html"), later, later);
  assert.equal(s.get("page-gifts").seen, false, "a file changed since the look");
  s.seen("page-gifts"); utimesSync(join(s.dir, "page-gifts", "index.html"), new Date(Date.now() - 1000), new Date(Date.now() - 1000));
  assert.equal(s.get("page-gifts").seen, true);
  s.need(o2.id, "the shared .btn would need a smaller gap"); s.need(o2.id, "the shared .btn would need a smaller gap"); s.need(o2.id, "a token");
  assert.deepEqual(s.get(o2.id).needs, ["the shared .btn would need a smaller gap", "a token"]);
  s.need(o2.id, null); assert.deepEqual(s.get(o2.id).needs, []);

  // a half-made folder (no draft.json yet) is not listed
  mkdirSync(join(root, "design/prototype/drafts/half"), { recursive: true });
  writeFileSync(join(root, "design/prototype/drafts/half/index.html"), "<p>");
  assert.ok(!s.list().some((x) => x.id === "half"));
  assert.deepEqual(s.list().map((x) => x.id), ["home-delivery-section", "catalog-draft", "page-gifts", "page-about", o1.id, o2.id, o3.id]);

  // discard: the folder goes, and the prototype's ops on its page; other ops stay
  const anc = (page) => ({ page, k: "x|p|0", items: [], n: 0, path: "p" });
  writeFileSync(join(root, "design/prototype/prototype.json"), JSON.stringify({ version: 1, ops: [
    { id: "o-1", kind: "style", scope: "element", targets: [anc(`draft:${o2.id}`)], props: {} },
    { id: "o-2", kind: "style", scope: "element", targets: [anc("")], props: {} },
    { id: "o-3", kind: "structure", op: "delete", target: anc(`draft:${o2.id}`) },
  ] }));
  const { commentsStore } = await import("../studio/comments.mjs");
  const S = (await import("../studio/settings.mjs")).settingsOf(cfg);
  const cs = commentsStore(S);
  const c1 = cs.create({ page: `draft:${o2.id}`, text: "Bigger title", by: "Tim" }), c2 = cs.create({ page: "", text: "On the home page", by: "Tim" });
  const r = s.discard(o2.id);
  assert.deepEqual(r, { ok: true, id: o2.id, ops: 2, comments: 1 });
  assert.equal(cs.get(c1.id), null, "its comments go"); assert.ok(cs.get(c2.id), "others stay");
  assert.equal(existsSync(join(root, "design/prototype/drafts", o2.id)), false);
  assert.deepEqual(JSON.parse(read(root, "design/prototype/prototype.json")).ops.map((o) => o.id), ["o-2"]);
  assert.throws(() => s.discard(o2.id), /no draft/);
});

test("drafts: served at the page's own address through the site's HTML transform, with the page's name and its own stylesheet", async () => {
  const root = site(), cfg = await loadConfig(root);
  const s = draftsStore(cfg, { viteRoot: join(root, "src") });
  s.createOption("", ".hero"); s.createOption("catalog/"); s.createPage("gifts/", "Gifts");
  writeFileSync(join(root, "design/prototype/drafts/home-hero-b/style.css"), ".hero { color: red }");
  const urls = [];
  const server = { config: { root: join(root, "src"), base: "/", logger: { warn: () => {} } }, watcher: { on() {} }, ws: { send() {} },
    transformIndexHtml: async (url, html) => { urls.push(url); return html.replace(/<svg data-icon="(\w+)"><\/svg>/g, '<svg><use href="#i-$1"/></svg>'); } };
  const get = async (url) => {
    let code, head, body;
    const res = { writeHead: (c, h) => { code = c; head = h; }, end: (b) => { body = String(b ?? ""); } };
    const route = url.startsWith("/__studio/draft/") ? url.slice(16).split("?")[0] : null;
    await serve({ server, req: { url }, res, path: route, cfg });
    return { code, head, body };
  };
  // the studio's address of a draft sends it to its page's own, with the rest of the query
  assert.equal((await get("/__studio/draft/home-hero-b/")).head.location, "/?sk-draft=home-hero-b");
  assert.equal((await get("/__studio/draft/catalog-b/?qqbox=0")).head.location, "/catalog/?sk-draft=catalog-b&qqbox=0");
  assert.equal((await get("/__studio/draft/page-gifts")).head.location, "/gifts/?sk-draft=page-gifts");
  assert.equal((await get("/?sk-draft=catalog-b&x=1")).head.location, "/catalog/?sk-draft=catalog-b&x=1", "at another page's address: sent to its own");
  const a = await get("/?sk-draft=home-hero-b");
  assert.equal(a.code, 200); assert.match(a.head["content-type"], /text\/html/);
  assert.equal(urls.at(-1), "/index.html", "the page's own file, as Vite's index middleware names it");
  assert.match(a.body, /<html data-sk-draft="home-hero-b" lang="ru"/);
  assert.match(a.body, /<head>\n<meta name="sk-page" content="draft:home-hero-b">\n<meta charset/);
  assert.ok(!a.body.includes("<base"), "no <base>: the page is at its own address");
  assert.match(a.body, /<link rel="stylesheet" href="\/__studio\/draft\/home-hero-b\/style\.css\?v=\d+" data-sk-draft-style>\n<script data-sk-draft-reload>import\("\/@vite\/client"\)[^<]*"home-hero-b"[^<]*<\/script>\n<\/head>/, "its stylesheet last, and the listener that reloads it");
  assert.ok(a.body.includes('<use href="#i-logo"/>'), "the site's own HTML plugins ran");
  const css = await get("/__studio/draft/home-hero-b/style.css");
  assert.equal(css.code, 200); assert.equal(css.body, ".hero { color: red }"); assert.match(css.head["content-type"], /text\/css/);
  const g = await get("/gifts/?sk-draft=page-gifts");
  assert.equal(g.code, 200); assert.equal(urls.at(-1), "/catalog/index.html", "a new page: transformed as the page its layout came from");
  assert.match(g.body, /<title>Gifts<\/title>/);
  assert.equal((await get("/__studio/draft/nope/")).code, 404);
  assert.equal((await get("/?sk-draft=nope")).code, 404);
  assert.equal((await get("/__studio/draft/home-hero-b/index.html")).code, 404);
  assert.equal((await get("/__studio/draft/home-hero-b/../../../site-kit.config.mjs")).code, 404);
  assert.equal((await get("/__studio/draft/home-hero-b/draft.json")).code, 404, "only its pictures and styles");
  assert.equal((await get("/__studio/draft/..%2f/")).code, 404);
  assert.equal(draftOf("/catalog/?a=1&sk-draft=catalog-b#x"), "catalog-b"); assert.equal(draftOf("/?sk-draft=../x"), null);
  assert.equal(dress("<html><head></head><body></body></html>", { id: "x" }), '<html data-sk-draft="x"><head>\n<meta name="sk-page" content="draft:x"></head><body></body></html>');
});

test("drafts: the routes list them and keep, see and discard, each telling the board", async () => {
  const root = site(), cfg = await loadConfig(root);
  const s = draftsStore(cfg, { viteRoot: join(root, "src") });
  s.createOption("", ".hero"); s.createOption("", ".hero");
  const api = createServer(cfg);
  const srv = http.createServer((req, res) => api.handle(req, res, req.url.split("?")[0].replace(/^\/api\//, "")));
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${srv.address().port}/api/`;
  const events = [];
  const ac = new AbortController();
  fetch(base + "events", { signal: ac.signal }).then(async (r) => { const dec = new TextDecoder(); for await (const c of r.body) for (const m of dec.decode(c).matchAll(/data: (.*)/g)) events.push(JSON.parse(m[1])); }).catch(() => {});
  const post = async (p, body) => (await fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  try {
    const l = await (await fetch(base + "drafts")).json();
    assert.deepEqual(l.drafts.map((d) => [d.id, d.url, d.title]), [["home-hero-b", "/__studio/draft/home-hero-b/", "Home"], ["home-hero-c", "/__studio/draft/home-hero-c/", "Home"]]);
    assert.equal((await post("drafts/seen", { id: "home-hero-b" })).draft.seen, true);
    const k = await post("drafts/keep", { id: "home-hero-c" });
    assert.equal(k.ok, true); assert.equal(k.draft.kept, true);
    const x = await post("drafts/discard", { id: "home-hero-b" });
    assert.equal(x.ok, true); assert.deepEqual(x.drafts.map((d) => d.id), ["home-hero-c"]);
    assert.equal((await post("drafts/keep", { id: "nope" })).ok, false);
    assert.equal((await post("drafts/keep", { id: "../x" })).error, "a draft's id: lowercase letters, digits and dashes");
    await new Promise((ok) => setTimeout(ok, 100));
    assert.deepEqual(events.filter((e) => e.type === "drafts").map((e) => e.id), ["home-hero-b", "home-hero-c", "home-hero-b"]);
  } finally { ac.abort(); srv.close(); api.close(); }
});

test("drafts: the commands make, list, keep, discard; a bare word that is a class asks which was meant", async () => {
  const root = site(), cfg = await loadConfig(root);
  assert.equal(await viteRootOf(root), join(root, "src"), "no Vite config: src/");
  const out = [], err = [];
  const log = console.log, error = console.error;
  console.log = (...a) => out.push(a.join(" ")); console.error = (...a) => err.push(a.join(" "));
  const cli = async (...args) => { out.length = 0; err.length = 0; return run(args[0], args.slice(1).concat("--url", "http://127.0.0.1:1/"), cfg); };
  try {
    assert.equal(await cli("option", "home", ".hero", "Big title"), 0);
    assert.match(out.join("\n"), /edit {5}design\/prototype\/drafts\/home-hero-big-title\/section\.html/);
    assert.match(out.join("\n"), /check {4}npx site-kit studio shoot --page draft:home-hero-big-title --selector '\.hero'/);
    assert.equal(await cli("option", "home", "hero"), 2);
    assert.match(err.join("\n"), /a section \(the selector \.hero\) or the option's name\?/);
    assert.equal(await cli("option", "home", "Calm one"), 0, "words of a name with a space");
    assert.match(out[0], /option «Calm one» of home$/);
    assert.equal(await cli("option", "home", "section"), 2, "a tag that matches several elements fails, listing them");
    assert.match(err.join("\n"), /matches 2 elements/);
    assert.equal(await cli("option", "catalog/", "h1"), 0);
    assert.match(out[0], /\(the section h1\)$/);
    assert.equal(await cli("draft", "catalog/", "Wide"), 0);
    assert.equal(await cli("page", "gifts/", "Подарки"), 0);
    assert.match(out[0], /a new page «Подарки» at gifts\//);
    assert.equal(await cli("need", "home-hero-big-title", "a smaller .btn gap"), 0);
    assert.equal(await cli("keep", "home-hero-big-title"), 0);
    assert.equal(await cli("options"), 0);
    assert.deepEqual(out, [
      "home-hero-big-title  ·  option  ·  home  ·  Big title  ·  seen  ·  kept  ·  needs: a smaller .btn gap",
      "home-calm-one  ·  option  ·  home  ·  Calm one  ·  new",
      "catalog-h1-b  ·  option  ·  catalog/  ·  Option B  ·  new",
      "catalog-wide  ·  draft  ·  catalog/  ·  Wide  ·  new",
      "page-gifts  ·  page  ·  gifts/  ·  Подарки  ·  new",
    ]);
    assert.equal(await cli("options", "catalog/"), 0); assert.equal(out.length, 2);
    assert.equal(await cli("discard", "home-calm-one", "catalog-h1-b"), 0);
    assert.equal(await cli("options", "--json"), 0);
    assert.deepEqual(JSON.parse(out.join("\n")).map((d) => d.id), ["home-hero-big-title", "catalog-wide", "page-gifts"]);
    assert.equal(await cli("discard", "nope"), 2); assert.match(err[0], /no draft «nope»/);
  } finally { console.log = log; console.error = error; }
});

// ── in a browser, on a real Vite dev server with the studio's plugin ──
const BROWSER = process.env.SITE_KIT_BROWSER === "1";
test("drafts in a browser: an option looks exactly like the original; an edit to it reloads it; the board hears of it", { skip: !BROWSER && "set SITE_KIT_BROWSER=1" }, async () => {
  const { createServer: viteServer } = await import("vite");
  const { studio } = await import("../studio/vite.js");
  const { chromium } = await import("playwright");
  const root = site(), cfg = await loadConfig(root);
  const icons = { name: "icons", transformIndexHtml: { order: "pre", handler: (html) => html.replace(/<svg data-icon="(\w+)"><\/svg>/g, '<svg data-iconed viewBox="0 0 10 10" width="24" height="24"><use href="#i-$1"/></svg>').replace(/<body([^>]*)>/, '<body$1><svg style="position:absolute;width:0;height:0"><symbol id="i-logo" viewBox="0 0 10 10"><rect width="10" height="10"/></symbol></svg>') } };
  const vite = await viteServer({ root: join(root, "src"), configFile: false, logLevel: "silent", base: "./", plugins: [icons, studio({ root })], server: { port: 0 } });
  await vite.listen();
  const url = vite.resolvedUrls.local[0].replace(/\/$/, "");
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const events = [];
  const ac = new AbortController();
  try {
    fetch(url + "/__studio/api/events", { signal: ac.signal }).then(async (r) => { const dec = new TextDecoder(); for await (const c of r.body) for (const m of dec.decode(c).matchAll(/data: (.*)/g)) events.push(JSON.parse(m[1])); }).catch(() => {});
    await new Promise((ok) => setTimeout(ok, 300));
    // made while the server runs, the drafts' folder new: the board is told
    const s = draftsStore(cfg, { viteRoot: join(root, "src") });
    s.createOption("", ".hero");
    s.createDraft("catalog/");
    const until = async (fn, ms = 8000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) return false; await new Promise((ok) => setTimeout(ok, 50)); } return true; };
    assert.ok(await until(() => events.some((e) => e.type === "files" && e.file === "design/prototype/drafts/home-hero-b/draft.json")), "a new draft's files reach the board");

    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message)); page.on("response", (r) => r.status() >= 400 && !r.url().endsWith("/favicon.ico") && errors.push(`${r.status()} ${r.url()}`));
    const boxes = () => page.evaluate(() => [...document.querySelectorAll("[data-sk]")].map((e) => { const b = e.getBoundingClientRect(); return `${e.dataset.skK} ${b.x} ${b.y} ${b.width} ${b.height}`; }).concat(getComputedStyle(document.querySelector("header")).height, document.querySelectorAll("[data-iconed]").length));
    for (const [orig, draft] of [["/", "/__studio/draft/home-hero-b/"], ["/catalog/", "/catalog/?sk-draft=catalog-draft"]]) {
      await page.goto(url + orig); const a = await boxes();
      await page.goto(url + draft); const b = await boxes();
      assert.deepEqual(b, a, `${draft} is laid out exactly as ${orig}`);
      assert.equal(a.at(-1), 1, "the site's HTML plugin ran");
    }
    assert.equal(await page.evaluate(() => document.querySelector('meta[name="sk-page"]').content), "draft:catalog-draft");
    assert.equal(page.url(), url + "/catalog/?sk-draft=catalog-draft");
    assert.equal(await page.evaluate(() => document.querySelector("[data-iconed] use").getBBox().width), 10, "an icon from the page's sprite (a reference inside the page) is drawn");
    assert.equal(await page.evaluate(() => document.querySelector("main a").href), url + "/", "the site's relative addresses, from the page's own place");
    // the anchors made here from the HTML are the ones anchor.js makes from the page in the browser
    await page.goto(url + "/");
    await page.addScriptTag({ content: readFileSync(new URL("../studio/anchor.js", import.meta.url), "utf8").replace(/^export /gm, "") });
    const doc = parse(read(root, "src/index.html"), { sourceCodeLocationInfo: true });
    for (const sel of [".hero", ".hero__links li:nth-of-type(2) a", ".promo .card:last-child", "footer p", ".nav__logo"]) {
      const inBrowser = await page.evaluate((sel) => anchorOf(document.querySelector(sel), ""), sel);
      assert.deepEqual(anchorOfNode(doc, select(doc, sel)[0], ""), inBrowser, sel);
    }
    // an edit to the option's files: its open page reloads by itself
    await page.goto(url + "/__studio/draft/home-hero-b/");
    await page.waitForTimeout(300);
    const f = join(root, "design/prototype/drafts/home-hero-b/section.html");
    writeFileSync(f, read(root, "design/prototype/drafts/home-hero-b/section.html").replace("Кофе свежей обжарки", "Новое"));
    await page.waitForFunction(() => document.querySelector(".hero__title").textContent === "Новое", null, { timeout: 8000 });
    writeFileSync(join(root, "design/prototype/drafts/home-hero-b/style.css"), `[data-sk-draft="home-hero-b"] .hero__title { color: rgb(177, 144, 236); }`);
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".hero__title")).color === "rgb(177, 144, 236)", null, { timeout: 8000 });
    assert.deepEqual(errors, []);
    // discarded (by the CLI, a file removed): the board is told
    events.length = 0;
    s.discard("home-hero-b");
    assert.ok(await until(() => events.some((e) => e.type === "files" && e.file.startsWith("design/prototype/drafts/home-hero-b/"))), "a removed draft reaches the board");
    await ctx.close();
  } finally { ac.abort(); await browser.close(); await vite.close(); }
});
