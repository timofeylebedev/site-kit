// How each canvas object is drawn (CONTRACTS.md §10): in the world's coordinates, so it zooms with the frames, and as
// vectors (SVG, text), so it is sharp at every zoom. Frames, sets and loose elements are the engine's (live pages);
// everything else is drawn here. A free object (Claude's) runs in a sandboxed frame of its own.
import { esc } from "../state.js";
import { polyPoints, arrowEnds } from "./model.js";

/** a short hash: a free object's page is fetched again when what it shows changes */
const hash = (t) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
export const DRAWN = new Set(["section", "rect", "ellipse", "polygon", "star", "line", "arrow", "path", "text", "note", "image", "video", "free"]);
const NS = "http://www.w3.org/2000/svg";
const num = (v, d) => (Number.isFinite(+v) ? +v : d);

/** an arrowhead's two wings at p1 coming from p0 (canvas px) */
function head(p0, p1, size) {
  const a = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]), s = size;
  const w = (d) => [p1[0] - s * Math.cos(a + d), p1[1] - s * Math.sin(a + d)];
  const l = w(0.45), r = w(-0.45);
  return `M${l[0]} ${l[1]} L${p1[0]} ${p1[1]} L${r[0]} ${r[1]}`;
}

/** the inside of an object's box (its element is a div at x, y, w, h) */
export function inner(o, { byId, assetUrl, freeUrl, unsaved }) {
  const fill = o.fill ?? (o.type === "section" ? "rgba(255,255,255,0.04)" : "#d9d9d9");
  const stroke = o.stroke ?? "none", sw = num(o.strokeWidth, o.stroke ? 1 : 0);
  const svg = (body, extra = "") => `<svg xmlns="${NS}" width="100%" height="100%" viewBox="0 0 ${Math.max(1, o.w)} ${Math.max(1, o.h)}" preserveAspectRatio="none" overflow="visible"${extra}>${body}</svg>`;
  switch (o.type) {
    case "section": return `<div class="sec-name"><span>${esc(o.name || "Section")}</span></div>`;
    case "rect": return svg(`<rect x="${sw / 2}" y="${sw / 2}" width="${Math.max(0, o.w - sw)}" height="${Math.max(0, o.h - sw)}" rx="${num(o.radius, 0)}" fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="${sw}"/>`);
    case "ellipse": return svg(`<ellipse cx="${o.w / 2}" cy="${o.h / 2}" rx="${Math.max(0, o.w / 2 - sw / 2)}" ry="${Math.max(0, o.h / 2 - sw / 2)}" fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="${sw}"/>`);
    case "polygon": case "star": {
      const pts = polyPoints(o.w, o.h, o.sides || (o.type === "star" ? 5 : 3), o.type === "star" ? num(o.ratio, 0.45) : null);
      return svg(`<polygon points="${pts.map((p) => p.join(",")).join(" ")}" fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="${sw}" stroke-linejoin="round"/>`);
    }
    case "line": case "arrow": {
      const [p0, p1] = arrowEnds(o, byId);
      const s = o.stroke || "#e8e8ea", w = num(o.strokeWidth, 2);
      const a = [p0[0] - o.x, p0[1] - o.y], b = [p1[0] - o.x, p1[1] - o.y];
      const hd = o.type === "arrow" ? (o.head || "end") : (o.head || "none");
      const size = Math.max(8, w * 4);
      const heads = (hd === "end" || hd === "both" ? head(a, b, size) : "") + (hd === "both" || hd === "start" ? " " + head(b, a, size) : "");
      // its label (§10): small mono type at the middle, on the canvas's ground (a stroke of the ground round the letters, wider than a word space, so the line never shows between words)
      const label = o.label ? `<text class="a-label" x="${(a[0] + b[0]) / 2}" y="${(a[1] + b[1]) / 2}" text-anchor="middle" dominant-baseline="central">${esc(o.label)}</text>` : "";
      return `<svg xmlns="${NS}" class="free-svg" width="1" height="1" overflow="visible"><path d="M${a[0]} ${a[1]} L${b[0]} ${b[1]}" fill="none" stroke="${esc(s)}" stroke-width="${w}" stroke-linecap="round"/>${heads ? `<path d="${heads}" fill="none" stroke="${esc(s)}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>` : ""}${label}<path class="hitline" d="M${a[0]} ${a[1]} L${b[0]} ${b[1]}" fill="none" stroke="transparent" stroke-width="${Math.max(12, w + 10)}"/></svg>`;
    }
    case "path": {
      // drawn in the box it was made in (box), stretched to the object's size; the stroke keeps its width
      const s = o.stroke || "#e8e8ea", w = num(o.strokeWidth, 2), [bw, bh] = o.box || [Math.max(1, o.w), Math.max(1, o.h)];
      const k = Math.sqrt(Math.max(0.01, (o.w / bw) * (o.h / bh))) || 1, sw = w / k;
      return `<svg xmlns="${NS}" width="100%" height="100%" viewBox="0 0 ${bw} ${bh}" preserveAspectRatio="none" overflow="visible"><path d="${esc(o.d || "")}" fill="${esc(o.fill || "none")}" stroke="${esc(s)}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/><path class="hitline" d="${esc(o.d || "")}" fill="none" stroke="transparent" stroke-width="${Math.max(12, w + 10) / k}"/></svg>`;
    }
    case "text": return `<div class="txt" style="font-size:${num(o.size, 24)}px;font-weight:${num(o.weight, 400)};color:${esc(o.color || "#e8e8ea")};text-align:${esc(o.align || "left")};${o.font ? `font-family:${esc(o.font)};` : ""}">${esc(o.text || "")}</div>`;
    case "note": return `<div class="note-in" style="${o.color ? `background:${esc(o.color)}` : ""}">${esc(o.text || "")}</div>`;
    case "image": return `<img src="${esc(assetUrl(o.src))}" alt="${esc(o.name || "")}" draggable="false">`;
    case "video": return `<video src="${esc(assetUrl(o.src))}" muted loop playsinline controls></video>`;
    // Claude's free objects are isolated (Tim): always the route's page, under its policy (nothing from another host),
    // never srcdoc (which the policy would not cover); sandboxed without allow-same-origin
    case "free": return `<iframe class="free" sandbox="allow-scripts" title="${esc(o.title || o.name || "Claude's object")}" ${unsaved?.has(o.id) ? "data-" : ""}src="${esc(freeUrl(o.id))}?v=${hash(o.html ?? o.file ?? o.at ?? "")}"></iframe>`;   // a step not yet on the server: its page is asked for once it is
    default: return "";
  }
}

/** the object's element, made or brought up to date */
export function drawObject(el, o, ctx) {
  if (!el) { el = document.createElement("div"); el.dataset.obj = o.id; }
  el.className = `obj obj--${o.type}` + (o.locked ? " locked" : "");
  const pts = o.type === "line" || o.type === "arrow";
  el.style.cssText = `transform:translate(${o.x}px,${o.y}px);width:${Math.max(0, o.w)}px;height:${Math.max(0, o.h)}px;z-index:${o.z ?? 0};${o.hidden ? "display:none;" : ""}${o.type === "section" ? `background:${esc(o.fill || "rgba(255,255,255,0.04)")};` : ""}${pts ? "overflow:visible;" : ""}`;
  const sig = JSON.stringify([o.type, o.w, o.h, o.fill, o.stroke, o.strokeWidth, o.radius, o.sides, o.ratio, o.points, o.d, o.text, o.size, o.weight, o.color, o.font, o.align, o.src, o.html, o.name, o.head, o.label, o.from, o.to, o.box, pts && o.x, pts && o.y]);
  // an arrow tied to objects follows them: always drawn again
  if (el._sig !== sig || o.from || o.to) { if (el._editing) return el; el._sig = sig; el.innerHTML = inner(o, ctx); }
  return el;
}
