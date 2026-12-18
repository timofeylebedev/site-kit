// Layout steps written by name (`@container col (--M)`, the width in an @custom-media the site's CSS build writes in,
// qq round 3) and by their width (round-2 sites): the checks' layout-steps rule and the report's container steps read
// both. No browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { sourceRules, customMediaOf, resolveMedia } from "../checks/source.mjs";
import { stepsOf, containerSteps } from "../report/parts.mjs";

const scale = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures/checks/site/design/scale.json"), "utf8"));
const MEDIA = "@custom-media --S (width >= 22rem);\n@custom-media --M (width >= 43rem);\n@custom-media --L (width >= 58rem);\n";

function site(page, tokens = "") {
  const root = mkdtempSync(join(tmpdir(), "kit-steps-"));
  const put = (f, t) => { mkdirSync(join(root, f, ".."), { recursive: true }); writeFileSync(join(root, f), t); };
  put("design/scale.json", JSON.stringify(scale));
  put("design/decisions.json", JSON.stringify({ decisions: [] }));
  put("src/styles/base/tokens.gen.css", ":root {\n  --ink: #000;\n}\n" + tokens);
  put("src/styles/page.css", page);
  put("src/scripts/a.js", "");
  return { name: "Steps", root, paths: { dist: "dist", scale: "design/scale.json", decisions: "design/decisions.json", styles: "src/styles", scripts: "src/scripts" },
    css: { tokens: ["src/styles/base/tokens.gen.css"] }, rules: { steps: { shared: ["22rem", "43rem", "58rem"], own: [] }, learnings: {} } };
}
const stepsRule = (s) => sourceRules(s).results.find((r) => r.id === "layout-steps");

test("custom media read and written out: a known name becomes its condition, an unknown one stays", () => {
  const named = customMediaOf(MEDIA + "/* @custom-media --X (width >= 1px); */");
  assert.deepEqual(named, { "--S": "(width >= 22rem)", "--M": "(width >= 43rem)", "--L": "(width >= 58rem)", "--X": "(width >= 1px)" }, "the parser itself takes what it is given; comments are stripped before");
  assert.equal(resolveMedia("(--S) and (not (--L))", named), "((width >= 22rem)) and (not ((width >= 58rem)))");
  assert.equal(resolveMedia("(--nope)", named), "(--nope)");
});

test("layout-steps: literal widths, as round-2 sites write them, are still checked", () => {
  const r = stepsRule(site(".a { @container col (width >= 43rem) { .b { gap: 1px } } }\n.c { @container col (width >= 30rem) { .d { gap: 1px } } }\n"));
  assert.equal(r.fails.length, 1);
  assert.match(r.fails[0], /page\.css:2 @container col \(width >= 30rem\)$/);
  assert.match(r.how, /^2 width container queries/);
});

test("layout-steps: named steps are read through the site's @custom-media, wherever it is defined", () => {
  const page = ".a { @container col (--M) { .b { gap: 1px } } }\n.c { @container col not (--S) { .d { gap: 1px } } }\n.e { @container col (--S) and (not (--L)) { .f { gap: 1px } } }\n";
  const ok = stepsRule(site(page, MEDIA));
  assert.deepEqual(ok.fails, []);
  assert.match(ok.how, /^3 width container queries/, "every named query counts: none is taken for a style query");
  // a name whose width is not a step is a stray, said with its width
  const bad = stepsRule(site(page + ".g { @container col (--W) { .h { gap: 1px } } }\n", MEDIA + "@custom-media --W (width >= 30rem);\n"));
  assert.deepEqual(bad.fails, ["src/styles/page.css:4 @container col (--W) = ((width >= 30rem))"]);
  // both widths of a range are steps
  const range = stepsRule(site(".a { @container col (--S) and (not (--W)) { .b { gap: 1px } } }\n", MEDIA + "@custom-media --W (width >= 30rem);\n"));
  assert.equal(range.fails.length, 1);
});

test("report: container steps named by their width whether written by name or by width", () => {
  const now = { "base/tokens.gen.css": MEDIA, "s.css": ".grid { @container col (--M) { .a { gap: 1px; } } }\n.x { @container col (width >= 58rem) { .y { gap: 1px } } }\n.z { @container col not (--S) { .w { gap: 1px } } }" };
  const then = { "s.css": ".grid { @container col (width >= 43rem) { .a { gap: 1px; } } }" };
  const steps = containerSteps(stepsOf(Object.keys(now), (f) => now[f], "src/styles"), stepsOf(Object.keys(then), (f) => then[f], "src/styles"), { "22rem": "S", "43rem": "M", "58rem": "L" });
  assert.deepEqual(steps.map((s) => [s.cond, s.resolved || null, s.step, s.px, s.isNew]),
    [["(--M)", "((width >= 43rem))", "M", 688, false], ["(width >= 58rem)", null, "L", 928, true], ["not (--S)", "not ((width >= 22rem))", "S", 352, true]],
    "the step renamed from its width to its name is not new");
});
