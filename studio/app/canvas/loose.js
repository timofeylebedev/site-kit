// Loose elements (CONTRACTS.md §15; comments 36, 15): a piece of a site page living on the canvas at its own width,
// drawn by its page's CSS (an `element` object: the engine shows it as `/<page>?sk-loose=<id>`), keeping its anchor
// to where it came from, so it can go back into a page. Made by copying an element out of a frame (⌥⌘C, the menu,
// ⌘V on the canvas) or by dragging an asset from the Assets tab; put into a page by dragging it onto a live frame.
// Drawn shapes, texts and images dragged onto a frame become elements of its page the same way (§13).
import { app, toast } from "../state.js";
import { sel, pageOf } from "../selection.js";
import { anchorOf } from "../../kit/anchor.js";
import { cleanHtml, labelFor } from "../structure-core.js";
import { newId } from "./model.js";

const GAP = 80;

export function initLoose() {
  const C = app.canvas, board = app.board;
  const nameOf = (el) => { const c = [...el.classList][0]; return c ? `${el.localName}.${c}` : el.localName; };

  /** put loose elements on the open canvas page: items [{ page, anchor, html, name, w, h }], at a canvas point or
   *  beside `near` (a frame) */
  async function place(items, { at = null, near = null, label } = {}) {
    if (!items.length) return false;
    if (board.mode() !== "canvas") { toast("Loose elements live on a canvas page: open one in Pages", { ms: 2200 }); return true; }
    let x, y;
    if (at) ({ x, y } = at);
    else if (near) { x = near.x + near.w + GAP; y = near.y; }
    else { const r = board.canvas.getBoundingClientRect(); ({ x, y } = C.toCanvas(r.left + r.width / 2, r.top + r.height / 2)); }
    const objs = [];
    for (const it of items) {
      // vw × vh: the screen of the frame it came from (§10): its loose page is laid out the same, so it looks as it did
      const o = { id: newId("element"), type: "element", src: { page: it.page, anchor: it.anchor || null, html: it.html || null, ...(it.from ? { from: it.from } : {}), ...(it.vw > 0 ? { vw: Math.round(it.vw), vh: Math.round(it.vh || 0) || undefined } : {}) },
        x: Math.round(x), y: Math.round(y), w: Math.max(40, Math.round(it.w || 320)), h: Math.max(20, Math.round(it.h || 120)), z: C.nextZ(), name: it.name };
      objs.push(o); y += o.h + 40;
    }
    await C.commit(objs.map((o) => ({ put: o })), label || `${labelFor("copied", items.map((i) => i.name))} to the canvas`);
    C.select(objs.map((o) => o.id));
    app.metrics.lastLoose = { ids: objs.map((o) => o.id) };
    return true;
  }
  /** the selected elements of a frame, copied out onto the canvas beside their frame */
  C.looseFromSelection = () => {
    const items = sel.items.filter((i) => i.el?.isConnected && i.el.localName !== "body" && i.el.localName !== "html");
    if (!items.length) return false;
    const page = pageOf(items[0].frame);
    if (String(page).startsWith("draft:")) { toast("An element of a draft cannot be copied out yet", { kind: "err" }); return true; }
    const list = items.map((i) => { const r = i.el.getBoundingClientRect(); return { page: pageOf(i.frame), anchor: anchorOf(i.el, pageOf(i.frame)), html: cleanHtml(i.el), name: nameOf(i.el), w: r.width, h: r.height, vw: i.frame.w, vh: i.frame.h }; });
    const f = items[0].frame, r = items[0].el.getBoundingClientRect();
    return place(list, { at: { x: f.x + f.w + GAP, y: f.y + Math.max(0, r.top) } });
  };
  /** what ⌘C kept of a frame's elements, pasted on the canvas (at a point of a right-click, else the middle) */
  C.looseFromClip = (clip, at) => place(clip.items.map((c) => ({ ...c })), { at });

  // ── into a frame: where a drop lands (round 2's insertion line) and what it does ──
  C.dropTarget = (frame, x, y) => { const doc = frame.doc(); return doc ? app.structure.dropAt(doc, x, y, []) : null; };
  C.drawDropTarget = (frame, t) => {
    const box = (r, cls) => { const b = document.createElement("div"); b.className = "hl sk-st " + cls; b.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`; frame.hl.appendChild(b); };
    const doc = frame.doc();
    if (t.parent !== doc.body) box(t.parent.getBoundingClientRect(), "sk-drop");
    if (t.line) box({ left: t.line.x, top: t.line.y, width: t.line.w, height: t.line.h }, "sk-ins " + (t.line.axis === "x" ? "v" : "h"));
    else box(t.box, "sk-into");
  };
  /** objects dropped on a frame: loose elements go back into the page (an insert from their anchor), drawn shapes,
   *  texts and images become elements; the objects leave the canvas */
  C.dropInto = async ({ frame, x, y }, objs) => {
    const page = pageOf(frame);
    let done = 0;
    for (const o of objs) {
      let ops = null;
      if (o.type === "element") ops = app.structure.insertHtml(frame, x, y, o.src?.html || "<div></div>", o.src?.anchor || null, `${o.name || "element"} put into /${page}`);
      else if (["rect", "ellipse", "text", "image"].includes(o.type)) ops = app.structure.insertDrawn(frame, x, y, { type: o.type, w: o.w, h: o.h, fill: o.fill, text: o.text, size: o.size, color: o.color, src: o.type === "image" ? app.canvas.assetUrlOf?.(o.src) || o.src : null });
      if (ops) done++;
    }
    if (!done) return false;
    // the objects leave the canvas (a second step: the prototype and the canvas keep their own journals)
    await C.commit(objs.map((o) => ({ remove: o.id })), `Put ${objs.length === 1 ? (objs[0].name || objs[0].type) : objs.length + " objects"} into /${page}`);
    C.select([]);
    return true;
  };

  // ── an asset dragged from the Assets tab (or the Components panel): `application/x-sk-asset` (§13) ──
  const TYPE = "application/x-sk-asset";
  const cv = board.canvas;
  cv.addEventListener("dragover", (e) => {
    if (!e.dataTransfer?.types?.includes(TYPE) && !e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault(); e.dataTransfer.dropEffect = "copy";
    for (const n of document.querySelectorAll(".sk-st")) n.remove();
    const hit = board.frameAt(e.clientX, e.clientY);
    if (hit && hit.frame.state === "live" && hit.frame.doc()) { const t = C.dropTarget(hit.frame, hit.x, hit.y); if (t) C.drawDropTarget(hit.frame, t); }
  });
  cv.addEventListener("dragleave", (e) => { if (!cv.contains(e.relatedTarget)) for (const n of document.querySelectorAll(".sk-st")) n.remove(); });
  cv.addEventListener("drop", async (e) => {
    for (const n of document.querySelectorAll(".sk-st")) n.remove();
    const raw = e.dataTransfer?.getData(TYPE);
    const hit = board.frameAt(e.clientX, e.clientY);
    if (raw) {
      e.preventDefault();
      let a; try { a = JSON.parse(raw); } catch { return; }
      if (hit && hit.frame.state === "live" && hit.frame.doc() && hit.frame.kind !== "element") { app.structure.insertHtml(hit.frame, hit.x, hit.y, a.html || "", null, `${a.name || a.kind} put into /${pageOf(hit.frame)}`); return; }
      await place([{ page: a.page ?? app.state.pages[0]?.path ?? "", html: a.html, name: a.name || a.id, from: `${a.kind}:${a.id}`, w: a.w || 360, h: a.h || 160, vw: a.vw, vh: a.vh }], { at: C.toCanvas(e.clientX, e.clientY), label: `${a.name || a.id} placed on the canvas` });
      return;
    }
    // files: pictures and videos onto the canvas
    const files = [...(e.dataTransfer?.files || [])].filter((f) => /^(image|video)\//.test(f.type));
    if (!files.length) return;
    e.preventDefault();
    const p = C.toCanvas(e.clientX, e.clientY);
    await C.placeFiles?.(files, p);
  });
}
