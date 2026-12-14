// The Design tab's arithmetic (studio/app/design-model.js): which declaration wins and what a shorthand gives each side,
// the token a value is, stepping along the ladder and the roles, «Mixed», the words of labels and repeats, sizing and
// alignment. No browser: the module has no imports and no DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as M from "../studio/app/design-model.js";

const LADDER = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 72, 80];
const rule = (decls, o = {}) => ({ active: true, pseudo: null, decls: decls.map(([p, v, important]) => ({ p, v, important: !!important })), ...o });

test("splitTop and sides read a box shorthand as CSS does, var() and calc() kept whole", () => {
  assert.deepEqual(M.splitTop("var(--a) calc(1px + 2px)  0"), ["var(--a)", "calc(1px + 2px)", "0"]);
  assert.deepEqual(M.sides("var(--a)"), ["var(--a)", "var(--a)", "var(--a)", "var(--a)"]);
  assert.deepEqual(M.sides("var(--y) var(--x)"), ["var(--y)", "var(--x)", "var(--y)", "var(--x)"]);
  assert.deepEqual(M.sides("1px 2px 3px"), ["1px", "2px", "3px", "2px"]);
  assert.deepEqual(M.sides("1px 2px 3px 4px"), ["1px", "2px", "3px", "4px"]);
  assert.equal(M.sides("1px 2px 3px 4px 5px"), null);
});

test("winning: the most specific rule first, a later declaration in a rule over an earlier one, !important over all", () => {
  // the rules come as inspect.js lists them: most specific and latest first
  const rules = [rule([["padding", "var(--section-y) var(--gutter)"], ["padding-left", "0"]]), rule([["padding-top", "4px"]])];
  assert.deepEqual(pick(M.winning(rules, "padding-left")), { value: "0", from: null });
  assert.deepEqual(pick(M.winning(rules, "padding-right")), { value: "var(--gutter)", from: "padding" }, "which side a token belongs to: from the shorthand");
  assert.deepEqual(pick(M.winning(rules, "padding-top")), { value: "var(--section-y)", from: "padding" }, "the first rule wins over the less specific one");
  const imp = [rule([["color", "red"]]), rule([["color", "var(--c-lavender)", true]], { selector: '[data-sk-s~="o-1"]' })];
  assert.equal(M.winning(imp, "color").value, "var(--c-lavender)", "the prototype's !important rule wins");
  assert.equal(M.winning([rule([["color", "red"]], { active: false })], "color"), null, "a rule that does not apply at this size");
  assert.equal(M.winning([rule([["color", "red"]], { pseudo: "::before" })], "color"), null, "a pseudo-element's rule");
});

test("winning reads gap, font, background and border shorthands", () => {
  assert.equal(M.winning([rule([["gap", "var(--a) var(--b)"]])], "column-gap").value, "var(--b)");
  assert.equal(M.winning([rule([["gap", "var(--a)"]])], "column-gap").value, "var(--a)");
  assert.equal(M.winning([rule([["font", "700 var(--type-h1) / 1.1 sans-serif"]])], "font-size").value, "var(--type-h1)");
  assert.equal(M.winning([rule([["font", "700 var(--type-h1) / 1.1 sans-serif"]])], "font-weight").value, "700");
  assert.equal(M.winning([rule([["background", "var(--c-cloud) url(x.png) no-repeat"]])], "background-color").value, "var(--c-cloud)");
  const b = [rule([["border", "var(--hair) solid var(--line)"]])];
  assert.equal(M.winning(b, "border-width").value, "var(--hair)");
  assert.equal(M.winning(b, "border-style").value, "solid");
  assert.equal(M.winning(b, "border-color").value, "var(--line)");
  assert.equal(M.winning([rule([["border", "1px solid #333"]])], "border-color").value, "#333");
});

test("varName, pxOf, parseHex", () => {
  assert.equal(M.varName("var(--space-m)"), "--space-m");
  assert.equal(M.varName(" var( --x , 4px ) "), "--x");
  assert.equal(M.varName("calc(var(--x) * 2)"), null);
  assert.equal(M.pxOf("24px"), 24); assert.equal(M.pxOf("1.5rem", 16), 24); assert.equal(M.pxOf("0"), 0); assert.equal(M.pxOf("auto"), null);
  assert.equal(M.parseHex("abc"), "#aabbcc"); assert.equal(M.parseHex("#B190EC"), "#b190ec"); assert.equal(M.parseHex("#b190ec80"), "#b190ec80"); assert.equal(M.parseHex("nope"), null);
});

test("stepLadder: one step, three, between steps to the neighbour, stops at the ends", () => {
  assert.equal(M.stepLadder(24, LADDER, 1), 28);
  assert.equal(M.stepLadder(24, LADDER, 1, 3), 36);
  assert.equal(M.stepLadder(25, LADDER, -1), 24);
  assert.equal(M.stepLadder(25, LADDER, 1), 28);
  assert.equal(M.stepLadder(80, LADDER, 1), 80);
  assert.equal(M.stepLadder(0, LADDER, -1), 0);
  assert.ok(M.onLadder(28, LADDER)); assert.ok(!M.onLadder(25, LADDER));
});

test("stepRoles: the next role of the kind by its value at this screen; from a raw value, the first role past it", () => {
  const roles = [{ name: "s", now: 12, px: [8, 16] }, { name: "m", now: 24, px: [16, 32] }, { name: "l", now: 40, px: [24, 56] }, { name: "xl", now: 64, px: [40, 80] }];
  assert.equal(M.stepRoles(roles, "m", 24, 1), "l");
  assert.equal(M.stepRoles(roles, "m", 24, -1), "s");
  assert.equal(M.stepRoles(roles, "s", 12, 1, 3), "xl");
  assert.equal(M.stepRoles(roles, "xl", 64, 1), "xl", "stays at the top");
  assert.equal(M.stepRoles(roles, null, 20, 1), "m", "from 20px up: the first role above");
  assert.equal(M.stepRoles(roles, null, 20, -1), "s");
  assert.equal(M.stepRoles(roles, null, 100, -1), "xl");
  // two roles of the same value at this screen are one step: the first of them going up, the first of them going down
  const same = [{ name: "a", now: 20, px: [12, 20] }, { name: "b", now: 24, px: [12, 24] }, { name: "c", now: 24, px: [16, 32] }, { name: "d", now: 32, px: [24, 40] }];
  assert.equal(M.stepRoles(same, "a", 20, 1), "b");
  assert.equal(M.stepRoles(same, "b", 24, 1), "d", "c is the same 24 here: not a step");
  assert.equal(M.stepRoles(same, "c", 24, 1), "d");
  assert.equal(M.stepRoles(same, "d", 32, -1), "b");
  assert.equal(M.stepRoles(same, "a", 20, 1, 2), "d");
});

test("parseLen: numbers, roles by name, css name or a unique part; keywords; nothing understood", () => {
  const roles = [{ name: "section/gap", css: "--section-gap" }, { name: "grid/gap", css: "--grid-gap" }, { name: "page/gutter", css: "--gutter" }];
  assert.deepEqual(M.parseLen("24", roles), { px: 24 });
  assert.deepEqual(M.parseLen("1.5rem", roles), { px: 24 });
  assert.deepEqual(M.parseLen("section/gap", roles), { role: "section/gap" });
  assert.deepEqual(M.parseLen("--gutter", roles), { role: "page/gutter" });
  assert.deepEqual(M.parseLen("var(--grid-gap)", roles), { role: "grid/gap" });
  assert.deepEqual(M.parseLen("gutter", roles), { role: "page/gutter" });
  assert.equal(M.parseLen("gap", roles), null, "two roles end in gap: not a guess");
  assert.deepEqual(M.parseLen("auto", roles, { keywords: ["auto"] }), { raw: "auto" });
  assert.equal(M.parseLen("", roles), null);
});

test("shared: one value across a multi-selection, or Mixed; tokens compare by name across frames of other sizes", () => {
  const a = { token: "space/m", px: 24 }, b = { token: { name: "space/m" }, px: 32 }, c = { declared: "10px" };
  assert.notEqual(M.valueKey({ token: { name: "hero/cell-y" } }), M.valueKey({ token: { name: "page/gutter" } }), "tokens as objects compare by name");
  assert.equal(M.shared([a, b], M.valueKey), a, "the same role is the same value at any screen");
  assert.equal(M.shared([a, c], M.valueKey), M.MIXED);
  assert.equal(M.shared([], M.valueKey), null);
});

test("labels and repeats in words", () => {
  assert.equal(M.labelOf(["hero › link"], "padding", "space/m"), "hero › link: padding → space/m");
  assert.equal(M.labelOf(["card", "card", "card"], "fill", "cloud"), "3 × card: fill → cloud");
  assert.equal(M.labelOf(["card", "btn"], "gap", "12px"), "card + 1: gap → 12px");
  assert.equal(M.repeatText({ i: 1, of: 25, from: "src/data/products.json", key: "slug=keniya-kisii" }, "card"), "1 of 25 cards, from src/data/products.json, item keniya-kisii");
  assert.equal(M.repeatText({ i: 3, of: 3, from: "data/site.json", key: "0=Контакты" }, "li", { inside: true }), "In 3 of 3 items, from data/site.json, item Контакты");
  assert.equal(M.repeatText({ i: 2, of: 4, from: "x.json" }, "hero › link (big)"), "2 of 4 links, from x.json");
  assert.equal(M.plural("entry"), "entries"); assert.equal(M.plural("box"), "boxes");
  assert.equal(M.repeatText(null, "card"), "");
});

test("sizing: fixed, fill and hug as Figma names them", () => {
  assert.equal(M.sizingOf("240px"), "fixed");
  assert.equal(M.sizingOf("var(--modal-w)"), "fixed");
  assert.equal(M.sizingOf("100%"), "fill");
  assert.equal(M.sizingOf("fit-content"), "hug");
  assert.equal(M.sizingOf(null, { blockLevel: true, axis: "width" }), "fill", "a block's width, not set: fills its container");
  assert.equal(M.sizingOf(null, { blockLevel: false, axis: "width" }), "hug");
  assert.equal(M.sizingOf(null, { axis: "height" }), "hug");
});

test("alignment: the 3 × 3 grid's cell for flex rows, flex columns and grids, and back to properties", () => {
  assert.deepEqual(M.alignOf({ display: "flex", direction: "row", justifyContent: "center", alignItems: "flex-end" }), { x: 1, y: 2 });
  assert.deepEqual(M.alignOf({ display: "flex", direction: "column", justifyContent: "center", alignItems: "flex-end" }), { x: 2, y: 1 });
  assert.deepEqual(M.alignOf({ display: "grid", justifyItems: "end", alignItems: "start" }), { x: 2, y: 0 });
  assert.equal(M.alignOf({ display: "flex", direction: "row", justifyContent: "space-between", alignItems: "center" }), null);
  assert.equal(M.alignOf({ display: "block" }), null);
  assert.deepEqual(M.alignProps({ display: "flex", direction: "row" }, 1, 2), { "justify-content": "center", "align-items": "flex-end" });
  assert.deepEqual(M.alignProps({ display: "flex", direction: "column" }, 1, 2), { "justify-content": "flex-end", "align-items": "center" });
  assert.deepEqual(M.alignProps({ display: "grid" }, 0, 1), { "justify-items": "start", "align-items": "center" });
});

function pick(w) { return w && { value: w.value, from: w.from }; }
