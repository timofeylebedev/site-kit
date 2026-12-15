// The floating tool bar and the tools (comment 49), as Figma's: Move V, Hand H, Scale K · Frame F, Section ⇧S · Pen P,
// Pencil ⇧P · Rectangle R, Line L, Arrow ⇧L, Ellipse O, Polygon, Star, Image or video ⇧⌘K · Text T; and Comment C (the
// comments part's). A group shows the tool used last and lists the others from its chevron.
// What a drawn object becomes (CONTRACTS.md §13, Tim's default): a rectangle, an ellipse, an image or a text drawn
// inside a live frame becomes a real element of that page (structure.js insertDrawn); drawn on the empty canvas it is
// a canvas object. Pen, pencil, lines and arrows are canvas objects wherever they are drawn. Every drawing is one step.
import { app, on, emit, toast, store, esc } from "../state.js";
import { shell } from "../shell.js";
import { cstore } from "./store.js";
import { drawObject } from "./draw.js";
import { dropdown } from "./menu.js";
import { newId, pointsBox, smoothPath, thin } from "./model.js";
import { initLoose } from "./loose.js";

const I = (d, extra = "") => `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"${extra}>${d}</svg>`;
const S = 'fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"';
export const TOOLS = {
  move: { label: "Move", key: "v", icon: I(`<path d="M5.5 3.5 15 10l-4.2 1 2.4 4.6-1.8.9-2.4-4.6L5.5 14.5z" fill="currentColor"/>`) },
  hand: { label: "Hand tool", key: "h", icon: I(`<path d="M7 10V5.2a1.1 1.1 0 0 1 2.2 0V9m0-4.8V3.9a1.1 1.1 0 0 1 2.2 0V9m0-4.2a1.1 1.1 0 0 1 2.2 0V9.5m0-2.5a1.1 1.1 0 0 1 2.2 0V12a5 5 0 0 1-5 5h-.6a5 5 0 0 1-3.9-1.9L3.8 12.4a1.1 1.1 0 0 1 1.7-1.4L7 12.4" ${S}/>`) },
  scale: { label: "Scale", key: "k", icon: I(`<path d="M4 16 16 4M10 4h6v6M4 10v6h6" ${S}/>`) },
  frame: { label: "Frame", key: "f", icon: I(`<path d="M6.5 3v14M13.5 3v14M3 6.5h14M3 13.5h14" ${S}/>`) },
  section: { label: "Section", key: "shift+s", icon: I(`<rect x="3.5" y="5.5" width="13" height="11" rx="1.5" ${S}/><path d="M3.5 5.5V4.2c0-.4.3-.7.7-.7h4.6c.4 0 .7.3.7.7v1.3" ${S}/>`) },
  pen: { label: "Pen", key: "p", icon: I(`<path d="M10 3 15 9l-2.5 6.5h-5L5 9z M10 3v6.5" ${S}/><circle cx="10" cy="10.3" r="1.1" fill="currentColor"/>`) },
  pencil: { label: "Pencil", key: "shift+p", icon: I(`<path d="M4 16l1-4L13.2 3.8a1.6 1.6 0 0 1 2.3 0l.7.7a1.6 1.6 0 0 1 0 2.3L8 15z M11.5 5.5l3 3" ${S}/>`) },
  rect: { label: "Rectangle", key: "r", icon: I(`<rect x="3.5" y="4.5" width="13" height="11" ${S}/>`) },
  line: { label: "Line", key: "l", icon: I(`<path d="M4 16 16 4" ${S}/>`) },
  arrow: { label: "Arrow", key: "shift+l", icon: I(`<path d="M4 16 16 4M9 4h7v7" ${S}/>`) },
  ellipse: { label: "Ellipse", key: "o", icon: I(`<ellipse cx="10" cy="10" rx="6.5" ry="6.5" ${S}/>`) },
  polygon: { label: "Polygon", key: null, icon: I(`<path d="M10 3.5 16.5 15.5h-13z" ${S}/>`) },
  star: { label: "Star", key: null, icon: I(`<path d="m10 3 2.1 4.4 4.8.6-3.5 3.3.9 4.7L10 13.7 5.7 16l.9-4.7L3.1 8l4.8-.6z" ${S}/>`) },
  image: { label: "Image or video", key: "shift+mod+k", icon: I(`<rect x="3.5" y="4.5" width="13" height="11" rx="1" ${S}/><circle cx="7.5" cy="8.5" r="1.3" fill="currentColor"/><path d="m4 14 4-3.5 3 2.5 2-1.5 3 2.5" ${S}/>`) },
  text: { label: "Text", key: "t", icon: I(`<path d="M4.5 5V3.8h11V5M10 3.8v12.7M8 16.5h4" ${S}/>`) },
  comment: { label: "Comment", key: "c", icon: I(`<path d="M4 4.5h12a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1H9.5L6 16.8V14H4a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1z" ${S}/>`) },
};
const GROUPS = [["move", "hand", "scale"], ["frame", "section"], ["pen", "pencil"], ["rect", "line", "arrow", "ellipse", "polygon", "star", "image"], ["text"], ["comment"]];
const DRAWS = new Set(["frame", "section", "pen", "pencil", "rect", "line", "arrow", "ellipse", "polygon", "star", "text"]);
const keyText = (k) => (k ? app.canvas.menu.keyLabel(k) : "");

export function initTools() {
  const C = app.canvas, board = app.board, cv = board.canvas;
  initLoose();
  C.assetUrlOf = cstore.assetUrl;
  const bar = document.getElementById("toolbar");
  const lastOf = store.get("tool-groups", {});
  const groupOf = (t) => GROUPS.find((g) => g.includes(t));
  function drawBar() {
    const tool = C.tool();
    bar.innerHTML = GROUPS.map((g, gi) => {
      const shown = g.includes(tool) ? tool : lastOf[gi] && g.includes(lastOf[gi]) ? lastOf[gi] : g[0];
      const t = TOOLS[shown], on = g.includes(tool) || (shown === "comment" && document.body.classList.contains("sk-commenting"));
      return `<div class="tg" data-g="${gi}"><button type="button" class="tl${on ? " on" : ""}" data-tool="${shown}" aria-pressed="${on}" title="${esc(t.label)}${t.key ? " (" + esc(keyText(t.key)) + ")" : ""}" aria-label="${esc(t.label)}">${t.icon}</button>${g.length > 1 ? `<button type="button" class="tc" data-g="${gi}" aria-haspopup="menu" aria-expanded="false" title="More tools" aria-label="More ${esc(t.label)} tools"><svg viewBox="0 0 8 8" width="8" height="8" aria-hidden="true"><path d="M1.5 3 4 5.5 6.5 3" fill="none" stroke="currentColor" stroke-width="1.2"/></svg></button>` : ""}</div>`;
    }).join("");
  }
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.classList.contains("tc")) {
      const g = GROUPS[+b.dataset.g];
      dropdown(b, g.map((t) => ({ label: TOOLS[t].label, keyText: keyText(TOOLS[t].key), checked: C.tool() === t, run: () => use(t) })), { label: "Tools" });
      return;
    }
    use(b.dataset.tool);
  });
  bar.addEventListener("pointerdown", (e) => e.stopPropagation());
  function use(t) {
    if (t === "comment") { document.getElementById("comment-btn")?.click(); drawBar(); return; }
    if (document.body.classList.contains("sk-commenting")) document.getElementById("comment-btn")?.click();
    const gi = GROUPS.indexOf(groupOf(t)); lastOf[gi] = t; store.set("tool-groups", lastOf);
    if (t === "image") { pickFiles(); return; }
    C.setTool(t);
    if (DRAWS.has(t) && C.selection().length) C.select([]);
  }
  C.useTool = use;
  on("tool", drawBar);
  on("view-shown", drawBar);
  new MutationObserver(drawBar).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  drawBar();
  for (const [t, d] of Object.entries(TOOLS)) {
    if (!d.key || t === "comment") continue;
    shell.key(d.key, () => { if (board.mode() !== "canvas" && t !== "move" && t !== "hand") return false; use(t); }, { when: () => app.mode === "edit" || t === "hand" || t === "move", help: /tool$/i.test(d.label) ? d.label : `${d.label} tool` });
  }
  shell.key("escape", () => { if (C.tool() === "move" || pen) return false; C.setTool("move"); }, { help: "Back to the Move tool" });

  // ── images and videos: a file picker, then placed in the middle of the view ──
  const input = document.createElement("input");
  input.type = "file"; input.id = "tool-file"; input.accept = "image/*,video/*"; input.multiple = true; input.hidden = true;
  document.body.appendChild(input);
  function pickFiles() { input.value = ""; input.click(); }
  input.addEventListener("change", () => { const r = cv.getBoundingClientRect(); C.placeFiles([...input.files], C.toCanvas(r.left + r.width / 2, r.top + r.height / 2)); });
  C.placeFiles = async (files, at) => {
    if (board.mode() !== "canvas") { toast("Open a canvas page to place pictures", { ms: 2000 }); return; }
    let x = at.x, y = at.y; const objs = [];
    for (const f of files) {
      const r = await cstore.asset(f);
      if (!r || !r.src) { toast(`Could not keep ${f.name}`, { kind: "err", detail: r?.error || "" }); continue; }
      const size = await new Promise((ok) => {
        if (f.type.startsWith("video/")) { const v = document.createElement("video"); v.onloadedmetadata = () => ok([v.videoWidth, v.videoHeight]); v.onerror = () => ok([640, 360]); v.src = cstore.assetUrl(r.src); }
        else { const im = new Image(); im.onload = () => ok([im.naturalWidth, im.naturalHeight]); im.onerror = () => ok([400, 300]); im.src = cstore.assetUrl(r.src); }
      });
      const k = Math.min(1, 800 / Math.max(size[0], size[1]));
      objs.push({ id: newId(f.type.startsWith("video/") ? "video" : "image"), type: f.type.startsWith("video/") ? "video" : "image", src: r.src, name: f.name, x: Math.round(x), y: Math.round(y), w: Math.round(size[0] * k), h: Math.round(size[1] * k), z: C.nextZ() });
      x += objs[objs.length - 1].w + 40;
    }
    if (!objs.length) return;
    await C.commit(objs.map((o) => ({ put: o })), objs.length === 1 ? `Placed ${objs[0].name}` : `Placed ${objs.length} pictures`);
    C.select(objs.map((o) => o.id));
  };

  // ── drawing: a press with a drawing tool, anywhere on the canvas (over a frame too) ──
  let pen = null;                                            // the pen's path while it is being drawn
  cv.addEventListener("pointerdown", (e) => {
    const tool = C.tool();
    if (e.button !== 0 || !DRAWS.has(tool) || board.isSpace() || board.mode() !== "canvas") return;
    if (e.target.closest(".toolbar, .cv-h, .lab button")) return;
    e.preventDefault(); e.stopPropagation();
    cv.focus({ preventScroll: true });
    if (tool === "pen") return penPoint(e);
    drawDrag(e, tool);
  }, true);

  const preview = (o) => { const el = drawObject(previewEl, o, { byId: C.byId, assetUrl: cstore.assetUrl, freeUrl: cstore.freeUrl }); el.classList.add("preview"); if (!el.parentNode) board.world.appendChild(el); previewEl = el; };
  let previewEl = null;
  const clearPreview = () => { previewEl?.remove(); previewEl = null; };
  const liveFrameAt = (cx, cy) => { const h = board.frameAt(cx, cy); return h && h.frame.state === "live" && h.frame.doc() && h.frame.kind === "frame" ? h : null; };
  const siteOf = () => { const p = C.page(); return p && p.site != null ? p.site : app.state.pages[0]?.path ?? ""; };

  function drawDrag(e, tool) {
    const p0 = C.toCanvas(e.clientX, e.clientY), inFrame = liveFrameAt(e.clientX, e.clientY);
    const pts = [[p0.x, p0.y]];
    let last = e, moved = false, raf = 0;
    const box = () => {
      const p = C.toCanvas(last.clientX, last.clientY);
      let w = p.x - p0.x, h = p.y - p0.y;
      if (last.shiftKey) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
      let x = w < 0 ? p0.x + w : p0.x, y = h < 0 ? p0.y + h : p0.y;
      w = Math.abs(w); h = Math.abs(h);
      if (last.altKey) { x = p0.x - w; y = p0.y - h; w *= 2; h *= 2; }
      return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
    };
    const lineEnd = () => {
      const p = C.toCanvas(last.clientX, last.clientY);
      let [x, y] = [p.x, p.y];
      if (last.shiftKey) { const a = Math.round(Math.atan2(y - p0.y, x - p0.x) / (Math.PI / 4)) * (Math.PI / 4), d = Math.hypot(x - p0.x, y - p0.y); x = p0.x + Math.cos(a) * d; y = p0.y + Math.sin(a) * d; }
      return [Math.round(x), Math.round(y)];
    };
    const shape = () => {
      if (tool === "line" || tool === "arrow") { const p1 = lineEnd(), ps = [[Math.round(p0.x), Math.round(p0.y)], p1]; return { type: tool, points: ps, ...pointsBox(ps), stroke: "#e8e8ea", strokeWidth: 2, head: tool === "arrow" ? "end" : "none" }; }
      if (tool === "pencil") { const ps = thin(pts, 1.5 / board.view.k), b = pointsBox(ps); return { type: "path", tool: "pencil", d: smoothPath(ps.map((q) => [q[0] - b.x, q[1] - b.y])), box: [Math.max(1, b.w), Math.max(1, b.h)], ...b, stroke: "#e8e8ea", strokeWidth: 2 }; }
      const b = box();
      const base = { rect: { fill: "#d9d9d9" }, ellipse: { fill: "#d9d9d9" }, polygon: { fill: "#d9d9d9", sides: 3 }, star: { fill: "#d9d9d9", sides: 5, ratio: 0.45 }, section: { name: "Section", fill: "rgba(255,255,255,0.04)" }, frame: {}, text: {} }[tool] || {};
      return { type: tool, ...b, ...base };
    };
    const frameNow = () => { raf = 0; if (tool === "pencil") { const p = C.toCanvas(last.clientX, last.clientY); pts.push([p.x, p.y]); } const o = shape(); if (tool !== "text" && tool !== "frame") preview({ id: "preview", z: 1e6, ...o }); else preview({ id: "preview", z: 1e6, type: "rect", x: o.x, y: o.y, w: o.w, h: o.h, fill: "rgba(13,153,255,0.06)", stroke: "#0d99ff", strokeWidth: 1 / board.view.k }); drawSize(o); };
    const move = (ev) => { last = ev; if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return; moved = true; if (tool === "pencil") { const p = C.toCanvas(ev.clientX, ev.clientY); pts.push([p.x, p.y]); } if (!raf) raf = requestAnimationFrame(frameNow); };
    const up = async (ev) => {
      removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true); removeEventListener("keydown", key, true);
      if (raf) cancelAnimationFrame(raf);
      last = ev; clearPreview(); drawSize(null);
      await finish(tool, moved ? shape() : clickShape(tool, p0), inFrame, p0);
    };
    const key = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopImmediatePropagation(); removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true); removeEventListener("keydown", key, true); clearPreview(); drawSize(null); } };
    addEventListener("pointermove", move, true); addEventListener("pointerup", up, true); addEventListener("keydown", key, true);
  }
  // a click without a drag: the tool's default size where it was clicked
  function clickShape(tool, p) {
    const x = Math.round(p.x), y = Math.round(p.y);
    if (tool === "frame") { const z = app.state.sizes.find((s) => s.w >= 1280) || app.state.sizes[app.state.sizes.length - 1] || { w: 1440, h: 900 }; return { type: "frame", x, y, w: z.w, h: z.h }; }
    if (tool === "section") return { type: "section", x, y, w: 800, h: 600, name: "Section", fill: "rgba(255,255,255,0.04)" };
    if (tool === "text") return { type: "text", x, y, w: 160, h: 32 };
    if (tool === "line" || tool === "arrow") return { type: tool, points: [[x, y], [x + 160, y]], x, y, w: 160, h: 0, stroke: "#e8e8ea", strokeWidth: 2, head: tool === "arrow" ? "end" : "none" };
    if (tool === "pencil") return null;
    return { type: tool, x, y, w: 100, h: 100, fill: "#d9d9d9", ...(tool === "polygon" ? { sides: 3 } : tool === "star" ? { sides: 5, ratio: 0.45 } : {}) };
  }
  async function finish(tool, o, inFrame, p0) {
    C.setTool("move");
    if (!o) return;
    // inside a live frame: a rectangle, an ellipse or a text becomes an element of that page
    if (inFrame && ["rect", "ellipse", "text"].includes(o.type)) {
      const r = inFrame.frame.el.getBoundingClientRect(), k = board.view.k;
      const s = C.toScreen(p0.x, p0.y);
      app.structure.insertDrawn(inFrame.frame, (s.x - r.left) / k, (s.y - r.top) / k, { type: o.type, w: Math.max(o.w, 8), h: Math.max(o.h, 8), fill: o.fill, text: "Text", edit: o.type === "text" });
      return;
    }
    if (o.type === "frame") Object.assign(o, { src: { page: siteOf() }, preset: `${o.w}x${o.h}`, w: Math.max(120, o.w), h: Math.max(120, o.h) });
    if (o.type === "text") Object.assign(o, { text: "", size: 24, weight: 400, color: "#e8e8ea" });
    const obj = { id: newId(o.type), z: o.type === "section" ? 0 : o.type === "frame" ? Math.max(1, C.nextZ()) : C.nextZ(), ...o };
    // a section holds what it was drawn round; an arrow tied to what its ends are on
    const ops = [{ put: obj }];
    if (o.type === "section") for (const x of C.objects()) { const b = C.boxOf(x); if (x.id !== obj.id && !x.parent && b.x >= o.x && b.y >= o.y && b.x + b.w <= o.x + o.w && b.y + b.h <= o.y + o.h) ops.push({ set: { id: x.id, parent: obj.id } }); }
    if (o.type === "arrow" || o.type === "line") {
      const [a, b] = o.points, sa = C.toScreen(a[0], a[1]), sb = C.toScreen(b[0], b[1]);
      const fa = C.objectAt(sa.x, sa.y), fb = C.objectAt(sb.x, sb.y);
      if (fa && fa !== fb) obj.from = { id: fa.id }; if (fb && fa !== fb) obj.to = { id: fb.id };
    }
    await C.commit(ops, `Drew ${{ rect: "a rectangle", ellipse: "an ellipse", polygon: "a polygon", star: "a star", line: "a line", arrow: "an arrow", path: "a pencil line", text: "a text", section: "a section", frame: "a frame" }[o.type] || o.type}`);
    C.select([obj.id]);
    if (o.type === "text") C.editText(C.byId(obj.id));
  }

  // the pen: a click adds a corner, a drag a smooth point; Enter, Esc, a double click or the first point finish it
  function penPoint(e) {
    const p = C.toCanvas(e.clientX, e.clientY), pt = [Math.round(p.x), Math.round(p.y)];
    if (!pen) { pen = { pts: [pt], ctrl: [null] }; addEventListener("keydown", penKey, true); }
    else {
      const f = pen.pts[0], close = pen.pts.length > 2 && Math.hypot(pt[0] - f[0], pt[1] - f[1]) * board.view.k < 8;
      if (close) { pen.closed = true; return penDone(); }
      pen.pts.push(pt); pen.ctrl.push(null);
    }
    const i = pen.pts.length - 1;
    const move = (ev) => { const q = C.toCanvas(ev.clientX, ev.clientY); pen.ctrl[i] = [Math.round(q.x), Math.round(q.y)]; penPreview(); };
    const up = () => { removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true); };
    addEventListener("pointermove", move, true); addEventListener("pointerup", up, true);
    penPreview();
  }
  const penD = (pts, ctrl, closed, dx = 0, dy = 0) => {
    let d = `M${pts[0][0] - dx} ${pts[0][1] - dy}`;
    for (let i = 1; i < pts.length; i++) {
      const c0 = ctrl[i - 1], c1 = ctrl[i], a = pts[i - 1], b = pts[i];
      const h0 = c0 ? c0 : a, h1 = c1 ? [2 * b[0] - c1[0], 2 * b[1] - c1[1]] : b;
      d += c0 || c1 ? ` C${h0[0] - dx} ${h0[1] - dy} ${h1[0] - dx} ${h1[1] - dy} ${b[0] - dx} ${b[1] - dy}` : ` L${b[0] - dx} ${b[1] - dy}`;
    }
    return d + (closed ? " Z" : "");
  };
  function penPreview() { const b = pointsBox(pen.pts); preview({ id: "preview", type: "path", tool: "pen", d: penD(pen.pts, pen.ctrl, false, b.x, b.y), box: [Math.max(1, b.w), Math.max(1, b.h)], ...b, stroke: "#0d99ff", strokeWidth: 1.5, z: 1e6 }); }
  const penKey = (e) => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); penDone(); } };
  cv.addEventListener("dblclick", () => { if (pen) penDone(); });
  async function penDone() {
    removeEventListener("keydown", penKey, true);
    const p = pen; pen = null; clearPreview(); C.setTool("move");
    if (!p || p.pts.length < 2) return;
    const all = [...p.pts, ...p.ctrl.filter(Boolean)], b = pointsBox(all);
    const o = { id: newId("path"), type: "path", tool: "pen", d: penD(p.pts, p.ctrl, p.closed, b.x, b.y), box: [Math.max(1, b.w), Math.max(1, b.h)], ...b, stroke: "#e8e8ea", strokeWidth: 2, z: C.nextZ() };
    await C.commit([{ put: o }], "Drew a pen path");
    C.select([o.id]);
  }

  // the size while drawing, under the box (a gap below it: comment 30)
  function drawSize(o) {
    C.ui.querySelector(".cv-size.drawing")?.remove();
    if (!o || o.type === "line" || o.type === "arrow" || o.type === "path") return;
    const c = cv.getBoundingClientRect(), s = C.toScreen(o.x + o.w / 2, o.y + o.h);
    C.ui.insertAdjacentHTML("beforeend", `<div class="cv-size drawing" style="left:${s.x - c.left}px;top:${s.y - c.top + 8}px">${o.w} × ${o.h}</div>`);
  }
  on("canvas-page", () => { pen = null; clearPreview(); });
  emit("tools-ready");
}
