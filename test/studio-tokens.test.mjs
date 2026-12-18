// studio/proto/tokens.mjs, studio/contrast.js and studio/routes/tokens.mjs on a small site of their own: its tokens
// build finds its root from its own file (as qq's does), refuses a size over 100 and a text colour too close to its
// ground, and counts its runs, so the test sees the cache. The site's own files are never written.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, statSync, existsSync, lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { settingsOf } from "../studio/settings.mjs";
import { createTokens, applyTokenOps, tokenOpsOf, cssOfDecls } from "../studio/proto/tokens.mjs";
import { ratio, pairsOf } from "../studio/contrast.js";
import tokensRoutes, { infoOf } from "../studio/routes/tokens.mjs";

const SCALE = `{
  "$about": ["The sizes."],
  "range": { "from": 320, "to": 1440 },
  "ladder": { "steps": [[2, 24], [4, 64], [8, 128]] },
  "type": {
    "roles": {
      "type/h1":   { "px": [32, 64], "use": "titles" },
      "type/body": { "px": [16, 18], "use": "text" }
    },
    "relations": { "min": 1.125, "pairs": [["type/h1", "type/body"]] }
  },
  "space": { "roles": { "gutter": { "px": [16, 40], "css": "--gutter", "use": "the page's margin" } } }
}
`;
const COLOURS = `{
  "colors": { "ink": "#222222", "ink-70": "#222222b3", "paper": "#ffffff", "lavender": "#b190ec" },
  "contrast": { "pairs": [["ink", "paper", 4.5], ["ink-70", "paper", 4.5]] }
}
`;
// the site's tokens build: root from its own place, a count of its runs, the rules, one CSS file with an at-rule
const BUILD = `import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { resolve } from "node:path";
const root = resolve(import.meta.dirname, "..");
appendFileSync(resolve(root, "runs.txt"), "x");
const sc = JSON.parse(readFileSync(resolve(root, "design/scale.json"), "utf8"));
const co = JSON.parse(readFileSync(resolve(root, "design/colors.json"), "utf8"));
const errors = [];
const roles = [...Object.entries(sc.type.roles).map(([n, r]) => ["--" + n.replace("/", "-"), r.px]), ...Object.entries(sc.space.roles).map(([n, r]) => [r.css, r.px])];
for (const [css, px] of roles) for (const v of px) if (v > 100) errors.push(css + ": " + v + " is more than 100");
for (const [fg, bg] of co.contrast.pairs) if (co.colors[fg].slice(0, 7) === co.colors[bg].slice(0, 7)) errors.push("colour " + fg + " on " + bg + ": 1.00:1, less than 4.5:1");
if (errors.length) throw new Error("design/ breaks its own rules:\\n  " + errors.join("\\n  "));
const f = (px) => px[0] === px[1] ? px[0] + "px" : "clamp(" + px[0] + "px, calc(" + px[0] + "px + (100vw - 320px) * " + (px[1] - px[0]) + " / " + (sc.range.to - sc.range.from) + "), " + px[1] + "px)";
const lines = ["/* generated */", ":root {", ...roles.filter(([c]) => c !== "--gutter").map(([c, px]) => "  " + c + ": " + f(px) + ";"), ...Object.entries(co.colors).map(([k, v]) => "  --c-" + k + ": " + v + ";"), "}",
  "@media (min-width: 40em) {", "  :root { --gutter: " + f(sc.space.roles.gutter.px) + "; }", "}", ""];
writeFileSync(resolve(root, "src/styles/base/tokens.gen.css"), lines.join("\\n"));
`;
const STYLE = `.title { font-size: var(--type-h1); }
@media (min-width: 40em) {
  .card h3 { font: 700 var(--type-h1) / 1.1 sans-serif; }
}
:root, [data-ground="paper"] { --g-bg: var(--c-paper); --g-fg: var(--c-ink); --g-soft: var(--c-ink-70); }
.text { color: var(--g-fg); }
.note { color: var(--g-soft); border-color: var(--g-fg); }
`;

function site() {
  const root = mkdtempSync(join(tmpdir(), "sk-tokens-"));
  for (const d of ["build", "design", "design/bench", "src/styles/base", "src/styles/components", "node_modules/some-package"]) mkdirSync(join(root, d), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "fixture", type: "module", scripts: { tokens: "node build/tokens.mjs" } }));
  writeFileSync(join(root, "build/tokens.mjs"), BUILD);
  writeFileSync(join(root, "build/other.mjs"), "throw new Error('not for the copy')\n");
  writeFileSync(join(root, "design/scale.json"), SCALE);
  writeFileSync(join(root, "design/colors.json"), COLOURS);
  writeFileSync(join(root, "design/bench/big.json"), "{}");
  writeFileSync(join(root, "src/styles/components/card.css"), STYLE);
  writeFileSync(join(root, "node_modules/some-package/index.js"), "export default 1;\n");
  const cfg = {
    root, name: "fixture", paths: { scale: "design/scale.json", styles: "src/styles" },
    colours: { file: "design/colors.json" }, css: { tokens: ["src/styles/base/tokens.gen.css"] },
    studio: { prototype: "design/prototype", comments: "design/comments" },   // round 2's places, named (the default is design/studio: test/studio-canvas.test.mjs)
  };
  const S = settingsOf(cfg);
  // the site has built its tokens once, as `npm run tokens` would before dev
  return { root, cfg, S };
}
const runs = (T) => { try { return readFileSync(join(T.copy, "runs.txt"), "utf8").length; } catch { return 0; } };
const snapshot = (root) => ["design/scale.json", "design/colors.json", "src/styles/base/tokens.gen.css"].map((f) => {
  const p = join(root, f);
  return existsSync(p) ? { f, text: readFileSync(p, "utf8"), mtime: statSync(p).mtimeMs } : { f, text: null };
});

async function built() {
  const s = site();
  const { execFileSync } = await import("node:child_process");
  execFileSync(process.execPath, ["build/tokens.mjs"], { cwd: s.root });
  writeFileSync(join(s.root, "runs.txt"), "");
  return s;
}

test("tokens: the token parts of ops; the ops applied to the texts change only the values' characters", () => {
  const ops = [
    { id: "o-1", kind: "style", scope: "token", token: { kind: "role", name: "type/h1", px: [36, 72] } },
    { id: "o-2", kind: "style", scope: "element", targets: [], props: {} },
    { kind: "colour", name: "ink", value: "#111111" },
  ];
  assert.deepEqual(tokenOpsOf(ops), [{ kind: "role", name: "type/h1", px: [36, 72] }, { kind: "colour", name: "ink", value: "#111111" }]);
  const t = applyTokenOps({ scale: SCALE, colours: COLOURS }, ops);
  assert.equal(t.scale, SCALE.replace('"px": [32, 64]', '"px": [36, 72]'));
  assert.equal(t.colours, COLOURS.replace('"ink": "#222222"', '"ink": "#111111"'));
  const g = applyTokenOps({ scale: SCALE, colours: COLOURS }, [{ kind: "role", name: "--gutter", px: [20, 48] }, { kind: "range", from: 360, to: 1440 }]);
  assert.match(g.scale, /"gutter": \{ "px": \[20, 48\]/, "a role by its custom property, in the space roles");
  assert.match(g.scale, /"range": \{ "from": 360, "to": 1440 \}/);
  assert.match(applyTokenOps({ scale: SCALE, colours: COLOURS }, [{ kind: "role", name: "type/nope", px: [1, 2] }]).error, /no role type\/nope/);
  assert.match(applyTokenOps({ scale: SCALE, colours: COLOURS }, [{ kind: "colour", name: "ink", value: "purple" }]).error, /not a colour/);
  assert.match(applyTokenOps({ scale: SCALE, colours: COLOURS }, [{ kind: "colour", name: "nope", value: "#000000" }]).error, /no colour nope/);
  assert.equal(cssOfDecls([{ at: [], selector: ":root", prop: "--a", value: "1px" }, { at: ["@media (x)"], selector: ":root", prop: "--b", value: "2px" }, { at: [], selector: ":root", prop: "--c", value: "3px" }]),
    ":root{--a:1px;--c:3px}@media (x){:root{--b:2px}}");
});

test("tokens: an accepted edit gives the declarations it changed, in their at-rules; the site's files untouched", async () => {
  const { root, S } = await built();
  const before = snapshot(root);
  const T = createTokens(S);
  const r = await T.check([{ id: "o-1", kind: "style", scope: "token", token: { kind: "role", name: "type/h1", px: [36, 72] } }]);
  assert.equal(r.ok, true, r.message);
  assert.equal(r.css, ":root{--type-h1:clamp(36px, calc(36px + (100vw - 320px) * 36 / 1120), 72px)}");
  assert.deepEqual(r.changed, ["--type-h1"]);
  assert.ok(r.ms >= 0 && r.cached === false);
  const g = await T.check([{ kind: "role", name: "gutter", px: [20, 48] }, { kind: "colour", name: "lavender", value: "#C0A0F0" }]);
  assert.equal(g.ok, true, g.message);
  assert.equal(g.css, ":root{--c-lavender:#c0a0f0}@media (min-width: 40em){:root{--gutter:clamp(20px, calc(20px + (100vw - 320px) * 28 / 1120), 48px)}}");
  assert.deepEqual(g.changed.sort(), ["--c-lavender", "--gutter"]);
  const none = await T.check([]);
  assert.deepEqual([none.ok, none.css, none.changed], [true, "", []], "no ops: nothing differs from the site's own CSS");
  // only the build's own files are in the copy: real copies, never links (but node_modules)
  assert.deepEqual(T.mirrored().sort(), ["build/tokens.mjs", "design/colors.json", "design/scale.json", "package.json"]);
  assert.ok(!lstatSync(join(T.copy, "build/tokens.mjs")).isSymbolicLink());
  assert.ok(lstatSync(join(T.copy, "node_modules")).isSymbolicLink());
  assert.ok(!existsSync(join(T.copy, "design/bench")), "the scale's folder's own files only, not its subfolders");
  assert.deepEqual(snapshot(root), before, "the site's scale, colours and token CSS: same bytes, same mtimes");
  assert.equal(readFileSync(join(root, "runs.txt"), "utf8"), "", "the build never ran in the site");
  T.close();
});

test("tokens: a refused edit gives the build's own message; a bad op is refused without a build", async () => {
  const { root, S } = await built();
  const before = snapshot(root);
  const T = createTokens(S);
  const r = await T.check([{ kind: "role", name: "type/h1", px: [32, 120] }]);
  assert.equal(r.ok, false);
  assert.equal(r.message, "design/ breaks its own rules:\n--type-h1: 120 is more than 100");
  assert.equal(r.css, "");
  const c = await T.check([{ kind: "colour", name: "ink-70", value: "#ffffffb3" }]);
  assert.equal(c.ok, false);
  assert.match(c.message, /colour ink-70 on paper: 1\.00:1, less than 4\.5:1/);
  const n = runs(T);
  const bad = await T.check([{ kind: "role", name: "type/nope", px: [10, 20] }]);
  assert.deepEqual([bad.ok, runs(T)], [false, n], "refused before any build");
  assert.match(bad.message, /no role type\/nope/);
  // after a refusal the next good check is right (the copy's output is never an earlier build's)
  const ok = await T.check([{ kind: "role", name: "type/body", px: [16, 20] }]);
  assert.equal(ok.ok, true, ok.message);
  assert.deepEqual(ok.changed, ["--type-body"]);
  assert.deepEqual(snapshot(root), before, "the site's files untouched after refusals");
});

test("tokens: checks are cached by the ops' token parts and the real files; one build at a time", async () => {
  const { root, S } = await built();
  const T = createTokens(S);
  const op = (id) => ({ id, at: new Date().toISOString(), label: "h1", kind: "style", scope: "token", token: { kind: "role", name: "type/h1", px: [40, 80] } });
  const a = await T.check([op("o-1")]);
  assert.equal(runs(T), 1);
  const b = await T.check([op("o-2")]);
  assert.equal(b.cached, true, "another id, time and label: the same token change");
  assert.equal(runs(T), 1, "no second build");
  assert.equal(b.css, a.css);
  const refused = await T.check([{ kind: "role", name: "type/h1", px: [40, 200] }]);
  const again = await T.check([{ kind: "role", name: "type/h1", px: [40, 200] }]);
  assert.deepEqual([refused.ok, again.ok, again.cached, again.message], [false, false, true, refused.message], "a refusal is cached too");
  assert.equal(runs(T), 2);
  // the site's own scale moved (made real, or edited by hand): the cache does not answer for the old one
  writeFileSync(join(root, "design/scale.json"), SCALE.replace('"px": [16, 18]', '"px": [16, 20]'));
  const c = await T.check([op("o-3")]);
  assert.equal(c.cached, false);
  assert.equal(runs(T), 3);
  // concurrent checks run one after another, each with its own answer
  const many = await Promise.all([[36, 72], [40, 72], [44, 72], [36, 72]].map((px) => T.check([{ kind: "role", name: "type/h1", px }])));
  assert.ok(many.every((m) => m.ok));
  assert.match(many[1].css, /--type-h1:clamp\(40px/);
  assert.match(many[2].css, /--type-h1:clamp\(44px/);
  assert.equal(many[3].cached, true);
  assert.equal(runs(T), 6);
});

test("tokens: a build that does not end gives no verdict and is not cached; two checkers never share a copy", async () => {
  const { root, S } = await built();
  const flag = join(root, "slow-once");
  writeFileSync(flag, "");
  // the copy's build waits two seconds the first time (a busy machine), then builds as usual
  writeFileSync(join(root, "build/tokens.mjs"), `import { existsSync, rmSync } from "node:fs";
if (existsSync(${JSON.stringify(flag)})) { rmSync(${JSON.stringify(flag)}); await new Promise((r) => setTimeout(r, 2000)); }
` + BUILD);
  const T = createTokens(S, { timeout: 500 });
  const op = [{ kind: "role", name: "type/h1", px: [36, 72] }];
  const a = await T.check(op);
  assert.deepEqual([a.ok, a.infra], [false, true]);
  assert.match(a.message, /took more than 0\.5 s/);
  const b = await T.check(op);
  assert.deepEqual([b.ok, b.cached], [true, false], "tried again, not answered from the cache");
  const U = createTokens(S);
  assert.notEqual(U.copy, T.copy, "another checker, another copy");
  const [x, y] = await Promise.all([T.check([{ kind: "role", name: "type/h1", px: [40, 72] }]), U.check([{ kind: "role", name: "type/h1", px: [44, 72] }])]);
  assert.match(x.css, /clamp\(40px/); assert.match(y.css, /clamp\(44px/);
  U.close();
  assert.ok(!existsSync(U.copy), "a closed checker's copy is gone");
});

test("tokens: a site that has not built its tokens yet is diffed against a build of its own files in the copy", async () => {
  const { root, S } = site();
  const T = createTokens(S);
  const r = await T.check([{ kind: "colour", name: "ink", value: "#000000" }]);
  assert.equal(r.ok, true, r.message);
  assert.equal(r.css, ":root{--c-ink:#000000}");
  assert.ok(!existsSync(join(root, "src/styles/base/tokens.gen.css")), "still not written in the site");
});

test("contrast: the build's own arithmetic (ground over white, then the colour over it)", () => {
  assert.equal(Math.round(ratio("#000000", "#ffffff") * 100) / 100, 21);
  assert.equal(ratio("#ffffff", "#ffffff"), 1);
  assert.equal(ratio("#000000", "#ffffff"), ratio("#ffffff", "#000000"), "the order of the two does not matter");
  // qq's own figures (build/tokens.mjs on design/colors.json): ink-70 on paper 5.18, on cloud 4.99
  assert.equal(Math.round(ratio("#2d2f33b3", "#ffffff") * 100) / 100, 5.18);
  assert.equal(Math.round(ratio("#2d2f33b3", "#f6f6f6") * 100) / 100, 4.99);
  assert.equal(Math.round(ratio("#ffffff99", "#000000") * 100) / 100, 7.37);
  const json = JSON.parse(COLOURS);
  const p = pairsOf(json);
  assert.deepEqual(p.map((x) => [x.fg, x.bg, x.min, x.ok]), [["ink", "paper", 4.5, true], ["ink-70", "paper", 4.5, true]]);
  assert.ok(p[0].ratio > 15 && p[0].fgValue === "#222222");
  const own = pairsOf(json, { studio: { contrast: () => [{ fg: "lavender", bg: "paper", min: 4.5 }, ["nope", "paper", 3]] } });
  assert.deepEqual(own.map((x) => [x.fg, x.ok, x.missing]), [["lavender", false, false], ["nope", false, true]], "the adapter's pairs; an unknown colour fails");
});

test("routes: tokens/info and tokens/uses (the prototype's token ops applied; uses through custom properties)", async () => {
  const { root, cfg, S } = await built();
  let out;
  const R = tokensRoutes({ S, cfg, abs: (p) => resolve(root, p), json: (res, code, body) => { out = { code, body }; } });
  const call = async (k, qs = "") => { const url = new URL("http://x/?" + qs); await R[k]({}, {}, { url, q: (n) => url.searchParams.get(n) }); return out; };
  let r = await call("GET tokens/info");
  assert.equal(r.code, 200);
  const h1 = r.body.roles.find((x) => x.name === "type/h1");
  assert.deepEqual([h1.kind, h1.css, h1.px, h1.use, h1.off], ["type", "--type-h1", [32, 64], "titles", [false, false]]);
  assert.deepEqual(r.body.roles.find((x) => x.name === "gutter").css, "--gutter");
  assert.equal(r.body.ladder.at(-1), 128);
  assert.deepEqual(r.body.relations.map((x) => x.ok), [true]);
  assert.deepEqual(r.body.colours.map((c) => c.name), ["ink", "ink-70", "paper", "lavender"]);
  assert.deepEqual(r.body.pairs.map((p) => p.ok), [true, true]);
  assert.equal(r.body.failing, 0);
  // the prototype's token ops: values as the prototype makes them, each with the site's own
  mkdirSync(join(root, "design/prototype"), { recursive: true });
  writeFileSync(join(root, "design/prototype/prototype.json"), JSON.stringify({ version: 1, ops: [
    { id: "o-1", kind: "style", scope: "token", token: { kind: "role", name: "type/h1", px: [36, 72] } },
    { id: "o-2", kind: "style", scope: "token", token: { kind: "colour", name: "ink-70", value: "#2222224d" } },
  ] }));
  r = await call("GET tokens/info");
  const p1 = r.body.roles.find((x) => x.name === "type/h1");
  assert.deepEqual([p1.px, p1.site, p1.moved], [[36, 72], [32, 64], true]);
  assert.equal(r.body.roles.find((x) => x.name === "type/body").moved, false);
  const c = r.body.colours.find((x) => x.name === "ink-70");
  assert.deepEqual([c.value, c.site, c.moved], ["#2222224d", "#222222b3", true]);
  assert.deepEqual([r.body.pairs[1].ok, r.body.failing, r.body.proto.ops], [false, 1, 2], "the pair the prototype breaks fails");
  r = await call("GET tokens/info", "proto=0");
  assert.deepEqual(r.body.roles.find((x) => x.name === "type/h1").px, [32, 64]);
  // uses
  r = await call("GET tokens/uses", "name=--type-h1");
  assert.deepEqual(r.body.uses.map((u) => [u.file, u.line, u.selector, u.at, u.prop]), [
    ["src/styles/components/card.css", 1, ".title", [], "font-size"],
    ["src/styles/components/card.css", 3, ".card h3", ["@media (min-width: 40em)"], "font"],
  ]);
  r = await call("GET tokens/uses", "name=--c-ink");
  assert.deepEqual(r.body.uses.map((u) => u.via), [["--g-fg"]], "--c-ink, not --c-ink-70; handed to --g-fg");
  assert.deepEqual(r.body.through["--g-fg"].map((u) => u.selector), [".text", ".note"]);
  r = await call("GET tokens/uses", "name=a)b");
  assert.equal(r.code, 400);
  assert.ok(infoOf({ scale: JSON.parse(SCALE), colours: null }).pairs.length === 0, "no colours file: no pairs");
});
