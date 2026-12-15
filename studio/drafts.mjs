// Claude's work on the canvas (CONTRACTS.md §7): drafts, options and new pages, kept in the prototype's folder
// (studio.prototype + /drafts, default design/prototype/drafts/<id>/), apart from the site's code, served by the dev
// server at /__studio/draft/<id>/ and never by the production build.
//
//   draft.json     { id, kind: "draft" | "option" | "page", page, section: Anchor | null, name, by, created, seen, seenAt, kept,
//                    needs: ["…"], from? }        from: the page a new page's layout came from (one as deep as it)
//   index.html     a whole page (a draft, an option of a page, a new page): a copy of the page as the dev server has it
//   section.html   an option of one section: only that element's outer HTML; served as its base page, read fresh, with
//                  that element replaced (so the rest of the page stays the site's own)
//   style.css      the draft's own styles, linked last; scoped to its markup by whoever writes it
//
// Files are the interface: an agent edits index.html / section.html / style.css by hand and makes, lists, keeps and
// discards drafts with the CLI (studio/commands/drafts.mjs); the studio's server watches the folder and tells the
// board. Nothing here ever writes the site's own templates, styles or data.
//
// A draft is served at its page's own address with ?sk-draft=<id> (/catalog/?sk-draft=catalog-b; a new page at its
// own path), so everything relative in it works as on the page; /__studio/draft/<id>/ redirects there.
//
// The HTML is never parsed and written back: parse5 finds where things are (with their offsets in the text) and the
// original text is cut and spliced at those offsets, so every byte the site's own HTML plugins match (qq: <svg
// data-icon=…></svg>, <script data-inline src=…>) stays exactly as the page writer wrote it.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, renameSync } from "node:fs";
import { resolve, join, sep, extname, relative } from "node:path";
import { settingsOf, ROUTE, SLUG } from "./settings.mjs";
import { sameItems, STATE_CLASS } from "./anchor.js";
import { createStore, pagesOf } from "./proto/store.mjs";
import { forPage } from "./proto/ops.js";
import { commentsStore } from "./comments.mjs";

let parse5 = null;
try { parse5 = await import("parse5"); } catch {}

export const ID = /^[a-z0-9][a-z0-9-]{0,60}$/;
const KINDS = ["draft", "option", "page"];

// ── names ──
const RU = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya" };
/** a name as part of an id: ASCII (a Russian name transliterated), lowercase words joined by dashes */
export const slugOf = (s, max = 30) => String(s || "").toLowerCase().replace(/[а-яё]/g, (c) => RU[c] ?? "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/, "");
/** a page's path as in checks.pages ("" for the home page, "catalog/", "coffee/keniya-kisii/"), from what a person types */
export function normPage(p) {
  let s = String(p ?? "").trim().replace(/^\/+/, "").replace(/index\.html$/, "");
  if (["", "home", "index", "."].includes(s.replace(/\/$/, ""))) return "";
  if (!s.endsWith("/")) s += "/";
  return s;
}
const pageSlug = (page) => slugOf(page.replace(/\/$/, "").replace(/\//g, "-"), 40) || "home";

// ── parse5 helpers ──
function parse(html) {
  if (!parse5) throw new Error(`${SLUG}: drafts need parse5 in the site (npm install -D parse5)`);
  return parse5.parse(html, { sourceCodeLocationInfo: true });
}
const isEl = (n) => n && n.tagName && n.nodeName !== "#text" && n.nodeName !== "#comment";
const attr = (n, name) => n.attrs?.find((a) => a.name === name)?.value ?? null;
const classesOf = (n) => (attr(n, "class") || "").split(/\s+/).filter(Boolean);
const childEls = (n) => (n.childNodes || []).filter(isEl);
// the elements of the document, as the browser's querySelectorAll sees them: a <template> itself, not its content (parse5
// keeps that in .content), so an anchor's n is counted as anchor.js's stampPlaces counts it
function* walk(n) { for (const c of n.childNodes || []) if (isEl(c)) { yield c; yield* walk(c); } }
// as anchor.js reads an element's text: its words, else its aria-label or alt
function words(n) { let t = ""; for (const c of n.childNodes || []) t += c.nodeName === "#text" ? c.value : isEl(c) && !["script", "style"].includes(c.tagName) ? words(c) : ""; return t; }
const textOf = (n) => (words(n).trim() || attr(n, "aria-label") || attr(n, "alt") || "").trim().replace(/\s+/g, " ").slice(0, 60);
const findTag = (doc, tag) => { for (const n of walk(doc)) if (n.tagName === tag) return n; return null; };
const ancestors = (n) => { const out = []; for (let p = n; p && isEl(p); p = p.parentNode) out.unshift(p); return out; };

/** the data items around an element, outermost first (CONTRACTS.md §2) */
const itemsOf = (n) => ancestors(n).filter((a) => attr(a, "data-sk-item")).map((a) => ({ ptr: attr(a, "data-sk-item"), ik: attr(a, "data-sk-ik") }));

/** a CSS path that finds this element and only it, as anchor.js's pathOf makes it in the browser: a unique id, else
 *  tag + two classes (not states) + :nth-of-type where a sibling would match too, from the element up until unique */
export function cssPath(n, doc = rootOf(n)) {
  const cssId = (id) => /^[A-Za-z_][\w-]*$/.test(id);
  const unique = (sel) => { try { const all = select(doc, sel); return all.length === 1 && all[0] === n; } catch { return false; } };
  const id = attr(n, "id");
  if (id && cssId(id) && unique("#" + id)) return "#" + id;
  const parts = [];
  for (let a = n; isEl(a) && a.tagName !== "html"; a = a.parentNode) {
    const aid = attr(a, "id");
    if (a !== n && aid && cssId(aid) && unique("#" + aid)) { parts.unshift("#" + aid); break; }
    const cls = classesOf(a).filter((c) => !STATE_CLASS.test(c) && cssId(c)).slice(0, 2);
    let part = a.tagName + cls.map((c) => "." + c).join("");
    const sibs = childEls(a.parentNode);
    if (sibs.filter((c) => c.tagName === a.tagName && cls.every((x) => classesOf(c).includes(x))).length > 1) part += `:nth-of-type(${sibs.filter((c) => c.tagName === a.tagName).indexOf(a) + 1})`;
    parts.unshift(part);
    if (unique(parts.join(" > "))) return parts.join(" > ");
  }
  return parts.join(" > ");
}
const rootOf = (n) => { let r = n; while (r.parentNode) r = r.parentNode; return r; };

/** the anchor of an element of a parsed page (CONTRACTS.md §2), as studio/anchor.js makes it in the browser */
export function anchorOfNode(doc, n, page) {
  const k = attr(n, "data-sk-k"), items = itemsOf(n);
  let idx = 0;
  if (k) idx = Math.max(0, [...walk(doc)].filter((m) => attr(m, "data-sk-k") === k && sameItems(itemsOf(m), items)).indexOf(n));
  return { page, k, src: attr(n, "data-sk"), items, n: idx, p: attr(n, "data-sk-p"), path: cssPath(n, doc), tag: n.tagName, classes: classesOf(n).filter((c) => !STATE_CLASS.test(c)), text: textOf(n) };
}

/** an anchor's element in a parsed page: by p, by k + items + n, by its CSS path, by tag + classes + text */
export function findNode(doc, a) {
  if (!a) return null;
  if (a.p) for (const m of walk(doc)) if (attr(m, "data-sk-p") === a.p) return m;
  if (a.k) {
    const items = a.items || [];
    const hits = [...walk(doc)].filter((m) => attr(m, "data-sk-k") === a.k && sameItems(itemsOf(m), items));
    if (hits[a.n || 0]) return hits[a.n || 0];
    if (hits.length === 1) return hits[0];
  }
  if (a.path && !a.p) { let hit = null; try { hit = select(doc, a.path)[0]; } catch {} if (hit && (!a.tag || hit.tagName === a.tag)) return hit; }
  if (a.tag) {                                                              // what it looked like: one element of that tag, classes and text
    const cls = a.classes || [];
    const hits = [...walk(doc)].filter((m) => m.tagName === a.tag && cls.every((c) => classesOf(m).includes(c)) && (!a.text || textOf(m) === a.text));
    if (hits.length === 1) return hits[0];
  }
  return null;
}

// ── a small selector engine: tag, *, #id, .class, [attr], [attr=v], [attr~=v], :nth-of-type(n), :nth-child(n),
//    :first-child, :last-child; the descendant and «>» combinators; a list with commas. Enough to name a section. ──
function parseSelector(sel) {
  const out = [];
  for (const one of splitTop(sel, ",")) {
    const chain = [];                                                       // [{ comb: " " | ">", parts }]
    let s = one.trim(), comb = " ";
    const re = /^(\s*>\s*|\s+)|^(\*|[A-Za-z][\w-]*)|^#([\w-]+)|^\.([\w-]+)|^\[\s*([\w:-]+)\s*(?:(~?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+))\s*)?\]|^:(nth-of-type|nth-child)\(\s*(\d+)\s*\)|^:(first-child|last-child)/;
    let cur = null;
    while (s.length) {
      const m = re.exec(s);
      if (!m) throw new Error(`can't read the selector «${one.trim()}» at «${s}» (tag, .class, #id, [attr], :nth-of-type(n), «>» and spaces)`);
      s = s.slice(m[0].length);
      if (m[1] != null) { if (cur) { chain.push(cur); cur = null; } comb = m[1].includes(">") ? ">" : (comb === ">" ? ">" : " "); continue; }
      if (!cur) { cur = { comb, parts: [] }; comb = " "; }
      if (m[2]) cur.parts.push({ tag: m[2].toLowerCase() });
      else if (m[3]) cur.parts.push({ id: m[3] });
      else if (m[4]) cur.parts.push({ cls: m[4] });
      else if (m[5]) cur.parts.push({ attr: m[5].toLowerCase(), op: m[6] || null, value: m[7] ?? m[8] ?? m[9] ?? null });
      else if (m[10]) cur.parts.push({ nth: m[10], i: +m[11] });
      else if (m[12]) cur.parts.push({ pos: m[12] });
    }
    if (cur) chain.push(cur);
    if (!chain.length) throw new Error(`an empty selector`);
    out.push(chain);
  }
  return out;
}
function splitTop(s, ch) { const out = []; let depth = 0, q = null, cur = ""; for (const c of s) { if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === "[" || c === "(") depth++; else if (c === "]" || c === ")") depth--; else if (c === ch && !depth) { out.push(cur); cur = ""; continue; } cur += c; } out.push(cur); return out.filter((x) => x.trim()); }
function matchPart(n, p) {
  if (p.tag) return p.tag === "*" || n.tagName === p.tag;
  if (p.id) return attr(n, "id") === p.id;
  if (p.cls) return classesOf(n).includes(p.cls);
  if (p.attr) { const v = attr(n, p.attr); if (v == null) return false; if (!p.op) return true; return p.op === "=" ? v === p.value : v.split(/\s+/).includes(p.value); }
  const sibs = childEls(n.parentNode);
  if (p.nth === "nth-child") return sibs.indexOf(n) + 1 === p.i;
  if (p.nth === "nth-of-type") return sibs.filter((c) => c.tagName === n.tagName).indexOf(n) + 1 === p.i;
  if (p.pos === "first-child") return sibs[0] === n;
  if (p.pos === "last-child") return sibs.at(-1) === n;
  return false;
}
const matchCompound = (n, c) => isEl(n) && c.parts.every((p) => matchPart(n, p));
function matchChain(n, chain, i = chain.length - 1) {
  if (!matchCompound(n, chain[i])) return false;
  if (i === 0) return true;
  if (chain[i].comb === ">") return isEl(n.parentNode) && matchChain(n.parentNode, chain, i - 1);
  for (let p = n.parentNode; isEl(p); p = p.parentNode) if (matchChain(p, chain, i - 1)) return true;
  return false;
}
/** the elements a selector matches, in document order */
export function select(doc, sel) {
  const chains = parseSelector(sel);
  return [...walk(doc)].filter((n) => chains.some((c) => matchChain(n, c)));
}
/** does a word look like a CSS selector rather than a name? */
export const looksLikeSelector = (s) => /[.#\[\]>:\s*]/.test(String(s).trim()) || HTML_TAGS.has(String(s).trim().toLowerCase());
const HTML_TAGS = new Set("main section header footer nav article aside div form ul ol li figure h1 h2 h3 h4 h5 h6 p a button img picture table dl details dialog".split(" "));

// ── the site's root, where the dev server has the pages ──
/** the Vite root of the site when there is no running server: the site's own Vite config, loaded as `serve` (as
 *  the dev server would: qq's then writes its pages with the source map), else src/ when it is there, else the site */
export async function viteRootOf(siteRoot, { warn = () => {} } = {}) {
  const configFile = ["vite.config.js", "vite.config.mjs", "vite.config.ts", "vite.config.mts"].map((f) => join(siteRoot, f)).find((f) => existsSync(f));
  if (configFile) {
    try {
      const { createRequire } = await import("node:module");
      const vite = await import(createRequire(join(siteRoot, "package.json")).resolve("vite"));
      const r = await vite.loadConfigFromFile({ command: "serve", mode: "development", isPreview: false }, configFile, siteRoot, "silent");
      if (r?.config) return resolve(siteRoot, r.config.root || ".");
    } catch (e) { warn(`${SLUG}: the site's Vite config did not load (${String(e.message).split("\n")[0]}); the pages are read from ${existsSync(join(siteRoot, "src")) ? "src/" : "the site's folder"}`); }
  }
  return existsSync(join(siteRoot, "src")) ? join(siteRoot, "src") : siteRoot;
}

const roots = new Map();                                                   // the site → the root its dev server serves
/** remember the dev server's root for the site (serve() knows it; the routes and the CLI ask) */
export const knowRoot = (siteRoot, viteRoot) => roots.set(siteRoot, viteRoot);

// ── the store ──
let last = 0;
/** now, never the same twice in a process: drafts made in one go keep their order on the board */
const stamp = () => { last = Math.max(Date.now(), last + 1); return new Date(last).toISOString(); };
export function draftsStore(cfg, { viteRoot = null, by = "claude" } = {}) {
  const S = settingsOf(cfg);
  const dir = resolve(S.root, S.prototype, "drafts");
  const rel = (p) => relative(S.root, p).split(sep).join("/");
  const root = () => viteRoot || roots.get(S.root) || (existsSync(join(S.root, "src")) ? join(S.root, "src") : S.root);
  const folder = (id) => { if (!ID.test(String(id || ""))) throw new Error(`«${id}» is not a draft's id (lowercase letters, digits and dashes)`); return join(dir, id); };
  const pageFile = (page) => join(root(), page, "index.html");
  const titleOf = (page) => S.pages.find((p) => p.path === page)?.title || null;

  function readPage(page) {
    const file = pageFile(page);
    if (!existsSync(file)) throw new Error(`no page «${page || "home"}» at ${rel(file)}${S.pages.some((p) => p.path === page) ? " (the dev server writes the pages: start it, or run the site's page writer)" : ` (the site's pages: ${S.pages.map((p) => p.path || "home").join(", ")})`}`);
    return readFileSync(file, "utf8");
  }
  const mapped = (html) => /\sdata-sk-k="/.test(html);

  function read(id) {
    const f = join(folder(id), "draft.json");
    if (!existsSync(f)) return null;
    let d; try { d = JSON.parse(readFileSync(f, "utf8")); } catch { return null; }
    if (!d || d.id !== id || !KINDS.includes(d.kind)) return null;
    const files = readdirSync(folder(id)).filter((x) => x !== "draft.json" && !x.endsWith(".tmp")).sort();
    // looked at since its files last changed: an agent still writing it makes it new again
    const changed = Math.max(0, ...files.map((x) => { try { return statSync(join(folder(id), x)).mtimeMs; } catch { return 0; } }));
    const looked = !!d.seen && (d.seenAt == null || d.seenAt >= changed);
    // url: the studio's address of it (it redirects); href: where it is served, relative to the site's base
    return { ...d, section: d.section || null, seen: looked, kept: !!d.kept, needs: Array.isArray(d.needs) ? d.needs : [], files, url: `${ROUTE}draft/${id}/`, href: `${d.page}?sk-draft=${id}`, title: d.kind === "page" ? d.name : titleOf(d.page) };
  }
  const save = (d) => {
    const { files, url, href, title, ...rest } = d;
    const keep = {};                                                        // the contract's order, then anything else
    for (const k of ["id", "kind", "page", "section", "name", "by", "created", "seen", "seenAt", "kept", "needs", "from"]) if (k in rest) keep[k] = rest[k];
    Object.assign(keep, rest);
    const f = join(folder(d.id), "draft.json"), tmp = f + ".tmp";
    writeFileSync(tmp, JSON.stringify(keep, null, 2) + "\n");                // draft.json last and whole: a folder is a draft once it has one
    renameSync(tmp, f);
    return read(d.id);
  };
  const free = (base) => { let id = base.slice(0, 61).replace(/-+$/, ""); for (let n = 2; existsSync(join(dir, id)); n++) id = `${base.slice(0, 57).replace(/-+$/, "")}-${n}`; return id; };
  const make = (id, files, d) => {
    mkdirSync(join(dir, id), { recursive: true });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, id, name), text);
    return save({ id, ...d, by: d.by || by, created: stamp(), seen: false, kept: false, needs: [] });
  };

  /** every draft, oldest first; a folder without a whole draft.json (being written) is left out */
  function list() {
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((f) => ID.test(f) && statSync(join(dir, f)).isDirectory()).map(read).filter(Boolean).sort((a, b) => String(a.created).localeCompare(String(b.created)) || a.id.localeCompare(b.id));
  }

  /** resolve a section — a CSS selector or an Anchor — in a page's HTML: exactly one element, or an error that lists them */
  function sectionOf(html, page, section) {
    const doc = parse(html);
    let node;
    if (typeof section === "string") {
      const hits = select(doc, section).filter((n) => !["html", "head", "body"].includes(n.tagName) && !ancestors(n).some((a) => a.tagName === "head"));
      if (!hits.length) throw new Error(`no element «${section}» in ${page || "home"}`);
      if (hits.length > 1) throw new Error(`«${section}» matches ${hits.length} elements in ${page || "home"}; name one:\n${hits.slice(0, 8).map((n) => `  ${cssPath(n)}`).join("\n")}${hits.length > 8 ? "\n  …" : ""}`);
      node = hits[0];
    } else {
      node = findNode(doc, section);
      if (!node) throw new Error(`the section is not found in ${page || "home"}`);
    }
    const loc = node.sourceCodeLocation;
    if (!loc || loc.endOffset == null) throw new Error(`can't cut «${cssPath(node)}» out of the page`);
    return { doc, node, anchor: anchorOfNode(doc, node, page), html: html.slice(loc.startOffset, loc.endOffset) };
  }
  /** a word for the section in an id: its id (two sections of one block differ by it), else its block name (the first
   *  class, without __ and --), else its tag */
  const sectionWord = (node) => slugOf(attr(node, "id") || (classesOf(node).find((c) => !/^(section|col)$/.test(c) && !c.includes("--")) || "").split("__")[0] || node.tagName, 20);

  /** an option: of a section (only section.html is kept) or of the whole page (a copy of it) */
  function createOption(page, section = null, name = null, o = {}) {
    page = normPage(page);
    const html = readPage(page);
    if (!mapped(html)) throw new Error(`${page || "home"} has no source map (no data-sk-k): its HTML was written for a build; start the dev server (it writes the pages with the map) and try again`);
    let files, sec = null, word = "";
    if (section) {
      const s = sectionOf(html, page, section);
      files = { "section.html": s.html + "\n" };
      sec = s.anchor; word = sectionWord(s.node);
    } else files = { "index.html": html };
    const base = [pageSlug(page), word].filter(Boolean).join("-");
    let id;
    if (name) id = free(`${base}-${slugOf(name) || "option"}`);
    else {                                                                  // the original is «a»: options are b, c, d…
      let i = 1; while (existsSync(join(dir, `${base}-${String.fromCharCode(97 + i)}`)) && i < 25) i++;
      id = free(`${base}-${String.fromCharCode(97 + i)}`);
    }
    const letter = /-([b-z])$/.exec(id)?.[1];
    return make(id, files, { kind: "option", page, section: sec, name: name || `Option ${letter ? letter.toUpperCase() : id}`, by: o.by });
  }

  /** a draft of a whole page: a change to it, shown next to the original */
  function createDraft(page, name = null, o = {}) {
    page = normPage(page);
    const html = readPage(page);
    if (!mapped(html)) throw new Error(`${page || "home"} has no source map (no data-sk-k): start the dev server and try again`);
    const id = free(`${pageSlug(page)}-${name ? slugOf(name) || "draft" : "draft"}`);
    return make(id, { "index.html": html }, { kind: "draft", page, section: null, name: name || `Draft of ${titleOf(page) || page || "home"}`, by: o.by });
  }

  /** a new page: the site's layout (the home page with its <main> emptied: the head, the navbar and the footer kept) */
  function createPage(path, title = null, o = {}) {
    const page = normPage(path);
    if (!page) throw new Error(`a new page needs a path (e.g. gifts/)`);
    if (S.pages.some((p) => p.path === page) || existsSync(pageFile(page))) throw new Error(`there is a page at ${page} already; make a draft of it instead (site-kit ${SLUG} draft ${page})`);
    // the layout of a page at the same depth: the draft is served at the new page's own address, and the copy's relative
    // addresses (../catalog/, ../assets/…) are right only there
    const depth = (p) => p.split("/").filter(Boolean).length;
    let from = o.from != null ? normPage(o.from) : S.pages.map((p) => p.path).find((p) => depth(p) === depth(page) && existsSync(pageFile(p)));
    if (from == null) throw new Error(`no page of the site is ${depth(page)} folder${depth(page) > 1 ? "s" : ""} deep like ${page}, to take the layout from; name one with --from`);
    if (depth(from) !== depth(page)) throw new Error(`--from ${from || "home"} is ${depth(from)} folder${depth(from) === 1 ? "" : "s"} deep and ${page} is ${depth(page)}: its relative addresses would break; take a page as deep as the new one`);
    const html = readPage(from);
    const doc = parse(html);
    const main = findTag(doc, "main");
    if (!main) throw new Error(`${from || "home"} has no <main> to empty`);
    const loc = main.sourceCodeLocation, st = loc.startTag;
    const inner = loc.endTag ? [st.endOffset, loc.endTag.startOffset] : [st.endOffset, loc.endOffset];
    // the <main> tag itself without its page's own class (it names the page it came from); its id and map kept
    const tag = html.slice(st.startOffset, st.endOffset).replace(/\sclass="[^"]*"/, "");
    let out = html.slice(0, st.startOffset) + tag + "\n<!-- the new page's sections go here -->\n" + html.slice(inner[1]);
    const t = title || path;
    const tt = findTag(parse(out), "title");
    if (tt?.sourceCodeLocation?.endTag) out = out.slice(0, tt.sourceCodeLocation.startTag.endOffset) + esc(t) + out.slice(tt.sourceCodeLocation.endTag.startOffset);
    const id = free(`page-${pageSlug(page)}`);
    return make(id, { "index.html": out }, { kind: "page", page, section: null, name: t, from, by: o.by });
  }

  function update(id, fn) { const d = read(id); if (!d) throw new Error(`no draft «${id}» (site-kit ${SLUG} options)`); fn(d); return save(d); }
  /** keep one: it is the one to make real; the other options of the same page or section are no longer kept */
  function keep(id) {
    const d = update(id, (x) => { x.kept = true; x.seen = true; x.seenAt = Date.now(); });
    const same = (x) => x.id !== id && x.kind === d.kind && x.page === d.page && sameSection(x.section, d.section);
    for (const x of list()) if (x.kept && same(x)) update(x.id, (y) => { y.kept = false; });
    return read(id);
  }
  const seen = (id) => update(id, (x) => { x.seen = true; x.seenAt = Date.now(); });
  /** a shared change the draft would need (a component, a token): it says so and waits for Tim, never makes it */
  const need = (id, text) => update(id, (x) => { if (text == null) x.needs = []; else if (!x.needs.includes(String(text))) x.needs.push(String(text).slice(0, 300)); });

  /** discard: the folder goes, and the prototype's ops on its page with it (nothing of it is left) */
  function discard(id) {
    const f = folder(id);
    if (!existsSync(f)) throw new Error(`no draft «${id}»`);
    rmSync(f, { recursive: true, force: true });
    const proto = createStore(S), page = `draft:${id}`;
    const ids = proto.read().ops.filter((op) => (pagesOf(op) || []).includes(page)).map((op) => op.id);
    if (ids.length) proto.remove(ids, `Discard ${id}`);
    // the comments pinned on it (comments.mjs has no remove: its files, found through it)
    const cs = commentsStore(S), notes = cs.list({ page });
    for (const c of notes) rmSync(resolve(S.root, cs.fileOf(c.id)), { force: true });
    return { ok: true, id, ops: ids.length, comments: notes.length };
  }

  /** the HTML a draft is served as, before the site's HTML transform: the page with the section put in, or the copy */
  function html(id) {
    const d = read(id);
    if (!d) return null;
    const f = folder(id);
    if (d.kind === "option" && d.section && existsSync(join(f, "section.html"))) {
      const base = readPage(d.page), doc = parse(base), node = findNode(doc, d.section);
      const sec = readFileSync(join(f, "section.html"), "utf8").replace(/\n$/, "");
      if (!node) {                                                          // the original section is gone: show the option anyway, at the end of <main>
        const main = findTag(doc, "main"), at = main?.sourceCodeLocation?.endTag?.startOffset ?? base.search(/<\/body>/i);
        return { draft: d, html: base.slice(0, at) + `<!-- ${SLUG}: the section of this option is no longer in ${d.page || "home"} -->\n` + markOption(sec, id) + base.slice(at), missing: true };
      }
      const loc = node.sourceCodeLocation;
      return { draft: d, html: base.slice(0, loc.startOffset) + markOption(sec, id) + base.slice(loc.endOffset) };
    }
    if (!existsSync(join(f, "index.html"))) return null;
    return { draft: d, html: readFileSync(join(f, "index.html"), "utf8") };
  }

  return { dir, list, get: read, createOption, createDraft, createPage, keep, discard, seen, need, html, sectionOf, readPage, root };
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = (s) => esc(s).replace(/"/g, "&quot;");

/** where a draft is served: its page's own address with ?sk-draft=<id> (a new page: its own path), so the page's
 *  relative addresses, its in-page links (#main) and its SVG references (<use href="#i-logo">, which Safari takes for
 *  another document under a <base> pointing elsewhere) all work as on the page itself */
/** the option's own markup in the page it is served in: each top-level element says data-sk-option="<id>", so the
 *  base page's ops that land inside it are left out (draftOps here, drafts.js on the board) */
function markOption(sec, id) {
  if (!parse5) return sec;
  const tops = parse5.parseFragment(sec, { sourceCodeLocationInfo: true }).childNodes.filter(isEl);
  let out = sec;
  for (const n of tops.reverse()) {                                         // from the end: the offsets before stay right
    const at = n.sourceCodeLocation.startOffset + 1 + n.tagName.length;
    out = out.slice(0, at) + ` data-sk-option="${id}"` + out.slice(at);
  }
  return out;
}

/** the same section of a page: both the whole page (no section), or the whole anchor alike: its key, its data items
 *  and its place among those (two sections one helper writes share a key and differ by n or items); a section with
 *  no key by its CSS path */
export function sameSection(a, b) {
  if (!a || !b) return !a && !b;
  if (a.k || b.k) return a.k === b.k && sameItems(a.items || [], b.items || []) && (a.n || 0) === (b.n || 0);
  return !!a.path && a.path === b.path;
}

/** the anchors an op points at (targets, a move's place) */
export const anchorsOf = (op) => [].concat(op.targets || [], op.target || [], op.to?.parent || [], op.to?.before || []).filter(Boolean);

/** what a draft's page applies (server.mjs payload, CONTRACTS.md §8): its own ops and its base page's, in the
 *  prototype's order, so an option shows its page as the prototype has it. A section option leaves out the base ops
 *  that land inside its own markup (an anchor that finds an element under data-sk-option): those were made on the
 *  section it replaces. The payload says base, section and the ids left out (without), so the board decides the same
 *  way once for each op it has not seen (app/drafts.js). A new page has no base. */
export function draftOps(cfg, page, ops) {
  const id = String(page).slice("draft:".length);
  const own = forPage(ops, page);
  let d = null;
  try { d = ID.test(id) ? draftsStore(cfg).get(id) : null; } catch {}
  if (!d || d.kind === "page") return { ops: own };
  const base = d.page, section = d.kind === "option" && !!d.section;
  let without = [];
  if (section) {
    let doc = null;
    try { const h = draftsStore(cfg).html(id); doc = h && parse(h.html); } catch {}
    if (doc) {
      const inside = (a) => { const n = findNode(doc, a); return !!n && ancestors(n).some((x) => attr(x, "data-sk-option") != null); };
      without = ops.filter((o) => { const ps = pagesOf(o); return ps && ps.includes(base) && !ps.includes(page) && anchorsOf(o).some((a) => a.page === base && inside(a)); }).map((o) => o.id);
    }
  }
  const skip = new Set(without);
  return { ops: forPage(ops, page, base).filter((o) => !skip.has(o.id)), base, section, without };
}

export const draftHref = (d, base = "/") => `${base.replace(/\/?$/, "/")}${d.page}?sk-draft=${d.id}`;
/** the draft's id an address asks for, or null */
export const draftOf = (url) => { const m = /[?&]sk-draft=([a-z0-9][a-z0-9-]{0,60})(?=&|#|$)/.exec(String(url || "")); return m ? m[1] : null; };

/** the draft's own head: the page's name for the prototype, its stylesheet last, and a listener that reloads it when an
 *  agent edits its files; the <html> tag says which draft it is, so its styles can be scoped to it */
export function dress(html, { id, style = null, client = null }) {
  const head = /<head(\s[^>]*)?>/i.exec(html);
  const top = `<meta name="sk-page" content="draft:${escAttr(id)}">`;
  let out = head ? html.slice(0, head.index + head[0].length) + "\n" + top + html.slice(head.index + head[0].length) : top + html;
  // a classic script (Vite rewrites inline module scripts into modules of the page's own file, shared with the original)
  const reload = client ? `<script data-sk-draft-reload>import(${JSON.stringify(client)}).then((v) => v.createHotContext("/@site-kit/draft").on("site-kit:draft", (d) => { if (d && d.id === ${JSON.stringify(id)}) location.reload(); })).catch(() => {});</script>\n` : "";
  if (style || reload) out = out.replace(/<\/head>/i, `${style ? `<link rel="stylesheet" href="${escAttr(style)}" data-sk-draft-style>\n` : ""}${reload}</head>`);
  out = out.replace(/<html(\s|>)/i, `<html data-sk-draft="${escAttr(id)}"$1`);
  return out;
}

const MIME = { ".css": "text/css; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif", ".svg": "image/svg+xml", ".gif": "image/gif" };
const watching = new WeakSet();

/** the Vite middleware's part (studio/vite.js). path "<id>/…": /__studio/draft/<id>/ redirects to the draft's address,
 *  /__studio/draft/<id>/style.css (and pictures) are its own files; path null: the draft at its address,
 *  /<page>?sk-draft=<id> */
export async function serve({ server, req, res, path, cfg }) {
  const viteRoot = server.config.root;
  knowRoot(cfg.root, viteRoot);
  const store = draftsStore(cfg, { viteRoot });
  if (!watching.has(server)) { watching.add(server); reloadOnChange(server, store); }
  const base = (server.config.base || "/").replace(/\/?$/, "/");
  const send = (code, type, body) => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
  const go = (to) => { res.writeHead(302, { location: to, "cache-control": "no-store" }); res.end(); };
  const url = new URL(req.url || "/", "http://x");
  const id = path == null ? draftOf(req.url) : path.split("/")[0];
  if (!ID.test(id || "")) return send(404, "text/plain; charset=utf-8", "no such draft");
  const rest = path == null ? null : path.split("/").slice(1).join("/");
  try {
    if (rest) {                                                             // the draft's own files (its style.css, pictures)
      const f = resolve(store.dir, id, rest);
      if (rest === "index.html" || !f.startsWith(resolve(store.dir, id) + sep) || !MIME[extname(f)] || !existsSync(f)) return send(404, "text/plain; charset=utf-8", "not found");
      return send(200, MIME[extname(f)], readFileSync(f));
    }
    const d = store.get(id);
    if (!d) return send(404, "text/html; charset=utf-8", `<!doctype html><meta charset="utf-8"><title>No draft</title><p style="font:14px system-ui;padding:2em">No draft «${esc(id)}» (site-kit ${SLUG} options).</p>`);
    // at its address (any other one, and /__studio/draft/<id>/, is sent there, with the rest of the query kept)
    const want = base + d.page;
    if (path != null || url.pathname !== want) {
      const q = new URLSearchParams(url.search); q.delete("sk-draft");
      const more = q.toString();
      return go(`${want}?sk-draft=${id}${more ? "&" + more : ""}`);
    }
    const r = store.html(id);
    if (!r) return send(404, "text/plain; charset=utf-8", "the draft has no page");
    const style = d.files.includes("style.css") ? `${ROUTE}draft/${id}/style.css?v=${Math.round(statSync(join(store.dir, id, "style.css")).mtimeMs)}` : null;
    let html = dress(r.html, { id, style, client: base + "@vite/client" });
    // the site's own HTML plugins (icons, inlined scripts, the typesetter) and the studio's prototype applier, as for
    // the page itself: the url is the page's file as Vite's index middleware names it (a new page: the page its layout
    // came from, at the same depth, whose file exists)
    const file = d.kind === "page" ? d.from || "" : d.page;
    html = await server.transformIndexHtml("/" + file + "index.html", html, req.originalUrl || req.url);
    return send(200, "text/html; charset=utf-8", html);
  } catch (e) {
    server.config.logger.warn(`${SLUG}: draft ${id}: ${e.message}`);
    return send(500, "text/html; charset=utf-8", `<!doctype html><meta charset="utf-8"><title>Draft</title><pre style="font:13px ui-monospace;padding:2em;white-space:pre-wrap">${esc(e.message)}</pre>`);
  }
}

/** a draft's file changed (an agent edited it): its open pages reload. Vite's own reload names files inside its root
 *  only, and the drafts live outside it; the page's listener (dress) reloads on the draft's own id, so the original's
 *  frames and the board stay as they are */
function reloadOnChange(server, store) {
  const prefix = store.dir + sep;
  const on = (file) => {
    if (!file.startsWith(prefix)) return;
    const [id, name] = file.slice(prefix.length).split(sep);
    if (!ID.test(id) || !name || name === "draft.json" || name.endsWith(".tmp")) return;   // seen, kept: the page is the same
    server.ws.send({ type: "custom", event: "site-kit:draft", data: { id, file: name } });
  };
  server.watcher.on("change", on);
  server.watcher.on("add", on);
}
