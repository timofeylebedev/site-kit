// The canvas document's rules that do not need a page (CONTRACTS.md §10, §11): ids, what an op does to a list of
// objects, the geometry of shapes. Pure: used by the canvas in the browser and by the unit tests.

const B36 = () => Date.now().toString(36);
let seq = 0;
const R32 = () => (crypto?.getRandomValues ? crypto.getRandomValues(new Uint32Array(1))[0] : Math.floor(Math.random() * 2 ** 32)).toString(16).padStart(8, "0");
// a counter (ids made in one millisecond differ, as a paste of many objects makes them) and 32 random bits
const HEX = () => (seq = (seq + 1) % 1296).toString(36).padStart(2, "0") + R32();
/** a new id: a type letter, time-sortable base 36, a counter, eight random hex */
export const newId = (type) => `${({ frame: "f", section: "s", element: "e", text: "t", note: "n", free: "x", image: "i", video: "v" })[type] || "o"}-${B36()}${HEX()}`;
export const newPageId = () => `p-${B36()}${HEX()}`;

/** the canvas page that stands for a site page, and the slug in its id ("" → home, "catalog/" → catalog) */
export const slugOf = (path) => (String(path || "").replace(/^\/+|\/+$/g, "").replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "home");
export const sitePageId = (path) => `site-${slugOf(path)}`;

/** the next order between two pages' orders (a move takes the midpoint) */
export const orderBetween = (a, b) => (a == null && b == null ? 1 : a == null ? b - 1 : b == null ? a + 1 : (a + b) / 2);

/** apply ops to a page's objects (a copy): put, set, remove. Returns the new list. Ops for other pages are ignored. */
export function applyOps(objects, ops, pageId) {
  let list = objects.map((o) => ({ ...o }));
  for (const op of ops) {
    if (op.put) {
      if (op.put.page && op.put.page !== pageId) { list = list.filter((o) => o.id !== op.put.id); continue; }
      const i = list.findIndex((o) => o.id === op.put.id);
      const o = { ...op.put, page: pageId };
      if (i >= 0) list[i] = o; else list.push(o);
    } else if (op.set) {
      const o = list.find((x) => x.id === op.set.id);
      if (o) { for (const [k, v] of Object.entries(op.set)) { if (v === null) delete o[k]; else o[k] = v; } }
    } else if (op.remove) {
      const gone = list.find((o) => o.id === op.remove);
      list = list.filter((o) => o.id !== op.remove);
      if (gone && gone.type === "section") for (const o of list) if (o.parent === gone.id) delete o.parent;
    }
  }
  return list;
}

/** the bounds of objects: { x, y, w, h } */
export function boundsOf(list) {
  if (!list.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x0 = Math.min(...list.map((o) => o.x)), y0 = Math.min(...list.map((o) => o.y));
  const x1 = Math.max(...list.map((o) => o.x + o.w)), y1 = Math.max(...list.map((o) => o.y + o.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** a regular polygon's or a star's points in a w × h box (the first point at the top) */
export function polyPoints(w, h, sides = 5, ratio = null) {
  const n = Math.max(3, Math.min(12, Math.round(sides))), pts = [];
  const cx = w / 2, cy = h / 2, rx = w / 2, ry = h / 2;
  const count = ratio != null ? n * 2 : n;
  for (let i = 0; i < count; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / count;
    const r = ratio != null && i % 2 ? ratio : 1;
    pts.push([+(cx + Math.cos(a) * rx * r).toFixed(2), +(cy + Math.sin(a) * ry * r).toFixed(2)]);
  }
  return pts;
}

/** a pencil's points smoothed into an SVG path (quadratic curves through the midpoints) */
export function smoothPath(pts) {
  if (!pts.length) return "";
  if (pts.length < 3) return `M${pts.map((p) => p.map((v) => +v.toFixed(1)).join(" ")).join(" L")}`;
  let d = `M${+pts[0][0].toFixed(1)} ${+pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i], [nx, ny] = pts[i + 1];
    d += ` Q${+x.toFixed(1)} ${+y.toFixed(1)} ${+((x + nx) / 2).toFixed(1)} ${+((y + ny) / 2).toFixed(1)}`;
  }
  const l = pts[pts.length - 1];
  return d + ` L${+l[0].toFixed(1)} ${+l[1].toFixed(1)}`;
}

/** drop points closer than `min` to the last kept one (a pencil's stroke stays light) */
export function thin(pts, min = 2) {
  const out = [];
  for (const p of pts) { const l = out[out.length - 1]; if (!l || Math.hypot(p[0] - l[0], p[1] - l[1]) >= min) out.push(p); }
  if (pts.length && out[out.length - 1] !== pts[pts.length - 1]) out.push(pts[pts.length - 1]);
  return out;
}

/** the point on a box's edge where a line toward (tx, ty) from its middle leaves it: an arrow tied to objects */
export function edgePoint(o, tx, ty) {
  const cx = o.x + o.w / 2, cy = o.y + o.h / 2, dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) return [cx, cy];
  const s = Math.min(dx ? (o.w / 2) / Math.abs(dx) : Infinity, dy ? (o.h / 2) / Math.abs(dy) : Infinity);
  return [cx + dx * s, cy + dy * s];
}

/** where the ends of an arrow are now: its own points, or the edges of the objects it is tied to */
export function arrowEnds(a, byId) {
  const pts = a.points && a.points.length >= 2 ? a.points : [[a.x, a.y], [a.x + a.w, a.y + a.h]];
  let p0 = pts[0], p1 = pts[pts.length - 1];
  const f = a.from && byId(a.from.id), t = a.to && byId(a.to.id);
  if (f && t) { p0 = edgePoint(f, t.x + t.w / 2, t.y + t.h / 2); p1 = edgePoint(t, f.x + f.w / 2, f.y + f.h / 2); }
  else if (f) p0 = edgePoint(f, p1[0], p1[1]);
  else if (t) p1 = edgePoint(t, p0[0], p0[1]);
  return [p0, p1];
}

/** the box of a list of points */
export function pointsBox(pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** the preset ("390x844") a size is one of the screens, or null */
export const presetOf = (w, h, sizes) => (sizes.find((z) => z.w === w && z.h === h) ? `${w}x${h}` : null);

/** snap a value to the nearest of targets within `tol`: { v, d, t } (t: the target, or null) */
export function snapTo(v, targets, tol) {
  let best = null;
  for (const t of targets) { const d = Math.abs(t - v); if (d <= tol && (!best || d < best.d)) best = { v: t, d, t }; }
  return best || { v, d: 0, t: null };
}
