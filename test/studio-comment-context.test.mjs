// What a comment's reader is told of what the person saw (CONTRACTS.md §16 `context`): `site-kit studio comments <id>`
// says it in plain words — the page and the frame's size, edit or live, the scroll, a held state, the element — and
// names the command that takes its picture. A comment from the command line (no context) says that it has none.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../studio/commands/comments.mjs";
import { commentsStore } from "../studio/comments.mjs";

const site = () => {
  const root = mkdtempSync(join(tmpdir(), "kit-comment-context-"));
  const cfg = { root, name: "Test", checks: { pages: [{ path: "", title: "Home" }, { path: "catalog/", title: "Catalog" }], sizes: [{ w: 390, h: 844 }, { w: 1440, h: 900 }] } };
  return { cfg, store: commentsStore({ root, comments: "design/studio/comments", pages: cfg.checks.pages }) };
};

/** the command's printed lines */
async function cli(cfg, ...args) {
  const out = [], log = console.log, err = console.error;
  console.log = (...a) => out.push(a.join(" ")); console.error = (...a) => out.push("! " + a.join(" "));
  let code;
  try { code = await run("comments", args, cfg); } finally { console.log = log; console.error = err; }
  return { code, text: out.join("\n") };
}

const BTN = { page: "catalog/", k: "src/templates/catalog.mjs|card|a.btn|0", tag: "a", classes: ["btn"], text: "В корзину" };

test("comments <id>: what the person saw, in words, and the command for its picture", async () => {
  const { cfg, store } = site();
  const c = store.create({
    page: "catalog/", anchor: BTN, point: { x: 100, y: 1300, dx: 4, dy: 6 }, frame: { w: 390, h: 844 },
    context: { frame: "board::390x844", page: "catalog/", path: "/catalog/?qqbox=1", w: 390, h: 844, mode: "live", scroll: { x: 0, y: 1240 }, state: { anchor: BTN, state: "hover" }, zoom: 0.5 },
    text: "The hover is too dark", forClaude: true,
  });
  const { code, text } = await cli(cfg, c.id);
  assert.equal(code, 0, text);
  assert.match(text, /seen: Catalog \(\/catalog\/\) at \/catalog\/\?qqbox=1, in a frame 390×844, in live mode/, text);
  assert.match(text, /scrolled to 0, 1240/, "the scroll");
  assert.match(text, /held: hover, on btn «В корзину»/, "the held state and its element");
  assert.match(text, /the canvas at 50 %/, "the zoom");
  assert.match(text, /on: btn «В корзину»/, "the element");
  assert.match(text, new RegExp(`see it: npx site-kit studio shoot --comment ${c.id}`), "how to see it");
});

test("comments <id>: a spot on the canvas, a frame's label, and a comment without a context", async () => {
  const { cfg, store } = site();
  const spot = store.create({ page: "canvas:page-2", where: { canvas: "page-2", x: 120, y: 340 }, context: { page: "canvas:page-2", mode: "edit", zoom: 0.25 }, text: "Put the options here" });
  let r = await cli(cfg, spot.id);
  assert.match(r.text, /seen: the canvas page page-2, in edit mode, the canvas at 25 %/, r.text);
  assert.match(r.text, /see it: npx site-kit studio shoot --comment \S+ {2,}\(needs the studio running\)/, r.text);

  const label = store.create({ page: "", where: { object: "board::1440x900", dx: 10, dy: -12 }, context: { frame: "board::1440x900", page: "", w: 1440, h: 900, mode: "edit", zoom: 0.3 }, text: "This frame is too tall" });
  r = await cli(cfg, label.id);
  assert.match(r.text, /seen: Home \(\/\), in a frame 1440×900, in edit mode, the canvas at 30 %/, r.text);
  assert.doesNotMatch(r.text, /scrolled/, "a label's comment has no scroll");

  const bare = store.create({ page: "catalog/", anchor: { page: "catalog/", k: null, path: ".card__name" }, text: "Two prices here" , by: "Claude" });
  r = await cli(cfg, bare.id);
  assert.match(r.text, /seen: not recorded \(made from the command line or before comments kept it\)/, r.text);
  assert.match(r.text, /see it: npx site-kit studio shoot --comment/, "a picture can still be taken (at a default size)");
});

test("the help names the comments' folder as it is now", async () => {
  const { cfg } = site();
  const { text } = await cli(cfg, "--help");
  assert.doesNotMatch(text, /(^|[^/])design\/comments\//, "not round 2's design/comments/");
  assert.match(text, /design\/studio\/comments\//);
  assert.match(text, /shoot --comment <id>/);
});
