// The sizing model of a site's scale.json, in one place: the review page (report/page/report.js, through the classic
// copy report/build.mjs writes) and the studio (studio/app/) both use it; a site's own tokens build may too. Plain
// ES module, no dependencies, the same in Node and in a browser.
//
// A size role has two ends on the ladder: px[0] at the narrowest screen (range.from) and px[1] at the widest
// (range.to). Between them it follows the screen in a straight line, outside it stays flat. A screen short for its
// width counts as a narrower one (range.height: height.from tall counts as range.from wide, height.to as range.to):
//
//   we = min(w, from + (h − height.from) · (to − from) / (height.to − height.from))
//   s  = px[0] + (px[1] − px[0]) · clamp((we − from) / (to − from), 0, 1)
//
// A role may follow its card instead («per»: { from, to } card widths; the card is the column, at most column.max,
// inside the gutter role), or the screen's width alone (by: "width"). Pairs of type.relations keep at least
// relations.min at both ends, and so at every width between (the ratio of two straight lines moves monotonically
// from its value at one end to its value at the other).

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const DEFAULT_RANGE = { from: 320, to: 1440 };

/** the range of a scale (a scale may leave it out: 320 → 1440, no height) */
export const rangeOf = (sc) => (sc && sc.range) || DEFAULT_RANGE;

/** every allowed value of the ladder: 0, then each [step, upTo] in turn ([[2, 24], [4, 64]] → 0, 2 … 24, 28 … 64) */
export function ladderOf(sc) {
  const out = [0];
  let v = 0;
  for (const [step, upTo] of ((sc && sc.ladder) || {}).steps || []) while (v + step <= upTo + 1e-9) { v += step; out.push(v); }
  return out;
}

/** the ladder's value nearest to v (a ladder with one value or none: v itself) */
export function snap(v, ladder) {
  if (!ladder || ladder.length < 2) return v;
  let best = ladder[0];
  for (const x of ladder) if (Math.abs(x - v) < Math.abs(best - v)) best = x;
  return best;
}

/** the next value of the ladder up (dir 1) or down (dir −1) from v */
export function stepOn(v, ladder, dir) {
  if (dir > 0) return ladder.find((x) => x > v + 1e-9) ?? v;
  for (let i = ladder.length - 1; i >= 0; i--) if (ladder[i] < v - 1e-9) return ladder[i];
  return v;
}

/** the width a screen w × h counts as (its effective width) */
export function vpOf(range, w, h) {
  const H = range && range.height;
  if (!H || h == null) return w;
  return Math.min(w, range.from + (h - H.from) * (range.to - range.from) / (H.to - H.from));
}

/** a pair of ends at x on the range: px[0] at range.from, px[1] at range.to, straight between, flat outside */
export const lerp = (px, x, range = DEFAULT_RANGE) => px[0] + (px[1] - px[0]) * clamp((x - range.from) / (range.to - range.from), 0, 1);

/** the roles of a scale as one list: { name, kind: "type" | "space" | "size", px, per, by, css, ...the role's own fields } */
export function rolesOf(sc) {
  const out = [];
  for (const [name, r] of Object.entries((sc && sc.type && sc.type.roles) || {})) out.push({ ...r, name, kind: "type", group: "type" });
  for (const [name, r] of Object.entries((sc && sc.space && sc.space.roles) || {})) out.push({ ...r, name, kind: r.size ? "size" : "space", group: "space" });
  return out;
}

/** the CSS custom property a role is written as: its own `css`, else --<name> with "/" as "-" (type/h2 → --type-h2) */
export const cssVarOf = (role) => role.css || "--" + role.name.replace(/\//g, "-");

/**
 * a role's size on a screen w × h.
 * opts.range: the scale's range; opts.column: { max, gutter } (the column a «per» role's card is measured against);
 * opts.roles: the scale's roles (to find the gutter role by name)
 */
export function roleAt(role, w, h, opts = {}) {
  const range = opts.range || DEFAULT_RANGE;
  if (role.per) {
    const col = opts.column || {};
    const gutter = col.gutter && opts.roles ? opts.roles.find((r) => r.name === col.gutter) : null;
    const card = Math.min(col.max || Infinity, w - 2 * (gutter ? lerp(gutter.px, vpOf(range, w, h), range) : 0));
    return role.px[0] + (role.px[1] - role.px[0]) * clamp((card - role.per.from) / (role.per.to - role.per.from), 0, 1);
  }
  return lerp(role.px, role.by === "width" ? w : vpOf(range, w, h), range);
}

/**
 * the pairs of type.relations, each with its ratio at both ends and whether it keeps the least ratio:
 * [{ a, b, min, k: [at range.from, at range.to], ok, missing }]. `roles` may be edited copies (a drag in progress).
 */
export function relationsOf(sc, roles = rolesOf(sc)) {
  const rel = sc && sc.type && sc.type.relations;
  if (!rel || !rel.pairs) return [];
  const by = new Map(roles.map((r) => [r.name, r]));
  return rel.pairs.map(([a, b]) => {
    const A = by.get(a), B = by.get(b);
    if (!A || !B) return { a, b, min: rel.min, k: [NaN, NaN], ok: false, missing: true };
    const k = [A.px[0] / B.px[0], A.px[1] / B.px[1]];
    return { a, b, min: rel.min, k, ok: k.every((x) => x >= rel.min - 1e-9) };
  });
}

/** what breaks the scale's own rules, as its tokens build would say (ends off the ladder, pairs too close) */
export function problemsOf(sc, roles = rolesOf(sc)) {
  const out = [], lad = new Set(ladderOf(sc)), range = rangeOf(sc);
  if (lad.size > 1) for (const r of roles) if (r.kind !== "size") for (const v of r.px) if (!lad.has(v)) out.push({ role: r.name, text: `${r.name}: ${v} is not on the ladder` });
  for (const p of relationsOf(sc, roles)) {
    if (p.missing) { out.push({ pair: [p.a, p.b], text: `type.relations: no role ${p.a} or ${p.b}` }); continue; }
    p.k.forEach((k, i) => { if (k < p.min - 1e-9) out.push({ pair: [p.a, p.b], end: i, text: `${p.a} / ${p.b} at ${i ? range.to : range.from}: ×${k.toFixed(3)}, less than ×${p.min}` }); });
  }
  return out;
}

/** a scale bound to its range, column and roles: at(role, w, h), vp(w, h), ladder, roles */
export function scaleOf(sc, { column } = {}) {
  const range = rangeOf(sc), roles = rolesOf(sc), ladder = ladderOf(sc);
  const opts = { range, column, roles };
  return { sc, range, roles, ladder, column, vp: (w, h) => vpOf(range, w, h), at: (role, w, h) => roleAt(role, w, h, opts) };
}

export { clamp };
