// Anchors: which element a change, a comment or a selection belongs to (CONTRACTS.md §2). The one place that makes and
// resolves them, used by the studio's page, by the applier in every page the dev server serves (served to it as a
// classic script: studio/vite.js strips the `export`s), and by the server in a headless page. No DOM at import time.
//
// An element is named by what the source map wrote on it (studio/srcmap): its key (data-sk-k: file, function, tag and
// classes, place), the data items around it (data-sk-item, data-sk-ik) and its place among the elements of the page
// with the same key and items. So a change stays on «КОНТАКТЫ» when a line is added above it in the template or the
// links are reordered in the data. An element a prototype op made carries data-sk-p="<op id>:<n>" (its descendants
// "<op id>:<n>/<i>") and is named by that. An element a script wrote has none of these: a CSS path names it.

export const ATTR = { loc: "data-sk", key: "data-sk-k", item: "data-sk-item", ik: "data-sk-ik", made: "data-sk-p", style: "data-sk-s", place: "data-sk-n" };

/** classes that say a state, not what the element is */
export const STATE_CLASS = /^(is-|has-|js-)|active|open|hover|focus|on$|off$|current|visible|hidden|selected|checked/;

const esc = (doc, s) => ((doc.defaultView && doc.defaultView.CSS) || globalThis.CSS).escape(s);

/** the data items around an element, outermost first: [{ ptr, ik }] */
export function itemsOf(el) {
  const out = [];
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (n.hasAttribute(ATTR.item)) out.unshift({ ptr: n.getAttribute(ATTR.item), ik: n.getAttribute(ATTR.ik) || null });
  return out;
}
/** the list an item is in: its pointer without the last step ("data/site.json#/hero/links") */
const listOf = (ptr) => String(ptr || "").replace(/\/[^/]*$/, "");
/** the same items: by the item's own key in the same list where both have one (reordering keeps it), else by pointer */
export function sameItems(a = [], b = []) {
  if (a.length !== b.length) return false;
  return a.every((x, i) => { const y = b[i]; return x.ik && y.ik ? x.ik === y.ik && listOf(x.ptr) === listOf(y.ptr) : x.ptr === y.ptr; });
}
/** inside an element a prototype op made (its own key and items are a copy's, not the original's) */
const madeRoot = (el) => (el.closest ? el.closest(`[${ATTR.made}]`) : null);

/** the elements of a document with this key and these items, in document order, leaving out what ops made */
function candidates(doc, k, items) {
  let list;
  try { list = doc.querySelectorAll(`[${ATTR.key}="${esc(doc, k)}"]`); } catch { return []; }
  return [...list].filter((el) => !madeRoot(el) && sameItems(itemsAt(el), items));
}

/** each source-mapped element's place among its own (n) and the data items around it, as the page came from the
 *  server, stamped before any op changes the DOM (the applier, once per document). A move or a delete of a sibling
 *  with the same key then shifts no anchor, and an element moved into another item's markup keeps its own items: n
 *  and items are the source's, as the server reads them too (drafts.mjs, proto/real.mjs). Elements an op made are left
 *  out. The document also remembers which (key, items, place) it had, so an anchor whose element an op took away
 *  finds nothing rather than a neighbour. */
const groupOf = (k, items) => k + "\n" + items.map((x) => (x.ik ? listOf(x.ptr) + "|" + x.ik : x.ptr)).join(">");
const STAMP = "__skStamp";
export function stampPlaces(doc) {
  const seen = new Map(), items = new WeakMap(), had = new Set();
  for (const el of doc.querySelectorAll(`[${ATTR.key}]`)) {
    if (madeRoot(el)) continue;
    const its = itemsOf(el), g = groupOf(el.getAttribute(ATTR.key), its), n = seen.get(g) || 0;
    seen.set(g, n + 1);
    el.setAttribute(ATTR.place, String(n));
    items.set(el, its); had.add(g + "\n" + n);
  }
  try { Object.defineProperty(doc, STAMP, { value: { items, had }, configurable: true }); } catch {}
}
const placeOf = (el) => { const v = el.getAttribute(ATTR.place); return v == null || v === "" ? null : +v; };
/** the items an element had in the source (stamped), else the ones around it now */
const itemsAt = (el) => (el.ownerDocument && el.ownerDocument[STAMP] && el.ownerDocument[STAMP].items.get(el)) || itemsOf(el);

/** a CSS path that finds this element (and only it) in its page: the fallback, and a script-written element's name */
export function pathOf(el) {
  const doc = el.ownerDocument;
  const unique = (sel) => { try { const all = doc.querySelectorAll(sel); return all.length === 1 && all[0] === el; } catch { return false; } };
  if (el.id && unique("#" + esc(doc, el.id))) return "#" + esc(doc, el.id);
  const parts = [];
  for (let node = el; node && node.nodeType === 1 && node !== doc.documentElement; node = node.parentElement) {
    if (node.id && node !== el && unique("#" + esc(doc, node.id))) { parts.unshift("#" + esc(doc, node.id)); break; }
    const tag = node.tagName.toLowerCase();
    const cls = [...node.classList].filter((c) => !STATE_CLASS.test(c)).slice(0, 2);
    let part = tag + cls.map((c) => "." + esc(doc, c)).join("");
    const parent = node.parentElement;
    if (parent) {
      const same = [...parent.children].filter((k) => k.tagName === node.tagName && cls.every((c) => k.classList.contains(c)));
      if (same.length > 1) part += `:nth-of-type(${[...parent.children].filter((k) => k.tagName === node.tagName).indexOf(node) + 1})`;
    }
    parts.unshift(part);
    if (unique(parts.join(" > "))) return parts.join(" > ");
  }
  return parts.join(" > ");
}

const textOf = (el) => (el.textContent || el.getAttribute("aria-label") || el.getAttribute("alt") || "").trim().replace(/\s+/g, " ").slice(0, 60);

/** the anchor of an element on a page */
export function anchorOf(el, page = "") {
  const made = el.getAttribute(ATTR.made);
  const k = el.getAttribute(ATTR.key);
  const items = itemsAt(el);
  let n = 0;
  if (k && !madeRoot(el)) { n = placeOf(el) ?? candidates(el.ownerDocument, k, items).indexOf(el); if (n < 0) n = 0; }
  return {
    page,
    k: made ? null : k || null,
    src: el.getAttribute(ATTR.loc) || null,
    items,
    n,
    p: made || null,
    path: pathOf(el),
    tag: el.tagName.toLowerCase(),
    classes: [...el.classList].filter((c) => !STATE_CLASS.test(c)),
    text: textOf(el),
  };
}

/** the element an anchor names in a document, or null */
export function find(doc, a) {
  if (!a || !doc) return null;
  // an element an op made is that op's, or nothing: when its op is not applied (undone, taken away), no look-alike may
  // stand in for it (a delete of a copy would take the original)
  if (a.p) { try { return doc.querySelector(`[${ATTR.made}="${esc(doc, a.p)}"]`); } catch { return null; } }
  if (a.k) {
    const c = candidates(doc, a.k, a.items || []), n = a.n || 0;
    // the one with the anchor's text, when the place now names another (a helper's elements told apart by place: one
    // more written above it in the source shifts every place after it)
    const byText = () => { if (!a.text) return null; const t = c.filter((el) => textOf(el) === a.text); return t.length === 1 ? t[0] : null; };
    const confirm = (hit) => (a.text && textOf(hit) !== a.text && byText()) || hit;
    const stamp = doc[STAMP];
    if (c.length && placeOf(c[0]) != null) {
      const hit = c.find((el) => placeOf(el) === n);
      if (hit) return confirm(hit);
      // the page had it when it loaded and an op has taken it away since: nothing, never a neighbour
      if (stamp && stamp.had.has(groupOf(a.k, a.items || []) + "\n" + n)) return null;
      const t = byText(); if (t) return t;
    } else if (c.length) {
      if (c[n]) return confirm(c[n]);
      if (c.length === 1) return c[0];
    } else if (stamp && stamp.had.has(groupOf(a.k, a.items || []) + "\n" + n)) return null;
  }
  if (a.path && !a.p) {
    try { const el = doc.querySelector(a.path); if (el && !madeRoot(el) && (!a.tag || el.tagName.toLowerCase() === a.tag)) return el; } catch {}
  }
  // what it looked like: the same tag, classes and text (a template edited since, so the key moved)
  if (a.tag) {
    let list = [];
    try { list = [...doc.querySelectorAll(a.tag + (a.classes || []).map((c) => "." + esc(doc, c)).join(""))]; } catch {}
    const hit = list.filter((el) => !madeRoot(el) && (!a.text || textOf(el) === a.text));
    if (hit.length === 1) return hit[0];
  }
  return null;
}

/** every element an anchor could mean (the same key and items, any place): the same thing repeated */
export function findAll(doc, a) {
  if (!a || !doc) return [];
  if (a.k) return candidates(doc, a.k, a.items || []);
  const one = find(doc, a);
  return one ? [one] : [];
}

/** two anchors name the same element (on the same page) */
export const sameAnchor = (a, b) => !!a && !!b && a.page === b.page && (a.p || b.p ? a.p === b.p : a.k ? a.k === b.k && (a.n || 0) === (b.n || 0) && sameItems(a.items, b.items) : a.path === b.path);

/** the element in words, the way a designer reads it: «hero › link», its text when it has no class, and where a repeat
 *  comes from: { name, repeat: { i, of, from, key } | null, script: bool, made: bool } */
export function describe(el) {
  const cls = [...el.classList].filter((c) => !STATE_CLASS.test(c));
  const bem = cls.find((c) => c.includes("__")) || cls.find((c) => !c.includes("--")) || cls[0];
  let name;
  if (bem) {
    const [block, elem] = bem.split("__");
    name = elem ? `${block} › ${elem.replace(/--.*/, "")}` : block.replace(/--.*/, "");
    const mods = cls.filter((c) => c.includes("--")).map((c) => c.split("--")[1]);
    if (mods.length) name += ` (${mods.join(", ")})`;
  } else {
    const t = el.children.length === 0 ? textOf(el) : "";
    name = t && t.length <= 32 ? `«${t}»` : el.tagName.toLowerCase();
  }
  const made = !!el.getAttribute(ATTR.made) || !!madeRoot(el);
  const script = !el.hasAttribute(ATTR.key) && !made;
  let repeat = null;
  const own = el.getAttribute(ATTR.item);
  if (own) {
    const list = listOf(own), doc = el.ownerDocument;
    let sibs = [];
    try { sibs = [...doc.querySelectorAll(`[${ATTR.item}]`)].filter((x) => listOf(x.getAttribute(ATTR.item)) === list && x.getAttribute(ATTR.key) === el.getAttribute(ATTR.key)); } catch {}
    repeat = { i: sibs.indexOf(el) + 1, of: sibs.length, from: own.split("#")[0], key: el.getAttribute(ATTR.ik) || null };
  }
  return { name, repeat, script, made };
}
