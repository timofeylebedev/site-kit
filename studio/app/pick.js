// The picker (CONTRACTS.md §14; comments 31, 32, 34): the one code that says which element of a frame is under a point.
//
//   pickAt(doc, x, y, { deep }) → Element | null      x, y in the frame page's own CSS pixels
//   pickStyle(doc, on)                                in edit mode: every element hittable, no ::before / ::after
//   pickable(el) → Element                            an element as the studio picks it (svg parts → their svg)
//
// In edit mode a frame's page gets <style data-sk-studio="pick">: every element takes the pointer (a row that lets
// clicks through, `pointer-events: none`, can be picked: comment 32) and no ::before / ::after does (a stretched link's
// ::after no longer hides the card under it). Live mode takes the style out, and the page is as its CSS says.
//
// Deep (⌘-click, comment 34): of every element painted at the point, the deepest in the page's tree; of several as
// deep, the topmost. So what is laid over another (that stretched link, a badge) never hides what is under it.

const STYLE = "*{pointer-events:auto!important}*::before,*::after{pointer-events:none!important}";
const ATTR = "data-sk-studio";

export function pickStyle(doc, on) {
  if (!doc || !doc.documentElement) return;
  let el = doc.querySelector(`style[${ATTR}="pick"]`);
  if (on && !el) { el = doc.createElement("style"); el.setAttribute(ATTR, "pick"); el.textContent = STYLE; (doc.head || doc.documentElement).appendChild(el); }
  else if (!on && el) el.remove();
}

/** an element as the studio picks it: anything inside an <svg> is its outermost <svg>; <html> is the body */
export function pickable(el) {
  if (!el || el.nodeType !== 1) return null;
  const doc = el.ownerDocument;
  if (el === doc.documentElement) return doc.body;
  let svg = null;
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (n.namespaceURI === "http://www.w3.org/2000/svg" && n.localName === "svg") svg = n;
  if (svg) return svg;
  // an element the studio itself puts in the page (its pick style, a held state's style) is never picked
  if (el.hasAttribute && el.hasAttribute(ATTR)) return null;
  return el;
}

const depth = (el) => { let d = 0; for (let n = el; n; n = n.parentElement) d++; return d; };

export function pickAt(doc, x, y, { deep = false } = {}) {
  if (!doc || !doc.documentElement) return null;
  const had = !!doc.querySelector(`style[${ATTR}="pick"]`);
  if (!had) pickStyle(doc, true);                                       // the rule holds even when a caller forgot
  try {
    if (!deep) return pickable(doc.elementFromPoint(x, y));
    const all = doc.elementsFromPoint(x, y).map(pickable).filter(Boolean);
    let best = null, bd = -1;
    for (const el of all) { const d = depth(el); if (d > bd) { best = el; bd = d; } }   // first of the deepest: the topmost
    return best;
  } finally { if (!had) pickStyle(doc, false); }
}
