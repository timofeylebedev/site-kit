// The exact source map in development: `node --import site-kit/studio/srcmap/register.mjs <the page writer>`.
// A site whose pages are written by templates (qq: build/pages.mjs) runs its page writer with this only when Vite
// serves (vite.config.js: defineConfig(({ command }) => …)), never for a build, so dist/ cannot change.
//
// It does two things in that process only:
//   1. instruments the template modules (hook.mjs): every element they write says where (data-sk, data-sk-k);
//   2. follows the site's data: every JSON file the templates read is remembered, and each object in it knows its
//      file and place; a template that maps over such a list gets, on the first tag of each item's markup,
//        data-sk-item="<file>#<json pointer>"   e.g. src/data/products.json#/products/23
//        data-sk-ik="<field>=<value>"           the item's own key (slug, id, key, name, title; for a list, its first
//                                               word), so a change stays on its item when the list is reordered
// What it cannot follow (a for loop, an object built anew from the data, markup a script writes in the browser) has
// no data-sk-item; the studio then names the element by its template place and its order on the page.
import * as nodeModule from "node:module";
import { syncBuiltinESMExports } from "node:module";
import fs from "node:fs";
import { relative, resolve, sep } from "node:path";

const root = process.env.SITE_KIT_ROOT || process.cwd();
let include = ["src/templates"];
try {
  const { loadConfig } = await import("../../lib/config.mjs");
  const cfg = await loadConfig(root);
  const s = cfg.studio || {};
  include = [...[].concat(s.templates || "src/templates"), ...[].concat(s.srcmap?.include || [])];
} catch {}
// module.registerHooks where Node has it (22.15, 23.5 and later): module.register is deprecated from Node 26 and prints
// a warning in every dev server start (DEP0205)
if (typeof nodeModule.registerHooks === "function") {
  const hook = await import("./hook.mjs");
  await hook.initialize({ root, include });
  nodeModule.registerHooks({ load: hook.loadSync });
} else {
  nodeModule.register(new URL("./hook.mjs", import.meta.url), { data: { root, include } });
}

// ── the data ──
const texts = new Map();                                                    // a JSON file's text → its path
const where = new WeakMap();                                                // an object of the data → { file, ptr }
const readFileSync = fs.readFileSync;
fs.readFileSync = function (path, options) {
  const out = readFileSync.apply(this, arguments);
  try {
    const p = path instanceof URL ? path.pathname : typeof path === "string" ? path : null;
    if (p && p.endsWith(".json")) texts.set(typeof out === "string" ? out : out.toString("utf8"), relative(root, resolve(p)).split(sep).join("/"));
  } catch {}
  return out;
};
syncBuiltinESMExports();
const parseJSON = JSON.parse;
const seg = (k) => String(k).replace(/~/g, "~0").replace(/\//g, "~1");
JSON.parse = function (text, reviver) {
  const value = parseJSON.call(this, text, reviver);
  const file = typeof text === "string" ? texts.get(text) : null;
  if (file) {
    const tag = (o, ptr) => {
      if (!o || typeof o !== "object" || where.has(o)) return;
      where.set(o, { file, ptr });
      for (const k of Object.keys(o)) tag(o[k], ptr + "/" + seg(k));
    };
    tag(value, "");
  }
  return value;
};
const KEYS = ["slug", "id", "key", "name", "title"];
const keyOf = (item) => {
  if (Array.isArray(item)) { const w = item.find((x) => typeof x === "string" || typeof x === "number"); return w != null ? `0=${w}` : null; }
  for (const k of KEYS) if (typeof item[k] === "string" || typeof item[k] === "number") return `${k}=${item[k]}`;
  return null;
};
const attr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const map = Array.prototype.map;
Array.prototype.map = function (fn, self) {
  if (typeof fn !== "function") return map.call(this, fn, self);
  return map.call(this, function (item, i, list) {
    const out = fn.call(this, item, i, list);
    if (typeof out !== "string" || !item || typeof item !== "object") return out;
    const w = where.get(item);
    if (!w) return out;
    const m = /^\s*<([a-zA-Z][\w-]*)/.exec(out);
    if (!m) return out;
    const k = keyOf(item);
    const at = m.index + m[0].length;
    return out.slice(0, at) + ` data-sk-item="${attr(`${w.file}#${w.ptr}`)}"${k ? ` data-sk-ik="${attr(k)}"` : ""}` + out.slice(at);
  }, self);
};
