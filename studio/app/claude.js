// «Send to Claude»: a note, the selection (page, selector, classes, tokens, rules, template) and pictures of the
// selected element in every frame of the board. It is a comment for Claude, pinned to the selected element (POST
// comments { request: true }), and the server writes the same request folder as before, which the comment names: an
// agent finds the comment (site-kit studio comments --open --claude), reads the request and answers in the thread.
import { app, api, esc, r1, toast } from "./state.js";

export function openSend() {
  const modal = document.getElementById("modal");
  const sel = app.selection?.info || null;
  const b = app.board;
  const frames = b.pagesCount() * b.sizesCount();
  modal.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="cl-h">
    <header><h2 id="cl-h">Send to Claude</h2><p class="sub">Leaves a comment for Claude${sel ? " on the selected element" : ""}, with a request in <code>${esc(app.state.requests || "design/requests")}/</code>: the selection and pictures from every frame of the board. Claude answers in the comment's thread.</p></header>
    <div class="body">
      <textarea id="cl-note" placeholder="What should change? (e.g. «The card titles feel too big on phones; bring them closer to the body text.»)" aria-label="Note"></textarea>
      <div class="summary">${sel ? `Selection: <code>${esc(sel.selector)}</code> on <b>${esc(pageTitle(sel.page))}</b> at ${sel.frame.w} × ${sel.frame.h}<br>${n(sel.tokens.filter((t) => t.kind !== "other").length, "token")} · ${n(sel.rules.filter((r) => r.active).length, "rule")} · ${n((sel.template || []).length, "template line")}`
        : "Nothing selected: the note goes with pictures of whole frames (select an element first to send it with the element)."}<br>Pictures: ${frames} frames of «${esc(b.name())}» (${b.pagesCount()} pages × ${b.sizesCount()} screens), taken by the server in a headless browser.</div>
    </div>
    <footer><span class="hint"><kbd>⌘</kbd><kbd>↵</kbd> to send · <kbd>Esc</kbd> to close</span><button type="button" class="btn" id="cl-cancel">Cancel</button><button type="button" class="btn primary" id="cl-send">Send</button></footer>
  </div>`;
  modal.hidden = false;
  const note = modal.querySelector("#cl-note"), send = modal.querySelector("#cl-send");
  const close = () => { modal.hidden = true; modal.innerHTML = ""; document.removeEventListener("keydown", onKey, true); };
  const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); go(); } };
  document.addEventListener("keydown", onKey, true);
  modal.querySelector("#cl-cancel").onclick = close;
  modal.addEventListener("pointerdown", (e) => { if (e.target === modal) close(); });
  setTimeout(() => note.focus(), 0);
  async function go() {
    if (!note.value.trim()) { note.focus(); note.placeholder = "A request needs a note."; return; }
    send.disabled = true; send.innerHTML = `<span class="spin"></span> Taking ${frames} pictures…`;
    const t0 = performance.now();
    const it = app.selection;
    const res = await api("comments", {
      request: true,
      note: note.value.trim(),
      by: "Tim",
      page: it?.anchor?.page ?? sel?.page ?? b.pages()[0] ?? "",
      anchor: it?.anchor || null,
      frame: sel?.frame || null,
      selection: sel ? {
        page: sel.page, selector: sel.selector, kind: sel.kind || null, tag: sel.tag, text: sel.text, classes: sel.classes, frame: sel.frame,
        tokens: sel.tokens.filter((t) => t.kind !== "other").map((t) => ({ css: t.css, kind: t.kind, role: t.role, colour: t.colour || null, via: t.via || null, prop: t.prop, now: t.now != null ? r1(t.now) : null, value: t.value || null, ends: t.role ? app.scale.roles.find((r) => r.name === t.role)?.px : null })),
        rules: sel.rules.filter((r) => r.active).map((r) => ({ selector: r.selector, at: r.at, file: r.file || null, line: r.line || null, decls: r.decls.filter((d) => !d.over).map((d) => `${d.p}: ${d.v}`) })),
        template: (sel.template || []).map((h) => ({ file: h.file, line: h.line, by: h.by, text: h.text })),
      } : null,
      board: { id: app.boardId, name: b.name(), pages: b.pages(), sizes: b.sizesList() },
    });
    if (!res.ok) { send.disabled = false; send.textContent = "Send"; toast("The request was not written", { kind: "err", detail: res.error || "" }); return; }
    close();
    app.comments?.load();
    const s = ((performance.now() - t0) / 1000).toFixed(1), rq = res.request || {};
    if (rq.failed && !rq.shots) toast(`Comment for Claude, without pictures: ${rq.dir}/`, { kind: "err", detail: `No frame could be pictured: ${rq.why || "the browser did not start"}. The note and the selection are in the request.${res.command ? `\n\n${res.command}` : ""}`, copy: res.command || "" });
    else toast(`Comment for Claude · request ${rq.dir}/ · ${rq.shots} pictures${rq.missing ? `, ${rq.missing} frames without the element` : ""}${rq.failed ? `, ${rq.failed} failed (${rq.why || "?"})` : ""} · ${s} s`, { ms: 9000 });
  }
  send.onclick = go;
}
const n = (k, word) => `${k} ${word}${k === 1 ? "" : "s"}`;
const pageTitle = (p) => (app.state.pages.find((x) => x.path === p) || {}).title || "/" + p;
