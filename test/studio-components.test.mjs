// The components page's harvest (studio/components.mjs) on a small site of its own: what a block is, its rules (own,
// elsewhere, context), elements, modifiers and states, the functions that write it, its instances per page with an
// anchor for each kind, «written by a script», and the route's cache. With SITE_KIT_BROWSER=1, and qq next to the kit
// (or SITE_KIT_QQ naming it) with its pages written in development: every example's anchor finds its element in a real
// DOM (the dev server's page when SITE_KIT_STUDIO_URL names it, else the page's file).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { settingsOf } from "../studio/settings.mjs";
import { harvest, signatureOf, compounds, partsOf, rootOf, functionsOf, loadParser, componentFilesOf, elementsOf } from "../studio/components.mjs";
import * as parse5 from "parse5";
import route from "../studio/routes/components.mjs";

const put = (root, files) => { for (const [f, t] of Object.entries(files)) { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), t); } };

function site() {
  const root = mkdtempSync(join(tmpdir(), "sk-components-"));
  put(root, {
    "src/styles/components/controls.css": `
.btn { display: inline-flex; padding: 0 16px; }
.btn--light { background: white; }
@media (hover: hover) { .btn:hover { background: black; } }
.btn[aria-pressed="true"] { background: gray; }
.story--dark .btn:focus-visible { outline-color: white; }
.pager__dot { width: 32px; }
.pager__dot[aria-current="true"] { border-color: black; }
@media (hover: hover) { .pager__dot:not([aria-current="true"]):hover { color: black; } }
.bag { display: grid; }
.bag__line { padding: 8px; }
.field:focus-within { outline: 1px solid; }
.field.is-open { border-color: black; }
`,
    "src/styles/components/card.css": `
.card { display: flex; }
.card--dark { color: white; }
.card__title { font-size: 20px; }
.card--dark .card__title { color: white; }
.card:hover .card__photo img { scale: 1.04; }
.card .fav { opacity: 0; }
.props dt { white-space: nowrap; }
@container col (width >= 43rem) { .card--half .card__media { aspect-ratio: 1; } }
`,
    "src/styles/sections/hero.css": `.hero .btn { min-height: 48px; }\n.hero__title { font-size: 40px; }\n`,
    "src/templates/components.mjs": `
export function card(p) {
  const tone = p.dark ? "card--dark" : "card--light";
  return \`<article class="card \${tone} card--\${p.size}"><h3 class="card__title">\${p.name}</h3></article>\`;
}
export const btn = (t) => \`<a class="btn">\${t}</a>\`;
export const tchart = () => \`<div class="tchart"><span class="tchart__bar"></span></div>\`;
export const lotImage = (p) => p.slug;
`,
    "src/scripts/bag.js": `export function draw(list) {\n  root.innerHTML = list.map((l) => \`<li class="bag__line">\${l}</li>\`).join("");\n  root.className = "bag";\n  root.classList.toggle("is-open");\n}\nconst q = document.querySelector(".card");\n`,
    // the pages as the page writer writes them in development (studio/srcmap): every element says where it is written
    "src/index.html": `<!doctype html><html><head><title>x</title></head><body>
<main>
  <section class="hero" data-sk="src/templates/home.mjs:3:5" data-sk-k="src/templates/home.mjs|hero|section.hero|0">
    <a class="btn btn--light" href="#" data-sk="src/templates/home.mjs:4:7" data-sk-k="src/templates/home.mjs|hero|a.btn.btn--light|0">Каталог</a>
    <a class="btn" href="#" aria-pressed="true" data-sk="src/templates/components.mjs:7:26" data-sk-k="src/templates/components.mjs|btn|a.btn|0">Ещё</a>
  </section>
  <ul>
    <li data-sk-item="src/data/products.json#/products/0" data-sk-ik="slug=a"><article class="card card--light card--third" data-sk="src/templates/components.mjs:4:10" data-sk-k="src/templates/components.mjs|card|article|0"><h3 class="card__title" data-sk="src/templates/components.mjs:4:60" data-sk-k="src/templates/components.mjs|card|h3.card__title|0">A</h3></article></li>
    <li data-sk-item="src/data/products.json#/products/1" data-sk-ik="slug=b"><article class="card card--dark card--third" data-sk="src/templates/components.mjs:4:10" data-sk-k="src/templates/components.mjs|card|article|0"><h3 class="card__title" data-sk="src/templates/components.mjs:4:60" data-sk-k="src/templates/components.mjs|card|h3.card__title|0">B</h3></article></li>
  </ul>
  <article class="card card--light card--third" data-sk="src/templates/components.mjs:4:10" data-sk-k="src/templates/components.mjs|card|article|0"><h3 class="card__title">C</h3></article>
  <article class="card card--light card--third" hidden data-sk="src/templates/components.mjs:4:10" data-sk-k="src/templates/components.mjs|card|article|0"><h3 class="card__title">D</h3></article>
  <nav><button class="pager__dot" aria-current="true">1</button><button class="pager__dot">2</button></nav>
  <template data-bag-line><article class="card card--light card--half" data-sk="src/templates/components.mjs:4:10" data-sk-k="src/templates/components.mjs|card|article|0"></article></template>
</main></body></html>`,
    "src/about/index.html": `<!doctype html><html><head></head><body><div class="tchart" data-sk="src/templates/components.mjs:9:30" data-sk-k="src/templates/components.mjs|tchart|div.tchart|0"><span class="tchart__bar"></span></div><a class="btn" data-sk="src/templates/components.mjs:7:26" data-sk-k="src/templates/components.mjs|btn|a.btn|0">Go</a></body></html>`,
    "src/extra/index.html": `<!doctype html><html><head></head><body><article class="card card--dark card--half" data-sk="src/templates/components.mjs:4:10" data-sk-k="src/templates/components.mjs|card|article|0"></article></body></html>`,
    "dist/index.html": `<!doctype html><html><body><a class="btn">built</a></body></html>`,
  });
  const cfg = { root, paths: { styles: "src/styles", scripts: "src/scripts" }, checks: { pages: [{ path: "", title: "Home" }, { path: "about/", title: "About" }, { path: "no-such", status: 404 }] } };
  return { root, cfg, S: settingsOf(cfg) };
}

test("selectors: compounds, their parts, a class's block", () => {
  assert.deepEqual(compounds(".story--dark  .btn:focus-visible"), [".story--dark", ".btn:focus-visible"]);
  assert.deepEqual(compounds(".a > .b + .c[data-x=\"1 2\"] ~ .d:not(.e .f)"), [".a", ".b", '.c[data-x="1 2"]', ".d:not(.e .f)"]);
  const p = partsOf('.pager__dot:not([aria-current="true"]):hover::after');
  assert.deepEqual(p.classes, ["pager__dot"]);
  assert.deepEqual(p.pseudos.map((x) => x.name), ["not", "hover"]);
  assert.deepEqual([rootOf("card__media--wide"), rootOf("btn--light"), rootOf("btn-arrow"), rootOf("btn-arrow__label")], ["card", "btn", "btn-arrow", "btn-arrow"]);
});

test("components: blocks, rules, elements, modifiers, states, writers, instances, examples, scripts", async () => {
  const { S, cfg } = site();
  assert.deepEqual(componentFilesOf(S), ["src/styles/components", "src/templates/components.mjs"], "the default places");
  const r = await harvest(S, { scripts: [cfg.paths.scripts] });
  const by = Object.fromEntries(r.components.map((c) => [c.name, c]));
  // what is a block: the subjects of the component files' rules (story and hero are only around one, or elsewhere)
  for (const name of ["btn", "card", "pager", "bag", "field", "fav", "props"]) assert.ok(by[name], `${name} is a block`);
  for (const name of ["story", "hero", "is-open"]) assert.ok(!by[name], `${name} is not a block`);
  // a function of the component templates that writes markup no component rule styles is a component of its own
  assert.equal(by.tchart.kind, "function");
  assert.deepEqual(by.tchart.functions.map((f) => f.fn), ["tchart"]);

  const btn = by.btn;
  const role = (sel) => btn.rules.find((x) => x.selector === sel)?.role;
  assert.equal(role(".btn"), "own");
  assert.equal(role(".story--dark .btn:focus-visible"), "own", "the block is its subject");
  assert.equal(role(".hero .btn"), "elsewhere", "another stylesheet styles it");
  assert.deepEqual(btn.rules.find((x) => x.selector === ".btn:hover").at, ["@media (hover: hover)"]);
  assert.deepEqual(btn.states.map((s) => s.state).sort(), [":focus-visible", ":hover", "[aria-pressed=true]"]);
  const pressed = btn.states.find((s) => s.state === "[aria-pressed=true]");
  assert.equal(pressed.count, 1, "the state attribute is in the markup once");
  assert.equal(pressed.example.anchor.k, "src/templates/components.mjs|btn|a.btn|0");
  assert.equal(btn.modifiers.find((m) => m.name === "btn--light").count, 1);
  assert.equal(btn.count, 2 + 1, "two on the home page, one on about; the built dist/ page is not a page");
  assert.equal(btn.onBoard, 3);
  assert.equal(by.card.onBoard, 4, "the one on extra/ is not on the board");
  assert.deepEqual(btn.pages, { "": 2, "about/": 1 });
  assert.deepEqual(btn.writers.map((w) => [w.file, w.fn]).sort(), [["src/templates/components.mjs", "btn"], ["src/templates/home.mjs", "hero"]]);
  assert.deepEqual(btn.functions.map((f) => f.fn), ["btn"]);

  const pager = by.pager;
  assert.deepEqual(pager.states.map((s) => `${s.state}@${s.on}`).sort(), [":hover@pager__dot", "[aria-current=true]@pager__dot"]);
  assert.ok(pager.rules.some((x) => x.states.includes("not [aria-current=true]")), "a state inside :not() is a state");
  assert.equal(pager.states.find((s) => s.state === "[aria-current=true]").count, 1);
  assert.equal(pager.count, 0, "only its elements are in the markup");
  assert.equal(pager.elements.find((e) => e.name === "pager__dot").count, 2);

  const field = by.field;
  assert.deepEqual(field.states.map((s) => s.state).sort(), [".is-open", ":focus-within"]);

  const card = by.card;
  assert.ok(card.states.some((s) => s.state === ":hover" && s.on === "card"), "a state of the block around the subject");
  assert.equal(card.rules.find((x) => x.selector === ".card .fav").role, "context");
  assert.equal(card.rules.find((x) => x.selector === ".card--half .card__media").at[0], "@container col (width >= 43rem)");
  const mods = Object.fromEntries(card.modifiers.map((m) => [m.name, m]));
  assert.equal(mods["card--dark"].noRule, false);
  assert.equal(mods["card--light"].noRule, true, "a modifier in the markup with no rule");
  assert.equal(mods["card--light"].count, 3);
  assert.deepEqual(card.elements.map((e) => e.name), ["card__media", "card__photo", "card__title"]);
  assert.equal(card.count, 5, "four on the home page (one hidden), one on another page");
  assert.equal(card.inTemplates, 1, "the one in a <template> is counted apart");
  const kinds = Object.fromEntries(card.kinds.map((k) => [k.modifiers.join(" "), k]));
  assert.deepEqual(Object.keys(kinds).sort(), ["card--dark card--half", "card--dark card--third", "card--light card--third"]);
  const light = kinds["card--light card--third"];
  assert.equal(light.count, 3);
  const ex = light.examples[0];
  assert.equal(ex.page, "");
  assert.equal(ex.hidden, false, "a visible one first");
  assert.deepEqual(ex.anchor.items, [{ ptr: "src/data/products.json#/products/0", ik: "slug=a" }]);
  assert.equal(ex.anchor.k, "src/templates/components.mjs|card|article|0");
  assert.equal(ex.anchor.n, 0);
  assert.equal(ex.anchor.src, "src/templates/components.mjs:4:10");
  assert.equal(ex.anchor.page, "");
  assert.match(ex.anchor.path, /^body > main:nth-of-type\(1\) > ul:nth-of-type\(1\) > li:nth-of-type\(1\) > article:nth-of-type\(1\)$/);
  // the one with no items around it, after the item ones: n counts among the same key and the same items
  const loose = light.examples.find((e) => !e.anchor.items.length && !e.hidden) || null;
  assert.equal(loose.anchor.n, 0);
  const hidden = light.examples.find((e) => e.hidden);
  assert.equal(hidden.anchor.n, 1, "the second card with no items around it");
  // a kind only on a page that is not on the board still has an example, marked
  assert.equal(kinds["card--dark card--half"].examples[0].page, "extra/");
  assert.equal(kinds["card--dark card--half"].examples[0].board, false);
  assert.ok(card.functions.some((f) => f.fn === "card"));
  assert.equal(card.written, "template");

  // a block no page has, which a script writes
  assert.equal(by.bag.count, 0);
  assert.equal(by.bag.written, "script");
  assert.ok(by.bag.script.some((s) => s.file === "src/scripts/bag.js" && s.writes));

  // the functions of the component templates and what they write
  const fns = Object.fromEntries(r.functions.map((f) => [f.fn, f]));
  assert.deepEqual(fns.card.prefixes, ["card--"]);
  assert.ok(fns.card.classes.includes("card--dark") && fns.card.classes.includes("card__title"));
  assert.deepEqual(fns.card.writes, ["card"]);
  assert.equal(fns.card.exported, true);
  assert.equal(fns.lotImage.markup, false);
  assert.deepEqual(r.pages.map((p) => [p.page, p.board]), [["", true], ["about/", true], ["extra/", false]]);
});

test("components: the parser finds nested functions and classes put together", async () => {
  const parse = await loadParser(process.cwd());
  assert.ok(parse, "acorn or Vite is there");
  const fns = functionsOf("export function list(xs) { const row = (x) => `<li class=\"row row--${x.k}\">${x.t}</li>`; return `<ul class=\"rows\">${xs.map(row).join(\"\")}</ul>`; }", "t.mjs", parse);
  assert.deepEqual(fns.map((f) => [f.fn, f.classes, f.prefixes]), [["list", ["rows"], []], ["row", ["row"], ["row--"]]]);
});

test("components: n counts as anchor.js does: every element with the key, a class or not, never a <template>'s", () => {
  const html = `<!doctype html><body><svg data-sk-k="i|svg|0"></svg><template><svg class="x" data-sk-k="i|svg|0"></svg></template><svg class="i-on" data-sk-k="i|svg|0"></svg>
    <ul><li data-sk-item="d.json#/l/0" data-sk-ik="slug=a"><svg class="y" data-sk-k="i|svg|0"></svg></li></ul><p aria-label="Привет" class="z"></p>
    <details><summary class="s">Сортировка</summary><div class="d"></div></details><details open><div class="o"></div></details></body>`;
  const els = elementsOf(html, parse5, "p/");
  const on = els.find((x) => x.classes.includes("i-on"));
  assert.equal(on.anchor.n, 1, "after the svg with no class");
  assert.equal(on.anchor.page, "p/");
  assert.deepEqual(on.anchor.classes, [], "state-like classes are left out, as anchor.js does");
  assert.equal(els.find((x) => x.classes.includes("x")).template, true);
  assert.equal(els.find((x) => x.classes.includes("y")).anchor.n, 0, "its own items: its own count");
  assert.equal(els.find((x) => x.classes.includes("z")).anchor.text, "Привет", "the aria-label when it has no text");
  assert.deepEqual(["s", "d", "o"].map((c) => els.find((x) => x.classes.includes(c)).hidden), [false, true, false], "a closed <details> hides all but its summary");
});

test("components: the route keeps the harvest until a file it reads changes", async () => {
  const { S, cfg, root } = site();
  const h = route({ S, cfg, json: (res, code, body) => { res.code = code; res.body = body; }, log: () => {} })["GET components"];
  const call = async (fresh) => { const res = {}; await h({}, res, { q: (k) => (k === "fresh" && fresh ? "1" : null) }); return res; };
  const a = await call();
  assert.equal(a.code, 200);
  assert.equal(a.body.cached, false);
  const b = await call();
  assert.equal(b.body.cached, true);
  assert.equal(b.body.sig, a.body.sig);
  const sig = signatureOf(S, { pagesDir: "src", scripts: ["src/scripts"] });
  // a page written again (the page writer runs on every template change) is a new harvest
  const f = join(root, "src/about/index.html");
  writeFileSync(f, readFileSync(f, "utf8").replace("Go", "Go on"));
  utimesSync(f, new Date(), new Date(Date.now() + 5000));
  assert.notEqual(signatureOf(S, { pagesDir: "src", scripts: ["src/scripts"] }), sig);
  const c = await call();
  assert.equal(c.body.cached, false);
  assert.equal((await call(true)).body.cached, false, "?fresh=1 harvests again");
});

test("components: a part of another block, the plainest example first, custom media, the audit's storage", async () => {
  const root = mkdtempSync(join(tmpdir(), "sk-components-"));
  const k = (fn, tag, n = 0) => `data-sk="src/templates/components.mjs:1:1" data-sk-k="src/templates/components.mjs|${fn}|${tag}|${n}"`;
  put(root, {
    "src/styles/base/media.css": "@custom-media --mouse (hover: hover) and (pointer: fine);\n@custom-media --phone (width < 40em);\n",
    "src/styles/components/controls.css": `
.btn { padding: 0 16px; }
@media (--mouse) { .btn:hover { background: black; } }
.tool { display: flex; }
.tool .chip { padding: 4px; }
@media (--mouse) { .tool .chip:hover { color: black; } }
.tag { padding: 2px; }
.list .tag { color: gray; }
`,
    "src/styles/sections/hero.css": ".hero__go { padding: 0 40px; }\n",
    "src/index.html": `<!doctype html><html><body>
  <section class="hero"><a class="btn hero__go" ${k("hero", "a.btn.hero__go")}>Go</a></section>
  <a class="btn" ${k("btn", "a.btn")}>Plain</a>
  <div class="tool" ${k("tool", "div.tool")}><span class="chip">a</span><span class="chip">b</span></div>
  <ul class="list"><li class="tag">x</li></ul><span class="tag">y</span>
</body></html>`,
  });
  const cfg = { root, paths: { styles: "src/styles" }, checks: { pages: [{ path: "", title: "Home" }] }, audit: { storage: { "qq-bag": [{ slug: "a", n: 1 }] } } };
  const S = settingsOf(cfg);
  const r = await harvest(S, {});
  const by = (n) => r.components.find((c) => c.name === n);
  // .chip: every rule of its own sits inside .tool and every chip is in one: a part of tool, not a component of its own
  assert.equal(by("chip")?.partOf, "tool");
  // .tag has a rule of its own outside .list and a tag outside it: its own component
  assert.ok(by("tag") && !by("tag").partOf);
  assert.ok(!by("tool").partOf && !by("btn").partOf);
  // the bare button's examples: the one without another block's class first (a mix may override its values)
  const bare = by("btn").kinds.find((x) => x.modifiers.length === 0);
  assert.deepEqual(bare.examples.map((e) => [e.anchor.classes.join("."), e.plain]), [["btn", true], ["btn.hero__go", false]]);
  // the custom media, so a rule written in @media (--mouse) is found in a page whose CSS the build resolved
  assert.deepEqual(r.customMedia, { "--mouse": "(hover: hover) and (pointer: fine)", "--phone": "(width < 40em)" });
  // the route hands the audit's storage to the page (put into the frames' localStorage before they load)
  const h = route({ S, cfg, json: (res, code, body) => { res.code = code; res.body = body; }, log: () => {} })["GET components"];
  const res = {};
  await h({}, res, { q: () => null });
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.storage, cfg.audit.storage);
  assert.ok(res.body.customMedia["--mouse"]);
});

// ── on qq, in a browser ──
const on = process.env.SITE_KIT_BROWSER === "1";
const QQ = resolve(process.env.SITE_KIT_QQ || join(import.meta.dirname, "../../qq"));
const qqReady = existsSync(join(QQ, "site-kit.config.mjs")) && existsSync(join(QQ, "src/index.html")) && /data-sk-k=/.test(readFileSync(join(QQ, "src/index.html"), "utf8"));

test("components on qq: every example's anchor finds an element of its block", { skip: !on ? "SITE_KIT_BROWSER=1" : !qqReady && "qq with its pages written in development (npm run dev once) next to the kit, or SITE_KIT_QQ" }, async () => {
  const { loadConfig } = await import("../lib/config.mjs");
  const cfg = await loadConfig(QQ);
  const S = settingsOf(cfg);
  const r = await harvest(S, { scripts: [].concat(cfg.paths.scripts || []) });
  assert.ok(r.components.length > 20, "qq has many components");
  for (const name of ["card", "btn", "nav", "footer"]) assert.ok(r.components.some((c) => c.name === name && c.count > 0), `${name} is used`);
  const card = r.components.find((c) => c.name === "card");
  assert.deepEqual(card.writers.map((w) => [w.file, w.fn]), [["src/templates/components.mjs", "card"]], "who writes a card: the function, from the instances' keys");
  for (const c of r.components) for (const w of c.writers) assert.ok(w.fn && !w.fn.includes("/"), `${c.name}: a writer is a function, not ${w.fn}`);
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const anchorJs = readFileSync(join(import.meta.dirname, "../studio/anchor.js"), "utf8").replace(/^export\s+(?=(const|function|let)\b)/gm, "");
  const url = process.env.SITE_KIT_STUDIO_URL;                              // a running dev server: its pages as served
  try {
    const page = await browser.newPage();
    const byPage = new Map();
    for (const c of r.components) for (const k of c.kinds) for (const ex of k.examples) {
      if (!byPage.has(ex.page)) byPage.set(ex.page, []);
      byPage.get(ex.page).push({ name: c.name, classes: k.classes, anchor: ex.anchor });
    }
    let checked = 0;
    const missed = [];
    for (const [p, list] of byPage) {
      if (url) await page.goto(new URL(p, url).href, { waitUntil: "domcontentloaded" });
      else await page.setContent(readFileSync(join(QQ, r.pages.find((x) => x.page === p).file), "utf8").replace(/<script\b[\s\S]*?<\/script>/gi, ""), { waitUntil: "domcontentloaded" });
      const out = await page.evaluate(({ js, list }) => {
        (0, eval)(js);
        return list.map((x) => { const el = find(document, x.anchor); return { name: x.name, ok: !!el && x.classes.every((c) => el.classList.contains(c)) }; });
      }, { js: anchorJs, list });
      for (const o of out) { checked++; if (!o.ok) missed.push(`${o.name} on ${p || "/"}`); }
    }
    assert.ok(checked > 50, `checked ${checked} examples`);
    assert.deepEqual(missed, [], "every example is found where the harvest says it is");
  } finally { await browser.close(); }
});
