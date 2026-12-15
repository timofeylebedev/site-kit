// Every component of a site, for the studio's components page: what each one is (its CSS rules, elements, modifiers
// and states), which template functions write it, and where it is used, counted on the pages the dev server serves,
// with one real instance of each kind to show (the page loads that page in a frame and finds the element by its
// anchor, CONTRACTS.md §2), never a mock.
//
//   harvest(S, { pages, pagesDir, scripts, componentFiles, parse }) → { components: [...], functions: [...], pages: [...] }
//
// A block is a class that is the subject of a rule in the component files (the rightmost compound of a selector:
// `.story--dark .btn:focus-visible` makes `btn` a block, not `story`), named the BEM way: `card`, its elements
// `card__media`, its modifiers `card--half` (and `card__media--wide`). Its rules are looked up in every stylesheet of
// the site: `own` (a component file, the block is the subject), `elsewhere` (another stylesheet styles it: a section's
// `.hero .btn`), `context` (it is only around the subject: `.card .fav` is a context rule of `card`). Its states are
// the interactive pseudo-classes (`:hover`, `:focus-visible`, `:disabled` …), the state attributes (`[aria-current=true]`,
// `[data-on]`) and `.is-*` classes found on a compound that carries one of its classes, inside `:not()` too.
//
// The instances are counted on the pages' HTML as written in development (the page writer runs with the source map, so
// every element says where it is written: data-sk, data-sk-k, data-sk-item), parsed with parse5. Elements inside a
// <template> are not on the page until a script clones them (qq's bag): they are counted apart. A block found in no page
// but in the scripts is «written by a script».
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { resolve, join, dirname, relative, sep } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { indexCss, normSelector } from "./cssindex.mjs";
import { STATE_CLASS } from "./anchor.js";

// ── selectors ──

// interactive pseudo-classes: a component's states. Structural ones (:first-child, :nth-child) and pseudo-elements are not.
const STATES = new Set(["hover", "focus", "focus-visible", "focus-within", "active", "visited", "target", "disabled", "enabled",
  "checked", "indeterminate", "open", "closed", "invalid", "valid", "user-invalid", "user-valid", "required", "optional",
  "placeholder-shown", "read-only", "read-write", "autofill", "default", "popover-open", "modal", "playing", "paused", "fullscreen"]);
// attributes that are names, not states
const NOT_STATE_ATTR = /^(class|id|style|href|src|type|name|for|lang|dir|data-sk(-\w+)?)$/;

/** a selector's compounds, split at its combinators (outside brackets and parentheses): ["a.b", ">", "c:hover"] */
export function compounds(sel) {
  const out = [];
  let depth = 0, cur = "", quote = null;
  const flush = () => { if (cur.trim()) out.push(cur.trim()); cur = ""; };
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (quote) { cur += c; if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") { quote = c; cur += c; continue; }
    if (c === "(" || c === "[") depth++;
    if (c === ")" || c === "]") depth--;
    if (depth === 0 && /[\s>+~]/.test(c)) { flush(); if (c !== " ") out.push(c); continue; }
    cur += c;
  }
  flush();
  return out.filter((x) => !/^[>+~]$/.test(x));
}

/** the parts of one compound at its top level: classes, attributes, pseudo-classes (with their argument) */
export function partsOf(compound) {
  const classes = [], attrs = [], pseudos = [];
  for (let i = 0; i < compound.length;) {
    const c = compound[i];
    if (c === ".") { const m = /^\.(-?[_a-zA-Z][\w-]*)/.exec(compound.slice(i)); if (m) { classes.push(m[1]); i += m[0].length; continue; } }
    if (c === "[") { const j = closeOf(compound, i, "[", "]"); attrs.push(compound.slice(i, j + 1)); i = j + 1; continue; }
    if (c === ":") {
      if (compound[i + 1] === ":") { const m = /^::[\w-]+/.exec(compound.slice(i)); i += m ? m[0].length : 2; if (compound[i] === "(") i = closeOf(compound, i, "(", ")") + 1; continue; }
      const m = /^:([\w-]+)/.exec(compound.slice(i));
      if (m) {
        let arg = null; i += m[0].length;
        if (compound[i] === "(") { const j = closeOf(compound, i, "(", ")"); arg = compound.slice(i + 1, j); i = j + 1; }
        pseudos.push({ name: m[1], arg }); continue;
      }
    }
    i++;
  }
  return { classes, attrs, pseudos };
}
function closeOf(s, i, open, close) {
  let depth = 0, quote = null;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === open) depth++;
    else if (c === close && --depth === 0) return j;
  }
  return s.length - 1;
}

/** a block's name from any of its classes: card__media--wide → card */
export const rootOf = (cls) => cls.split("__")[0].split("--")[0];
const attrName = (a) => a.slice(1, -1).split(/[~|^$*]?=/)[0].trim();
const normAttr = (a) => normSelector(a);

/** the states one compound says, from its own pseudo-classes, attributes and .is-* classes, and inside :not() */
function statesOf(parts, own) {
  const out = [];
  for (const p of parts.pseudos) {
    if (STATES.has(p.name)) out.push({ state: ":" + p.name });
    else if (p.name === "has" && p.arg) out.push({ state: `:has(${normSelector(p.arg)})` });
    else if ((p.name === "not" || p.name === "is" || p.name === "where") && p.arg) {
      for (const inner of p.arg.split(",")) {
        const q = partsOf(inner.trim());
        for (const s of statesOf({ ...q, classes: q.classes }, own)) out.push(p.name === "not" ? { ...s, not: true } : s);
      }
    }
  }
  for (const a of parts.attrs) if (!NOT_STATE_ATTR.test(attrName(a))) out.push({ state: normAttr(a) });
  for (const c of parts.classes) if (/^(is|has)-/.test(c) && !own(c)) out.push({ state: "." + c });
  return out;
}

// ── files ──
const walk = (root, dir, test, skip = () => false) => {
  const out = [];
  const go = (rel) => {
    const abs = resolve(root, rel);
    if (!existsSync(abs)) return;
    const st = statSync(abs);
    if (st.isDirectory()) { for (const f of readdirSync(abs).sort()) { if (f.startsWith(".") || f === "node_modules") continue; const r = rel ? join(rel, f) : f; if (!skip(r)) go(r); } }
    else if (test(rel)) out.push(rel.split(sep).join("/"));
  };
  go(dir);
  return out;
};
const inside = (file, dirs) => dirs.some((d) => { const x = d.replace(/\/$/, ""); return file === x || file.startsWith(x + "/"); });

/** where the components are: the adapter's studio.components, else <styles>/components and <templates>/components.mjs */
export function componentFilesOf(S) {
  if (S.componentFiles?.length) return S.componentFiles;
  const out = [];
  for (const d of S.styles) if (existsSync(resolve(S.root, d, "components"))) out.push(join(d, "components").split(sep).join("/"));
  for (const d of S.templates) if (existsSync(resolve(S.root, d, "components.mjs"))) out.push(join(d, "components.mjs").split(sep).join("/"));
  return out;
}

/** the HTML pages the dev server serves: every .html under the pages' folder (checks/source.mjs: paths.pages, else the
 *  folder above the styles), as page paths ("" for the home page, "catalog/" for catalog/index.html) */
export function pageFilesOf(root, pagesDir, dist = "dist") {
  return walk(root, pagesDir, (f) => f.endsWith(".html"), (r) => r.split(sep).join("/") === dist)
    .map((file) => {
      const rel = relative(pagesDir, file).split(sep).join("/");
      return { file, page: rel === "index.html" ? "" : rel.endsWith("/index.html") ? rel.slice(0, -"index.html".length) : rel };
    });
}

// ── the template functions ──

/** a JS parser: Vite's own (the site has Vite), else acorn; null when neither is there */
export async function loadParser(root) {
  for (const base of [resolve(root, "package.json"), import.meta.filename]) {
    const req = createRequire(base);
    try { const vite = await import(pathToFileURL(req.resolve("vite")).href); if (typeof vite.parseAst === "function") return (src) => vite.parseAst(src); } catch {}
    try { const acorn = await import(pathToFileURL(req.resolve("acorn")).href); return (src) => acorn.parse(src, { ecmaVersion: "latest", sourceType: "module" }); } catch {}
  }
  return null;
}

/**
 * The named functions of a template module and the classes each one writes: the class attributes of its template
 * literals (a class with a value put in it, `card--${size}`, gives the prefix `card--*`), and string literals that are
 * BEM classes (`"card--dark"` in a ternary). A function nested in another is its own entry.
 */
export function functionsOf(source, file, parse) {
  const ast = parse(source);
  const lineAt = (off) => { let n = 1; for (let i = 0; i < off; i++) if (source.charCodeAt(i) === 10) n++; return n; };
  const out = [];
  const visit = (node, fn) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { for (const n of node) visit(n, fn); return; }
    if (typeof node.type !== "string") return;
    let mine = fn;
    const named = (name, body) => { mine = { fn: name, file, line: lineAt(node.start), exported: false, classes: new Set(), prefixes: new Set(), markup: false }; out.push(mine); visit(body, mine); };
    if (node.type === "ExportNamedDeclaration" && node.declaration) {
      const before = out.length;
      visit(node.declaration, fn);
      for (let i = before; i < out.length; i++) if (out[i].line === lineAt(node.declaration.start) || out[i].line === lineAt(node.start)) out[i].exported = true;
      return;
    }
    if (node.type === "FunctionDeclaration" && node.id) return named(node.id.name, node.body);
    if (node.type === "VariableDeclarator" && node.id?.type === "Identifier" && node.init && /^(Arrow)?Function(Expression)?$/.test(node.init.type)) return named(node.id.name, node.init.body);
    if (fn && node.type === "TemplateLiteral") {
      const text = node.quasis.map((q) => q.value.raw).join("\u0000");
      if (/<[a-zA-Z]/.test(text)) fn.markup = true;
      for (const m of text.matchAll(/class\s*=\s*(["'])([^"']*)\1/g)) {
        for (const w of m[2].split(/\s+/)) {
          if (/^-?[_a-zA-Z][\w-]*$/.test(w)) fn.classes.add(w);
          else { const p = /^(-?[_a-zA-Z][\w-]*?(?:__|--))\u0000/.exec(w); if (p) fn.prefixes.add(p[1]); }
        }
      }
    }
    if (fn && node.type === "Literal" && typeof node.value === "string") {
      const ws = node.value.trim().split(/\s+/);
      if (ws.length && ws.every((w) => /^[a-z][\w-]*(__|--)[\w-]+$/.test(w))) ws.forEach((w) => fn.classes.add(w));
    }
    for (const key in node) {
      if (key === "type" || key === "start" || key === "end" || key === "loc" || key === "range") continue;
      const v = node[key];
      if (v && typeof v === "object") visit(v, mine);
    }
  };
  visit(ast, null);
  return out.map((f) => ({ ...f, classes: [...f.classes], prefixes: [...f.prefixes] }));
}

// ── the pages ──
const attrOf = (el, name) => el.attrs?.find((a) => a.name === name)?.value;
// as anchor.js's textOf: the text content (every text node, a <template>'s content left out), else the aria-label or alt
const textOf = (el) => {
  let s = "";
  const go = (n) => { if (s.length > 400) return; if (n.nodeName === "#text") s += n.value; else if (n.childNodes) n.childNodes.forEach(go); };
  go(el);
  return (s.trim() || attrOf(el, "aria-label") || attrOf(el, "alt") || "").trim().replace(/\s+/g, " ").slice(0, 60);
};
// as anchor.js's sameItems: an item with its own key is the same item by that key in the same list, else by pointer
const itemKey = (items) => items.map((x) => (x.ik ? `${x.ptr.replace(/\/[^/]*$/, "")}|${x.ik}` : x.ptr)).join("\u0001");

/**
 * Every element with a class on one page, with its anchor (CONTRACTS.md §2: k, src, items, n, path, tag, classes, text)
 * and whether it can be seen without a script (not inside <template>, [hidden], [inert], [data-off], a closed <dialog>).
 */
export function elementsOf(html, parse5, page = "") {
  const doc = parse5.parse(html);
  const out = [], counts = new Map();
  const go = (node, ctx) => {
    for (const el of node.childNodes || []) {
      if (!el.tagName) continue;
      const tag = el.tagName;
      const item = attrOf(el, "data-sk-item");
      const items = item ? [...ctx.items, { ptr: item, ik: attrOf(el, "data-sk-ik") || null }] : ctx.items;
      const same = (ctx.tags.get(tag) || 0) + 1; ctx.tags.set(tag, same);
      const path = ctx.path ? `${ctx.path} > ${tag}:nth-of-type(${same})` : tag;
      const has = (name) => el.attrs.some((a) => a.name === name);
      const hiddenHere = has("hidden") || has("inert") || has("data-off") || (tag === "dialog" && !has("open"));
      // the inside of a closed <details> is not drawn, its <summary> is (qq's filter menus)
      const shut = ctx.shut && tag !== "summary";
      const st = { hidden: ctx.hidden || hiddenHere || shut, template: ctx.template };
      const cls = attrOf(el, "class");
      const k = attrOf(el, "data-sk-k") || null;
      // n as anchor.js counts it in the browser: among every element with this key and these items, with a class or
      // not; a <template>'s content is not in the document, so it is not counted
      let n = 0;
      if (k && !ctx.template) { const key = k + "\u0002" + itemKey(items); n = counts.get(key) || 0; counts.set(key, n + 1); }
      if (cls && cls.trim()) {
        const classes = cls.trim().split(/\s+/);
        out.push({ el, classes, anchor: { page: ctx.page, k, src: attrOf(el, "data-sk") || null, items, n, p: null, path, tag, classes: classes.filter((c) => !STATE_CLASS.test(c)), text: textOf(el) }, ...st });
      }
      if (tag === "template" && el.content) go(el.content, { page, items, path: null, tags: new Map(), hidden: true, template: true });
      else go(el, { page, items, path, tags: new Map(), hidden: st.hidden, template: st.template, shut: tag === "details" && !has("open") });
    }
  };
  const body = doc.childNodes.find((n) => n.tagName === "html")?.childNodes.find((n) => n.tagName === "body");
  if (body) go(body, { page, items: [], path: "body", tags: new Map(), hidden: false, template: false });
  return out;
}

// ── the harvest ──

/**
 * @param S          the studio's settings (settings.mjs settingsOf)
 * @param options    pages: page paths to count (default: every page served); pagesDir: the pages' folder;
 *                   scripts: the scripts' folders (for «written by a script»); componentFiles; parse: a JS parser;
 *                   parse5: the module (default: imported from the site)
 */
export async function harvest(S, options = {}) {
  const t0 = Date.now();
  const root = S.root;
  const read = (f) => readFileSync(resolve(root, f), "utf8");
  const compFiles = options.componentFiles || componentFilesOf(S);
  const compCss = compFiles.filter((f) => !/\.m?js$/.test(f));
  const compJs = compFiles.filter((f) => /\.m?js$/.test(f));
  const pagesDir = options.pagesDir || dirname(S.styles[0]);
  const scriptDirs = [].concat(options.scripts || []);
  const boardPages = S.pages.map((p) => p.path);

  // the stylesheets: every rule, and which file is a component file
  const cssPaths = S.styles.flatMap((d) => walk(root, d, (f) => f.endsWith(".css")));
  const files = Object.fromEntries(cssPaths.map((f) => [f, read(f)]));
  const index = indexCss(files);
  const isComp = (file) => inside(file, compCss);

  // 1. the blocks: subjects of the component files' rules
  const blocks = new Map();
  const block = (name) => {
    if (!blocks.has(name)) blocks.set(name, { name, kind: "block", files: new Set(), rules: [], elements: new Map(), modifiers: new Map(), states: new Map(), writers: new Map(), functions: [], count: 0, inTemplates: 0, pages: {}, kinds: new Map(), script: [], inside: new Map() });
    return blocks.get(name);
  };
  const subjectOf = (cs) => { for (let i = cs.length - 1; i >= 0; i--) { const p = partsOf(cs[i]); if (p.classes.length) return { i, parts: p }; } return null; };
  for (const e of index) {
    if (!isComp(e.file)) continue;
    for (const sel of e.selectors) {
      const s = subjectOf(compounds(sel));
      if (!s) continue;
      for (const c of s.parts.classes) if (!/^(is|has)-/.test(c)) block(rootOf(c)).files.add(e.file);
    }
  }

  // 2. every rule of every stylesheet, on the blocks it names
  for (const e of index) {
    const per = new Map();                                                   // block → { role, parts, states, around }
    for (const sel of e.selectors) {
      const cs = compounds(sel), s = subjectOf(cs);
      // the blocks around the subject (in the compounds before it): `.fav .i-on` puts i-on inside fav
      const around = new Set();
      if (s) cs.slice(0, s.i).forEach((comp) => partsOf(comp).classes.forEach((c) => { if (blocks.has(rootOf(c))) around.add(rootOf(c)); }));
      cs.forEach((comp, i) => {
        const parts = partsOf(comp);
        const roots = new Set(parts.classes.filter((c) => !/^(is|has)-/.test(c)).map(rootOf));
        for (const r of roots) {
          const b = blocks.get(r);
          if (!b) continue;
          const own = (c) => rootOf(c) === r;
          const x = per.get(r) || { role: "context", parts: new Set(), states: [] };
          if (s && i === s.i) { x.role = isComp(e.file) ? "own" : x.role === "own" ? "own" : "elsewhere"; x.around = [...around].filter((a) => a !== r); }
          const mine = parts.classes.filter(own);
          mine.forEach((c) => x.parts.add(c));
          const on = mine.find((c) => c.includes("__")) || mine.find((c) => c === r) || mine[0] || r;
          const partOn = on.includes("__") ? on.split("--")[0] : r;
          for (const st of statesOf(parts, own)) x.states.push({ ...st, on: partOn });
          for (const c of mine) {
            if (c.includes("--")) { const of = c.split("--")[0]; const m = b.modifiers.get(c) || { name: c, of, rules: new Set(), count: 0, pages: {} }; b.modifiers.set(c, m); }
            const el = c.split("--")[0];
            if (el.includes("__") && !b.elements.has(el)) b.elements.set(el, { name: el, rules: new Set(), count: 0 });
          }
          per.set(r, x);
        }
      });
    }
    for (const [r, x] of per) {
      const b = blocks.get(r);
      const i = b.rules.length;
      const states = [...new Map(x.states.map((s) => [s.state + "|" + s.on + "|" + !!s.not, s])).values()];
      b.rules.push({ file: e.file, line: e.line, selector: e.selector, at: e.at, role: x.role, parts: [...x.parts], states: states.map((s) => (s.not ? `not ${s.state}` : s.state)), ...(x.role !== "context" ? { around: x.around || [] } : {}) });
      for (const c of x.parts) {
        if (b.modifiers.has(c)) b.modifiers.get(c).rules.add(i);
        if (b.elements.has(c)) b.elements.get(c).rules.add(i);
      }
      for (const s of states) {
        const key = s.state + "|" + s.on;
        const st = b.states.get(key) || { state: s.state, on: s.on, rules: new Set(), count: 0, example: null };
        st.rules.add(i); b.states.set(key, st);
      }
    }
  }

  // 3. the template functions of the component modules (and the classes they write)
  const parse = options.parse || await loadParser(root);
  const functions = [];
  if (parse) for (const f of compJs) { try { functions.push(...functionsOf(read(f), f, parse)); } catch (e) { functions.push({ fn: null, file: f, error: e.message }); } }
  for (const fn of functions) {
    if (!fn.fn) continue;
    const roots = [...new Set([...fn.classes, ...fn.prefixes.map((p) => p.replace(/(__|--)$/, ""))].map(rootOf))];
    fn.writes = roots.filter((r) => blocks.has(r));
    // a component function whose markup's classes have no rule in the component files is a component of its own
    if (fn.markup && !fn.writes.length && fn.classes.length) {
      const first = rootOf(fn.classes[0]);
      const b = block(first); b.kind = "function"; fn.writes = [first];
    }
    for (const r of fn.writes) blocks.get(r).functions.push({ fn: fn.fn, file: fn.file, line: fn.line });
  }

  // 4. the pages: instances, per page, per modifier, per kind; one example of each kind
  let parse5 = options.parse5;
  if (!parse5) { const req = createRequire(resolve(root, "package.json")); try { parse5 = await import(pathToFileURL(req.resolve("parse5")).href); } catch { parse5 = await import("parse5"); } }
  let pageFiles = pageFilesOf(root, pagesDir, options.dist || "dist");
  if (options.pages) pageFiles = pageFiles.filter((p) => options.pages.includes(p.page));
  const rank = (page) => { const i = boardPages.indexOf(page); return i < 0 ? 1000 : i; };
  pageFiles.sort((a, b) => rank(a.page) - rank(b.page) || a.page.localeCompare(b.page));
  const pages = [];
  const examplesWanted = 3;
  for (const pf of pageFiles) {
    const els = elementsOf(read(pf.file), parse5, pf.page);
    let found = 0;
    for (const x of els) {
      const seen = new Set();
      for (const c of x.classes) {
        const r = rootOf(c);
        const b = blocks.get(r);
        if (!b || seen.has(r)) continue;
        const mine = x.classes.filter((y) => rootOf(y) === r);
        const isBlock = mine.some((y) => y === r || (!y.includes("__") && y.includes("--")));
        // elements and their modifiers
        for (const y of mine) {
          const el = y.split("--")[0];
          if (el.includes("__")) { const e = b.elements.get(el) || { name: el, rules: new Set(), count: 0 }; b.elements.set(el, e); if (!x.template) e.count++; }
          if (y.includes("--")) {
            const m = b.modifiers.get(y) || { name: y, of: y.split("--")[0], rules: new Set(), count: 0, pages: {} };
            b.modifiers.set(y, m);
            if (!x.template) { m.count++; m.pages[pf.page] = (m.pages[pf.page] || 0) + 1; }
          }
        }
        // attribute states present in the markup (aria-current, aria-pressed …) count as instances of that state
        for (const st of b.states.values()) {
          if (st.state[0] !== "[" || x.template) continue;
          const on = st.on;
          if (!mine.includes(on) && !(on === r && isBlock)) continue;
          if (matchesAttr(x.el, st.state)) { st.count++; if (!st.example && !x.hidden && boardPages.includes(pf.page)) st.example = { page: pf.page, anchor: x.anchor }; }
        }
        seen.add(r);
        if (!isBlock) continue;
        found++;
        // the blocks around this instance (for «a part of another block»)
        for (let n = x.el.parentNode, met = new Set(); n && n.attrs; n = n.parentNode) {
          for (const c of (attrOf(n, "class") || "").split(/\s+/)) { const a = rootOf(c); if (a && a !== r && blocks.has(a) && !met.has(a)) { met.add(a); b.inside.set(a, (b.inside.get(a) || 0) + 1); } }
        }
        // who wrote it: the instance's own source map (exact, catches classes with values put in them)
        if (x.anchor.k && x.anchor.src) {
          // the key is "<file>|<function>|<tag and classes>|<place>" (CONTRACTS.md §1): the function is third from the end
          const file = x.anchor.src.replace(/:\d+:\d+$/, ""), fn = x.anchor.k.split("|").at(-3) || null;
          const key = file + "|" + fn;
          const w = b.writers.get(key) || { file, fn, src: x.anchor.src, count: 0 };
          w.count++; b.writers.set(key, w);
        }
        if (x.template) { b.inTemplates++; continue; }
        b.count++;
        b.pages[pf.page] = (b.pages[pf.page] || 0) + 1;
        const mods = mine.filter((y) => !y.includes("__") && y.includes("--")).sort();
        const key = mods.join(" ");
        const kd = b.kinds.get(key) || { classes: [r, ...mods], modifiers: mods, count: 0, pages: {}, examples: [] };
        kd.count++; kd.pages[pf.page] = (kd.pages[pf.page] || 0) + 1;
        const onBoard = boardPages.includes(pf.page);
        // the fewer classes of something else on it the better: a mix like .btn.buybar__add may override the component's
        // own values, so the example shown first is the component as its own rules draw it where there is one
        const extra = x.classes.filter((y) => rootOf(y) !== r).length;
        const ex = { page: pf.page, board: onBoard, hidden: x.hidden, extra, plain: extra === 0, anchor: x.anchor };
        // the best few: on a board page, then visible without a script, then plain, then one per page before a second on the same
        if (kd.examples.length < examplesWanted || better(ex, kd.examples)) {
          kd.examples.push(ex);
          kd.examples.sort(exOrder);
          kd.examples = pickSpread(kd.examples, examplesWanted);
        }
        b.kinds.set(key, kd);
      }
    }
    pages.push({ page: pf.page, file: pf.file, board: boardPages.includes(pf.page), title: S.pages.find((p) => p.path === pf.page)?.title || null, elements: els.length, instances: found });
  }

  // 5. the scripts: a block no page has but a script names is «written by a script»
  const scriptFiles = scriptDirs.flatMap((d) => walk(root, d, (f) => /\.(m?js|ts)$/.test(f))).filter((f) => !inside(f, S.templates));
  const scriptText = scriptFiles.map((f) => ({ file: f, lines: read(f).split("\n") }));
  for (const b of blocks.values()) {
    const name = `${b.name.replace(/[-]/g, "\\-")}(__[\\w-]+|--[\\w-]+)?(?![\\w-])`;
    const re = new RegExp(`(^|[^\\w-])${name}`);
    // it writes the class when the class is inside what is written: class="… card …", className = "card", classList.add("card")
    const writes = new RegExp(`(class\\s*=\\s*\\\\?["'\`]|className\\s*[+]?=\\s*["'\`]|classList\\.(add|toggle|replace)\\(\\s*["'\`])[^"'\`]*?(?<![\\w-])${name}`);
    for (const s of scriptText) s.lines.forEach((l, i) => { if (re.test(l)) b.script.push({ file: s.file, line: i + 1, writes: writes.test(l) }); });
  }

  // 6. the result, plain JSON
  const components = [...blocks.values()].map((b) => {
    const written = b.count ? (b.script.some((s) => s.writes) ? "both" : "template") : b.inTemplates ? "script" : b.script.some((s) => s.writes) ? "script" : b.script.length ? "script?" : "none";
    // a part of another block: every rule of its own sits inside that one block (`.fav .i-on`, `.fav[…] .i-on`), so the
    // components page shows it with that block, not as a component of its own
    const ownRules = b.rules.filter((r) => r.role === "own");
    const arounds = ownRules.map((r) => r.around || []);
    const all = b.count + b.inTemplates;
    const partOf = ownRules.length && arounds.every((a) => a.length) ? arounds[0].find((a) => arounds.every((x) => x.includes(a)) && (b.inside.get(a) || 0) === all) || null : null;
    return {
      name: b.name, kind: b.kind, files: [...b.files], partOf,
      written,                                                              // template | script | both | script? (only named by a script) | none
      count: b.count, onBoard: sumOn(b.pages, boardPages), inTemplates: b.inTemplates, pages: b.pages,
      kinds: [...b.kinds.values()].sort((x, y) => y.count - x.count).map((k) => ({ ...k, onBoard: sumOn(k.pages, boardPages), examples: k.examples.map(({ page, board, hidden, plain, anchor }) => ({ page, board, hidden, plain, anchor })) })),
      elements: [...b.elements.values()].sort((x, y) => x.name.localeCompare(y.name)).map((e) => ({ name: e.name, count: e.count, rules: [...e.rules] })),
      modifiers: [...b.modifiers.values()].sort((x, y) => x.name.localeCompare(y.name)).map((m) => ({ name: m.name, of: m.of, count: m.count, pages: m.pages, rules: [...m.rules], noRule: !m.rules.size })),
      states: [...b.states.values()].map((s) => ({ state: s.state, on: s.on, rules: [...s.rules], count: s.count, example: s.example })),
      rules: b.rules,
      writers: [...b.writers.values()].sort((x, y) => y.count - x.count),
      functions: b.functions,
      script: b.script.slice(0, 20),
    };
  }).sort((a, b) => (b.count + b.inTemplates) - (a.count + a.inTemplates) || a.name.localeCompare(b.name));
  return {
    built: new Date().toISOString(), ms: Date.now() - t0,
    files: { components: compFiles, styles: cssPaths.length, pagesDir, scripts: scriptFiles.length },
    pages, components, customMedia: customMediaOf(files),
    functions: functions.map((f) => ({ fn: f.fn, file: f.file, line: f.line, exported: f.exported, markup: f.markup, classes: f.classes, prefixes: f.prefixes, writes: f.writes || [], error: f.error })),
  };
}

/** the site's @custom-media (qq's --mouse, --phone …): a rule's `at` is written with the name, the page's CSSOM has
 *  what it stands for once the build has resolved it, so the studio can match the two */
export function customMediaOf(files) {
  const out = {};
  for (const text of Object.values(files)) for (const m of String(text).matchAll(/@custom-media\s+(--[\w-]+)\s+([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

/** how many of the counted instances are on the board's pages (the checks' pages) */
const sumOn = (pages, on) => on.reduce((n, p) => n + (pages[p] || 0), 0);
const exOrder = (a, b) => (b.board - a.board) || (a.hidden - b.hidden) || (a.extra - b.extra);
const better = (ex, list) => list.some((x) => exOrder(ex, x) < 0) || (!list.some((x) => x.page === ex.page) && exOrder(ex, list.at(-1)) <= 0);
/** keep `n` examples, best first, at most one per page while other pages have one */
function pickSpread(list, n) {
  const out = [], pages = new Set();
  for (const x of list) if (!pages.has(x.page) && out.length < n) { out.push(x); pages.add(x.page); }
  for (const x of list) if (!out.includes(x) && out.length < n) out.push(x);
  return out.sort(exOrder);
}

/** does a parse5 element carry this attribute selector ([a], [a=b], [a~=b]) */
function matchesAttr(el, sel) {
  const m = /^\[([^\]~|^$*=]+)(?:([~|^$*]?=)(.*))?\]$/.exec(sel);
  if (!m) return false;
  const v = attrOf(el, m[1].trim());
  if (v == null) return false;
  if (!m[2]) return true;
  const want = m[3].replace(/^["']|["']$/g, "");
  switch (m[2]) {
    case "=": return v === want;
    case "~=": return v.split(/\s+/).includes(want);
    case "^=": return v.startsWith(want);
    case "$=": return v.endsWith(want);
    case "*=": return v.includes(want);
    case "|=": return v === want || v.startsWith(want + "-");
  }
  return false;
}

/** a signature of every file the harvest reads: it is built again when this changes (count, newest mtime, total size) */
export function signatureOf(S, options = {}) {
  const pagesDir = options.pagesDir || dirname(S.styles[0]);
  const dirs = [...S.styles, ...S.templates, ...[].concat(options.scripts || [])];
  let n = 0, newest = 0, size = 0;
  const add = (f) => { try { const st = statSync(resolve(S.root, f)); n++; newest = Math.max(newest, st.mtimeMs); size += st.size; } catch {} };
  for (const d of dirs) walk(S.root, d, (f) => /\.(css|m?js|ts)$/.test(f)).forEach(add);
  walk(S.root, pagesDir, (f) => f.endsWith(".html"), (r) => r.split(sep).join("/") === (options.dist || "dist")).forEach(add);
  return `${n}:${newest}:${size}`;
}
