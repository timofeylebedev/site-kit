// The layers' tree, without the page around it: which elements are layers, how repeats group, the keys that keep a
// node's open state across rebuilds, the rows a tree shows, the search, where a drop lands and what a screen-size mark
// says. Plain functions on DOM elements (no imports, no globals), so Node tests drive them with a small fake DOM.

/** tags that are never layers: what the page loads, not what it shows */
export const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "LINK", "META", "NOSCRIPT", "TEMPLATE", "TITLE", "BASE", "HEAD", "BR", "WBR", "SOURCE", "TRACK"]);
/** elements that cannot hold a dropped layer (void elements, replaced content, an SVG drawing) */
const LEAF_TAGS = new Set(["IMG", "INPUT", "TEXTAREA", "SELECT", "VIDEO", "AUDIO", "IFRAME", "CANVAS", "SVG", "HR", "EMBED", "OBJECT", "PICTURE"]);

const attr = (el, n) => (el.getAttribute ? el.getAttribute(n) : null);
const tagOf = (el) => String(el.tagName || "").toUpperCase();

/** the studio's own nodes in a page (the prototype's payload, its styles, the applier) */
export function isStudioNode(el) {
  const id = attr(el, "id") || "";
  return id.startsWith("sk-") || el.hasAttribute?.("data-sk-proto") || el.hasAttribute?.("data-sk-tokens") || el.hasAttribute?.("data-sk-preview") || el.hasAttribute?.("data-sk-studio");
}
/** an element the layers show */
export const isLayer = (el) => !!el && el.nodeType === 1 && !SKIP_TAGS.has(tagOf(el)) && !isStudioNode(el);
/** an element a layer can be dropped into */
export const canHold = (el) => isLayer(el) && !LEAF_TAGS.has(tagOf(el)) && !(el.namespaceURI && /svg/i.test(el.namespaceURI));

/** the layers among an element's children (an SVG is one layer: its drawing is not) */
export function layerKids(el) {
  if (!el || tagOf(el) === "SVG" || (el.namespaceURI && /svg/i.test(el.namespaceURI) && tagOf(el) !== "SVG")) return [];
  return [...(el.children || [])].filter(isLayer);
}

/** the signature of an element among its siblings: its source key, else its tag and classes; what a prototype op made
 *  goes by the op */
const sigOf = (el) => {
  const p = attr(el, "data-sk-p");
  if (p) return "p:" + p;
  const k = attr(el, "data-sk-k");
  if (k) return k;
  return tagOf(el).toLowerCase() + "." + [...(el.classList || [])].sort().join(".");
};

/** a node of the tree: an element, or a group of repeats (siblings with the same source key) */
function node(el, parent, key, depth) { return { el, parent, key, depth, kids: null, group: false, members: null }; }

/** the child nodes of a node (built once, on first need): consecutive siblings with the same data-sk-k (two or more)
 *  are one group «25 × card»; a group's kids are its members. `index` (a WeakMap) learns element → node. */
export function kidsOf(n, index) {
  if (n.kids) return n.kids;
  if (n.group) {
    n.kids = n.members.map((el, i) => { const m = node(el, n, n.key + "/" + (attr(el, "data-sk-ik") || attr(el, "data-sk-p") || i), n.depth + 1); index?.set(el, m); return m; });
    return n.kids;
  }
  const els = layerKids(n.el), out = [], seen = new Map();
  for (let i = 0; i < els.length; i++) {
    const el = els[i], k = attr(el, "data-sk-k");
    let j = i + 1;
    // a run of repeats: the same source key, and not a copy a prototype op made (it stays its own layer)
    if (k && !attr(el, "data-sk-p")) while (j < els.length && attr(els[j], "data-sk-k") === k && !attr(els[j], "data-sk-p")) j++;
    const sig = sigOf(el), c = seen.get(sig) || 0;
    seen.set(sig, c + 1);
    if (j - i >= 2) {
      const g = node(null, n, n.key + "/g:" + sig + "#" + c, n.depth + 1);
      g.group = true; g.members = els.slice(i, j);
      out.push(g);
      i = j - 1;
      continue;
    }
    const own = attr(el, "data-sk-ik");
    const m = node(el, n, n.key + "/" + sig + "#" + (own || c), n.depth + 1);
    index?.set(el, m);
    out.push(m);
  }
  n.kids = out;
  return out;
}

/** the root of a page's tree: its <body> (not itself a row) */
export function rootOf(body) { const r = node(body, null, "", -1); return r; }

/** a node has children to show */
export const hasKids = (n) => (n.group ? n.members.length > 0 : layerKids(n.el).length > 0);

/** the rows of a tree: depth first, a node's kids only when it is open (open: Set of keys) or when `force` says so */
export function rowsOf(root, open, index, { force = null, only = null } = {}) {
  const rows = [];
  const walk = (n) => {
    for (const k of kidsOf(n, index)) {
      if (only && !only.has(k)) continue;
      rows.push(k);
      if ((force ? force.has(k) : open.has(k.key)) && hasKids(k)) walk(k);
    }
  };
  walk(root);
  return rows;
}

/** every node below a node (building them all) */
export function allBelow(n, index, out = []) {
  for (const k of kidsOf(n, index)) { out.push(k); allBelow(k, index, out); }
  return out;
}

/** the chain of nodes from the root's kid down to the element's node (building what is needed), or null when the
 *  element is not in this tree; a member of a group comes after its group */
export function pathTo(root, el, index) {
  const chain = [];
  for (let x = el; x && x !== root.el; x = x.parentElement) { if (!x.parentElement) return null; chain.unshift(x); }
  if (!chain.length) return null;
  const out = [];
  let cur = root;
  for (const x of chain) {
    if (!isLayer(x)) return null;
    const kids = kidsOf(cur, index);
    let hit = kids.find((k) => k.el === x);
    if (!hit) {
      const g = kids.find((k) => k.group && k.members.includes(x));
      if (!g) return null;
      out.push(g);
      hit = kidsOf(g, index).find((k) => k.el === x);
    }
    if (!hit) return null;
    out.push(hit);
    cur = hit;
  }
  return out;
}

/** the words a search looks in: the name, the classes, the tag and the element's own text (a leaf's) */
export function haystack(el, name) {
  const own = el.children && el.children.length ? "" : (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 200);
  return [name, [...(el.classList || [])].join(" "), tagOf(el).toLowerCase(), own].join(" ").toLowerCase();
}

/** a search over the whole tree: { hits: Set<node>, show: Set<node> (hits and their ancestors), open: Set<node> (the
 *  nodes with a hit below them: shown open) } */
export function search(root, query, nameOf, index) {
  const q = String(query || "").trim().toLowerCase();
  const hits = new Set(), show = new Set(), open = new Set();
  if (!q) return { hits, show, open };
  const words = q.split(/\s+/);
  for (const n of allBelow(root, index)) {
    const hay = n.group ? haystack(n.members[0], nameOf(n.members[0], n)) : haystack(n.el, nameOf(n.el, n));
    if (words.every((w) => hay.includes(w))) {
      hits.add(n);
      show.add(n);
      for (let p = n.parent; p && p !== root; p = p.parent) { show.add(p); open.add(p); }
    }
  }
  return { hits, show, open };
}

/** the next layer sibling of an element that is a layer (where «after it» lands: before that one, or at the end) */
export function nextLayer(el) {
  let n = el.nextElementSibling;
  while (n && !isLayer(n)) n = n.nextElementSibling;
  return n || null;
}

/** where a drop lands, for the row under the pointer and the pointer's place in it (0 top … 1 bottom):
 *  { parent, before, mode: "before" | "after" | "into", line: depth of the insertion line } or null */
export function dropAt(row, frac, { open = false, dragged = null } = {}) {
  if (!row) return null;
  let parent, before, mode, depth = row.depth;
  if (row.group) {
    const first = row.members[0], last = row.members[row.members.length - 1];
    parent = first.parentElement;
    if (frac < 0.5 || open) { before = first; mode = "before"; } else { before = nextLayer(last); mode = "after"; }
  } else {
    const el = row.el, holds = canHold(el);
    if (holds && frac >= 0.25 && frac <= 0.75) { parent = el; before = null; mode = "into"; depth = row.depth + 1; }
    else if (frac < (holds ? 0.25 : 0.5)) { parent = el.parentElement; before = el; mode = "before"; }
    else if (holds && open && layerKids(el).length) { parent = el; before = layerKids(el)[0]; mode = "before"; depth = row.depth + 1; }
    else { parent = el.parentElement; before = nextLayer(el); mode = "after"; }
  }
  if (!parent || !isLayer(parent) && tagOf(parent) !== "BODY") return null;
  if (dragged) {
    // never into itself or below itself; nothing to do when it lands where it is
    for (let p = parent; p; p = p.parentElement) if (p === dragged) return null;
    if (before === dragged) return null;
    if (dragged.parentElement === parent && nextLayer(dragged) === before) return null;
  }
  return { parent, before: before || null, mode, depth };
}

/** what a screen-size mark says, from where an element shows: [{ w, shown }] over the frames of its page (live ones);
 *  null when it shows (or hides) in all of them */
export function screensMark(list) {
  const shown = list.filter((x) => x.shown).map((x) => x.w), hidden = list.filter((x) => !x.shown).map((x) => x.w);
  if (!shown.length || !hidden.length) return null;
  const sMin = Math.min(...shown), sMax = Math.max(...shown), hMin = Math.min(...hidden), hMax = Math.max(...hidden);
  const ws = (a) => [...new Set(a)].sort((x, y) => x - y).join(", ");
  const title = `Shown at ${ws(shown)} · hidden at ${ws(hidden)} (the live frames of this page)`;
  if (sMin > hMax) return { text: `from ${sMin}`, title };
  if (sMax < hMin) return { text: `up to ${sMax}`, title };
  return { text: "some screens", title };
}

/** the kind of a layer, for its icon: text, image, svg, link, button, list, container */
export function kindOf(el) {
  const t = tagOf(el);
  if (t === "SVG") return "svg";
  if (t === "IMG" || t === "PICTURE" || t === "VIDEO" || t === "CANVAS") return "image";
  if (t === "A") return "link";
  if (t === "BUTTON" || t === "INPUT" || t === "SELECT" || t === "TEXTAREA" || t === "LABEL" && layerKids(el).some((k) => tagOf(k) === "INPUT")) return "button";
  const kids = layerKids(el);
  const text = (el.textContent || "").trim();
  if (text && (!kids.length || /^(P|H[1-6]|SPAN|STRONG|EM|B|I|SMALL|LABEL|LI|DT|DD|FIGCAPTION|BLOCKQUOTE|TIME)$/.test(t) && kids.every((k) => /^(SPAN|STRONG|EM|B|I|SMALL|BR|WBR|TIME|ABBR|SUP|SUB|MARK)$/.test(tagOf(k)) && !layerKids(k).length))) return "text";
  return "container";
}
