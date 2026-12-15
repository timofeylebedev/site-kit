// The board (CONTRACTS.md §13): round 2's API, kept as a facade over the canvas's frame engine (canvas/engine.js), so
// every part written against `app.board` keeps working. Two things fill it:
//   - a canvas page (canvas/canvas.js calls showObjects): its frame, element and set objects become frames where they
//     stand, and the drafts' rows are laid out under their page's frames (until one is moved by hand: an object then);
//   - the temporary board of round 2 (setBoard({ pages, sizes }), `?board=<id>`): the pages × screens in rows, with
//     round 2's frame ids and kinds ("board:<page>:<w>x<h>", "scrub:<page>:any"). Tests and the hover check open it;
//     it is never saved (no canvas file is written for it).
// Both go through the same engine: the same frames, picking, highlights and previews.
import { app, emit } from "./state.js";
import { createEngine } from "./canvas/engine.js";

const GAP = 72, ROW_GAP = 420, SCRUB_GAP = 160, DRAFT_GAP = 240;

export function createBoard(canvas, world, labels) {
  const E = createEngine(canvas, world, labels);
  const scrub = { on: true, w: 1200, h: 800 };
  let mode = "canvas";                                   // "canvas" | "board" (the temporary board)
  const board = { pages: [], sizes: [], rows: [] };      // the temporary board
  let extraRows = [];                                    // drafts, options, new pages (drafts part)
  let objects = [], canvasPage = null;                   // the open canvas page's objects (canvas mode)

  const titleOf = (page) => (app.state.pages.find((p) => p.path === page) || {}).title || page || "Home";

  // ── the temporary board: round 2's rows ──
  function boardSpecs() {
    board.rows = [];
    for (const page of board.pages) {
      board.rows.push({ id: page, page, kind: "page" });
      for (const r of extraRows) if (r.after === page) board.rows.push(r);
    }
    for (const r of extraRows) if (!board.rows.includes(r) && (r.always || !r.after)) board.rows.push(r);
    const specs = [];
    let y = 0;
    for (const rw of board.rows) {
      const row = [];
      let x = 0;
      for (const z of rw.sizes || board.sizes) {
        const kind = rw.kind === "page" ? "board" : "variant";
        row.push({ id: `${kind}:${rw.id}:${z.w}x${z.h}`, kind, page: rw.page, url: rw.url, rowId: rw.id, row: rw, title: rw.title, variant: !!rw.variant, w: z.w, h: z.h, x, y });
        x += z.w + GAP;
      }
      if (rw.kind === "page") specs.push({ id: `scrub:${rw.id}:any`, kind: "scrub", page: rw.page, url: rw.url, rowId: rw.id, row: rw, w: scrub.w, h: scrub.h, x: -SCRUB_GAP - scrub.w, y, hidden: !scrub.on });
      specs.push(...row);
      y += Math.max(...row.map((f) => f.h), rw.kind === "page" ? scrub.h : 0, 0) + ROW_GAP;
    }
    return specs;
  }
  function setBoard(b, { fresh = true } = {}) {
    mode = "board";
    board.pages = b.pages.filter((p) => app.state.pages.some((x) => x.path === p));
    board.sizes = b.sizes;
    E.setFrames(boardSpecs(), { rows: board.rows, labels: "board", fresh });
    emit("board-mode", mode);
  }

  // ── a canvas page ──
  const draftOf = (id) => extraRows.find((r) => r.draft === id || r.id === "draft:" + id);
  function objectSpecs() {
    const specs = [], placed = new Set();
    for (const o of objects) {
      const base = { id: o.id, obj: o, w: o.w, h: o.h, x: o.x, y: o.y, hidden: !!o.hidden, z: o.z };
      if (o.type === "frame" && o.src?.draft != null) {
        const r = draftOf(o.src.draft);
        placed.add(o.src.draft);
        specs.push({ ...base, kind: "frame", page: "draft:" + o.src.draft, url: r ? r.url : null, rowId: "draft:" + o.src.draft, row: r || null, title: r?.title || o.name, variant: true, hidden: base.hidden || !r });
      } else if (o.type === "frame" && o.src?.set != null) specs.push({ ...base, kind: "set", page: "set:" + o.src.set, rowId: "set:" + o.src.set, title: o.name || o.src.set });
      else if (o.type === "frame") { const page = o.src?.page ?? ""; specs.push({ ...base, kind: "frame", page, path0: o.path || null, rowId: page, row: { id: page, page, kind: "page" }, title: titleOf(page) }); }
      else if (o.type === "element") specs.push({ ...base, kind: "element", page: o.src?.page ?? "", rowId: "loose:" + o.id, title: o.name || "element" });
    }
    // the drafts of the pages on this canvas page, under their page's frames (the whole page's frames' sizes)
    const rows = [];
    const pages = [...new Set(specs.filter((s) => s.kind === "frame" && !s.variant).map((s) => s.page))];
    const home = canvasPage?.site != null ? canvasPage.site : null;
    let bottom = Math.max(0, ...specs.filter((s) => !s.hidden).map((s) => s.y + s.h));
    const left = Math.min(0, ...specs.filter((s) => !s.hidden).map((s) => s.x));
    for (const r of extraRows) {
      if (placed.has(r.draft)) continue;
      const mine = r.after != null ? pages.includes(r.after) : home === (app.state.pages[0]?.path ?? "");
      if (!mine) continue;
      const own = specs.filter((s) => s.kind === "frame" && s.page === r.after && !s.variant);
      const sizes = r.sizes || (own.length ? [...new Map(own.map((s) => [`${s.w}x${s.h}`, { w: s.w, h: s.h }])).values()] : app.state.sizes);
      let x = own.length ? Math.min(...own.map((s) => s.x)) : left;
      const y = bottom + DRAFT_GAP;
      for (const z of sizes) { specs.push({ id: `variant:${r.id}:${z.w}x${z.h}`, kind: "frame", page: r.page, url: r.url, rowId: r.id, row: r, title: r.title, variant: true, w: z.w, h: z.h, x, y, draftRow: true }); x += z.w + GAP; }
      bottom = y + Math.max(...sizes.map((z) => z.h));
      rows.push(r);
    }
    return { specs, rows };
  }
  function showObjects(page, objs, { fresh = false } = {}) {
    const was = mode;
    mode = "canvas"; canvasPage = page; objects = objs;
    const { specs, rows } = objectSpecs();
    E.setFrames(specs, { rows, labels: "canvas", fresh: fresh || was !== "canvas" });
    if (was !== "canvas") emit("board-mode", mode);
  }
  function rowsNow() {
    if (mode === "board") return board.rows;
    const seen = new Map();
    for (const f of E.frames()) if (f.kind === "frame" && !f.variant && !seen.has(f.rowId)) seen.set(f.rowId, f.row);
    return [...seen.values(), ...E.rowsShown()];
  }

  /** rows of drafts, options and new pages: { id, page, url, title, badge, seen, note, after: page | null, sizes?,
   *  variant: true, actions }; setRows replaces them all and lays the frames out again (frames kept: no reload) */
  function setRows(rows) {
    extraRows = rows.slice();
    const keep = { ...E.view };
    if (mode === "board") E.setFrames(boardSpecs(), { rows: board.rows, labels: "board" });
    else { const { specs, rows: rs } = objectSpecs(); E.setFrames(specs, { rows: rs, labels: "canvas" }); }
    Object.assign(E.view, keep); E.apply();
  }

  // ── the «any screen» frames (the scale dock's scrubbed width; on the temporary board only) ──
  function setScrub(w, h) {
    scrub.w = Math.round(w); scrub.h = Math.round(h);
    if (mode === "board") E.setFrames(boardSpecs(), { rows: board.rows, labels: "board" });
    E.apply();
  }
  function setScrubShown(v) {
    scrub.on = v;
    for (const f of E.frames()) if (f.kind === "scrub") { f.hidden = !v; f.el.style.display = v ? "" : "none"; if (!v) E.sleep(f); }
    E.apply();
  }

  return Object.assign(E, {
    setBoard, setRows, showObjects, rows: rowsNow, mode: () => mode, scrub, setScrub, setScrubShown,
    temp: () => (mode === "board" ? { pages: board.pages.slice(), sizes: board.sizes.slice() } : null),
    extraRows: () => extraRows,
  });
}
