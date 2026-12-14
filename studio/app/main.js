// The studio's page: the board of live frames, the inspector, the scale dock, the modes and the keys.
import { app, api, on, emit, toast, store, esc } from "./state.js";
import { createBoard } from "./board.js";
import { createDock } from "./dock.js";
import { initPanel } from "./panel.js";
import { inspect } from "./inspect.js";
import { openSend } from "./claude.js";

const $ = (s) => document.querySelector(s);

async function start() {
  app.state = await api("state");
  if (!app.state || !app.state.scale) { document.body.innerHTML = `<p style="padding:24px">The studio could not read the site: ${esc(app.state?.error || "no answer")}</p>`; return; }
  app.state.snaps = true;
  $("#site").textContent = app.state.site;
  document.title = `${app.name} · ${app.state.site}`;

  // ── the board ──
  const board = createBoard($("#canvas"), $("#world"), $("#labels"));
  let current = { name: "", pages: [], sizes: [] };
  app.board = Object.assign(board, {
    sizesList: () => current.sizes, pagesCount: () => current.pages.length, sizesCount: () => current.sizes.length,
    pages: () => current.pages, name: () => current.name,
  });
  const boards = () => app.state.boards || {};
  function openBoard(id, { fit = true } = {}) {
    const b = boards()[id] || boards()[Object.keys(boards())[0]];
    app.boardId = boards()[id] ? id : Object.keys(boards())[0];
    store.set("board", app.boardId);
    const sizes = b.sizes === "all" || !b.sizes ? app.state.sizes : b.sizes;
    current = { name: b.name || app.boardId, pages: (b.pages || [app.state.pages[0].path]).filter((p) => app.state.pages.some((x) => x.path === p)), sizes };
    $("#board-name").textContent = current.name;
    $("#board-meta").textContent = `${current.pages.length} pages × ${current.sizes.length} screens`;
    clearSelection();
    board.setBoard(current);
    if (fit) requestAnimationFrame(() => { const v = store.get("view:" + app.boardId); if (v) { Object.assign(board.view, v); board.apply(); } else board.fit(); });
  }
  on("view", (v) => { $("#zoom-out").textContent = (v.k < 0.1 ? Math.round(v.k * 1000) / 10 : Math.round(v.k * 100)) + "%"; clearTimeout(saveView); saveView = setTimeout(() => store.set("view:" + app.boardId, { k: v.k, tx: v.tx, ty: v.ty }), 300); });
  let saveView = 0;

  // ── the dock and the panel ──
  const dock = createDock($("#dock-body"), board);
  initPanel($("#side"), dock.editors);
  openBoard(store.get("board", app.state.board || "default"));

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

  // ── selection ──
  function pick(frame, el) {
    if (!frame || !el) return clearSelection();
    let info;
    try { info = inspect(frame, el); } catch (e) { console.error(e); toast("Could not read that element", { kind: "err", detail: String(e.message) }); return; }
    app.selection = { page: frame.page, selector: info.selector, kind: info.kind, frameId: frame.id, info, el, frame };
    board.select({ page: frame.page, selector: info.selector, kind: info.kind, frameId: frame.id });
    board.reveal();
    emit("selection", app.selection);
  }
  function clearSelection() { app.selection = null; board.select(null); emit("selection", null); }
  on("pick", (p) => (p ? pick(p.frame, p.el) : clearSelection()));
  on("select-parent", () => { const s = app.selection; if (!s) return; const p = s.el.parentElement; if (p && p.tagName !== "HTML") pick(s.frame, p); });
  const selectChild = () => { const s = app.selection; if (!s) return; const c = s.el.firstElementChild; if (c) pick(s.frame, c); };
  // after an edit, or when the frame reloads, read the element again (its size and rules may have changed)
  const refresh = () => {
    const s = app.selection; if (!s) return;
    const f = board.byId(s.frameId); const doc = f && f.doc(); let el = null;
    try { el = doc && doc.querySelector(s.selector); } catch {}
    if (el) pick(f, el);
  };
  on("timing", () => setTimeout(refresh, 60));
  on("frame-live", (f) => { if (app.selection && f.id === app.selection.frameId) setTimeout(refresh, 100); });
  on("claude", () => openSend());
  on("snaps-off", ({ why, command } = {}) => toast("Sleeping frames show their size only: the server could not take pictures", { kind: "err", copy: command, detail: `${why || "No browser."}\n\nLive frames work as usual; Send to Claude and shoot need the same browser.` }));

  // ── undo, redo ──
  const drawHistory = () => {
    const h = app.state.history || {};
    $("#undo").disabled = !h.undo; $("#redo").disabled = !h.redo;
    $("#undo").title = h.undo ? `Undo «${h.undo}» (⌘Z)` : "Undo (⌘Z)"; $("#redo").title = h.redo ? `Redo «${h.redo}» (⇧⌘Z)` : "Redo (⇧⌘Z)";
  };
  on("history", drawHistory); drawHistory();
  $("#undo").onclick = () => dock.editors.undo();
  $("#redo").onclick = () => dock.editors.redo();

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
  const openBoards = menu($("#board-btn"), $("#board-menu"), (el) => {
    const bs = boards();
    el.innerHTML = `<h4>Boards</h4>` + Object.entries(bs).map(([id, b]) => `<button type="button" data-board="${esc(id)}"><span class="check">${id === app.boardId ? "✓" : ""}</span>${esc(b.name || id)}<span class="k">${(b.pages || []).length} × ${b.sizes === "all" || !b.sizes ? app.state.sizes.length : b.sizes.length}</span></button>`).join("")
      + `<hr><h4>This board's pages</h4>` + app.state.pages.map((p) => `<label><input type="checkbox" data-page="${esc(p.path)}"${current.pages.includes(p.path) ? " checked" : ""}> ${esc(p.title)}</label>`).join("")
      + `<hr><h4>Screens</h4>` + app.state.sizes.map((z, i) => `<label><input type="checkbox" data-size="${i}"${current.sizes.some((x) => x.w === z.w && x.h === z.h) ? " checked" : ""}> ${z.w} × ${z.h}</label>`).join("")
      + `<hr><div class="row"><input type="text" id="board-id" placeholder="name-of-board" value="${esc(app.boardId)}" aria-label="Save as (a file in ${esc(app.state.boardsDir || "design/boards")})"><button type="button" id="board-save">Save</button></div>`;
    el.querySelectorAll("[data-board]").forEach((b) => (b.onclick = () => { el._close(); openBoard(b.dataset.board); }));
    const apply = () => {
      const pages = [...el.querySelectorAll("[data-page]:checked")].map((x) => x.dataset.page);
      const sizes = [...el.querySelectorAll("[data-size]:checked")].map((x) => app.state.sizes[+x.dataset.size]);
      if (!pages.length || !sizes.length) return;
      current = { ...current, pages, sizes };
      $("#board-meta").textContent = `${pages.length} pages × ${sizes.length} screens · unsaved`;
      clearSelection(); board.setBoard(current); board.fit();
    };
    el.querySelectorAll("[data-page], [data-size]").forEach((x) => (x.onchange = apply));
    el.querySelector("#board-save").onclick = async () => {
      const id = el.querySelector("#board-id").value.trim().toLowerCase();
      const all = current.sizes.length === app.state.sizes.length;
      const res = await api("board", { id, board: { name: id === app.boardId ? current.name : id, pages: current.pages, sizes: all ? "all" : current.sizes } });
      if (!res.ok) return toast("The board was not saved", { kind: "err", detail: res.error });
      app.state.boards = res.boards; app.boardId = id; store.set("board", id);
      $("#board-meta").textContent = `${current.pages.length} pages × ${current.sizes.length} screens`;
      toast(`Board saved: ${app.state.boardsDir || "design/boards"}/${id}.json`); el._close();
    };
  });
  menu($("#zoom-btn"), $("#zoom-menu"), (el) => {
    const items = [["Zoom in", "⌘+", () => board.zoomBy(1.25)], ["Zoom out", "⌘−", () => board.zoomBy(0.8)], ["Fit the board", "⇧1", () => board.fit()], ["Zoom to the selection", "⇧2", () => board.zoomSelection()], null, ["50%", "", () => board.zoomTo(0.5)], ["100%", "⇧0", () => board.zoomTo(1)], ["200%", "", () => board.zoomTo(2)]];
    el.innerHTML = items.map((x, i) => (x ? `<button type="button" data-i="${i}">${x[0]}<span class="k">${x[1]}</span></button>` : "<hr>")).join("");
    el.querySelectorAll("button").forEach((b) => (b.onclick = () => { items[+b.dataset.i][2](); el._close(); }));
  });

  function help() {
    const modal = $("#modal");
    const keys = [["E", "Switch edit ⇄ live; hold to peek at the other mode"], ["Space + drag", "Pan (also the middle button, or a drag on the empty canvas)"], ["Scroll", "Over a frame: scroll its page · elsewhere: pan"], ["⌘ + scroll / pinch", "Zoom about the pointer"], ["⇧1 · ⇧2 · ⇧0", "Fit the board · zoom to the selection · 100%"], ["⌘+ · ⌘−", "Zoom in · out"], ["Click (edit)", "Select an element; the same element is marked in every frame"], ["⇧↵ · ↵", "Select the parent · the first child"], ["Esc", "Clear the selection, close a menu"], ["⌘Z · ⇧⌘Z", "Undo · redo the studio's own edits (scale and colours)"], ["↑ ↓ on a chart handle", "Move a role's end along the ladder (⇧: three steps)"], ["S", "Show or hide the scale"], ["B", "Boards"], ["C", "Send to Claude"], ["?", "This list"]];
    modal.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-label="Shortcuts"><header><h2>Shortcuts</h2></header><div class="keys">${keys.map(([k, v]) => `<span><kbd>${esc(k)}</kbd></span><span>${esc(v)}</span>`).join("")}</div><footer><button type="button" class="btn primary" id="hk">Done</button></footer></div>`;
    modal.hidden = false;
    const close = () => { modal.hidden = true; modal.innerHTML = ""; removeEventListener("keydown", k, true); };
    const k = (e) => { if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); close(); } };
    addEventListener("keydown", k, true);
    modal.querySelector("#hk").onclick = close; modal.onpointerdown = (e) => { if (e.target === modal) close(); };
    modal.querySelector("#hk").focus();
  }

  // ── the keys (also when they are pressed inside a frame: board.js passes them here) ──
  const typing = (e) => { const t = e.target; return t && t.nodeType === 1 && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName)) && t.type !== "checkbox" && t.type !== "range"; };
  app.keys = {
    down(e, fromFrame) {
      if (!$("#modal").hidden) return;
      if (!fromFrame && typing(e) && e.key !== "Escape") return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.code === "KeyE" && !mod && !e.altKey) {
        e.preventDefault();
        if (e.repeat || eDown) return;
        eDown = performance.now();
        peekTimer = setTimeout(() => { peeking = true; setMode(app.mode === "edit" ? "live" : "edit", true); }, 230);
        return;
      }
      if (e.code === "Space" && !mod) { if (fromFrame && app.mode === "live" && !board.isSpace()) { /* live: Space pans too */ } e.preventDefault(); if (!e.repeat) board.setSpace(true); return; }
      if (mod && e.code === "KeyZ") { e.preventDefault(); (e.shiftKey ? dock.editors.redo : dock.editors.undo)(); return; }
      if (mod && e.code === "KeyY") { e.preventDefault(); dock.editors.redo(); return; }
      if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); board.zoomBy(1.25); return; }
      if (mod && e.key === "-") { e.preventDefault(); board.zoomBy(0.8); return; }
      if (mod && e.key === "0") { e.preventDefault(); board.zoomTo(1); return; }
      if (mod) return;
      if (e.shiftKey && e.code === "Digit1") { e.preventDefault(); board.fit(); return; }
      if (e.shiftKey && e.code === "Digit2") { e.preventDefault(); board.zoomSelection(); return; }
      if (e.shiftKey && e.code === "Digit0") { e.preventDefault(); board.zoomTo(1); return; }
      if (e.key === "Escape") { if (app.selection) { e.preventDefault(); clearSelection(); } return; }
      if (fromFrame && app.mode === "live") return;                   // the site's own keys stay the site's
      if (e.key === "Enter" && app.selection) { e.preventDefault(); e.shiftKey ? emit("select-parent") : selectChild(); return; }
      if (e.key === "?") { e.preventDefault(); help(); return; }
      if (e.code === "KeyS" && !e.shiftKey) { e.preventDefault(); setDock(dockEl.classList.contains("closed")); return; }
      if (e.code === "KeyC" && !e.shiftKey) { e.preventDefault(); openSend(); return; }
      if (e.code === "KeyB" && !e.shiftKey) { e.preventDefault(); openBoards(); return; }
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

  // ── the server's news: a file changed by someone else, a build refused ──
  const es = new EventSource(app.route + "api/events");
  es.onmessage = async (m) => {
    const ev = JSON.parse(m.data);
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

  emit("ready");
  window.__studio = { app, board, dock, openBoard };                            // for tests and the curious
}

start().catch((e) => { console.error(e); toast("The studio did not start", { kind: "err", detail: String(e.stack || e) }); });
