// The Design tab of the right panel (CONTRACTS.md §3, §6, §8): the selected elements in the site's own terms, in the
// order a designer expects (layout, type, colour, border, visibility), and every change as one element-scope style op
// of the prototype. On the components page the same tab edits the component's rule instead (a component-scope op).
//
// Values are read from the primary element in its frame: the declaration that wins for each property (the matched
// rules inspect.js finds, shorthands split here, the prototype's own rules included), the token it is when it is one
// (var(--section-gap) → space role section/gap with its px at the frame's screen; var(--g-fg) → the colour it stands
// for), and the computed value. Numbers step along the scale with ↑↓ (⇧: three steps): a token to the next role of the
// same kind, a raw value to the next ladder step; dragging a field's label scrubs; a typed value off the ladder or the
// palette is kept and marked off the system. While a value moves, the frames show a preview; one op is written when it
// settles (release, Enter, leaving the field, or a short pause after the last arrow), so a held key is one undo step.
import { initMeasure } from "./design-measure.js";
import { app, esc, on, emit } from "./state.js";
import { shell } from "./shell.js";
import { matchedRules, declaredVar, withRules } from "./inspect.js";
import { cssVarOf } from "../scale/scale.js";
import { describe } from "../kit/anchor.js";
import * as M from "./design-model.js";
import { selectHTML, wireSelect, openColour, openList, closePopover } from "./controls.js";
import { holdState, statesOf } from "./applier-hold.js";
import { elementKind, gapRoles, sizeRoles, overridesOf, customProps, CSS_PROPS, withoutProp, isPropName } from "./design-more.js";
import { variantsOf, statesOfComp, specimenFrame } from "./components-set.js";
import { componentOf, components, load as loadComponents } from "./components-data.js";

let root = null;            // the pane
let T = null;               // what the tab edits now: { mode: "board" | "component", items, ctxs, rule, title } | null
let busy = 0, dirty = false;  // a gesture in progress (a scrub, arrows not yet committed, an open popover): no redraw
let compTarget = null;      // the components page's pick (event "component-target")
let linked = null;          // padding's four sides move together (null: decide from the values)
const pending = new Map();  // field → { timer, commit } for arrows not yet written

const COMMIT_MS = 650;
const INHERITS = new Set(["color", "font-size", "font-weight", "letter-spacing", "text-transform"]);

/** the tab: registered by main.js before Inspect (order 10), so it is the right panel's first tab */
export function registerDesign() {
  shell.sheet("design.css");
  shell.sheet("controls.css");
  shell.right("design", { title: "Design", order: 10, mount });
  initMeasure();                                                   // ⌥: the distances, named by their tokens (10, 40)
  shell.key("mod+alt+m", () => goToMain() || false, { help: "Go to main component", view: "*" });
  // the canvas's right-click menu (CONTRACTS.md §13, §19): «Go to main component» on an element of a component
  const addMenu = () => {
    const menu = app.canvas?.menu; if (!menu?.add || addMenu.done) return; addMenu.done = true;
    menu.add("component", (ctx) => {
      const el = ctx?.el || ctx?.element || app.sel?.primary?.el;
      const c = el ? componentOf(el) : null;
      return c ? [{ label: `Go to main component · ${c.comp.name}`, key: "⌥⌘M", run: () => goToMain(el) }] : [];
    });
  };
  on("ready", () => { addMenu(); loadComponents(); });
  on("canvas-page", addMenu);
}

function mount(el) {
  root = el;
  root.classList.add("dz");
  // keys inside the panel are the panel's: Tab moves between fields, Enter and Space press, arrows step. The page's
  // window keys (Tab: next sibling, Enter: first child, Space: pan, Esc: parent) would take them otherwise.
  root.addEventListener("keydown", guardKeys);
  // the components page loads its instances again after a component edit, and a page loading in one of its frames
  // can take the focus (qq's pages focus on load): the field being stepped keeps it, so the next ↑ and ⌘Z reach it
  root.addEventListener("focusout", (e) => {
    const k = focusKey(e.target);
    if (k) setTimeout(() => { const a = document.activeElement; if (a && a.tagName === "IFRAME" && a.closest(".cv__clip")) restoreFocus(k); }, 0);
  });
  on("selection", () => { if (!inComponents()) schedule(); });
  on("proto", () => { if (inComponents()) schedule(); });
  on("scale", schedule); on("colours", schedule); on("external", schedule);
  on("component-target", (t) => { compTarget = t; if (inComponents()) schedule(); });
  on("view-shown", () => schedule());
  on("components-data", schedule);
  draw();
}

const inComponents = () => !!compTarget && shell.currentView() === "components";
/** redraw now, or after the gesture in progress ends */
function schedule() { if (!root) return; if (busy || typingNow()) { dirty = true; return; } draw(); }
/** a field is being typed into and not yet written: a redraw now would throw the typing away */
function typingNow() {
  const a = document.activeElement;
  return !!(root && a && a.tagName === "INPUT" && root.contains(a) && a.value !== a.defaultValue && !a.dataset.written);
}
/** a redraw put off while typing happens when the typing ends */
function afterTyping() { if (dirty && !busy) { dirty = false; draw(); } }
function settle() { busy = Math.max(0, busy - 1); if (!busy && dirty) { dirty = false; draw(); } }
function settle0() { if (!busy && dirty) { dirty = false; draw(); } }

export function guardKeys(e) {
  if (e.metaKey || e.ctrlKey || e.altKey && !/^Arrow/.test(e.key)) return;
  const t = e.target;
  if (!t || t === root || !t.closest) return;
  if (!t.closest("button, input, select, textarea, [tabindex]")) return;
  if (e.key === "Escape") {
    // the field lets go: back to the board, so the next key is the canvas's again
    e.stopPropagation();
    if (t.tagName !== "INPUT") { e.preventDefault(); t.blur(); document.getElementById("canvas")?.focus(); }
    return;
  }
  if (["Tab", "Enter", " ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(e.key)) e.stopPropagation();
  else if (t.tagName === "INPUT" || t.tagName === "SELECT") e.stopPropagation();   // letters typed in a field
}

// ── reading the element ──

const roleByVar = () => new Map(app.scale.roles.map((r) => [cssVarOf(r), r]));
const colourByVar = () => new Map((app.state.colours || []).map((c) => [c.css || `--c-${c.name}`, c]));
const tracking = () => Object.entries(app.state.scale?.type?.tracking || {}).map(([name, value]) => ({ name: `tracking/${name}`, css: `--track-${name}`, value: String(value) }));

/** an element still in a page that is there (a frame mid-reload keeps its old elements connected to a document
 *  that has no window any more) */
const liveItem = (i) => !!(i.el && i.el.isConnected && i.el.ownerDocument.defaultView);

/** the context of one element: its frame's window, its computed style, how to read its rules */
function ctxOf(frame, el, { compRules = null } = {}) {
  const win = el ? el.ownerDocument.defaultView : null;
  return {
    frame, el, win, compRules,
    cs: el ? win.getComputedStyle(el) : null,
    w: frame ? frame.w : win?.innerWidth, h: frame ? frame.h : win?.innerHeight,
    rem: el ? parseFloat(win.getComputedStyle(el.ownerDocument.documentElement).fontSize) || 16 : 16,
  };
}

/** the rules of an element with its inline style first (it beats every rule but an !important one) */
function rulesOf(n) {
  const out = matchedRules(n);
  const inline = n.getAttribute && n.getAttribute("style");
  if (!inline) return out;
  const decls = inline.split(";").map((d) => { const i = d.indexOf(":"); if (i < 0) return null; const v = d.slice(i + 1).trim(); return { p: d.slice(0, i).trim(), v: v.replace(/\s*!important$/, ""), important: /!important$/.test(v) }; }).filter(Boolean);
  return [{ selector: "style", active: true, decls }, ...out];
}

/** the declared value of a property: the element's own winner, else (an inherited property) its nearest ancestor's */
function declaredOf(ctx, prop) {
  if (ctx.compRules) { const w = M.winning(ctx.compRules, prop); return w ? { value: w.value, from: w.from, on: ctx.el, selector: null } : null; }
  if (!ctx.el) return null;
  for (let n = ctx.el; n && n.nodeType === 1; n = n.parentElement) {
    const w = M.winning(rulesOf(n), prop);
    if (w && !/^(inherit|unset)$/i.test(w.value)) return { value: w.value, from: w.from, on: n, selector: n === ctx.el ? null : w.rule.selector };
    if (!INHERITS.has(prop) || (w && /^initial$/i.test(w.value))) return null;
  }
  return null;
}

/** the token a declared value is, following custom properties that stand for one (var(--g-fg) → var(--c-paper)) */
function tokenOf(ctx, value, on, depth = 0) {
  const name = M.varName(value);
  if (!name) return null;
  const role = roleByVar().get(name);
  if (role) return { kind: role.kind, name: role.name, css: name, role };
  const c = colourByVar().get(name);
  if (c) return { kind: "colour", name: c.name, css: name, colour: c };
  const tr = tracking().find((t) => t.css === name);
  if (tr) return { kind: "tracking", name: tr.name, css: name, value: tr.value };
  const el = on || ctx.el;
  if (depth > 3 || !el || ctx.compRules) return null;
  const dv = declaredVar(el, name);
  if (!dv) return null;
  const inner = tokenOf(ctx, dv.value, dv.on || el, depth + 1);
  return inner ? { ...inner, via: [name, ...(inner.via || [])] } : null;
}

// a colour as the canvas normalises it (#rrggbb, or rgba(…) with alpha), so a computed colour can meet the palette
let canvasCtx = null;
function norm(c) {
  if (!canvasCtx) canvasCtx = document.createElement("canvas").getContext("2d");
  canvasCtx.fillStyle = "#010203"; canvasCtx.fillStyle = c; const a = canvasCtx.fillStyle;
  canvasCtx.fillStyle = "#040506"; canvasCtx.fillStyle = c; const b = canvasCtx.fillStyle;
  return a === b ? a : null;
}
/** a colour as #rrggbb or #rrggbbaa */
function hexOf(c) {
  const n = norm(c); if (!n) return null;
  if (n.startsWith("#")) return n;
  const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(n); if (!m) return null;
  const h = (x) => Math.round(+x).toString(16).padStart(2, "0");
  return "#" + h(m[1]) + h(m[2]) + h(m[3]) + (m[4] != null && +m[4] < 1 ? h(+m[4] * 255) : "");
}
const paletteHit = (c) => { const n = norm(c); return n ? (app.state.colours || []).find((x) => norm(x.value) === n) || null : null; };

/** a length field's value: { token: { name, now, ends }, px, declared, off, inherited } */
function readLen(ctx, prop, { computed } = {}) {
  const d = declaredOf(ctx, prop);
  const tok = d && tokenOf(ctx, d.value, d.on);
  const cv = computed ?? (ctx.cs ? ctx.cs.getPropertyValue(prop) : "");
  const px = M.pxOf(cv, ctx.rem);
  const out = { kind: "len", declared: d?.value ?? null, inherited: d?.selector || null, computed: cv, px: px != null ? px : M.pxOf(d?.value, ctx.rem) };
  if (tok && tok.role) {
    const now = app.scale.at(tok.role, ctx.w, ctx.h);
    out.token = { name: tok.name, css: tok.css, now, ends: tok.role.px, kind: tok.role.kind, via: tok.via };
    if (out.px == null) out.px = now;
  } else if (d && M.pxOf(d.value, ctx.rem) != null) out.off = !M.onLadder(M.pxOf(d.value, ctx.rem), app.scale.ladder);
  return out;
}

/** a colour field's value: { token: { name, value, css }, hex, declared, off, inherited, near } */
function readColour(ctx, prop) {
  const d = declaredOf(ctx, prop);
  const tok = d && tokenOf(ctx, d.value, d.on);
  const cv = ctx.cs ? ctx.cs.getPropertyValue(prop) : "";
  const out = { kind: "colour", declared: d?.value ?? null, inherited: d?.selector || null, computed: cv, hex: hexOf(cv || d?.value || "") };
  if (tok && tok.colour) out.token = { name: tok.name, value: tok.colour.value, css: tok.css, via: tok.via };
  else {
    const hit = d ? paletteHit(cv) : null;
    if (hit) out.near = hit.name;                                    // written as a colour that is in the palette, not as its token
    if (d && !/^(transparent|currentcolor|inherit|initial|unset|none)$/i.test(d.value) && !M.varName(d.value)) out.off = !hit;
  }
  return out;
}

const readEnum = (ctx, prop) => { const d = declaredOf(ctx, prop); return { kind: "enum", declared: d?.value ?? null, value: (ctx.cs ? ctx.cs.getPropertyValue(prop) : "") || d?.value || "", inherited: d?.selector || null }; };

function readTrack(ctx) {
  const d = declaredOf(ctx, "letter-spacing");
  const tok = d && tokenOf(ctx, d.value, d.on);
  const cv = ctx.cs ? ctx.cs.letterSpacing : "";
  const fs = ctx.cs ? parseFloat(ctx.cs.fontSize) : 16;
  let em = null;
  if (tok && tok.kind === "tracking") em = parseFloat(tok.value);
  else if (d && /em$/.test(d.value)) em = parseFloat(d.value);
  else if (cv === "normal" || !cv) em = 0;
  else if (M.pxOf(cv) != null) em = Math.round((M.pxOf(cv) / fs) * 1000) / 1000;
  const out = { kind: "track", declared: d?.value ?? null, inherited: d?.selector || null, em };
  if (tok && tok.kind === "tracking") out.token = { name: tok.name, css: tok.css, value: tok.value };
  else if (d && d.value !== "normal" && em) out.off = !tracking().some((t) => parseFloat(t.value) === em);
  return out;
}

/** everything the tab shows about one element */
function readAll(ctx) {
  const v = {};
  v.display = readEnum(ctx, "display");
  v.direction = readEnum(ctx, "flex-direction");
  v.justifyContent = readEnum(ctx, "justify-content");
  v.alignItems = readEnum(ctx, "align-items");
  v.justifyItems = readEnum(ctx, "justify-items");
  v.rowGap = readLen(ctx, "row-gap");
  v.colGap = readLen(ctx, "column-gap");
  for (const s of ["top", "right", "bottom", "left"]) v["pad-" + s] = readLen(ctx, "padding-" + s);
  const d = v.display.value || "";
  const blockLevel = !/^inline|contents/.test(d);
  for (const ax of ["width", "height"]) {
    const dec = declaredOf(ctx, ax);
    const lv = readLen(ctx, ax);
    lv.mode = M.sizingOf(dec?.value, { blockLevel, axis: ax });
    v[ax] = lv;
  }
  v.fontSize = readLen(ctx, "font-size");
  v.weight = readEnum(ctx, "font-weight");
  v.case = readEnum(ctx, "text-transform");
  v.track = readTrack(ctx);
  v.color = readColour(ctx, "color");
  v.bg = readColour(ctx, "background-color");
  v.borderWidth = readLen(ctx, "border-width", { computed: ctx.cs ? ctx.cs.borderTopWidth : "" });
  v.borderStyle = readEnum(ctx, "border-style");
  if (ctx.cs) v.borderStyle.value = ctx.cs.borderTopStyle;
  v.borderColor = readColour(ctx, "border-color");
  if (ctx.cs && !v.borderColor.declared) { v.borderColor.computed = ctx.cs.borderTopColor; v.borderColor.hex = hexOf(ctx.cs.borderTopColor); }
  v.radius = readLen(ctx, "border-radius", { computed: ctx.cs ? ctx.cs.borderTopLeftRadius : "" });
  v.hidden = { kind: "enum", value: ctx.cs ? (ctx.cs.display === "none" ? "hidden" : "shown") : "shown", declared: null };
  const op = readEnum(ctx, "opacity");
  v.opacity = { kind: "pct", declared: op.declared, value: Math.round((parseFloat(op.value || "1") || (op.value === "0" ? 0 : 1)) * 100) };
  return v;
}

// ── what the tab edits now ──

/** the component's rule in a live document (the board's frames, the components page's): its CSSOM rule and a frame */
function findRule(rule) {
  const want = normSel(rule.selector), at = (rule.at || []).map(normAt);
  const docs = [];
  for (const f of app.board ? app.board.live() : []) { const d = f.doc(); if (d) docs.push({ doc: d, frame: f }); }
  for (const ifr of document.querySelectorAll("iframe")) { try { const d = ifr.contentDocument; if (d && !docs.some((x) => x.doc === d)) docs.push({ doc: d, frame: null }); } catch {} }
  // every page carries the same stylesheet: prefer one that also has an instance (its computed values to show)
  let first = null;
  for (const { doc, frame } of docs) {
    const hit = rulesIn(doc, want, at);
    if (!hit) continue;
    const el = instanceIn(doc, rule.selector);
    if (el) return { doc, frame, css: hit, el };
    first = first || { doc, frame, css: hit, el: null };
  }
  return first;
}
/** an element the rule styles: its selector without states and pseudo-elements (a :hover rule still names its element) */
function instanceIn(doc, selector) {
  try { return doc.querySelector(String(selector).replace(/::?(before|after|hover|focus-visible|focus-within|focus|active|visited|marker|placeholder|checked|disabled)\b(\([^)]*\))?/g, "").trim() || "*"); } catch { return null; }
}
const normSel = (s) => String(s || "").replace(/\s*([>+~,])\s*/g, "$1").replace(/["']/g, "").replace(/\s+/g, " ").trim();
const normAt = (s) => String(s || "").replace(/^@(media|container|supports)\s*/, "").replace(/\s+/g, " ").replace(/\(\s*/g, "(").replace(/\s*\)/g, ")").trim();
/** a live condition against the written one: a custom media name (qq's (--mouse)) is expanded in the CSSOM, so it
 *  stands for any condition there (the components page knows the expansion; the selector and the depth still pin it) */
function sameAt(live, written) {
  const l = normAt(live);
  if (l === written) return true;
  if (!/\(--[\w-]+\)/.test(written)) return false;
  const re = new RegExp("^" + written.split(/\(--[\w-]+\)/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".+") + "$");
  return re.test(l);
}
function rulesIn(doc, want, at) {
  let found = null;
  const walk = (rules, chain) => {
    for (const r of rules) {
      if (found) return;
      if (r.selectorText != null && r.style) { if (normSel(r.selectorText) === want && chain.length === at.length && chain.every((c, i) => sameAt(c, at[i]))) found = r; }
      else if (r.cssRules && (r.conditionText != null || r.media)) walk(r.cssRules, chain.concat(r.conditionText || (r.media && r.media.mediaText) || ""));
      else if (r.cssRules) walk(r.cssRules, chain);
    }
  };
  // the prototype's own sheets are not the site's rules
  for (const sh of doc.styleSheets) { const n = sh.ownerNode; if (n && n.hasAttribute && ["data-sk-proto", "data-sk-tokens", "data-sk-preview"].some((a) => n.hasAttribute(a))) continue; try { walk(sh.cssRules, []); } catch {} }
  return found;
}
function declsOfRule(rule) {
  const out = [], text = rule.style.cssText;
  let depth = 0, cur = "";
  const push = (d) => { const i = d.indexOf(":"); if (i < 0) return; const p = d.slice(0, i).trim(); let v = d.slice(i + 1).trim(); const important = /!important$/.test(v); v = v.replace(/\s*!important$/, ""); if (p) out.push({ p, v, important }); };
  for (const ch of text) { if (ch === "(") depth++; if (ch === ")") depth--; if (ch === ";" && depth === 0) { push(cur); cur = ""; } else cur += ch; }
  push(cur);
  return out;
}

function targetNow() {
  if (inComponents()) {
    const t = compTarget, rule = t.rule || {};
    const hit = findRule(rule);
    const el = hit ? hit.el : null;
    const compRules = hit ? [{ active: true, decls: declsOfRule(hit.css) }] : [];
    const ctx = ctxOf(hit?.frame || null, el, { compRules });
    if (!el && hit) ctx.w = hit.doc.defaultView.innerWidth, ctx.h = hit.doc.defaultView.innerHeight;
    return { mode: "component", rule: { selector: rule.selector, file: rule.file, line: rule.line, at: rule.at || [] }, name: t.name || rule.selector, label: t.label || null, found: !!hit, ctxs: [ctx], items: [] };
  }
  const items = app.sel ? app.sel.items.filter(liveItem) : [];
  if (!items.length) return null;
  const primary = app.sel.primary && items.includes(app.sel.primary) ? app.sel.primary : items[items.length - 1];
  const ordered = [primary, ...items.filter((i) => i !== primary)];
  syncHold(ordered);
  let comp = null; try { comp = componentOf(primary.el); } catch {}
  return { mode: "board", items: ordered, ctxs: ordered.map((i) => ctxOf(i.frame, i.el)), state: held?.state || null, comp };
}

/** the shared value of a field across the selection, or M.MIXED */
const sharedOf = (vals, key) => M.shared(vals.map((v) => v[key]), (v) => (v.kind === "len" ? M.valueKey(v) + (v.mode || "") : v.kind === "colour" ? (v.token ? "t:" + v.token.name : "h:" + v.hex) : v.kind === "track" ? (v.token ? "t:" + v.token.name : "e:" + v.em) : v.kind === "pct" ? "p:" + v.value : "v:" + v.value));

// ── drawing ──

function draw() {
  if (!root) return;
  const keep = focusKey();
  let vals = null;
  try {
    T = targetNow();
    if (T) vals = withRules(() => T.ctxs.map((c) => (c.el || c.compRules ? readAll(c) : null)).filter(Boolean));
  } catch (e) { console.error("studio: the Design tab could not read the element", e); T = null; root.innerHTML = `<p class="mount-err">Could not read the element: ${esc(e.message)}</p>`; return; }
  if (!T) { root.innerHTML = empty(); return; }
  if (T.mode === "component" && !T.rule.selector) { root.innerHTML = head(); return; }
  if (!vals.length) { root.innerHTML = head() + `<div class="sect"><p>This rule is not on a live frame now; open a page that uses it to see its values.</p></div>`; return; }
  const V = {};
  for (const k of Object.keys(vals[0])) V[k] = sharedOf(vals, k);
  T.vals = V; T.all = vals;
  const disp = V.display === M.MIXED ? "" : V.display.value;
  const flexy = /flex|grid/.test(disp);
  root.innerHTML = head() + componentSection() + `
    <section class="sect dz-sect" aria-label="Layout"><h3>Layout</h3>
      <div class="dz-row2">
        ${enumField("display", "Display", V.display, ["block", "flex", "grid", "inline", "inline-block", "inline-flex", "inline-grid", "contents", "none"])}
        ${/flex/.test(disp) ? segField("direction", "Direction", V.direction, [["row", "→", "Row"], ["column", "↓", "Column"], ["row-reverse", "←", "Row, reversed"], ["column-reverse", "↑", "Column, reversed"]]) : `<span></span>`}
      </div>
      ${flexy ? `<div class="dz-alignrow">${alignField(V, disp)}<div class="dz-gaps">${gapFields(V, disp)}</div></div>` : ""}
      ${paddingFields(V)}
      <div class="dz-row2">${sizeField("width", "W", V.width)}${sizeField("height", "H", V.height)}</div>
    </section>
    <section class="sect dz-sect" aria-label="Type"><h3>Type</h3>
      ${lenField("font-size", "Role", V.fontSize, { group: "type", wide: true, aria: "Type role" })}
      ${V.fontSize !== M.MIXED && V.fontSize.token ? `<div class="dz-ends" title="The role's two ends: at ${app.scale.range.from} and ${app.scale.range.to} wide">${esc(V.fontSize.token.name)} · ${app.scale.range.from}: <b>${V.fontSize.token.ends[0]}</b> → ${app.scale.range.to}: <b>${V.fontSize.token.ends[1]}</b></div>` : V.fontSize !== M.MIXED && V.fontSize.inherited ? `<div class="dz-ends">inherited from <code>${esc(V.fontSize.inherited)}</code></div>` : ""}
      <div class="dz-row2">
        ${enumField("font-weight", "Weight", V.weight, [["100", "100 Thin"], ["200", "200 Extra light"], ["300", "300 Light"], ["400", "400 Regular"], ["500", "500 Medium"], ["600", "600 Semibold"], ["700", "700 Bold"], ["800", "800 Extra bold"], ["900", "900 Black"]])}
        ${segField("text-transform", "Case", V.case, [["none", "Aa", "As written"], ["uppercase", "AA", "Upper case"], ["lowercase", "aa", "Lower case"], ["capitalize", "Ab", "Capitalised"]])}
      </div>
      ${trackField(V.track)}
    </section>
    <section class="sect dz-sect" aria-label="Colour and fill"><h3>Colour and fill</h3>
      ${colourField("color", "Text", V.color)}
      ${colourField("background-color", "Fill", V.bg)}
    </section>
    <section class="sect dz-sect" aria-label="Border and radius"><h3>Border and radius</h3>
      <div class="dz-row2">${lenField("border-width", "Width", V.borderWidth, { group: "ladder", aria: "Border width" })}${enumField("border-style", "Style", V.borderStyle, ["none", "solid", "dashed", "dotted", "double"])}</div>
      ${colourField("border-color", "Colour", V.borderColor)}
      ${lenField("border-radius", "Radius", V.radius, { group: "ladder", aria: "Corner radius" })}
    </section>
    <section class="sect dz-sect" aria-label="Visibility"><h3>Visibility</h3>
      <div class="dz-row2">${hideField(V.hidden)}${pctField("opacity", "Opacity", V.opacity)}</div>
    </section>
    ${customSection()}`;
  wire();
  restoreFocus(keep);
}

function empty() {
  return `<div class="dz-empty">
    <p><b>${esc(app.state.site || "")}</b> · nothing selected.</p>
    <p>Click an element on the board to edit it here. ⇧-click adds more; the values they share can be edited together.</p>
    <ul class="hint-list"><li><kbd>↑↓</kbd> next role or ladder step (<kbd>⇧</kbd> three)</li><li><kbd>⌥↓</kbd> the list of roles · drag a label to scrub</li><li><kbd>⇥</kbd> next field · <kbd>Esc</kbd> back to the board</li></ul>
  </div>`;
}

/** the element in words, how many, where it comes from */
function head() {
  if (T.mode === "component") {
    const r = T.rule;
    if (!r.selector) return `<div class="sect dz-head"><div class="dz-kind">Component</div>
      <div class="dz-name">${esc(T.label || T.name || "")}</div>
      <p class="dz-note">${esc(T.label || "This part")} has no rule of its own yet: pick the block or another part on the components page.</p></div>`;
    return `<div class="sect dz-head"><div class="dz-kind">Component</div>
      <div class="dz-name">${esc(r.selector)}</div>
      <div class="dz-where">${r.file ? `<a class="src" href="#" data-open="${esc(r.file)}:${r.line || 1}">${esc(r.file)}${r.line ? ":" + r.line : ""}</a>` : ""}${r.at && r.at.length ? ` · <span class="dz-at">${esc(r.at.join(" "))}</span>` : ""}</div>
      <p class="dz-note">An edit here changes the rule: every instance on every page.</p></div>`;
  }
  const p = T.items[0], n = T.items.length;
  const about = p.about || describe(p.el);
  const host = p.el.closest ? p.el.closest("[data-sk-item]") : null;
  let rep = "";
  if (host) { const d = host === p.el ? about : describe(host); rep = M.repeatText(d.repeat, d.name, { inside: host !== p.el }); }
  const ops = app.proto && p.anchor ? app.proto.opsOn(p.anchor).length : 0;
  const names = [...new Set(T.items.map((i) => (i.about || describe(i.el)).name))];
  return `<div class="sect dz-head">
    <div class="dz-name">${esc(n > 1 ? (names.length === 1 ? `${n} × ${names[0]}` : `${n} elements`) : about.name)}</div>
    ${kindRow(p.el)}
    <div class="dz-where">${n > 1 ? `primary: ${esc(about.name)} · ` : ""}<span class="dz-cls">${[...p.el.classList].filter((c) => !/^(is-|has-|js-)/.test(c)).slice(0, 3).map((c) => "." + esc(c)).join(" ") || "no class"}</span> · ${p.frame.w} × ${p.frame.h}${ops ? ` · <button type="button" class="dz-link" data-act="inspect" title="The prototype's changes on this element (Inspect)"><span class="dz-pdot"></span>${ops} change${ops > 1 ? "s" : ""}</button>` : ""}</div>
    ${stateRow(p)}
    ${rep ? `<p class="dz-rep" title="Made from data: an edit on the board changes this one only">${esc(rep)}</p>` : ""}
    ${about.script ? `<p class="dz-note">Written by a script: named by its place in the page.</p>` : ""}
    ${about.made ? `<p class="dz-note">Made in the prototype (a copy or an insert).</p>` : ""}
  </div>`;
}

const MIX = (v) => v === M.MIXED;
const tokChip = (name) => `<span class="dz-tok">${esc(name)}</span>`;
const offMark = `<span class="dz-off" title="Off the system: not on the ladder or not in the palette">●</span>`;

/** a length: the token's name (or the px), its px now, ↑↓ along the scale, a list of the roles */
function lenField(f, label, v, { group = "space", wide = false, aria, keyLabel } = {}) {
  const mixed = MIX(v);
  const text = mixed ? "" : v.token ? v.token.name : v.px != null ? String(M.r1(v.px)) : "";
  const now = !mixed && v.token ? M.r1(v.token.now) : "";
  return `<div class="dz-f dz-len${wide ? " dz-wide" : ""}${!mixed && v.token ? " is-tok" : ""}${!mixed && v.off ? " is-off" : ""}" data-f="${f}" data-group="${group}">
    <span class="dz-l" data-scrub title="Drag to scrub · ↑↓ steps along the scale (⇧: three)">${esc(keyLabel || label)}</span>
    <input type="text" class="dz-in" value="${esc(text)}" placeholder="${mixed ? "Mixed" : ""}" aria-label="${esc(aria || label)}" spellcheck="false" autocomplete="off">
    ${now !== "" ? `<span class="dz-px" title="at ${T.ctxs[0].w} × ${T.ctxs[0].h}">${now}</span>` : !mixed && v.token == null && v.px != null ? `<span class="dz-unit">px</span>` : ""}
    ${!mixed && v.off ? offMark : ""}
    ${group !== "ladder" ? `<button type="button" class="dz-dd" tabindex="-1" aria-label="Pick a role (⌥↓)" title="Pick a role (⌥↓)">▾</button>` : ""}
  </div>`;
}

const ENUMS = {};                    // field → its options, for wiring the custom select
function enumField(f, label, v, options) {
  const cur = MIX(v) ? "" : v.declared && options.some((o) => (Array.isArray(o) ? o[0] : o) === v.declared) ? v.declared : v.value;
  const list = options.map((o) => (Array.isArray(o) ? { value: o[0], label: o[1] } : { value: o, label: o }));
  if (!MIX(v) && cur && !list.some((o) => o.value === cur)) list.push({ value: cur, label: cur });
  ENUMS[f] = list;
  return `<div class="dz-f dz-enum" data-f="${f}"><span class="dz-l">${esc(label)}</span>${selectHTML({ value: cur, options: list, aria: label, mixed: MIX(v) })}</div>`;
}

function segField(f, label, v, options) {
  const cur = MIX(v) ? null : v.value;
  return `<div class="dz-f dz-seg" data-f="${f}" role="group" aria-label="${esc(label)}"><span class="dz-l">${esc(label)}</span>
    <div class="dz-segs">${options.map(([val, glyph, title]) => `<button type="button" data-v="${esc(val)}" aria-pressed="${val === cur}" title="${esc(title)}">${esc(glyph)}</button>`).join("")}</div></div>`;
}

function alignField(V, disp) {
  const a = [V.direction, V.justifyContent, V.alignItems, V.justifyItems].some(MIX) ? null : M.alignOf({ display: disp, direction: V.direction.value, justifyContent: V.justifyContent.value, alignItems: V.alignItems.value, justifyItems: V.justifyItems.value });
  const names = ["start", "centre", "end"];
  let cells = "";
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
    const onIt = a && a.x === x && a.y === y;
    const tab = a ? onIt : x === 0 && y === 0;
    cells += `<button type="button" data-x="${x}" data-y="${y}" aria-pressed="${!!onIt}" tabindex="${tab ? 0 : -1}" aria-label="Align ${names[y]} vertically, ${names[x]} horizontally"><i></i></button>`;
  }
  return `<div class="dz-f dz-align" data-f="align" role="group" aria-label="Alignment (arrows move, Enter sets)"><div class="dz-grid">${cells}</div>${a ? "" : `<span class="dz-note">${esc(/grid/.test(disp) ? V.justifyItems.value || "" : V.justifyContent.value || "")}</span>`}</div>`;
}

function gapFields(V, disp) {
  const same = !MIX(V.rowGap) && !MIX(V.colGap) && M.valueKey(V.rowGap) === M.valueKey(V.colGap);
  if (same || /flex/.test(disp)) {
    const col = /column/.test(MIX(V.direction) ? "" : V.direction.value || "");
    return lenField(same ? "gap" : col ? "row-gap" : "column-gap", "Gap", same ? V.rowGap : col ? V.rowGap : V.colGap, { aria: "Gap", keyLabel: "Gap", group: "gap" });
  }
  return lenField("row-gap", "Rows", V.rowGap, { aria: "Gap between rows", keyLabel: "↕", group: "gap" }) + lenField("column-gap", "Columns", V.colGap, { aria: "Gap between columns", keyLabel: "↔", group: "gap" });
}

function paddingFields(V) {
  const ks = ["pad-top", "pad-right", "pad-bottom", "pad-left"];
  const allSame = ks.every((k) => !MIX(V[k])) && ks.every((k) => M.valueKey(V[k]) === M.valueKey(V["pad-top"]));
  const isLinked = linked == null ? allSame : linked;
  const lbl = { "pad-top": ["↑", "Padding top"], "pad-right": ["→", "Padding right"], "pad-bottom": ["↓", "Padding bottom"], "pad-left": ["←", "Padding left"] };
  return `<div class="dz-pad${isLinked ? " is-linked" : ""}"><div class="dz-sub"><span>Padding</span><button type="button" class="dz-linkbtn" data-act="link" aria-pressed="${isLinked}" title="${isLinked ? "The four sides move together: click to edit each" : "Each side on its own: click to move them together"}">${isLinked ? "⛓" : "⛓︎̸"}<span class="vh">${isLinked ? "Linked" : "Not linked"}</span></button></div>
    <div class="dz-grid4">${ks.map((k) => lenField(k.replace("pad-", "padding-"), lbl[k][1], V[k], { aria: lbl[k][1], keyLabel: lbl[k][0] })).join("")}</div></div>`;
}

const SIZE_MODES = [{ value: "fixed", label: "Fixed" }, { value: "fill", label: "Fill" }, { value: "hug", label: "Hug" }];
function sizeField(ax, key, v) {
  const mode = MIX(v) ? "" : v.mode;
  return `<div class="dz-size" data-ax="${ax}">
    ${lenField(ax, ax === "width" ? "Width" : "Height", v, { group: "size", aria: ax === "width" ? "Width" : "Height", keyLabel: key })}
    <div class="dz-mode" data-mode-for="${ax}">${selectHTML({ value: mode, options: SIZE_MODES, aria: `${ax === "width" ? "Width" : "Height"}: fixed, fill or hug`, mixed: mode === "" })}</div></div>`;
}

function colourField(f, label, v) {
  const mixed = MIX(v);
  const sw = mixed ? "transparent" : v.token ? v.token.value : v.hex || "transparent";
  const clear = !mixed && (!v.hex || /^#[\da-f]{6}00$/.test(v.hex));   // fully transparent: nothing painted
  const name = mixed ? "Mixed" : v.token ? v.token.name : clear ? "none" : v.hex;
  const sub = mixed ? "" : v.token ? (v.token.via ? `via ${v.token.via.join(" → ")}` : "") : v.near ? `= ${v.near}, not written as it` : v.declared ? v.declared : "";
  return `<div class="dz-f dz-colour${!mixed && v.token ? " is-tok" : ""}${!mixed && v.off ? " is-off" : ""}" data-f="${f}">
    <span class="dz-l">${esc(label)}</span>
    <button type="button" class="dz-cbtn" aria-haspopup="dialog" aria-label="${esc(label)}: ${esc(name)}. Pick from the palette">
      <span class="sw" style="--c:${esc(sw)}"></span><span class="dz-cname">${!mixed && v.token ? tokChip(name) : esc(name)}</span>${!mixed && v.off ? offMark : ""}
      ${!mixed && v.inherited ? `<span class="dz-inh" title="Inherited from ${esc(v.inherited)}">inherited</span>` : ""}
    </button>
    ${sub ? `<div class="dz-csub">${esc(sub)}</div>` : ""}
  </div>`;
}

function trackField(v) {
  const mixed = MIX(v);
  const text = mixed ? "" : v.token ? v.token.name : v.em != null ? String(v.em) : "";
  return `<div class="dz-f dz-len dz-track${!mixed && v.token ? " is-tok" : ""}${!mixed && v.off ? " is-off" : ""}" data-f="letter-spacing" data-group="track">
    <span class="dz-l" data-scrub title="Drag to scrub · ↑↓ 0.01em (⇧: 0.05)">Tracking</span>
    <input type="text" class="dz-in" value="${esc(text)}" placeholder="${mixed ? "Mixed" : ""}" aria-label="Tracking (em)" spellcheck="false" autocomplete="off">
    ${!mixed && v.token ? `<span class="dz-px">${esc(v.token.value)}</span>` : `<span class="dz-unit">em</span>`}${!mixed && v.off ? offMark : ""}
    ${tracking().length ? `<button type="button" class="dz-dd" tabindex="-1" aria-label="Pick a tracking (⌥↓)">▾</button>` : ""}
  </div>`;
}

function pctField(f, label, v) {
  return `<div class="dz-f dz-len dz-pct" data-f="${f}" data-group="pct"><span class="dz-l" data-scrub title="Drag to scrub · ↑↓ 5% (⇧: 25%)">${esc(label)}</span>
    <input type="text" class="dz-in" value="${MIX(v) ? "" : v.value}" placeholder="${MIX(v) ? "Mixed" : ""}" aria-label="${esc(label)} (%)" spellcheck="false" autocomplete="off"><span class="dz-unit">%</span></div>`;
}

function hideField(v) {
  const hidden = !MIX(v) && v.value === "hidden";
  return `<div class="dz-f dz-hide" data-f="hide"><button type="button" class="dz-eye" aria-pressed="${hidden}" title="${hidden ? "Hidden (display: none): click to show" : "Shown: click to hide (display: none)"}">${hidden ? "◌ Hidden" : "◉ Shown"}</button></div>`;
}

// ── round 3: the element's kind (7), a held state (35), its component (23, 39, 22), custom properties (6) ──

/** the kind of HTML element in words, with its tag: «Link · <a> → catalog/» */
function kindRow(el) {
  const attrs = {}; for (const a of el.attributes) if (!/^data-sk/.test(a.name)) attrs[a.name] = a.value;
  const k = elementKind({ tag: el.tagName, attrs });
  return `<div class="dz-kindrow"><span class="dz-kword">${esc(k.word)}</span><code class="dz-tag">&lt;${esc(k.tag)}&gt;</code>${k.detail ? `<span class="dz-kdetail" title="${esc(k.detail)}">${esc(k.detail)}</span>` : ""}</div>`;
}

let held = null;            // { state, key, items: [{ frame, el, release }] } a state held in the selection's frames
const keyOf = (items) => items.map((i) => JSON.stringify(i.anchor)).join("|");
/** a state is held on the selected elements; a new selection lets it go, a reloaded frame holds it again */
function syncHold(items) {
  if (!held) return;
  if (held.key !== keyOf(items)) { release(); return; }
  const same = held.items.length === items.length && held.items.every((h, i) => h.el === items[i].el);
  if (!same) { const st = held.state; release(); holdOn(items, st); }
}
function release() {
  if (!held) return;
  for (const h of held.items) { try { h.release(); } catch {} }
  held = null;
  emit("hold", null);
}
function holdOn(items, state) {
  const out = [];
  for (const it of items) {
    const win = it.el.ownerDocument.defaultView, sk = win && win.__skProto;
    let rel;
    if (sk && typeof sk.hold === "function") { sk.hold(it.el, state); rel = () => { try { sk.hold(null); } catch {} }; }
    else rel = holdState(it.el.ownerDocument, it.el, state);
    out.push({ frame: it.frame, el: it.el, release: rel });
  }
  held = { state, key: keyOf(items), items: out };
}
/** hold a state on the selection (null: back to the default); the panel then reads and edits that state */
export function setState(state) {
  const items = app.sel ? app.sel.items.filter(liveItem) : [];
  release();
  if (state && items.length) holdOn(items, state);
  emitHold();
  draw();
}
function emitHold() { try { const h = heldState(); emit("hold", h); } catch {} }
/** what is held now: { anchor, state, frame } (a comment remembers it: §16) */
export function heldState() { return held ? { state: held.state, anchor: app.sel?.primary?.anchor || null, frame: held.items[0]?.frame?.id || null } : null; }

function stateRow(p) {
  let states = [];
  try { states = statesOf(p.el.ownerDocument, p.el); } catch {}
  if (held && !states.includes(held.state)) states.push(held.state);
  if (!states.length) return "";
  const opts = stateOpts = [{ value: "", label: "Default" }, ...states.map((s) => ({ value: s, label: STATE_WORD[s] || s }))];
  return `<div class="dz-f dz-enum dz-staterow${held ? " is-held" : ""}" data-f="state"><span class="dz-l">State</span>${selectHTML({ value: held?.state || "", options: opts, aria: "State to show and edit" })}</div>
    ${held ? `<p class="dz-held">The frame holds <b>${esc(STATE_WORD[held.state] || held.state)}</b>: edits land in that state.</p>` : ""}`;
}
let stateOpts = [];
const STATE_WORD = { hover: "Hover", "focus-visible": "Focus (keyboard)", focus: "Focus", active: "Pressed", "focus-within": "Focus within", checked: "Checked", open: "Open" };

/** the element's component: name, part, its variants and states as the real thing, what differs from it */
function componentSection() {
  if (T.mode !== "board" || !T.comp) return "";
  const c = T.comp, ops = app.proto ? app.proto.opsOn(T.items[0].anchor) : [];
  const diffs = overridesOf(ops);
  return `<section class="sect dz-sect dz-comp" aria-label="Component"><h3><span class="dz-cicon" aria-hidden="true">◇</span>${esc(c.comp.name)}${c.part ? `<span class="dz-cpart">› ${esc(c.part.replace(c.comp.name + "__", ""))}</span>` : ""}${c.modifiers.length ? `<span class="dz-cmods">${c.modifiers.map((m) => esc(m.replace(c.comp.name, ""))).join(" ")}</span>` : ""}
      <button type="button" class="dz-link dz-gomain" data-act="main" title="Go to main component (⌥⌘M)">Main ↗</button></h3>
    <div class="dz-spec" data-spec aria-label="${esc(c.comp.name)}: its variants and states, drawn by the site"></div>
    ${diffs.length ? `<div class="dz-diffs"><div class="dz-sub"><span>Differs from the component</span><button type="button" class="dz-link" data-act="reset-all" title="Reset every change to the component">Reset all</button></div>
      <ul class="dz-difflist">${diffs.map((d, i) => `<li><span class="dz-dprop">${esc(d.prop)}${d.state ? ` <i>${esc(d.state)}</i>` : ""}</span><span class="dz-dval${d.off ? " is-off" : ""}" title="${esc(d.value)}">${esc(d.token || d.value)}</span><button type="button" class="dz-x" data-reset="${i}" aria-label="Reset ${esc(d.prop)} to the component" title="Reset to the component">↺</button></li>`).join("")}</ul></div>` : `<p class="dz-note">Same as the component: no changes on this element.</p>`}
  </section>`;
}

/** the custom properties: any CSS property on the element (comment 6) */
function customSection() {
  if (T.mode !== "board") return "";
  const ops = T.items.length === 1 && app.proto ? app.proto.opsOn(T.items[0].anchor) : [];
  const list = customProps(ops).filter((d) => (d.state || null) === (T.state || null));
  return `<section class="sect dz-sect dz-custom" aria-label="Custom properties"><h3>Custom properties<button type="button" class="dz-add" data-act="add-prop" aria-label="Add a property" title="Add any CSS property">+</button></h3>
    ${list.map((d, i) => `<div class="dz-f dz-cprop" data-cp="${i}" data-prop="${esc(d.prop)}"><span class="dz-l dz-cpname" title="${esc(d.prop)}">${esc(d.prop)}</span><input type="text" class="dz-in" value="${esc(d.value)}" aria-label="${esc(d.prop)}" spellcheck="false" autocomplete="off"><button type="button" class="dz-x" data-cpx="${i}" aria-label="Remove ${esc(d.prop)}" title="Remove">×</button></div>`).join("")}
    <div class="dz-newprop" hidden><div class="dz-f"><input type="text" class="dz-in dz-np-name" placeholder="property" aria-label="Property name" spellcheck="false" autocomplete="off"></div><div class="dz-f"><input type="text" class="dz-in dz-np-val" placeholder="value" aria-label="Value" spellcheck="false" autocomplete="off"></div></div>
  </section>`;
}

/** reset properties of the element to its component: the ops that set them lose them (one step per op) */
async function resetProps(diffs) {
  const ops = app.proto.opsOn(T.items[0].anchor);
  const byOp = new Map();
  for (const d of diffs) { if (!byOp.has(d.op)) byOp.set(d.op, []); byOp.get(d.op).push(d.prop); }
  const gone = [], keep = [];
  for (const [id, props] of byOp) {
    const op = ops.find((o) => o.id === id); if (!op) continue;
    let left = op.props; for (const p of props) left = left && withoutProp({ props: left }, p);
    gone.push(id);
    if (left) keep.push({ ...op, id: undefined, at: undefined, props: left });
  }
  if (!gone.length) return;
  const words = diffs.length === 1 ? diffs[0].prop : `${diffs.length} properties`;
  await app.proto.remove(gone, { label: `${T.items[0].about?.name || "element"}: ${words} reset to the component` });
  if (keep.length) await app.proto.edit(keep.map(({ id, at, ...o }) => o), { label: `${T.items[0].about?.name || "element"}: the other changes kept` });
}

function wireMore() {
  const st = root.querySelector('[data-f="state"] .ctl-select');
  if (st) wireSelect(st, { options: stateOpts, onChange: (v) => setState(v || null) });
  const main = root.querySelector('[data-act="main"]');
  if (main) main.addEventListener("click", () => goToMain());
  const spec = root.querySelector("[data-spec]");
  if (spec && T.comp) drawSpec(spec);
  const diffs = T.comp && app.proto ? overridesOf(app.proto.opsOn(T.items[0].anchor)) : [];
  root.querySelectorAll("[data-reset]").forEach((b) => b.addEventListener("click", () => resetProps([diffs[+b.dataset.reset]])));
  root.querySelector('[data-act="reset-all"]')?.addEventListener("click", () => resetProps(diffs));
  // custom properties
  const cps = customProps(T.items.length === 1 && app.proto ? app.proto.opsOn(T.items[0].anchor) : []).filter((d) => (d.state || null) === (T.state || null));
  root.querySelectorAll(".dz-cprop").forEach((box) => {
    const d = cps[+box.dataset.cp], inp = box.querySelector("input");
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); if (inp.value.trim() && inp.value !== d.value) commit({ [d.prop]: { value: inp.value.trim() } }, d.prop, inp.value.trim()); } if (e.key === "Escape") { inp.value = d.value; inp.blur(); } });
    inp.addEventListener("input", () => { if (inp.value.trim()) preview({ [d.prop]: { value: inp.value.trim() } }); });
    inp.addEventListener("blur", () => { endPreview(); setTimeout(afterTyping, 0); });
  });
  root.querySelectorAll("[data-cpx]").forEach((b) => b.addEventListener("click", () => resetProps([cps[+b.dataset.cpx]])));
  const add = root.querySelector('[data-act="add-prop"]'), np = root.querySelector(".dz-newprop");
  if (add && np) {
    const name = np.querySelector(".dz-np-name"), val = np.querySelector(".dz-np-val");
    add.addEventListener("click", () => { np.hidden = false; name.focus(); });
    const suggest = () => {
      const q = name.value.trim().toLowerCase();
      const hits = CSS_PROPS.filter((p) => p.startsWith(q) || (q.length > 2 && p.includes(q))).slice(0, 12);
      if (!q || !hits.length || hits.includes(q)) return;
      openList(name, { items: hits, onPick: (v) => { name.value = v; val.focus(); } });
    };
    name.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === "Tab" && !e.shiftKey) { if (!isPropName(name.value)) { if (e.key === "Enter") { e.preventDefault(); name.classList.add("bad"); } return; } e.preventDefault(); val.focus(); } if (e.key === "ArrowDown") { e.preventDefault(); suggest(); } if (e.key === "Escape") { np.hidden = true; } });
    name.addEventListener("input", () => name.classList.remove("bad"));
    const prop = () => name.value.trim().toLowerCase();
    val.addEventListener("input", () => { if (isPropName(prop()) && val.value.trim()) preview({ [prop()]: { value: val.value.trim() } }); });
    val.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); endPreview(); np.hidden = true; return; }
      if (e.key !== "Enter") return;
      e.preventDefault();
      if (!isPropName(prop())) { name.classList.add("bad"); name.focus(); return; }
      const v = val.value.trim(); if (!v) return;
      const ok = (() => { try { return CSS.supports(prop(), v) || prop().startsWith("--"); } catch { return false; } })();
      if (!ok) { val.classList.add("bad"); return; }
      const p = prop();
      name.value = ""; val.value = ""; np.hidden = true;               // not typing any more: the redraw shows the new row
      commit({ [p]: { value: v } }, p, v);
    });
  }
}

let specNow = null;
function drawSpec(box) {
  specNow?.destroy(); specNow = null;
  const c = T.comp, p = T.items[0];
  const variants = variantsOf(c.comp), states = statesOfComp(c.comp);
  const inst = c.root;
  specNow = specimenFrame(p.frame, inst, { variants, states, block: c.comp.name }, box);
  const mine = specNow;
  mine.ready.then((x) => {
    box.parentNode?.querySelector(".dz-spec-more")?.remove();
    if (!x?.more || specNow !== mine || !box.isConnected) return;
    const n = document.createElement("button");
    n.type = "button"; n.className = "dz-link dz-spec-more";
    n.textContent = `${x.more} more kind${x.more > 1 ? "s" : ""} in the Components view ↗`;
    n.addEventListener("click", () => goToMain());
    box.after(n);
  });
}

/** «Go to main component» (22): the components list and the component's set */
export function goToMain(el = T?.items?.[0]?.el) {
  const c = el ? componentOf(el) : null;
  if (!c) return false;
  emit("go-main", { name: c.comp.name, part: c.part, modifiers: c.modifiers });
  return true;
}

// ── focus kept across a redraw ──

function focusKey(a = document.activeElement) {
  if (!root || !a || !root.contains(a)) return null;
  const f = a.closest("[data-f]");
  if (!f) return a.dataset.act ? { act: a.dataset.act } : null;
  const list = [...f.querySelectorAll("button, input, select")];
  return { f: f.dataset.f, i: list.indexOf(a), sel: a.tagName === "INPUT" ? [a.selectionStart, a.selectionEnd] : null };
}
function restoreFocus(k) {
  if (!k) return;
  let el = null;
  if (k.act) el = root.querySelector(`[data-act="${k.act}"]`);
  else { const f = root.querySelector(`[data-f="${k.f}"]`); if (f) el = [...f.querySelectorAll("button, input, select")][k.i] || f.querySelector("input, select, button"); }
  if (!el) return;
  el.focus({ preventScroll: true });
  if (k.sel && el.tagName === "INPUT") { try { el.select(); } catch {} }
}

// ── editing ──

/** the op for these props: the board's selected elements, or the component's rule */
function opFor(props) {
  if (T.mode === "component") return { kind: "style", scope: "component", rule: T.rule, props };
  return { kind: "style", scope: "element", targets: T.items.map((i) => i.anchor), props, ...(T.state ? { state: T.state } : {}) };
}
function labelFor(what, value) {
  if (T.mode === "component") return `${T.rule.selector}: ${what} → ${value} (component)`;
  return M.labelOf(T.items.map((i) => (i.about || describe(i.el)).name), what, value) + (T.state ? ` (${T.state})` : "");
}
function preview(props) { try { app.proto.preview({ ops: [{ ...opFor(props), id: "o-preview" }] }); } catch (e) { console.error(e); } }
function endPreview() { try { app.proto.endPreview(); } catch {} }
async function commit(props, what, value) {
  endPreview();
  const op = opFor(props);
  const res = await app.proto.edit(op, { label: labelFor(what, value) });
  return res;
}

const PROP_WORD = { "padding-top": "padding top", "padding-right": "padding right", "padding-bottom": "padding bottom", "padding-left": "padding left", padding: "padding", gap: "gap", "row-gap": "row gap", "column-gap": "column gap", "font-size": "type role", "border-width": "border width", "border-radius": "radius", width: "width", height: "height", "letter-spacing": "tracking", opacity: "opacity", color: "colour", "background-color": "fill", "border-color": "border colour", "border-style": "border style", "font-weight": "weight", "text-transform": "case", display: "display", "flex-direction": "direction" };

/** the properties a length field writes: padding moves four sides when linked, gap writes both */
function propsFor(f) {
  if (/^padding-/.test(f) && root.querySelector(".dz-pad.is-linked")) return { props: ["padding-top", "padding-right", "padding-bottom", "padding-left"], word: "padding" };
  return { props: [f], word: PROP_WORD[f] || f };
}

/** the roles a length field steps through: space for spacing, type for the role, size (and space) for sizes */
function rolesFor(group) {
  const c = T.ctxs[0];
  const kinds = group === "type" ? ["type"] : group === "space" ? ["space"] : [];
  const list = group === "gap" ? gapRoles(app.scale.roles) : group === "size" ? sizeRoles(app.scale.roles) : app.scale.roles.filter((r) => kinds.includes(r.kind));
  return list.map((r) => ({ name: r.name, css: cssVarOf(r), px: r.px, now: app.scale.at(r, c.w, c.h), role: r, group: r.group || null }));
}

/** a length value as a prop: a role → its var() and token, a px → off when it is not on the ladder */
function lenProp(v) {
  if (v.role) { const r = app.scale.roles.find((x) => x.name === v.role); return { value: `var(${cssVarOf(r)})`, token: r.name }; }
  if (v.raw) return { value: v.raw };
  const px = Math.round(v.px * 100) / 100;
  return M.onLadder(px, app.scale.ladder) ? { value: `${px}px` } : { value: `${px}px`, off: true };
}
const lenWords = (v) => (v.role ? v.role : v.raw ? v.raw : `${M.r1(v.px)}px${M.onLadder(v.px, app.scale.ladder) ? "" : " (off the ladder)"}`);

function wire() {
  root.querySelectorAll("a.src[data-open]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); openInEditor(a.dataset.open); }));
  root.querySelector('[data-act="inspect"]')?.addEventListener("click", () => shell.showRight("inspect"));
  root.querySelector('[data-act="link"]')?.addEventListener("click", () => { linked = !root.querySelector(".dz-pad.is-linked"); draw(); });
  root.querySelectorAll(".dz-len").forEach(wireLen);
  root.querySelectorAll(".dz-enum").forEach((box) => {
    const f = box.dataset.f, b = box.querySelector(".ctl-select");
    wireSelect(b, { options: ENUMS[f] || [], onPreview: (v) => (v == null ? endPreview() : preview({ [f]: { value: v } })), onChange: (v) => { if (v) commit({ [f]: { value: v } }, PROP_WORD[f] || f, v); } });
  });
  root.querySelectorAll(".dz-seg").forEach((box) => {
    const f = box.dataset.f;
    box.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { if (b.getAttribute("aria-pressed") === "true") return; commit({ [f]: { value: b.dataset.v } }, PROP_WORD[f] || f, b.title.toLowerCase()); }));
  });
  root.querySelectorAll(".dz-mode").forEach((box) => wireSelect(box.querySelector(".ctl-select"), { options: SIZE_MODES, onChange: (m) => {
    const ax = box.dataset.modeFor; if (!m) return;
    const v = T.vals[ax];
    const value = m === "fill" ? "100%" : m === "hug" ? (ax === "width" ? "fit-content" : "auto") : `${Math.round(MIX(v) || v.px == null ? 0 : v.px)}px`;
    const px = parseFloat(value);
    commit({ [ax]: m === "fixed" ? lenProp({ px }) : { value } }, ax, m === "fixed" ? `fixed ${value}` : m === "fill" ? "fill (100%)" : `hug (${value})`);
  } }));
  root.querySelectorAll(".dz-colour").forEach(wireColour);
  wireAlign();
  root.querySelector(".dz-eye")?.addEventListener("click", toggleHidden);
  if (T.mode === "board") wireMore();
}

/** a length field: typing, ↑↓ with a pause before writing, scrubbing its label, the list of roles */
function wireLen(box) {
  const f = box.dataset.f, group = box.dataset.group, input = box.querySelector(".dz-in");
  const field = T.vals[{ "padding-top": "pad-top", "padding-right": "pad-right", "padding-bottom": "pad-bottom", "padding-left": "pad-left", gap: "rowGap", "row-gap": "rowGap", "column-gap": "colGap", "font-size": "fontSize", "border-width": "borderWidth", "border-radius": "radius", width: "width", height: "height", "letter-spacing": "track", opacity: "opacity" }[f]];
  const start = () => (MIX(field) ? valueOfMixed(group) : group === "track" ? (field.token ? { track: field.token.name, em: parseFloat(field.token.value) } : { em: field.em || 0 }) : group === "pct" ? { pct: field.value } : field.token ? { role: field.token.name, px: field.token.now } : { px: field.px || 0 });
  let cur = null;                                                   // the value shown while it moves
  let written = false;                                              // this field's value is on its way: a blur (the redraw
                                                                    // that follows removes the field) must not write it again
  const show = (v) => {
    cur = v;
    input.value = v.role || v.track || (v.em != null ? String(v.em) : v.pct != null ? String(v.pct) : v.raw ? v.raw : String(M.r1(v.px)));
    box.classList.toggle("is-tok", !!(v.role || v.track));
    box.classList.toggle("is-off", group !== "pct" && group !== "track" && !v.role && !v.raw && v.px != null && !M.onLadder(v.px, app.scale.ladder));
    const pxEl = box.querySelector(".dz-px");
    if (pxEl && v.role) pxEl.textContent = M.r1(rolesFor(group).find((r) => r.name === v.role)?.now ?? "");
  };
  const step = (v, dir, n) => {
    if (group === "pct") return { pct: Math.max(0, Math.min(100, (v.pct ?? 100) + dir * 5 * n)) };
    if (group === "track") return { em: Math.round(((v.em || 0) + dir * 0.01 * n) * 1000) / 1000 };
    if (v.role) { const roles = rolesFor(group); const name = M.stepRoles(roles, v.role, v.px, dir, n); const r = roles.find((x) => x.name === name); return { role: name, px: r.now }; }
    return { px: M.stepLadder(v.px || 0, app.scale.ladder, dir, n) };
  };
  const toProps = (v) => {
    const { props, word } = propsFor(f);
    let p;
    if (group === "pct") p = { value: String(Math.round(v.pct) / 100) };
    else if (group === "track") { const t = v.track ? tracking().find((x) => x.name === v.track) : null; p = t ? { value: `var(${t.css})`, token: t.name } : { value: `${v.em}em`, ...(v.em && !tracking().some((x) => parseFloat(x.value) === v.em) ? { off: true } : {}) }; }
    else p = lenProp(v);
    const words = group === "pct" ? `${Math.round(v.pct)}%` : group === "track" ? (v.track || `${v.em}em`) : lenWords(v);
    return { props: Object.fromEntries(props.map((k) => [k, p])), word, words };
  };
  const write = async (v) => {
    const pd = pending.get(f); if (pd) { clearTimeout(pd.timer); pending.delete(f); settle(); }
    if (written) return;
    const { props, word, words } = toProps(v);
    // nothing moved (↑ past the last role of a list, the value typed again): nothing to write
    if (!MIX(field) && JSON.stringify(props) === JSON.stringify(toProps(start()).props)) { endPreview(); input.value = input.defaultValue; cur = null; settle0(); return; }
    written = true; input.dataset.written = "1";
    await commit(props, word, words);
  };
  const later = (v) => {
    const pd = pending.get(f);
    if (pd) clearTimeout(pd.timer); else busy++;
    pending.set(f, { timer: setTimeout(() => write(v), COMMIT_MS), v });
  };
  input.addEventListener("focus", () => { input.select(); });
  input.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.code === "KeyZ" && !pending.has(f) && input.value === input.defaultValue) { e.preventDefault(); app.undo?.(e.shiftKey ? "redo" : "undo"); return; }
    if (e.altKey && e.key === "ArrowDown") { e.preventDefault(); openRoles(box, group, (v) => { show(v); write(v); }); return; }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      if (written) { written = false; delete input.dataset.written; }   // a new gesture after the last one was written
      const base = cur || parseTyped() || start();
      const v = step(base, e.key === "ArrowUp" ? 1 : -1, e.shiftKey ? 3 : 1);
      show(v); preview(toProps(v).props); later(v);
      return;
    }
    if (e.key === "Enter") { e.preventDefault(); const v = parseTyped(); if (v) { show(v); write(v); } else input.classList.add("bad"); return; }
    if (e.key === "Escape") { e.preventDefault(); const pd = pending.get(f); if (pd) { clearTimeout(pd.timer); pending.delete(f); settle(); } endPreview(); cur = null; input.value = input.defaultValue; input.blur(); document.getElementById("canvas")?.focus(); afterTyping(); }
  });
  input.addEventListener("input", () => { input.classList.remove("bad"); written = false; delete input.dataset.written; });
  input.addEventListener("blur", () => {
    if (written || !input.isConnected) return;
    const pd = pending.get(f);
    if (pd) { write(pd.v); return; }
    if (input.value !== input.defaultValue && input.value.trim()) { const v = parseTyped(); if (v) { write(v); return; } input.value = input.defaultValue; }
    setTimeout(afterTyping, 0);
  });
  function parseTyped() {
    const t = input.value.trim();
    if (!t) return null;
    if (group === "pct") { const n = parseFloat(t); return Number.isFinite(n) ? { pct: Math.max(0, Math.min(100, n)) } : null; }
    if (group === "track") { const tr = tracking().find((x) => x.name === t || x.name === "tracking/" + t || x.css === t || `var(${x.css})` === t); if (tr) return { track: tr.name, em: parseFloat(tr.value) }; const n = parseFloat(t); return Number.isFinite(n) ? { em: n } : null; }
    const roles = rolesFor(group);
    const v = M.parseLen(t, roles, { keywords: ["auto", "fit-content", "max-content", "min-content", "100%", "none"] });
    if (!v) return null;
    if (v.role) return { role: v.role, px: roles.find((r) => r.name === v.role).now };
    return v;
  }
  // the role list
  box.querySelector(".dz-dd")?.addEventListener("click", () => openRoles(box, group, (v) => { show(v); write(v); }));
  // scrubbing: drag the label left or right, a step every 6px
  const lab = box.querySelector("[data-scrub]");
  lab?.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    lab.setPointerCapture(e.pointerId);
    const x0 = e.clientX, base = cur || parseTyped() || start();
    let last = 0, moved = null;
    busy++; document.body.classList.add("dz-scrubbing");
    const move = (ev) => {
      const k = Math.trunc((ev.clientX - x0) / 6) * (ev.shiftKey ? 3 : 1);
      if (k === last) return;
      last = k;
      moved = k ? step(base, Math.sign(k), Math.abs(k)) : base;
      show(moved); preview(toProps(moved).props);
    };
    const up = async () => {
      lab.removeEventListener("pointermove", move); lab.removeEventListener("pointerup", up); lab.removeEventListener("pointercancel", up);
      document.body.classList.remove("dz-scrubbing");
      if (moved && last) await write(moved); else endPreview();
      settle();
    };
    lab.addEventListener("pointermove", move); lab.addEventListener("pointerup", up); lab.addEventListener("pointercancel", up);
  });
}

/** where ↑↓ start from a mixed field: the primary's own value */
function valueOfMixed(group) {
  const p = T.all[0];
  return group === "pct" ? { pct: p.opacity.value } : group === "track" ? { em: p.track.em || 0 } : { px: 0 };
}

// ── popovers: the role list and the palette ──

let pop = null;
function closePop(back = true) {
  if (!pop) return;
  const { el, from, onClose } = pop; pop = null;
  el.remove(); removeEventListener("pointerdown", outside, true);
  onClose?.();
  settle();
  if (back && from && from.isConnected) from.focus({ preventScroll: true });
}
const outside = (e) => { if (pop && !pop.el.contains(e.target) && !pop.from.contains(e.target)) closePop(false); };
function openPop(from, html, { onClose, cls = "" } = {}) {
  closePop(false);
  const el = document.createElement("div");
  el.className = "dz-pop " + cls; el.setAttribute("role", "dialog");
  el.innerHTML = html;
  document.body.appendChild(el);
  const r = from.getBoundingClientRect();
  el.style.top = Math.min(r.bottom + 4, innerHeight - el.offsetHeight - 8) + "px";
  el.style.left = Math.max(8, Math.min(r.right - el.offsetWidth, innerWidth - el.offsetWidth - 8)) + "px";
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePop(); return; }
    if (!e.metaKey && !e.ctrlKey && ["Tab", "Enter", " ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) e.stopPropagation();
    if (!e.metaKey && !e.ctrlKey && e.target.tagName === "INPUT") e.stopPropagation();
  });
  busy++;
  pop = { el, from, onClose };
  setTimeout(() => addEventListener("pointerdown", outside, true), 0);
  return el;
}

function openRoles(box, group, pick) {
  const input = box.querySelector(".dz-in");
  if (group === "track") {
    const list = tracking();
    const el = openPop(input, `<div class="dz-list" role="listbox" aria-label="Tracking">${list.map((t) => `<button type="button" role="option" data-v="${esc(t.name)}">${tokChip(t.name)}<span class="dz-pxr">${esc(t.value)}</span></button>`).join("")}<button type="button" role="option" data-v="">${esc("none")}<span class="dz-pxr">0</span></button></div>`);
    listKeys(el, (b) => { closePop(); const t = list.find((x) => x.name === b.dataset.v); pick(t ? { track: t.name, em: parseFloat(t.value) } : { em: 0 }); });
    return;
  }
  const roles = rolesFor(group).sort((a, b) => (a.group || "").localeCompare(b.group || "") || a.now - b.now || a.px[1] - b.px[1]);
  const cur = input.value.trim();
  const c = T.ctxs[0];
  const el = openPop(input, `<div class="dz-list" role="listbox" aria-label="Roles at ${c.w} × ${c.h}"><div class="dz-lh">${group === "type" ? "Type roles" : group === "size" ? "Sizes and spaces" : group === "gap" ? "Gap roles" : "Space roles"} · at ${c.w}</div>${roles.map((r, i) => `${group === "size" && r.group !== roles[i - 1]?.group ? `<div class="dz-lh dz-lh2">${esc(r.group)}</div>` : ""}<button type="button" role="option" data-v="${esc(r.name)}" aria-selected="${r.name === cur}" title="${r.px[0]} → ${r.px[1]}">${tokChip(r.name)}<span class="dz-pxr">${M.r1(r.now)}</span><span class="dz-ends2">${r.px[0]}→${r.px[1]}</span></button>`).join("")}</div>`, { onClose: endPreview });
  listKeys(el, (b) => { closePop(); const r = roles.find((x) => x.name === b.dataset.v); pick({ role: r.name, px: r.now }); }, (b) => { const r = roles.find((x) => x.name === b.dataset.v); if (r) preview(Object.fromEntries(propsFor(box.dataset.f).props.map((k) => [k, lenProp({ role: r.name })]))); }, endPreview);
}

/** a list of buttons: ↑↓ move, Enter picks; hovering or moving onto one may preview it */
function listKeys(el, pick, onFocus, onLeave) {
  const bs = [...el.querySelectorAll("button")];
  bs.forEach((b, i) => {
    b.addEventListener("click", () => pick(b));
    b.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); bs[(i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length].focus(); }
      if (e.key === "Home") { e.preventDefault(); bs[0].focus(); } if (e.key === "End") { e.preventDefault(); bs[bs.length - 1].focus(); }
    });
    if (onFocus) { b.addEventListener("focus", () => onFocus(b)); b.addEventListener("pointerenter", () => onFocus(b)); }
  });
  if (onLeave) el.addEventListener("pointerleave", onLeave);
  (el.querySelector('[aria-selected="true"]') || bs[0])?.focus();
}

const GROUP_TITLE = { ink: "Ink", ground: "Grounds", white: "White in alpha", brand: "Brand" };

function wireColour(box) {
  const f = box.dataset.f, btn = box.querySelector(".dz-cbtn");
  const v = T.vals[{ color: "color", "background-color": "bg", "border-color": "borderColor" }[f]];
  btn.addEventListener("click", () => openPalette(btn, f, v));
  btn.addEventListener("keydown", (e) => { if (e.key === "ArrowDown" && e.altKey) { e.preventDefault(); openPalette(btn, f, v); } });
}

function openPalette(btn, f, v) {
  const list = app.state.colours || [];
  const groups = new Map();
  for (const c of list) { const g = c.group || "colours"; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(c); }
  const cur = MIX(v) ? null : v.token?.name || null;
  const word = PROP_WORD[f];
  const el = openPop(btn, `<div class="dz-pal" aria-label="The palette">
    ${[...groups].map(([g, cs]) => `<div class="dz-pg"><div class="dz-lh">${esc(GROUP_TITLE[g] || g[0].toUpperCase() + g.slice(1))}</div><div class="dz-sws">${cs.map((c) => `<button type="button" class="dz-sw" data-name="${esc(c.name)}" aria-pressed="${c.name === cur}" aria-label="${esc(c.name)} ${esc(c.value)}" title="${esc(c.name)} · ${esc(c.value)}"><span class="sw" style="--c:${esc(c.value)}"></span></button>`).join("")}</div></div>`).join("")}
    <div class="dz-pg dz-custom"><div class="dz-lh">Off the palette <span class="dz-off">●</span></div>
      <div class="dz-crow"><button type="button" class="dz-anyc" style="--c:${esc((!MIX(v) && v.hex) || "#000000")}" aria-label="Any colour: a picker" title="Any colour (off the system)"></button><input type="text" class="dz-hex" value="${esc(!MIX(v) && v.off ? v.hex || "" : "")}" placeholder="#rrggbb" aria-label="Any colour as hex (off the system)" spellcheck="false"></div>
      <p class="dz-note">Kept and marked off the system.</p></div>
    <div class="dz-pname" aria-live="polite">${esc(cur || "")}</div>
  </div>`, { cls: "dz-pop--pal", onClose: endPreview });
  const sws = [...el.querySelectorAll(".dz-sw")], nameEl = el.querySelector(".dz-pname");
  const props = (c) => ({ [f]: { value: `var(${c.css || `--c-${c.name}`})`, token: c.name } });
  const pickC = (c) => { closePop(); commit(props(c), word, c.name); };
  const cols = 8;
  sws.forEach((b, i) => {
    const c = list.find((x) => x.name === b.dataset.name);
    b.addEventListener("click", () => pickC(c));
    const show = () => { preview(props(c)); nameEl.textContent = `${c.name} · ${c.value}`; };
    b.addEventListener("pointerenter", show); b.addEventListener("focus", show);
    b.addEventListener("keydown", (e) => {
      const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
      if (d) { e.preventDefault(); const n = sws[Math.max(0, Math.min(sws.length - 1, i + d))]; n.focus(); }
    });
  });
  el.querySelector(".dz-pal").addEventListener("pointerleave", () => { endPreview(); nameEl.textContent = cur || ""; });
  const hex = el.querySelector(".dz-hex"), any = el.querySelector(".dz-anyc");
  const custom = (h) => { const hit = list.find((c) => norm(c.value) === norm(h)); if (hit) return pickC(hit); closePop(); commit({ [f]: { value: h, off: true } }, word, `${h} (off the palette)`); };
  // any colour: the studio's own picker (comment 11), in place of the palette
  any.addEventListener("click", () => {
    const start = (!MIX(v) && v.hex) || "#000000";
    closePop(false);
    busy++;
    openColour(btn, { value: start, title: "Any colour · off the system", onInput: (h) => (h ? preview({ [f]: { value: h } }) : endPreview()), onPick: (h) => custom(h), onClose: () => settle() });
  });
  hex.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); const h = M.parseHex(hex.value); if (h) custom(h); else hex.classList.add("bad"); } });
  hex.addEventListener("input", () => { hex.classList.remove("bad"); const h = M.parseHex(hex.value); if (h) preview({ [f]: { value: h } }); });
  (el.querySelector('.dz-sw[aria-pressed="true"]') || sws[0])?.focus();
}

function wireAlign() {
  const box = root.querySelector(".dz-align"); if (!box) return;
  const bs = [...box.querySelectorAll("button")];
  const V = T.vals, disp = V.display.value, dir = MIX(V.direction) ? "row" : V.direction.value;
  const set = (b) => {
    const x = +b.dataset.x, y = +b.dataset.y;
    const props = M.alignProps({ display: disp, direction: dir }, x, y);
    const names = ["start", "centre", "end"];
    commit(Object.fromEntries(Object.entries(props).map(([k, v]) => [k, { value: v }])), "alignment", `${names[y]} · ${names[x]}`);
  };
  bs.forEach((b, i) => {
    b.addEventListener("click", () => set(b));
    b.addEventListener("keydown", (e) => {
      const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 3, ArrowUp: -3 }[e.key];
      if (d) { e.preventDefault(); const n = bs[Math.max(0, Math.min(8, i + d))]; bs.forEach((x) => (x.tabIndex = -1)); n.tabIndex = 0; n.focus(); }
    });
  });
}

/** hide with display: none; show again by taking back the prototype's own hiding when it is one, else display: revert */
async function toggleHidden() {
  const hidden = !MIX(T.vals.hidden) && T.vals.hidden.value === "hidden";
  if (!hidden) return commit({ display: { value: "none" } }, "visibility", "hidden");
  if (T.mode === "board") {
    const mine = T.items.flatMap((i) => app.proto.opsOn(i.anchor)).filter((o) => o.kind === "style" && o.props && Object.keys(o.props).length === 1 && o.props.display?.value === "none");
    if (mine.length) { await app.proto.remove([...new Set(mine.map((o) => o.id))], { label: labelFor("visibility", "shown") }); return; }
  }
  return commit({ display: { value: "revert-layer" } }, "visibility", "shown");
}

function openInEditor(fileLine) {
  fetch(`${location.origin}/__open-in-editor?file=${encodeURIComponent(`${app.state.root || ""}${fileLine}`)}`).catch(() => {});
}

// for tests and the curious
export const designState = () => ({ target: T, busy, pending: pending.size });
