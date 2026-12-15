// ⌥ measurements (comments 10, 40): with an element selected, holding ⌥ and pointing at another element of the same
// frame shows the distances between the two (Figma's red lines); pointing at the selection itself, or at an element
// that holds it, shows the distances to that box's edges. Each distance is named by the scale's space token it equals
// at the frame's screen («grid/gap · 24»); one that equals no token is marked off the system («23 · off»).
import { app, on } from "./state.js";
import { shell } from "./shell.js";
import { pickAt } from "./pick.js";

const M = { alt: false, at: null, layer: null };
const EPS = 0.75;

/** the space tokens at a frame's screen: [{ name, px }] (the scale's own roles: space and size kinds) */
export function spaceTokens(w, h) {
  const roles = (app.scale?.roles || []).filter((r) => r.kind === "space" || r.kind === "size");
  return roles.map((r) => ({ name: r.name, px: app.scale.at(r, w, h) })).filter((t) => Number.isFinite(t.px) && t.px > 0);
}
/** a distance in words: the token it equals («grid/gap · 24»), else the number marked off the system */
export function nameOf(px, toks) {
  const v = Math.round(px * 10) / 10;
  if (v <= 0) return { text: "0", token: null, off: false };
  const hits = toks.filter((t) => Math.abs(t.px - px) <= EPS);
  if (!hits.length) return { text: `${Math.round(px)} · off`, token: null, off: true };
  // the most specific name first: a gap's role before a block's padding with the same value
  const t = hits.sort((a, b) => (/gap/.test(b.name) - /gap/.test(a.name)) || a.name.length - b.name.length)[0];
  return { text: `${t.name} · ${Math.round(px * 10) / 10}`, token: t.name, off: false, also: hits.length - 1 };
}

/** the lines between two boxes (a: the selection, b: the other), in the frame's pixels: [{ x1, y1, x2, y2, px, dir }] */
export function linesBetween(a, b) {
  const out = [];
  const inside = b.left <= a.left + 0.5 && b.right >= a.right - 0.5 && b.top <= a.top + 0.5 && b.bottom >= a.bottom - 0.5;
  const midY = (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2, midX = (Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2;
  const cy = a.top + a.height / 2, cx = a.left + a.width / 2;
  if (inside) {                                              // the box that holds it: to its four edges
    out.push({ x1: b.left, y1: cy, x2: a.left, y2: cy, px: a.left - b.left, dir: "h" });
    out.push({ x1: a.right, y1: cy, x2: b.right, y2: cy, px: b.right - a.right, dir: "h" });
    out.push({ x1: cx, y1: b.top, x2: cx, y2: a.top, px: a.top - b.top, dir: "v" });
    out.push({ x1: cx, y1: a.bottom, x2: cx, y2: b.bottom, px: b.bottom - a.bottom, dir: "v" });
    return out.filter((l) => l.px > 0.25);
  }
  const holds = a.left <= b.left + 0.5 && a.right >= b.right - 0.5 && a.top <= b.top + 0.5 && a.bottom >= b.bottom - 0.5;
  if (holds) return linesBetween(b, a);
  const overlapY = Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top), overlapX = Math.min(a.right, b.right) > Math.max(a.left, b.left);
  const y = overlapY ? midY : cy, x = overlapX ? midX : cx;
  if (b.left >= a.right) out.push({ x1: a.right, y1: y, x2: b.left, y2: y, px: b.left - a.right, dir: "h" });
  else if (b.right <= a.left) out.push({ x1: b.right, y1: y, x2: a.left, y2: y, px: a.left - b.right, dir: "h" });
  if (b.top >= a.bottom) out.push({ x1: x, y1: a.bottom, x2: x, y2: b.top, px: b.top - a.bottom, dir: "v" });
  else if (b.bottom <= a.top) out.push({ x1: x, y1: b.bottom, x2: x, y2: a.top, px: a.top - b.bottom, dir: "v" });
  return out;
}

function clear() { M.layer?.remove(); M.layer = null; M.shown = null; }
function draw() {
  clear();
  const p = app.sel?.primary;
  if (!M.alt || !M.at || !p?.el?.isConnected || M.at.frame !== p.frame) return;
  const f = p.frame, other = M.at.el;
  if (!other || other === p.el) return;
  const a = p.el.getBoundingClientRect(), b = other.getBoundingClientRect();
  const toks = spaceTokens(f.w, f.h);
  const lines = linesBetween(a, b);
  const layer = document.createElement("div"); layer.className = "mz";
  const box = (r, cls) => `<div class="mz-box ${cls}" style="left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px"></div>`;
  layer.innerHTML = box(b, "mz-other") + lines.map((l) => {
    const n = nameOf(l.px, toks);
    const lx = Math.min(l.x1, l.x2), ly = Math.min(l.y1, l.y2), w = Math.abs(l.x2 - l.x1), h = Math.abs(l.y2 - l.y1);
    return `<div class="mz-line mz-${l.dir}${n.off ? " off" : ""}" style="left:${lx}px;top:${ly}px;width:${l.dir === "h" ? w : 0}px;height:${l.dir === "v" ? h : 0}px"></div>
      <div class="mz-lab${n.off ? " off" : ""}" data-px="${Math.round(l.px * 10) / 10}" data-token="${n.token || ""}" style="left:${lx + w / 2}px;top:${ly + h / 2}px">${n.text}</div>`;
  }).join("");
  f.hl.appendChild(layer);
  M.layer = layer;
  M.shown = lines.map((l) => ({ px: Math.round(l.px * 10) / 10, dir: l.dir, ...nameOf(l.px, toks) }));
}

export function initMeasure() {
  shell.sheet("design.css");
  const track = (e) => {
    const alt = !!e.altKey;
    if (e.type === "pointermove") {
      const hit = app.board?.frameAt?.(e.clientX, e.clientY);
      const doc = hit?.frame?.doc?.();
      let el = null;
      if (doc) { try { el = pickAt(doc, hit.x, hit.y); } catch { el = doc.elementFromPoint(hit.x, hit.y); } }
      if (el && el.nodeType !== 1) el = null;
      M.at = hit && el ? { frame: hit.frame, el } : null;
    }
    if (alt !== M.alt || e.type === "pointermove") { M.alt = alt; if (app.mode === "edit") draw(); else clear(); }
  };
  addEventListener("pointermove", track, { capture: true, passive: true });
  addEventListener("keydown", (e) => { if (e.key === "Alt") { M.alt = true; draw(); } }, true);
  addEventListener("keyup", (e) => { if (e.key === "Alt") { M.alt = false; clear(); } }, true);
  addEventListener("blur", () => { M.alt = false; clear(); });
  on("selection", () => { if (M.alt) draw(); });
  app.measure = { shown: () => M.shown || [], at: (frame, el, alt = true) => { M.at = { frame, el }; M.alt = alt; draw(); return M.shown || []; }, clear };
}
