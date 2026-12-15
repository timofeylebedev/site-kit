// A state held in a frame (CONTRACTS.md §18; comments 35 and 23): the element shows :hover (or focus-visible, active,
// focus-within, checked, open, a state class or attribute) for good, while the person edits it in that state.
//
// The page's own rules for the pseudo-class are copied, in the same @media / @container, with the pseudo-class replaced
// by [data-sk-hold~="<state>"] (for hover, active and focus-within also on an ancestor: `:is([…], :has([…]))`, as a
// real hover matches the ancestors too), and the element is marked. The copies sit right after their originals, so
// the cascade is the code's. Returns release(): everything put back.
//
// Plain functions, no imports and no DOM globals beyond the document given: the studio imports this file, and the
// applier (app/applier.js) has it inlined the way anchor.js is (its `export`s dropped), as __skProto.hold().
export const HOLD_ATTR = "data-sk-hold";
export const HOLD_STATES = ["hover", "focus-visible", "focus", "active", "focus-within", "checked", "open"];
const UP = { hover: true, active: true, "focus-within": true };

/** the selector a held state's rule copy has: `.btn:hover` → `.btn:is([data-sk-hold~="hover"], …)` */
export function holdSelector(selector, state) {
  const sub = UP[state] ? `:is([${HOLD_ATTR}~="${state}"], :has([${HOLD_ATTR}~="${state}"]))` : `[${HOLD_ATTR}~="${state}"]`;
  return String(selector).replace(new RegExp(`:${state}(?![\\w-])`, "g"), sub);
}

/** hold `state` on `el` (an Element of doc); returns release() */
export function holdState(doc, el, state) {
  const undo = [];
  if (!doc || !el || !state) return () => {};
  state = String(state).replace(/^:/, "");
  let m;
  if (state === "checked" || state === "disabled") {
    const was = el[state]; el[state] = true; undo.push(() => { el[state] = was; });
  } else if (state === "open") {
    const was = el.hasAttribute("open"); el.setAttribute("open", ""); undo.push(() => { if (!was) el.removeAttribute("open"); });
  } else if ((m = /^\[([^\]=~|^$*]+)(?:[~|^$*]?=(.*))?\]$/.exec(state))) {
    const name = m[1].trim(), value = m[2] != null ? m[2].replace(/^["']|["']$/g, "") : "";
    const was = el.getAttribute(name); el.setAttribute(name, value);
    undo.push(() => { if (was == null) el.removeAttribute(name); else el.setAttribute(name, was); });
  } else if (state[0] === ".") {
    const cls = state.slice(1), had = el.classList.contains(cls);
    el.classList.add(cls); undo.push(() => { if (!had) el.classList.remove(cls); });
  } else {
    const has = new RegExp(`:${state}(?![\\w-])`);
    const made = [];
    const walk = (list, owner) => {
      for (let i = list.length - 1; i >= 0; i--) {
        const r = list[i];
        if (r.selectorText == null && r.cssRules) { try { walk(r.cssRules, r); } catch (e) { /* a rule we cannot read */ } continue; }
        if (r.selectorText != null && has.test(r.selectorText) && !r.__skHold) {
          try {
            const at = owner.insertRule(`${holdSelector(r.selectorText, state)} { ${r.style.cssText} }`, i + 1);
            const copy = owner.cssRules[at]; copy.__skHold = true; made.push({ owner, copy });
          } catch (e) { /* a selector this browser does not take */ }
        }
      }
    };
    for (const sh of doc.styleSheets) {
      const n = sh.ownerNode;
      if (n && n.hasAttribute && (n.hasAttribute("data-sk-studio") || n.hasAttribute("data-sk-preview"))) continue;
      try { walk(sh.cssRules, sh); } catch (e) { /* a sheet from elsewhere */ }
    }
    undo.push(() => { for (const { owner, copy } of made) { const i = [...owner.cssRules].indexOf(copy); if (i >= 0) owner.deleteRule(i); } });
    const before = el.getAttribute(HOLD_ATTR);
    el.setAttribute(HOLD_ATTR, ((before || "") + " " + state).trim());
    undo.push(() => { if (before == null) el.removeAttribute(HOLD_ATTR); else el.setAttribute(HOLD_ATTR, before); });
  }
  return () => { while (undo.length) { try { undo.pop()(); } catch (e) { /* already gone */ } } };
}

const strip = (sel) => sel.replace(/::?[\w-]+(\([^)]*\))?/g, "").trim();
/** where the compound selector holding position i ends: the next combinator outside brackets (the whole selector when i is inside one) */
function compoundEnd(sel, i) {
  let depth = 0;
  for (let j = 0; j < i; j++) { const c = sel[j]; if (c === "(" || c === "[") depth++; else if (c === ")" || c === "]") depth--; }
  if (depth > 0) return sel.length;
  for (let j = i; j < sel.length; j++) {
    const c = sel[j];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && /[\s>+~]/.test(c)) return j;
  }
  return sel.length;
}

/** the states an element has rules for in its page: ["hover", "focus-visible", …] (what a state picker offers) */
export function statesOf(doc, el) {
  const out = new Set();
  const re = /:(hover|focus-visible|focus-within|focus|active|checked|open)(?![\w-])/g;
  const walk = (list) => {
    for (const r of list) {
      if (r.selectorText == null && r.cssRules) { try { walk(r.cssRules); } catch (e) { /* unreadable */ } continue; }
      if (r.selectorText == null || r.selectorText.indexOf(":") < 0) continue;
      for (const part of r.selectorText.split(",")) {
        for (const x of part.matchAll(re)) {
          // the element in that state is the one the selector names up to the state's own compound:
          // `.card:hover .card__photo img` is a hover of .card (a held hover marks .card)
          const plain = strip(part.slice(0, compoundEnd(part, x.index))) || "*";
          let hit = false;
          try { hit = el.matches(plain); } catch (e) { hit = false; }
          if (hit) out.add(x[1]);
        }
      }
    }
  };
  for (const sh of doc.styleSheets) { try { walk(sh.cssRules); } catch (e) { /* unreadable */ } }
  if (el.tagName === "DETAILS" || el.tagName === "DIALOG") out.add("open");
  if (/^(INPUT)$/.test(el.tagName) && /checkbox|radio/.test(el.type)) out.add("checked");
  return HOLD_STATES.filter((s) => out.has(s));
}
