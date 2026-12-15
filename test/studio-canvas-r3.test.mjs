// The canvas's pure rules in the browser's module (studio/app/canvas/model.js), held against the server's
// (studio/canvas/store.mjs, CONTRACTS.md §10–§11): ids and slugs as the server writes them, what an op does, the
// shapes' geometry, arrows tied to objects, the frames' presets, snapping.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as M from "../studio/app/canvas/model.js";
import * as S from "../studio/canvas/store.mjs";

test("ids carry the server's type letters, and slugs are the server's", () => {
  for (const t of ["frame", "section", "element", "text", "note", "image", "video", "free", "rect", "arrow", "path"]) {
    assert.equal(M.newId(t)[0], S.newId(t)[0], t);
    assert.match(M.newId(t), /^[a-z]-[0-9a-z]+$/);
  }
  assert.match(M.newPageId(), /^p-/);
  for (const p of ["", "/", "catalog/", "coffee/ethiopia-bekele/", "О нас/"]) assert.equal(M.slugOf(p), S.slugOf(p), p);
  assert.equal(M.sitePageId(""), "site-home");
  assert.equal(M.sitePageId("coffee/ethiopia-bekele/"), "site-coffee-ethiopia-bekele");
});

test("ops: put, set (null deletes a field), remove (a section's children let go); other pages' puts leave", () => {
  const before = [{ id: "s-1", type: "section", x: 0, y: 0, w: 100, h: 100 }, { id: "o-1", type: "rect", parent: "s-1", x: 1, y: 1, w: 5, h: 5, fill: "#000" }];
  const after = M.applyOps(before, [
    { put: { id: "o-2", type: "ellipse", x: 0, y: 0, w: 1, h: 1 } },
    { set: { id: "o-1", x: 9, fill: null } },
    { remove: "s-1" },
    { put: { id: "o-2", page: "p-other", type: "ellipse" } },
  ], "p-this");
  assert.deepEqual(after, [{ id: "o-1", type: "rect", x: 9, y: 1, w: 5, h: 5 }]);
  assert.equal(before[1].x, 1, "a copy: the objects given are untouched");
  assert.deepEqual(M.applyOps([], [{ put: { id: "o-3", type: "rect" } }], "p-this"), [{ id: "o-3", type: "rect", page: "p-this" }]);
});

test("pages are ordered by midpoints", () => {
  assert.equal(M.orderBetween(null, null), 1);
  assert.equal(M.orderBetween(null, 3), 2);
  assert.equal(M.orderBetween(3, null), 4);
  assert.equal(M.orderBetween(1, 2), 1.5);
});

test("shapes: a polygon's and a star's points in their box, the first at the top", () => {
  const tri = M.polyPoints(100, 100, 3);
  assert.equal(tri.length, 3);
  assert.deepEqual(tri[0], [50, 0]);
  const star = M.polyPoints(100, 100, 5, 0.4);
  assert.equal(star.length, 10);
  assert.ok(Math.hypot(star[1][0] - 50, star[1][1] - 50) < 21, "the inner points at the ratio");
  assert.equal(M.polyPoints(10, 10, 40).length, 12, "at most twelve sides");
});

test("a pencil's stroke: thinned, then smoothed through the midpoints", () => {
  const pts = [[0, 0], [0.5, 0], [3, 0], [6, 2], [9, 0]];
  assert.deepEqual(M.thin(pts), [[0, 0], [3, 0], [6, 2], [9, 0]]);
  assert.equal(M.smoothPath([[0, 0], [10, 0]]), "M0 0 L10 0");
  assert.equal(M.smoothPath([[0, 0], [10, 0], [20, 10]]), "M0 0 Q10 0 15 5 L20 10");
  assert.deepEqual(M.pointsBox([[1, 5], [4, 2]]), { x: 1, y: 2, w: 3, h: 3 });
});

test("an arrow tied to objects starts and ends on their edges, toward each other", () => {
  const a = { id: "f-a", x: 0, y: 0, w: 100, h: 100 }, b = { id: "f-b", x: 300, y: 0, w: 100, h: 100 };
  const byId = (id) => ({ "f-a": a, "f-b": b })[id];
  assert.deepEqual(M.arrowEnds({ from: { id: "f-a" }, to: { id: "f-b" }, points: [[0, 0], [1, 1]] }, byId), [[100, 50], [300, 50]]);
  assert.deepEqual(M.arrowEnds({ to: { id: "f-b" }, points: [[50, 50], [0, 0]] }, byId), [[50, 50], [300, 50]]);
  assert.deepEqual(M.arrowEnds({ x: 1, y: 2, w: 3, h: 4 }, byId), [[1, 2], [4, 6]], "untied: its own box");
  assert.deepEqual(M.edgePoint(a, 50, 50), [50, 50]);
});

test("frames: a size is a preset only when it is one of the screens; bounds; snapping within the tolerance", () => {
  const sizes = [{ w: 390, h: 844 }, { w: 1440, h: 900 }];
  assert.equal(M.presetOf(390, 844, sizes), "390x844");
  assert.equal(M.presetOf(391, 844, sizes), null);
  assert.deepEqual(M.boundsOf([{ x: 0, y: 10, w: 5, h: 5 }, { x: -5, y: 0, w: 1, h: 1 }]), { x: -5, y: 0, w: 10, h: 15 });
  assert.deepEqual(M.boundsOf([]), { x: 0, y: 0, w: 0, h: 0 });
  assert.deepEqual(M.snapTo(103, [0, 100, 105], 4), { v: 105, d: 2, t: 105 });
  assert.deepEqual(M.snapTo(50, [0, 100], 4), { v: 50, d: 0, t: null });
});
