// Selection and structure on the canvas, the parts that need no browser: the labels of the prototype's steps, the
// structure ops the canvas makes as the store keeps them and the pages they belong to, and an anchor of an element an
// op made, which never falls back to a look-alike. The DOM rules (marquee, drop, the applier) are in
// studio-structure.browser.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { labelFor } from "../studio/app/structure-core.js";
import { createStore, invalid } from "../studio/proto/store.mjs";
import { pagesOf, forPage } from "../studio/proto/ops.js";
import { find } from "../studio/anchor.js";

const A = (page, k, n = 0, extra = {}) => ({ page, k, src: null, items: [], n, p: null, path: null, tag: "a", classes: ["btn"], text: "All coffee", ...extra });

test("labels: one element by its name, several by their count, «into» a new container", () => {
  assert.equal(labelFor("duplicated", ["hero › link"]), "hero › link duplicated");
  assert.equal(labelFor("moved", ["card"], { into: "catalog › grid" }), "card moved into catalog › grid");
  assert.equal(labelFor("deleted", ["card", "btn"]), "2 elements deleted");
  assert.equal(labelFor("pasted", ["«Контакты»"], { into: null }), "«Контакты» pasted");
});

test("the structure ops the canvas makes are kept as they are; a broken one is refused", () => {
  const root = mkdtempSync(join(tmpdir(), "kit-structure-"));
  const steps = [];
  const store = createStore({ root, prototype: "design/prototype" }, { record: (label) => steps.push(label) });
  const btn = A("", "src/templates/components.mjs|button|a.btn|0");
  const ops = [
    { id: "o-dup-1", kind: "structure", op: "duplicate", target: btn, label: "btn duplicated" },
    { id: "o-dup-2", kind: "structure", op: "duplicate", target: btn, to: { parent: A("", "src/templates/home.mjs|render|div.band__row|0"), before: null } },
    { id: "o-mov-1", kind: "structure", op: "move", target: { ...btn, k: null, p: "o-dup-1:0" }, to: { parent: A("", "x|y|div|0"), before: A("", "x|y|p|0") } },
    { id: "o-del-1", kind: "structure", op: "delete", target: { ...btn, k: null, p: "o-dup-2:0" } },
    { id: "o-ins-1", kind: "structure", op: "insert", html: "<a class=\"btn\">All coffee</a>", to: { parent: A("about/", "src/templates/about.mjs|render|div.col|0"), before: null }, from: btn },
  ];
  const r = store.add(ops, "5 elements changed");
  assert.equal(r.ok, true);
  assert.deepEqual(r.ops.map((o) => o.id), ops.map((o) => o.id), "the ids the page chose are kept (it applied the ops under them)");
  assert.deepEqual(steps, ["5 elements changed"], "one gesture, one step of the journal");
  // the pages: the copy on another page belongs to that page only, not to the page it was copied from
  assert.deepEqual(pagesOf(ops[4]), ["about/"]);
  assert.deepEqual(forPage(store.read().ops, "").map((o) => o.id), ["o-dup-1", "o-dup-2", "o-mov-1", "o-del-1"]);
  assert.deepEqual(forPage(store.read().ops, "about/").map((o) => o.id), ["o-ins-1"]);
  // refused: a move with nowhere to go, an insert without its html, an op with no target
  assert.match(invalid({ kind: "structure", op: "move", target: btn }), /to\.parent/);
  assert.match(invalid({ kind: "structure", op: "insert", to: { parent: btn } }), /html/);
  assert.match(invalid({ kind: "structure", op: "delete" }), /target/);
  assert.match(invalid({ kind: "structure", op: "explode", target: btn }), /unknown/);
});

test("an anchor of an element an op made finds that element or nothing, never a look-alike", () => {
  const look = { tagName: "A", localName: "a", textContent: "All coffee", classList: ["btn"], getAttribute: () => null, hasAttribute: () => false };
  const made = { ...look, getAttribute: (n) => (n === "data-sk-p" ? "o-dup-1:0" : null) };
  const doc = (withCopy) => ({
    defaultView: { CSS: { escape: (s) => s } },
    querySelector: (s) => (withCopy && s === '[data-sk-p="o-dup-1:0"]' ? made : null),
    querySelectorAll: (s) => (s === "a.btn" ? [look] : []),
  });
  const a = A("", null, 0, { p: "o-dup-1:0" });
  assert.equal(find(doc(true), a), made);
  assert.equal(find(doc(false), a), null, "the copy's op is undone: a delete of the copy must not take the original");
  // an anchor without p still falls back to what the element looked like
  assert.equal(find(doc(false), A("", null)), look);
});
