// The board: the site's pages × its screens as live frames of the dev server, each at its real size (width and
// height: the height changes the sizes too), on a canvas that zooms and pans like a design tool. Only frames in view
// and big enough to read are live; the others sleep as snapshots (pictures taken by the server), so a board of 189
// frames stays light. A frame of «any screen» per page follows the scale dock's scrubbed width and height.
import { on, emit, app, toast } from "./state.js";
import { find } from "../kit/anchor.js";

const GAP = 72, ROW_GAP = 420, SCRUB_GAP = 160;
const MIN_LIVE_PX = 56;          // a frame narrower than this on screen stays a snapshot…
const MIN_LIVE_SMALL = 16;       // …unless every frame in view fits the budget: then all of them from this width are live
                                 // (a fitted board of three pages: its phones follow a drag as the rest do)
const BUDGET = 36;               // live frames at most
const LOADING_AT_ONCE = 4;       // frames loading at the same time (the dev server stays quick)
const SLEEP_AFTER = 4000;        // a frame out of view this long goes to sleep
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function createBoard(canvas, world, labels) {
  const view = { k: 0.1, tx: 40, ty: 60 };
  let frames = [], byId = new Map(), loading = 0, queued = new Set(), snapsLoading = 0;
  let selection = null, hoverBox = null;
  let rowLabs = new Map();                                         // page → its title above the row
  let preview = null;                                              // (frame) => { "--var": "12px" } while a drag lasts
  const board = { pages: [], sizes: [], rows: [] };
  let extraRows = [];                                              // drafts, options, new pages (drafts part): addRows
  const claims = [], emptyClaims = [];                             // pointer hooks of the parts: claim, claimEmpty
  const scrub = { on: true, w: 1200, h: 800 };

  // ── geometry ──
  // the frame's address: its row's url (a draft: /<page>?sk-draft=<id>) with the adapter's query merged in
  const urlOf = (f) => {
    const u = new URL(f.url != null ? f.url : f.page, location.origin + "/");
    for (const [k, v] of new URLSearchParams(app.state.query || "")) if (!u.searchParams.has(k)) u.searchParams.set(k, v);
    return u.href;
  };
  const layout = () => {
    let y = 0;
    board.rows.forEach((rw) => {
      const row = frames.filter((f) => f.rowId === rw.id && f.kind !== "scrub");
      let x = 0;
      for (const f of row) { f.x = x; f.y = y; x += f.w + GAP; }
      const s = frames.find((f) => f.rowId === rw.id && f.kind === "scrub");
      if (s) { s.w = scrub.w; s.h = scrub.h; s.x = -SCRUB_GAP - s.w; s.y = y; }
      const tall = Math.max(...row.map((f) => f.h), s ? s.h : 0, 0);
      y += tall + ROW_GAP;
    });
    for (const f of frames) placeFrame(f);
  };
  const placeFrame = (f) => {
    f.el.style.transform = `translate(${f.x}px, ${f.y}px)`;
    f.el.style.width = f.w + "px"; f.el.style.height = f.h + "px";
    if (f.iframe) { f.iframe.width = f.w; f.iframe.height = f.h; }
  };
  const bounds = (list = frames) => {
    if (!list.length) return { x: 0, y: 0, w: 1, h: 1 };
    const x0 = Math.min(...list.map((f) => f.x)), y0 = Math.min(...list.map((f) => f.y));
    const x1 = Math.max(...list.map((f) => f.x + f.w)), y1 = Math.max(...list.map((f) => f.y + f.h));
    return { x: x0, y: y0 - ROW_GAP * 0.6, w: x1 - x0, h: y1 - y0 + ROW_GAP * 0.6 };
  };
  const toScreen = (f) => ({ x: f.x * view.k + view.tx, y: f.y * view.k + view.ty, w: f.w * view.k, h: f.h * view.k });

  // ── the frames ──
  const frameId = (rw, w, h, kind) => `${kind}:${rw.id}:${kind === "scrub" ? "any" : w + "x" + h}`;
  function makeFrame(rw, w, h, kind) {
    const page = rw.page;
    const id = frameId(rw, w, h, kind);
    const el = document.createElement("div");
    el.className = "frame" + (kind === "scrub" ? " scrub" : "") + (rw.variant ? " variant" : "");
    el.dataset.id = id;
    const hit = document.createElement("div"); hit.className = "hit";
    const hl = document.createElement("div"); hl.className = "hls";
    el.append(hit, hl);
    world.appendChild(el);
    const lab = document.createElement("div"); lab.className = "lab"; labels.appendChild(lab);
    const f = { id, page, rowId: rw.id, row: rw, url: rw.url, title: rw.title || (app.state.pages.find((p) => p.path === page) || {}).title || page || "Home", w, h, kind, el, hit, hl, lab, iframe: null, img: null, state: "idle", lastSeen: 0, visible: false, snapGen: 0, path: page };
    f.doc = () => { try { return f.iframe && f.state === "live" ? f.iframe.contentDocument : null; } catch { return null; } };
    f.win = () => { try { return f.iframe && f.state === "live" ? f.iframe.contentWindow : null; } catch { return null; } };
    wireHit(f);
    lab.addEventListener("dblclick", () => zoomToFrames([f]));
    return f;
  }
  function setBoard(b, { reuse = false } = {}) {
    // reuse (setRows: a draft came or went): a frame whose id is still on the board keeps its page, so the other rows
    // do not reload; the rest are dropped. Frames that were loading give their place back (else a board opened twice
    // never loads again).
    const old = reuse ? new Map(frames.map((f) => [f.id, f])) : new Map();
    const drop = (f) => { if (f.state === "loading") loading--; queued.delete(f); f.iframe = null; f.el.remove(); f.lab.remove(); };
    if (!reuse) { for (const f of frames) drop(f); queued.clear(); }
    for (const l of rowLabs.values()) l.remove();
    rowLabs = new Map();
    board.pages = b.pages.filter((p) => app.state.pages.some((x) => x.path === p));
    board.sizes = b.sizes;
    // the rows: each page of the board, and after its page each draft or option row a part added (addRows)
    board.rows = [];
    for (const page of board.pages) {
      board.rows.push({ id: page, page, kind: "page" });
      for (const r of extraRows) if (r.after === page) board.rows.push(r);
    }
    for (const r of extraRows) if (!board.rows.includes(r) && (r.always || !r.after)) board.rows.push(r);
    frames = [];
    const take = (rw, w, h, kind) => {
      const f = old.get(frameId(rw, w, h, kind));
      if (!f) return makeFrame(rw, w, h, kind);
      old.delete(f.id);
      f.row = rw; f.title = rw.title || f.title;
      if ((rw.url ?? null) !== (f.url ?? null)) { f.url = rw.url; sleep(f); }
      return f;
    };
    for (const rw of board.rows) {
      const rl = document.createElement("div"); rl.className = "lab row"; labels.appendChild(rl); rowLabs.set(rw.id, rl);
      rl.addEventListener("dblclick", () => zoomToFrames(frames.filter((f) => f.rowId === rw.id)));
      rl.addEventListener("click", (e) => emit("row-click", { row: rw, event: e }));
      if (rw.kind === "page") frames.push(take(rw, scrub.w, scrub.h, "scrub"));
      for (const z of rw.sizes || board.sizes) frames.push(take(rw, z.w, z.h, rw.kind === "page" ? "board" : "variant"));
    }
    for (const f of old.values()) drop(f);
    byId = new Map(frames.map((f) => [f.id, f]));
    setScrubShown(scrub.on);
    layout();
    if (!reuse) { loadT0 = performance.now(); loadDone = false; }
    emit("board", { frames: frames.length });
  }
  let loadT0 = 0, loadDone = false;

  function goLive(f) {
    if (f.iframe || queued.has(f)) return;
    queued.add(f);
    pump();
  }
  function pump() {
    while (loading < LOADING_AT_ONCE && queued.size) {
      // nearest to the middle of the screen first
      const c = canvas.getBoundingClientRect(), mx = c.width / 2, my = c.height / 2;
      const next = [...queued].sort((a, b) => dist(a, mx, my) - dist(b, mx, my))[0];
      queued.delete(next);
      if (!next.visible || next.iframe) continue;
      loading++;
      const ifr = document.createElement("iframe");
      ifr.width = next.w; ifr.height = next.h;
      ifr.title = `${next.title} at ${next.w} × ${next.h}`;
      ifr.setAttribute("tabindex", "-1");
      next.iframe = ifr; next.state = "loading"; next.t0 = performance.now();
      next.el.classList.add("loading");
      let first = true;
      ifr.addEventListener("load", () => {
        if (next.iframe !== ifr) return;
        if (first) { first = false; loading--; pump(); }
        next.state = "live"; next.el.classList.remove("loading");
        next.loadMs = Math.round(performance.now() - next.t0);
        try { next.path = new URL(ifr.contentWindow.location.href).pathname.replace(/^\//, ""); } catch { next.path = next.page; }
        attach(next);
        if (next.img) { next.img.remove(); next.img = null; }
        emit("frame-live", next);
        drawLabel(next);
        checkLoaded();
      });
      ifr.src = urlOf(next);
      next.el.insertBefore(ifr, next.hit);
      drawLabel(next);
    }
  }
  const dist = (f, mx, my) => { const s = toScreen(f); return Math.hypot(s.x + s.w / 2 - mx, s.y + s.h / 2 - my); };
  function checkLoaded() {
    if (loadDone) return;
    const want = frames.filter((f) => f.wantLive);
    // loaded when every frame that should be live is; a board seen so small that none should be is loaded as it is
    if (want.length ? want.every((f) => f.state === "live") : frames.length > 0) {
      loadDone = true;
      app.metrics.boardLoad = { ms: Math.round(performance.now() - loadT0), frames: want.length, slowest: Math.max(0, ...want.map((f) => f.loadMs || 0)) };
      emit("board-loaded", app.metrics.boardLoad);
    }
  }
  function sleep(f) {
    if (!f.iframe) return;
    if (f.state === "loading") { loading--; }
    f.iframe.remove(); f.iframe = null; f.state = "idle";
    f.el.classList.remove("loading");
    f.hl.textContent = "";
    if (selection && selection.frameId === f.id) emit("frame-slept", f);
    drawLabel(f);
    pump();
  }
  function snap(f) {
    if (f.iframe && f.state === "live") return;
    const gen = app.state.gen;
    if (f.img && f.snapGen === gen) return;
    if (snapsLoading >= 2) return;                                 // a few at a time; the timer comes back for the rest
    if (!app.state.snaps) { placeholder(f); return; }
    snapsLoading++;
    const img = new Image();
    img.className = "snap"; img.alt = ""; img.decoding = "async";
    img.onload = () => { snapsLoading--; f.snapGen = gen; if (f.img && f.img !== img) f.img.remove(); f.img = img; f.el.querySelector(".ph")?.remove(); if (!f.iframe) f.el.insertBefore(img, f.hit); };
    img.onerror = () => {
      snapsLoading--; f.snapGen = gen; placeholder(f);
      if (app.state.snaps === false) return;
      app.state.snaps = false;
      fetch(img.src).then((r) => r.json()).catch(() => ({})).then((r) => emit("snaps-off", { why: r.error || "", command: r.command || "" }));
    };
    img.src = `${app.route}api/snap?page=${encodeURIComponent(f.page)}&w=${f.w}&h=${f.h}&g=${gen}`;
  }
  function placeholder(f) {
    if (f.el.querySelector(".ph") || f.img) return;
    const ph = document.createElement("div"); ph.className = "ph"; ph.textContent = `${f.w} × ${f.h}`;
    f.el.insertBefore(ph, f.hit);
  }

  // the frame's own document: keys reach the studio from inside it, its scroll moves the highlights
  function attach(f) {
    const win = f.win(), doc = f.doc();
    if (!win || !doc) return;
    const typing = (e) => { const t = e.target; return t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName)); };
    win.addEventListener("keydown", (e) => { if (!typing(e) || e.key === "Escape") app.keys.down(e, true); }, true);
    win.addEventListener("keyup", (e) => app.keys.up(e, true), true);
    win.addEventListener("wheel", (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); const r = f.el.getBoundingClientRect(); wheelZoom(e.deltaY, e.deltaMode, r.left + e.clientX * view.k, r.top + e.clientY * view.k); } }, { passive: false });
    // any scroll inside the page (the window, or a box the page scrolls in, as qq does in Safari 26+): capture sees all
    doc.addEventListener("scroll", () => drawHighlights(f), { passive: true, capture: true });
    win.addEventListener("blur", () => app.keys.blur());
    // tell the dev server this page is a studio frame (studio/app/frame.js): the studio patches its stylesheet itself
    if (!doc.querySelector("script[data-studio-frame]")) { const sc = doc.createElement("script"); sc.type = "module"; sc.src = `${app.route}app/frame.js`; sc.dataset.studioFrame = ""; doc.head.appendChild(sc); }
    if (preview) applyPreview(f);
    drawHighlights(f);
  }

  // ── edit mode: the overlay over each frame picks elements in its document ──
  function pointIn(f, e) { const r = f.el.getBoundingClientRect(); return [(e.clientX - r.left) / view.k, (e.clientY - r.top) / view.k]; }
  function elementAt(f, e) {
    const doc = f.doc(); if (!doc) return null;
    const [x, y] = pointIn(f, e);
    let el = doc.elementFromPoint(x, y);
    if (el && el.tagName === "HTML") el = doc.body;
    return el;
  }
  function wireHit(f) {
    f.hit.addEventListener("pointermove", (e) => {
      if (panState || app.mode !== "edit") return;
      const el = elementAt(f, e);
      setHover(f, el);
    });
    f.hit.addEventListener("pointerleave", () => setHover(null, null));
    f.hit.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || spaceDown || app.mode !== "edit") return;
      if (!f.iframe || f.state !== "live") { goLive(f); return; }
      const el = elementAt(f, e);
      const [x, y] = pointIn(f, e);
      for (const c of claims) { try { if (c({ frame: f, el, e, x, y })) { e.preventDefault(); canvas.focus({ preventScroll: true }); return; } } catch (err) { console.error(err); } }
      if (el) { e.preventDefault(); canvas.focus({ preventScroll: true }); emit("pick", { frame: f, el, add: e.shiftKey }); }
    });
    f.hit.addEventListener("wheel", (e) => {
      if (e.ctrlKey || e.metaKey) return;                         // the canvas zooms
      const win = f.win();
      if (!win) return;                                            // a sleeping frame: the canvas pans
      e.preventDefault(); e.stopPropagation();
      // scroll what the page itself would: the nearest box under the pointer that scrolls that way, else the window
      const dx = e.deltaX * (e.deltaMode === 1 ? 16 : 1), dy = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      const r = f.el.getBoundingClientRect(), doc = f.doc();
      let n = doc && doc.elementFromPoint((e.clientX - r.left) / view.k, (e.clientY - r.top) / view.k);
      for (; n && n !== doc.documentElement && n !== doc.body; n = n.parentElement) {
        const cs = win.getComputedStyle(n), ok = (o) => o === "auto" || o === "scroll" || o === "overlay";
        if ((dy && ok(cs.overflowY) && n.scrollHeight > n.clientHeight + 1) || (dx && ok(cs.overflowX) && n.scrollWidth > n.clientWidth + 1)) break;
      }
      (n && n !== doc.documentElement && n !== doc.body ? n : win).scrollBy({ left: dx, top: dy, behavior: "instant" });
    }, { passive: false });
  }
  let hoverEl = null;
  function setHover(f, el) {
    if (hoverBox) { hoverBox.remove(); hoverBox = null; }
    if (el !== hoverEl) { hoverEl = el; emit("canvas-hover", f && el ? { frame: f, el } : null); }
    if (!f || !el || app.mode !== "edit") return;
    hoverBox = boxFor(f, el, "hl hover");
    if (hoverBox) f.hl.appendChild(hoverBox);
  }
  // an element hovered elsewhere (a row of the layers, a use of a token): marked in every live frame of its page
  let hoverGhosts = [];
  function hoverAnchors(anchors) {
    for (const b of hoverGhosts) b.remove();
    hoverGhosts = [];
    for (const a of [].concat(anchors || [])) {
      for (const f of frames) {
        if (f.state !== "live" || pageKey(f) !== a.page) continue;
        const doc = f.doc(); const el = doc && find(doc, a); if (!el) continue;
        const b = boxFor(f, el, "hl hover"); if (b) { f.hl.appendChild(b); hoverGhosts.push(b); }
      }
    }
  }
  function boxFor(f, el, cls, tag) {
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return null;
    const b = document.createElement("div");
    b.className = cls + (r.top < 22 / view.k ? " below" : "");
    b.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    if (tag) { const t = document.createElement("span"); t.className = "tag"; t.textContent = tag; b.appendChild(t); }
    return b;
  }
  function drawHighlights(f) {
    for (const n of [...f.hl.querySelectorAll(".sel")]) n.remove();
    if (!selection) return;
    const doc = f.doc(); if (!doc) return;
    const els = selectedIn(f);
    els.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const primary = i === els.length - 1;
      const tag = primary && (f.id === selection.frameId || (selection.showSizes && view.k > 0.12)) ? `${Math.round(r.width)} × ${Math.round(r.height)}` : null;
      const b = boxFor(f, el, "hl sel" + (f.id === selection.frameId ? " src" : ""), tag);
      if (b) f.hl.appendChild(b);
    });
  }
  const drawAllHighlights = () => frames.forEach(drawHighlights);
  setInterval(() => { if (selection) drawAllHighlights(); }, 400);   // layouts move: HMR, fonts, scripts

  // ── the view: zoom and pan ──
  function apply() {
    world.style.transform = `translate(${view.tx}px, ${view.ty}px) scale(${view.k})`;
    world.style.setProperty("--k", view.k);
    const dots = 24;
    canvas.style.setProperty("--dots", `${dots}px`);
    canvas.style.setProperty("--dots-x", `${view.tx % dots}px`); canvas.style.setProperty("--dots-y", `${view.ty % dots}px`);
    for (const f of frames) drawLabel(f);
    drawRows();
    emit("view", view);
    schedule();
  }
  function drawLabel(f) {
    if (f.hidden) { f.lab.style.display = "none"; return; }
    const s = toScreen(f);
    const roomy = ROW_GAP * view.k >= 44;                           // room for a size label under the row's title
    // without that room (a fitted board) the size sits on the frame's corner, as short as the frame needs
    const show = roomy ? s.w > 46 : s.w > 22 && ROW_GAP * view.k >= 22;
    f.lab.style.display = show ? "" : "none";
    if (!show) return;
    const dot = f.state === "live" ? "live" : f.state === "loading" ? "loading" : "";
    const nav = f.state === "live" && f.path !== f.page ? ` <i>→ /${esc(f.path)}</i>` : "";
    f.lab.className = "lab" + (roomy ? "" : " in") + (selection && selection.frameId === f.id ? " on" : "");
    const size = roomy || s.w > 72 ? `${f.w} × ${f.h}` : `${f.w}`;
    f.lab.innerHTML = roomy ? `<span class="dot ${dot}"></span>${f.kind === "scrub" ? "<i>any</i> " : ""}<span>${size}</span>${nav}` : `<span>${f.kind === "scrub" ? "any" : size}</span>`;
    f.lab.style.transform = roomy ? `translate(${Math.round(s.x)}px, ${Math.round(s.y - 18)}px)` : `translate(${Math.round(s.x + 2)}px, ${Math.round(s.y + 2)}px)`;
    f.lab.style.width = roomy ? Math.round(s.w) + "px" : "";
    f.lab.style.maxWidth = roomy ? "" : Math.max(0, Math.round(s.w - 4)) + "px";
  }
  function drawRows() {
    for (const [rid, rl] of rowLabs) {
      const rw = board.rows.find((r) => r.id === rid) || {};
      const row = frames.filter((f) => f.rowId === rid && !f.hidden);
      if (!row.length) { rl.style.display = "none"; continue; }
      const x = Math.min(...row.map((f) => f.x)), y = row[0].y;
      const sx = x * view.k + view.tx, sy = y * view.k + view.ty;
      const roomy = ROW_GAP * view.k >= 44, above = ROW_GAP * view.k >= 22;
      rl.style.display = "";
      const t = row[0].title, path = rw.note != null ? rw.note : "/" + rw.page;
      const badge = rw.badge ? `<span class="rbadge${rw.seen ? " seen" : ""}">${esc(rw.badge)}</span>` : "";
      rl.innerHTML = (above ? `<b>${esc(t)}</b> <i>${esc(path)}</i>` : `<b>${esc(t)}</b>`) + badge + (above && rw.actions ? rw.actions : "");
      rl.dataset.row = rid;
      rl.classList.toggle("beside", !above);
      // far out the rows stand closer than a line of text: the title moves to the left of its row
      const rowH = Math.max(...row.map((f) => f.h)) * view.k;
      rl.style.transform = above ? `translate(${Math.round(sx)}px, ${Math.round(sy - (roomy ? 40 : 20))}px)` : `translate(calc(${Math.round(sx - 12)}px - 100%), ${Math.round(sy + rowH / 2 - 8)}px)`;
    }
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function zoomAt(k, cx, cy) {
    k = clamp(k, 0.004, 4);
    const r = canvas.getBoundingClientRect();
    const px = cx - r.left, py = cy - r.top;
    view.tx = px - (px - view.tx) * (k / view.k); view.ty = py - (py - view.ty) * (k / view.k); view.k = k;
    apply();
  }
  function wheelZoom(dy, mode, cx, cy) {
    // a trackpad sends many small steps (kept as they are); a mouse wheel one big step a notch: ×1.29 at most
    const d = clamp(dy * (mode === 1 ? 16 : 1), -24, 24);
    zoomAt(view.k * Math.exp(-d * 0.0105), cx, cy);
  }
  function zoomToFrames(list, pad = 56) {
    const b = bounds(list.filter((f) => !f.hidden)), r = canvas.getBoundingClientRect();
    const k = clamp(Math.min((r.width - 2 * pad) / b.w, (r.height - 2 * pad) / b.h), 0.004, 4);
    view.k = k; view.tx = (r.width - b.w * k) / 2 - b.x * k; view.ty = (r.height - b.h * k) / 2 - b.y * k;
    apply();
  }
  const fit = () => zoomToFrames(frames);
  const zoomSelection = () => {
    if (!selection) return fit();
    const f = byId.get(selection.frameId);
    if (!f) return;
    const el = selectedIn(f).at(-1) || null;
    if (!el) return zoomToFrames([f]);
    const r = el.getBoundingClientRect(), c = canvas.getBoundingClientRect();
    const k = clamp(Math.min((c.width * 0.6) / Math.max(r.width, 40), (c.height * 0.6) / Math.max(r.height, 40)), 0.05, 4);
    view.k = k; view.tx = c.width / 2 - (f.x + r.left + r.width / 2) * k; view.ty = c.height / 2 - (f.y + r.top + r.height / 2) * k;
    apply();
  };
  const zoomBy = (m) => { const r = canvas.getBoundingClientRect(); zoomAt(view.k * m, r.left + r.width / 2, r.top + r.height / 2); };
  const zoomTo = (k) => { const r = canvas.getBoundingClientRect(); zoomAt(k, r.left + r.width / 2, r.top + r.height / 2); };

  // the canvas moves only by the view: a focus or a press inside it must never scroll it (it is overflow: hidden, but
  // a browser still scrolls such a box to show what took the focus, and every frame would shift under the pointer)
  canvas.addEventListener("scroll", () => { if (canvas.scrollTop || canvas.scrollLeft) { canvas.scrollTop = 0; canvas.scrollLeft = 0; } });
  canvas.addEventListener("mousedown", (e) => { if (e.target.closest?.(".hit")) e.preventDefault(); });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) wheelZoom(e.deltaY, e.deltaMode, e.clientX, e.clientY);
    else { const m = e.deltaMode === 1 ? 16 : 1; view.tx -= e.deltaX * m; view.ty -= e.deltaY * m; apply(); }
  }, { passive: false });
  // Safari: a trackpad pinch arrives as gesture events
  let g0 = 1;
  canvas.addEventListener("gesturestart", (e) => { e.preventDefault(); g0 = view.k; });
  canvas.addEventListener("gesturechange", (e) => { e.preventDefault(); zoomAt(g0 * e.scale, e.clientX, e.clientY); });
  // pan: Space-drag, the middle button, or a drag on the empty canvas
  let spaceDown = false, panState = null;
  const setSpace = (v) => { spaceDown = v; canvas.classList.toggle("space", v && !panState); };
  canvas.addEventListener("pointerdown", (e) => {
    // a press anywhere on the board gives it the keys (a pan or a box selection does not focus it by itself): the
    // board's keys then reach it, not a button or a panel's row that had the focus
    if (document.activeElement !== canvas && !canvas.contains(document.activeElement)) canvas.focus({ preventScroll: true });
    const onEmpty = e.target === canvas || e.target === world || e.target.classList.contains("labels");
    if (e.button === 0 && onEmpty && !spaceDown && app.mode === "edit") {
      for (const c of emptyClaims) { try { if (c({ e })) { e.preventDefault(); return; } } catch (err) { console.error(err); } }
    }
    if (e.button === 1 || (e.button === 0 && (spaceDown || onEmpty))) {
      e.preventDefault();
      panState = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty, id: e.pointerId, moved: false };
      canvas.setPointerCapture(e.pointerId); canvas.classList.add("panning"); canvas.classList.remove("space");
      setHover(null, null);
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!panState) return;
    view.tx = panState.tx + e.clientX - panState.x; view.ty = panState.ty + e.clientY - panState.y; panState.moved = true; apply();
  });
  const endPan = (e) => {
    if (!panState) return;
    const empty = !panState.moved && (e.target === canvas || e.target === world);
    panState = null; canvas.classList.remove("panning"); setSpace(spaceDown);
    if (empty && app.mode === "edit" && !e.shiftKey) emit("pick", null);   // a click on the empty canvas: nothing selected
  };
  canvas.addEventListener("pointerup", endPan); canvas.addEventListener("pointercancel", endPan);
  new ResizeObserver(() => apply()).observe(canvas);

  // ── which frames are live ──
  let tick = 0;
  function schedule() { if (tick) return; tick = requestAnimationFrame(() => { tick = 0; decide(); }); }
  function decide() {
    const c = canvas.getBoundingClientRect(), now = performance.now(), m = 240;
    const cands = [], small = [];
    for (const f of frames) {
      if (f.hidden) { f.visible = false; f.wantLive = false; continue; }
      const s = toScreen(f);
      f.visible = s.x < c.width + m && s.x + s.w > -m && s.y < c.height + m && s.y + s.h > -m;
      if (f.visible) { f.lastSeen = now; if (s.w >= MIN_LIVE_PX) cands.push(f); else if (s.w >= MIN_LIVE_SMALL) small.push(f); }
    }
    if (cands.length + small.length <= BUDGET) cands.push(...small);
    const mx = c.width / 2, my = c.height / 2;
    cands.sort((a, b) => dist(a, mx, my) - dist(b, mx, my));
    const want = new Set(cands.slice(0, BUDGET));
    for (const f of frames) {
      f.wantLive = want.has(f);
      if (f.wantLive) { goLive(f); f.smallSince = 0; }
      else {
        queued.delete(f);
        if (f.iframe) {
          const off = !f.visible && now - f.lastSeen > SLEEP_AFTER;
          const small = f.visible;                                   // in view but too small, or over the budget
          if (small) f.smallSince = f.smallSince || now; else f.smallSince = 0;
          if (off || (small && now - f.smallSince > SLEEP_AFTER)) sleep(f);
        }
      }
      if (f.visible && !f.iframe) snap(f);
    }
    checkLoaded();
  }
  setInterval(decide, 1000);

  // ── the selection and previews, across frames ──
  // the same element on the selection's page; on another page the first element of its kind (its classes)
  // the selected elements in a frame: each by its anchor on its own page (a draft's frame shows its page's anchors);
  // one element selected and a frame of another page: the first element of its kind (its classes), as in round 1
  const pageKey = (f) => { try { const p = f.win()?.__skProto?.payload().page; if (p != null) return p; } catch {} return f.page; };
  const selectedIn = (f) => {
    const doc = f.doc(); if (!doc || !selection) return [];
    const items = selection.items && selection.items.length ? selection.items : [selection];
    const page = pageKey(f), out = [];
    for (const it of items) {
      let el = null;
      if (it.anchor && it.anchor.page === page) el = find(doc, it.anchor);
      else if (items.length === 1 && it.anchor && it.anchor.page !== page) { try { el = doc.querySelector(it.kind || it.info?.kind || it.selector); } catch {} }
      else if (!it.anchor) { try { el = doc.querySelector(f.page === it.page ? it.selector : it.kind || it.selector); } catch {} }
      if (el && !out.includes(el)) out.push(el);
    }
    return out;
  };
  function select(sel) { selection = sel; drawAllHighlights(); frames.forEach(drawLabel); }
  function reveal() {
    if (!selection) return;
    for (const f of frames) {
      if (f.id === selection.frameId) continue;
      const el = selectedIn(f).at(-1);
      if (!el) continue;
      const r = el.getBoundingClientRect(), H = f.win().innerHeight;
      if (r.bottom < 0 || r.top > H) scrollInFrame(f, el);
    }
    drawAllHighlights();
  }
  // scroll a frame's own page so the element is in the middle; never scrollIntoView, which scrolls the studio too
  function scrollInFrame(f, el) {
    const win = f.win(), doc = f.doc(); if (!win || !doc) return;
    const r = el.getBoundingClientRect(), dy = r.top + r.height / 2 - win.innerHeight / 2;
    // the page scrolls its window, or a box of its own (qq in Safari 26+: html.boxed): the nearest box that scrolls
    let n = el.parentElement;
    for (; n && n !== doc.body && n !== doc.documentElement; n = n.parentElement) {
      const o = win.getComputedStyle(n).overflowY;
      if ((o === "auto" || o === "scroll") && n.scrollHeight > n.clientHeight + 1) { n.scrollTop += dy; return; }
    }
    win.scrollBy({ top: dy, behavior: "instant" });
  }
  // a drag moves faster than 24 frames restyle: the frames take the latest value once per animation frame
  let previewRaf = 0;
  function setPreview(fn) { preview = fn; if (!previewRaf) previewRaf = requestAnimationFrame(() => { previewRaf = 0; for (const f of frames) applyPreview(f); }); }
  let previewNames = new Set();
  function applyPreview(f) {
    const doc = f.doc(); if (!doc) return;
    const st = doc.documentElement.style;
    if (!preview) { for (const n of previewNames) st.removeProperty(n); return; }
    const vars = preview(f);
    for (const [n, v] of Object.entries(vars)) { st.setProperty(n, v); previewNames.add(n); }
  }
  function clearPreview(f) { const doc = f.doc(); if (doc) for (const n of previewNames) doc.documentElement.style.removeProperty(n); }
  function endPreview() { preview = null; if (previewRaf) { cancelAnimationFrame(previewRaf); previewRaf = 0; } for (const f of frames) clearPreview(f); previewNames = new Set(); }
  function setScrub(w, h) { scrub.w = Math.round(w); scrub.h = Math.round(h); for (const f of frames) if (f.kind === "scrub") { f.w = scrub.w; f.h = scrub.h; } layout(); if (preview) frames.filter((f) => f.kind === "scrub").forEach(applyPreview); apply(); }
  function setScrubShown(v) { scrub.on = v; for (const f of frames) if (f.kind === "scrub") { f.hidden = !v; f.el.style.display = v ? "" : "none"; if (!v) sleep(f); } schedule(); }

  /** rows of drafts, options and new pages: { id, page, url, title, badge, seen, note, after: page | null, sizes?,
   *  variant: true, actions: "<html in the row's label>" }; setRows replaces them all and lays the board out again
   *  (frames still on it keep their pages: no reload) */
  function setRows(rows) {
    extraRows = rows.slice();
    const cur = { pages: board.pages, sizes: board.sizes };
    const keep = { ...view };
    setBoard(cur, { reuse: true });
    Object.assign(view, keep); apply();
  }
  /** the live frame under a point of the screen, and the point in its page */
  function frameAt(cx, cy) {
    for (const f of frames) { if (f.hidden) continue; const r = f.el.getBoundingClientRect(); if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) return { frame: f, x: (cx - r.left) / view.k, y: (cy - r.top) / view.k }; }
    return null;
  }
  on("gen", () => schedule());
  return {
    claim: (fn) => { claims.unshift(fn); return () => claims.splice(claims.indexOf(fn), 1); },
    claimEmpty: (fn) => { emptyClaims.unshift(fn); return () => emptyClaims.splice(emptyClaims.indexOf(fn), 1); },
    setRows, rows: () => board.rows, scrollInFrame, frameAt, elementAt, pointIn, boxFor, toScreen, pageKey, selectedIn, hoverAnchors,
    canvas, world, over: document.getElementById("over"),
    view, frames: () => frames, live: () => frames.filter((f) => f.state === "live"), byId: (id) => byId.get(id),
    setBoard, fit, zoomSelection, zoomBy, zoomTo, zoomToFrames, select, reveal, drawAllHighlights,
    setPreview, applyPreview, clearPreview, endPreview, setScrub, setScrubShown, scrub, setHover,
    setSpace, isSpace: () => spaceDown, bounds, apply,
  };
}
