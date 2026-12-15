// A change to the site's data in a page (comment 47: the Data tab). A data op says that a field of an item of a data
// file now reads otherwise:
//
//   { kind: "data", table, file: "src/data/products.json", ptr?: "/products/3", ik?: "slug=q-optimistic",
//     key?: { field: "id", value: "cf_…" }, field: "name", from: "Q-Optimistic", value: "Q-Optimistic Plus" }
//
// The pages are written from the data at build time, so the page cannot be written again in the browser. What is
// replaced instead: inside every element made from that item (data-sk-item of that file, with its ik or pointer), each
// text and alt / title / aria-label / placeholder that holds the old value; and anywhere in the page, a text, an
// attribute of those or the page's title whose whole trimmed text is the old value (the coffee's own page, a script-
// written bag). Elements the site's scripts write later are caught for as long as the op stays (a MutationObserver).
// Returns undo(): every text and attribute put back, the observer stopped.
//
// Plain functions, no imports: the studio imports this file, the applier has it inlined (its `export`s dropped).
export const DATA_ATTRS = ["alt", "title", "aria-label", "placeholder", "content"];

/** do the elements of this item carry it? data-sk-item "<file>#<ptr>" and data-sk-ik */
export function itemMatches(el, op) {
  const it = el.getAttribute("data-sk-item") || "";
  const i = it.indexOf("#");
  const file = i < 0 ? it : it.slice(0, i), ptr = i < 0 ? "" : it.slice(i + 1);
  if (op.file && file !== op.file) return false;
  const ik = el.getAttribute("data-sk-ik");
  if (op.ik && ik) return ik === op.ik;
  return !!op.ptr && ptr === op.ptr;
}

// The site's typesetter (site-kit/typeset) puts invisible marks into a text where a line may or may not break: a word
// joiner in «Q-⁠Optimistic», a soft hyphen, no-break spaces. The page's text is the data's text with those marks, so the
// old value is looked for with any of them between its letters (and any kind of space for a space).
const DATA_INVIS = "[\\u2060\\u00ad\\u200b]*";
const dataEsc = (c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function looseRe(from, flags = "g") {
  const parts = [...from.trim()].map((c) => (/\s/.test(c) ? "[\\s\\u00a0\\u202f]+" : dataEsc(c)));
  return new RegExp(parts.join(DATA_INVIS), flags);
}
/** the text without the typesetter's marks, spaces as plain spaces */
export const plainText = (s) => String(s).replace(/[\u2060\u00ad\u200b]/g, "").replace(/[\u00a0\u202f]/g, " ");

/** apply data ops to a document; returns undo() */
export function applyData(doc, ops) {
  ops = (ops || []).filter((o) => o && o.kind === "data" && typeof o.from === "string" && o.from.trim() && typeof o.value === "string" && o.from !== o.value);
  const undo = [];
  if (!doc || !ops.length) return () => {};
  const NF = doc.defaultView ? doc.defaultView.NodeFilter : { SHOW_TEXT: 4 };
  const setText = (node, text) => { const was = node.nodeValue; if (was === text) return; node.nodeValue = text; undo.push(() => { if (node.nodeValue === text) node.nodeValue = was; }); };
  const setAttr = (el, name, text) => { const was = el.getAttribute(name); if (was === text) return; el.setAttribute(name, text); undo.push(() => { if (el.getAttribute(name) === text) el.setAttribute(name, was); }); };
  const texts = (root) => { const out = []; const w = doc.createTreeWalker(root, NF.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) { const p = n.parentNode; if (p && /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(p.nodeName)) continue; out.push(n); } return out; };
  const res = new Map(ops.map((op) => [op, looseRe(op.from)]));         // (kept apart: an op is sent as JSON)
  const has = (s, op) => { const re = res.get(op); re.lastIndex = 0; return s != null && re.test(s); };
  const sub = (s, op) => { const re = res.get(op); re.lastIndex = 0; return s.replace(re, () => op.value); };
  const exact = (s, op) => s != null && plainText(s).trim() === plainText(op.from).trim();

  // inside the item's own elements: every occurrence
  const inItem = (root, op) => {
    for (const n of texts(root)) if (has(n.nodeValue, op)) setText(n, sub(n.nodeValue, op));
    for (const el of [root, ...root.querySelectorAll("*")]) for (const a of DATA_ATTRS) { const v = el.getAttribute(a); if (v && has(v, op)) setAttr(el, a, sub(v, op)); }
  };
  // anywhere: the whole text is the old value
  const whole = (root, op) => {
    for (const n of texts(root)) if (exact(n.nodeValue, op)) setText(n, sub(n.nodeValue, op));
    const els = root.nodeType === 1 ? [root, ...root.querySelectorAll("*")] : [...root.querySelectorAll("*")];
    for (const el of els) for (const a of DATA_ATTRS) { const v = el.getAttribute(a); if (exact(v, op)) setAttr(el, a, sub(v, op)); }
  };
  const run = (root) => {
    for (const op of ops) {
      const hosts = root.nodeType === 1 && root.hasAttribute("data-sk-item") ? [root] : [];
      for (const h of [...hosts, ...root.querySelectorAll("[data-sk-item]")]) if (itemMatches(h, op)) inItem(h, op);
      whole(root, op);
    }
  };
  run(doc);
  // the page's title: «Q-Optimistic — QQ Coffee» holds the name
  const was = doc.title;
  let t = was; for (const op of ops) if (has(t, op)) t = sub(t, op);
  if (t !== was) { doc.title = t; undo.push(() => { if (doc.title === t) doc.title = was; }); }

  // what the site's scripts write later (a bag, a card written in the browser)
  let mo = null;
  const MO = doc.defaultView && doc.defaultView.MutationObserver;
  if (MO && doc.body) {
    mo = new MO((list) => {
      for (const m of list) {
        if (m.type === "characterData") { const n = m.target; for (const op of ops) if (exact(n.nodeValue, op)) setText(n, sub(n.nodeValue, op)); continue; }
        for (const n of m.addedNodes) {
          if (n.nodeType === 3) { for (const op of ops) if (exact(n.nodeValue, op)) setText(n, sub(n.nodeValue, op)); }
          else if (n.nodeType === 1) run(n);
        }
      }
    });
    mo.observe(doc.body, { childList: true, subtree: true, characterData: true });
  }
  return () => { if (mo) mo.disconnect(); while (undo.length) { try { undo.pop()(); } catch (e) { /* gone */ } } };
}

/** how many places of a document still say the old value (the test of how far a data op reaches) */
export function dataLeft(doc, from) {
  let n = 0;
  const w = doc.createTreeWalker(doc.body, 4);
  for (let t = w.nextNode(); t; t = w.nextNode()) if (t.nodeValue.indexOf(from) >= 0 && !/^(SCRIPT|STYLE)$/.test(t.parentNode.nodeName)) n++;
  return n;
}
