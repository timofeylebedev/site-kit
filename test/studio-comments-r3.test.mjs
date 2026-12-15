// Round 3's comments on the server (CONTRACTS.md §16): a comment may sit on a spot of a canvas page or on an object
// (`where`), and remembers what the person saw (`context`: the frame, its page and size, the mode, the scroll, a held
// state, the zoom); anything else in them is dropped, and a wrong shape is refused.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commentsStore, cleanWhere, cleanContext, placeOf, pageOf } from "../studio/comments.mjs";

const S = () => ({ root: mkdtempSync(join(tmpdir(), "kit-comments-r3-")), comments: "design/comments", pages: [{ path: "", title: "Home" }, { path: "catalog/", title: "Catalog" }] });

test("where: a spot on a canvas page or a point on an object; a canvas page is a comment's page", () => {
  assert.deepEqual(cleanWhere({ canvas: "page-1", x: 10.04, y: -20, extra: 1 }), { canvas: "page-1", x: 10, y: -20 });
  assert.deepEqual(cleanWhere({ object: "o-frame:1", dx: 4, dy: 5 }), { object: "o-frame:1", dx: 4, dy: 5 });
  assert.equal(cleanWhere(null), null);
  assert.throws(() => cleanWhere({ canvas: "../x", x: 1, y: 1 }), /where is/);
  assert.throws(() => cleanWhere({ x: 1, y: 1 }), /where is/);
  assert.equal(pageOf(S(), "canvas:page-1"), "canvas:page-1");
  assert.equal(placeOf({ anchor: null, where: { canvas: "page-1", x: 12, y: 30 } }), "a spot on the canvas at 12, 30");
  assert.equal(placeOf({ anchor: null, where: { object: "frame-2", dx: 1, dy: 2 } }), "on frame-2");
});

test("context: what the person saw, kept to its fields; a held state keeps its anchor", () => {
  const anchor = { page: "", k: "src/templates/home.mjs|render|a.btn|0", tag: "a", classes: ["btn"] };
  const c = cleanContext({ frame: "board::1440x900", page: "", path: "/?x=1", w: 1440, h: 900, mode: "edit", scroll: { x: 0, y: 812.4 }, state: { anchor, state: ":hover" }, zoom: 0.31234, secret: "dropped" }, "");
  assert.deepEqual(Object.keys(c).sort(), ["frame", "h", "mode", "page", "path", "scroll", "state", "w", "zoom"]);
  assert.deepEqual(c.scroll, { x: 0, y: 812 });
  assert.equal(c.state.state, "hover");
  assert.equal(c.state.anchor.k, anchor.k);
  assert.equal(c.zoom, 0.312);
  assert.equal(cleanContext({ mode: "sideways" }, ""), null, "nothing known: no context");
});

test("the store writes where and context, and an update may move a canvas comment", () => {
  const store = commentsStore(S());
  const a = store.create({ page: "canvas:page-1", where: { canvas: "page-1", x: 100, y: 200 }, context: { mode: "edit", zoom: 0.5 }, text: "A note on the canvas" });
  assert.equal(a.page, "canvas:page-1");
  assert.deepEqual(a.where, { canvas: "page-1", x: 100, y: 200 });
  assert.deepEqual(a.context, { mode: "edit", zoom: 0.5 });
  const b = store.update(a.id, { where: { canvas: "page-1", x: 110, y: 210 } });
  assert.deepEqual(store.get(a.id).where, { canvas: "page-1", x: 110, y: 210 });
  assert.equal(b.thread.length, 1);
  const e = store.create({ page: "", anchor: { k: "x|y|a.btn|0", tag: "a" }, frame: { w: 390, h: 844 }, context: { frame: "board::390x844", w: 390, h: 844, mode: "live", scroll: { x: 0, y: 40 } }, text: "On the button" });
  assert.equal(e.where, undefined);
  assert.deepEqual(e.context, { frame: "board::390x844", w: 390, h: 844, mode: "live", scroll: { x: 0, y: 40 } });
});
