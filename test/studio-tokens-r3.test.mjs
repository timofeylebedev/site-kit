// Round 3, the rest of the system (comments 50, 51): studio/tokens/system.mjs (the adapter's reader, value and step
// ops, «Make it real»'s edits), applyTokenOps and the check on a copy with them, GET tokens/info's `system`. On the
// studio's test site with a system laid over it (test/studio-tokens-r3-site.mjs). No browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { settingsOf } from "../studio/settings.mjs";
import { systemOf, findSystemToken, applySystemTokens, systemEdits, systemFiles } from "../studio/tokens/system.mjs";
import { createTokens, applyTokenOps, tokenOpsOf } from "../studio/proto/tokens.mjs";
import tokensRoutes from "../studio/routes/tokens.mjs";
import { systemSite } from "./studio-tokens-r3-site.mjs";

async function site() {
  const s = systemSite();
  execFileSync(process.execPath, ["build/tokens.mjs"], { cwd: s.root });
  const cfg = { ...(await import(pathToFileURL(join(s.root, "site-kit.config.mjs")).href + "?" + Date.now())).default, root: s.root };
  return { ...s, cfg, S: settingsOf(cfg), text: (p) => readFileSync(join(s.root, p), "utf8") };
}

test("system: the adapter's groups, each token's value read at its path; a condition is shown, not edited", async () => {
  const s = await site();
  try {
    const { groups, error } = systemOf(s.S);
    assert.equal(error, null);
    assert.deepEqual(groups.map((g) => [g.id, g.kind]), [["faces", "face"], ["weights", "weight"], ["layers", "layer"], ["radii", "radius"], ["ratios", "ratio"], ["strokes", "stroke"], ["easings", "easing"], ["durations", "duration"], ["steps", "step"], ["conditions", "condition"], ["intro", "number"], ["fades", "fade"], ["opacities", "opacity"], ["rings", "shadow"]]);
    const z = findSystemToken(groups, { kind: "value", name: "--z-badge" });
    assert.deepEqual([z.token.value, z.token.number, z.token.editable, z.group.file], ["3", true, true, "design/system.json"]);
    assert.equal(findSystemToken(groups, { kind: "step", name: "M" }).token.value, "43rem");
    assert.equal(findSystemToken(groups, { kind: "value", name: "--wide" }).token.editable, false);
    assert.deepEqual(groups.find((g) => g.id === "intro").play, { page: "", call: "sfIntro.play", args: null });
    // effects: a fade's curve and an opacity are edited at their paths; a ring read from a stylesheet is only shown
    const fade = findSystemToken(groups, { kind: "value", name: "fade.card" });
    assert.deepEqual([fade.token.value, fade.token.editable, fade.group.file], ["0.5, 0, 0.5, 1", true, "design/effects.json"]);
    assert.equal(findSystemToken(groups, { kind: "value", name: "dim" }).token.editable, true);
    assert.equal(findSystemToken(groups, { kind: "value", name: ".btn:focus-visible" }).token.editable, false);
    assert.deepEqual(systemFiles(s.S).sort(), ["design/effects.json", "design/intro.json", "design/motion.json", "design/scale.json", "design/system.json"]);
    // no reader: no system, no error
    assert.deepEqual(systemOf({ ...s.S, system: null }), { groups: [], error: null });
    assert.match(systemOf({ ...s.S, system: () => { throw new Error("boom"); } }).error, /studio\.system: boom/);
  } finally { s.cleanup(); }
});

test("system: value and step ops written at their paths (a number stays a number); bad ones refused with a reason", async () => {
  const s = await site();
  try {
    const r = applySystemTokens(null, [{ kind: "value", name: "--z-badge", value: "5" }, { kind: "value", name: "--t-in", value: "0.25s" }, { kind: "step", name: "M", value: "44rem" }, { kind: "value", name: "block.duration", value: 0.8 }], s.S);
    assert.deepEqual(Object.keys(r.files).sort(), ["design/intro.json", "design/motion.json", "design/scale.json", "design/system.json"]);
    assert.equal(JSON.parse(r.files["design/system.json"]).layers.badge.value, 5);
    assert.equal(JSON.parse(r.files["design/motion.json"]).durations.in.value, "0.25s");
    assert.equal(JSON.parse(r.files["design/scale.json"]).steps.M, "44rem");
    assert.equal(JSON.parse(r.files["design/intro.json"]).block.duration, 0.8);
    // only the value's characters change
    assert.equal(r.files["design/system.json"], s.text("design/system.json").replace(`"value": 3,`, `"value": 5,`));
    assert.match(applySystemTokens(null, [{ kind: "value", name: "--z-badge", value: "high" }], s.S).error, /--z-badge: high is not a number/);
    assert.match(applySystemTokens(null, [{ kind: "value", name: "--wide", value: "(width >= 50em)" }], s.S).error, /not a value the studio can write/);
    assert.match(applySystemTokens(null, [{ kind: "value", name: "--nope", value: "1" }], s.S).error, /no token --nope/);
    assert.match(applySystemTokens(null, [{ kind: "value", name: "--t-in", value: "1s; color: red" }], s.S).error, /not one value/);
    // a list of numbers (a curve): set number by number, refused when it is not as many numbers
    const c = applySystemTokens(null, [{ kind: "value", name: "block.curve", value: "0.5, 0, 0.5, 1" }], s.S);
    assert.deepEqual(JSON.parse(c.files["design/intro.json"]).block.curve, [0.5, 0, 0.5, 1]);
    assert.match(applySystemTokens(null, [{ kind: "value", name: "block.curve", value: "0.5, 0" }], s.S).error, /is not 4 numbers/);
    // a fade's curve the same way, in the file of the effects; a ring read from a stylesheet is refused
    assert.deepEqual(JSON.parse(applySystemTokens(null, [{ kind: "value", name: "fade.card", value: "0.1, 0, 0.9, 1" }], s.S).files["design/effects.json"]).fades.card.curve, [0.1, 0, 0.9, 1]);
    assert.match(applySystemTokens(null, [{ kind: "value", name: ".btn:focus-visible", value: "none" }], s.S).error, /not a value the studio can write/);
    assert.deepEqual(systemEdits(s.S, { kind: "value", name: "block.curve", value: "0.16, 1, 0.5, 1" }, { read: s.text }), [{ file: "design/intro.json", path: ["block", "curve", 2], from: 0.3, to: 0.5 }]);
    // «Make it real»'s words: from the file as it is
    assert.deepEqual(systemEdits(s.S, { kind: "step", name: "M", value: "44rem" }, { read: s.text }), [{ file: "design/scale.json", path: ["steps", "M"], from: "43rem", to: "44rem" }]);
    assert.deepEqual(systemEdits(s.S, { kind: "value", name: "--z-badge", value: "3" }, { read: s.text }), []);
    // with the other token ops, in order: a role and a step both in the scale
    assert.deepEqual(tokenOpsOf([{ kind: "value", name: "--x", value: 1 }, { kind: "style", scope: "token", token: { kind: "step", name: "M", value: "1rem" } }]).map((t) => t.kind), ["value", "step"]);
    const both = applyTokenOps({ scale: s.text("design/scale.json"), colours: s.text("design/colors.json") }, [{ kind: "step", name: "L", value: "60rem" }, { kind: "range", from: 360 }, { kind: "value", name: "--radius-pill", value: "998px" }], s.S);
    assert.equal(JSON.parse(both.scale).steps.L, "60rem"); assert.equal(JSON.parse(both.scale).range.from, 360);
    assert.equal(JSON.parse(both.files["design/system.json"]).radii.pill.value, "998px");
  } finally { s.cleanup(); }
});

test("system: checked on a copy by the site's tokens build; the next check without the op builds the site's own again", async () => {
  const s = await site();
  const T = createTokens(s.S);
  try {
    const a = await T.check([{ kind: "value", name: "--z-badge", value: "9" }]);
    assert.equal(a.ok, true, a.message);
    assert.deepEqual(a.changed, ["--z-badge"]);
    assert.match(a.css, /--z-badge:9/);
    const b = await T.check([{ kind: "value", name: "--t-in", value: "0.3s" }]);
    assert.deepEqual(b.changed, ["--t-in"], "the earlier edit of system.json is gone from the copy");
    // a step changes only an @custom-media line: no declaration (the Tokens page previews it in its own frames)
    const c = await T.check([{ kind: "step", name: "M", value: "44rem" }]);
    assert.equal(c.ok, true, c.message); assert.equal(c.css, "");
    assert.deepEqual(c.media, { "--M": { from: "(width >= 43rem)", to: "(width >= 44rem)" } }, "what a frame needs to move the step");
    assert.match(readFileSync(join(T.copy, "src/styles/base/tokens.gen.css"), "utf8"), /@custom-media --M \(width >= 44rem\)/);
    const d = await T.check([{ kind: "value", name: "--z-badge", value: "x" }]);
    assert.equal(d.ok, false); assert.match(d.message, /not a number/);
    // the site's own files never written
    assert.equal(JSON.parse(s.text("design/system.json")).layers.badge.value, 3);
  } finally { T.close(); s.cleanup(); }
});

test("system: GET tokens/info lists the groups, each token with the prototype's value and the site's own", async () => {
  const s = await site();
  try {
    const call = (ops) => new Promise((done) => {
      const routes = tokensRoutes({ S: s.S, cfg: s.cfg, abs: (p) => join(s.root, p), json: (res, code, body) => done({ code, body }), store: { tokenOps: () => ops } });
      routes["GET tokens/info"]({}, {}, { q: () => null });
    });
    const own = await call([]);
    assert.equal(own.code, 200);
    const layers = own.body.system.find((g) => g.id === "layers");
    assert.deepEqual(layers.tokens.find((t) => t.name === "--z-badge"), { name: "--z-badge", value: "3", use: "a card's badge", path: ["layers", "badge", "value"], editable: true, number: true, site: "3", moved: false });
    const moved = await call([{ kind: "style", scope: "token", token: { kind: "value", name: "--z-badge", value: "7" } }, { kind: "style", scope: "token", token: { kind: "step", name: "M", value: "44rem" } }]);
    const t = moved.body.system.find((g) => g.id === "layers").tokens.find((x) => x.name === "--z-badge");
    assert.deepEqual([t.value, t.site, t.moved], ["7", "3", true]);
    const m = moved.body.system.find((g) => g.id === "steps").tokens.find((x) => x.name === "--M");
    assert.deepEqual([m.value, m.site, m.moved], ["44rem", "43rem", true]);
  } finally { s.cleanup(); }
});

test("system: «Make it real» writes a value op into its file and builds; a refusal puts every file back", async () => {
  const { writeTokens, tokenEdits } = await import("../studio/proto/real.mjs");
  const s = await site();
  try {
    const ops = [{ id: "v-1", kind: "style", scope: "token", token: { kind: "value", name: "--z-badge", value: "6" } }, { id: "v-2", kind: "style", scope: "token", token: { kind: "step", name: "L", value: "60rem" } }];
    assert.deepEqual(tokenEdits(s.S, ops[0], { read: s.text, json: (f) => JSON.parse(s.text(f)) }), [{ file: "design/system.json", path: ["layers", "badge", "value"], from: 3, to: 6 }]);
    const removed = [];
    const store = { remove: async (ids) => { removed.push(...ids); } };
    const runTokens = async () => { try { execFileSync(process.execPath, ["build/tokens.mjs"], { cwd: s.root, stdio: "pipe" }); return { ok: true }; } catch (e) { return { ok: false, message: String(e.stderr) }; } };
    const sys0 = s.text("design/system.json");
    const r = await writeTokens(s.S, ops, { store, runTokens });
    assert.equal(r.ok, true, r.message);
    assert.deepEqual(r.written.map((e) => [e.file, e.path, e.from, e.to]), [["design/system.json", "layers.badge.value", 3, 6], ["design/scale.json", "steps.L", "58rem", "60rem"]]);
    assert.equal(s.text("design/system.json"), sys0.replace(`"value": 3,`, `"value": 6,`));
    assert.match(s.text("src/styles/base/tokens.gen.css"), /--z-badge: 6;/);
    assert.match(s.text("src/styles/base/tokens.gen.css"), /@custom-media --L \(width >= 60rem\);/);
    assert.deepEqual(removed, ["v-1", "v-2"]);
    // refused by the build: system.json as it was
    const sys1 = s.text("design/system.json");
    const bad = await writeTokens(s.S, [{ id: "v-3", kind: "style", scope: "token", token: { kind: "value", name: "--z-badge", value: "7" } }], { store, runTokens: async () => ({ ok: false, message: "no" }) });
    assert.equal(bad.ok, false); assert.equal(s.text("design/system.json"), sys1);
  } finally { s.cleanup(); }
});
