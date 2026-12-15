// «Make it real»: the prototype, or the changes picked from it, turned into the site's code (CONTRACTS.md §3, §6).
//
//   plan(S, ops, deps?)         → { items, groups, text }   what will change, in words, grouped, a list Tim can read:
//                                 tokens (file, the value's path, from → to), components (the rule's file:line,
//                                 property: from → to), elements (the template's file:line, refreshed from the current
//                                 source, the element in words, where its data comes from, what clean code it becomes),
//                                 structure, text, kept options
//   writeTokens(S, ops, deps)   token ops written by the studio itself into the site's scale and colours files (as
//                                 text, jsonedit's setIn), then the site's own tokens build; refused → nothing changes;
//                                 accepted → those ops leave the prototype
//   request(S, ops, deps)       everything else: a request folder for Claude (design/requests/<id>/, request.md first)
//                                 with every source place, the computed values at the board's screens, pictures, and
//                                 what clean code looks like; and a comment for Claude, kind "make-real"
//   check(S, commentId, deps)   Claude's code checked in a browser: each page an op touches loaded with the whole
//                                 prototype and with ?sk-proto-skip=<the request's ops>; the values the ops set must
//                                 be equal on every target. Equal → the ops leave the prototype and the comment is
//                                 done; else the thread says what differs, element by element, and nothing moves
//
// Every dependency comes in `deps` (the store, the comments, the shooter, the tokens build), so the routes, the CLI
// and the tests give their own. What needs no browser (plan, writeTokens) never starts one.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { setIn, getIn, findKey } from "../jsonedit.mjs";
import { indexCss, locate, normSelector } from "../cssindex.mjs";
import { instrument } from "../srcmap/transform.mjs";
import { commentsStore } from "../comments.mjs";
import { applyTokenOps } from "./tokens.mjs";
import { systemEdits } from "../tokens/system.mjs";
import { format } from "./store.mjs";
import { writeCell, sourceOf } from "../data.mjs";

const pad = (n) => String(n).padStart(2, "0");
const stampOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const short = (s, n = 60) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export const isToken = (op) => op && op.kind === "style" && op.scope === "token";
const isElementStyle = (op) => op && op.kind === "style" && (op.scope === "element" || !op.scope);
const isComponent = (op) => op && op.kind === "style" && op.scope === "component";

// ── where things are ─────────────────────────────────────────────────────────────────────────────────────────────

/** "src/templates/home.mjs:47:87" → { file, line, col } (the file may hold a colon; the numbers are the last two) */
export function srcOf(src) {
  const m = /^(.*):(\d+):(\d+)$/.exec(String(src || ""));
  return m ? { file: m[1], line: +m[2], col: +m[3] } : null;
}

/** an anchor's key split into the template file it belongs to and its place in it ("fn|sig|n"): the source map writes
 *  data-sk-k="<file>|<fn>|<sig>|<n>" (CONTRACTS.md §1); an older page wrote the place alone (the file is then in src) */
export function keyOf(anchor) {
  if (!anchor || !anchor.k) return null;
  return splitKey(anchor.k, srcOf(anchor.src)?.file || null);
}
const splitKey = (k, file = null) => {
  const parts = String(k).split("|");
  return parts.length >= 4 ? { file: parts.slice(0, -3).join("|"), key: parts.slice(-3).join("|") } : { file, key: String(k) };
};

/** "data/site.json#/hero/links/2" → { file, ptr, path: ["hero", "links", 2] } */
export function itemOf(ptr) {
  const [file, p = ""] = String(ptr || "").split("#");
  const path = p.split("/").slice(1).map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~")).map((s) => (/^\d+$/.test(s) ? +s : s));
  return { file, ptr: p, path };
}

/** a designer's name for an element: its block and element from the classes ("hero › link"), its text when short */
export function nameOf(anchor) {
  if (!anchor) return "the page";
  const cls = (anchor.classes || []).find((c) => c.includes("__")) || (anchor.classes || [])[0];
  const text = short(anchor.text, 32);
  const base = cls ? cls.replace(/--.*$/, "").replace("__", " › ") : anchor.tag || "element";
  return text ? `${base} «${text}»` : base;
}

const walk = (S, dirs, test) => {
  const out = [];
  const go = (p) => { const a = resolve(S.root, p); if (!existsSync(a)) return; if (statSync(a).isDirectory()) { for (const f of readdirSync(a).sort()) go(join(p, f)); } else if (test(p)) out.push(p); };
  dirs.forEach(go);
  return out;
};

/** the parser the source map uses: the site's Vite (parseAst), else acorn; null when neither is there */
const parsers = new Map();
async function parserOf(root) {
  if (parsers.has(root)) return parsers.get(root);
  const req = createRequire(join(root, "package.json"));
  let parse = null;
  try { const vite = await import(pathToFileURL(req.resolve("vite")).href); if (typeof vite.parseAst === "function") parse = (s) => vite.parseAst(s); } catch {}
  if (!parse) try { const acorn = await import(pathToFileURL(req.resolve("acorn")).href); parse = (s) => acorn.parse(s, { ecmaVersion: "latest", sourceType: "module" }); } catch {}
  parsers.set(root, parse);
  return parse;
}

/** parse5, from the site or the kit; null when neither has it */
async function parse5Of(root) {
  try { return await import(pathToFileURL(createRequire(join(root, "package.json")).resolve("parse5")).href); } catch {}
  try { return await import("parse5"); } catch { return null; }
}

/** the page's HTML as the dev server serves it: the written page in the site (Vite's root, src/, or the root), or a
 *  draft's own page. null when it is not on disk. */
export function pageHtml(S, page) {
  const p = String(page ?? "");
  const cands = p.startsWith("draft:")
    ? [join(S.prototype, "drafts", p.slice(6), "index.html"), join(S.prototype, "drafts", p.slice(6), "section.html")]
    : [...(S.pagesRoot ? [join(S.pagesRoot, p, "index.html")] : []), join("src", p, "index.html"), join(p, "index.html")];
  for (const c of cands) { const a = resolve(S.root, c); if (existsSync(a)) return readFileSync(a, "utf8"); }
  return null;
}

/** what the plan reads, once per call: files, the template places, the pages' trees, the stylesheets' index */
function reader(S, deps = {}) {
  const texts = new Map();
  const own = deps.read ? (f) => { try { return deps.read(f); } catch { return null; } } : null;
  const read = own || ((f) => { if (!texts.has(f)) texts.set(f, existsSync(resolve(S.root, f)) ? readFileSync(resolve(S.root, f), "utf8") : null); return texts.get(f); });
  const json = (f) => { try { const t = read(f); return t == null ? null : JSON.parse(t); } catch { return null; } };
  const places = new Map(), trees = new Map();
  let css = null;
  return {
    read, json,
    /** every tag's current locator in a template file, by its key (the source map run on today's text) */
    async places(file) {
      if (places.has(file)) return places.get(file);
      const out = new Map();
      const text = file && read(file), parse = text ? await parserOf(S.root) : null;
      if (parse) try {
        const { code } = instrument(text, file, parse);
        for (const m of code.matchAll(/data-sk="([^"]*)" data-sk-k="([^"]*)"/g)) out.set(splitKey(m[2]).key, m[1]);
      } catch {}
      places.set(file, out);
      return out;
    },
    async tree(page) {
      if (trees.has(page)) return trees.get(page);
      let t = null;
      const html = deps.html ? await deps.html(page) : pageHtml(S, page);
      if (html) { const p5 = await parse5Of(S.root); if (p5) try { t = p5.parse(html); } catch {} }
      trees.set(page, t);
      return t;
    },
    css() {
      if (css) return css;
      const files = {};
      for (const f of walk(S, S.styles || ["src/styles"], (p) => p.endsWith(".css"))) files[f] = read(f);
      return (css = { files, index: indexCss(files) });
    },
  };
}

// parse5's tree, read as a designer's page
const attrOf = (el, n) => el?.attrs?.find((a) => a.name === n)?.value ?? null;
// as the browser's querySelectorAll sees them: a <template>'s content (parse5's .content) is not in the document
function elementsOf(node, out = []) {
  for (const c of node.childNodes || []) { if (c.tagName) { out.push(c); elementsOf(c, out); } }
  return out;
}
const itemChain = (el) => { const out = []; for (let n = el; n && n.tagName; n = n.parentNode) if (attrOf(n, "data-sk-item")) out.unshift({ ptr: attrOf(n, "data-sk-item"), ik: attrOf(n, "data-sk-ik") }); return out; };
const sameItems = (a, b) => a.length === b.length && a.every((x, i) => (x.ik && b[i].ik ? x.ik === b[i].ik : x.ptr === b[i].ptr));

/** the anchor's element in a written page (k, then its items, then n), its siblings from the same template place */
export function resolveIn(tree, anchor) {
  const kk = keyOf(anchor);
  if (!tree || !kk) return null;
  const all = elementsOf(tree).filter((el) => { const k = attrOf(el, "data-sk-k"); return k && splitKey(k).key === kk.key && (!kk.file || String(attrOf(el, "data-sk") || "").startsWith(kk.file + ":")); });
  if (!all.length) return null;
  const items = anchor.items || [];
  let same = all.filter((el) => sameItems(itemChain(el), items));
  if (!same.length) same = all;                                            // the data moved: the template place still holds
  const el = same[Math.min(anchor.n || 0, same.length - 1)];
  return { el, src: attrOf(el, "data-sk"), all: all.length, same: same.length, index: all.indexOf(el) };
}

/** where an element is written today, how many its template place writes, and the data it comes from */
async function placeOf(S, R, page, anchor) {
  if (!anchor) return null;
  if (!anchor.k) return { src: null, script: true, name: nameOf(anchor) };
  const kk = keyOf(anchor);
  let src = null, stale = false;
  const map = await R.places(kk.file);
  if (map.has(kk.key)) src = map.get(kk.key);
  const hit = resolveIn(await R.tree(page), anchor);
  if (!src && hit?.src) src = hit.src;
  if (!src) { src = anchor.src || null; stale = true; }
  const out = { src, stale, moved: !stale && !!anchor.src && anchor.src !== src, was: anchor.src || null, name: nameOf(anchor), repeat: null, data: null };
  const last = (anchor.items || []).at(-1);
  if (last?.ptr) {
    const it = itemOf(last.ptr);
    const list = getIn(R.json(it.file), it.path.slice(0, -1));
    const i = it.path.at(-1);
    out.data = { file: it.file, ptr: it.ptr, ik: last.ik || null, source: S.sources?.[it.file] || null };
    if (Array.isArray(list) && Number.isInteger(i)) out.repeat = { i: i + 1, of: list.length };
  } else if (hit && hit.all > 1) out.repeat = { i: hit.index + 1, of: hit.all, sameLine: true };
  return out;
}

/** "1 of 25, from src/data/products.json (written from data/products.csv)" */
function repeatWords(pl) {
  if (!pl) return "";
  const parts = [];
  if (pl.repeat) parts.push(`${pl.repeat.i} of ${pl.repeat.of}`);
  if (pl.data) parts.push(`from ${pl.data.file}${pl.data.ik ? ` (${pl.data.ik})` : ""}${pl.data.source ? `, written from ${pl.data.source}` : ""}`);
  else if (pl.repeat?.sameLine) parts.push("written by the same template line");
  if (pl.script) parts.push("written by a script in the browser");
  return parts.join(", ");
}

// ── tokens ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** the path of a role in the scale, whatever group holds it (type.roles, space.roles, …) */
export function rolePath(scale, name) {
  if (!scale) return null;
  for (const [g, v] of Object.entries(scale)) if (!g.startsWith("$") && v && typeof v === "object" && v.roles && v.roles[name]) return [g, "roles", name, "px"];
  return null;
}

/** a token op as edits of primitive values: [{ file, path, from, to }] (a role: its two ends; a colour: its value);
 *  a promise of them for a value or a step token (tokens/system.mjs) */
export function tokenEdits(S, op, R) {
  const t = op.token || {};
  // an op already in a prototype that names a file or a path (store.mjs invalid() refuses them now) reads nothing
  if ("file" in t || "path" in t) throw new Error("a token is named by its kind and name, not by a file or a path");
  if (t.kind === "role") {
    const scale = R.json(S.scale), path = rolePath(scale, t.name);
    if (!path) throw new Error(`no role ${t.name} in ${S.scale}`);
    const from = getIn(scale, path);
    return (t.px || []).map((v, i) => ({ file: S.scale, path: [...path, i], from: from?.[i], to: v })).filter((e) => e.from !== e.to);
  }
  if (t.kind === "colour" || t.kind === "color") {
    if (!S.colours) throw new Error("the adapter names no colours file");
    const data = R.json(S.colours);
    const listed = S.readColours ? S.readColours(data).find((c) => c.name === t.name) : null;
    const path = listed?.path || findKey(data, t.name);
    if (!path) throw new Error(`no colour ${t.name} in ${S.colours}`);
    const from = getIn(data, path);
    return from === t.value ? [] : [{ file: S.colours, path, from, to: String(t.value).toLowerCase() }];
  }
  if (t.kind === "range") {
    const scale = R.json(S.scale), out = [];
    for (const k of ["from", "to"]) if (t[k] != null) out.push({ file: S.scale, path: ["range", k], from: getIn(scale, ["range", k]), to: t[k] });
    for (const k of ["from", "to"]) if (t.height?.[k] != null) out.push({ file: S.scale, path: ["range", "height", k], from: getIn(scale, ["range", "height", k]), to: t.height[k] });
    return out.filter((e) => e.from !== e.to);
  }
  if (t.kind === "value" || t.kind === "step") return systemEdits(S, t, R);
  throw new Error(`a token of kind ${t.kind} is not one the studio can write`);
}

// ── components ───────────────────────────────────────────────────────────────────────────────────────────────────

/** the declarations of the rule that starts at `line` of a stylesheet (its own, not its nested rules'): Map(prop → value) */
export function declsAt(text, line) {
  const out = new Map();
  if (!text) return out;
  let i = 0;
  for (let l = 1; l < line && i >= 0; l++) i = text.indexOf("\n", i) + 1;
  if (i < 0) return out;
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  const open = clean.indexOf("{", i);
  if (open < 0) return out;
  let depth = 0, buf = "";
  for (let k = open + 1; k < clean.length; k++) {
    const c = clean[k];
    if (c === "{") { depth++; buf = ""; continue; }
    if (c === "}") { if (depth === 0) { flush(); break; } depth--; buf = ""; continue; }
    if (depth > 0) continue;
    if (c === ";") { flush(); continue; }
    buf += c;
  }
  function flush() { const s = buf.trim(); buf = ""; const at = s.indexOf(":"); if (at > 0 && !/[{}]/.test(s)) out.set(s.slice(0, at).trim(), s.slice(at + 1).trim()); }
  return out;
}

/** a stylesheet in the site, as an op may name one: relative, no «..», ending in .css */
export const cssPath = (f) => typeof f === "string" && /^[\w@.-][\w@./-]*\.css$/.test(f) && !f.split("/").includes("..");

/** a rule's place today (its file:line moves when lines are added above it) and its declarations */
function ruleNow(R, rule) {
  if (!rule?.file) return { file: null, line: null, decls: new Map(), stale: true };
  if (!cssPath(rule.file)) return { file: rule.file, line: rule.line, decls: new Map(), stale: true, missing: true };   // never read a file an op names outside the styles
  const text = R.read(rule.file);
  if (text == null) return { file: rule.file, line: rule.line, decls: new Map(), stale: true, missing: true };
  const hit = locate(indexCss({ [rule.file]: text }), rule.selector, rule.at || [])[0];
  const line = hit?.line || rule.line;
  return { file: rule.file, line, decls: declsAt(text, line), stale: !hit, moved: !!hit && rule.line != null && hit.line !== rule.line, was: rule.line };
}

/** the stylesheet where a class's block is styled (its first rule naming the class), for a modifier's new rule */
function homeOf(R, cls) {
  if (!cls) return null;
  const block = cls.split("__")[0].replace(/--.*$/, "");
  const { index } = R.css();
  const re = (c) => new RegExp(`\\.${c.replace(/[-]/g, "\\-")}(?![\\w-])`);
  const has = (e, c) => e.selectors.some((s) => re(c).test(s));
  // the class's own rule first (`.hero__link`), then one where it is the subject, then any that names it
  const own = (e, c) => !e.at.length && e.selectors.includes(`.${c}`);
  const subject = (e, c) => e.selectors.some((s) => re(c).test(s.split(/[\s>+~]+/).pop()));
  const hit = index.find((e) => own(e, cls)) || index.find((e) => subject(e, cls)) || index.find((e) => has(e, cls)) || index.find((e) => own(e, block)) || index.find((e) => has(e, block));
  return hit ? { file: hit.file, line: hit.line, selector: hit.selector } : null;
}

// ── words ────────────────────────────────────────────────────────────────────────────────────────────────────────

const valueWords = (v) => {
  if (v == null) return "(none)";
  if (typeof v !== "object") return String(v);
  return `${v.value}${v.token ? ` (${v.token})` : ""}${v.off ? " — off the system" : ""}`;
};
const propsWords = (props) => Object.entries(props || {}).map(([p, v]) => `${p} → ${valueWords(v)}`);
const modName = (props) => {
  const [p, v] = Object.entries(props || {})[0] || [];
  if (!p) return "changed";
  return String(v?.token || p).split("/").pop().replace(/[^a-z0-9-]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "changed";
};

/** what clean code an element's change becomes: a modifier at the template's place, or a change to its item's data */
function elementCode(R, pl, anchor, props) {
  const at = pl?.src ? srcOf(pl.src) : null, where = at ? `${at.file}:${at.line}` : "the template that writes it";
  const cls = (anchor?.classes || []).find((c) => !c.includes("--")) || null;
  const mod = cls ? `${cls}--${modName(props)}` : null;
  const home = homeOf(R, cls);
  const decls = Object.entries(props || {}).map(([p, v]) => `${p}: ${v?.value ?? v}`).join("; ");
  const off = Object.values(props || {}).some((v) => v?.off);
  const rule = mod ? `\`.${mod} { ${decls} }\`${home ? ` in ${home.file}, next to \`${home.selector}\` (line ${home.line})` : " in its block's stylesheet"}` : `a rule with \`${decls}\``;
  const lines = [];
  if (!pl || pl.script) lines.push(`Written by a script in the browser: change the script that writes it, ${rule}.`);
  else if (pl.data) lines.push(`A change to that item's data: in ${pl.data.file}${pl.data.source ? ` (written from ${pl.data.source})` : ""}, item ${pl.data.ik || pl.data.ptr}, a field the template at ${where} turns into a modifier class${mod ? ` \`${mod}\`` : ""}; ${rule}. Only this item changes${pl.repeat ? `; the other ${pl.repeat.of - 1} stay as they are` : ""}.`);
  else if (pl.repeat && pl.repeat.of > 1) lines.push(`The line at ${where} writes ${pl.repeat.of} elements and only this one changes: give it a modifier${mod ? ` \`${mod}\`` : ""} through the function's parameters or a condition there, never by its order; ${rule}.`);
  else lines.push(`${mod ? `A modifier class \`${mod}\`` : "A class of its block (BEM)"} on the tag at ${where}; ${rule}.`);
  if (off) lines.push("A value is off the system: keep it local and record why (a decision), or pick a token instead.");
  return lines.join(" ");
}

function structureWords(op, pls) {
  const t = pls.target, n = t ? `${t.name}${repeatWords(t) ? ` (${repeatWords(t)})` : ""}` : "an element";
  const to = op.to ? ` into ${pls.parent ? pls.parent.name : "its container"}${op.to.before ? `, before ${pls.before ? pls.before.name : "an element"}` : ", at the end"}` : "";
  switch (op.op) {
    case "duplicate": return { title: `Duplicate ${n}${op.to ? to : ", right after itself"}`, code: t?.data ? `Add an item to ${t.data.file}${t.data.source ? ` (written from ${t.data.source})` : ""} next to ${t.data.ik || t.data.ptr}.` : `Write the element once more in the template${t?.src ? ` at ${srcOf(t.src).file}:${srcOf(t.src).line}` : ""} (or the loop that writes it).` };
    case "move": return { title: `Move ${n}${to}`, code: t?.data && pls.parent && !pls.parent.data ? `Reorder the items in ${t.data.file}${t.data.source ? ` (written from ${t.data.source})` : ""}.` : `Move its markup in the template${t?.src ? ` from ${srcOf(t.src).file}:${srcOf(t.src).line}` : ""}${pls.parent?.src ? ` into the element written at ${srcOf(pls.parent.src).file}:${srcOf(pls.parent.src).line}` : ""}.` };
    case "delete": return { title: `Delete ${n}`, code: t?.data ? `Remove the item ${t.data.ik || t.data.ptr} from ${t.data.file}${t.data.source ? ` (written from ${t.data.source})` : ""}, or a field the template reads to leave it out.` : `Remove its markup from the template${t?.src ? ` at ${srcOf(t.src).file}:${srcOf(t.src).line}` : ""}.` };
    case "insert": return { title: `Insert new markup${to}: ${short(op.html, 80)}${pls.from ? ` (a copy of ${pls.from.name})` : ""}`, code: `Write it in the template that writes ${pls.parent ? pls.parent.name : "the container"}${pls.parent?.src ? ` (${srcOf(pls.parent.src).file}:${srcOf(pls.parent.src).line})` : ""}, with the site's own classes, as hand-written markup.` };
    default: return { title: `${op.op} ${n}`, code: "Change the markup in the template." };
  }
}

// ── the plan ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** the drafts kept as options (or pages), by id; all of them when `ids` is empty */
export function keptOptions(S, ids = []) {
  const dir = resolve(S.root, S.prototype, "drafts");
  if (!existsSync(dir)) return [];
  const out = [];
  for (const id of readdirSync(dir).sort()) {
    if (ids.length && !ids.includes(id)) continue;
    try {
      const d = JSON.parse(readFileSync(join(dir, id, "draft.json"), "utf8"));
      if (d.kept) out.push({ ...d, id: d.id || id, files: ["section.html", "index.html", "style.css"].filter((f) => existsSync(join(dir, id, f))).map((f) => `${S.prototype}/drafts/${id}/${f}`) });
    } catch {}
  }
  return out;
}

const GROUPS = [
  ["tokens", "Tokens", "written by the studio itself, through the site's tokens build"],
  ["components", "Components", "every instance changes: the rule in the stylesheet"],
  ["elements", "Elements", "only these elements: a local change where the template writes them"],
  ["structure", "Structure", "elements added, moved or taken away"],
  ["text", "Text", ""],
  ["data", "Data", "written by the studio into the data's true source, only that cell"],
  ["options", "Options", "a kept option becomes the original"],
];

/** what making these ops real will change, in words (and data for the dialog) */
export async function plan(S, ops = [], deps = {}) {
  const R = deps.R || reader(S, deps);
  const items = [];
  const picked = new Set(ops.map((o) => o.id));
  const madeBy = (a) => (a?.p ? String(a.p).split(":")[0] : null);
  const notes = (anchors) => anchors.map(madeBy).filter((id) => id && !picked.has(id)).map((id) => `made by ${id}, which is not picked: pick it too`);
  for (const op of ops) {
    const base = { id: op.id, label: op.label || null, by: op.by || null };
    try {
      if (isToken(op)) {
        const edits = await tokenEdits(S, op, R);
        const t = op.token || {};
        const range = R.json(S.scale)?.range || {};
        const words = t.kind === "role" ? edits.map((e) => `${e.from} → ${e.to} px at ${e.path.at(-1) === 0 ? range.from ?? "the smallest screen" : range.to ?? "the largest screen"}`).join(", ") : edits.map((e) => `${e.from} → ${e.to}`).join(", ");
        items.push({ ...base, group: "tokens", title: `${t.name || edits[0]?.path.join(".")}: ${words || "no change"}`, edits: edits.map((e) => ({ file: e.file, path: e.path.join("."), from: e.from, to: e.to })), where: edits[0] ? edits[0].file : null, writes: "studio" });
      } else if (isComponent(op)) {
        const now = ruleNow(R, op.rule);
        const changes = Object.entries(op.props || {}).map(([p, v]) => ({ prop: p, from: now.decls.get(p) ?? null, to: v?.value ?? v, token: v?.token || null, off: !!v?.off }));
        items.push({ ...base, group: "components", title: `\`${op.rule?.selector}\`${op.rule?.at?.length ? ` in ${op.rule.at.join(" ")}` : ""}: ${changes.map((c) => `${c.prop}: ${c.from ?? "(not set here)"} → ${c.to}${c.token ? ` (${c.token})` : ""}${c.off ? " — off the system" : ""}`).join("; ")}`, where: now.file ? `${now.file}:${now.line}` : null, moved: now.moved ? `was line ${now.was}` : null, stale: now.stale, changes, code: `Change the declaration${changes.length > 1 ? "s" : ""} in \`${op.rule?.selector}\` at ${now.file}:${now.line}${changes.some((c) => c.from == null) ? " (a property it does not set yet: add it there)" : ""}; every instance on every page follows.`, writes: "claude" });
      } else if (isElementStyle(op)) {
        const targets = op.targets || [];
        const pls = [];
        for (const a of targets) pls.push(await placeOf(S, R, a.page, a));
        const els = targets.map((a, i) => ({ page: a.page, name: pls[i]?.name, src: pls[i]?.src || null, moved: pls[i]?.moved ? `was ${pls[i].was}` : null, stale: !!pls[i]?.stale, repeat: repeatWords(pls[i]) || null, data: pls[i]?.data || null, code: elementCode(R, pls[i], a, op.props) }));
        const who = els.length === 1 ? `${els[0].name}${els[0].repeat ? `, ${els[0].repeat}` : ""}` : `${els.length} elements (${[...new Set(els.map((e) => e.name))].slice(0, 3).join(", ")})`;
        items.push({ ...base, group: "elements", title: `${who}: ${propsWords(op.props).join("; ")}`, moved: els.length === 1 ? els[0].moved : null, stale: els.length === 1 && els[0].stale, where: els[0]?.src ? `${srcOf(els[0].src).file}:${srcOf(els[0].src).line}` : null, elements: els, props: op.props, code: els.map((e) => e.code).filter((v, i, a) => a.indexOf(v) === i).join("\n"), notes: notes(targets), writes: "claude" });
      } else if (op.kind === "structure") {
        const page = op.target?.page ?? op.to?.parent?.page;
        const pls = { target: await placeOf(S, R, page, op.target), parent: await placeOf(S, R, page, op.to?.parent), before: await placeOf(S, R, page, op.to?.before), from: await placeOf(S, R, page, op.from) };
        const w = structureWords(op, pls);
        items.push({ ...base, group: "structure", title: w.title, where: pls.target?.src ? `${srcOf(pls.target.src).file}:${srcOf(pls.target.src).line}` : pls.parent?.src ? `${srcOf(pls.parent.src).file}:${srcOf(pls.parent.src).line}` : null, code: w.code, notes: notes([op.target, op.to?.parent, op.to?.before].filter(Boolean)), writes: "claude" });
      } else if (op.kind === "text") {
        const pl = await placeOf(S, R, op.target?.page, op.target);
        items.push({ ...base, group: "text", title: `Text of ${pl?.name || "an element"}${repeatWords(pl) ? ` (${repeatWords(pl)})` : ""} → «${short(op.text, 80)}»`, where: pl?.src ? `${srcOf(pl.src).file}:${srcOf(pl.src).line}` : null, code: pl?.data ? `The text is the item's data: change it in ${pl.data.file}${pl.data.source ? ` (written from ${pl.data.source})` : ""}, item ${pl.data.ik || pl.data.ptr}.` : `Change the text in the template${pl?.src ? ` at ${srcOf(pl.src).file}:${srcOf(pl.src).line}` : ""}.`, notes: notes([op.target]), writes: "claude" });
      } else if (op.kind === "data") {
        const w = writeCell(S, op, { read: R.read });
        items.push({ ...base, group: "data", title: `${op.ik || op.ptr || "an item"} · ${op.field}: «${short(op.from, 50)}» → «${short(op.value, 50)}»`, where: w.ok ? `${w.file} (${w.where})` : sourceOf(S, op.file).file, code: w.ok ? null : `${w.reason}: change it in ${sourceOf(S, op.file).file}${sourceOf(S, op.file).via ? ` (written into ${op.file} by ${sourceOf(S, op.file).via})` : ""}.`, writes: w.ok ? "studio" : "claude" });
      } else items.push({ ...base, group: "structure", title: `${op.kind}: ${op.label || op.id}`, code: "An op the studio does not know: read it in the prototype.", writes: "claude" });
    } catch (e) { items.push({ ...base, group: isToken(op) ? "tokens" : "elements", title: `${op.label || op.id}: ${e.message}`, error: e.message }); }
  }
  for (const d of deps.options || []) {
    const sec = d.section ? await placeOf(S, R, d.page, d.section) : null;
    items.push({ id: d.id, label: d.name || d.id, group: "options", title: `Option «${d.name || d.id}» of /${d.page || ""}${sec ? `, the section ${sec.name}` : ""}: the original becomes it`, where: sec?.src ? `${srcOf(sec.src).file}:${srcOf(sec.src).line}` : null, files: d.files || [], needs: d.needs || [], code: `Make the original's code${sec?.src ? ` (the section written at ${srcOf(sec.src).file}:${srcOf(sec.src).line})` : ""} write what the option shows (${(d.files || []).join(", ") || "its files"}); its styles go into the site's stylesheets on tokens.${d.needs?.length ? ` It needs a change to shared code: ${d.needs.join("; ")}.` : ""}`, writes: "claude" });
  }
  const groups = GROUPS.map(([id, title, about]) => ({ id, title, about, items: items.filter((i) => i.group === id) })).filter((g) => g.items.length);
  return { items, groups, text: planText(groups) };
}

/** the plan as Markdown, «a list I can read» */
export function planText(groups) {
  if (!groups.length) return "Nothing to make real: the prototype is empty.\n";
  return groups.map((g) => `## ${g.title}${g.about ? ` (${g.about})` : ""}\n\n` + g.items.map((i) => {
    const head = `- ${i.title}${i.where ? ` — ${i.where}` : ""}${i.moved ? ` (moved; ${i.moved})` : ""}${i.stale ? " (its place could not be confirmed in today's source)" : ""} [${i.id}]`;
    const sub = [
      ...(i.edits || []).map((e) => `${e.file} \`${e.path}\`: ${JSON.stringify(e.from)} → ${JSON.stringify(e.to)}`),
      ...(i.elements && i.elements.length > 1 ? i.elements.map((e) => `${e.name}${e.repeat ? `, ${e.repeat}` : ""}${e.src ? ` — ${e.src}` : ""}`) : []),
      ...(i.code ? [`Clean code: ${i.code.replace(/\n/g, " ")}`] : []),
      ...(i.notes || []), ...(i.error ? [`Cannot: ${i.error}`] : []),
    ];
    return head + sub.map((s) => `\n  - ${s}`).join("");
  }).join("\n")).join("\n\n") + "\n";
}

// ── writing tokens ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The token ops written into the site's own files and built, as the tokens check applied them on its copy
 * (tokens.mjs applyTokenOps: only the values' characters change).
 *   in the server: { store, commit, changed } — ctx.commit writes, builds, puts every file back on a refusal and
 *     journals the step; the prototype's file goes into the same step, so one undo takes the tokens back into the
 *     prototype; `changed()` tells the pages (ctx.protoChanged)
 *   elsewhere: { store, runTokens } — written here, built, put back on a refusal; the ops leave through the store
 * → { ok, written: [{ file, path, from, to }], removed: [ids], message?, label }
 */
export async function writeTokens(S, ops, deps = {}) {
  const tok = (ops || []).filter(isToken);
  if (!tok.length) return { ok: true, written: [], removed: [] };
  const rd = deps.read || ((f) => readFileSync(resolve(S.root, f), "utf8"));
  const before = { scale: rd(S.scale), colours: S.colours ? rd(S.colours) : null };
  const after = applyTokenOps({ ...before, read: rd }, tok, S);
  if (after.error) return { ok: false, message: after.error, written: [], removed: [] };
  // what changed, value by value, for the answer (the plan's words, from the files as they were)
  const R = { read: rd, json: (f) => JSON.parse(rd(f)) };
  const edits = [];
  for (const op of tok) {
    let list = []; try { list = await tokenEdits(S, op, R); } catch {}
    for (const e of list) { const same = edits.find((x) => x.file === e.file && x.path.join(".") === e.path.join(".")); if (same) same.to = e.to; else edits.push({ ...e }); }
  }
  const ids = tok.map((o) => o.id);
  const label = `Make real: ${tok.map((o) => o.label || o.token?.name || o.id).join(", ")}`.slice(0, 120);
  const changes = [{ file: S.scale, text: after.scale }, ...(S.colours ? [{ file: S.colours, text: after.colours }] : [])].filter((c) => c.text !== before[c.file === S.scale ? "scale" : "colours"]);
  // the rest of the system (value and step ops: studio/tokens/system.mjs), each file as it was kept for a refusal
  const was = {};
  for (const [file, text] of Object.entries(after.files || {})) { was[file] = rd(file); if (text !== was[file]) changes.push({ file, text }); }
  let r, viaStore = true;
  if (deps.commit) {
    if (deps.store?.file && deps.store.read) {
      const p = deps.store.read();
      changes.push({ file: deps.store.file, text: format({ version: p.version || 1, ops: p.ops.filter((o) => !ids.includes(o.id)) }) });
      viaStore = false;
    }
    r = await deps.commit(changes, label);
  } else {
    const wr = deps.write || ((f, t) => writeFileSync(resolve(S.root, f), t));
    for (const c of changes) wr(c.file, c.text);
    r = deps.runTokens ? await deps.runTokens() : { ok: true };
    if (!r.ok) { wr(S.scale, before.scale); if (S.colours) wr(S.colours, before.colours); for (const [f, t] of Object.entries(was)) wr(f, t); }
  }
  if (!r.ok) return { ok: false, message: r.message || "the tokens build refused it", written: [], removed: [], ms: r.ms };
  if (viaStore && deps.store) await deps.store.remove(ids, label);
  deps.changed?.();
  // the build's value-only changes of the stylesheets (server.mjs commit): the server keeps Vite's update from the
  // studio's frames, so the page sets them in each frame itself, as the dock does after an edit
  return { ok: true, written: edits.filter((e) => e.from !== e.to).map((e) => ({ file: e.file, path: e.path.join("."), from: e.from, to: e.to })), removed: ids, ms: r.ms, label, patches: r.patches || [], hmr: !!r.hmr };
}

// ── what the browser measures ────────────────────────────────────────────────────────────────────────────────────

/** the probes of a set of ops on one page: what to read on which element (CSS longhands as the browser computes) */
export function probesOf(ops, page) {
  const out = [];
  for (const op of ops) {
    // an element's style in a state (op.state, §18): the page at rest shows the same with or without it, so a
    // measured «equal» would pass it with no code written: said instead, as a component rule's state is
    if (isElementStyle(op)) for (const a of op.targets || []) { if ((a.page ?? "") === page) out.push({ op: op.id, kind: "style", anchor: a, props: Object.keys(op.props || {}), ...(op.state ? { cannot: `a style in the state «${op.state}»: a browser check cannot put the page in it (look with \`site-kit studio shoot --comment\`)` } : {}) }); }
    else if (isComponent(op)) {
      const sel = String(op.rule?.selector || "");
      const state = /:(hover|focus|focus-visible|focus-within|active|visited|checked|target)\b|::/.test(sel);
      out.push({ op: op.id, kind: "component", selector: sel, props: Object.keys(op.props || {}), cannot: state ? `\`${sel}\` names a state or a pseudo-element: a browser check cannot put the page in it` : op.rule?.at?.length ? null : null });
    } else if (op.kind === "text" && (op.target?.page ?? "") === page) out.push({ op: op.id, kind: "text", anchor: op.target });
    else if (op.kind === "structure") {
      const p = op.target?.page ?? op.to?.parent?.page;
      if ((p ?? "") !== page) continue;
      // the containers whose children change: where it comes from, and where it goes
      if (op.target && op.op !== "insert") out.push({ op: op.id, kind: "structure", parentOf: op.target });
      if (op.to?.parent) out.push({ op: op.id, kind: "structure", parent: op.to.parent });
    }
  }
  return out;
}

/** the pages an op touches: its targets' pages; for a component, `componentPages` (the board's) */
export function pagesOf(ops, componentPages = []) {
  const set = new Set();
  for (const op of ops) {
    if (isComponent(op)) componentPages.forEach((p) => set.add(p));
    for (const a of [...(op.targets || []), op.target, op.to?.parent].filter(Boolean)) set.add(a.page ?? "");
  }
  return [...set];
}

/** runs in the page (Playwright serialises it: nothing from outside). Reads every probe; marks found elements with
 *  data-sk-real="<probe>" for pictures. */
export function snapshotInPage({ probes, page }) {
  const A = window.__skRealAnchor;
  const LONG = {
    padding: ["padding-top", "padding-right", "padding-bottom", "padding-left"], margin: ["margin-top", "margin-right", "margin-bottom", "margin-left"],
    gap: ["row-gap", "column-gap"], inset: ["top", "right", "bottom", "left"], "border-radius": ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"],
    border: ["border-top-width", "border-top-style", "border-top-color", "border-right-width", "border-bottom-width", "border-left-width"], "border-width": ["border-top-width", "border-right-width", "border-bottom-width", "border-left-width"],
    "border-color": ["border-top-color", "border-right-color", "border-bottom-color", "border-left-color"], background: ["background-color", "background-image"],
    font: ["font-size", "font-weight", "font-family", "line-height", "font-style"], "text-decoration": ["text-decoration-line", "text-decoration-color", "text-decoration-style"],
  };
  const val = (el, prop) => { const cs = getComputedStyle(el); let v = cs.getPropertyValue(prop).trim(); if (LONG[prop]) v = LONG[prop].map((p) => cs.getPropertyValue(p).trim()).join(" "); return v; };
  const sig = (el) => el.tagName.toLowerCase() + [...el.classList].filter((c) => !c.startsWith("sk-")).map((c) => "." + c).join("");
  const applied = (() => { try { const a = window.__skProto?.applied?.(); return Array.isArray(a) ? new Set(a.filter((x) => typeof x === "string" || x.ok).map((x) => (typeof x === "string" ? x : x.id))) : null; } catch { return null; } })();
  const find = (a) => { try { return a && A ? A.find(document, a) : null; } catch { return null; } };
  return probes.map((p, i) => {
    if (p.cannot) return { cannot: p.cannot };
    if (p.kind === "tree") {
      // an option made real: the section (or the page's main) as elements, their own text and how they are laid out
      const root = p.anchor ? find(p.anchor) : document.querySelector("main") || document.body;
      if (!root) return { found: false };
      const PROPS = ["display", "flex-direction", "grid-template-columns", "font-size", "font-weight", "text-transform", "letter-spacing", "color", "background-color", "padding-top", "padding-right", "padding-bottom", "padding-left", "row-gap", "column-gap", "border-top-width"];
      const nodes = [];
      const walk = (el) => {
        if (nodes.length >= 400) return;
        const tag = el.tagName.toLowerCase();
        if (/^(script|style|template|noscript)$/.test(tag)) return;
        const cs = getComputedStyle(el);
        const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ").replace(/\s+/g, " ").trim();
        nodes.push({ sig: sig(el), text: own.slice(0, 80), values: Object.fromEntries(PROPS.map((pr) => [pr, cs.getPropertyValue(pr).trim()])) });
        if (tag !== "svg") for (const c of el.children) walk(c);
      };
      walk(root);
      return { found: true, nodes, capped: nodes.length >= 400 };
    }
    if (p.kind === "component") {
      let els = []; try { els = [...document.querySelectorAll(p.selector)].slice(0, 6); } catch {}
      // its first instance on screen is the one pictured (a request's pictures show a component too, not only elements)
      const vis = els.find((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
      if (vis) vis.setAttribute("data-sk-real", String(i));
      return { found: els.length, shown: !!vis, values: els.map((el) => Object.fromEntries(p.props.map((pr) => [pr, val(el, pr)]))) };
    }
    if (p.kind === "structure") {
      const t = p.parentOf ? find(p.parentOf) : null;
      const parent = p.parent ? find(p.parent) : t ? t.parentElement : null;
      return { found: !!parent, children: parent ? [...parent.children].map(sig) : null, parentAnchor: p.parentOf && parent && A?.anchorOf ? A.anchorOf(parent, page) : null, applied: applied ? applied.has(p.op) : null };
    }
    const el = find(p.anchor);
    if (!el) return { found: false };
    el.setAttribute("data-sk-real", String(i));
    const r = el.getBoundingClientRect();
    if (p.kind === "text") return { found: true, text: el.textContent.replace(/\s+/g, " ").trim(), shown: r.width > 0 && r.height > 0, applied: applied ? applied.has(p.op) : null };
    return { found: true, shown: r.width > 0 && r.height > 0, values: Object.fromEntries(p.props.map((pr) => [pr, val(el, pr)])), applied: el.matches(`[data-sk-s~="${p.op}"]`) || (applied ? applied.has(p.op) : false) };
  });
}

/** anchor.js as a classic script for the page (it is a plain module with no imports): window.__skRealAnchor */
export function anchorScript(source) {
  if (/^\s*import\s/m.test(source)) throw new Error("studio/anchor.js imports other modules: it cannot be put into a page as one script");
  const body = source.replace(/^export\s+default\s+/gm, "").replace(/^export\s+(?=(async\s+)?(function|const|let|var|class)\b)/gm, "").replace(/^export\s*\{[^}]*\};?\s*$/gm, "");
  return `(() => { if (window.__skRealAnchor) return; ${body}\n;window.__skRealAnchor = { find: typeof find === "function" ? find : null, findAll: typeof findAll === "function" ? findAll : null, anchorOf: typeof anchorOf === "function" ? anchorOf : null }; })()`;
}

/** the screens a check reads: the smallest, the largest, and the board's screens nearest 768 and 1440 (a phone, a
 *  tablet, a laptop, a wide screen: every container step), unless `sizes` says otherwise */
export function checkSizes(S, sizes) {
  const all = S.sizes || [];
  if (sizes === "all") return all;
  if (Array.isArray(sizes) && sizes.length) return sizes;
  if (all.length <= 4) return all;
  const byW = [...all].sort((a, b) => a.w - b.w);
  const near = (w) => byW.reduce((b, z) => (Math.abs(z.w - w) < Math.abs(b.w - w) ? z : b), byW[0]);
  const out = [];
  for (const z of [byW[0], near(768), near(1440), byW.at(-1)]) if (!out.includes(z)) out.push(z);
  return out;
}

/** a snapshot function on the shooter's browser: (page, size, probes, { skip }) → results (null: no browser) */
export function shooterSnap(S, shooter, { anchorSource, shots, clock = null } = {}) {
  let script = null;
  return async (page, z, probes, { skip = null, picture = null, off = false } = {}) => {
    if (!shooter?.withPage) return null;
    if (!script) {
      const src = anchorSource ?? (() => { try { return readFileSync(new URL("../anchor.js", import.meta.url), "utf8"); } catch { return null; } })();
      if (!src) throw new Error("studio/anchor.js is not here: the elements cannot be found in the page");
      script = anchorScript(src);
    }
    const path = page.startsWith("draft:") ? `${S.route.replace(/^\//, "")}draft/${page.slice(6)}/` : page;
    return shooter.withPage(path, z.w, z.h, async (pg) => {
      await pg.waitForFunction(() => !!window.__skProto, null, { timeout: 4000 }).catch(() => {});
      await pg.waitForTimeout(150);
      await pg.evaluate(script);
      const res = await pg.evaluate(snapshotInPage, { probes, page });
      if (picture && shots) {
        for (let i = 0; i < probes.length; i++) {
          if (!res[i]?.found || !res[i].shown) continue;
          const el = await pg.$(`[data-sk-real="${i}"]`);
          if (!el) continue;
          const name = picture(i);
          if (!name || existsSync(join(shots, name))) continue;
          await el.scrollIntoViewIfNeeded().catch(() => {});
          const png = await el.screenshot({ type: "png" }).catch(() => null);
          if (png) { mkdirSync(shots, { recursive: true }); writeFileSync(join(shots, name), png); }
        }
      }
      return res;
    }, { query: off ? "sk-proto=0" : skip && skip.length ? `sk-proto-skip=${skip.join(",")}` : "", dpr: 1, clock });
  };
}

// ── the request for Claude ───────────────────────────────────────────────────────────────────────────────────────

const RULES = [
  "Write the code as it would be written by hand: the site's own templates, stylesheets and data, never generated files (the pages) and never the prototype.",
  "Sizes and colours come only from the site's tokens (its scale and colours, as `var(--…)`); a value off the system is a decision to record, not a literal.",
  "A change to one element is local: a modifier class (BEM, `block__element--modifier`) at the place in the template that writes it, or a field in that item's data that the template turns into a modifier. Never an inline style, never `!important`, never a selector by order.",
  "A change to a component is its rule: the declaration where the rule is written, next to its states and steps.",
  "Structure is markup: change the template (or the data list it maps), not a script.",
];

/**
 * The request for Claude: the ops that are not tokens (and kept options), as a folder and a comment.
 * deps: { store, comments, snap, componentPages, sizes, plan, now, log }
 * → { ok, id, dir, comment, ops, pictures, expect }
 */
export async function request(S, ops, deps = {}) {
  const rest = (ops || []).filter((o) => !isToken(o));
  const options = deps.options || [];
  if (!rest.length && !options.length) return { ok: true, id: null, ops: [], note: "nothing for Claude: only tokens" };
  const now = deps.now || new Date();
  let id = `make-real-${stampOf(now)}`;
  for (let n = 2; existsSync(resolve(S.root, S.requests, id)); n++) id = `make-real-${stampOf(now)}-${n}`;
  const rel = `${S.requests}/${id}`, dir = resolve(S.root, rel), shots = join(dir, "shots");
  mkdirSync(dir, { recursive: true });
  // the folder is whole or not there: a throw on the way (the plan, a picture, the comment, a file) takes it away, and
  // the comment made for it, before it is passed on
  const comments = deps.comments || commentsStore(S);
  let made = null;
  try { return await requestIn({ S, deps, rest, options, now, id, rel, dir, shots, comments, made: (c) => { made = c; } }); }
  catch (e) {
    rmSync(dir, { recursive: true, force: true });
    if (made) try { const f = comments.fileOf?.(made.id); if (f) rmSync(resolve(S.root, f), { force: true }); } catch {}
    throw e;
  }
}

async function requestIn({ S, deps, rest, options, now, id, rel, dir, shots, comments, made }) {
  const P = deps.plan || await plan(S, rest, { ...deps, options });
  const ids = rest.map((o) => o.id);

  // what the browser sees now, before the code: each page at the check's screens, without the ops (the code as it is)
  // and with the whole prototype (what the code must become). The check compares Claude's code with this.
  const sizes = checkSizes(S, deps.sizes);
  const pages = pagesOf(rest, deps.componentPages || []);
  const expect = { sizes: sizes.map((z) => ({ w: z.w, h: z.h })), pages: {} };
  const pictures = [];
  let measured = false, why = null;
  // one fixed clock for every load of the request and of its check (a countdown, a date read the same)
  const clock = now.getTime();
  const snap = deps.snap || shooterSnap(S, deps.shooter, { shots, clock });
  for (const page of pages) {
    const probes = probesOf(rest, page);
    if (!probes.length) continue;
    const per = {};
    try {
      await Promise.all(sizes.map(async (z, zi) => {
        // pictures at the smallest and the largest screen: each element or component instance now (the code as it
        // is) and with the prototype, so Claude sees the change, not only its result
        const edge = zi === 0 || zi === sizes.length - 1;
        const slug = (page || "home").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home";
        const named = (list, tail) => (edge ? (i) => (list[i].anchor || list[i].kind === "component" ? `${slug}--${list[i].op}-${i}--${z.w}x${z.h}${tail}.png` : null) : null);
        const before = await snap(page, z, probes, { skip: ids, picture: named(probes, "--now") });
        if (!before) return;
        // a deleted or moved element's container is found in the code as it is, and named for the next loads
        const probes2 = probes.map((p, i) => (p.parentOf && before[i]?.parentAnchor ? { ...p, parent: before[i].parentAnchor, parentOf: null, from: p.parentOf } : p));
        const pic = named(probes2, "");
        const after = await snap(page, z, probes2, { picture: pic });
        if (!after) return;
        per[`${z.w}x${z.h}`] = { probes: probes2, before, after };
        measured = true;
      }));
    } catch (e) { why = e.message; deps.log?.(`make it real: ${page || "/"}: ${e.message}`); }
    // a page where nothing was found at any screen (a component with no instance there) costs the check loads for nothing
    const any = Object.values(per).some((x) => x.after.some((r, i) => (x.probes[i].kind === "component" ? r?.found > 0 : r?.found !== false)) || x.before.some((r, i) => (x.probes[i].kind === "component" ? r?.found > 0 : r?.found !== false)));
    if (Object.keys(per).length && any) expect.pages[page] = per;
  }
  // each kept option as Tim sees it now: the check compares the code with this, not with the option drawn later over
  // rules the code has changed since
  const optionTrees = {};
  for (const d of options) {
    const probe = [{ op: d.id, kind: "tree", anchor: d.section || null }];
    try {
      await Promise.all(sizes.map(async (z) => {
        const t = await snap(`draft:${d.id}`, z, probe, {});
        if (t?.[0]?.found) (optionTrees[d.id] ||= {})[`${z.w}x${z.h}`] = t[0];
      }));
    } catch (e) { deps.log?.(`make it real: option ${d.id}: ${e.message}`); }
  }
  if (existsSync(shots)) for (const f of readdirSync(shots).sort()) pictures.push(`shots/${f}`);
  if (!measured && !why && !rest.length) why = "nothing to measure before the code: an option is compared with the code element by element at the check";
  if (!measured && !why) why = deps.shooter?.why?.() || (deps.snap || deps.shooter ? "the pages could not be loaded" : "no browser was given");

  const first = rest.find((o) => o.targets?.length || o.target) || null;
  const anchor = first ? (first.targets?.[0] || first.target) : null;
  const instructions0 = `Make these real (${plural(ids.length + options.length, "change", "changes")}): ${P.items.filter((i) => i.writes === "claude").map((i) => i.title).join("; ")}. Read ${rel}/request.md, write them in the site's code as it would be written by hand, then run \`site-kit ${S.slug} real check <this comment's id>\` (request.md names it).`;
  const instructions = instructions0.length > 4000 ? instructions0.slice(0, 3990) + "… (request.md lists them all)" : instructions0;
  // made before the folder's files: the comments store then adds no «Answering» part of its own to request.md (a
  // make-real comment is marked done by the check, not by hand)
  const c = comments.create({
    page: anchor?.page ?? pages[0] ?? "", anchor, point: null, frame: sizes[0] ? { w: sizes[0].w, h: sizes[0].h } : null,
    text: instructions, by: "Tim", forClaude: true, kind: "make-real", request: rel, ops: ids.length ? ids : undefined,
  });
  made(c);

  const req = {
    id, created: now.toISOString(), status: "open", kind: "make-real", site: S.site, comment: c.id,
    note: instructions, ops: ids, options: options.map((d) => ({ id: d.id, page: d.page, section: d.section || null, files: d.files, needs: d.needs || [] })),
    prototype: rest, plan: P.items, rules: RULES, guides: ["CLAUDE.md", "AGENTS.md"].filter((f) => existsSync(resolve(S.root, f))),
    expect: measured ? expect : null, measuredWhy: measured ? null : why, pictures, clock,
    optionTrees: Object.keys(optionTrees).length ? { sizes: sizes.map((z) => ({ w: z.w, h: z.h })), trees: optionTrees } : null,
    check: `npx site-kit ${S.slug} real check ${c.id}`,
  };
  writeFileSync(join(dir, "request.json"), JSON.stringify(req, null, 2) + "\n");
  writeFileSync(join(dir, "request.md"), requestMd(S, req, P, rel));
  return { ok: true, id, dir: rel, comment: c.id, ops: ids, options: options.map((d) => d.id), pictures: pictures.length, expect: measured, why: measured ? null : why };
}

function valuesMd(req, op) {
  const out = [];
  for (const [page, per] of Object.entries(req.expect?.pages || {})) {
    for (const [size, m] of Object.entries(per).sort((a, b) => parseInt(a[0]) - parseInt(b[0]))) {
      m.probes.forEach((p, i) => {
        if (p.op !== op.id) return;
        const b = m.before[i], a = m.after[i];
        if (p.kind === "structure") { if (b?.children && a?.children) out.push(`/${page} ${size}: children of the container ${b.children.join(" ")} → ${a.children.join(" ")}`); return; }
        if (p.kind === "text") { out.push(`/${page} ${size}: «${short(b?.text, 40)}» → «${short(a?.text, 40)}»`); return; }
        const bv = p.kind === "component" ? b?.values?.[0] : b?.values, av = p.kind === "component" ? a?.values?.[0] : a?.values;
        if (!bv || !av) { out.push(`/${page} ${size}: ${a?.cannot || (p.kind === "component" ? "no instance on this page" : "not found on the page")}`); return; }
        out.push(`/${page} ${size}: ${Object.keys(av).map((k) => `${k} ${bv[k]} → **${av[k]}**`).join(", ")}${p.kind === "component" ? ` (${plural(a.found, "instance", "instances")})` : ""}`);
      });
    }
  }
  return out;
}

function requestMd(S, req, P, rel) {
  const claude = P.items.filter((i) => i.writes === "claude");
  const byOp = new Map(req.prototype.map((o) => [o.id, o]));
  const sections = claude.map((i) => {
    const op = byOp.get(i.id);
    const vals = op ? valuesMd(req, op) : [];
    const pics = req.pictures.filter((p) => p.includes(`--${i.id}-`));
    return `### ${i.title} [${i.id}]

${i.where ? `- Where: ${i.where}${i.moved ? ` (moved; ${i.moved})` : ""}\n` : ""}${(i.elements || []).map((e) => `- Element: ${e.name}${e.repeat ? `, ${e.repeat}` : ""} on /${e.page || ""} — written at ${e.src || "an unknown place"}${e.stale ? " (not confirmed in today's source)" : ""}\n`).join("")}${(i.changes || []).map((c) => `- \`${c.prop}\`: ${c.from ?? "(not set in this rule)"} → \`${c.to}\`${c.token ? ` (the token ${c.token})` : ""}${c.off ? " — off the system" : ""}\n`).join("")}${i.files?.length ? `- Files: ${i.files.join(", ")}\n` : ""}${i.code ? `- Clean code: ${i.code.replace(/\n/g, " ")}\n` : ""}${(i.notes || []).map((n) => `- Note: ${n}\n`).join("")}${vals.length ? `- In the browser (now → with the prototype):\n${vals.map((v) => `  - ${v}`).join("\n")}\n` : ""}${pics.length ? `- Pictures (now → with the prototype): ${pics.map((p) => `[${p.split("/").pop()}](${p})`).join(" · ")}\n` : ""}${op ? `- The op: \`${JSON.stringify(op).slice(0, 600)}\`\n` : ""}`;
  }).join("\n");
  return `# Make it real: ${req.id}

${req.note}

The comment for Claude: \`${S.comments}/${req.comment}.json\` (kind make-real). Answer in its thread with
\`site-kit ${S.slug} reply ${req.comment} "<text>"\` when something is unclear; never edit the prototype by hand.

## What will change

${planText(P.groups)}
## Each change

${sections || "Only kept options: see «What will change».\n"}
## How the code should be

${req.rules.map((r) => `- ${r}`).join("\n")}
${req.guides.length ? `- The site's own rules win: ${req.guides.map((g) => `\`${g}\``).join(" and ")}. Run its checks before you finish.\n` : ""}
## Checking it

\`\`\`bash
${req.check}
\`\`\`

The studio loads each page an op touches at ${req.expect ? req.expect.sizes.map((z) => `${z.w}×${z.h}`).join(", ") : "the board's screens"} from the dev
server twice, with the whole prototype and without these ops (\`?sk-proto-skip=${req.ops.join(",")}\`), and compares
the values the ops set on every element they touch${req.expect ? " (and, for structure, the container's children with what the prototype showed when this request was made)" : ""}.
All equal: the ops leave the prototype and the comment is done. Otherwise the thread says what differs, element by
element. ${req.expect ? "" : `The values were not measured when the request was made (${req.measuredWhy}): the check compares the two loads only.`}
`;
}

// ── the check ────────────────────────────────────────────────────────────────────────────────────────────────────

const sameAnchor = (a, b) => a && b && (a.page ?? "") === (b.page ?? "") && a.k === b.k && (a.n || 0) === (b.n || 0) && (a.p || null) === (b.p || null) && JSON.stringify((a.items || []).map((x) => x.ik || x.ptr)) === JSON.stringify((b.items || []).map((x) => x.ik || x.ptr));

/** ops left in the prototype that set the same property on the same element (or rule) as a picked one: while they
 *  stay, the page shows their value whatever the code says, so the picked op cannot be checked */
export function masks(picked, others) {
  const out = [];
  for (const op of picked) {
    for (const o of others) {
      if (o.kind !== "style" || op.kind !== "style" || isToken(o) || isToken(op)) continue;
      const props = Object.keys(op.props || {}).filter((p) => p in (o.props || {}));
      if (!props.length) continue;
      const hit = isComponent(op) ? isComponent(o) && normSelector(o.rule?.selector || "") === normSelector(op.rule?.selector || "")
        : isElementStyle(o) && (o.targets || []).some((a) => (op.targets || []).some((b) => sameAnchor(a, b)));
      if (hit) out.push({ op: op.id, by: o.id, props });
    }
  }
  return out;
}

/** Pure: the code's children (tag + classes, as snapshotInPage's sig writes them) are the prototype's: the same count,
 *  in the same order, each the same tag with every class the prototype showed. The code may add BEM modifier classes
 *  (`x--lavender`): the request's rules ask for one where the prototype styled the element through data-sk-s. Any other
 *  class added, a class dropped, another tag, a child more or less, or another order still differs. */
export function sameChildren(code, proto) {
  if (!Array.isArray(code) || !Array.isArray(proto) || code.length !== proto.length) return false;
  const split = (sig) => { const [tag, ...cls] = String(sig).split("."); return { tag, cls: new Set(cls.filter(Boolean)) }; };
  return proto.every((w, i) => {
    const a = split(code[i]), b = split(w);
    if (a.tag !== b.tag) return false;
    for (const c of b.cls) if (!a.cls.has(c)) return false;
    for (const c of a.cls) if (!b.cls.has(c) && !c.includes("--")) return false;
    return true;
  });
}

/**
 * Pure: what differs. `m` is what the request measured on a page at a screen ({ probes, before, after }) or null;
 * `skip` and `full` are this check's two loads of the same probes. → { diffs: [{ op, kind, what, why }], reached: [op] }
 * An op «reached» a probe when the prototype visibly changed it (measured at the request), or, unmeasured, when the
 * applier says it applied it. A probe it did not reach here (a rule inside a container step at another screen, a page
 * without the component, a duplicate's source container) is neither a pass nor a failure: the check asks every op to
 * have reached at least one probe somewhere, so two loads that agree because nothing applied never pass.
 */
export function compare(probes, m, skip, full) {
  const diffs = [], reached = new Set();
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  probes.forEach((p, i) => {
    const s = skip?.[i], f = full?.[i], b = m?.before?.[i], a = m?.after?.[i];
    const what = p.kind === "component" ? `\`${p.selector}\`` : null;
    if (p.cannot || s?.cannot) { diffs.push({ op: p.op, kind: "cannot", what, why: p.cannot || s.cannot }); return; }
    if (p.kind === "structure") {
      // the prototype's view at the request (a duplicate applied again on code that already has it would show one more)
      const changed = m && a && b ? !eq(a.children, b.children) : f?.applied === true;
      const want = m && a ? a.children : f?.children;
      if (changed) reached.add(p.op);
      if (!s?.found) { if (changed || !m) diffs.push({ op: p.op, kind: "missing", why: "the container was not found on the page" }); return; }
      if (want && !sameChildren(s.children, want)) diffs.push({ op: p.op, kind: "differs", why: `the container's children are ${s.children.join(" ") || "(none)"}; the prototype shows ${want.join(" ") || "(none)"}` });
      return;
    }
    if (p.kind === "component") {
      if (!s?.found && !f?.found) return;                                   // no instance on this page
      if (m && a && b && !eq(a.values, b.values)) reached.add(p.op);
      if (!s?.found) { diffs.push({ op: p.op, kind: "missing", what, why: "no element on the page matches the rule without the prototype" }); return; }
      // one line per property and value, however many instances share it
      const by = new Map();
      (s.values || []).forEach((v, k) => { for (const prop of p.props) { const w = f?.values?.[k]?.[prop]; if (w === undefined || v[prop] === w) continue; const key = `${prop}\u0000${v[prop]}\u0000${w}`; if (!by.has(key)) by.set(key, { prop, is: v[prop], want: w, n: 0 }); by.get(key).n++; } });
      for (const d of by.values()) diffs.push({ op: p.op, kind: "differs", what: `${what} (${d.n} of ${s.values.length} instance${s.values.length === 1 ? "" : "s"})`, why: `${d.prop} is ${d.is}; the prototype shows ${d.want}` });
      return;
    }
    const name = nameOf(p.anchor);
    if (!s?.found) { diffs.push({ op: p.op, kind: "missing", what: name, why: `not found on the page without the prototype${p.anchor?.src ? ` (it was written at ${p.anchor.src})` : ""}: did its markup change so the studio cannot tell it is the same element?` }); return; }
    if (!f?.found) { diffs.push({ op: p.op, kind: "missing", what: name, why: "not found on the page with the prototype" }); return; }
    if (p.kind === "text") {
      if (m && a && b ? a.text !== b.text : f.applied === true) reached.add(p.op);
      const want = m && a ? a.text : f.text;
      if (s.text !== want) diffs.push({ op: p.op, kind: "differs", what: name, why: `the text is «${short(s.text, 60)}»; the prototype shows «${short(want, 60)}»` });
      return;
    }
    if (m && a && b ? !eq(a.values, b.values) || a.applied : f.applied) reached.add(p.op);
    for (const prop of p.props) if (s.values?.[prop] !== f.values?.[prop]) diffs.push({ op: p.op, kind: "differs", what: name, why: `${prop} is ${s.values?.[prop] || "(none)"}; the prototype shows ${f.values?.[prop] || "(none)"}` });
  });
  return { diffs, reached: [...reached] };
}

const tagOf = (sig) => String(sig || "").split(".")[0];

/** Pure: an option's tree (the draft) against the page's own (the code): the first differences, element by element,
 *  matched by place and tag (not by class names), compared by text and computed values */
export function compareTree(code, option, max = 12) {
  const out = [];
  if (!code?.found) return [{ kind: "missing", why: "the section was not found in the page's code" }];
  if (!option?.found) return [{ kind: "missing", why: "the section was not found in the option's page" }];
  const a = code.nodes, b = option.nodes;
  for (let i = 0; i < Math.max(a.length, b.length) && out.length < max; i++) {
    const x = a[i], y = b[i];
    if (!x || !y) { out.push({ kind: "differs", why: `the code has ${a.length} elements, the option ${b.length}${y ? `; the option goes on with ${y.sig}` : `; the code goes on with ${x.sig}`}` }); break; }
    // matched by place and tag: the code names its classes as the site would (block__element), not as the option did
    if (tagOf(x.sig) !== tagOf(y.sig)) { out.push({ kind: "differs", what: `element ${i + 1}`, why: `${x.sig} in the code, ${y.sig} in the option` }); break; }   // the rest would only repeat it
    if (x.text !== y.text) out.push({ kind: "differs", what: `${y.sig} (element ${i + 1})`, why: `its text is «${short(x.text, 40)}»; the option says «${short(y.text, 40)}»` });
    for (const k of Object.keys(y.values)) if (x.values[k] !== y.values[k]) out.push({ kind: "differs", what: `${y.sig} (element ${i + 1})`, why: `${k} is ${x.values[k] || "(none)"}; the option shows ${y.values[k] || "(none)"}` });
  }
  return out.slice(0, max);
}

/**
 * Checks Claude's code for a make-real comment. deps: { store, comments, drafts, snap | shooter, componentPages, sizes }
 * → { ok, checked: [{ page, size }], diffs: [{ page, size, op, kind, what, why }], removed, discarded, comment }
 */
export async function check(S, commentId, deps = {}) {
  const comments = deps.comments || commentsStore(S);
  let c;
  try { c = comments.get(commentId); } catch (e) { return { ok: false, error: e.message }; }
  if (!c) return { ok: false, error: `no comment ${commentId} in ${S.comments}` };
  if (c.kind !== "make-real") return { ok: false, error: `${commentId} is not a make-real comment` };
  let req = null;
  if (c.request) try { req = JSON.parse(readFileSync(resolve(S.root, c.request, "request.json"), "utf8")); } catch {}
  // the ops the request measured (a reply with --ops adds ids to the comment that were never measured)
  const ids = req?.ops || c.ops || [];
  const all = deps.store ? (await deps.store.read()).ops || [] : [];
  const picked = all.filter((o) => ids.includes(o.id));
  const gone = ids.filter((id) => !picked.some((o) => o.id === id));
  const others = all.filter((o) => !ids.includes(o.id));
  // kept options of the request whose folder is still there (a discarded one is done with)
  const options = (req?.options || []).filter((d) => existsSync(resolve(S.root, S.prototype, "drafts", d.id)));
  if (!picked.length && !options.length) {
    const text = gone.length ? `Nothing left to check: ${gone.join(", ")} ${gone.length === 1 ? "is" : "are"} no longer in the prototype.` : "Nothing to check: the comment names no ops and no options.";
    return { ok: false, error: text, removed: [] };
  }
  const blocked = masks(picked, others);
  // the request's clock (or one for this run): the code is loaded at the time the prototype was measured
  const snap = deps.snap || shooterSnap(S, deps.shooter, { clock: req?.clock ?? Date.now() });
  const sizes = req?.expect ? req.expect.sizes : req?.optionTrees ? req.optionTrees.sizes : checkSizes(S, deps.sizes).map((z) => ({ w: z.w, h: z.h }));
  const pages = req?.expect ? Object.keys(req.expect.pages) : pagesOf(picked, deps.componentPages || []);
  const diffs = [], checked = [], covered = new Set();
  let loaded = 0, capped = false;
  const t0 = Date.now();
  const noLoad = () => deps.shooter?.why?.() || deps.shooter?.lastError?.() || "the page could not be loaded";
  if (picked.length) for (const page of pages) {
    await Promise.all(sizes.map(async (z) => {
      const size = `${z.w}x${z.h}`;
      const m = req?.expect?.pages?.[page]?.[size] || null;
      // only the picked ops' probes (a request may hold ops that were made real since)
      const probes = (m ? m.probes : probesOf(picked, page)).filter((p) => ids.includes(p.op) && picked.some((o) => o.id === p.op));
      if (!probes.length) return;
      const skip = await snap(page, z, probes, { skip: ids });
      const full = await snap(page, z, probes, {});
      if (!skip || !full) { diffs.push({ page, size, op: null, kind: "cannot", why: noLoad() }); return; }
      loaded += 2;
      const mm = m ? { before: m.before.filter((_, i) => probes.includes(m.probes[i])), after: m.after.filter((_, i) => probes.includes(m.probes[i])) } : null;
      const r = compare(probes, mm, skip, full);
      for (const d of r.diffs) diffs.push({ page, size, ...d });
      r.reached.forEach((id) => covered.add(id));
      checked.push({ page, size, probes: probes.length });
    }));
  }
  // an option made real: the page's own code (without the prototype) shows what the option's page shows
  for (const d of options) {
    const probe = [{ op: d.id, kind: "tree", anchor: d.section || null }];
    await Promise.all(sizes.map(async (z) => {
      const size = `${z.w}x${z.h}`;
      const code = await snap(d.page || "", z, probe, { off: true });
      const kept = req?.optionTrees?.trees?.[d.id]?.[size];       // as it looked when the request was made
      const opt = kept ? [kept] : await snap(`draft:${d.id}`, z, probe, {});
      if (!code || !opt) { diffs.push({ page: d.page || "", size, op: d.id, kind: "cannot", why: noLoad() }); return; }
      loaded += 2;
      for (const x of compareTree(code[0], opt[0])) diffs.push({ page: d.page || "", size, op: d.id, ...x });
      if (code[0]?.capped || opt[0]?.capped) capped = true;
      checked.push({ page: d.page || "", size, option: d.id });
    }));
  }
  // every op must have been seen to change something somewhere, or nothing says the code made it real
  if (picked.length && !diffs.some((d) => d.kind === "cannot" && !d.op)) for (const o of picked) if (!covered.has(o.id) && !diffs.some((d) => d.op === o.id)) diffs.push({ page: null, size: null, op: o.id, kind: "cannot", why: req?.expect ? "the prototype changed nothing measurable for it when the request was made, at any screen of any page: nothing to compare with" : "it was not measured when the request was made (no browser then), and nothing shows it applied" });
  for (const b of blocked) diffs.push({ page: null, size: null, op: b.op, kind: "cannot", why: `not checkable while ${b.by} stays in the prototype: it sets ${b.props.join(", ")} on the same ${isComponent(picked.find((o) => o.id === b.op)) ? "rule" : "element"}` });
  const ok = !diffs.length && checked.length > 0;
  const s = ((Date.now() - t0) / 1000).toFixed(1);
  const where = [...new Set(checked.map((x) => `/${x.page}`))].join(", ");
  const at = sizes.map((z) => `${z.w}×${z.h}`).join(", ");
  let text, discarded = [];
  if (ok) {
    const parts = [];
    if (picked.length) {
      const label = `Made real: ${picked.map((o) => o.label || o.id).join(", ")}`.slice(0, 120);
      if (deps.store) await deps.store.remove(picked.map((o) => o.id), label);
      parts.push(`${plural(picked.length, "change", "changes")} (${picked.map((o) => o.id).join(", ")}): the page with the whole prototype and the page without these ops show the same values on every element they touch${req?.expect && picked.some((o) => o.kind === "structure") ? " (structure: the same children as the prototype showed)" : ""}. They are no longer in the prototype.`);
    }
    if (options.length) {
      // the option is the original now: its folder goes (the drafts store, when the server has one)
      // past 400 elements only the first were compared: the option stays for Tim to discard after a look
      if (!capped) for (const d of options) { try { if (deps.drafts?.discard) { deps.drafts.discard(d.id); discarded.push(d.id); } } catch {} }
      parts.push(`${plural(options.length, "option", "options")} (${options.map((d) => d.id).join(", ")}): the page's own code shows what the option showed, element by element.${discarded.length === options.length ? " The option is discarded: the original is it now." : `${capped ? " Only its first 400 elements were compared." : ""} Discard ${options.length === 1 ? "it" : "them"}: site-kit ${S.slug} discard ${options.filter((d) => !discarded.includes(d.id)).map((d) => d.id).join(" ")}.`}`);
    }
    text = `Checked on ${where} at ${at} (${loaded} loads, ${s} s): ${parts.join(" ")}${gone.length ? ` Already gone before: ${gone.join(", ")}.` : ""}`;
    comments.reply(commentId, { by: "Studio", text, ops: picked.length ? picked.map((o) => o.id) : undefined });
    comments.status(commentId, "done");
  } else {
    const lines = diffs.slice(0, 40).map((d) => `- ${d.op || ""}${d.what ? ` ${d.what}` : ""}${d.page != null ? ` on /${d.page}` : ""}${d.size ? ` at ${d.size.replace("x", "×")}` : ""}: ${d.why}`);
    const n = new Set(diffs.map((d) => d.op)).size;
    text = `Not yet: ${plural(n, "change differs or cannot be checked", "changes differ or cannot be checked")} (${loaded} loads, ${s} s). The prototype is left as it is.\n${lines.join("\n")}${diffs.length > 40 ? `\n- … and ${diffs.length - 40} more` : ""}`;
    comments.reply(commentId, { by: "Studio", text });
  }
  return { ok, checked, diffs, removed: ok ? picked.map((o) => o.id) : [], discarded, gone, comment: commentId, text, ms: Date.now() - t0 };
}

/**
 * A request never outlives the ops it asks for: an open make-real comment whose ops left the prototype since (taken
 * off with ×, thrown away, a draft discarded) says so in its thread and in request.md, its request.json lists them as
 * withdrawn (the check no longer looks for them), and a request with nothing left is closed (resolved). Ops that left
 * because a check made them real are never seen here: the check marks its comment done in the same step.
 * deps: { store, comments } → { changed: [{ comment, request, withdrawn: [ids], closed }] }
 */
export async function withdraw(S, deps = {}) {
  const comments = deps.comments || commentsStore(S);
  const all = deps.store ? (await deps.store.read()).ops || [] : null;
  if (!all) return { changed: [] };
  const have = new Set(all.map((o) => o.id));
  const changed = [];
  for (const c of comments.list({ open: true })) {
    if (c.kind !== "make-real") continue;
    let req = null;
    const jf = c.request ? resolve(S.root, c.request, "request.json") : null;
    if (jf) try { req = JSON.parse(readFileSync(jf, "utf8")); } catch {}
    const ids = req?.ops || c.ops || [];
    const before = new Set(req?.withdrawn || []);
    const gone = ids.filter((id) => !have.has(id) && !before.has(id));
    if (!gone.length) continue;
    const left = ids.filter((id) => have.has(id));
    const options = (req?.options || []).filter((d) => existsSync(resolve(S.root, S.prototype, "drafts", d.id)));
    const name = (id) => { const o = (req?.prototype || []).find((x) => x.id === id); return o?.label ? `«${o.label}» [${id}]` : id; };
    const closed = !left.length && !options.length;
    const text = `${plural(gone.length, "change was", "changes were")} taken off the prototype after this request: ${gone.map(name).join(", ")}. ${closed ? "Nothing is left to make real: the request is closed. Do not write it." : `Leave ${gone.length === 1 ? "it" : "them"} out; the rest stands (${left.concat(options.map((d) => d.id)).join(", ")}).`}`;
    if (req && jf) {
      req.withdrawn = [...before, ...gone];
      req.ops = ids;                                   // kept as measured; the check skips what is not in the prototype
      writeFileSync(jf, JSON.stringify(req, null, 2) + "\n");
      const md = resolve(S.root, c.request, "request.md");
      if (existsSync(md)) try {
        const t = readFileSync(md, "utf8"), head = t.indexOf("\n\n");
        const note = `> **Withdrawn (${new Date().toISOString().slice(0, 16).replace("T", " ")}):** ${text}\n`;
        writeFileSync(md, head < 0 ? t + "\n\n" + note : t.slice(0, head + 2) + note + "\n" + t.slice(head + 2));
      } catch {}
    }
    comments.reply(c.id, { by: "Studio", text });
    if (closed) comments.status(c.id, "resolved");
    changed.push({ comment: c.id, request: c.request || null, withdrawn: gone, closed });
  }
  return { changed };
}
