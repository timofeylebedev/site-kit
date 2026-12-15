// What styles an element of a frame: the rules that match it (from the frame's own stylesheets, with the @media and
// @container they sit in and whether those apply at the frame's size), which declarations win, and the tokens of the
// scale and the colours they use, each with its value at the frame's screen. The server then says where each rule
// and the element's markup are written.
import { app } from "./state.js";
import { cssVarOf } from "../scale/scale.js";

/** a selector that finds this element (and only it) in its page, the same at every size */
/** the kind of element, by its classes (and its parent's when it has none of its own): the same thing on other pages */
export function kindOf(el) {
  const doc = el.ownerDocument;
  const cssEsc = (s) => (doc.defaultView.CSS || CSS).escape(s);
  const part = (n) => { const cls = [...n.classList].filter((c) => !/^(is-|has-|js-)|active|open|hover|focus|on$|off$|current|visible|hidden/.test(c)).slice(0, 2); return cls.length ? cls.map((c) => "." + cssEsc(c)).join("") : null; };   // no tag: a card title is h2 here, h3 there
  const own = part(el);
  const up = el.parentElement && el.parentElement !== doc.body ? part(el.parentElement) : null;
  if (own && up) return `${up} > ${own}`;
  if (own) return own;
  for (let n = el.parentElement, path = el.tagName.toLowerCase(); n && n !== doc.body; path = n.tagName.toLowerCase() + " > " + path, n = n.parentElement) { const pn = part(n); if (pn) return `${pn} > ${path}`; }
  return selectorOf(el);
}

export function selectorOf(el) {
  const doc = el.ownerDocument;
  const cssEsc = (s) => (doc.defaultView.CSS || CSS).escape(s);
  const unique = (sel) => { try { const all = doc.querySelectorAll(sel); return all.length === 1 && all[0] === el; } catch { return false; } };
  if (el.id && unique("#" + cssEsc(el.id))) return "#" + cssEsc(el.id);
  const parts = [];
  let node = el;
  while (node && node.nodeType === 1 && node !== doc.documentElement) {
    if (node.id && node !== el && unique("#" + cssEsc(node.id))) { parts.unshift("#" + cssEsc(node.id)); break; }
    const tag = node.tagName.toLowerCase();
    const cls = [...node.classList].filter((c) => !/^(is-|has-|js-)|active|open|hover|focus|on$|off$|current|visible|hidden/.test(c)).slice(0, 2);
    let part = tag + cls.map((c) => "." + cssEsc(c)).join("");
    const parent = node.parentElement;
    if (parent) {
      const same = [...parent.children].filter((k) => k.tagName === node.tagName && cls.every((c) => k.classList.contains(c)));
      if (same.length > 1) part += `:nth-of-type(${[...parent.children].filter((k) => k.tagName === node.tagName).indexOf(node) + 1})`;
    }
    parts.unshift(part);
    const sel = parts.join(" > ");
    if (unique(sel)) return sel;
    node = parent;
  }
  return parts.join(" > ");
}

// ── specificity, roughly: [ids, classes and attributes and pseudo-classes, types] ──
function specificity(sel) {
  let s = sel.replace(/:where\([^)]*\)/g, "").replace(/::?(before|after|first-line|first-letter|marker|placeholder|selection)/g, " t");
  const a = (s.match(/#[\w-]+/g) || []).length;
  const b = (s.match(/\.[\w-]+|\[[^\]]*\]|:(?!not|is|has)[\w-]+(\([^)]*\))?/g) || []).length;
  const c = (s.replace(/\[[^\]]*\]|\([^)]*\)/g, "").match(/(^|[\s>+~(,])[a-z][\w-]*/gi) || []).length;
  return a * 1e6 + b * 1e3 + c;
}
const PSEUDO = /::?(before|after|marker|placeholder|selection|first-line|first-letter|backdrop|file-selector-button|-webkit-[\w-]+)\b/;

// a container query of the forms the sites write: (min-width: 43rem), (width >= 58rem), joined by «and»
function containerApplies(el, rule) {
  const win = el.ownerDocument.defaultView;
  const name = rule.containerName || "";
  let c = el.parentElement;
  while (c) {
    const st = win.getComputedStyle(c);
    if (st.containerType && st.containerType !== "normal" && (!name || (st.containerName || "").split(/\s+/).includes(name))) break;
    c = c.parentElement;
  }
  if (!c) return null;
  const st = win.getComputedStyle(c);
  const w = c.getBoundingClientRect().width - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight) - parseFloat(st.borderLeftWidth) - parseFloat(st.borderRightWidth);
  const rem = parseFloat(win.getComputedStyle(el.ownerDocument.documentElement).fontSize) || 16;
  const q = rule.containerQuery || rule.conditionText || "";
  const tests = [...q.matchAll(/\(\s*(min-width|max-width|width|inline-size|min-inline-size|max-inline-size)\s*(:|>=|<=|>|<)\s*([\d.]+)(px|rem|em)\s*\)/g)];
  if (!tests.length || /\bor\b|not\s*\(/.test(q)) return null;
  return tests.every(([, f, op, n, u]) => {
    const v = +n * (u === "px" ? 1 : u === "rem" ? rem : parseFloat(st.fontSize) || 16);
    if (f.startsWith("min") || op === ">=") return w >= v; if (f.startsWith("max") || op === "<=") return w <= v;
    if (op === ">") return w > v; if (op === "<") return w < v; return w === v;
  });
}

/** declarations of a rule as written (shorthands kept): [{ p, v, important }] */
function declsOf(rule) {
  const out = [], text = rule.style.cssText;
  let depth = 0, cur = "";
  for (const ch of text) { if (ch === "(") depth++; if (ch === ")") depth--; if (ch === ";" && depth === 0) { push(cur); cur = ""; } else cur += ch; }
  push(cur);
  function push(d) { const i = d.indexOf(":"); if (i < 0) return; const p = d.slice(0, i).trim(); let v = d.slice(i + 1).trim(); const important = /!important$/.test(v); v = v.replace(/\s*!important$/, ""); if (p) out.push({ p, v, important }); }
  return out;
}

let memo = null;                                                         // per inspection: the rules of each element once
/** every style rule of the frame's stylesheets that matches the element (or its ::before / ::after) */
export function matchedRules(el) {
  if (memo && memo.has(el)) return memo.get(el);
  const doc = el.ownerDocument, win = doc.defaultView, out = [];
  let order = 0;
  const walk = (rules, at, ok) => {
    for (const rule of rules) {
      order++;
      const type = rule.constructor.name;
      if (rule.selectorText != null && rule.style) {
        const parts = splitSel(rule.selectorText);
        let best = null;
        for (const part of parts) {
          const pseudo = PSEUDO.exec(part);
          const base = pseudo ? part.replace(PSEUDO, "").trim() || "*" : part;
          let m = false; try { m = el.matches(base); } catch {}
          if (m) { const sp = specificity(part); if (!best || sp > best.sp) best = { part, sp, pseudo: pseudo ? pseudo[0] : null }; }
        }
        if (best) out.push({ selector: rule.selectorText, part: best.part, pseudo: best.pseudo, spec: best.sp, order, at: at.map((a) => a.text), active: ok, unknown: at.some((a) => a.ok == null), decls: declsOf(rule) });
      } else if (type === "CSSMediaRule") {
        const cond = rule.conditionText || rule.media.mediaText;
        const m = win.matchMedia(cond).matches;
        walk(rule.cssRules, [...at, { text: "@media " + cond, ok: m }], ok && m);
      } else if (type === "CSSContainerRule") {
        const m = containerApplies(el, rule);
        walk(rule.cssRules, [...at, { text: `@container ${rule.containerName ? rule.containerName + " " : ""}${rule.containerQuery || rule.conditionText}`, ok: m }], ok && m !== false);
      } else if (type === "CSSSupportsRule") {
        const m = win.CSS.supports(rule.conditionText);
        walk(rule.cssRules, [...at, { text: "@supports " + rule.conditionText, ok: m }], ok && m);
      } else if (type === "CSSLayerBlockRule") walk(rule.cssRules, at, ok);
      else if (type === "CSSImportRule" && rule.styleSheet) { try { walk(rule.styleSheet.cssRules, at, ok); } catch {} }
    }
  };
  for (const sheet of doc.styleSheets) { let rules; try { rules = sheet.cssRules; } catch { continue; } walk(rules, [], true); }
  // the cascade, roughly: important, then specificity, then order; a declaration lost to a later one is marked
  const live = out.filter((r) => r.active && !r.pseudo).sort((a, b) => b.spec - a.spec || b.order - a.order);
  const won = new Map();
  for (const r of live) for (const d of r.decls) {
    const k = d.p, prev = won.get(k);
    if (!prev || (d.important && !prev.important)) { if (prev) prev.over = true; won.set(k, d); } else d.over = true;
  }
  const sorted = out.sort((a, b) => (b.active - a.active) || (!!a.pseudo - !!b.pseudo) || b.spec - a.spec || b.order - a.order);
  if (memo) memo.set(el, sorted);
  return sorted;
}
function splitSel(s) { const out = []; let d = 0, cur = ""; for (const c of s) { if (c === "(" || c === "[") d++; if (c === ")" || c === "]") d--; if (c === "," && d === 0) { out.push(cur.trim()); cur = ""; } else cur += c; } if (cur.trim()) out.push(cur.trim()); return out; }

const VAR = /var\(\s*(--[\w-]+)/g;
const INHERITED = ["font-size", "line-height", "color", "letter-spacing", "font-family", "font-weight"];

/** the custom property's declared value nearest the element (its own rules, then its ancestors') */
export function declaredVar(el, name) {
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const rules = matchedRules(n).filter((r) => r.active && !r.pseudo);
    for (const r of rules) { const d = r.decls.find((x) => x.p === name && !x.over); if (d) return { value: d.v, on: n === el ? null : n, selector: r.selector }; }
    const inline = n.style && n.style.getPropertyValue(name);
    if (inline) return { value: inline, on: n === el ? null : n, selector: "style" };
  }
  return null;
}

/** a colour as the canvas normalises it, or null when the text is no colour (a canvas keeps its last valid style) */
const toRGBA = (win, c) => {
  const d = win.document.createElement("canvas").getContext("2d");
  d.fillStyle = "#010203"; d.fillStyle = c; const a = d.fillStyle;
  d.fillStyle = "#040506"; d.fillStyle = c; const b = d.fillStyle;
  return a === b ? a : null;
};

/** run fn with the matched rules of each element worked out once (the Design tab reads many properties of one
 *  element and of its ancestors: one walk of the stylesheets per element, not per property) */
export function withRules(fn) {
  if (memo) return fn();
  memo = new WeakMap();
  try { return fn(); } finally { memo = null; }
}

/** everything the panel shows about an element picked in a frame */
export function inspect(frame, el) {
  memo = new WeakMap();
  try { return inspectNow(frame, el); } finally { memo = null; }
}
function inspectNow(frame, el) {
  const win = el.ownerDocument.defaultView;
  const st = win.getComputedStyle(el);
  const box = el.getBoundingClientRect();
  const rules = matchedRules(el);
  const roles = app.scale.roles, byVar = new Map(roles.map((r) => [cssVarOf(r), r]));
  const colours = app.state.colours || [], byColourVar = new Map(colours.map((c) => [c.css, c]));
  const tokens = new Map();
  const note = (name, prop, from) => {
    if (!tokens.has(name)) tokens.set(name, { css: name, props: [], from: null });
    const t = tokens.get(name);
    if (prop && !t.props.includes(prop)) t.props.push(prop);
    if (from && !t.from) t.from = from;
  };
  for (const r of rules) if (r.active && !r.pseudo) for (const d of r.decls) if (!d.over) for (const m of d.v.matchAll(VAR)) note(m[1], d.p);
  // inherited properties: the rule of an ancestor that sets them, when the element sets none (or says inherit)
  const inherited = [];
  const inherits = (v) => /^\s*(inherit|unset)\s*(!important)?\s*$/i.test(v);
  for (const p of INHERITED) {
    if (rules.some((r) => r.active && !r.pseudo && r.decls.some((d) => d.p === p && !d.over && !inherits(d.v)))) continue;
    for (let n = el.parentElement; n && n.nodeType === 1; n = n.parentElement) {
      const d = matchedRules(n).filter((r) => r.active && !r.pseudo).flatMap((r) => r.decls.filter((x) => x.p === p && !x.over).map((x) => ({ ...x, rule: r })))[0];
      if (d && inherits(d.v)) continue;                              // this ancestor passes it on from its own parent
      if (d) {
        for (const m of d.v.matchAll(VAR)) note(m[1], p, d.rule.selector);
        // the ancestor's rule goes into the list too: it is what sets this property here
        let ih = inherited.find((x) => x.rule === d.rule);
        if (!ih) inherited.push((ih = { rule: d.rule, decls: [] }));
        ih.decls.push({ p: d.p, v: d.v, important: d.important });
        break;
      }
    }
  }
  const frameSize = { w: frame.w, h: frame.h };
  const out = [];
  const resolve = (name, depth = 0) => {
    const role = byVar.get(name);
    if (role) return { kind: role.kind, role: role.name, roleObj: role, now: app.scale.at(role, frameSize.w, frameSize.h) };
    const c = byColourVar.get(name);
    if (c) return { kind: "colour", colour: c.name, value: c.value };
    if (depth > 1) return null;
    const dv = declaredVar(el, name);
    if (dv) {
      const inner = [...dv.value.matchAll(VAR)].map((m) => m[1]);
      for (const n of inner) { const r = resolve(n, depth + 1); if (r) return { ...r, via: name, viaSelector: dv.selector, viaVar: n }; }
    }
    // a computed colour equal to a colour token
    const v = win.getComputedStyle(el).getPropertyValue(name).trim();
    if (v) { const rgba = toRGBA(win, v); const hit = rgba && colours.find((c) => toRGBA(win, c.value) === rgba); if (hit) return { kind: "colour", colour: hit.name, value: hit.value, via: name, computed: v }; }
    return v ? { kind: "other", computed: v } : null;
  };
  for (const t of tokens.values()) {
    const r = resolve(t.css);
    if (!r) continue;
    out.push({ ...t, ...r, roleObj: undefined, role: r.role || null, prop: t.props.join(", ") });
  }
  const rank = { type: 0, space: 1, size: 2, colour: 3, other: 4 };
  out.sort((a, b) => rank[a.kind] - rank[b.kind]);
  return {
    page: frame.page, frameId: frame.id, frame: frameSize,
    selector: selectorOf(el),
    kind: kindOf(el),
    tag: el.tagName.toLowerCase(), id: el.id || null, classes: [...el.classList],
    context: (() => { const out = []; for (let n = el.parentElement; n && n.nodeType === 1 && out.length < 8; n = n.parentElement) out.push(...n.classList); return out.slice(0, 12); })(),
    text: (el.innerText || el.getAttribute("aria-label") || el.getAttribute("alt") || "").trim().replace(/\s+/g, " ").slice(0, 140),
    box: { w: Math.round(box.width * 10) / 10, h: Math.round(box.height * 10) / 10 },
    style: { "font-size": st.fontSize, "line-height": st.lineHeight, "font-family": st.fontFamily.split(",")[0].replace(/["']/g, ""), "font-weight": st.fontWeight, color: st.color, background: st.backgroundColor, padding: st.padding, margin: st.margin, gap: st.gap },
    rules: [...rules.slice(0, 40).map((r) => ({ selector: r.selector, pseudo: r.pseudo, at: r.at, active: r.active, unknown: r.unknown, decls: r.decls })),
      ...inherited.map((x) => ({ selector: x.rule.selector, pseudo: null, at: x.rule.at, active: true, inherited: true, decls: x.decls }))],
    tokens: out,
  };
}
