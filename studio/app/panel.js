// The inspector on the right: the selected element (its classes, the tokens it uses with their values at the frame's
// screen and at every screen of the board, the rules that style it with file and line, the template that writes it),
// and the board's numbers when nothing is selected. Token values are edited here and written back by the server.
// Round 2 adds where the element is written exactly (the source map's data-sk, opened in the editor), the data it is
// made from (data-sk-item), the prototype's changes on it (each with an × that takes it away) and how many elements
// are selected (the panel shows the primary).
import { app, api, esc, r1, on, emit } from "./state.js";
import { stepOn, snap } from "../scale/scale.js";
import { describe } from "../kit/anchor.js";
import { guardKeys } from "./design.js";
import { repeatText } from "./design-model.js";
import { openColour } from "./controls.js";
import { shell } from "./shell.js";

let side = null, current = null, editors = null;

export function initPanel(el, eds) {
  side = el; editors = eds;
  shell.sheet("panel.css"); shell.sheet("controls.css");
  // the panel's own keys (Tab between fields, Enter on a button) stay the panel's: the board's window keys would take them
  side.addEventListener("keydown", guardKeys);
  current = app.selection || null;                                   // mounted late (the tab shown first): what is selected now
  on("selection", (s) => { current = s; draw(); });
  on("scale", () => { if (current) drawTokens(); else draw(); });
  on("colours", () => { if (current) drawTokens(); });
  on("board-loaded", () => { if (!current) draw(); });
  on("timing", () => { if (!current) draw(); });
  on("board", () => { if (!current) draw(); });
  draw();
}

const openSrc = (file, line, col) => `${location.origin}/__open-in-editor?file=${encodeURIComponent(`${app.state.root || ""}${file}:${line || 1}${col ? ":" + col : ""}`)}`;
const srcLink = (file, line, col) => `<a class="src" href="#" data-file="${esc(file)}" data-line="${line || 1}"${col ? ` data-col="${col}"` : ""} title="Open in your editor">${esc(file.split("/").slice(-2).join("/"))}:${line || "?"}${col ? ":" + col : ""}</a>`;
/** a rule the prototype wrote for an element op ([data-sk-s~="o-…"]): an op, not the site's code */
const protoRule = (sel) => /^\[data-sk-(s|pv)~=/.test(sel || "");

function draw() {
  if (!side) return;
  if (!current) return drawBoard();
  const s = current.info;
  const n = (current.items || []).length;
  side.innerHTML = `
    <div class="sect">
      ${n > 1 ? `<div class="ix-multi">${n} elements selected · showing the primary</div>` : ""}
      <div class="sel-head">
        <div style="flex:1;min-width:0">
          <div class="sel-tag">&lt;${esc(s.tag)}${s.id ? `#${esc(s.id)}` : ""}&gt;${s.classes.length ? " ." + s.classes.map(esc).join(" .") : ""}</div>
          ${s.text ? `<div class="sel-text">${esc(s.text)}</div>` : ""}
          <div class="sel-where">${esc(pageTitle(s.page))} · ${s.frame.w} × ${s.frame.h} · ${r1(s.box.w)} × ${r1(s.box.h)}</div>
        </div>
        <button type="button" class="ibtn" data-act="parent" title="Select the parent (⇧↵)">↖</button>
        <button type="button" class="ibtn" data-act="clear" title="Clear the selection (Esc)">✕</button>
      </div>
    </div>
    ${source()}
    <div class="sect" id="p-ops"></div>
    <div class="sect" id="p-tokens"></div>
    <div class="sect" id="p-values">${valuesHTML(s)}</div>
    <div class="sect" id="p-rules"><h3>Rules <span class="n">${s.rules.length}</span></h3><p><span class="spin"></span></p></div>
    <div class="sect" id="p-tpl"><h3>Template</h3><p><span class="spin"></span></p></div>
    <div class="sect"><button type="button" class="btn-wide" data-act="claude">Send to Claude…</button></div>`;
  side.querySelector('[data-act="parent"]').onclick = () => emit("select-parent");
  side.querySelector('[data-act="clear"]').onclick = () => emit("pick", null);
  side.querySelector('[data-act="claude"]').onclick = () => emit("claude");
  side.querySelectorAll("#p-src a.src").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); fetch(openSrc(a.dataset.file, a.dataset.line, a.dataset.col)).catch(() => {}); }));
  drawOps();
  drawTokens();
  where(s);
}

/** where the element is written (the source map: data-sk = file:line:col, data-sk-k its key) and the data it is from */
function source() {
  const el = current.el;
  if (!el || !el.getAttribute) return "";
  const loc = el.getAttribute("data-sk"), key = el.getAttribute("data-sk-k");
  const about = current.about || describe(el);
  let html = "";
  if (loc) {
    const m = /^(.*):(\d+):(\d+)$/.exec(loc);
    html += `<div class="ix-src">${m ? srcLink(m[1], m[2], m[3]) : esc(loc)}<span class="note" style="margin:0">exact, from the source map</span></div>${key ? `<span class="ix-key" title="The key that keeps a change on this element when the template moves">${esc(key)}</span>` : ""}`;
  } else if (about.made) html += `<p>Made in the prototype (<code>${esc(el.closest("[data-sk-p]")?.getAttribute("data-sk-p") || "")}</code>): it is not in the code yet.</p>`;
  else html += `<p>Written by a script in the browser: no template writes it. Named by its place: <code>${esc(current.anchor?.path || s_(el))}</code></p>`;
  const host = el.closest && el.closest("[data-sk-item]");
  if (host) {
    const d = host === el ? about : describe(host);
    const ptr = host.getAttribute("data-sk-item");
    html += `<p class="note">${esc(repeatText(d.repeat, d.name, { inside: host !== el }))} <code>${esc(ptr.slice(ptr.indexOf("#")))}</code>. An edit on the board changes this one only.</p>`;
  }
  return `<div class="sect" id="p-src"><h3>Source</h3>${html}</div>`;
}
const s_ = (el) => el.tagName.toLowerCase();

/** the prototype's changes on this element, each with an × that takes it away (one undoable step) */
function drawOps() {
  const box = side && side.querySelector("#p-ops");
  if (!box || !current) return;
  const ops = current.anchor && app.proto ? app.proto.opsOn(current.anchor) : [];
  if (!ops.length) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = `<h3>Prototype <span class="n">${ops.length} change${ops.length > 1 ? "s" : ""} on this element</span></h3><ul class="ix-ops">${ops.map((o) => `<li><span class="lbl" title="${esc(o.label || o.id)}">${esc(o.label || o.kind)}</span><span class="by${o.by === "claude" ? " claude" : ""}">${esc(o.by || "studio")}</span><button type="button" class="ibtn" data-rm="${esc(o.id)}" aria-label="Take away: ${esc(o.label || o.id)}" title="Take this change away">✕</button></li>`).join("")}</ul>`;
  box.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = async () => {
    const op = ops.find((o) => o.id === b.dataset.rm);
    b.disabled = true;
    await app.proto.remove([b.dataset.rm], { label: `Take away «${op?.label || b.dataset.rm}»` });
  }));
}

function drawBoard() {
  const st = app.state, m = app.metrics, b = app.board;
  const live = b ? b.live().length : 0, all = b ? b.frames().filter((f) => !f.hidden).length : 0;
  side.innerHTML = `
    <div class="big">
      <h2>${esc(st.site)}</h2>
      <p class="note" style="margin:0">Nothing selected. ${app.mode === "edit" ? "Click an element in any frame." : "Live mode: the frames behave as the site. Press E to edit."}</p>
    </div>
    <div class="sect"><h3>Board</h3>
      <div class="stat"><span>Frames</span><b>${all}</b></div>
      <div class="stat"><span>Live now</span><b>${live}</b></div>
      <div class="stat"><span>Pages × screens</span><b>${b ? b.pagesCount() : 0} × ${b ? b.sizesCount() : 0}</b></div>
      ${m.boardLoad ? `<div class="stat"><span>Loaded in</span><b>${(m.boardLoad.ms / 1000).toFixed(2)} s · ${m.boardLoad.frames} frames</b></div>` : ""}
      ${m.lastEdit ? `<div class="stat"><span>Last edit</span><b>build ${m.lastEdit.build} ms · shown ${m.lastEdit.shown} ms · all frames ${(m.lastEdit.last / 1000).toFixed(1)} s</b></div>` : ""}
    </div>
    <div class="sect"><h3>Files</h3>
      <div class="stat"><span>Sizes</span><b class="mono">${esc(st.scaleFile)}</b></div>
      ${st.coloursFile ? `<div class="stat"><span>Colours</span><b class="mono">${esc(st.coloursFile)}</b></div>` : ""}
      <div class="stat"><span>Tokens build</span><b class="mono">${esc(st.tokens || "none")}</b></div>
    </div>
    <div class="sect"><h3>Keys</h3>
      <ul class="hint-list">
        <li><kbd>E</kbd> edit ⇄ live · hold to peek</li>
        <li><kbd>Space</kbd>+drag pan · <kbd>⌘</kbd>+scroll zoom</li>
        <li><kbd>⇧1</kbd> fit · <kbd>⇧2</kbd> selection · <kbd>⇧0</kbd> 100%</li>
        <li><kbd>⌘Z</kbd> undo · <kbd>⇧⌘Z</kbd> redo</li>
        <li><kbd>S</kbd> scale · <kbd>C</kbd> comment · <kbd>⇧C</kbd> send to Claude · <kbd>?</kbd> all keys</li>
      </ul>
    </div>`;
}
const pageTitle = (p) => (app.state.pages.find((x) => x.path === p) || {}).title || "/" + p;

function drawTokens() {
  const box = side && side.querySelector("#p-tokens");
  if (!box || !current) return;
  const s = current.info;
  // values are worked out again from the current scale (an edit elsewhere moves them)
  const toks = s.tokens.filter((t) => t.kind !== "other");
  const other = s.tokens.filter((t) => t.kind === "other");
  box.innerHTML = `<h3>Tokens <span class="n">${toks.length}</span><span class="r">at ${s.frame.w} × ${s.frame.h}</span></h3>` +
    (toks.length ? "" : `<p>No token of the scale or the colours.</p>`);
  for (const t of toks) box.appendChild(t.kind === "colour" ? colourTok(t) : roleTok(t, s));
  if (other.length) {
    const d = document.createElement("p"); d.className = "note";
    d.innerHTML = "Other custom properties: " + other.map((t) => `<code>${esc(t.css)}</code> = ${esc(t.computed)}`).join(" · ");
    box.appendChild(d);
  }
}

function roleTok(t, s) {
  const role = app.scale.roles.find((r) => r.name === t.role);
  const n = document.createElement("div"); n.className = "tok"; n.dataset.role = t.role;
  if (!role) { n.textContent = t.role; return n; }
  const now = app.scale.at(role, s.frame.w, s.frame.h);
  const sizes = app.board.sizesList();
  const range = app.scale.range;
  n.innerHTML = `<div class="tok__top"><span class="tok__name">${esc(t.via ? t.via + " → " : "")}${esc(t.css)}</span><span class="tok__now">${r1(now)}px</span></div>
    <div class="tok__role">${esc(role.name)}${role.kind === "size" ? " · a measure" : ""} · <span class="tok__prop">${esc(t.prop)}${t.from ? ` (inherited from <code>${esc(t.from)}</code>)` : ""}</span></div>
    <div class="ends">
      <label>${range.from} <input class="num" type="text" inputmode="numeric" value="${role.px[0]}" data-end="0" aria-label="${esc(role.name)} at ${range.from}"></label>
      <span style="color:var(--faint)">→</span>
      <label>${range.to} <input class="num" type="text" inputmode="numeric" value="${role.px[1]}" data-end="1" aria-label="${esc(role.name)} at ${range.to}"></label>
      <button type="button" class="ibtn" data-act="chart" title="Show on the chart">⌁</button>
    </div>
    <div class="spark" style="--n:${sizes.length}">${sizes.map((z) => `<span class="${z.w === s.frame.w && z.h === s.frame.h ? "on" : ""}" title="${z.w} × ${z.h}"><b>${r1(app.scale.at(role, z.w, z.h))}</b>${z.w}</span>`).join("")}</div>`;
  const ins = [...n.querySelectorAll("input")];
  const lad = app.scale.ladder;
  const commit = () => {
    const v = ins.map((i) => parseFloat(i.value));
    if (v.some((x) => !Number.isFinite(x) || x < 0)) { ins.forEach((i) => i.classList.toggle("bad", !Number.isFinite(parseFloat(i.value)))); return; }
    const eff = app.tokens ? app.tokens.scale() : app.state.scale;   // the site's files with the prototype's token ops, not the draft
    const was = (eff.type?.roles?.[role.name] || eff.space?.roles?.[role.name] || role).px;
    if (v[0] === was[0] && v[1] === was[1]) { editors.endPreviewSoon(); return; }
    editors.setRole(role.name, v, `${role.name}: ${was.join("–")} → ${v.join("–")} (panel)`);
  };
  ins.forEach((i) => {
    i.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); i.blur(); return; }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); ins.forEach((x, k) => { x.value = role.px[k]; }); editors.previewRole(role.name, role.px); i.blur(); return; }
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      const dir = e.key === "ArrowUp" ? 1 : -1, v = parseFloat(i.value) || 0;
      i.value = role.kind === "size" ? Math.max(0, v + dir * (e.shiftKey ? 8 : 1)) : (e.shiftKey ? stepOn(stepOn(stepOn(v, lad, dir), lad, dir), lad, dir) : stepOn(snap(v, lad) === v ? v : snap(v, lad), lad, dir));
      editors.previewRole(role.name, ins.map((x) => parseFloat(x.value)));
    });
    i.addEventListener("input", () => { i.classList.remove("bad"); const v = ins.map((x) => parseFloat(x.value)); if (v.every(Number.isFinite)) editors.previewRole(role.name, v); });
    // arrow keys set the value from script, which fires no «change»: leaving the field commits (a no-op if unchanged)
    i.addEventListener("blur", (e) => { if (ins.includes(e.relatedTarget)) return; commit(); });
  });
  n.querySelector('[data-act="chart"]').onclick = () => emit("focus-role", role.name);
  n.addEventListener("pointerenter", () => emit("hover-role", role.name));
  n.addEventListener("pointerleave", () => emit("hover-role", null));
  return n;
}

function colourTok(t) {
  const c = ((app.tokens ? app.tokens.colours() : app.state.colours) || []).find((x) => x.name === t.colour);
  const n = document.createElement("div"); n.className = "tok";
  if (!c) { n.textContent = t.colour; return n; }
  const hex6 = c.value.slice(0, 7), alpha = c.value.length > 7 ? c.value.slice(7) : "";
  n.innerHTML = `<div class="tok__top"><span class="sw" style="--c:${esc(c.value)}"></span><span class="tok__name">${esc(t.via ? t.via + " → " : "")}${esc(c.css || t.css)}</span><span class="tok__now mono">${esc(c.value)}</span></div>
    <div class="tok__role">colour <b>${esc(c.name)}</b> · <span class="tok__prop">${esc(t.prop)}${t.from ? ` (inherited from <code>${esc(t.from)}</code>)` : ""}</span></div>
    <div class="ends"><button type="button" class="sw sw-btn" style="--c:${esc(c.value)}" aria-label="Pick ${esc(c.name)}" title="Pick a colour"></button><input class="num hex" type="text" value="${esc(c.value)}" aria-label="${esc(c.name)} as hex" spellcheck="false">${alpha ? `<span class="note" style="margin:0">alpha ${Math.round(parseInt(alpha, 16) / 2.55)}% kept</span>` : ""}</div>`;
  const pick = n.querySelector(".sw-btn"), hex = n.querySelector(".hex");
  pick.addEventListener("click", () => openColour(pick, { value: hex6, title: c.name, onInput: (h) => { hex.value = h ? h.slice(0, 7) + alpha : c.value; editors.previewColour(c, hex.value); }, onPick: (h) => editors.setColour(c.name, h.slice(0, 7) + alpha) }));
  hex.addEventListener("input", () => { if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex.value)) { hex.classList.remove("bad"); editors.previewColour(c, hex.value); } });
  hex.addEventListener("keydown", (e) => { if (e.key === "Enter") hex.blur(); });
  hex.addEventListener("change", () => { if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex.value)) editors.setColour(c.name, hex.value.toLowerCase()); else hex.classList.add("bad"); });
  return n;
}

async function where(s) {
  const forThis = current;
  const [w, t] = await Promise.all([
    api("where", { rules: s.rules.filter((r) => !protoRule(r.selector)).map((r) => ({ selector: r.selector, at: r.at })) }),
    api("template", { classes: s.classes, id: s.id, context: s.context || [] }),
  ]);
  if (current !== forThis || !side) return;
  s.rules.filter((r) => !protoRule(r.selector)).forEach((r, i) => { const hit = (w.where || [])[i]?.[0]; if (hit) { r.file = hit.file; r.line = hit.line; r.exact = hit.exact; } });
  s.template = t.hits || [];
  const rb = side.querySelector("#p-rules");
  const own = s.rules.filter((r) => !r.inherited);
  const vb = side.querySelector("#p-values"); if (vb) { vb.innerHTML = valuesHTML(s); wireSrc(vb); }
  rb.innerHTML = `<h3>Rules <span class="n">${own.filter((r) => r.active).length} apply · ${own.length} match${s.rules.length > own.length ? ` · ${s.rules.length - own.length} inherited` : ""}</span></h3>` + s.rules.map((r) => `
    <div class="rule${r.active ? "" : " off"}${protoRule(r.selector) ? " proto" : ""}" title="${r.active ? "" : "does not apply at this size"}">
      ${r.at.length ? `<div class="rule__at">${esc(r.at.join(" "))}</div>` : ""}
      <div class="rule__sel">${esc(r.selector)}${r.pseudo ? ` <span class="note">(${esc(r.pseudo)})</span>` : ""}${r.inherited ? ` <span class="note">inherited</span>` : ""}</div>
      <div class="rule__src">${protoRule(r.selector) ? `<span class="note" style="margin:0">the prototype's change ${esc((/"(o-[^"]+)"/.exec(r.selector) || [])[1] || "")}: ${esc(app.proto?.ops.find((o) => r.selector.includes(o.id))?.label || "")}</span>` : r.file ? srcLink(r.file, r.line) + (r.exact ? "" : ' <span class="note">≈ found by a selector of the list</span>') : '<span class="note">source not found (written by a script, or reformatted by the build)</span>'}</div>
      <div class="rule__decl">${r.decls.map((d) => { const v = esc(d.v).replace(/var\((--[\w-]+)/g, 'var(<span class="t">$1</span>'); return `<div>${d.over ? "<s>" : ""}<span class="p">${esc(d.p)}</span>: <span class="v">${v}</span>${d.important ? " !important" : ""};${d.over ? "</s>" : ""}</div>`; }).join("")}</div>
    </div>`).join("");
  const tb = side.querySelector("#p-tpl");
  tb.innerHTML = `<h3>Template <span class="n">${s.template.length ? "found by " + esc(s.template[0].by) : ""}</span></h3>` + (s.template.length ? s.template.map((h) => `<div class="tpl">${srcLink(h.file, h.line)}<code>${esc(h.text)}</code></div>`).join("") : `<p>No template writes these classes${s.classes.length ? "" : " (the element has none)"}: it may come from a script.</p>`);
  side.querySelectorAll("#p-rules a.src, #p-tpl a.src").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); fetch(openSrc(a.dataset.file, a.dataset.line)).catch(() => {}); }));
  emit("selection-located", s);
}

export const panelSelection = () => current;

// ── where each value comes from (comment 41) ──
const LONG = { background: ["background-color", "background"], padding: /^padding/, margin: /^margin/, gap: /^(gap|row-gap|column-gap)$/, "font-family": ["font-family", "font"], "font-size": ["font-size", "font"], "line-height": ["line-height", "font"], "font-weight": ["font-weight", "font"] };
const declFor = (prop) => { const l = LONG[prop]; return l instanceof RegExp ? (p) => l.test(p) : Array.isArray(l) ? (p) => l.includes(p) : (p) => p === prop; };
/** the component a selector styles: a class of a known component (its block, an element of it or a modifier) */
function compOfSelector(sel) {
  const names = new Set((app.componentsData?.components?.() || []).filter((c) => !c.partOf).map((c) => c.name));
  for (const m of String(sel).matchAll(/\.([\w-]+)/g)) { const b = m[1].split("__")[0].split("--")[0]; if (names.has(b)) return b; }
  return null;
}
/**
 * where a computed value of the element comes from: { kind, label, detail, file?, line? }
 *   kind: "change" (this page's change, the prototype), "token" (a scale role or a colour), "custom" (a custom property
 *   of the site that is no token), "component" (a component's rule), "rule" (a rule of the page), "inherited", "default"
 */
export function valueSource(s, prop) {
  const match = declFor(prop);
  for (const r of s.rules) {
    if (!r.active || r.pseudo) continue;
    const d = r.decls.find((x) => match(x.p) && !x.over);
    if (!d) continue;
    const where = r.file ? { file: r.file, line: r.line } : {};
    if (protoRule(r.selector)) { const id = (/"(o-[^"]+)"/.exec(r.selector) || [])[1]; const op = app.proto?.ops.find((o) => o.id === id); return { kind: "change", label: "this page's change", detail: op?.label || id || "", decl: d }; }
    const v = /var\((--[\w-]+)/.exec(d.v);
    const tok = v && s.tokens.find((t) => t.css === v[1] && t.kind !== "other");
    const comp = compOfSelector(r.selector);
    const by = comp ? `component ${comp}` : r.inherited ? `inherited from ${r.selector}` : r.selector;
    if (tok) return { kind: "token", label: tok.kind === "colour" ? `colour ${tok.colour}` : `token ${tok.role}`, detail: by, decl: d, ...where };
    if (v) return { kind: "custom", label: `custom property ${v[1]}`, detail: by, decl: d, ...where };
    if (r.inherited) return { kind: "inherited", label: "inherited", detail: r.selector, decl: d, ...where };
    if (comp) return { kind: "component", label: `component ${comp}`, detail: r.selector, decl: d, ...where };
    return { kind: "rule", label: "a rule of the page", detail: r.selector, decl: d, ...where };
  }
  return { kind: "default", label: "the browser's default", detail: "" };
}
function valuesHTML(s) {
  const rows = Object.entries(s.style).filter(([, v]) => v && v !== "normal" && v !== "0px" && v !== "rgba(0, 0, 0, 0)");
  return `<h3>Values <span class="r">at ${s.frame.w} × ${s.frame.h}</span></h3>
    <div class="ix-vals">${rows.map(([k, v]) => { const src = valueSource(s, k); return `<div class="ix-val" data-prop="${esc(k)}" data-kind="${src.kind}"><span class="ix-vp">${esc(k)}</span><span class="ix-vv" title="${esc(v)}">${esc(v)}</span>
      <span class="ix-vs"><span class="ix-chip is-${src.kind}" title="${esc(src.detail)}">${esc(src.label)}</span>${src.file ? srcLink(src.file, src.line) : src.kind === "change" && src.detail ? `<span class="note" style="margin:0">${esc(src.detail)}</span>` : ""}</span></div>`; }).join("")}</div>`;
}
function wireSrc(box) { box.querySelectorAll("a.src").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); fetch(openSrc(a.dataset.file, a.dataset.line, a.dataset.col)).catch(() => {}); })); }
