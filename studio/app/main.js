// The studio's page: the canvas of live frames and objects, the panels, the scale dock, the modes and the keys.
import { app, api, on, emit, toast, store, esc } from "./state.js";
import { createBoard } from "./board.js";
import { createDock } from "./dock.js";
import { initPanel } from "./panel.js";
import { registerDesign } from "./design.js";
import { openSend } from "./claude.js";
import { shell } from "./shell.js";
import { sel } from "./selection.js";
import { proto } from "./proto.js";
import "./tokens.js";                                                    // the Tokens view (registers on "ready")
import "./layers.js";                                                    // the layers panel (registers on "ready")
import { initComponents } from "./components.js";
import { initComments } from "./comments.js";
import "./real.js";                                               // make it real: the pill's menu, the dialog, «Check now» (registers itself)
import { initDrafts } from "./drafts.js";
import "./structure.js";                                                 // selection and structure on the canvas (registers on "ready")
import { createCanvas } from "./canvas/canvas.js";
import { initTools } from "./canvas/tools.js";
import { initMenus, dropdown } from "./canvas/menu.js";
import { initPages } from "./canvas/pages.js";
import { props } from "./canvas/props.js";
import { initTop } from "./canvas/top.js";
import { sitePageId } from "./canvas/model.js";
import { closePopover } from "./controls.js";

const $ = (s) => document.querySelector(s);

async function start() {
  app.state = await api("state");
  if (!app.state || !app.state.scale) { document.body.innerHTML = `<p style="padding:24px">The studio could not read the site: ${esc(app.state?.error || "no answer")}</p>`; return; }
  app.state.snaps = true;
  $("#site").textContent = app.state.site;
  document.title = `${app.name} · ${app.state.site}`;

  // ── the shell: views in the middle, panels left and right (CONTRACTS.md §8) ──
  shell.init();
  shell.sheet("canvas/canvas.css");
  // ── the canvas: its frame engine behind round 2's board API (board.js), its objects (canvas/) ──
  const board = createBoard($("#canvas"), $("#world"), $("#labels"));
  shell.view("board", { title: "Canvas", el: $("#board-view"), order: 0, show: () => requestAnimationFrame(() => board.apply()) });
  const shown = () => board.frames().filter((f) => !f.hidden && f.kind !== "scrub" && f.kind !== "element" && f.kind !== "set");
  const sizesNow = () => { const t = board.temp(); if (t) return t.sizes; const m = new Map(); for (const f of shown()) if (!f.variant) m.set(`${f.w}x${f.h}`, { w: f.w, h: f.h }); return [...m.values()]; };
  const pagesNow = () => { const t = board.temp(); if (t) return t.pages; return [...new Set(shown().filter((f) => !f.variant).map((f) => f.page))]; };
  app.board = Object.assign(board, {
    sizesList: sizesNow, pagesCount: () => pagesNow().length, sizesCount: () => sizesNow().length,
    pages: pagesNow, name: () => (board.temp() ? tempName : canvas.page()?.name || ""),
  });
  const canvas = createCanvas(board);
  app.canvas = Object.assign(canvas, { props, menu: null });
  const boards = () => app.state.boards || {};
  let tempName = "";
  /** a saved board of round 2 as the temporary board (tests, the hover check; `?board=<id>`): never written */
  function openBoard(id, { fit = true } = {}) {
    const b = boards()[id] || boards()[Object.keys(boards())[0]];
    app.boardId = boards()[id] ? id : Object.keys(boards())[0];
    const sizes = b.sizes === "all" || !b.sizes ? app.state.sizes : b.sizes;
    tempName = b.name || app.boardId;
    clearSelection();
    canvas.select([]);
    board.setBoard({ pages: (b.pages || [app.state.pages[0].path]).filter((p) => app.state.pages.some((x) => x.path === p)), sizes });
    if (fit) requestAnimationFrame(() => board.fit());
  }
  on("view", (v) => { $("#zoom-out").textContent = (v.k < 0.1 ? Math.round(v.k * 1000) / 10 : Math.round(v.k * 100)) + "%"; });

  // ── the dock and the panel ──
  const dock = createDock($("#dock-body"), board);
  registerDesign();                                                 // the Design tab (app/design.js), first on the right
  shell.right("inspect", { title: "Inspect", order: 20, mount: (el) => initPanel(el, dock.editors) });
  const params = new URLSearchParams(location.search);
  const wantBoard = params.get("board"), wantPage = params.get("canvas-page");
  if (wantBoard) openBoard(wantBoard);
  // `?canvas-page=<id>`: that canvas page, fitted (`site-kit studio canvas shot` takes its picture this way)
  else if (wantPage) await canvas.open(wantPage, { fit: true });
  else await canvas.open(store.get("canvas-page", sitePageId(app.state.pages[0]?.path || "")));

  // ── modes: E switches; held, it peeks at the other mode until let go ──
  function setMode(m, peek = false) {
    app.mode = m;
    document.body.classList.toggle("live", m === "live");
    document.querySelectorAll(".seg button").forEach((b) => b.setAttribute("aria-checked", b.dataset.mode === m));
    $("#peek").hidden = !peek;
    board.setHover(null, null);
    emit("mode", m);
  }
  document.querySelector(".seg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setMode(b.dataset.mode); });
  let eDown = 0, peeking = false, peekTimer = 0;

  // ── selection (app/selection.js): click selects, ⇧-click adds or takes away; the same elements in every frame ──
  function clearSelection() { sel.clear(); }
  on("selection", (s) => { board.select(s); if (s) board.reveal(); });
  on("pick", (p) => { if (!p) return sel.clear(); if (p.add) sel.toggle([p.frame, p.el]); else sel.set([[p.frame, p.el]]); });
  const relative = (fn) => { const s = sel.primary; if (!s) return false; const n = fn(s.el); if (!n || n.tagName === "HTML" || n.tagName === "HEAD") return false; sel.set([[s.frame, n]]); return true; };
  const visible = (n, step) => { while (n && (n.tagName === "SCRIPT" || n.tagName === "STYLE" || n.tagName === "TEMPLATE" || n.tagName === "LINK")) n = n[step]; return n; };
  // Esc: the parent (from <body>: nothing); ↵: the first child; ⇥ / ⇧⇥: the next / previous sibling
  shell.key("escape", () => { if (!sel.primary) return false; if (sel.primary.el.tagName === "BODY" || !relative((el) => el.parentElement)) sel.clear(); }, { help: "Select the parent (from the page: nothing)", frames: false });                     // live mode: Esc is the site's (its dialogs)
  shell.key("shift+enter", () => relative((el) => el.parentElement) || false, { help: "Select the parent" });
  shell.key("enter", () => relative((el) => visible(el.firstElementChild, "nextElementSibling")) || false, { help: "Select the first child" });
  shell.key("tab", () => relative((el) => visible(el.nextElementSibling, "nextElementSibling") || visible(el.parentElement?.firstElementChild, "nextElementSibling")) || false, { help: "Select the next sibling" });
  shell.key("shift+tab", () => relative((el) => { let n = el.previousElementSibling; while (n && /^(SCRIPT|STYLE|TEMPLATE|LINK)$/.test(n.tagName)) n = n.previousElementSibling; return n || el.parentElement?.lastElementChild; }) || false, { help: "Select the previous sibling" });
  on("select-parent", () => relative((el) => el.parentElement));
  // after an edit, or when the frame reloads, read the elements again (their sizes and rules may have changed)
  const refresh = () => sel.refresh(board);
  on("timing", () => setTimeout(refresh, 60));
  on("proto", () => setTimeout(refresh, 60));
  on("frame-live", (f) => { if (sel.items.some((i) => i.frame.id === f.id)) setTimeout(refresh, 100); });
  on("claude", () => openSend());
  on("snaps-off", ({ why, command } = {}) => toast("Sleeping frames show their size only: the server could not take pictures", { kind: "err", copy: command, detail: `${why || "No browser."}\n\nLive frames work as usual; Send to Claude and shoot need the same browser.` }));

  // ── undo, redo ──
  const drawHistory = () => {
    const h = app.state.history || {};
    $("#undo").disabled = !h.undo; $("#redo").disabled = !h.redo;
    $("#undo").title = h.undo ? `Undo «${h.undo}» (⌘Z)` : "Undo (⌘Z)"; $("#redo").title = h.redo ? `Redo «${h.redo}» (⇧⌘Z)` : "Redo (⇧⌘Z)";
  };
  on("history", drawHistory); drawHistory();
  // a step of the scale or the colours files goes through the dock (its previews and patches); a step of the prototype
  // is the server's journal, then the prototype read again
  async function undo(dir) {
    let h = app.state.history || {};
    // the page may not know of a step yet (an answer still on its way, an agent's change): ask the server first
    if (!h[dir]) { const r = await api("proto"); if (r && r.history) { h = app.state.history = r.history; emit("history"); } }
    if (!h[dir]) { toast(`Nothing to ${dir}`, { ms: 1400 }); return; }
    if (h[dir + "Tokens"]) return dock.editors[dir]();
    const r = await api(dir, {});
    if (r.history) app.state.history = r.history;
    emit("history");
    if (!r.ok) { toast(r.message || `Could not ${dir}`, { kind: "err" }); return; }
    await proto.load();
    if (r.note) toast(r.note, { ms: 4000 });
    toast(`${dir === "undo" ? "Undone" : "Redone"}: ${r.label}`, { ms: 1600 });
  }
  app.undo = undo;
  $("#undo").onclick = () => undo("undo");
  $("#redo").onclick = () => undo("redo");

  // ── the toolbar ──
  const dockEl = $("#dock");
  const setDock = (open) => { dockEl.classList.toggle("closed", !open); $("#dock-btn").setAttribute("aria-pressed", open); store.set("dock", open); if (open) setTimeout(() => dock.redraw({ refit: false }), 0); };
  setDock(store.get("dock", true));
  document.documentElement.style.setProperty("--dock-h", store.get("dock-h", 300) + "px");
  $("#dock-btn").onclick = () => setDock(dockEl.classList.contains("closed"));
  $("#claude-btn").onclick = () => openSend();
  $("#help-btn").onclick = () => help();
  // the dock's height: drag its top edge
  $("#dock-grip").addEventListener("pointerdown", (e) => {
    const y0 = e.clientY, h0 = dockEl.getBoundingClientRect().height;
    const move = (ev) => { const h = Math.max(180, Math.min(innerHeight - 200, h0 - (ev.clientY - y0))); document.documentElement.style.setProperty("--dock-h", h + "px"); };
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); store.set("dock-h", dockEl.getBoundingClientRect().height); };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  });

  // menus
  function menu(btn, el, build) {
    const open = () => {
      build(el);
      const r = btn.getBoundingClientRect();
      el.hidden = false;
      el.style.top = r.bottom + 6 + "px";
      el.style.left = Math.min(r.left, innerWidth - el.offsetWidth - 8) + "px";
      btn.setAttribute("aria-expanded", "true");
      setTimeout(() => (el.querySelector("button, input") || el).focus(), 0);
      const close = (e) => { if (e && el.contains(e.target)) return; el.hidden = true; btn.setAttribute("aria-expanded", "false"); removeEventListener("pointerdown", close, true); el.removeEventListener("keydown", esc_); };
      const esc_ = (e) => { if (e.key === "Escape") { close(); btn.focus(); } };
      addEventListener("pointerdown", close, true); el.addEventListener("keydown", esc_);
      el._close = close;
    };
    btn.onclick = () => (el.hidden ? open() : el._close?.());
    return open;
  }
  menu($("#zoom-btn"), $("#zoom-menu"), (el) => {
    const items = [["Zoom in", "⌘+", () => board.zoomBy(1.25)], ["Zoom out", "⌘−", () => board.zoomBy(0.8)], ["Zoom to fit", "⇧1", () => (board.mode() === "canvas" ? canvas.fitAll() : board.fit())], ["Zoom to the selection", "⇧2", () => board.zoomSelection()], null, ["50%", "", () => board.zoomTo(0.5)], ["100%", "⇧0", () => board.zoomTo(1)], ["200%", "", () => board.zoomTo(2)], ["400%", "", () => board.zoomTo(4)]];
    el.innerHTML = items.map((x, i) => (x ? `<button type="button" data-i="${i}">${x[0]}<span class="k">${x[1]}</span></button>` : "<hr>")).join("");
    el.querySelectorAll("button").forEach((b) => (b.onclick = () => { items[+b.dataset.i][2](); el._close(); }));
  });

  function help() {
    const modal = $("#modal");
    const keys = [["E · ⌥1 · ⌥2", "Switch edit ⇄ live; hold E to peek at the other mode · edit · live"], ["⌘\\", "Hide every panel, only the canvas (again: back)"], ["Space + drag", "Pan (also the middle button, or two fingers on a trackpad)"], ["Drag on the empty canvas", "Select the objects it touches (⇧ adds) · with ⌘: the elements inside frames"], ["Scroll", "Over a frame: scroll its page · elsewhere: pan"], ["⌘ + scroll / pinch", "Zoom about the pointer"], ["⇧1 · ⇧2 · ⇧0", "Zoom to fit · zoom to the selection · 100%"], ["⌘+ · ⌘−", "Zoom in · out"], ["Click (edit)", "Select an element; the same element is marked in every frame"], ["⇧-click", "Add an element to the selection, or take it away"], ["Esc · ↵ · ⇥ · ⇧⇥", "Select the parent · the first child · the next · the previous sibling"], ["⌘Z · ⇧⌘Z", "Undo · redo every change of the studio (the prototype, the scale, the colours)"], ["↑ ↓ on a chart handle", "Move a role's end along the ladder (⇧: three steps)"], ["S", "Show or hide the scale"], ["⇧C", "Send to Claude"], ["?", "This list"], ...shell.keys().filter(([c]) => !/^(escape|enter|shift\+enter|tab|shift\+tab)$/.test(c)).map(([c, h]) => [c.replace("mod+", "⌘").replace("alt+", "⌥").replace("shift+", "⇧").toUpperCase(), h])];
    modal.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-label="Shortcuts"><header><h2>Shortcuts</h2></header><div class="keys">${keys.map(([k, v]) => `<span><kbd>${esc(k)}</kbd></span><span>${esc(v)}</span>`).join("")}</div><footer><button type="button" class="btn primary" id="hk">Done</button></footer></div>`;
    modal.hidden = false;
    const close = () => { modal.hidden = true; modal.innerHTML = ""; removeEventListener("keydown", k, true); };
    const k = (e) => { if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); close(); } };
    addEventListener("keydown", k, true);
    modal.querySelector("#hk").onclick = close; modal.onpointerdown = (e) => { if (e.target === modal) close(); };
    modal.querySelector("#hk").focus();
  }

  // a top-bar button clicked with the mouse does not keep the keys (Space would press it again): they go back to the
  // board; one reached with the keyboard keeps them
  $(".top").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && e.detail > 0 && !b.closest("[role=dialog], .menu, .pop")) setTimeout(() => { if (document.activeElement === b) { b.blur(); $("#canvas").focus({ preventScroll: true }); } }, 0); });

  // ── the keys (also when they are pressed inside a frame: board.js passes them here) ──
  const typing = (e) => { const t = e.target; return t && t.nodeType === 1 && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName)) && t.type !== "checkbox" && t.type !== "range"; };
  app.keys = {
    down(e, fromFrame) {
      if (!$("#modal").hidden) return;
      if (!fromFrame && typing(e) && e.key !== "Escape") return;
      // a focused control of the studio (a tab, a button, a panel's field, a dialog) keeps its own keys: Enter and Space
      // press it, Tab and the arrows move through the panel; only the board's own letters and ⌘-keys go on
      if (!fromFrame && /^(Enter| |Tab|ArrowUp|ArrowDown|ArrowLeft|ArrowRight)$/.test(e.key) && !e.metaKey && !e.ctrlKey && e.target?.closest?.("button, a[href], [role=tab], summary, #left, #side, [role=dialog], .cpop")) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.code === "KeyE" && !mod && !e.altKey) {
        e.preventDefault();
        if (e.repeat || eDown) return;
        eDown = performance.now();
        peekTimer = setTimeout(() => { peeking = true; setMode(app.mode === "edit" ? "live" : "edit", true); }, 230);
        return;
      }
      if (e.code === "Space" && !mod) { if (fromFrame && app.mode === "live" && !board.isSpace()) { /* live: Space pans too */ } e.preventDefault(); if (!e.repeat) board.setSpace(true); return; }
      if (mod && e.code === "KeyZ") { e.preventDefault(); undo(e.shiftKey ? "redo" : "undo"); return; }
      if (mod && e.code === "KeyY") { e.preventDefault(); undo("redo"); return; }
      if (mod && (e.key === "\\" || e.code === "Backslash")) { e.preventDefault(); togglePanels(); return; }
      if (e.altKey && !mod && (e.code === "Digit1" || e.code === "Digit2")) { e.preventDefault(); setMode(e.code === "Digit1" ? "edit" : "live"); return; }
      if (shell.runKey(e, fromFrame)) return;                        // the parts' keys (shell.key)
      if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); board.zoomBy(1.25); return; }
      if (mod && e.key === "-") { e.preventDefault(); board.zoomBy(0.8); return; }
      if (mod && e.key === "0") { e.preventDefault(); board.zoomTo(1); return; }
      if (mod) return;
      if (e.shiftKey && e.code === "Digit1") { e.preventDefault(); if (board.mode() === "canvas") canvas.fitAll(); else board.fit(); return; }
      if (e.shiftKey && e.code === "Digit2") { e.preventDefault(); board.zoomSelection(); return; }
      if (e.shiftKey && e.code === "Digit0") { e.preventDefault(); board.zoomTo(1); return; }
      if (e.key === "Escape") return;
      if (fromFrame && app.mode === "live") return;                   // the site's own keys stay the site's
      if (e.key === "?") { e.preventDefault(); help(); return; }
      if (e.code === "KeyS" && !e.shiftKey) { e.preventDefault(); setDock(dockEl.classList.contains("closed")); return; }
      if (e.code === "KeyC" && e.shiftKey) { e.preventDefault(); openSend(); return; }
    },
    up(e) {
      if (e.code === "KeyE" && eDown) {
        clearTimeout(peekTimer);
        if (peeking) { peeking = false; setMode(app.mode === "edit" ? "live" : "edit"); }
        else setMode(app.mode === "edit" ? "live" : "edit");
        eDown = 0;
      }
      if (e.code === "Space") board.setSpace(false);
    },
    blur() { if (eDown) { clearTimeout(peekTimer); if (peeking) { peeking = false; setMode(app.mode === "edit" ? "live" : "edit"); } eDown = 0; } board.setSpace(false); },
  };
  addEventListener("keydown", (e) => app.keys.down(e, false));
  addEventListener("keyup", (e) => app.keys.up(e, false));
  addEventListener("blur", () => setTimeout(() => { if (!document.hasFocus()) app.keys.blur(); }, 0));

  // ── ⌘\: every panel hidden, only the canvas left (comment 42); again: back ──
  function togglePanels(v = !document.body.classList.contains("bare")) {
    if (v) closePopover(false);                                       // a list or colour open in a panel goes with the panels
    document.body.classList.toggle("bare", v);
    store.set("bare", v);
    requestAnimationFrame(() => board.apply());
    if (v) toast("Panels hidden: ⌘\\ brings them back", { ms: 1800 });
  }
  app.togglePanels = togglePanels;
  // `?bare`: only the canvas, for a picture (not kept: the studio opened plainly shows its panels as they were)
  if (params.has("bare")) { document.body.classList.add("bare"); requestAnimationFrame(() => board.apply()); }
  else if (store.get("bare", false)) togglePanels(true);
  document.documentElement.dataset.skReady = "1";                  // started: the canvas page open, the panels set

  // ── the server's news: a file changed by someone else, a build refused ──
  const es = new EventSource(app.route + "api/events");
  es.onmessage = async (m) => {
    const ev = JSON.parse(m.data);
    emit("server", ev);                                               // every part may follow the server's news
    if (ev.type === "proto") { emit("proto-gen", ev.gen); return; }
    if (ev.gen) { app.state.gen = Math.max(app.state.gen, ev.gen); emit("gen", app.state.gen); }
    if (ev.type === "external") {
      const s = await api("state");
      Object.assign(app.state, { scale: s.scale, colours: s.colours, history: s.history, boards: s.boards });
      emit("external"); emit("scale"); emit("colours"); emit("history");
      toast(`${ev.file} changed on disk: rebuilt in ${ev.ms} ms`);
    }
    if (ev.type === "refused" && /changed on disk/.test(ev.label || "")) toast(`${ev.label}: the tokens build refuses it`, { kind: "err", detail: ev.message });
  };
  es.onerror = () => { if (!start.lost) { start.lost = true; toast("Lost the dev server: is it still running?", { kind: "err" }); } };
  es.onopen = () => { if (start.lost) { start.lost = false; toast("Back on the dev server"); } };

  // ── the prototype: the pill counts what is changed but not in the code; its menu is the parts' (make it real) ──
  const drawProto = () => {
    // the ops and the kept options (an option alone must still have a way to be made real: real.js's menu)
    const n = proto.ops.length + (app.real?.state?.()?.kept || 0), b = $("#proto-btn");
    b.hidden = !n; $("#proto-n").textContent = `Prototype · ${n}`;
    b.title = `The prototype: ${n} change${n === 1 ? "" : "s"} made in the studio or by Claude, not yet in the code`;
  };
  proto.on(drawProto);
  $("#proto-btn").onclick = () => emit("proto-menu", $("#proto-btn"));
  await proto.load();
  drawProto();
  initComponents();                                                 // the components page: every component, live instances
  initComments();                                                   // comments on the canvas: the C tool, pins, the panel
  initDrafts();                                                     // Claude's drafts, options and new pages: rows of the board
  if (![...document.querySelectorAll("#left-body > .pane")].length) document.body.classList.add("no-left");
  on("left-added", () => document.body.classList.remove("no-left"));

  initTop({ dropdown });
  initMenus();
  initTools();
  initPages();
  emit("ready");
  window.__studio = { app, board, canvas, dock, openBoard, shell, sel, proto, qa: qaSurface(board, openBoard) };   // for tests and the curious
}

/** the surface the hover check and the tests use (CONTRACTS.md §14), so they do not depend on the page's markup */
function qaSurface(board, openBoard) {
  const frame = (f) => (typeof f === "string" ? board.byId(f) : f);
  return {
    show(page, w, h) {
      if (page === "/" || page === "home") page = "";                  // the home page however it is named
      board.setBoard({ pages: [page], sizes: [{ w, h }] });
      board.setScrubShown(false);
      const f = board.frames().find((x) => !x.hidden && x.kind !== "scrub");
      if (!f) throw new Error(`no page "${page}" in the studio (${app.state.pages.map((p) => p.path || "home").join(", ")})`);
      board.zoomToFrames([f], 24);
      return f.id;
    },
    hit: (f) => frame(f)?.hit || null,
    hoverBox: (f) => { const b = board.hoverBox(); return b && frame(f)?.hl.contains(b) ? b : null; },
    selected: () => sel.primary?.el || null,
    clear: () => { board.setHover(null, null); sel.clear(); },
    board: (id) => openBoard(id),
  };
}

start().catch((e) => { console.error(e); toast("The studio did not start", { kind: "err", detail: String(e.stack || e) }); });
