// The shared sizing model (scale/scale.js): the formula of the prompt and of a site's tokens build, the ladder, the
// pairs; and its classic copy for the review page (scale/classic.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { join } from "node:path";
import { KIT } from "../lib/config.mjs";
import { ladderOf, snap, stepOn, vpOf, roleAt, rolesOf, relationsOf, problemsOf, scaleOf, cssVarOf } from "../scale/scale.js";
import { classicScript } from "../scale/classic.mjs";

// a scale shaped like QQ's design/scale.json
const SC = {
  range: { from: 320, to: 1440, height: { from: 360, to: 920 } },
  ladder: { steps: [[2, 24], [4, 64], [8, 128], [16, 256]] },
  type: {
    roles: { "type/h2": { px: [32, 48] }, "type/h3": { px: [28, 40] }, "type/body": { px: [14, 16] } },
    relations: { min: 1.125, pairs: [["type/h2", "type/h3"], ["type/h3", "type/body"]] },
  },
  space: { roles: { "page/gutter": { px: [16, 48], css: "--gutter" }, "hero/max": { px: [960, 1200], size: true, css: "--hero-max" }, "card/x": { px: [12, 20], per: { from: 280, to: 440 } } } },
};
const SIZES = [[320, 568], [390, 844], [844, 390], [768, 1024], [1024, 768], [1366, 650], [1440, 900], [1920, 1080], [2560, 1440]];

// the formula as the prompt writes it, independently
const ref = (s0, s1, w, h) => {
  const we = Math.min(w, 320 + (h - 360) * (1440 - 320) / (920 - 360));
  return s0 + (s1 - s0) * Math.min(1, Math.max(0, (we - 320) / (1440 - 320)));
};

test("a role at the nine screens is the formula: effective width from the height, straight between the ends, flat outside", () => {
  const { at, roles } = scaleOf(SC);
  const h2 = roles.find((r) => r.name === "type/h2");
  for (const [w, h] of SIZES) assert.ok(Math.abs(at(h2, w, h) - ref(32, 48, w, h)) < 1e-9, `${w}×${h}`);
  assert.equal(at(h2, 844, 390), 32 + 16 * ((320 + 30 * 2) - 320) / 1120);   // a phone sideways counts as 380
  assert.equal(at(h2, 2560, 1440), 48);
  assert.equal(at(h2, 200, 900), 32);
});

test("the effective width; a scale without a height range follows the width alone; by: width ignores the height", () => {
  assert.equal(vpOf(SC.range, 1366, 650), 900);
  assert.equal(vpOf({ from: 320, to: 1440 }, 1366, 650), 1366);
  assert.equal(roleAt({ px: [10, 20], by: "width" }, 1440, 400, { range: SC.range }), 20);
});

test("a role by its card follows the column inside the gutter, at most column.max", () => {
  const s = scaleOf(SC, { column: { max: 1520, gutter: "page/gutter" } });
  const card = s.roles.find((r) => r.name === "card/x");
  // 390 × 844: vp 390, gutter 16 + 32 × 70/1120 = 18; card 390 − 36 = 354 → 12 + 8 × 74/160
  assert.ok(Math.abs(s.at(card, 390, 844) - (12 + 8 * (390 - 2 * 18 - 280) / 160)) < 1e-9);
});

test("the ladder, snapping and stepping", () => {
  const lad = ladderOf(SC);
  assert.deepEqual(lad.slice(0, 14), [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 28]);
  assert.equal(lad.at(-1), 256);
  assert.equal(snap(25.9, lad), 24);
  assert.equal(snap(26.1, lad), 28);
  assert.equal(snap(131, lad), 128);
  assert.equal(stepOn(24, lad, 1), 28);
  assert.equal(stepOn(24, lad, -1), 22);
  assert.equal(stepOn(256, lad, 1), 256);
  // the tokens build's ladder for a step that does not divide its range: 3, 6, 9 (never past 10)
  assert.deepEqual(ladderOf({ ladder: { steps: [[3, 10]] } }), [0, 3, 6, 9]);
});

test("pairs keep their least ratio at both ends; problems as the tokens build says them", () => {
  const roles = rolesOf(SC);
  assert.ok(relationsOf(SC, roles).every((p) => p.ok));
  const moved = roles.map((r) => (r.name === "type/h3" ? { ...r, px: [30, 40] } : r));
  const [h2h3] = relationsOf(SC, moved);
  assert.equal(h2h3.ok, false);
  assert.ok(Math.abs(h2h3.k[0] - 32 / 30) < 1e-12);
  const probs = problemsOf(SC, moved.map((r) => (r.name === "type/body" ? { ...r, px: [15, 16] } : r)));
  assert.deepEqual(probs.map((p) => p.text), ["type/h3: 30 is not on the ladder", "type/body: 15 is not on the ladder", "type/h2 / type/h3 at 320: ×1.067, less than ×1.125"]);
  // a measure (size: true) need not be on the ladder
  assert.ok(!problemsOf(SC).some((p) => p.role === "hero/max"));
});

test("the CSS name of a role", () => {
  assert.equal(cssVarOf({ name: "type/card-title" }), "--type-card-title");
  assert.equal(cssVarOf({ name: "page/gutter", css: "--gutter" }), "--gutter");
});

test("the classic copy for the review page sets window.SiteKitScale with the same sums", () => {
  const src = classicScript(["scale.js", "chart.js"].map((f) => join(KIT, "scale", f)), "SiteKitScale");
  const window = {};
  vm.runInNewContext(src, { window });
  const K = window.SiteKitScale;
  assert.equal(typeof K.zchart, "function");
  assert.equal(K.roleAt({ px: [32, 48] }, 1366, 650, { range: SC.range }), ref(32, 48, 1366, 650));
  assert.deepEqual([...K.ladderOf(SC)], ladderOf(SC));
});
