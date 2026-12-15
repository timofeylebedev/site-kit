// The frame engine of the canvas (CONTRACTS.md §13): live frames of the dev server, each at its real size, on a world
// that zooms and pans like a design tool. Only frames in view and big enough to read are live; the others sleep as
// snapshots (pictures taken by the server). Where each frame stands is its object's (a canvas page) or the facade's
// layout (board.js: the temporary board of round 2's tests); this file only draws, loads, picks and previews.
//   frame spec: { id, kind: "frame" | "element" | "set" | "board" | "scrub" | "variant", page, url?, rowId, row, title,
//                 w, h, x, y, obj?, hidden? }
import { on, emit, app } from "../state.js";
import { find } from "../../kit/anchor.js";
import { pickAt, pickStyle } from "../pick.js";

const ROW_GAP = 420;
const MIN_LIVE_PX = 56;          // a frame narrower than this on screen stays a snapshot…
const MIN_LIVE_SMALL = 16;       // …unless every frame in view fits the budget: then all of them from this width are live
                                 // (a fitted board of three pages: its phones follow a drag as the rest do)
const BUDGET = 36;               // live frames at most
const LOADING_AT_ONCE = 4;       // frames loading at the same time (the dev server stays quick)
const SLEEP_AFTER = 4000;        // a frame out of view this long goes to sleep
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function createEngine(canvas, world, labels) {
  const view = { k: 0.1, tx: 40, ty: 60 };
  let frames = [], byId = new Map(), loading = 0, queued = new Set(), snapsLoading = 0;
  let selection = null, hoverBox = null;
  let rowLabs = new Map();                                         // page → its title above the row
  let preview = null;                                              // (frame) => { "--var": "12px" } while a drag lasts
  let rows = [];                                                   // the rows whose titles are drawn (the board, drafts)
  let style = "canvas";                                            // "canvas": a name above each frame; "board": round 2's labels
  const claims = [], emptyClaims = [];                             // pointer hooks of the parts: claim, claimEmpty
  const hooks = { label: null, labelHover: null };                 // the canvas: a press on a frame's name (select, move)

  // ── geometry ──
  // the frame's address: its row's url (a draft: /<page>?sk-draft=<id>) with the adapter's query merged in
  const urlOf = (f) => {
    const u = new URL(f.kind === "element" ? `${f.page}?sk-loose=${encodeURIComponent(f.id)}` : f.path0 || (f.url != null ? f.url : f.page), location.origin + "/");
    for (const [k, v] of new URLSearchParams(app.state.query || "")) if (!u.searchParams.has(k)) u.searchParams.set(k, v);
    return u.href;
  };
  // the screen a frame's page is laid out at: its own size, but a loose element copied out of a frame keeps that
  // frame's (src.vw × src.vh, §10, §15): its page is that wide and tall, and the object's box shows the element from
  // the top left, clipped at w × h, so the page's fluid sizes stay what they were where it came from
  const screenOf = (f) => {
    const src = f.kind === "element" ? f.obj?.src : null;
    // widened past that screen, its page is as wide as the object (else the element would be cut at the screen's edge)
    return src && src.vw > 0 ? { w: Math.max(Math.round(src.vw), Math.round(f.w)), h: Math.round(src.vh > 0 ? src.vh : f.h) } : { w: f.w, h: f.h };
  };
  const placeFrame = (f) => {
    f.el.style.transform = `translate(${f.x}px, ${f.y}px)`;
    f.el.style.zIndex = f.z != null ? f.z : "";
    f.el.style.width = f.w + "px"; f.el.style.height = f.h + "px";
    if (f.iframe) { const z = screenOf(f); if (+f.iframe.width !== z.w) f.iframe.width = z.w; if (+f.iframe.height !== z.h) f.iframe.height = z.h; }
    // a loose element resized: its page lays it out at the new width (§15)
    if (f.kind === "element" && f.iframe?.contentWindow && f.sentW !== f.w) { f.sentW = f.w; try { f.iframe.contentWindow.postMessage({ type: "sk-loose-w", id: f.id, w: f.w }, "*"); } catch {} }
  };
  const bounds = (list = frames) => {
    if (!list.length) return { x: 0, y: 0, w: 1, h: 1 };
    const x0 = Math.min(...list.map((f) => f.x)), y0 = Math.min(...list.map((f) => f.y));
    const x1 = Math.max(...list.map((f) => f.x + f.w)), y1 = Math.max(...list.map((f) => f.y + f.h));
    const top = style === "canvas" ? 40 : ROW_GAP * 0.6;
    return { x: x0, y: y0 - top, w: x1 - x0, h: y1 - y0 + top };
  };
  const toScreen = (f) => ({ x: f.x * view.k + view.tx, y: f.y * view.k + view.ty, w: f.w * view.k, h: f.h * view.k });

  // ── the frames ──
  function makeFrame(spec) {
    const el = document.createElement("div");
    el.className = "frame" + (spec.kind === "scrub" ? " scrub" : "") + (spec.variant ? " variant" : "") + (spec.kind === "element" ? " loose" : "");
    el.dataset.id = spec.id;
    const hit = document.createElement("div"); hit.className = "hit";
    const hl = document.createElement("div"); hl.className = "hls";
    el.append(hit, hl);
    world.appendChild(el);
    const lab = document.createElement("div"); lab.className = "lab"; labels.appendChild(lab);
    const f = { ...spec, el, hit, hl, lab, iframe: null, img: null, state: "idle", lastSeen: 0, visible: false, snapGen: 0, path: spec.page, history: { list: [], i: -1 } };
    f.title = spec.title || (app.state.pages.find((p) => p.path === spec.page) || {}).title || spec.page || "Home";
    f.doc = () => { try { return f.iframe && f.state === "live" ? f.iframe.contentDocument : null; } catch { return null; } };
    f.win = () => { try { return f.iframe && f.state === "live" ? f.iframe.contentWindow : null; } catch { return null; } };
    wireHit(f);
    lab.addEventListener("dblclick", (e) => { if (!e.target.closest("button")) zoomToFrames([f]); });
    lab.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) return; if (hooks.label && style === "canvas") hooks.label(f, e); });
    lab.addEventListener("click", (e) => { const b = e.target.closest("button[data-nav]"); if (b) { e.stopPropagation(); navigate(f, b.dataset.nav === "back" ? -1 : 1); } });
    lab.addEventListener("pointerenter", () => hooks.labelHover?.(f, true));
    lab.addEventListener("pointerleave", () => hooks.labelHover?.(f, false));
    return f;
  }
  const drop = (f) => { if (f.state === "loading") loading--; queued.delete(f); f.iframe = null; f.el.remove(); f.lab.remove(); };
  /** the frames to show, replacing the ones there: a frame whose id is still wanted keeps its page (no reload) unless
   *  its address changed. rowList: the rows whose titles are drawn ({ id, page, title, note, badge, seen, actions }) */
  function setFrames(specs, { rows: rowList = [], labels: how = "canvas", fresh = false } = {}) {
    style = how;
    const old = new Map(frames.map((f) => [f.id, f]));
    if (fresh) { for (const f of frames) drop(f); old.clear(); queued.clear(); }
    for (const l of rowLabs.values()) l.remove();
    rowLabs = new Map();
    rows = rowList;
    frames = [];
    for (const spec of specs) {
      let f = old.get(spec.id);
      if (f && f.kind !== spec.kind) f = null;
      if (!f) { frames.push(makeFrame(spec)); continue; }
      old.delete(f.id);
      const was = { url: f.url, page: f.page, path0: f.path0 };
      Object.assign(f, spec, { title: spec.title || f.title });
      if ((was.url ?? null) !== (f.url ?? null) || was.page !== f.page || (spec.path0 && spec.path0 !== was.path0 && spec.path0 !== f.path)) sleep(f);
      f.el.classList.toggle("variant", !!spec.variant);
      frames.push(f);
    }
    for (const rw of rows) {
      const rl = document.createElement("div"); rl.className = "lab row"; labels.appendChild(rl); rowLabs.set(rw.id, rl);
      rl.addEventListener("dblclick", () => zoomToFrames(frames.filter((f) => f.rowId === rw.id)));
      rl.addEventListener("click", (e) => emit("row-click", { row: rw, event: e }));
    }
    for (const f of old.values()) drop(f);
    byId = new Map(frames.map((f) => [f.id, f]));
    for (const f of frames) { f.el.style.display = f.hidden ? "none" : ""; if (f.hidden) sleep(f); placeFrame(f); }
    if (fresh) { loadT0 = performance.now(); loadDone = false; }
    apply();
    emit("board", { frames: frames.length });
  }
  /** a frame moved or resized (its spec's x, y, w, h changed): placed again, its label too */
  function place(f) { placeFrame(f); drawLabel(f); drawRows(); schedule(); }
  let loadT0 = 0, loadDone = false;

  function goLive(f) {
    if (f.kind === "set") return liveSet(f);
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
      const z = screenOf(next);
      ifr.width = z.w; ifr.height = z.h;
      ifr.title = `${next.title} at ${z.w} × ${z.h}`;
      ifr.setAttribute("tabindex", "-1");
      next.iframe = ifr; next.state = "loading"; next.t0 = performance.now();
      next.el.classList.add("loading");
      let first = true;
      ifr.addEventListener("load", () => {
        if (next.iframe !== ifr) return;
        if (first) { first = false; loading--; pump(); }
        next.state = "live"; next.el.classList.remove("loading");
        next.loadMs = Math.round(performance.now() - next.t0);
        try { const u = new URL(ifr.contentWindow.location.href); u.searchParams.delete("sk-loose"); for (const [k] of new URLSearchParams(app.state.query || "")) u.searchParams.delete(k); next.path = u.pathname.replace(/^\//, "") + u.search; } catch { next.path = next.page; }
        remember(next);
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
  // a component's set (comments 13, 38): the panels' renderSet fills the frame's box with its live states and variants
  function liveSet(f) {
    if (f.setBox) return;
    const box = document.createElement("div"); box.className = "setbox";
    f.el.insertBefore(box, f.hit); f.setBox = box;
    const render = app.components?.renderSet;
    if (!render) { box.innerHTML = `<p class="setempty">${esc(f.obj?.name || f.obj?.src?.set || "Component")}</p>`; f.state = "live"; drawLabel(f); return; }
    try { f.set = render(box, f.obj?.src?.set, { w: f.w, h: Math.max(900, f.h) }); f.state = "live"; } catch (e) { console.error(e); box.textContent = String(e.message); }
    drawLabel(f);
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
    if (f.setBox) { try { f.set?.destroy?.(); } catch {} f.setBox.remove(); f.setBox = null; f.set = null; f.state = "idle"; return; }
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
    if ((f.iframe || f.setBox) && f.state === "live") return;              // a live set frame is drawn by its set box, never covered
    const gen = app.state.gen;
    if (f.img && f.snapGen === gen) return;
    if (snapsLoading >= 2) return;                                 // a few at a time; the timer comes back for the rest
    if (!app.state.snaps || f.kind === "element" || f.kind === "set") { placeholder(f); return; }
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
    win.addEventListener("keydown", (e) => { if (!typing(e) || (e.key === "Escape" && !e.target.isContentEditable)) app.keys.down(e, true); }, true);
    win.addEventListener("keyup", (e) => app.keys.up(e, true), true);
    win.addEventListener("wheel", (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); const r = f.el.getBoundingClientRect(); wheelZoom(e.deltaY, e.deltaMode, r.left + e.clientX * view.k, r.top + e.clientY * view.k); } }, { passive: false });
    // any scroll inside the page (the window, or a box the page scrolls in, as qq does in Safari 26+): capture sees all
    doc.addEventListener("scroll", () => { drawHighlights(f); rehover(f); follow(f); }, { passive: true, capture: true });
    // what the page moves by itself (a card rising into view, a photo turned over): the outlines go with it (comment 31)
    for (const t of ["transitionrun", "animationstart"]) doc.addEventListener(t, () => follow(f), { passive: true, capture: true });
    pickStyle(doc, app.mode === "edit");
    win.addEventListener("blur", () => app.keys.blur());
    // tell the dev server this page is a studio frame (studio/app/frame.js): the studio patches its stylesheet itself
    if (!doc.querySelector("script[data-studio-frame]")) { const sc = doc.createElement("script"); sc.type = "module"; sc.src = `${app.route}app/frame.js`; sc.dataset.studioFrame = ""; doc.head.appendChild(sc); }
    if (preview) applyPreview(f);
    drawHighlights(f);
  }

  // ── edit mode: the overlay over each frame picks elements in its document ──
  function pointIn(f, e) { const r = f.el.getBoundingClientRect(); return [(e.clientX - r.left) / view.k, (e.clientY - r.top) / view.k]; }
  // which element is under the pointer: the picker's (CONTRACTS.md §14); ⌘ held: the deepest painted there (comment 34)
  function elementAt(f, e) {
    const doc = f.doc(); if (!doc) return null;
    const [x, y] = pointIn(f, e);
    return pickAt(doc, x, y, { deep: !!(e.metaKey || e.ctrlKey) });
  }
  // the pointer's last place over each frame (page pixels): a scroll of the page under a still pointer hovers what
  // is now there (comment 31)
  // while the page runs a finite animation, the selection's outlines and the hovered element are taken again every
  // frame, and once more when it ends (an endless one, a spinner, is left alone)
  function follow(f) {
    if (f.following) return;
    f.following = true;
    const moving = () => { try { return f.doc()?.getAnimations().some((a) => a.playState === "running" && a.effect?.getTiming?.().iterations !== Infinity); } catch { return false; } };
    let calm = 0;
    const step = () => {
      if (f.state !== "live" || !f.doc()) { f.following = false; return; }
      drawHighlights(f); rehover(f);
      calm = moving() ? 0 : calm + 1;
      if (calm > 2) { f.following = false; return; }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function rehover(f) {
    const p = f.pointer; if (!p || hoverFrame !== f || app.mode !== "edit" || panState) return;
    const doc = f.doc(); if (!doc) return;
    setHover(f, pickAt(doc, p.x, p.y, { deep: p.deep }));
  }
  let hoverFrame = null;
  function wireHit(f) {
    f.hit.addEventListener("pointermove", (e) => {
      if (panState || app.mode !== "edit") return;
      const [x, y] = pointIn(f, e);
      f.pointer = { x, y, deep: !!(e.metaKey || e.ctrlKey) };
      hoverFrame = f;
      const el = elementAt(f, e);
      setHover(f, el);
    });
    f.hit.addEventListener("pointerleave", () => { f.pointer = null; if (hoverFrame === f) hoverFrame = null; setHover(null, null); });
    f.hit.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || spaceDown || handTool || app.mode !== "edit") return;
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
      rehover(f);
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
    const vh = f.win()?.innerHeight || Infinity;                       // no room under it at the frame's foot: above
    b.className = cls + (tag && r.bottom > vh - 30 / view.k ? " above" : "");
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
  // the world is on its own compositing layer only while it moves: still, Chromium draws the frames again at the zoom
  // they are seen at, so they are sharp at every zoom (comment 18)
  let still = 0;
  function apply() {
    world.style.transform = `translate(${view.tx}px, ${view.ty}px) scale(${view.k})`;
    world.style.setProperty("--k", view.k);
    canvas.style.setProperty("--k", view.k);
    if (!world.classList.contains("moving")) world.classList.add("moving");
    clearTimeout(still); still = setTimeout(() => world.classList.remove("moving"), 180);
    for (const f of frames) drawLabel(f);
    drawRows();
    emit("view", view);
    schedule();
  }
  function drawLabel(f) {
    if (f.hidden) { f.lab.style.display = "none"; return; }
    if (style === "canvas") return drawName(f);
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
  // a frame on a canvas page: its name above its top left corner, as Figma writes it (the site page's title, a
  // navigated address after an arrow, the size when there is room), and back and forward once it was navigated
  const ARROW = { back: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M10 6H2.5M6 2.5 2.5 6 6 9.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="square"/></svg>',
    fwd: '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 6h7.5M6 2.5 9.5 6 6 9.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="square"/></svg>' };
  function drawName(f) {
    const s = toScreen(f);
    const show = s.w > 24;
    f.lab.style.display = show ? "" : "none";
    if (!show) return;
    const h = f.history, nav = f.kind !== "element" && h.list.length > 1;
    const name = f.obj?.name || (f.kind === "element" ? (f.obj?.src?.from || "element") : f.title);
    const dot = f.state === "live" ? "live" : f.state === "loading" ? "loading" : "";
    const where = f.state === "live" && f.kind === "frame" && f.path !== f.page ? `<i>/${esc(f.path)}</i>` : "";
    const size = s.w > 150 ? `<span class="sz">${Math.round(f.w)} × ${Math.round(f.h)}</span>` : "";
    const sig = [name, dot, where, size, nav, h.i, h.list.length, f.sel ? 1 : 0].join("|");
    f.lab.className = "lab fl" + (f.sel ? " on" : "") + (f.kind === "element" ? " el" : "");
    if (f.lab._sig !== sig) {
      f.lab._sig = sig;
      f.lab.innerHTML = (nav ? `<button type="button" data-nav="back" title="Back (⌘[)" aria-label="Back"${h.i > 0 ? "" : " disabled"}>${ARROW.back}</button><button type="button" data-nav="fwd" title="Forward (⌘])" aria-label="Forward"${h.i < h.list.length - 1 ? "" : " disabled"}>${ARROW.fwd}</button>` : "")
        + `<span class="dot ${dot}"></span><b>${esc(name)}</b>${where}${size}`;
    }
    f.lab.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y - 20)}px)`;
    f.lab.style.maxWidth = Math.max(40, Math.round(s.w)) + "px";
    f.lab.style.width = "";
  }
  // ── a frame's own history: back and forward inside it, as a browser does (comment 21; not saved) ──
  function remember(f) {
    const h = f.history;
    if (f.navigating) { f.navigating = false; }
    else if (h.list[h.i] !== f.path) { h.list = h.list.slice(0, h.i + 1); h.list.push(f.path); h.i = h.list.length - 1; }
    if (f.kind === "frame" || f.kind === "board") emit("frame-path", f);
  }
  function navigate(f, step) {
    const h = f.history, i = h.i + step;
    if (i < 0 || i >= h.list.length || !f.iframe) return false;
    h.i = i; f.navigating = true;
    const u = new URL(h.list[i], location.origin + "/");
    for (const [k, v] of new URLSearchParams(app.state.query || "")) if (!u.searchParams.has(k)) u.searchParams.set(k, v);
    try { f.iframe.contentWindow.location.replace(u.href); } catch { f.iframe.src = u.href; }
    drawLabel(f);
    return true;
  }
  function drawRows() {
    for (const [rid, rl] of rowLabs) {
      const rw = rows.find((r) => r.id === rid) || {};
      const row = frames.filter((f) => f.rowId === rid && !f.hidden);
      if (!row.length) { rl.style.display = "none"; continue; }
      const x = Math.min(...row.map((f) => f.x)), y = row[0].y;
      const sx = x * view.k + view.tx, sy = y * view.k + view.ty;
      const roomy = style === "canvas" ? view.k >= 0.1 : ROW_GAP * view.k >= 44, above = style === "canvas" ? view.k >= 0.05 : ROW_GAP * view.k >= 22;
      rl.style.display = "";
      const t = row[0].title, path = rw.note != null ? rw.note : "/" + rw.page;
      const badge = rw.badge ? `<span class="rbadge${rw.seen ? " seen" : ""}">${esc(rw.badge)}</span>` : "";
      rl.innerHTML = (above ? `<b>${esc(t)}</b> <i>${esc(path)}</i>` : `<b>${esc(t)}</b>`) + badge + (above && rw.actions ? rw.actions : "");
      rl.dataset.row = rid;
      rl.classList.toggle("beside", !above);
      // far out the rows stand closer than a line of text: the title moves to the left of its row
      const rowH = Math.max(...row.map((f) => f.h)) * view.k;
      rl.style.transform = above ? `translate(${Math.round(sx)}px, ${Math.round(sy - (style === "canvas" ? 42 : roomy ? 40 : 20))}px)` : `translate(calc(${Math.round(sx - 12)}px - 100%), ${Math.round(sy + rowH / 2 - 8)}px)`;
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
  // what floats over the canvas at its bottom (the tool bar): a fit keeps clear of it, as Figma's does
  function bottomInset(r, pad) {
    const bar = canvas.querySelector(".toolbar");
    const t = bar && bar.offsetParent && bar.getBoundingClientRect();
    return t && t.height ? Math.max(pad, r.bottom - t.top + 12) : pad;
  }
  function zoomToFrames(list, pad = 56) {
    const b = bounds(list.filter((f) => !f.hidden)), r = canvas.getBoundingClientRect(), bottom = bottomInset(r, pad);
    const k = clamp(Math.min((r.width - 2 * pad) / b.w, (r.height - pad - bottom) / b.h), 0.004, 4);
    view.k = k; view.tx = (r.width - b.w * k) / 2 - b.x * k; view.ty = pad + (r.height - pad - bottom - b.h * k) / 2 - b.y * k;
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
  let spaceDown = false, handTool = false, panState = null;
  const setSpace = (v) => { spaceDown = v; canvas.classList.toggle("space", (v || handTool) && !panState); };
  const setHand = (v) => { handTool = !!v; setSpace(spaceDown); };
  canvas.addEventListener("pointerdown", (e) => {
    // a press anywhere on the board gives it the keys (a pan or a box selection does not focus it by itself): the
    // board's keys then reach it, not a button or a panel's row that had the focus
    if (document.activeElement !== canvas && !canvas.contains(document.activeElement)) canvas.focus({ preventScroll: true });
    const onEmpty = e.target === canvas || e.target === world || e.target.classList.contains("labels");
    if (e.button === 0 && onEmpty && !spaceDown && !handTool) {
      for (const c of emptyClaims) { try { if (c({ e })) { e.preventDefault(); return; } } catch (err) { console.error(err); } }
    }
    if (e.button === 1 || (e.button === 0 && (spaceDown || handTool || onEmpty))) {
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
  /** the live frame under a point of the screen, and the point in its page */
  function frameAt(cx, cy) {
    for (const f of frames) { if (f.hidden) continue; const r = f.el.getBoundingClientRect(); if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) return { frame: f, x: (cx - r.left) / view.k, y: (cy - r.top) / view.k }; }
    return null;
  }
  // a loose element's page tells its height (the applier's shell, CONTRACTS.md §15)
  addEventListener("message", (e) => {
    const d = e.data; if (!d || d.type !== "sk-loose-size" || !(d.h > 0)) return;
    const f = frames.find((x) => x.kind === "element" && x.iframe && x.iframe.contentWindow === e.source && (d.id == null || x.id === d.id));
    if (!f) return;
    if (d.first) { f.sentW = null; placeFrame(f); }
    if (Math.abs(f.h - d.h) < 1) return;
    f.h = Math.ceil(d.h); placeFrame(f); drawLabel(f);
    emit("loose-size", { frame: f, h: f.h });
  });
  // edit mode: every element of a live frame is hittable, no ::before / ::after (the picker's style); live: as the site
  on("mode", (m) => { for (const f of frames) { const d = f.doc(); if (d) pickStyle(d, m === "edit"); } });
  on("gen", () => schedule());
  return {
    claim: (fn) => { claims.unshift(fn); return () => claims.splice(claims.indexOf(fn), 1); },
    claimEmpty: (fn) => { emptyClaims.unshift(fn); return () => emptyClaims.splice(emptyClaims.indexOf(fn), 1); },
    hooks, setFrames, place, hoverBox: () => hoverBox, navigate, style: () => style, rowsShown: () => rows,
    scrollInFrame, frameAt, elementAt, pointIn, boxFor, toScreen, pageKey, selectedIn, hoverAnchors,
    canvas, world, labels, over: document.getElementById("over"),
    view, frames: () => frames, live: () => frames.filter((f) => f.state === "live"), byId: (id) => byId.get(id),
    fit, zoomSelection, zoomBy, zoomTo, zoomAt, zoomToFrames, select, reveal, drawAllHighlights, drawLabel, sleep,
    setPreview, applyPreview, clearPreview, endPreview, setHover,
    setSpace, setHand, isSpace: () => spaceDown || handTool, bounds, apply,
  };
}
