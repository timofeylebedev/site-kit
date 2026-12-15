// The layers' tree (studio/app/layers-tree.js) on a small fake DOM: which elements are layers, repeats grouped by their
// source key, keys that survive a reorder of the data, the rows of an open tree, the path to an element through a
// group, the search keeping ancestors, where a drop lands (and when it would change nothing), and the screen marks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isLayer, canHold, layerKids, rootOf, kidsOf, rowsOf, hasKids, allBelow, pathTo, search, dropAt, nextLayer, screensMark, kindOf } from "../studio/app/layers-tree.js";

// ── a fake DOM: just what the tree reads ──
class El {
  constructor(tag, attrs = {}, kids = []) {
    this.nodeType = 1; this.tagName = tag.toUpperCase(); this.attrs = { ...attrs }; this.parentElement = null; this.kids = [];
    this.namespaceURI = tag === "svg" || attrs.svg ? "http://www.w3.org/2000/svg" : "http://www.w3.org/1999/xhtml";
    this.ownText = "";
    for (const k of kids) { if (typeof k === "string") this.ownText += k; else { k.parentElement = this; this.kids.push(k); } }
  }
  get children() { return this.kids; }
  get classList() { const c = (this.attrs.class || "").split(/\s+/).filter(Boolean); c.contains = (x) => c.includes(x); return c; }
  get textContent() { return this.ownText + this.kids.map((k) => k.textContent).join(""); }
  get nextElementSibling() { const p = this.parentElement; if (!p) return null; return p.kids[p.kids.indexOf(this) + 1] || null; }
  getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; }
  hasAttribute(n) { return n in this.attrs; }
  move(parent, before = null) { const p = this.parentElement; p.kids.splice(p.kids.indexOf(this), 1); this.parentElement = parent; const i = before ? parent.kids.indexOf(before) : parent.kids.length; parent.kids.splice(i, 0, this); }
}
const h = (tag, attrs, ...kids) => new El(tag, attrs || {}, kids);
const K = (s) => ({ "data-sk-k": s });
const item = (i, ik) => ({ "data-sk-k": "home.mjs|hero|li|0", "data-sk-item": `data/site.json#/hero/links/${i}`, "data-sk-ik": ik });

function page() {
  const links = [h("li", item(0, "0=Каталог"), h("a", { class: "hero__link", ...K("home.mjs|hero|a.hero__link|0") }, h("span", {}, "Каталог"))),
    h("li", item(1, "0=Бизнесу"), h("a", { class: "hero__link", ...K("home.mjs|hero|a.hero__link|0") }, h("span", {}, "Бизнесу"))),
    h("li", item(2, "0=Контакты"), h("a", { class: "hero__link", ...K("home.mjs|hero|a.hero__link|0") }, h("span", {}, "Контакты")))];
  const ul = h("ul", { class: "hero__links", ...K("home.mjs|hero|ul.hero__links|0") }, ...links);
  const hero = h("section", { class: "hero", ...K("home.mjs|hero|section.hero|0") },
    h("h1", { class: "hero__title", ...K("home.mjs|hero|h1.hero__title|0") }, "Кофе"),
    h("img", { class: "hero__img", ...K("home.mjs|hero|img.hero__img|0") }),
    h("svg", { ...K("util.mjs|icon|svg|0") }, h("use", { svg: 1 })),
    ul);
  const body = h("body", {},
    hero,
    h("script", {}, "1"), h("style", { "data-sk-proto": "" }), h("script", { id: "sk-proto-data" }),
    h("div", { class: "toast" }));
  return { body, hero, ul, links };
}
const names = (rows) => rows.map((n) => "  ".repeat(n.depth) + (n.group ? `${n.members.length}×${n.members[0].tagName.toLowerCase()}` : n.el.tagName.toLowerCase() + (n.el.attrs.class ? "." + n.el.attrs.class : "")));

test("layers: what the page loads and the studio's own nodes are not layers; an SVG is one layer", () => {
  const { body, hero } = page();
  assert.deepEqual(layerKids(body).map((e) => e.tagName), ["SECTION", "DIV"]);
  assert.equal(isLayer(h("style", { "data-sk-proto": "" })), false);
  assert.equal(isLayer(h("div", { id: "sk-x" })), false);
  const svg = layerKids(hero).find((e) => e.tagName === "SVG");
  assert.deepEqual(layerKids(svg), [], "the drawing inside an SVG is not shown");
  assert.equal(canHold(svg), false);
  assert.equal(canHold(hero), true);
  assert.equal(canHold(layerKids(hero).find((e) => e.tagName === "IMG")), false);
});

test("repeats: consecutive siblings with the same source key are one group, its members its kids", () => {
  const { body } = page();
  const root = rootOf(body), index = new WeakMap();
  const open = new Set();
  let rows = rowsOf(root, open, index);
  assert.deepEqual(names(rows), ["section.hero", "div.toast"]);
  open.add(rows[0].key);
  rows = rowsOf(root, open, index);
  assert.deepEqual(names(rows), ["section.hero", "  h1.hero__title", "  img.hero__img", "  svg", "  ul.hero__links", "div.toast"]);
  const ul = rows[4]; open.add(ul.key);
  rows = rowsOf(root, open, index);
  const g = rows.find((n) => n.group);
  assert.ok(g, "the three links are a group");
  assert.equal(g.members.length, 3);
  assert.equal(hasKids(g), true);
  open.add(g.key);
  rows = rowsOf(root, open, index);
  assert.deepEqual(names(rows).slice(5, 9), ["    3×li", "      li", "      li", "      li"]);
  assert.ok(index.get(g.members[1]), "the index learns each member's node");
});

test("keys: a node's key survives a reorder of the data (by the item's own key) and a rebuild", () => {
  const p = page();
  const keysOf = (body) => { const root = rootOf(body), idx = new WeakMap(); return new Map(allBelow(root, idx).filter((n) => n.el && n.el.tagName === "LI").map((n) => [n.el.attrs["data-sk-ik"], n.key])); };
  const before = keysOf(p.body);
  p.links[1].move(p.ul, p.links[0]);                     // «Бизнесу» before «Каталог»
  const after = keysOf(p.body);
  for (const [ik, key] of before) assert.equal(after.get(ik), key, `${ik} keeps its key`);
  assert.equal(new Set(before.values()).size, 3, "the keys differ");
});

test("pathTo: the chain of nodes down to an element, through its group; null for what is not a layer", () => {
  const { body, links } = page();
  const root = rootOf(body), index = new WeakMap();
  const span = links[2].children[0].children[0];
  const chain = pathTo(root, span, index);
  assert.deepEqual(chain.map((n) => (n.group ? "group" : n.el.tagName.toLowerCase())), ["section", "ul", "group", "li", "a", "span"]);
  assert.equal(chain[3].parent, chain[2], "a member's parent is its group");
  assert.equal(pathTo(root, body.children[1], index), null, "a script is not a layer");
});

test("search: the hits and their ancestors, the ancestors open, the rest left out", () => {
  const { body } = page();
  const root = rootOf(body), index = new WeakMap();
  const nameOf = (el) => (el.attrs.class || el.tagName.toLowerCase()).replace("__", " › ");
  const found = search(root, "бизнесу", nameOf, index);
  assert.equal(found.hits.size, 1, "one leaf has that text");
  const rows = rowsOf(root, null, index, { force: found.open, only: found.show });
  assert.deepEqual(names(rows), ["section.hero", "  ul.hero__links", "    3×li", "      li", "        a.hero__link", "          span"]);
  const two = search(root, "hero link", nameOf, index);
  assert.equal([...two.hits].filter((n) => n.el?.tagName === "A").length, 3, "every word must match: the three links");
  assert.equal(search(root, "  ", nameOf, index).hits.size, 0);
});

test("drops: before, after, into a container; never into itself, and nothing when it lands where it is", () => {
  const { body, ul, links } = page();
  const root = rootOf(body), index = new WeakMap();
  const all = allBelow(root, index);
  const node = (el) => all.find((n) => n.el === el);
  const li0 = node(links[0]), li1 = node(links[1]), li2 = node(links[2]);
  // «Бизнесу» onto the top of «Каталог»: before it
  let d = dropAt(li0, 0.1, { dragged: links[1] });
  assert.deepEqual([d.parent, d.before, d.mode], [ul, links[0], "before"]);
  // into the middle of a container: appended to it
  d = dropAt(li0, 0.5, { dragged: links[2] });
  assert.deepEqual([d.parent, d.before, d.mode], [links[0], null, "into"]);
  assert.equal(d.depth, li0.depth + 1);
  // onto the bottom of «Каталог»: after it, i.e. before «Бизнесу»
  d = dropAt(li0, 0.9, { dragged: links[2] });
  assert.deepEqual([d.parent, d.before, d.mode], [ul, links[1], "after"]);
  // the bottom of an open container: its first child
  d = dropAt(li0, 0.9, { open: true, dragged: links[2] });
  assert.deepEqual([d.parent, d.before], [links[0], links[0].children[0]]);
  // where it already is: nothing to do
  assert.equal(dropAt(li0, 0.9, { dragged: links[1] }), null, "after its previous sibling");
  assert.equal(dropAt(li1, 0.1, { dragged: links[1] }), null, "before itself");
  // never into itself or below itself
  const a0 = node(links[0].children[0]);
  assert.equal(dropAt(a0, 0.5, { dragged: links[0] }), null);
  // the last one, after: at the end (before nothing)
  d = dropAt(li2, 0.9, { dragged: links[0] });
  assert.deepEqual([d.parent, d.before], [ul, null]);
  assert.equal(nextLayer(links[2]), null);
  // a leaf: halves, never into
  const img = node(body.children[0].children[1]);
  assert.equal(dropAt(img, 0.5, { dragged: links[0] }).mode, "after");
  assert.equal(dropAt(img, 0.4, { dragged: links[0] }).mode, "before");
  // a group's row: before its first member, or after its last
  const g = all.find((n) => n.group);
  assert.deepEqual([dropAt(g, 0.2, { dragged: links[1] })?.before], [links[0]]);
  assert.equal(dropAt(g, 0.8, { dragged: body.children[4] }).before, null);
});

test("screen marks: «from», «up to», «some screens», or nothing when it shows (or hides) everywhere", () => {
  assert.equal(screensMark([{ w: 390, shown: false }, { w: 768, shown: true }, { w: 1440, shown: true }]).text, "from 768");
  assert.equal(screensMark([{ w: 390, shown: true }, { w: 768, shown: false }, { w: 1440, shown: false }]).text, "up to 390");
  assert.equal(screensMark([{ w: 390, shown: true }, { w: 768, shown: false }, { w: 1440, shown: true }]).text, "some screens");
  assert.equal(screensMark([{ w: 390, shown: true }, { w: 1440, shown: true }]), null);
  assert.equal(screensMark([{ w: 390, shown: false }, { w: 1440, shown: false }]), null);
  assert.match(screensMark([{ w: 390, shown: false }, { w: 1440, shown: true }]).title, /Shown at 1440 · hidden at 390/);
});

test("kinds: text, image, svg, link, button, container", () => {
  assert.equal(kindOf(h("p", {}, "Hello")), "text");
  assert.equal(kindOf(h("p", {}, "Hello ", h("strong", {}, "you"))), "text");
  assert.equal(kindOf(h("img", {})), "image");
  assert.equal(kindOf(h("svg", {})), "svg");
  assert.equal(kindOf(h("a", {}, "x")), "link");
  assert.equal(kindOf(h("button", {}, "x")), "button");
  assert.equal(kindOf(h("li", {}, h("a", {}, "x"))), "container", "a list item holding a link is not text");
  assert.equal(kindOf(h("div", {}, h("div", {}))), "container");
});
