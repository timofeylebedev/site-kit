// The source map's keys: a tag's static classes are the class words no template value touches.
import { test } from "node:test";
import assert from "node:assert/strict";
import { instrument } from "../studio/srcmap/transform.mjs";

let parse = null;
try { const vite = await import("vite"); if (typeof vite.parseAst === "function") parse = (s) => vite.parseAst(s); } catch {}
if (!parse) try { const acorn = await import("acorn"); parse = (s) => acorn.parse(s, { ecmaVersion: "latest", sourceType: "module" }); } catch {}

const keyOf = (src) => { const out = instrument(src, "t.mjs", parse); return /data-sk-k="t\.mjs\|\w+\|([^|"]+)\|/.exec(typeof out === "string" ? out : out.code)?.[1]; };

test("srcmap: a class word touched by a value is not a static class; a spaced value leaves the word before it whole", { skip: !parse && "no parser (vite or acorn)" }, () => {
  assert.equal(keyOf('export const a = (m) => `<a class="hero__link${m ? ` hero__link--${m}` : ""}" href="x">t</a>`;'), "a.hero__link");
  assert.equal(keyOf('export const b = (m, h) => `<a href="${h}" class="hero__link${m ? " is" : ""}" id="${h}">t</a>`;'), "a.hero__link", "a tag already split by an earlier value");
  assert.equal(keyOf('export const c = (m) => `<a class="card--${m} card" href="x">t</a>`;'), "a.card", "«card--» is no class");
  assert.equal(keyOf('export const d = (m) => `<a class="${m} card" x="1">t</a>`;'), "a.card");
  assert.equal(keyOf('export const e = (m) => `<a class="x-${m}-y z" x="1">t</a>`;'), "a.z");
  assert.equal(keyOf('export const f = (a, b) => `<a class="p ${a} q${b ? " r" : ""}" x="1">t</a>`;'), "a.p.q");
  assert.equal(keyOf('export const g = (m) => `<a class="hero__link${m}" x="1">t</a>`;'), "a", "a value that may write a letter: the word is not known");
});
