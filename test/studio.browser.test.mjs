// The studio itself in a real Chromium, on the test site (test/fixtures/studio-site, shaped like qq): it loads, its
// frames go live, a click through the board's overlay selects an element and the panel names it, the frames carry the
// exact source map, a prototype in the site's folder shows on the board, keys reach the studio, and the site's
// production build is byte for byte the same with and without the studio, and after a dev session with a prototype. Needs a browser, so it runs only when asked:
//   SITE_KIT_BROWSER=1 node --test test/studio.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { on, openStudio, makeSite, serveSite, buildSite, fingerprint, changedFiles, FIXTURE } from "./studio-harness.mjs";

const skip = !on && "set SITE_KIT_BROWSER=1";
const HOME = { page: "", w: 1440 };
// one element op of the prototype (CONTRACTS.md §3): the hero's third label («Contacts», qq's «КОНТАКТЫ») in lavender
const LAVENDER = {
  id: "o-test", at: "2026-12-14T00:00:00.000Z", by: "studio", label: "Contacts: colour → lavender", kind: "style", scope: "element",
  targets: [{ page: "", k: "src/templates/home.mjs|render|span.hero__label|0", src: "src/templates/home.mjs:11:116",
    items: [{ ptr: "src/data/site.json#/hero/links/2", ik: "0=Contacts" }], n: 0, p: null,
    path: "section.hero > div.col > nav.hero__links > a.hero__link:nth-of-type(3) > span.hero__label", tag: "span", classes: ["hero__label"], text: "Contacts" }],
  props: { color: { value: "var(--c-lavender)", token: "lavender" } },
};
const PROTOTYPE = JSON.stringify({ version: 1, ops: [LAVENDER] }, null, 2) + "\n";

describe("the studio on the test site", { skip }, () => {
  let s;
  before(async () => { s = await openStudio({ files: { "design/prototype/prototype.json": PROTOTYPE } }); }, { timeout: 90000 });
  after(async () => { await s?.close(); });

  test("it loads and every frame of the board goes live", async () => {
    const frames = await s.frames();
    const board = frames.filter((f) => f.kind === "board");
    assert.deepEqual([...new Set(board.map((f) => f.page))], ["", "about/"], "the default board: the site's pages (not the 404)");
    assert.deepEqual([...new Set(board.map((f) => `${f.w}x${f.h}`))], ["390x844", "768x1024", "1440x900"], "the checks' screens");
    assert.ok(board.every((f) => f.state === "live"), `live: ${frames.map((f) => `${f.id} ${f.state}`).join(", ")}`);
    const width = await s.inFrame({ page: "", w: 390 }, (doc) => doc.documentElement.clientWidth);
    assert.equal(width, 390, "a frame is its screen's real width");
    assert.match(await s.panelText(), /Studio fixture/, "with nothing selected the panel shows the site");
    assert.deepEqual(s.errors, []);
  });

  test("a click selects an element, the panel names it, and the same element is marked in every frame of its page", async () => {
    await s.clickIn(HOME, ".hero__label", { index: 2 });
    const [sel] = await s.waitSelection((x) => x[0]?.classes.includes("hero__label"));
    assert.equal(sel.text, "Contacts");
    assert.equal(sel.frameId, "board::1440x900");
    assert.match(sel.sk || "", /^src\/templates\/home\.mjs:\d+:\d+$/, "the selected element carries its source location");
    await s.waitPanel(/hero__label/);
    assert.match(await s.panelText(), /contacts/i, "its text (the panel shows it as drawn, in capitals)");
    // the same element, outlined in the home page's other frames
    const marked = await s.page.evaluate(() => window.__studio.board.frames().filter((f) => f.page === "" && f.kind === "board" && f.hl.querySelector(".sel")).map((f) => f.id));
    assert.deepEqual(marked.sort(), ["board::1440x900", "board::390x844", "board::768x1024"]);
    assert.deepEqual(s.errors, []);
  });

  test("the frames carry the source map: data-sk and data-sk-k on every templated element, data-sk-item on each card", async () => {
    const labels = await s.elements(HOME, ".hero__label");
    assert.equal(labels.length, 3);
    for (const l of labels) {
      assert.match(l.attrs["data-sk"], /^src\/templates\/home\.mjs:\d+:\d+$/);
      assert.equal(l.attrs["data-sk-k"], "src/templates/home.mjs|render|span.hero__label|0", "the key: file, function, tag and static classes, place");
    }
    const links = await s.elements(HOME, ".hero__link");
    assert.deepEqual(links.map((l) => l.attrs["data-sk-item"]), [0, 1, 2].map((i) => `src/data/site.json#/hero/links/${i}`));
    assert.deepEqual(links.map((l) => l.attrs["data-sk-ik"]), ["0=Catalog", "0=About", "0=Contacts"], "a list item is keyed by its first word");

    const cards = await s.elements(HOME, ".card");
    assert.equal(cards.length, 6);
    const items = JSON.parse(readFileSync(join(s.root, "src/data/items.json"), "utf8")).items;
    assert.deepEqual(cards.map((c) => c.attrs["data-sk-item"]), items.map((_, i) => `src/data/items.json#/items/${i}`));
    assert.deepEqual(cards.map((c) => c.attrs["data-sk-ik"]), items.map((x) => `slug=${x.slug}`));
    for (const c of cards) {
      assert.match(c.attrs["data-sk"], /^src\/templates\/components\.mjs:\d+:\d+$/, "a card is written by card() in components.mjs");
      assert.equal(c.attrs["data-sk-k"], "src/templates/components.mjs|card|article.card|0", "only the static classes are in the key (card--special is not)");
    }
    const names = await s.elements(HOME, ".card__name");
    assert.ok(names.every((n) => n.attrs["data-sk"] && !n.attrs["data-sk-item"]), "only the first tag of an item carries the item");

    // not marked: the head, and what the site's script writes in the browser
    const head = await s.inFrame(HOME, (doc) => [...doc.head.querySelectorAll("*")].filter((e) => e.hasAttribute("data-sk")).map((e) => e.tagName));
    assert.deepEqual(head, []);
    const note = await s.elements({ page: "about/", w: 1440 }, ".about__note");
    assert.equal(note.length, 1, "the about page's script wrote its note");
    assert.equal(note[0].attrs["data-sk"], undefined, "an element a script writes has no source location");
    const facts = await s.elements({ page: "about/", w: 1440 }, ".fact");
    assert.deepEqual(facts.map((f) => f.attrs["data-sk-ik"]), ["key=since", "key=lots", "key=cities"]);
  });

  test("the prototype shows on the board: only the Contacts label is lavender, in every frame of the home page", async () => {
    for (const w of [390, 768, 1440]) {
      const colours = await s.inFrame({ page: "", w }, (doc) => [...doc.querySelectorAll(".hero__label")].map((e) => getComputedStyle(e).color));
      assert.deepEqual(colours, ["rgb(255, 255, 255)", "rgb(255, 255, 255)", "rgb(177, 144, 236)"], `at ${w}`);
      const link = await s.inFrame({ page: "", w }, (doc) => getComputedStyle(doc.querySelectorAll(".hero__link")[2]).color);
      assert.equal(link, "rgb(255, 255, 255)", "its link, which it inherited from, keeps the ground's white");
    }
  });

  test("keys reach the studio: Enter selects the first child", async () => {
    await s.clickIn(HOME, ".list__more", { at: [0.9, 0.5] });                 // right of the button: the row itself
    await s.waitSelection((x) => x[0]?.classes.includes("list__more"));
    await s.press("Enter");
    const [sel] = await s.waitSelection((x) => x[0]?.classes.includes("btn"));
    assert.equal(sel.text, "All coffee");
    assert.equal(sel.k, "src/templates/components.mjs|button|a.btn|0");
  });

  test("the site's code is untouched by looking and selecting", () => {
    assert.deepEqual(s.changed(), []);
  });
});

test("the production build is byte for byte the same with and without the studio, after a dev session, and with a prototype", { skip, timeout: 120000 }, async () => {
  const site = makeSite();
  try {
    const without = await buildSite(site.root, { studio: false });
    assert.ok(Object.keys(without).some((f) => f === "index.html") && Object.keys(without).some((f) => f === "about/index.html"), Object.keys(without).join(", "));
    const withStudio = await buildSite(site.root, { studio: true });
    assert.deepEqual(withStudio, without, "the studio's plugin changes nothing in dist/");

    // a dev session with a prototype, a draft and a comment present: the pages are written with the source map into
    // src/, the dev server adds the prototype to the pages it serves, the studio's page and API are asked for
    mkdirSync(join(site.root, "design/prototype/drafts/o-test"), { recursive: true });
    writeFileSync(join(site.root, "design/prototype/prototype.json"), PROTOTYPE);
    writeFileSync(join(site.root, "design/prototype/drafts/o-test/draft.json"), JSON.stringify({ id: "o-test", kind: "page", page: "gifts/", section: null, name: "Gifts", by: "claude", created: "2026-12-14T00:00:00.000Z", seen: false, kept: false, needs: [] }));
    writeFileSync(join(site.root, "design/prototype/drafts/o-test/index.html"), "<!doctype html><title>Gifts</title><h1>Gifts</h1>");
    mkdirSync(join(site.root, "design/comments"), { recursive: true });
    writeFileSync(join(site.root, "design/comments/c-test.json"), JSON.stringify({ id: "c-test", created: "2026-12-14T00:00:00.000Z", by: "Tim", page: "", anchor: null, point: { x: 10, y: 10 }, frame: { w: 1440, h: 900 }, forClaude: true, status: "open", thread: [{ id: "t-1", at: "2026-12-14T00:00:00.000Z", by: "Tim", text: "bigger" }] }));
    const code = fingerprint(site.root);
    const dev = await serveSite(site);
    try {
      const home = await (await fetch(dev.url)).text();
      assert.match(home, /data-sk="src\/templates\/home\.mjs:/, "the dev server serves the source map");
      assert.match(home, /<script id="sk-proto-data"[^>]*>[^<]*"o-test"/, "…and the prototype");
      assert.match(readFileSync(join(site.root, "src/index.html"), "utf8"), /data-sk=/, "…and wrote the source map into the generated pages");
      assert.equal((await fetch(dev.url + "__studio/")).status, 200);
      assert.equal((await fetch(dev.url + "__studio/api/state")).status, 200);
      await fetch(dev.url + "__studio/draft/o-test/");
    } finally { await dev.close(); }
    const after = await buildSite(site.root, { studio: true });
    assert.deepEqual(after, without, "a build after a dev session, with the prototype present, is the same");
    const html = ["index.html", "about/index.html"].map((f) => readFileSync(join(site.root, "dist", f), "utf8")).join("");
    assert.doesNotMatch(html, /data-sk|sk-proto|__studio/, "no source map and no prototype in dist/");
    const again = await buildSite(site.root, { studio: false });
    assert.deepEqual(again, without, "and without the studio's plugin, with the prototype present, the same");
    assert.deepEqual(changedFiles(code, fingerprint(site.root)), [], "neither the dev session nor the builds changed the site's code");
    assert.ok(!existsSync(join(site.root, "dist/__studio")), "nothing of the studio in dist/");
  } finally { site.cleanup(); }
});

test("the test site's tokens build refuses the two edits its rules sit next to, with qq's wording (no browser)", async () => {
  const { execFileSync } = await import("node:child_process");
  const site = makeSite();
  const tokens = () => { try { execFileSync(process.execPath, ["build/tokens.mjs"], { cwd: site.root, stdio: "pipe", encoding: "utf8" }); return null; } catch (e) { return String(e.stderr); } };
  const edit = (file, from, to) => { const p = join(site.root, file), t = readFileSync(p, "utf8"); assert.ok(t.includes(from), `${from} in ${file}`); writeFileSync(p, t.replace(from, to)); return () => writeFileSync(p, t); };
  try {
    assert.equal(tokens(), null, "the fixture's own values hold");
    const gen = readFileSync(join(site.root, "src/styles/base/tokens.gen.css"), "utf8");
    assert.equal(gen, readFileSync(join(FIXTURE, "src/styles/base/tokens.gen.css"), "utf8"), "the committed tokens.gen.css is the build's");
    let undo = edit("design/scale.json", `"type/card-title": { "px": [20, 28]`, `"type/card-title": { "px": [22, 28]`);
    assert.match(tokens() || "", /design\/ breaks its own rules:\n {2}type\/h2 \/ type\/card-title at 320: ×1\.091, less than ×1\.125/);
    undo();
    undo = edit("design/colors.json", `"ink-70":   "#2d2f33b3"`, `"ink-70":   "#2d2f33a6"`);
    assert.match(tokens() || "", /colour ink-70 on paper: 4\.45:1, less than 4\.5:1/);
    undo();
    undo = edit("design/scale.json", `"grid/gap":      { "px": [12, 24]`, `"grid/gap":      { "px": [13, 24]`);
    assert.match(tokens() || "", /grid\/gap: 13 is not on the ladder/);
    undo();
    assert.equal(tokens(), null);
  } finally { site.cleanup(); }
});
