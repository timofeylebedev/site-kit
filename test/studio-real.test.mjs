// studio/proto/real.mjs, routes/real.mjs: «make it real». The plan in words on a small site with a template, data
// and a written page (the source map's attributes); token ops written through the site's tokens build (refused →
// nothing changes); the request folder and its comment; the comparison that decides a check, and the check itself
// with a stand-in browser; the routes. With SITE_KIT_BROWSER=1, the check in a real Chromium against a page whose
// stand-in applier honours ?sk-proto-skip.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync, readdirSync, symlinkSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import http from "node:http";
const KIT = resolve(import.meta.dirname, "..");
import { loadConfig } from "../lib/config.mjs";
import { settingsOf } from "../studio/settings.mjs";
import { createServer } from "../studio/server.mjs";
import { createShooter } from "../studio/shooter.mjs";
import { commentsStore } from "../studio/comments.mjs";
import { invalid } from "../studio/proto/store.mjs";
import {
  plan, writeTokens, request, check, compare, masks, probesOf, pagesOf, keyOf, itemOf, srcOf, nameOf, declsAt, rolePath,
  resolveIn, checkSizes, anchorScript, keptOptions, shooterSnap, sameChildren, tokenEdits, withdraw,
} from "../studio/proto/real.mjs";

const SCALE = `{
  "range": { "from": 320, "to": 1440 },
  "type": { "roles": { "type/h1": { "px": [32, 64] }, "type/body": { "px": [16, 18] } } },
  "space": { "roles": { "gutter": { "px": [16, 40], "css": "--gutter" } } }
}
`;
const COLOURS = `{\n  "colors": {\n    "ink":      "#2d2f33",\n    "paper":    "#ffffff",\n    "lavender": "#b190ec"\n  }\n}\n`;
const TEMPLATE = "import data from \"../data/site.json\" with { type: \"json\" };\n\nexport function hero() {\n  return `<section class=\"hero\"><ul class=\"hero__links\">${data.links.map((l) => `<li><a class=\"hero__link\" href=\"${l[1]}\">${l[0]}</a></li>`).join(\"\")}</ul><p class=\"hero__note\">Hi</p></section>`;\n}\n";
// the page as the source map writes it in development (data-sk, data-sk-k, data-sk-item, data-sk-ik)
const PAGE = `<!doctype html><html><head><title>Home</title></head><body><section class="hero" data-sk="src/templates/home.mjs:4:11" data-sk-k="src/templates/home.mjs|hero|section.hero|0"><ul class="hero__links" data-sk="src/templates/home.mjs:4:33" data-sk-k="src/templates/home.mjs|hero|ul.hero__links|0">`
  + [["Каталог", "catalog/"], ["Бизнесу", "business/"], ["Контакты", "contacts/"]].map(([t, h], i) => `<li data-sk-item="src/data/site.json#/links/${i}" data-sk-ik="0=${t}" data-sk="src/templates/home.mjs:4:91" data-sk-k="src/templates/home.mjs|hero|li|0"><a class="hero__link" href="${h}" data-sk="src/templates/home.mjs:4:95" data-sk-k="src/templates/home.mjs|hero|a.hero__link|0">${t}</a></li>`).join("")
  + `</ul><p class="hero__note" data-sk="src/templates/home.mjs:4:185" data-sk-k="src/templates/home.mjs|hero|p.hero__note|0">Hi</p></section></body></html>`;

const contacts = { page: "", k: "src/templates/home.mjs|hero|a.hero__link|0", src: "src/templates/home.mjs:2:95", items: [{ ptr: "src/data/site.json#/links/2", ik: "0=Контакты" }], n: 0, path: "ul.hero__links > li:nth-child(3) > a", tag: "a", classes: ["hero__link"], text: "Контакты" };
const note = { page: "", k: "hero|p.hero__note|0", src: "src/templates/home.mjs:4:185", items: [], n: 0, path: "p.hero__note", tag: "p", classes: ["hero__note"], text: "Hi" };
const OPS = [
  { id: "o-1", kind: "style", scope: "element", label: "Контакты: colour → lavender", targets: [contacts], props: { color: { value: "var(--c-lavender)", token: "lavender" } } },
  { id: "o-2", kind: "style", scope: "component", label: ".hero__link padding", rule: { selector: ".hero__link", file: "src/styles/hero.css", line: 1, at: [] }, props: { padding: { value: "8px 12px", off: true }, "letter-spacing": { value: "0.1em" } } },
  { id: "o-3", kind: "style", scope: "token", label: "h1 to 28–56", token: { kind: "role", name: "type/h1", px: [28, 56] } },
  { id: "o-4", kind: "style", scope: "token", label: "lavender", token: { kind: "colour", name: "lavender", value: "#A080E0" } },
  { id: "o-5", kind: "structure", op: "delete", target: note },
  { id: "o-6", kind: "text", target: note, text: "Привет" },
];

/** a fake prototype store: read, remove (with the label it was given) */
function fakeStore(ops) {
  const st = { ops: ops.map((o) => ({ ...o })), removed: [] };
  return { st, read: async () => ({ ops: st.ops }), remove: async (ids, label) => { st.removed.push({ ids, label }); st.ops = st.ops.filter((o) => !ids.includes(o.id)); return { ok: true }; } };
}

async function site({ refuse = 100 } = {}) {
  const root = mkdtempSync(join(tmpdir(), "kit-real-"));
  // the site's Playwright is the kit's (the check in Chromium): CI installs it into the kit only
  const nm = join(root, "node_modules"), kitNm = join(KIT, "node_modules");
  mkdirSync(nm);
  for (const e of ["playwright", "playwright-core"]) if (existsSync(join(kitNm, e))) symlinkSync(realpathSync(join(kitNm, e)), join(nm, e), "dir");
  for (const d of ["design", "src/styles", "src/templates", "src/data", "design/prototype/drafts/opt-1", "design/prototype/drafts/opt-2"]) mkdirSync(join(root, d), { recursive: true });
  writeFileSync(join(root, "design/scale.json"), SCALE);
  writeFileSync(join(root, "design/colors.json"), COLOURS);
  writeFileSync(join(root, "src/data/site.json"), JSON.stringify({ links: [["Каталог", "catalog/"], ["Бизнесу", "business/"], ["Контакты", "contacts/"]] }, null, 2) + "\n");
  writeFileSync(join(root, "src/templates/home.mjs"), TEMPLATE);
  writeFileSync(join(root, "src/index.html"), PAGE);
  writeFileSync(join(root, "src/styles/hero.css"), `/* the hero */\n.hero__link {\n  color: var(--c-paper);\n  padding: 4px 8px;\n  &:hover { color: var(--c-ink); }\n}\n.hero__note { color: var(--c-ink); }\n`);
  writeFileSync(join(root, "design/prototype/drafts/opt-1/draft.json"), JSON.stringify({ id: "opt-1", kind: "option", page: "", section: null, name: "Darker", kept: true, needs: [] }));
  writeFileSync(join(root, "design/prototype/drafts/opt-1/index.html"), "<p>x</p>");
  writeFileSync(join(root, "design/prototype/drafts/opt-2/draft.json"), JSON.stringify({ id: "opt-2", kind: "option", page: "", name: "Not kept", kept: false }));
  writeFileSync(join(root, "tokens.mjs"), `import { readFileSync, writeFileSync } from "node:fs";
const sc = JSON.parse(readFileSync("design/scale.json", "utf8")), co = JSON.parse(readFileSync("design/colors.json", "utf8")).colors;
for (const [n, r] of Object.entries(sc.type.roles)) if (r.px[1] > ${refuse}) throw new Error("design/ breaks its own rules:\\n  " + n + " at 1440: " + r.px[1] + " is over ${refuse}");
writeFileSync("src/styles/tokens.gen.css", ":root {\\n" + Object.entries(sc.type.roles).map(([n, r]) => "  --" + n.replace("/", "-") + ": " + r.px[1] + "px;").join("\\n") + "\\n" + Object.entries(co).map(([n, v]) => "  --c-" + n + ": " + v + ";").join("\\n") + "\\n}\\n");
`);
  writeFileSync(join(root, "site-kit.config.mjs"), `export default {
  name: "Real site",
  checks: { pages: [{ path: "", title: "Home" }], sizes: [{ w: 320, h: 568 }, { w: 390, h: 844 }, { w: 768, h: 1024 }, { w: 1024, h: 768 }, { w: 1440, h: 900 }, { w: 2560, h: 1440 }] },
  colours: { file: "design/colors.json" },
  studio: { prototype: "design/prototype", comments: "design/comments", tokens: ["node", "tokens.mjs"], sources: { "src/data/site.json": "data/site.csv (build/data.mjs)" } },
};\n`);
  const cfg = await loadConfig(root);
  return { root, cfg, S: settingsOf(cfg), read: (p) => readFileSync(join(root, p), "utf8") };
}

test("real: the little helpers (keys, items, places, names, declarations, roles, sizes)", () => {
  assert.deepEqual(keyOf(contacts), { file: "src/templates/home.mjs", key: "hero|a.hero__link|0" }, "the contract's k carries the file first");
  assert.deepEqual(keyOf(note), { file: "src/templates/home.mjs", key: "hero|p.hero__note|0" }, "a page's own data-sk-k: the file from src");
  assert.deepEqual(itemOf("data/products.json#/products/23"), { file: "data/products.json", ptr: "/products/23", path: ["products", 23] });
  assert.deepEqual(srcOf("C:/x/home.mjs:47:87"), { file: "C:/x/home.mjs", line: 47, col: 87 });
  assert.equal(nameOf(contacts), "hero › link «Контакты»");
  assert.equal(nameOf({ tag: "div", classes: [], text: "" }), "div");
  const d = declsAt(`.a { color: red; }\n.b {\n  padding: 1px 2px; /* why */\n  & span { color: blue; }\n  margin: 0;\n}\n`, 2);
  assert.deepEqual([...d], [["padding", "1px 2px"], ["margin", "0"]], "its own declarations, not its nested rules'");
  assert.deepEqual(rolePath(JSON.parse(SCALE), "gutter"), ["space", "roles", "gutter", "px"]);
  const S = { sizes: [{ w: 320, h: 568 }, { w: 390, h: 844 }, { w: 768, h: 1024 }, { w: 1024, h: 768 }, { w: 1440, h: 900 }, { w: 2560, h: 1440 }] };
  assert.deepEqual(checkSizes(S).map((z) => z.w), [320, 768, 1440, 2560], "the smallest, a tablet, a laptop, the largest");
  assert.equal(checkSizes(S, "all").length, 6);
});

test("real: resolveIn counts as the browser does: a <template>'s content is left out", async () => {
  const { parse } = await import("parse5");
  const k = "src/templates/home.mjs|promo|p.card|0", at = ' data-sk="src/templates/home.mjs:3:1" data-sk-k="' + k + '"';
  const tree = parse(`<!doctype html><html><body><template><p class="card"${at}>t</p></template><p class="card"${at}>a</p><p class="card"${at}>b</p></body></html>`);
  const card = (n) => ({ page: "", k, src: "src/templates/home.mjs:3:1", items: [], n, tag: "p", classes: ["card"] });
  const first = resolveIn(tree, card(0)), second = resolveIn(tree, card(1));
  assert.equal(first.all, 2, "two cards on the page, not three");
  assert.equal(first.el.childNodes[0].value, "a");
  assert.equal(second.el.childNodes[0].value, "b");
});

test("real: plan — tokens, components, elements (refreshed from today's source), structure, text, kept options", async () => {
  const s = await site();
  assert.equal(resolveIn(null, contacts), null);
  const P = await plan(s.S, OPS, { options: keptOptions(s.S) });
  const by = Object.fromEntries(P.items.map((i) => [i.id, i]));
  assert.deepEqual(P.groups.map((g) => g.id), ["tokens", "components", "elements", "structure", "text", "options"]);
  // tokens: file, the value's path, from → to
  assert.deepEqual(by["o-3"].edits, [{ file: "design/scale.json", path: "type.roles.type/h1.px.0", from: 32, to: 28 }, { file: "design/scale.json", path: "type.roles.type/h1.px.1", from: 64, to: 56 }]);
  assert.match(by["o-3"].title, /32 → 28 px at 320, 64 → 56 px at 1440/);
  assert.deepEqual(by["o-4"].edits, [{ file: "design/colors.json", path: "colors.lavender", from: "#b190ec", to: "#a080e0" }]);
  // components: the rule's place today (it moved from line 1 to 2), property: from → to
  assert.equal(by["o-2"].where, "src/styles/hero.css:2");
  assert.equal(by["o-2"].moved, "was line 1");
  assert.deepEqual(by["o-2"].changes.map((c) => [c.prop, c.from, c.to, c.off]), [["padding", "4px 8px", "8px 12px", true], ["letter-spacing", null, "0.1em", false]]);
  // elements: the template place from the source map run on today's text (line 4, not the anchor's 2), the item of data
  const el = by["o-1"].elements[0];
  assert.equal(el.src, "src/templates/home.mjs:4:95");
  assert.equal(el.moved, "was src/templates/home.mjs:2:95");
  assert.equal(el.repeat, "3 of 3, from src/data/site.json (0=Контакты), written from data/site.csv (build/data.mjs)");
  assert.match(by["o-1"].code, /item 0=Контакты/);
  assert.match(by["o-1"].code, /`hero__link--lavender`/);
  assert.match(by["o-1"].code, /`\.hero__link--lavender \{ color: var\(--c-lavender\) \}` in src\/styles\/hero\.css, next to `\.hero__link`/);
  // structure and text: from the template, not data
  assert.match(by["o-5"].title, /^Delete hero › note «Hi»/);
  assert.match(by["o-5"].code, /Remove its markup from the template at src\/templates\/home\.mjs:4/);
  assert.match(by["o-6"].title, /→ «Привет»/);
  // a kept option, not the one that was not kept
  assert.deepEqual(P.items.filter((i) => i.group === "options").map((i) => i.id), ["opt-1"]);
  assert.match(P.text, /## Tokens[\s\S]*## Components[\s\S]*## Elements[\s\S]*## Options/);
  assert.match((await plan(s.S, [])).text, /prototype is empty/);
  // an op on an element another op made, without that op: a note
  const made = await plan(s.S, [{ id: "o-9", kind: "style", scope: "element", targets: [{ ...note, p: "o-8:0" }], props: { color: { value: "red", off: true } } }]);
  assert.match(made.items[0].notes[0], /made by o-8, which is not picked/);
  assert.match(made.items[0].code, /off the system/);
});

test("real: a token op names its token, never a file or a path: refused when made, and read nowhere when already there", async () => {
  const s = await site();
  const bad = { id: "o-t", kind: "style", scope: "token", token: { kind: "role", name: "type/h1", file: "../../../package.json", path: ["name"], value: "x" } };
  assert.match(invalid(bad), /not by a file or a path/);
  assert.match(invalid({ ...bad, token: { kind: "colour", name: "ink", value: "#000000", path: ["colors", "ink"] } }), /not by a file or a path/);
  assert.equal(invalid({ ...bad, token: { kind: "role", name: "type/h1", px: [28, 56] } }), null, "a named token is still fine");
  const R = { json: () => { throw new Error("read"); } };
  assert.throws(() => tokenEdits(s.S, bad, R), /not by a file or a path/);
  // the plan (GET real/plan) of a prototype that holds one: a line that says why, and no file read outside the site's own
  const reads = [];
  const P = await plan(s.S, [bad], { read: (f) => { reads.push(f); return readFileSync(join(s.root, f), "utf8"); } });
  assert.match(P.items[0].error, /not by a file or a path/);
  assert.ok(!reads.some((f) => f.includes("package.json")), reads.join(", "));
});

test("real: writeTokens — written as text and built; refused → nothing changes and the ops stay", async () => {
  const s = await site();
  const api = createServer(s.cfg);
  await api.runTokens();
  try {
    const scale0 = s.read("design/scale.json");
    const store = fakeStore(OPS);
    const r = await writeTokens(s.S, OPS, { store, commit: api.ctx.commit });
    assert.equal(r.ok, true, r.message);
    assert.deepEqual(r.removed, ["o-3", "o-4"]);
    assert.equal(s.read("design/scale.json"), scale0.replace('"px": [32, 64]', '"px": [28, 56]'), "only the role's two numbers change");
    assert.match(s.read("design/colors.json"), /"lavender": "#a080e0"/);
    assert.match(s.read("src/styles/tokens.gen.css"), /--type-h1: 56px;/);
    assert.deepEqual(store.st.ops.map((o) => o.id), ["o-1", "o-2", "o-5", "o-6"], "the token ops left the prototype, the rest stayed");
    assert.equal(api.ctx.history().undo, r.label, "one step in the journal");
    assert.equal((await writeTokens(s.S, OPS.filter((o) => o.id === "o-1"), { store })).removed.length, 0, "no token ops: nothing to do");

    // a picked op the build refuses: the files as they were, the op still in the prototype
    const big = { id: "o-7", kind: "style", scope: "token", token: { kind: "role", name: "type/h1", px: [28, 120] } };
    const st2 = fakeStore([big]);
    const before = [s.read("design/scale.json"), s.read("src/styles/tokens.gen.css")];
    const bad = await writeTokens(s.S, [big], { store: st2, commit: api.ctx.commit });
    assert.equal(bad.ok, false);
    assert.match(bad.message, /type\/h1 at 1440: 120 is over 100/);
    assert.deepEqual([s.read("design/scale.json"), s.read("src/styles/tokens.gen.css")], before);
    assert.equal(st2.st.ops.length, 1);
    // without the server: the own write, the build, the files put back
    const bad2 = await writeTokens(s.S, [big], { store: st2, runTokens: api.runTokens });
    assert.equal(bad2.ok, false); assert.equal(s.read("design/scale.json"), before[0]);
    // a token the file does not hold
    const none = await writeTokens(s.S, [{ id: "o-8", kind: "style", scope: "token", token: { kind: "colour", name: "nope", value: "#000000" } }], { store: st2 });
    assert.equal(none.ok, false); assert.match(none.message, /no colour nope/);
  } finally { api.close(); }
});

test("real: request — a folder (request.md first, request.json) and a make-real comment, without a browser", async () => {
  const s = await site();
  const rest = OPS.filter((o) => o.scope !== "token");
  const r = await request(s.S, rest, { options: keptOptions(s.S), now: new Date(2026, 11, 14, 20, 1, 2) });
  assert.equal(r.ok, true);
  assert.equal(r.id, "make-real-2026-12-14-200102");
  assert.equal(r.expect, false, "no browser: nothing measured, and said so");
  const req = JSON.parse(s.read(`${r.dir}/request.json`));
  assert.deepEqual(req.ops, ["o-1", "o-2", "o-5", "o-6"]);
  assert.equal(req.kind, "make-real");
  assert.deepEqual(req.options.map((o) => o.id), ["opt-1"]);
  assert.equal(req.check, `npx site-kit studio real check ${r.comment}`);
  const md = s.read(`${r.dir}/request.md`);
  for (const want of ["# Make it real", "## What will change", "## Each change", "## How the code should be", "## Checking it", "src/templates/home.mjs:4:95", "never `!important`", r.comment]) assert.ok(md.includes(want), `request.md has ${want}`);
  const c = JSON.parse(s.read(`design/comments/${r.comment}.json`));
  assert.equal(c.kind, "make-real"); assert.equal(c.forClaude, true); assert.equal(c.status, "open");
  assert.deepEqual(c.ops, req.ops); assert.equal(c.request, r.dir);
  assert.equal(c.thread.length, 1); assert.match(c.thread[0].text, /^Make these real \(5 changes\)/);
  assert.deepEqual(commentsStore(s.S).list({ open: true, claude: true }).map((x) => x.id), [r.comment], "found as the guide finds open comments for Claude");
  assert.doesNotMatch(md, /## Answering/, "marked done by the check, not by hand");
  assert.deepEqual(c.anchor, { ...contacts, p: null }, "pinned to the first element it is about");
  const r2 = await request(s.S, rest, { now: new Date(2026, 11, 14, 20, 1, 2) });
  assert.equal(r2.id, "make-real-2026-12-14-200102-2", "two in a second");
  assert.equal((await request(s.S, OPS.filter((o) => o.scope === "token"))).id, null, "only tokens: nothing for Claude");
});

test("real: request — whole or not there: a throw on the way leaves no half-made folder and no comment", async () => {
  const s = await site();
  const rest = OPS.filter((o) => o.scope !== "token");
  const now = new Date(2026, 11, 14, 21, 0, 0), dir = join(s.root, "design/requests");
  const folders = () => (existsSync(dir) ? readdirSync(dir) : []);
  const comments = () => (existsSync(join(s.root, "design/comments")) ? readdirSync(join(s.root, "design/comments")) : []);
  // before the comment: a broken plan
  await assert.rejects(request(s.S, rest, { now, plan: { items: null } }));
  assert.deepEqual(folders(), []);
  // the comment cannot be made
  await assert.rejects(request(s.S, rest, { now, comments: { create: () => { throw new Error("no comments"); } } }), /no comments/);
  assert.deepEqual(folders(), []);
  // after the comment and request.json: request.md cannot be written (a plan without its groups)
  const P = await plan(s.S, rest);
  await assert.rejects(request(s.S, rest, { now, plan: { items: P.items } }));
  assert.deepEqual(folders(), [], "the folder is gone with what was written in it");
  assert.deepEqual(comments(), [], "and the comment made for it");
  // and a whole one still is whole
  const r = await request(s.S, rest, { now });
  assert.deepEqual(folders(), [r.id]);
  assert.ok(existsSync(join(dir, r.id, "request.md")) && existsSync(join(dir, r.id, "request.json")));
});

test("real: probes and pages — what is read on which element", () => {
  const p = probesOf(OPS, "");
  assert.deepEqual(p.map((x) => [x.op, x.kind]), [["o-1", "style"], ["o-2", "component"], ["o-5", "structure"], ["o-6", "text"]]);
  assert.deepEqual(p[1].props, ["padding", "letter-spacing"]);
  assert.equal(probesOf([{ id: "o-x", kind: "style", scope: "component", rule: { selector: ".btn:hover" }, props: { color: {} } }], "")[0].cannot.includes("state"), true);
  // an element's style in a state (from `style … --state hover`): never passed by a page at rest (the second review)
  const held = probesOf([{ id: "o-h", kind: "style", scope: "element", state: "hover", targets: [note], props: { color: {} } }], "");
  assert.match(held[0].cannot || "", /hover/);
  assert.equal(compare(held, { before: [{ found: true }], after: [{ found: true }] }, [{ found: true }], [{ found: true }]).diffs[0]?.kind, "cannot", "a page at rest never passes it");
  assert.deepEqual(pagesOf(OPS, ["", "about/"]), ["", "about/"]);
  const move = probesOf([{ id: "o-m", kind: "structure", op: "move", target: note, to: { parent: { ...note, k: "hero|section.hero|0" }, before: null } }], "");
  assert.deepEqual(move.map((x) => Object.keys(x).filter((k) => ["parent", "parentOf"].includes(k))), [["parentOf"], ["parent"]], "where it comes from and where it goes");
});

test("real: compare — equal passes; a different value or a missing element does not; an op must reach something", () => {
  const probes = [{ op: "o-1", kind: "style", anchor: contacts, props: ["color"] }, { op: "o-5", kind: "structure", parent: note }, { op: "o-6", kind: "text", anchor: note }, { op: "o-2", kind: "component", selector: ".hero__link", props: ["padding"] }];
  const lav = "rgb(177, 144, 236)", white = "rgb(255, 255, 255)";
  const m = {
    before: [{ found: true, values: { color: white } }, { found: true, children: ["a.x", "p.n"] }, { found: true, text: "Hi" }, { found: 3, values: [{ padding: "4px 8px" }] }],
    after: [{ found: true, values: { color: lav }, applied: true }, { found: true, children: ["a.x"] }, { found: true, text: "Привет" }, { found: 3, values: [{ padding: "8px 12px" }] }],
  };
  const good = [{ found: true, values: { color: lav } }, { found: true, children: ["a.x"] }, { found: true, text: "Привет" }, { found: 3, values: [{ padding: "8px 12px" }] }];
  assert.deepEqual(compare(probes, m, good, good), { diffs: [], reached: ["o-1", "o-5", "o-6", "o-2"] });
  // the code still white: with the prototype it is lavender (the prototype's !important), without it white
  const old = [{ found: true, values: { color: white } }, { found: true, children: ["a.x", "p.n"] }, { found: true, text: "Hi" }, { found: 3, values: [{ padding: "4px 8px" }] }];
  const d = compare(probes, m, old, good).diffs;
  assert.deepEqual(d.map((x) => [x.op, x.kind]), [["o-1", "differs"], ["o-5", "differs"], ["o-6", "differs"], ["o-2", "differs"]]);
  assert.match(d[0].why, /color is rgb\(255, 255, 255\); the prototype shows rgb\(177, 144, 236\)/);
  assert.match(d[1].why, /children are a\.x p\.n; the prototype shows a\.x/);
  // a structure op: the prototype's view at the request, not this load's (a duplicate applied again on code that
  // already has it would show one more)
  assert.deepEqual(compare([probes[1]], { before: [m.before[1]], after: [m.after[1]] }, [good[1]], [{ found: true, children: [] }]).diffs, []);
  // not found: never a pass
  assert.equal(compare([probes[0]], null, [{ found: false }], [{ found: false }]).diffs[0].kind, "missing");
  // the op did not reach the element here: no difference, and not reached (the check then asks for one place it did)
  assert.deepEqual(compare([probes[0]], { before: [m.before[0]], after: [{ found: true, values: { color: white }, applied: false }] }, [old[0]], [old[0]]), { diffs: [], reached: [] });
  assert.deepEqual(compare([probes[0]], null, [old[0]], [{ ...old[0], applied: false }]).reached, [], "unmeasured, and no sign it applied");
  assert.deepEqual(compare([probes[2]], null, [{ found: true, text: "Hi" }], [{ found: true, text: "Hi", applied: false }]).reached, [], "a text op the applier missed");
  // a component with no instance on this page: neither
  assert.deepEqual(compare([probes[3]], null, [{ found: 0, values: [] }], [{ found: 0, values: [] }]), { diffs: [], reached: [] });
  assert.equal(compare([{ ...probes[3], cannot: "a state" }], null, [{}], [{}]).diffs[0].kind, "cannot");
});

test("real: compare — structure: the code may add a modifier class where the prototype styled the element, nothing else", () => {
  // a move and a style op on one element: the prototype showed a.x (styled through data-sk-s), the clean code a.x.x--lavender
  assert.equal(sameChildren(["p.n", "a.x.x--lavender"], ["p.n", "a.x"]), true);
  assert.equal(sameChildren(["a.x"], ["a.x"]), true);
  assert.equal(sameChildren(["a.x.x--lavender.y--big"], ["a.x.y--big"]), true, "a modifier the prototype showed stays, another is added");
  assert.equal(sameChildren(["p.n"], ["p.n", "a.x"]), false, "a child less");
  assert.equal(sameChildren(["p.n", "a.x", "a.x"], ["p.n", "a.x"]), false, "a child more");
  assert.equal(sameChildren(["span.x"], ["a.x"]), false, "another tag");
  assert.equal(sameChildren(["a"], ["a.x"]), false, "a class dropped");
  assert.equal(sameChildren(["a.x--lavender"], ["a.x"]), false, "the block class dropped, a modifier in its place");
  assert.equal(sameChildren(["a.x.y"], ["a.x"]), false, "another class that is not a modifier");
  assert.equal(sameChildren(["a.x.x--lavender", "p.n"], ["p.n", "a.x"]), false, "another order");
  assert.equal(sameChildren(null, ["a.x"]), false);
  // through compare: the move with a style op on the same element passes; a real difference still differs
  const probe = [{ op: "o-5", kind: "structure", parent: note }];
  const m = { before: [{ found: true, children: ["a.x", "p.n"] }], after: [{ found: true, children: ["p.n", "a.x"] }] };
  assert.deepEqual(compare(probe, m, [{ found: true, children: ["p.n", "a.x.x--lavender"] }], [{ found: true, children: ["p.n", "a.x"] }]), { diffs: [], reached: ["o-5"] });
  assert.equal(compare(probe, m, [{ found: true, children: ["a.x.x--lavender", "p.n"] }], [{ found: true, children: ["p.n", "a.x"] }]).diffs[0].kind, "differs");
});

test("real: masks — an op left in the prototype on the same element and property hides the code", () => {
  const other = { id: "o-9", kind: "style", scope: "element", targets: [{ ...contacts }], props: { color: { value: "red" } } };
  assert.deepEqual(masks([OPS[0]], [other]), [{ op: "o-1", by: "o-9", props: ["color"] }]);
  assert.deepEqual(masks([OPS[0]], [{ ...other, props: { padding: {} } }]), []);
  assert.deepEqual(masks([OPS[0]], [{ ...other, targets: [note] }]), []);
  assert.deepEqual(masks([OPS[1]], [{ id: "o-8", kind: "style", scope: "component", rule: { selector: ".hero__link" }, props: { padding: {} } }]).map((x) => x.by), ["o-8"]);
});

/** a stand-in browser: what the page shows with and without the ops, from the code's state ("old" or "new") */
function fakeSnap(code) {
  const lav = "rgb(177, 144, 236)", white = "rgb(255, 255, 255)";
  return async (page, z, probes, { skip }) => probes.map((p) => {
    const proto = !skip;                                                    // the whole prototype is applied
    if (p.kind === "style") return { found: true, shown: true, values: { color: proto || code === "new" ? lav : white }, applied: proto, parentAnchor: null };
    if (p.kind === "text") return { found: true, text: proto || code === "new" ? "Привет" : "Hi" };
    if (p.kind === "structure") { const deleted = proto || code === "new"; return { found: true, children: deleted ? ["ul.hero__links"] : ["ul.hero__links", "p.hero__note"], parentAnchor: { page: "", k: "hero|section.hero|0", n: 0, items: [] }, applied: proto }; }
    if (p.kind === "component") return { found: 3, values: [{ padding: proto || code === "new" ? "8px 12px" : "4px 8px", "letter-spacing": proto || code === "new" ? "1.6px" : "normal" }] };
    return {};
  });
}

test("real: check — measured at the request; the old code fails with what differs, the new code passes and clears the ops", async () => {
  const s = await site();
  const rest = OPS.filter((o) => o.scope !== "token");
  const store = fakeStore([...rest, { id: "o-10", kind: "style", scope: "element", targets: [{ ...note, page: "" }], props: { padding: { value: "1px" } } }]);
  let state = "old";
  const snap = (...a) => fakeSnap(state)(...a);
  const r = await request(s.S, rest, { snap, componentPages: [""] });
  assert.equal(r.expect, true);
  const req = JSON.parse(s.read(`${r.dir}/request.json`));
  assert.deepEqual(req.expect.sizes.map((z) => z.w), [320, 768, 1440, 2560]);
  const m = req.expect.pages[""]["320x568"];
  const del = m.probes.find((p) => p.op === "o-5");
  assert.equal(del.parent.k, "hero|section.hero|0", "the deleted element's container, named from the code as it was");
  assert.match(s.read(`${r.dir}/request.md`), /color rgb\(255, 255, 255\) → \*\*rgb\(177, 144, 236\)\*\*/);

  // Claude has not written it yet
  const no = await check(s.S, r.comment, { store, snap });
  assert.equal(no.ok, false);
  assert.ok(no.diffs.length >= 4 * 4, "every op at every screen");
  assert.deepEqual(store.st.removed, [], "nothing leaves the prototype");
  let c = JSON.parse(s.read(`design/comments/${r.comment}.json`));
  assert.equal(c.status, "open"); assert.equal(c.thread.length, 2);
  assert.match(c.thread[1].text, /^Not yet:/);
  assert.match(c.thread[1].text, /o-1 hero › link «Контакты» on \/ at 320×568: color is rgb\(255, 255, 255\); the prototype shows rgb\(177, 144, 236\)/);

  // written: every value equal → the ops leave the prototype, the comment is done, the thread says what was checked
  state = "new";
  const yes = await check(s.S, r.comment, { store, snap });
  assert.equal(yes.ok, true, JSON.stringify(yes.diffs));
  assert.deepEqual(store.st.removed.at(-1).ids, ["o-1", "o-2", "o-5", "o-6"]);
  assert.deepEqual(store.st.ops.map((o) => o.id), ["o-10"], "an op not in the request stays");
  c = JSON.parse(s.read(`design/comments/${r.comment}.json`));
  assert.equal(c.status, "done");
  assert.match(c.thread.at(-1).text, /^Checked on \/ at 320×568, 768×1024, 1440×900, 2560×1440 \(8 loads, [\d.]+ s\): 4 changes \(o-1, o-2, o-5, o-6\)/);
  assert.equal(c.thread.at(-1).by, "Studio");
  assert.deepEqual(JSON.parse(s.read(`${r.dir}/request.json`)).status, "done", "the request follows its comment");
  // again: nothing left
  assert.match((await check(s.S, r.comment, { store, snap })).error, /no longer in the prototype/);
  assert.match((await check(s.S, "c-20261214-2000-nope", { store, snap })).error, /no comment c-20261214-2000-nope/);
  assert.match((await check(s.S, "../x", { store, snap })).error, /not a comment's id/);
});

test("real: check — an op that changed nothing anywhere never passes; an op added to the thread later is not cleared", async () => {
  const s = await site();
  const white = "rgb(255, 255, 255)";
  const flat = async (page, z, probes) => probes.map(() => ({ found: true, shown: true, values: { color: white }, applied: false }));
  const store = fakeStore([OPS[0], { id: "o-99", kind: "style", scope: "element", targets: [note], props: { padding: { value: "1px" } } }]);
  const r = await request(s.S, [OPS[0]], { snap: flat, sizes: [{ w: 390, h: 844 }] });
  const no = await check(s.S, r.comment, { store, snap: flat });
  assert.equal(no.ok, false);
  assert.match(no.text, /o-1: the prototype changed nothing measurable for it when the request was made/);
  // measured properly this time; then someone replies with --ops o-99: the check still clears only what it measured
  const r2 = await request(s.S, [OPS[0]], { snap: fakeSnap("old"), sizes: [{ w: 390, h: 844 }] });
  commentsStore(s.S).reply(r2.comment, { by: "Claude", text: "also this", ops: ["o-99"] });
  const yes = await check(s.S, r2.comment, { store, snap: fakeSnap("new") });
  assert.equal(yes.ok, true, yes.text);
  assert.deepEqual(store.st.ops.map((o) => o.id), ["o-99"]);
});

test("real: check — a kept option made real: the page's own code shows what the option showed; then it is discarded", async () => {
  const s = await site();
  const node = (sig, text, size) => ({ sig, text, values: { "font-size": size, color: "rgb(0, 0, 0)" } });
  let state = "old";
  const snap = async (page, z, probes, { off }) => probes.map((p) => {
    assert.equal(p.kind, "tree");
    if (page === "draft:opt-1") return { found: true, nodes: [node("main", "", "16px"), node("h1.hero__title", "Новый", "48px")] };
    assert.equal(off, true, "the page's code without the prototype");
    return { found: true, nodes: [node("main", "", "16px"), node("h1.hero__title", state === "new" ? "Новый" : "Старый", state === "new" ? "48px" : "40px")] };
  });
  const r = await request(s.S, [], { options: keptOptions(s.S), snap });
  assert.equal(r.ok, true);
  const discarded = [];
  const drafts = { discard: (id) => discarded.push(id) };
  const no = await check(s.S, r.comment, { store: fakeStore([]), snap, drafts, sizes: [{ w: 390, h: 844 }] });
  assert.equal(no.ok, false);
  assert.match(no.text, /opt-1 h1\.hero__title \(element 2\) on \/ at 320×568: its text is «Старый»; the option says «Новый»/, "at the screens the option was measured at when the request was made");
  assert.match(no.text, /font-size is 40px; the option shows 48px/);
  assert.deepEqual(discarded, []);
  state = "new";
  const yes = await check(s.S, r.comment, { store: fakeStore([]), snap, drafts, sizes: [{ w: 390, h: 844 }] });
  assert.equal(yes.ok, true, yes.text);
  assert.deepEqual(discarded, ["opt-1"]);
  assert.match(yes.text, /1 option \(opt-1\): the page's own code shows what the option showed/);
});

test("real: an option is checked against its look when the request was made, by tag, text and values (not class names), on the request's clock", async () => {
  const s = await site();
  const node = (sig, text, size) => ({ sig, text, values: { "font-size": size } });
  let optionNow = "kept", code = "new";
  const clocks = new Set();
  const snap = async (page, z, probes) => probes.map(() => {
    if (page === "draft:opt-1") return { found: true, nodes: [node("main", "", "16px"), node("h1.li__title", optionNow === "kept" ? "Новый" : "Сломан", optionNow === "kept" ? "48px" : "12px")] };
    return { found: true, nodes: [node("main", "", "16px"), node("h1.hero__title", code === "new" ? "Новый" : "Старый", code === "new" ? "48px" : "40px")] };
  });
  const r = await request(s.S, [], { options: keptOptions(s.S), snap, now: new Date("2026-12-14T10:00:00Z") });
  const req = JSON.parse(readFileSync(join(s.root, r.dir, "request.json"), "utf8"));
  assert.equal(req.clock, Date.parse("2026-12-14T10:00:00Z"), "the request keeps its clock for the check");
  assert.equal(Object.keys(req.optionTrees.trees["opt-1"]).length, 4, "the option measured at every screen");
  optionNow = "broken";   // the code changed rules the option was drawn over: the option's page now looks otherwise
  const res = await check(s.S, r.comment, { store: fakeStore([]), snap, drafts: { discard: () => {} } });
  assert.equal(res.ok, true, res.text);
  // the clock reaches the shooter: shooterSnap passes it to withPage
  const shooter = { withPage: async (path, w, h, fn, opt) => { clocks.add(opt.clock); return null; } };
  const { shooterSnap } = await import("../studio/proto/real.mjs");
  await shooterSnap(s.S, shooter, { anchorSource: "export const x = 1;", clock: 1234 })("", { w: 1, h: 1 }, [], {});
  assert.deepEqual([...clocks], [1234]);
});

test("real: check — an op left on the same element blocks the check instead of passing it", async () => {
  const s = await site();
  const store = fakeStore([OPS[0], { id: "o-9", kind: "style", scope: "element", targets: [{ ...contacts }], props: { color: { value: "red" } } }]);
  const r = await request(s.S, [OPS[0]], { snap: fakeSnap("old") });
  const res = await check(s.S, r.comment, { store, snap: fakeSnap("new") });
  assert.equal(res.ok, false);
  assert.match(res.text, /not checkable while o-9 stays in the prototype/);
});

test("real: the routes — plan, start (tokens written, the rest a request), check", async () => {
  const s = await site();
  const store = fakeStore(OPS);
  const api = createServer(s.cfg, { ctx: { store } });
  await api.runTokens();
  const srv = http.createServer((req, res) => api.handle(req, res, req.url.split("?")[0].replace(/^\/api\//, "")));
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${srv.address().port}/api/`;
  const post = async (p, b) => (await fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();
  try {
    const P = await (await fetch(base + "real/plan?ids=o-1,o-3")).json();
    assert.deepEqual(P.items.map((i) => i.id).sort(), ["o-1", "o-3"]);
    assert.equal((await (await fetch(base + "real/plan")).json()).items.length, OPS.length + 1, "every op and the kept option");
    const r = await post("real/start", { ids: ["o-1", "o-3", "o-4"] });
    assert.equal(r.ok, true, r.message || r.error);
    assert.deepEqual(r.tokens.removed, ["o-3", "o-4"]);
    assert.deepEqual(r.request.ops, ["o-1"]);
    assert.ok(existsSync(join(s.root, r.request.dir, "request.md")));
    assert.equal(r.history.undo, r.tokens.label);
    assert.deepEqual(store.st.ops.map((o) => o.id), ["o-1", "o-2", "o-5", "o-6"]);
    assert.equal((await post("real/start", { ids: ["o-404"] })).error, "none of o-404 is in the prototype");
    const ch = await post("real/check", { comment: r.request.comment });
    assert.equal(ch.ok, false, "no browser here: never a pass");
    assert.equal((await post("real/check", { comment: "../x" })).ok, false);
  } finally { srv.close(); api.close(); }
});

test("real: the server's own store — tokens and the prototype in one step: one undo puts the ops back", async () => {
  const s = await site();
  const api = createServer(s.cfg);
  await api.runTokens();
  const srv = http.createServer((req, res) => api.handle(req, res, req.url.split("?")[0].replace(/^\/api\//, "")));
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${srv.address().port}/api/`;
  const post = async (p, b) => (await fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b || {}) })).json();
  try {
    const added = api.store.add([{ id: "o-tokh1", kind: "style", scope: "token", label: "h1 28–56", token: { kind: "role", name: "type/h1", px: [28, 56] } }, { id: "o-elem1", kind: "style", scope: "element", targets: [contacts], props: { color: { value: "var(--c-lavender)", token: "lavender" } } }], "two edits");
    assert.equal(added.ok, true, added.message);
    const scale0 = s.read("design/scale.json"), proto0 = s.read("design/prototype/prototype.json");
    const r = await post("real/start", { ids: ["o-tokh1"] });
    assert.equal(r.ok, true, r.message || r.error);
    assert.equal(r.request, null, "only a token: no request");
    assert.match(s.read("design/scale.json"), /"px": \[28, 56\]/);
    assert.deepEqual(api.store.read().ops.map((o) => o.id), ["o-elem1"]);
    assert.equal(r.history.undo, r.tokens.label);
    const u = await post("undo");
    assert.equal(u.ok, true, u.message);
    assert.equal(s.read("design/scale.json"), scale0, "the token's file as it was");
    assert.equal(s.read("design/prototype/prototype.json"), proto0, "and the op back in the prototype, in the same undo");
  } finally { srv.close(); api.close(); }
});

test("real: anchor.js as a page script", () => {
  const src = "export function find(doc, a) { return doc.querySelector(a.path); }\nexport const findAll = (doc, a) => [...doc.querySelectorAll(a.path)];\nfunction helper() {}\nexport { helper };\n";
  const js = anchorScript(src);
  assert.doesNotMatch(js, /\bexport\b/);
  const win = {}; new Function("window", js)(win);
  assert.equal(typeof win.__skRealAnchor.find, "function");
  assert.equal(win.__skRealAnchor.anchorOf, null);
  assert.throws(() => anchorScript("import x from './y.js';\n"), /imports other modules/);
});

// ── in a real browser: a page whose stand-in applier honours ?sk-proto-skip (the lead's applier.js does the same) ──
const BROWSER = process.env.SITE_KIT_BROWSER === "1";
test("real: check in Chromium — loads with and without the ops, computed values on the elements", { skip: !BROWSER && "set SITE_KIT_BROWSER=1" }, async () => {
  const s = await site();
  let code = "old";
  // the page: the hero's links; the stand-in applier paints o-1 (Контакты → lavender) unless skipped
  const page = () => `<!doctype html><html><head><style>.hero__link{color:#fff;background:#000}${code === "new" ? ".hero__link--lavender{color:#b190ec}" : ""}</style></head><body><ul class="hero__links">`
    + ["Каталог", "Бизнесу", "Контакты"].map((t, i) => `<li data-sk-item="src/data/site.json#/links/${i}" data-sk-ik="0=${t}"><a class="hero__link${code === "new" && i === 2 ? " hero__link--lavender" : ""}" data-sk-k="src/templates/home.mjs|hero|a.hero__link|0" href="#">${t}</a></li>`).join("")
    + `</ul><script>(function(){var skip=(new URLSearchParams(location.search).get("sk-proto-skip")||"").split(",");var st=document.createElement("style");if(skip.indexOf("o-1")<0){st.textContent='[data-sk-s~="o-1"]{color:#b190ec !important}';var a=document.querySelectorAll(".hero__links a")[2];a.setAttribute("data-sk-s","o-1");}document.head.appendChild(st);window.__skProto={applied:function(){return []}};})();</script></body></html>`;
  const srv = http.createServer((req, res) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(page()); });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${srv.address().port}/`;
  const shooter = createShooter(s.cfg, { baseUrl: () => base });
  const store = fakeStore([OPS[0]]);
  try {
    const snap = shooterSnap(s.S, shooter, { shots: join(s.root, "shots") });   // studio/anchor.js finds the elements
    const t0 = Date.now();
    const r = await request(s.S, [OPS[0]], { snap, sizes: [{ w: 390, h: 844 }, { w: 1440, h: 900 }] });
    assert.equal(r.expect, true, r.why);
    const m = JSON.parse(s.read(`${r.dir}/request.json`)).expect.pages[""]["390x844"];
    assert.equal(m.before[0].values.color, "rgb(255, 255, 255)");
    assert.equal(m.after[0].values.color, "rgb(177, 144, 236)");
    assert.equal(m.after[0].applied, true);
    const no = await check(s.S, r.comment, { store, snap });
    assert.equal(no.ok, false);
    assert.match(no.text, /color is rgb\(255, 255, 255\); the prototype shows rgb\(177, 144, 236\)/);
    code = "new";
    const yes = await check(s.S, r.comment, { store, snap });
    assert.equal(yes.ok, true, yes.text);
    assert.deepEqual(store.st.ops, []);
    console.log(`  real in Chromium: request + two checks, ${((Date.now() - t0) / 1000).toFixed(1)} s (8 + 8 loads, cloud machine)`);
  } finally { await shooter.close(); srv.close(); }
});

test("real: a component op names a stylesheet of the site, never another file", async () => {
  const { cssPath } = await import("../studio/proto/real.mjs");
  assert.deepEqual(["src/styles/a.css", "../x.css", "/etc/p.css", "a/../b.css", "package.json"].map(cssPath), [true, false, false, false, false]);
});


test("real: withdraw — a request never outlives an op taken off the prototype later; empty, it closes", async () => {
  const s = await site();
  const rest = [OPS[0], OPS[4], OPS[5]];
  const r = await request(s.S, rest, { now: new Date(2026, 11, 15, 10, 0, 0) });
  const cs = commentsStore(s.S);
  const store = fakeStore(rest);
  // nothing gone: nothing changes
  assert.deepEqual((await withdraw(s.S, { store, comments: cs })).changed, []);
  // o-5 taken off with ×: the thread, request.md and request.json say so; the comment stays open for the rest
  await store.remove(["o-5"], "Taken off");
  const w = await withdraw(s.S, { store, comments: cs });
  assert.deepEqual(w.changed, [{ comment: r.comment, request: r.dir, withdrawn: ["o-5"], closed: false }]);
  let c = cs.get(r.comment);
  assert.equal(c.status, "open");
  assert.match(c.thread.at(-1).text, /1 change was taken off the prototype after this request: .*o-5.*Leave it out; the rest stands \(o-1, o-6\)/);
  assert.match(s.read(`${r.dir}/request.md`), /^# Make it real: [^\n]+\n\n> \*\*Withdrawn \([^)]+\):\*\* 1 change was taken off/);
  assert.deepEqual(JSON.parse(s.read(`${r.dir}/request.json`)).withdrawn, ["o-5"]);
  // asked again: already said
  assert.deepEqual((await withdraw(s.S, { store, comments: cs })).changed, []);
  // the rest thrown away: closed (resolved), not done (nothing was made real)
  await store.remove(["o-1", "o-6"], "Thrown away");
  const w2 = await withdraw(s.S, { store, comments: cs });
  assert.deepEqual(w2.changed.map((x) => [x.withdrawn, x.closed]), [[["o-1", "o-6"], true]]);
  c = cs.get(r.comment);
  assert.equal(c.status, "resolved");
  assert.match(c.thread.at(-1).text, /Nothing is left to make real: the request is closed/);
  assert.equal(JSON.parse(s.read(`${r.dir}/request.json`)).status, "resolved");
  // a check of it says nothing is left
  const k = await check(s.S, r.comment, { store, comments: cs, snap: async () => null });
  assert.equal(k.ok, false);
  assert.match(k.error, /Nothing left to check/);
});
