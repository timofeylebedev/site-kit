// The studio's core in a real Chromium, on the test site (test/fixtures/studio-site): selecting (⇧-click, Esc, ↵, ⇥,
// ⇧⇥) with outlines in every frame; an edit on the board lands only on the selected element and in the prototype, never
// in the site's code; undo and redo (app.undo and ⌘Z / ⇧⌘Z); the command line (`site-kit studio style | text | token`)
// shows live in the open frames without a reload, and a token the site's rules refuse is refused with the build's own
// message; a change stays on its element when the data moves it. Needs a browser, so it runs only when asked:
//   SITE_KIT_BROWSER=1 node --test test/studio-core.browser.test.mjs   (PLAYWRIGHT_CHROMIUM names the binary)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { on, openStudio } from "./studio-harness.mjs";

const skip = !on && "set SITE_KIT_BROWSER=1";
const HOME = { page: "", w: 1440 };
const WHITE = "rgb(255, 255, 255)", LAVENDER = "rgb(177, 144, 236)";
const LABEL_KEY = "src/templates/home.mjs|render|span.hero__label|0";
const MOD = process.platform === "darwin" ? "Meta" : "Control";

/** every home frame's three hero labels, as [colour, colour, colour] */
const allFrames = (map, want) => Object.values(map).length === 3 && Object.values(map).every((v) => JSON.stringify(v) === JSON.stringify(want));

describe("the studio's core on the test site", { skip }, () => {
  let s;
  before(async () => { s = await openStudio(); }, { timeout: 90000 });
  after(async () => { await s?.close(); });

  test("selection: ⇧-click adds and takes away, outlined in every frame; Esc, ⇥, ⇧⇥ and ↵ move it", async () => {
    await s.clickIn(HOME, ".hero__label", { index: 0 });
    await s.waitSelection((x) => x.length === 1 && x[0].text === "Catalog");
    await s.clickIn(HOME, ".hero__label", { index: 2, modifiers: ["Shift"] });
    const two = await s.waitSelection((x) => x.length === 2);
    assert.deepEqual(two.map((x) => x.text).sort(), ["Catalog", "Contacts"]);
    await s.until(async () => Object.values(await s.highlights("")).every((n) => n === 2), { what: "two outlines in each home frame" });
    await s.clickIn(HOME, ".hero__label", { index: 2, modifiers: ["Shift"] });
    const one = await s.waitSelection((x) => x.length === 1);
    assert.equal(one[0].text, "Catalog", "a second ⇧-click takes it away");
    await s.until(async () => Object.values(await s.highlights("")).every((n) => n === 1), { what: "one outline in each home frame" });

    const step = async (key, want, what) => {
      await s.press(key);
      const [x] = await s.waitSelection((sel) => sel.length === 1 && want(sel[0]), { timeout: 3000 }).catch(async () => { throw new Error(`${key}: ${what} (selected: ${JSON.stringify(await s.selection())})`); });
      return x;
    };
    await step("Escape", (x) => x.classes.includes("hero__link") && x.ik === "0=Catalog", "Esc selects the parent link");
    await step("Tab", (x) => x.classes.includes("hero__link") && x.ik === "0=About", "Tab selects the next sibling");
    await step("Tab", (x) => x.ik === "0=Contacts", "Tab again");
    await step("Shift+Tab", (x) => x.ik === "0=About", "⇧Tab selects the previous sibling");
    await step("Enter", (x) => x.classes.includes("hero__label") && x.text === "About", "Enter selects the first child");
    await step("Escape", (x) => x.ik === "0=About", "Esc: back to the link");
    await step("Escape", (x) => x.classes.includes("hero__links"), "Esc: the links' row");
    assert.deepEqual(s.errors, []);
  });

  test("an edit on the board lands only on the selected label, in every frame, in the prototype, never in the code", async () => {
    await s.clickIn(HOME, ".hero__label", { index: 2 });
    await s.waitSelection((x) => x.length === 1 && x[0].text === "Contacts");
    const res = await s.page.evaluate(async () => {
      const { app } = window.__studio;
      return app.proto.edit({ kind: "style", scope: "element", targets: [app.sel.primary.anchor], props: { color: { value: "var(--c-lavender)", token: "lavender" } } }, { label: "Contacts: colour → lavender" });
    });
    assert.ok(res.ok, JSON.stringify(res));
    await s.until(async () => allFrames(await s.computed("", ".hero__label", "color"), [WHITE, WHITE, LAVENDER]), { what: "only the third label lavender in each home frame" });
    const links = await s.computed("", ".hero__link", "color");
    assert.ok(Object.values(links).every((v) => v.every((c) => c === WHITE)), "the link it inherited its colour from is unchanged");
    assert.deepEqual(s.changed(), [], "the site's code is untouched");
    const ops = s.prototype().ops;
    assert.equal(ops.length, 1);
    const [op] = ops;
    assert.deepEqual([op.kind, op.scope, op.props.color.token], ["style", "element", "lavender"]);
    assert.equal(op.targets.length, 1);
    const a = op.targets[0];
    assert.equal(a.page, "");
    assert.equal(a.k, LABEL_KEY);
    assert.deepEqual(a.items, [{ ptr: "src/data/site.json#/hero/links/2", ik: "0=Contacts" }]);
    assert.match(a.src || "", /^src\/templates\/home\.mjs:\d+:\d+$/);
  });

  test("undo and redo, through app.undo and through ⌘Z / ⇧⌘Z, in every frame", async () => {
    const labels = () => s.computed("", ".hero__label", "color");
    await s.page.evaluate(() => window.__studio.app.undo("undo"));
    await s.until(async () => allFrames(await labels(), [WHITE, WHITE, WHITE]), { what: "undo: every label white" });
    assert.equal(s.prototype().ops.length, 0);
    await s.page.evaluate(() => window.__studio.app.undo("redo"));
    await s.until(async () => allFrames(await labels(), [WHITE, WHITE, LAVENDER]), { what: "redo: the third label lavender" });
    assert.equal(s.prototype().ops.length, 1);

    await s.page.locator("#canvas").focus();
    await s.press(`${MOD}+z`);
    await s.until(async () => allFrames(await labels(), [WHITE, WHITE, WHITE]), { what: "⌘Z: every label white" });
    assert.equal(s.prototype().ops.length, 0);
    await s.press(`${MOD}+Shift+z`);
    await s.until(async () => allFrames(await labels(), [WHITE, WHITE, LAVENDER]), { what: "⇧⌘Z: the third label lavender" });
    assert.equal(s.prototype().ops.length, 1);
    assert.deepEqual(s.changed(), []);
  });

  test("the command line: a style in a state («.x:hover» or --state) shows only in that state and while a frame holds it", async () => {
    const n = s.prototype().ops.length;
    const r = await s.cli("style", "/", ".list__title:hover", "background-color=var(--c-lavender)");
    assert.equal(r.code, 0, r.out);
    const op = s.prototype().ops[n];
    assert.equal(op.state, "hover", "the selector's own «:hover» became the op's state");
    const bg = () => s.inFrame(HOME, (doc) => getComputedStyle(doc.querySelector(".list__title")).backgroundColor);
    await new Promise((res) => setTimeout(res, 600));
    assert.notEqual(await bg(), LAVENDER, "at rest the title keeps its own background");
    const rest = await bg();
    await s.inFrame(HOME, (doc, a) => doc.defaultView.__skProto.hold(a, "hover"), op.targets[0]);
    await s.until(async () => (await bg()) === LAVENDER, { what: "the held hover shows the change" });
    await s.inFrame(HOME, (doc) => doc.defaultView.__skProto.hold(null));
    await s.until(async () => (await bg()) === rest, { what: "let go, the rest state again" });
    const bad = await s.cli("style", "/", ".list__title", "color=red", "--state", "Hover!");
    assert.equal(bad.code, 2, "a state that is not a word is refused");
    // the second review: a misspelt state, a bare --state, two states that disagree, and --state on a component are refused
    for (const args of [["--state", "hovr"], ["--state"], ["--state", "focus"]]) {
      const sel = args[1] === "focus" ? ".list__title:hover" : ".list__title";
      const r = await s.cli("style", "/", sel, "color=red", ...args);
      assert.equal(r.code, 2, `${sel} ${args.join(" ")}: refused (${r.out})`);
    }
    const comp = await s.cli("style", "/", ".btn", "color=red", "--component", "--state", "hover");
    assert.equal(comp.code, 2, `--state with --component refused: ${comp.out}`);
    assert.equal(s.prototype().ops.length, n + 1, "none of them wrote an op");
    await s.cli("proto", "remove", op.id);
  });

  test("the command line: style (element, --all, --component), text and token show live in the open frames, without a reload", async () => {
    await s.markFrames();
    const ok = async (...args) => { const r = await s.cli(...args); assert.equal(r.code, 0, `${args.join(" ")}: ${r.out}`); return r; };

    await ok("style", "/", ".hero__title", "color=var(--c-lavender)");
    await s.until(async () => Object.values(await s.computed("", ".hero__title", "color")).every((v) => v[0] === LAVENDER), { what: "the hero's title lavender" });

    await ok("style", "/", ".card__price", "color=var(--c-ink-60)", "--all");
    await s.until(async () => Object.values(await s.computed("", ".card__price", "color")).every((v) => v.length === 6 && v.every((c) => c === "rgba(45, 47, 51, 0.6)")), { what: "every price in ink-60" });
    const notes = await s.computed("", ".card__note", "color");
    assert.ok(Object.values(notes).every((v) => v.some((c) => c !== "rgba(45, 47, 51, 0.6)")), "the notes beside them are not touched");

    // --component: the rule .btn changes, so every button on every page (its padding was half the block's on top)
    await ok("style", "/", ".btn", "padding=var(--gap)", "--component");
    const even = async (pg) => Object.values(await s.computed(pg, ".btn", "padding")).every((v) => v.length > 0 && v.every((p) => p.split(" ").length === 1));
    await s.until(async () => (await even("")) && (await even("about/")), { what: "every .btn padded evenly on both pages" });

    await ok("text", "/", ".list__title", "Our coffee");
    await s.until(async () => Object.values(await s.computed("", ".list__title", "display")).length === 3
      && (await s.inFrame(HOME, (doc) => doc.querySelector(".list__title").textContent)) === "Our coffee", { what: "the new heading text" });

    const size = () => s.inFrame(HOME, (doc) => getComputedStyle(doc.querySelector(".list__title")).fontSize);
    const before = await size();
    await ok("token", "type/h2", "24", "44");
    await s.until(async () => (await size()) !== before, { what: `the h2 role's new size (was ${before})` });

    await ok("token", "lavender", "#8e5fe0");
    await s.until(async () => (await s.inFrame(HOME, (doc) => getComputedStyle(doc.querySelectorAll(".hero__label")[2]).color)) === "rgb(142, 95, 224)", { what: "the palette's lavender, changed, on the label that reads it" });

    const role = await s.cli("token", "type/card-title", "22", "28");
    assert.equal(role.code, 1, role.out);
    assert.match(role.out, /type\/h2 \/ type\/card-title at 320: ×1\.091, less than ×1\.125/, "refused with the build's own message");
    const colour = await s.cli("token", "ink-70", "#2d2f33a6");
    assert.equal(colour.code, 1, colour.out);
    assert.match(colour.out, /colour ink-70 on paper: 4\.45:1, less than 4\.5:1/);

    const ops = s.prototype().ops;
    assert.deepEqual(ops.map((o) => `${o.kind}/${o.scope || ""}`), ["style/element", "style/element", "style/element", "style/component", "text/", "style/token", "style/token"]);
    assert.equal(ops[2].targets.length, 6, "--all: an anchor per price");
    assert.ok(ops[2].targets.every((t) => t.items?.[0]?.ptr?.startsWith("src/data/items.json#/items/")), "each on its item");
    assert.equal(ops[3].rule.selector, ".btn");
    assert.match(ops[3].rule.file, /^src\/styles\/components\/btn\.css$/);
    assert.deepEqual(s.changed(), [], "scale.json, colors.json, tokens.gen.css, templates and styles untouched");
    assert.deepEqual(Object.values(await s.framesKept()).filter((x) => !x), [], "no frame reloaded or navigated");
    assert.deepEqual(s.errors, []);
  });

  test("stability: when the data moves the label, the change stays on it", async () => {
    const file = join(s.root, "src/data/site.json"), text = readFileSync(file, "utf8");
    const data = JSON.parse(text);
    const reloaded = async () => { await s.until(async () => Object.values(await s.framesKept()).some((x) => !x), { what: "the frames reloading", timeout: 15000 }); await s.waitLive(); };
    try {
      await s.markFrames();
      data.hero.links.reverse();                                                  // Contacts, About, Catalog
      writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
      await reloaded();
      const want = await s.until(async () => {
        const labels = await s.computed("", ".hero__label", "color");
        return allFrames(labels, ["rgb(142, 95, 224)", WHITE, WHITE]) && labels;
      }, { what: "the Contacts label, now first, still lavender (and only it)", timeout: 10000 });
      assert.ok(want);
      assert.deepEqual((await s.elements(HOME, ".hero__label")).map((x) => x.text), ["Contacts", "About", "Catalog"]);
      const title = await s.inFrame(HOME, (doc) => doc.querySelector(".list__title").textContent);
      assert.equal(title, "Our coffee", "the text op is still on its heading");
    } finally {
      await s.markFrames();
      writeFileSync(file, text);
      await reloaded();
    }
    await s.until(async () => allFrames(await s.computed("", ".hero__label", "color"), [WHITE, WHITE, "rgb(142, 95, 224)"]), { what: "back in place: the third label" });
    assert.deepEqual(s.changed(), []);
    assert.deepEqual(s.errors, []);
  });
});
