// Selection and structure on the canvas, the rules alone (studio/app/structure.js draws and sends them): which elements
// a marquee takes, which way a container lays out its children, where a dragged element would land, the labels of the
// prototype's steps and the HTML that goes on the clipboard. Plain DOM, no studio state, so a test can load it in a bare
// page and the layers panel can ask the same questions.

const SKIP = new Set(["script", "style", "template", "link", "meta", "noscript", "br", "wbr", "head", "title", "base", "source", "track"]);
/** elements that hold no children of their own on a page: a drop lands beside them, never inside */
const VOID = new Set(["img", "input", "hr", "svg", "video", "audio", "iframe", "canvas", "textarea", "select", "picture", "object", "embed", "meter", "progress"]);
/** text-level elements: a box dropped in the middle of a link or a heading goes beside it, not into its words */
const PHRASING = new Set(["a", "span", "button", "label", "em", "strong", "b", "i", "small", "code", "p", "h1", "h2", "h3", "h4", "h5", "h6", "sup", "sub", "time", "abbr", "q", "s", "u", "mark", "bdi", "kbd"]);
const HTML_NS = "http://www.w3.org/1999/xhtml";

/** an element the page lays out: an HTML element that is not a script, a style, a template… */
export const isBox = (el) => !!el && el.nodeType === 1 && (el.namespaceURI === HTML_NS || el.localName === "svg");
const skipped = (el) => SKIP.has(el.localName) || !isBox(el);

/** shown: a box with a size, not hidden by visibility */
export function shown(el) {
  const r = el.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return false;
  const win = el.ownerDocument.defaultView;
  const cs = win.getComputedStyle(el);
  return cs.visibility !== "hidden" && cs.visibility !== "collapse";
}
/** in the flow of its parent: shown, not taken out by absolute or fixed position */
function inFlow(el) {
  if (skipped(el) || !shown(el)) return false;
  const p = el.ownerDocument.defaultView.getComputedStyle(el).position;
  return p !== "absolute" && p !== "fixed";
}
const clips = (el) => { const cs = el.ownerDocument.defaultView.getComputedStyle(el); return cs.overflowX !== "visible" || cs.overflowY !== "visible"; };

/** the children of an element a person would walk through (Enter, Tab, layers): shown boxes, scripts left out */
export const childrenOf = (el) => [...el.children].filter((c) => !skipped(c));
/** has children to enter: what ⌘V pastes into and Enter steps down to */
export const enterable = (el) => !!el && !VOID.has(el.localName) && childrenOf(el).length > 0;

/**
 * The elements a marquee takes in a document: every shown element whose box lies inside the rectangle (in the
 * document's viewport coordinates, { left, top, right, bottom }) and whose parent's box does not, in document order.
 * So a marquee round three cards takes the three cards, not their titles and prices, and not the grid (Figma takes the
 * topmost layers inside it the same way). With `view` (the part of the page a frame shows), an element is judged by
 * the part of it in view, and one wholly out of view is never taken: a card taller than the screen is taken by a
 * marquee round what the frame shows of it. A box the view cuts that is more than twice the view's size that way (a
 * long grid, the page's main) is looked into instead: what shows of it is a slice, and the marquee meant its insides.
 * A box that clips its children and misses the rectangle is not looked into.
 * With `from` (the element where a ⌘-drag started inside a frame), only the inside of the deepest element around that
 * point that the marquee does not cover is looked at, as Figma marquees inside the frame a drag starts in: a marquee
 * started in a grid's gap takes its cards, never the grid.
 */
export function marqueePick(doc, rect, view = null, from = null) {
  const out = [], pad = 0.5;
  const clip = (r) => (view ? { left: Math.max(r.left, view.left), top: Math.max(r.top, view.top), right: Math.min(r.right, view.right), bottom: Math.min(r.bottom, view.bottom) } : r);
  const inside = (r) => r.right > r.left && r.bottom > r.top && r.left >= rect.left - pad && r.right <= rect.right + pad && r.top >= rect.top - pad && r.bottom <= rect.bottom + pad;
  const meets = (r) => r.left < rect.right && r.right > rect.left && r.top < rect.bottom && r.bottom > rect.top;
  const tooBig = (r) => !!view && ((r.height > 2 * (view.bottom - view.top) && (r.top < view.top || r.bottom > view.bottom)) || (r.width > 2 * (view.right - view.left) && (r.left < view.left || r.right > view.right)));
  const walk = (el) => {
    for (const c of el.children) {
      if (skipped(c)) continue;
      const r = c.getBoundingClientRect();
      const sized = r.width > 0 && r.height > 0 && r.width * r.height >= 4;      // not a 1px text for screen readers
      if (sized && inside(clip(r)) && !tooBig(r) && shown(c)) { out.push(c); continue; }
      if (c.localName === "svg") continue;
      // its children may stand outside it (positioned, overflowing, display: contents): look inside unless it clips
      if (!sized || meets(r) || !clips(c)) walk(c);
    }
  };
  let root = doc.body;
  if (from && doc.body && doc.body.contains(from)) {
    root = from;
    while (root !== doc.body && (skipped(root) || (inside(clip(root.getBoundingClientRect())) && !tooBig(root.getBoundingClientRect())))) root = root.parentElement;
  }
  if (root) walk(root);
  return out;
}

/**
 * Which way a container lays out its children: { axis: "x" | "y", rev }. Read from where the children are first (two
 * children side by side on one line: a row, also one that wraps, a grid, a row-reverse), from its computed style for a
 * lone child.
 */
export function flowOf(parent) {
  const kids = childrenOf(parent).filter(inFlow);
  if (kids.length >= 2) {
    const rs = kids.map((k) => k.getBoundingClientRect());
    let row = false, back = 0, fwd = 0;
    for (let i = 0; i + 1 < rs.length; i++) {
      const a = rs[i], b = rs[i + 1];
      const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (overlap > 0.5 * Math.min(a.height, b.height)) { row = true; if (b.left < a.left) back++; else fwd++; }
    }
    if (row) return { axis: "x", rev: back > fwd };
    return { axis: "y", rev: rs[rs.length - 1].top < rs[0].top };
  }
  const cs = parent.ownerDocument.defaultView.getComputedStyle(parent);
  if (/flex/.test(cs.display)) return { axis: /row/.test(cs.flexDirection) ? "x" : "y", rev: /reverse/.test(cs.flexDirection) };
  if (/grid/.test(cs.display)) return { axis: (cs.gridTemplateColumns || "").trim().split(/\s+/).length > 1 && !/column/.test(cs.gridAutoFlow) ? "x" : "y", rev: false };
  const kid = kids[0];
  const d = kid ? kid.ownerDocument.defaultView.getComputedStyle(kid).display : "block";
  return { axis: /^inline/.test(d) ? "x" : "y", rev: false };
}

/** can hold a dropped box in its middle: not a void or text-level element */
export const holds = (el) => !!el && !VOID.has(el.localName) && !PHRASING.has(el.localName) && isBox(el);

const rectOf = (el) => el.getBoundingClientRect();
/** the next and previous siblings in the flow, the dragged ones left out */
function sib(el, step, skip) { let n = el[step]; while (n && (skipped(n) || skip(n))) n = n[step]; return n; }

/**
 * Where a box dragged over a document at (x, y) (viewport coordinates) would land:
 *   { parent, before, into, line: { x, y, w, h, axis } | null, box }   (box: the parent's rectangle)
 * Over the edge of an element (a quarter of it, along its parent's flow; half for one that holds nothing): before or
 * after it. Over the middle of a container: into it, beside the child nearest the pointer, or at its end when it is
 * empty. Never into the dragged elements themselves. null where nothing can take it.
 */
export function dropAt(doc, x, y, dragged = []) {
  const isDragged = (n) => dragged.some((d) => d === n || d.contains(n));
  let h = (doc.elementsFromPoint(x, y) || []).find((n) => !isDragged(n) && n.localName !== "html") || doc.body;
  while (h && h !== doc.body && (skipped(h) || h.namespaceURI !== HTML_NS)) h = h.parentElement;   // inside an svg: the svg's box
  if (!h) return null;
  // over one of the dragged boxes' own kind (an li over an li whose link fills it): beside that one, never into it
  const kin = (n) => dragged.some((d) => d.localName === n.localName && (d.dataset?.skK ? d.dataset.skK === n.dataset?.skK : d.className === n.className));
  for (let n = h; n && n !== doc.body; n = n.parentElement) if (kin(n)) { h = n; break; }
  const parent = h.parentElement;
  if (h === doc.body || !parent || parent === doc.documentElement) return into(h, x, y, isDragged);
  const f = flowOf(parent), r = rectOf(h);
  const pos = f.axis === "x" ? (x - r.left) / (r.width || 1) : (y - r.top) / (r.height || 1);
  const opens = holds(h) && !kin(h);
  const edge = opens ? 0.25 : 0.5;
  if (opens && pos > edge && pos < 1 - edge) return into(h, x, y, isDragged);
  let after = pos >= 0.5;
  if (f.rev) after = !after;
  return beside(parent, h, after, f, isDragged);
}

function into(h, x, y, isDragged) {
  const kids = childrenOf(h).filter((k) => !isDragged(k) && inFlow(k));
  if (!kids.length) return { parent: h, before: null, into: true, line: null, box: rectOf(h) };
  // the child nearest the pointer, then its side
  let best = null, bd = Infinity;
  for (const k of kids) {
    const r = rectOf(k);
    const dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom), d = Math.hypot(dx, dy);
    if (d < bd) { bd = d; best = k; }
  }
  const f = flowOf(h), r = rectOf(best);
  let after = f.axis === "x" ? x > r.left + r.width / 2 : y > r.top + r.height / 2;
  if (f.rev) after = !after;
  return { ...beside(h, best, after, f, isDragged), into: true };
}

function beside(parent, ref, after, f, isDragged) {
  const next = sib(ref, "nextElementSibling", isDragged), prev = sib(ref, "previousElementSibling", isDragged);
  const before = after ? next : ref;
  // the line: on the ref's edge, in the middle of the gap when the neighbour on that side is on the same line
  const r = rectOf(ref), n = after ? next : prev;
  const nr = n && inFlow(n) ? rectOf(n) : null;
  let line;
  const vis = f.rev ? !after : after;                      // the visual side (row-reverse puts «after» on the left)
  if (f.axis === "x") {
    let lx = vis ? r.right : r.left;
    if (nr && Math.min(r.bottom, nr.bottom) - Math.max(r.top, nr.top) > 0) lx = vis ? (r.right + nr.left) / 2 : (nr.right + r.left) / 2;
    line = { axis: "x", x: lx, y: r.top, w: 0, h: r.height };
  } else {
    let ly = vis ? r.bottom : r.top;
    if (nr && Math.min(r.right, nr.right) - Math.max(r.left, nr.left) > 0) ly = vis ? (r.bottom + nr.top) / 2 : (nr.bottom + r.top) / 2;
    line = { axis: "y", x: r.left, y: ly, w: r.width, h: 0 };
  }
  return { parent, before, into: false, line, box: rectOf(parent) };
}

/** moving these elements, in this order, to (parent, before) changes nothing */
export function isNoop(dragged, parent, before) {
  const kids = [...parent.children];
  if (!dragged.every((d) => d.parentElement === parent)) return false;
  const rest = kids.filter((k) => !dragged.includes(k));
  const i = before ? rest.indexOf(before) : rest.length;
  if (i < 0) return false;
  const next = [...rest.slice(0, i), ...dragged, ...rest.slice(i)];
  return next.every((k, j) => k === kids[j]);
}

/** the elements of a list that no other element of it contains, in document order */
export function topmost(els) {
  const list = [...new Set(els)].filter(Boolean);
  return list.filter((el) => !list.some((o) => o !== el && o.contains(el)))
    .sort((a, b) => (a === b ? 0 : a.compareDocumentPosition(b) & 4 ? -1 : 1));
}

/** where the selection goes after these elements are deleted: the next sibling, else the previous, else the parent */
export function afterDelete(els) {
  const gone = (n) => els.some((d) => d === n || d.contains(n));
  const last = els[els.length - 1];
  if (!last) return null;
  const ok = (n) => n && !gone(n) && shown(n);
  let n = last.nextElementSibling;
  while (n && (skipped(n) || !ok(n))) n = n.nextElementSibling;
  if (n) return n;
  n = els[0].previousElementSibling;
  while (n && (skipped(n) || !ok(n))) n = n.previousElementSibling;
  if (n) return n;
  let p = last.parentElement;
  while (p && gone(p)) p = p.parentElement;
  return p && p.localName !== "html" ? p : null;
}

/** a prototype step's words: «hero › link duplicated», «card moved into catalog › grid», «2 elements deleted» */
export function labelFor(verb, names, { into = null } = {}) {
  const list = [].concat(names).filter((n) => n != null);
  const what = list.length === 1 ? list[0] : `${list.length} elements`;
  return `${what} ${verb}${into ? ` into ${into}` : ""}`;
}

/** an element's HTML for a note or a chat: the studio's own attributes (the source map, the prototype's marks) left out */
export function cleanHtml(el) {
  const c = el.cloneNode(true);
  for (const n of [c, ...c.querySelectorAll("*")]) for (const a of [...n.attributes]) if (/^data-sk(-|$)/.test(a.name)) n.removeAttribute(a.name);
  return c.outerHTML;
}
