// The prototype in a page (CONTRACTS.md §4). The studio's Vite plugin puts this into every page the dev server serves,
// after studio/anchor.js, as one classic script at the end of <body>: it runs before the site's own modules, so a
// duplicated or moved element is in place before the site's scripts look for it. So the board's frames, a plain tab
// and `site-kit studio shoot` all show the same prototype. `?sk-proto=0` shows the page without it;
// `?sk-proto-skip=o-1,o-2` without those ops («make it real» checks the code that way).
//
// Element styles go into one <style data-sk-proto> as [data-sk-s~="<op>"] { … !important } (the element was chosen
// on the canvas: its value wins over the site's rules, at every screen). Component styles are set on the page's own
// rule for the component's class, so an @container override still wins, as it would in the code. The token changes
// come as CSS text from the server (checked by the site's tokens build on a copy) and are appended last. Structure ops
// change the DOM and keep an undo each, so taking an op away (undo) needs no reload.
//
// window.__skProto = { apply(payload), preview(spec), endPreview(), applied(), payload() } — the studio calls these in
// its frames for instant feedback while a value is scrubbed, before the server has written anything.
/* global ATTR, find, anchorOf, stampPlaces, looseStart */
(function () {
  if (window.__skProto) return;
  const doc = document;
  const params = new URLSearchParams(location.search);
  const off = params.get("sk-proto") === "0";
  const skip = new Set((params.get("sk-proto-skip") || "").split(",").filter(Boolean));
  const ROUTE = (doc.currentScript && doc.currentScript.dataset.route) || "/__studio/";
  const dataEl = doc.getElementById("sk-proto-data");
  stampPlaces(doc);                                                    // before any op moves a thing: anchor.js
  let payload = { gen: 0, page: "", ops: [], tokensCss: "" };
  try { if (dataEl) payload = JSON.parse(dataEl.textContent); } catch (e) { console.warn("studio: the prototype's data could not be read", e); }

  // ── what is applied now ──
  let applied = [];                         // [{ id, sig, undo }] structure and text ops, in order
  let dataUndo = null;                      // the data ops' undo (applier-data.js)
  let compUndo = [];                        // component patches: [{ rule, prop, value, priority }] as they were
  let previewSpec = null;
  // what an op does, not when or by whom: the server adds `at` and `by` to an op the studio applied a moment before, and
  // that echo must not take the op back and do it again (a duplicated element would be a new node, the selection stale)
  const sigOf = (op) => JSON.stringify(op, function (k, v) { return this === op && (k === "at" || k === "by" || k === "label") ? undefined : v; });
  const sheetEl = (attr) => { let el = doc.querySelector(`style[${attr}]`); if (!el) { el = doc.createElement("style"); el.setAttribute(attr, ""); (doc.head || doc.documentElement).appendChild(el); } return el; };

  // ── structure: each op does its change and returns how to take it back ──
  const mark = (root, id, n) => {
    root.setAttribute(ATTR.made, `${id}:${n}`);
    [...root.querySelectorAll("*")].forEach((d, i) => d.setAttribute(ATTR.made, `${id}:${n}/${i}`));
    // a copy is not the original: its own style tags are its op's to give (it keeps the original's look until then)
    return root;
  };
  const place = (node, to, fallbackAfter) => {
    const parent = to && to.parent ? find(doc, to.parent) : null;
    const before = to && to.before ? find(doc, to.before) : null;
    if (parent) { parent.insertBefore(node, before && before.parentElement === parent ? before : null); return true; }
    if (fallbackAfter && fallbackAfter.parentElement) { fallbackAfter.after(node); return true; }
    return false;
  };
  const STRUCT = {
    duplicate(op) {
      const el = find(doc, op.target); if (!el) return null;
      const copy = mark(el.cloneNode(true), op.id, 0);
      if (!place(copy, op.to, el)) return null;
      return () => copy.remove();
    },
    move(op) {
      const el = find(doc, op.target); if (!el) return null;
      const parent = el.parentElement, next = el.nextSibling;
      if (!place(el, op.to, null)) return null;
      return () => { if (parent) parent.insertBefore(el, next && next.parentNode === parent ? next : null); };
    },
    delete(op) {
      const el = find(doc, op.target); if (!el) return null;
      const parent = el.parentElement, next = el.nextSibling;
      el.remove();
      return () => { if (parent) parent.insertBefore(el, next && next.parentNode === parent ? next : null); };
    },
    insert(op) {
      const t = doc.createElement("template"); t.innerHTML = op.html;
      const nodes = [...t.content.children].map((n, i) => mark(n, op.id, i));
      if (!nodes.length) return null;
      const frag = doc.createDocumentFragment(); nodes.forEach((n) => frag.appendChild(n));
      if (!place(frag, op.to, op.from ? find(doc, op.from) : null)) return null;
      return () => nodes.forEach((n) => n.remove());
    },
  };
  function applyOne(op) {
    try {
      if (op.kind === "structure" && STRUCT[op.op]) return STRUCT[op.op](op);
      if (op.kind === "text") { const el = find(doc, op.target); if (!el) return null; const was = el.innerHTML; el.textContent = op.text; return () => { el.innerHTML = was; }; }
    } catch (e) { console.warn("studio: an op could not be applied", op.id, e); }
    return null;
  }

  // ── styles ──
  const PSEUDO = new Set(["hover", "focus", "focus-visible", "focus-within", "active", "checked", "disabled"]);
  const decl = (props) => Object.entries(props || {}).map(([p, v]) => `${p}: ${v.value} !important;`).join(" ");
  function styleElements(ops) {
    for (const el of doc.querySelectorAll(`[${ATTR.style}]`)) el.removeAttribute(ATTR.style);
    const css = [];
    for (const op of ops) {
      if (op.kind !== "style" || op.scope !== "element") continue;
      let hit = 0;
      for (const a of op.targets || []) { const el = find(doc, a); if (el) { el.setAttribute(ATTR.style, ((el.getAttribute(ATTR.style) || "") + " " + op.id).trim()); hit++; } }
      if (!hit) continue;
      // a change in a state (CONTRACTS.md §18): shown while the frame holds the state, and on the real state too
      const st = typeof op.state === "string" && /^[a-z][a-z-]{0,30}$/.test(op.state) ? op.state : null;
      const sel = `[${ATTR.style}~="${op.id}"]`;
      css.push(st ? `${sel}[data-sk-hold~="${st}"]${PSEUDO.has(st) ? `, ${sel}:${st}` : ""} { ${decl(op.props)} }` : `${sel} { ${decl(op.props)} }`);
    }
    return css.join("\n");
  }
  // a selector as the browser prints it and as it is written, made alike (spaces, quotes)
  const norm = (s) => String(s || "").replace(/\s*([>+~,])\s*/g, "$1").replace(/["']/g, "").replace(/\s+/g, " ").trim();
  // a condition as the browser prints it and as it is written, made alike: spaces, and min-/max- written as ranges (the
  // CSS build turns «(min-width: 43rem)» into «(width >= 43rem)», in @media and @container alike)
  const normAt = (s) => String(s || "").replace(/^@(media|container|supports)\s*/, "").replace(/\s+/g, " ").replace(/\(\s*/g, "(").replace(/\s*\)/g, ")")
    .replace(/\((min|max)-(width|height|inline-size|block-size):\s*([^)]+)\)/g, (m, mm, f, v) => `(${f} ${mm === "min" ? ">=" : "<="} ${v.trim()})`).trim();
  // «not» before one range turned round, as the build does: «not (width >= 70em)» → «(width < 70em)»
  const FLIP = { ">=": "<", "<=": ">", ">": "<=", "<": ">=" };
  const notOf = (q) => { const m = /^\(([\w-]+) (>=|<=|>|<) ([^()]+)\)$/.exec(q.trim()); return m ? `(${m[1]} ${FLIP[m[2]]} ${m[3]})` : null; };
  // an at-rule as the source writes it against the one the page has: a custom media query, «(--mouse)», reaches the
  // page already resolved by the CSS build, so it is resolved through the payload's map (and «not (--x)» turned round
  // as the build does); only a name the map does not know stands for any condition in its place
  function atMatches(pageAt, opAt) {
    const a = normAt(pageAt), cm = (payload && payload.customMedia) || {};
    const val = (name) => { const v = String(cm[name]).trim(); return normAt(/^\(.*\)$/.test(v) ? v : "(" + v + ")"); };
    let b = normAt(opAt);
    b = b.replace(/\bnot \((--[\w-]+)\)/g, (m, name) => (cm[name] && notOf(val(name))) || m);
    b = b.replace(/\((--[\w-]+)\)/g, (m, name) => (cm[name] ? val(name) : m));
    if (a === b || a.replace(/[()]/g, "") === b.replace(/[()]/g, "")) return true;
    if (!/\(--[\w-]+\)/.test(b)) return false;
    const re = new RegExp("^" + b.split(/\(--[\w-]+\)/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\(.+\\)") + "$");
    return re.test(a);
  }
  function rulesFor(selector, at = []) {
    const want = norm(selector), out = [];
    const walk = (rules, chain) => {
      for (const r of rules) {
        if (r.selectorText != null && r.style) { if (norm(r.selectorText) === want && chain.length === at.length && chain.every((c, i) => atMatches(c, at[i]))) out.push(r); }
        else if (r.cssRules && (r.conditionText != null || r.media)) walk(r.cssRules, chain.concat((r.constructor.name === "CSSContainerRule" ? "@container " : r.constructor.name === "CSSSupportsRule" ? "@supports " : "@media ") + (r.conditionText || (r.media && r.media.mediaText) || "")));
        else if (r.cssRules) walk(r.cssRules, chain);
      }
    };
    for (const sh of doc.styleSheets) { if (sh.ownerNode && (sh.ownerNode.hasAttribute("data-sk-proto") || sh.ownerNode.hasAttribute("data-sk-tokens") || sh.ownerNode.hasAttribute("data-sk-preview"))) continue; try { walk(sh.cssRules, []); } catch {} }
    return out;
  }
  // a patched rule is put back whole, as its text was: a longhand written through a shorthand with var() (qq's
  // .btn: font: 700 var(--type-control) / 1 …) reads as "" one by one, and removing it would break the shorthand
  function keep(list, rule) { if (!list.some((u) => u.rule === rule)) list.push({ rule, css: rule.style.cssText }); }
  function restore(list) { for (const u of list.reverse()) { try { u.rule.style.cssText = u.css; } catch {} } }
  function styleComponents(ops) {
    restore(compUndo);
    compUndo = [];
    let missing = 0;
    for (const op of ops) {
      if (op.kind !== "style" || op.scope !== "component") continue;
      const rules = rulesFor(op.rule.selector, op.rule.at || []);
      if (!rules.length) { missing++; continue; }
      for (const r of rules) for (const [p, v] of Object.entries(op.props || {})) {
        keep(compUndo, r);
        r.style.setProperty(p, v.value, r.style.getPropertyPriority(p));
      }
    }
    return missing;
  }

  // ── apply a payload: structure ops by their common start with what is applied, then every style anew ──
  function apply(next) {
    if (next) payload = next;
    if (off) return { applied: 0 };
    const ops = (payload.ops || []).filter((o) => !skip.has(o.id));
    const struct = ops.filter((o) => o.kind === "structure" || o.kind === "text");
    let same = 0;
    while (same < applied.length && same < struct.length && applied[same].id === struct[same].id && applied[same].sig === sigOf(struct[same])) same++;
    for (let i = applied.length - 1; i >= same; i--) { try { applied[i].undo && applied[i].undo(); } catch {} }
    applied = applied.slice(0, same);
    for (const op of struct.slice(same)) applied.push({ id: op.id, sig: sigOf(op), undo: applyOne(op) });
    // a data cell changed (comment 47): every text of that item on the page, after the structure (applier-data.js)
    try { if (dataUndo) dataUndo(); } catch {}
    dataUndo = null;
    const data = ops.filter((o) => o.kind === "data");
    if (data.length && typeof applyData === "function") { try { dataUndo = applyData(doc, data); } catch (e) { console.warn("studio: a data change could not be applied", e); } }
    sheetEl("data-sk-proto").textContent = styleElements(ops);
    restore(previewUndo); previewUndo = [];                              // the preview's text sits on top: off first, on again below
    const missing = styleComponents(ops);
    sheetEl("data-sk-tokens").textContent = payload.tokensCss || "";
    moveSteps();
    if (previewSpec) preview(previewSpec);
    return { applied: ops.length, missed: applied.filter((a) => !a.undo).map((a) => a.id), missingRules: missing };
  }

  // a layout step the prototype moved (a step op: the page has the width written in, so no declaration changes):
  // the page's own container rules of that width put back with the new one (applier-media.js); undone first, so an
  // op that goes takes its rules back with it
  let stepsUndo = null, stepsKey = "";
  function moveSteps(force) {
    const steps = typeof stepsOfMedia === "function" ? stepsOfMedia(payload.tokensMedia) : {};
    const key = JSON.stringify(steps);
    if (key === stepsKey && !force) return;
    try { if (stepsUndo) stepsUndo(); } catch {}
    stepsUndo = null; stepsKey = key;
    if (Object.keys(steps).length && typeof moveRules === "function") { try { stepsUndo = moveRules(doc.styleSheets, { steps }); } catch (e) { console.warn("studio: a moved step could not be shown", e); } }
  }
  // the page's stylesheets may come after the first apply (a module's <style>, a <link> still loading): moved again then
  let stepsSoon = 0;
  const stepsAgain = () => { if (stepsKey === "{}" || stepsKey === "") return; clearTimeout(stepsSoon); stepsSoon = setTimeout(() => moveSteps(true), 30); };
  try {
    new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) {
      if (n.nodeName === "LINK") n.addEventListener("load", stepsAgain, { once: true });
      if ((n.nodeName === "STYLE" || n.nodeName === "LINK") && !Object.keys(n.dataset || {}).some((k) => k.startsWith("sk"))) stepsAgain();
    } }).observe(doc.head, { childList: true });
    window.addEventListener("load", stepsAgain);
  } catch {}

  // ── preview: values shown while scrubbing, never saved; { ops: [element or component style ops], vars: { "--x": "12px" } } ──
  let previewUndo = [], previewVars = [];
  function preview(spec) {
    endPreview(true);
    previewSpec = spec;
    const css = [];
    (spec.ops || []).forEach((op, i) => {
      if (op.kind === "style" && op.scope === "element") {
        for (const a of op.targets || []) { const el = find(doc, a); if (el) el.setAttribute("data-sk-pv", ((el.getAttribute("data-sk-pv") || "") + " p" + i).trim()); }
        css.push(`[data-sk-pv~="p${i}"] { ${decl(op.props)} }`);
      } else if (op.kind === "style" && op.scope === "component") {
        for (const r of rulesFor(op.rule.selector, op.rule.at || [])) for (const [p, v] of Object.entries(op.props || {})) { keep(previewUndo, r); r.style.setProperty(p, v.value, r.style.getPropertyPriority(p)); }
      }
    });
    sheetEl("data-sk-preview").textContent = css.join("\n");
    for (const [n, v] of Object.entries(spec.vars || {})) { doc.documentElement.style.setProperty(n, v); previewVars.push(n); }
  }
  function endPreview(keepSpec) {
    restore(previewUndo);
    previewUndo = [];
    for (const n of previewVars) doc.documentElement.style.removeProperty(n);
    previewVars = [];
    for (const el of doc.querySelectorAll("[data-sk-pv]")) el.removeAttribute("data-sk-pv");
    const pv = doc.querySelector("style[data-sk-preview]"); if (pv) pv.textContent = "";
    if (!keepSpec) previewSpec = null;
  }

  // ── a state held in the frame while it is edited (CONTRACTS.md §18): hold(anchor, "hover"), hold(null) lets go ──
  let release = null;
  function hold(anchor, state) {
    try { if (release) release(); } catch {}
    release = null;
    if (!anchor || !state || typeof holdState !== "function") return false;
    const el = anchor.nodeType === 1 ? anchor : find(doc, anchor);
    if (!el) return false;
    release = holdState(doc, el, state);
    return true;
  }
  window.__skProto = { apply, preview, endPreview: () => endPreview(false), applied: () => applied.map((a) => ({ id: a.id, ok: !!a.undo })), payload: () => payload, anchorOf, find, hold };
  const result = apply();
  if (result.missed && result.missed.length) console.warn(`studio: ${result.missed.length} change(s) of the prototype found no element here`, result.missed);
  // a loose element (§15): the page as it is, then its one element alone in the frame (applier-loose.js)
  const looseId = params.get("sk-loose");
  if (looseId && typeof looseStart === "function") looseStart(doc, window, looseId, ROUTE).catch((e) => console.warn("studio: the loose element could not be shown", e));

  // ── live: Vite's socket says the prototype changed, or a stylesheet was swapped (component patches go again) ──
  let fetching = 0;
  const refetch = async () => {
    const mine = ++fetching;
    try {
      const page = payload.page || "";
      const r = await fetch(`${ROUTE}api/proto/page?page=${encodeURIComponent(page)}`, { cache: "no-store" });
      if (!r.ok || mine !== fetching) return;
      apply(await r.json());
      window.dispatchEvent(new CustomEvent("sk-proto", { detail: payload }));
    } catch {}
  };
  import("/@vite/client").then(({ createHotContext }) => {
    const hot = createHotContext("/__site-kit-proto");
    hot.on("site-kit:proto", (data) => { if (!data || data.gen !== payload.gen) refetch(); });
    hot.on("vite:afterUpdate", () => { restore(previewUndo); previewUndo = []; styleComponents((payload.ops || []).filter((o) => !skip.has(o.id))); stepsUndo = null; moveSteps(true); if (previewSpec) preview(previewSpec); });
  }).catch(() => {});
})();
