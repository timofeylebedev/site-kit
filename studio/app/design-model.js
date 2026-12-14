// The Design tab's arithmetic, apart from the page (CONTRACTS.md §3, §8): which declaration wins for a property and
// what a shorthand gives each side, which token a declared value is, the next role or ladder step, what «Mixed» means,
// the words of an op's label and of a repeat. No imports and no DOM, so the tests run it in Node; design.js gives it
// the scale's roles, the ladder and the palette as arguments.

/** the parts of a value split on spaces outside parentheses: "var(--a) 0 calc(1px + 2px)" → three parts */
export function splitTop(v) {
  const out = []; let d = 0, cur = "";
  for (const ch of String(v || "").trim()) {
    if (ch === "(") d++; if (ch === ")") d--;
    if (/\s/.test(ch) && d === 0) { if (cur) out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/** a box shorthand's four sides, as CSS reads 1 to 4 values: [top, right, bottom, left] */
export function sides(v) {
  const p = splitTop(v);
  if (!p.length || p.length > 4) return null;
  const [t, r = t, b = t, l = r] = p;
  return [t, r, b, l];
}

const SIDE = { top: 0, right: 1, bottom: 2, left: 3 };
const WIDTH = /^(thin|medium|thick|0|[\d.]+(px|rem|em)|var\(--[\w-]+(,[^)]*)?\)|calc\(.+\))$/;
const STYLE = /^(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/;
const isColourWord = (s) => /^(#[\da-f]{3,8}|(rgb|hsl|oklch|oklab|lab|lch|color)a?\(.+\)|transparent|currentcolor|[a-z]+)$/i.test(s) && !STYLE.test(s) && !/^(thin|medium|thick)$/i.test(s);

/**
 * the shorthands a longhand may be written in, each with how to take the longhand's part out of the shorthand's text:
 * { "padding-top": [["padding", (v) => sides(v)?.[0]]], … }. The longhand itself is always tried first.
 */
export const SHORTHANDS = (() => {
  const m = {};
  for (const box of ["padding", "margin"]) for (const [s, i] of Object.entries(SIDE)) m[`${box}-${s}`] = [[box, (v) => sides(v)?.[i]], [`${box}-${s === "top" || s === "bottom" ? "block" : "inline"}`, (v) => { const p = splitTop(v); return p[s === "top" || s === "left" ? 0 : 1] ?? p[0]; }]];
  m["row-gap"] = [["gap", (v) => splitTop(v)[0]], ["grid-gap", (v) => splitTop(v)[0]]];
  m["column-gap"] = [["gap", (v) => { const p = splitTop(v); return p[1] ?? p[0]; }], ["grid-gap", (v) => { const p = splitTop(v); return p[1] ?? p[0]; }]];
  // font: [style] [weight] size[/line-height] family — the size is the part before «/», or the part before the family
  m["font-size"] = [["font", (v) => { const p = splitTop(v.replace(/\s*\/\s*/, " / ")); const i = p.indexOf("/"); if (i > 0) return p[i - 1]; const sz = p.find((x) => /^(var\(--[\w-]+.*\)|[\d.]+(px|rem|em|%)|clamp\(.+\)|calc\(.+\))$/.test(x)); return sz; }]];
  m["font-weight"] = [["font", (v) => splitTop(v).find((x) => /^([1-9]00|bold|bolder|lighter)$/.test(x))]];
  m["background-color"] = [["background", (v) => { const p = splitTop(v); return p.reverse().find((x) => /^var\(--/.test(x) || (isColourWord(x) && !/^(none|repeat|no-repeat|center|top|left|right|bottom|cover|contain|fixed|scroll)$/i.test(x) && !/^url\(/.test(x))); }]];
  m["border-style"] = [["border", (v) => splitTop(v).find((x) => STYLE.test(x))]];
  return m;
})();
// a border's parts: a word is easy; with two var()s the first is the width and the last the colour (qq writes
// «var(--hair) solid var(--line)»), with one it is the colour unless its name says width (hair, width)
SHORTHANDS["border-color"] = [["border", (v) => { const p = splitTop(v); const vars = p.filter((x) => /^var\(--/.test(x)); const words = p.filter((x) => !/^var\(/.test(x) && !STYLE.test(x) && !WIDTH.test(x) && isColourWord(x)); return words[0] || (vars.length > 1 ? vars[vars.length - 1] : vars.find((x) => !/hair|width|border-w/.test(x))); }]];
SHORTHANDS["border-width"] = [["border", (v) => { const p = splitTop(v); const w = p.find((x) => /^(thin|medium|thick|0|[\d.]+(px|rem|em))$/.test(x)); if (w) return w; const vars = p.filter((x) => /^var\(--/.test(x)); return vars.length > 1 ? vars[0] : vars.find((x) => /hair|width|border-w/.test(x)); }]];

/**
 * the declaration that wins for `prop` among rules as inspect.js lists them (the matching ones, most specific and
 * latest first; each { active, pseudo, decls: [{ p, v, important }] }), reading shorthands too:
 * { value, important, rule, from: "padding" | null } or null. Later declarations of one rule win over earlier ones.
 */
export function winning(rules, prop) {
  const short = SHORTHANDS[prop] || [];
  let best = null;
  for (const r of rules) {
    if (r.active === false || r.pseudo) continue;
    for (let i = r.decls.length - 1; i >= 0; i--) {
      const d = r.decls[i];
      let value = null, from = null;
      if (d.p === prop) value = d.v;
      else { const s = short.find(([name]) => name === d.p); if (s) { value = s[1](d.v) ?? null; from = d.p; if (value == null) continue; } }
      if (value == null) continue;
      const hit = { value: String(value).trim(), important: !!d.important, rule: r, from };
      if (!best) best = hit; else if (hit.important && !best.important) best = hit;
      if (best.important) return best;
      break;                                                     // the rest of this rule is earlier: it loses
    }
  }
  return best;
}

/** the custom property a value is: "var(--space-m)" → "--space-m"; "var(--x, 4px)" → "--x"; anything else → null */
export function varName(v) {
  const m = /^\s*var\(\s*(--[\w-]+)\s*(,[\s\S]*)?\)\s*$/.exec(String(v || ""));
  return m ? m[1] : null;
}

/** a length in px from a declared or computed text ("24px", "1.5rem" with the root's font size, "0"), else null */
export function pxOf(v, rem = 16) {
  const m = /^\s*(-?[\d.]+)(px|rem|em)?\s*$/.exec(String(v ?? ""));
  if (!m) return null;
  return +m[1] * (m[2] === "rem" || m[2] === "em" ? rem : 1);
}

/** round for showing: at most one decimal */
export const r1 = (v) => Math.round(v * 10) / 10;

/** the next ladder value from v, n steps up (dir 1) or down (dir −1); a value between steps goes to the neighbour first */
export function stepLadder(v, ladder, dir, n = 1) {
  let x = v;
  for (let i = 0; i < n; i++) {
    let next;
    if (dir > 0) next = ladder.find((s) => s > x + 1e-9);
    else for (let k = ladder.length - 1; k >= 0; k--) if (ladder[k] < x - 1e-9) { next = ladder[k]; break; }
    if (next == null) break;
    x = next;
  }
  return x;
}

/**
 * the next role from the current one, n steps: roles as [{ name, now, px }] (their values at the frame's screen),
 * ordered by now (then by the wider end); from a raw px, the first role above or below it. Returns a name, or the
 * current one at an end.
 */
export function stepRoles(roles, current, px, dir, n = 1) {
  const list = [...roles].sort((a, b) => a.now - b.now || a.px[1] - b.px[1] || a.name.localeCompare(b.name));
  if (!list.length) return null;
  let i = list.findIndex((r) => r.name === current);
  if (i < 0) {
    // from a raw value: the first role past it counts as one step (going down, the first of its equals)
    if (dir > 0) { i = list.findIndex((r) => r.now > px + 1e-9); if (i < 0) return list[list.length - 1].name; }
    else { const k = [...list].reverse().findIndex((r) => r.now < px - 1e-9); if (k < 0) return list[0].name; i = list.length - 1 - k; while (i > 0 && Math.abs(list[i - 1].now - list[i].now) < 0.05) i--; }
    n--;
  }
  // a step goes to the next value, not the next name: roles equal at this screen (they differ elsewhere) are one step,
  // and the first of them in the order is taken; the list of roles offers every one of them
  let j = i;
  for (let k = 0; k < n; k++) {
    const here = list[j].now;
    let m = j + dir;
    while (m >= 0 && m < list.length && Math.abs(list[m].now - here) < 0.05) m += dir;
    if (m < 0 || m >= list.length) break;
    if (dir < 0) while (m > 0 && Math.abs(list[m - 1].now - list[m].now) < 0.05) m--;
    j = m;
  }
  return list[j].name;
}

/** whether a px value is on the ladder (a ladder with fewer than two values has no opinion) */
export const onLadder = (v, ladder) => !ladder || ladder.length < 2 || ladder.some((s) => Math.abs(s - v) < 1e-6);

/**
 * what a person typed into a length field: a number ("24", "24px", "1.5rem"), a role ("section/gap", its css name
 * "--section-gap", or a part of its name that only one role has: "gap"), or nothing understood:
 * { px } | { role: name } | { raw: "auto" } | null
 */
export function parseLen(text, roles = [], { keywords = [] } = {}) {
  const t = String(text || "").trim();
  if (!t) return null;
  if (keywords.includes(t)) return { raw: t };
  const n = pxOf(t);
  if (n != null) return { px: n };
  const v = varName(t) || (t.startsWith("--") ? t : null);
  const lower = t.toLowerCase();
  const exact = roles.find((r) => r.name === t || r.css === v || r.css === t);
  if (exact) return { role: exact.name };
  const part = roles.filter((r) => r.name.toLowerCase().includes(lower));
  if (part.length === 1) return { role: part[0].name };
  const tail = roles.filter((r) => r.name.toLowerCase().endsWith("/" + lower) || r.name.toLowerCase() === lower);
  if (tail.length === 1) return { role: tail[0].name };
  return null;
}

/** a hex colour as typed: "#abc", "abc", "#aabbcc", "#aabbccdd" → "#aabbcc[dd]" lower case, else null */
export function parseHex(text) {
  let t = String(text || "").trim().toLowerCase().replace(/^#?/, "#");
  if (/^#[\da-f]{3}$/.test(t)) t = "#" + [...t.slice(1)].map((c) => c + c).join("");
  return /^#[\da-f]{6}([\da-f]{2})?$/.test(t) ? t : null;
}

/** the same value across a multi-selection, or MIXED: values compare by their key (a token's name, else the text) */
export const MIXED = Symbol("mixed");
export function shared(values, key = (v) => v) {
  if (!values.length) return null;
  const k0 = key(values[0]);
  return values.every((v) => key(v) === k0) ? values[0] : MIXED;
}

/** the key a field's value compares by: its token when it has one (frames of other sizes give other px), else its text */
export const valueKey = (v) => (v == null ? "" : v.token ? "t:" + (v.token.name || v.token) : v.declared != null ? "d:" + v.declared : "v:" + (v.text ?? v.value ?? (v.px != null ? Math.round(v.px * 10) / 10 : "")));

/** the words of an op's label: «hero › link: padding → space/m»; several elements: «hero › link + 2: …» */
export function labelOf(names, prop, value) {
  const uniq = [...new Set(names)];
  const who = !names.length ? "selection" : uniq.length === 1 ? (names.length > 1 ? `${names.length} × ${uniq[0]}` : uniq[0]) : `${uniq[0]} + ${names.length - 1}`;
  return `${who}: ${prop} → ${value}`;
}

/** a noun in the plural, roughly (cards, boxes, entries), for «1 of 25 cards» */
export function plural(word) {
  if (/[^aeiou]y$/.test(word)) return word.slice(0, -1) + "ies";
  if (/(s|x|z|ch|sh)$/.test(word)) return word + "es";
  return word + "s";
}

/**
 * the sentence about an element made from data: «1 of 25 cards, from src/data/products.json» (the element is an item),
 * «in 3 of 3 hero › links, from data/site.json» (it sits inside one); with the item's own key when it has one.
 * rep: describe()'s repeat { i, of, from, key }; name: the item element's name; inside: the element is a descendant
 */
export function repeatText(rep, name, { inside = false } = {}) {
  if (!rep) return "";
  const last = String(name || "").split(" › ").pop().replace(/\s*\(.*\)$/, "");
  const noun = !last || /^«|^[a-z0-9]+$/.test(last) && !String(name).includes("›") && /^(li|div|a|span|article|section|tr|td|p|ul|ol|button|img|figure)$/.test(last) ? "items" : plural(last);
  const key = rep.key ? String(rep.key).replace(/^[\w-]+=/, "") : "";
  return `${inside ? "In " : ""}${rep.i} of ${rep.of} ${noun}, from ${rep.from}${key ? `, item ${key}` : ""}`;
}

// ── layout ──

/** a width or height as Figma names it: fixed (a length), fill (100%, stretch) or hug (auto, fit-content) */
export function sizingOf(declared, { blockLevel = true, axis = "width" } = {}) {
  const v = String(declared || "").trim();
  if (!v || v === "auto") return axis === "width" && blockLevel ? (v ? "hug" : "fill") : "hug";
  if (/^(100%|stretch|-webkit-fill-available|-moz-available)$/.test(v)) return "fill";
  if (/^(fit-content|max-content|min-content|auto)$/.test(v)) return "hug";
  return "fixed";
}
export const SIZING = { fill: "100%", hug: { width: "fit-content", height: "auto" } };

const START = /^(flex-start|start|left|top|self-start|normal|stretch|baseline)$/, END = /^(flex-end|end|right|bottom|self-end)$/;
const pos = (v) => (v === "center" ? 1 : END.test(v || "") ? 2 : START.test(v || "") || !v ? 0 : null);

/**
 * where a flex or grid container puts its children, as the 3 × 3 grid shows it: { x: 0..2, y: 0..2 } or null (the
 * values are something the grid has no cell for, like space-between). A flex column swaps the axes.
 */
export function alignOf({ display, direction, justifyContent, alignItems, justifyItems }) {
  const flex = /flex/.test(display || ""), grid = /grid/.test(display || "");
  if (!flex && !grid) return null;
  if (grid) { const x = pos(justifyItems), y = pos(alignItems); return x == null || y == null ? null : { x, y }; }
  const main = pos(justifyContent), cross = pos(alignItems);
  if (main == null || cross == null) return null;
  return /column/.test(direction || "") ? { x: cross, y: main } : { x: main, y: cross };
}

/** the properties that put a container's children at cell (x, y) of the 3 × 3 grid */
export function alignProps({ display, direction }, x, y) {
  const flexV = ["flex-start", "center", "flex-end"], gridV = ["start", "center", "end"];
  if (/grid/.test(display || "")) return { "justify-items": gridV[x], "align-items": gridV[y] };
  return /column/.test(direction || "") ? { "justify-content": flexV[y], "align-items": flexV[x] } : { "justify-content": flexV[x], "align-items": flexV[y] };
}
