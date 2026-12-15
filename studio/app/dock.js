// The scale, docked under the board: the «Across the range» chart of the kit (scale/chart.js) with every role as a
// line over the screen's width, its two ends draggable (they snap to the ladder), the range's bounds draggable
// sideways, the height range on a strip of its own, and the screen being previewed marked (drag it to scrub any
// screen: the «any screen» frames follow). Pairs that break their least ratio are flagged on the chart.
//
// An edit is previewed in every live frame at once (each frame gets the role's value at its own size as an inline
// custom property), and on release goes into the prototype as a token op (round 2: the site's scale.json and
// colors.json are not written until «make it real»). The server checks it with the site's own tokens build on a copy
// (a refusal comes back with the build's reason); the frames then take the prototype's token CSS from their applier
// and the preview is taken away. Measured and shown: the time from release until every frame shows the kept value.
//
// What the dock, the inspector and the tokens page show is the effective system: the site's files with the
// prototype's token ops laid over them (`app.tokens.scale()`, `app.tokens.colours()`; the site's own stay in
// app.state.scale and app.state.colours).
import { app, api, esc, r1, on, emit, toast, tip, store, clamp } from "./state.js";
import { zchart } from "../scale/chart.js";
import { scaleOf, rolesOf, relationsOf, problemsOf, snap, stepOn, cssVarOf, roleAt, vpOf } from "../scale/scale.js";

const PAL = ["#4cc3ff", "#ffb547", "#3ecf8e", "#ff7ab6", "#a78bfa", "#facc15", "#ff8a65", "#22d3ee", "#a3e635", "#fb923c", "#c084fc", "#2dd4bf", "#e879f9", "#93c5fd", "#fcd34d", "#86efac", "#f87171", "#60a5fa", "#fbbf24", "#34d399", "#f472b6", "#818cf8", "#4ade80", "#fda4af"];
const X0 = 240, X1 = 2600;
const TABS = [["type", "Type"], ["space", "Space"], ["size", "Measures"]];
const clone = (o) => JSON.parse(JSON.stringify(o));

/** the token parts of the prototype's ops, in order */
export const tokenParts = (ops) => (ops || []).filter((o) => o.kind === "style" && o.scope === "token" && o.token).map((o) => o.token);
/** where a role lives in a scale ({ group, name }), by its name or its custom property */
export function roleIn(sc, name) {
  for (const [g, v] of Object.entries(sc || {})) if (v && typeof v === "object" && v.roles && v.roles[name]) return { group: g, name };
  for (const [g, v] of Object.entries(sc || {})) if (v && typeof v === "object" && v.roles) for (const [n, r] of Object.entries(v.roles)) if ((r.css || "--" + n.replace(/\//g, "-")) === name) return { group: g, name: n };
  return null;
}
/** the site's scale with the prototype's token ops laid over it (the last op of a token wins) */
export function effectiveScale(site, ops) {
  const sc = clone(site);
  for (const t of tokenParts(ops)) {
    if (t.kind === "role") { const at = roleIn(sc, t.name); if (at && Array.isArray(t.px)) sc[at.group].roles[at.name].px = t.px.slice(); }
    else if (t.kind === "range" && sc.range) { if (t.from != null) sc.range.from = t.from; if (t.to != null) sc.range.to = t.to; if (t.height && sc.range.height) Object.assign(sc.range.height, t.height); }
  }
  return sc;
}
/** the site's colours ([{ name, value, css, … }]) with the prototype's colour ops laid over them */
export function effectiveColours(site, ops) {
  const by = new Map();
  for (const t of tokenParts(ops)) if (t.kind === "colour") by.set(t.name, t.value);
  return (site || []).map((c) => (by.has(c.name) ? { ...c, value: by.get(c.name), site: c.value } : c));
}
app.tokens = {
  scale: () => effectiveScale(app.state.scale, app.proto?.ops),
  colours: () => effectiveColours(app.state.colours, app.proto?.ops),
  parts: () => tokenParts(app.proto?.ops),
};

export function createDock(body, board) {
  let tab = store.get("dock-tab", "type");
  let draft = null;                    // the scale being edited (a copy of the server's), and its roles
  let chart = null, focusRole = null, pending = null, keyTimer = 0;
  const scrubFromStore = store.get("scrub", { w: 1200, h: 800 });
  const screen = { w: scrubFromStore.w, h: scrubFromStore.h };
  const status = { text: "", kind: "" };

  // ── the draft and what it means for each frame ──
  const eff = () => app.tokens.scale();
  const fresh = () => { draft = eff(); };
  const remake = () => { app.scale = scaleOf(eff(), { column: app.state.column || undefined }); };
  let dragging = false;
  const S = () => scaleOf(draft, { column: app.state.column || undefined });
  const roleIndex = () => new Map(rolesOf(app.state.scale).map((r, i) => [r.name, i]));
  const colourOf = (name) => PAL[(roleIndex().get(name) ?? 0) % PAL.length];
  const pathOf = (r) => [r.group, "roles", r.name, "px"];
  const changedVars = () => {
    const was = scaleOf(eff(), { column: app.state.column || undefined }), now = S();
    const rangeMoved = JSON.stringify(was.range) !== JSON.stringify(now.range);
    return now.roles.filter((r) => { const o = was.roles.find((x) => x.name === r.name); return rangeMoved || !o || o.px[0] !== r.px[0] || o.px[1] !== r.px[1]; });
  };
  let drafts = 0;                                                     // every change of the draft (keys, drags, the Tokens view's rows)
  function previewDraft() {
    drafts++;
    const s = S(), roles = changedVars();
    emit("dock-draft", draft);
    if (!roles.length) { board.endPreview(); return; }
    board.setPreview((f) => Object.fromEntries(roles.map((r) => [cssVarOf(r), r1(s.at(r, f.w, f.h) * 100) / 100 + "px"])));
  }

  // ── the head: tabs, the screen, the range ──
  body.innerHTML = `
    <div class="dk-head">
      <div class="dk-tabs" role="tablist" aria-label="Roles">${TABS.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === tab}">${l}</button>`).join("")}</div>
      <label class="dk-field" title="The screen previewed by the «any screen» frames (drag the white line on the chart)">Screen <input class="num" data-f="sw" type="text" inputmode="numeric"> × <input class="num" data-f="sh" type="text" inputmode="numeric"><span>counts as <b data-o="we"></b></span></label>
      <label class="dk-field" title="The range: the narrowest and the widest screen (drag the dashed lines)">Range <input class="num" data-f="w0" type="text" inputmode="numeric"> – <input class="num" data-f="w1" type="text" inputmode="numeric"></label>
      <label class="dk-field" title="A screen this short counts as the narrowest, this tall as the widest">Height <input class="num" data-f="h0" type="text" inputmode="numeric"> – <input class="num" data-f="h1" type="text" inputmode="numeric"></label>
      <label class="dk-field" title="Show the «any screen» frames on the board"><input type="checkbox" data-f="scrub" checked> Any-screen frames</label>
      <div class="dk-status" id="dk-status" aria-live="polite"></div>
    </div>
    <div class="dk-main">
      <div class="dk-chart" id="dk-chart"></div>
      <div class="dk-side">
        <h4>Height range</h4>
        <div class="hstrip" id="dk-h"></div>
        <h4>Pairs <span id="dk-min" style="text-transform:none;letter-spacing:0;font-weight:400"></span></h4>
        <ul class="pairs" id="dk-pairs"></ul>
        <h4>Ladder</h4>
        <p class="note" id="dk-ladder" style="margin:0"></p>
      </div>
    </div>`;
  const $ = (s) => body.querySelector(s);
  const field = (k) => body.querySelector(`[data-f="${k}"]`);
  body.querySelector(".dk-tabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; tab = b.dataset.tab; store.set("dock-tab", tab); body.querySelectorAll(".dk-tabs button").forEach((x) => x.setAttribute("aria-selected", x === b)); makeChart(); });
  const numIn = (k, fn) => { const i = field(k); i.addEventListener("keydown", (e) => { if (e.key === "Enter") i.blur(); if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); i.value = (parseFloat(i.value) || 0) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 50 : 10); fn(+i.value, true); } }); i.addEventListener("change", () => fn(parseFloat(i.value), false)); };
  numIn("sw", (v) => setScreen(v, screen.h));
  numIn("sh", (v) => setScreen(screen.w, v));
  const rangeIn = (k) => numIn(k, (v, key) => {
    if (!Number.isFinite(v)) return drawHead();
    const r = draft.range; const next = { from: r.from, to: r.to, height: r.height ? { ...r.height } : null };
    if (k === "w0") next.from = Math.round(v); if (k === "w1") next.to = Math.round(v);
    if (next.height && k === "h0") next.height.from = Math.round(v); if (next.height && k === "h1") next.height.to = Math.round(v);
    setRange(next, key ? "key" : "end");
  });
  ["w0", "w1", "h0", "h1"].forEach(rangeIn);
  field("scrub").checked = store.get("scrub-on", true);
  field("scrub").addEventListener("change", () => { store.set("scrub-on", field("scrub").checked); board.setScrubShown(field("scrub").checked); });

  function drawHead() {
    const r = draft.range, we = vpOf(r, screen.w, screen.h);
    field("sw").value = screen.w; field("sh").value = screen.h;
    body.querySelector('[data-o="we"]').textContent = r1(we) + (we < screen.w - 0.05 ? " (held by its height)" : "");
    field("w0").value = r.from; field("w1").value = r.to;
    const hasH = !!r.height;
    field("h0").disabled = field("h1").disabled = !hasH;
    field("h0").value = hasH ? r.height.from : ""; field("h1").value = hasH ? r.height.to : "";
    const lad = draft.ladder?.steps || [];
    $("#dk-ladder").textContent = lad.length ? "0, then steps " + lad.map(([s, to]) => `of ${s} up to ${to}`).join(", ") + ". Ends snap to it; measures move by 1 (⇧: 8)." : "No ladder: ends move freely.";
  }
  function drawStatus() {
    const probs = problemsOf(draft, S().roles);
    const m = app.metrics.lastEdit;
    $("#dk-status").innerHTML = (status.text ? `<span class="${status.kind}"${status.detail ? ` title="${esc(status.detail)}"` : ""}>${esc(status.text)}</span>` : m ? (m.proto ? `<span>Last edit: in the prototype, checked and on screen in ${m.shown} ms</span>` : `<span>Last edit: built in ${m.build} ms · on screen in ${m.shown} ms · built CSS in every frame by ${(m.last / 1000).toFixed(1)} s</span>`) : "<span>Drag an end of a line, a bound, or the white line (the screen)</span>")
      + (probs.length ? ` <span class="bad">· ${probs.length} problem${probs.length > 1 ? "s" : ""}</span>` : ` <span class="good">· rules hold</span>`);
  }
  function drawPairs() {
    const rels = relationsOf(draft, S().roles), rg = draft.range;
    $("#dk-min").textContent = rels.length ? `(×${rels[0].min} at least, at ${rg.from} and ${rg.to})` : "";
    $("#dk-pairs").innerHTML = rels.length ? rels.map((p) => `<li class="${p.ok ? "" : "bad"}" data-a="${esc(p.a)}" data-b="${esc(p.b)}"><span>${esc(p.a.replace(/^type\//, ""))} / ${esc(p.b.replace(/^type\//, ""))}</span><span class="k">${p.missing ? "missing" : `×${p.k[0].toFixed(3)} · ×${p.k[1].toFixed(3)}`}</span></li>`).join("") : `<li>The scale names no pairs.</li>`;
  }

  // ── the chart ──
  const rolesOfTab = () => S().roles.filter((r) => r.kind === tab);
  const seriesOf = () => {
    const s = S(), rels = relationsOf(draft, s.roles), bad = new Set(rels.filter((p) => !p.ok).flatMap((p) => [p.a, p.b]));
    return rolesOfTab().map((r) => ({ key: r.name, label: r.name.replace(/^(type|space)\//, "").replace(/^[a-z]+\//, (m) => m), color: colourOf(r.name), warn: bad.has(r.name),
      pts: Array.from({ length: (X1 - X0) / 10 + 1 }, (_, i) => { const x = X0 + i * 10; return [x, Math.round(roleAt({ ...r, by: "width" }, x, null, { range: s.range, column: s.column, roles: s.roles }) * 100) / 100]; }) }));
  };
  const handlesOf = () => rolesOfTab().flatMap((r) => [0, 1].map((i) => ({ id: `${r.name}|${i}`, key: r.name, end: i, x: i ? draft.range.to : draft.range.from, y: r.px[i], color: colourOf(r.name), title: `${r.name} at ${i ? draft.range.to : draft.range.from}: ${r.px[i]}` })));
  const flagsOf = () => {
    const s = S(), by = new Map(s.roles.map((r) => [r.name, r])), out = [];
    for (const p of relationsOf(draft, s.roles)) if (!p.missing && by.get(p.a).kind === tab) p.k.forEach((k, i) => { if (k < p.min - 1e-9) out.push({ x: i ? draft.range.to : draft.range.from, y0: by.get(p.a).px[i], y1: by.get(p.b).px[i], text: `${p.a} / ${p.b} at ${i ? draft.range.to : draft.range.from}: ×${k.toFixed(3)}, less than ×${p.min}` }); });
    return out;
  };
  const boundsOf = () => [{ key: "from", x: draft.range.from, label: "narrowest" }, { key: "to", x: draft.range.to, label: "widest" }];
  const ticks = () => [...new Set([...app.board.sizesList().map((z) => z.w), draft.range.from, draft.range.to])].sort((a, b) => a - b);
  function makeChart() {
    const host = $("#dk-chart");
    if (chart) chart._dispose();
    host.textContent = "";
    const ys = rolesOfTab().flatMap((r) => r.px);
    chart = zchart({
      id: "studio-" + tab, series: seriesOf(), log: tab !== "size", fill: true, xRange: [X0, X1], yRange: ys.length ? [Math.min(...ys) * 0.9, Math.max(...ys) * 1.1] : undefined,
      xNote: "Screen width (px)", xTip: "{x}px wide", ticks: ticks(), solid: [draft.range.from, draft.range.to], marker: screen.w, unit: "px",
      hint: "drag an end (↑↓ on the ladder) · a bound · the white line · ⌘-scroll to zoom",
      handles: handlesOf(), bounds: boundsOf(), flags: flagsOf(),
      env: { store, tip, css: (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim() },
      onHandle, onHandleKey, onBound, onMarker: (x, phase) => setScreen(clamp(x, 280, 2560), screen.h, phase),
      onFocus: (k) => emit("hover-role-chart", k),
    });
    host.appendChild(chart);
    drawHStrip();
  }
  function redraw({ refit = false } = {}) {
    if (!chart) return;
    chart._set({ series: seriesOf(), handles: handlesOf(), flags: flagsOf(), bounds: boundsOf(), ticks: ticks(), solid: [draft.range.from, draft.range.to], marker: screen.w, refit });
    drawHead(); drawPairs(); drawStatus(); drawHStrip();
  }

  function onHandle(h, y, phase) {
    const role = draft[roleGroup(h.key)].roles[h.key];
    if (phase === "start") { pending = { label: h.key, t: performance.now() }; dragging = true; return; }
    if (phase === "move") {
      const v = tab === "size" ? Math.max(0, Math.round(y)) : snap(Math.max(0, y), S().ladder);
      if (role.px[h.end] === v) return;
      role.px[h.end] = v;
      const t0 = performance.now();
      previewDraft(); redraw();
      app.metrics.preview = Math.round((performance.now() - t0) * 10) / 10;
      // move → the frames painted with the new value: the second animation frame comes after that paint
      requestAnimationFrame(() => requestAnimationFrame(() => { (app.metrics.previewPaints ||= []).push(Math.round(performance.now() - t0)); }));
      return;
    }
    if (phase === "end") { dragging = false; commitDraft(`${h.key}: ${ownPx(h.key)} → ${role.px.join("–")}`); }
    if (phase === "cancel") { dragging = false; fresh(); board.endPreview(); redraw(); }
  }
  // a label's «from» is the site's own value: a token set again replaces its op (store.mjs), so the record says
  // what the token is now against the site, never against the prototype's earlier value
  const ownPx = (name) => { const at = roleIn(app.state.scale, name); return at ? app.state.scale[at.group].roles[at.name].px.join("–") : "?"; };
  const ownRange = () => { const r = app.state.scale.range || {}; return `${r.from}–${r.to}${r.height ? `, height ${r.height.from}–${r.height.to}` : ""}`; };
  const roleGroup = (name) => roleIn(draft || app.state.scale, name)?.group || "space";
  function onHandleKey(h, dir, big) {
    const role = draft[roleGroup(h.key)].roles[h.key];
    let v = role.px[h.end];
    const lad = S().ladder;
    for (let i = 0; i < (big ? 3 : 1); i++) v = tab === "size" ? Math.max(0, v + dir * (big ? 8 : 1) / (big ? 3 : 1)) : stepOn(v, lad, dir);
    role.px[h.end] = Math.round(v);
    previewDraft(); redraw();
    clearTimeout(keyTimer);
    keyTimer = setTimeout(() => { keyTimer = 0; commitDraft(`${h.key}: ${ownPx(h.key)} → ${role.px.join("–")}`); }, 450);
  }
  function onBound(b, x, phase) {
    if (phase === "start") return;
    const r = draft.range;
    const next = { from: r.from, to: r.to, height: r.height ? { ...r.height } : null };
    const v = Math.round(x / 10) * 10;
    if (b.key === "from") next.from = clamp(v, 160, next.to - 100); else next.to = clamp(v, next.from + 100, 3840);
    setRange(next, phase);
  }
  function setRange(next, phase) {
    if (!(next.from < next.to) || (next.height && !(next.height.from < next.height.to))) { toast("The range's ends must be in order (narrowest < widest, shortest < tallest)", { kind: "err", ms: 3000 }); drawHead(); return; }
    draft.range.from = next.from; draft.range.to = next.to;
    if (next.height && draft.range.height) { draft.range.height.from = next.height.from; draft.range.height.to = next.height.to; }
    previewDraft(); redraw();
    if (phase === "end" || phase === "key") {
      clearTimeout(keyTimer);
      keyTimer = setTimeout(() => { keyTimer = 0; commitDraft(`range ${ownRange()} → ${next.from}–${next.to}${next.height ? `, height ${next.height.from}–${next.height.to}` : ""}`); }, phase === "key" ? 450 : 0);
    }
  }
  function setScreen(w, h, phase) {
    if (!Number.isFinite(w) || !Number.isFinite(h)) return drawHead();
    screen.w = Math.round(clamp(w, 280, 2560)); screen.h = Math.round(clamp(h, 320, 1440));
    store.set("scrub", screen);
    board.setScrub(screen.w, screen.h);
    if (chart) chart._set({ marker: screen.w });
    drawHead(); drawHStrip();
    emit("dock-screen", { ...screen });
  }

  // the height range: a strip of heights 200 … 1600 with the two ends and the screen's height
  function drawHStrip() {
    const host = $("#dk-h"), r = draft.range;
    if (!r.height) { host.innerHTML = `<p class="note">The scale does not follow the screen's height (no range.height).</p>`; return; }
    const W = 236, L = 10, R = W - 10, H0 = 200, H1 = 1600, X = (v) => L + (clamp(v, H0, H1) - H0) / (H1 - H0) * (R - L);
    const bar = (v, c, id, label) => `<g class="h-hd" data-h="${id}" tabindex="0" role="slider" aria-label="${label}" aria-valuenow="${v}"><line x1="${X(v)}" x2="${X(v)}" y1="14" y2="40" stroke="${c}" stroke-width="2"/><circle cx="${X(v)}" cy="27" r="6" fill="var(--panel)" stroke="${c}" stroke-width="2"/><text x="${X(v)}" y="10" fill="var(--muted)" text-anchor="middle">${v}</text></g>`;
    host.innerHTML = `<svg viewBox="0 0 ${W} 64" aria-label="Height range"><line x1="${L}" x2="${R}" y1="27" y2="27" stroke="var(--line-2)" stroke-width="2"/><line x1="${X(r.height.from)}" x2="${X(r.height.to)}" y1="27" y2="27" stroke="var(--accent)" stroke-width="3"/>
      <g class="h-sc" tabindex="0" role="slider" aria-label="The screen's height (the «any screen» frames)" aria-valuenow="${screen.h}"><line x1="${X(screen.h)}" x2="${X(screen.h)}" y1="18" y2="36" stroke="var(--fg)" stroke-width="1.5" stroke-dasharray="2 2"/><text x="${X(screen.h)}" y="56" fill="var(--fg)" text-anchor="middle">${screen.h}</text><rect x="${X(screen.h) - 6}" y="14" width="12" height="46" fill="transparent" style="cursor: ew-resize"/></g>
      ${bar(r.height.from, "var(--muted)", "from", "Shortest: counts as the narrowest")}${bar(r.height.to, "var(--muted)", "to", "Tallest: counts as the widest")}
      <text x="${L}" y="60" fill="var(--faint)">200</text><text x="${R}" y="60" fill="var(--faint)" text-anchor="end">1600</text></svg>
      <p class="note" style="margin:0">${r.height.from} tall counts as ${r.from} wide, ${r.height.to} tall as ${r.to}.</p>`;
  }
  // the strip is drawn anew on every change, so its pointer and keys are heard on its host, which stays
  {
    const host = $("#dk-h"), W = 236, L = 10, R = W - 10, H0 = 200, H1 = 1600;
    const toV = (e, step = 10) => { const b = host.querySelector("svg").getBoundingClientRect(); const x = (e.clientX - b.left) * (W / b.width); return Math.round((H0 + (clamp(x, L, R) - L) / (R - L) * (H1 - H0)) / step) * step; };
    let drag = null;
    const set = (id, v, phase) => { const nh = { ...draft.range.height }; nh[id] = id === "from" ? clamp(v, 200, nh.to - 40) : clamp(v, nh.from + 40, 1600); setRange({ from: draft.range.from, to: draft.range.to, height: nh }, phase); };
    // the ends of the range (written on release), and the screen's own height (the «any screen» frames, never written)
    host.addEventListener("pointerdown", (e) => { const g = e.target.closest(".h-hd, .h-sc"); if (!g) return; drag = g.classList.contains("h-sc") ? "screen" : g.dataset.h; host.setPointerCapture(e.pointerId); e.preventDefault(); });
    host.addEventListener("pointermove", (e) => { if (drag === "screen") setScreen(screen.w, toV(e, 1)); else if (drag) set(drag, toV(e), "move"); });
    const end = () => { if (drag === "screen") { drag = null; return; } if (drag) { const d = drag; drag = null; set(d, draft.range.height[d], "end"); } };
    host.addEventListener("pointerup", end); host.addEventListener("pointercancel", end);
    host.addEventListener("keydown", (e) => {
      if (e.target.closest(".h-sc") && ["ArrowLeft", "ArrowRight"].includes(e.key)) { e.preventDefault(); setScreen(screen.w, screen.h + (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 50 : 10)); setTimeout(() => host.querySelector(".h-sc")?.focus(), 0); return; }
      const g = e.target.closest(".h-hd"); if (!g || !["ArrowLeft", "ArrowRight"].includes(e.key)) return; e.preventDefault(); set(g.dataset.h, draft.range.height[g.dataset.h] + (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 50 : 10), "key"); setTimeout(() => host.querySelector(`[data-h="${g.dataset.h}"]`)?.focus(), 0); });
  }
  // ── writing: the token ops the draft holds against the effective scale, into the prototype ──
  function tokensOf() {
    const was = eff(), out = [];
    for (const [g, v] of Object.entries(draft)) if (v && typeof v === "object" && v.roles && was[g]?.roles) for (const [name, r] of Object.entries(v.roles)) {
      const o = was[g].roles[name];
      if (o && (o.px[0] !== r.px[0] || o.px[1] !== r.px[1])) out.push({ kind: "role", name, px: r.px.slice() });
    }
    const a = draft.range, b = was.range;
    if (a && b && (a.from !== b.from || a.to !== b.to || (a.height && b.height && (a.height.from !== b.height.from || a.height.to !== b.height.to)))) out.push({ kind: "range", from: a.from, to: a.to, ...(a.height ? { height: { from: a.height.from, to: a.height.to } } : {}) });
    return out;
  }
  async function commitDraft(label) {
    const tokens = tokensOf();
    if (!tokens.length) { board.endPreview(); return { ok: true, unchanged: true }; }
    return commitTokens(tokens, label);
  }
  /** token ops into the prototype: checked by the site's tokens build on a copy; kept → the frames take the prototype's
   *  token CSS from their applier, then the preview goes; refused → the build's reason, here and to whoever asked */
  /** a refused commit while a newer edit is in the draft: only the refused values go back (those not moved since) */
  function takeBack(tokens) {
    const e = eff();
    for (const t of tokens) {
      if (t.kind === "role") {
        const at = roleIn(draft, t.name), w = roleIn(e, t.name); if (!at || !w) continue;
        const r = draft[at.group].roles[at.name];
        if (r.px[0] === t.px[0] && r.px[1] === t.px[1]) r.px = e[w.group].roles[w.name].px.slice();
      } else if (t.kind === "range" && draft.range && e.range && draft.range.from === t.from && draft.range.to === t.to) {
        draft.range.from = e.range.from; draft.range.to = e.range.to;
        if (e.range.height && draft.range.height) Object.assign(draft.range.height, e.range.height);
      }
    }
  }
  async function commitTokens(tokens, label) {
    const t0 = performance.now(), at = drafts;
    // a newer edit begun while this one is checked (a key's timer, a drag, a row being typed) keeps its draft and preview
    const newer = () => dragging || !!keyTimer || drafts !== at;
    status.text = "Checking with the tokens build…"; status.kind = ""; status.detail = ""; drawStatus();
    const res = await app.proto.edit(tokens.map((token) => ({ kind: "style", scope: "token", token, label })), { label });
    if (!res.ok) {
      if (newer()) { takeBack(tokens); remake(); previewDraft(); redraw(); }
      else { fresh(); remake(); board.endPreview(); redraw({ refit: true }); }
      const msg = res.message || res.error || "";
      status.text = (res.refused ? "The tokens build refuses it: " : "Not kept: ") + (msg.split("\n").filter(Boolean).slice(-1)[0] || ""); status.kind = "bad"; status.detail = msg; drawStatus();
      emit("tokens-refused", { tokens, label, message: msg });
      emit("scale"); emit("colours");
      return res;
    }
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    if (!newer()) board.endPreview();
    const shown = Math.round(performance.now() - t0);
    const n = board.live().length;                                    // round 1's fields too (the inspector's «Last edit»)
    const t = { proto: true, label, shown, build: app.metrics.lastProto?.ms ?? shown, first: shown, last: shown, frames: n, missed: 0, how: "prototype" };
    app.metrics.lastEdit = t; (app.metrics.edits ||= []).push(t);
    status.text = ""; status.detail = "";
    if (newer()) { remake(); previewDraft(); redraw(); } else { fresh(); remake(); redraw({ refit: true }); }
    emit("scale"); emit("colours"); emit("timing", t);
    toast(`${label} · in the prototype · checked and on screen in ${shown} ms`);
    return res;
  }
  /** POST an edit, then follow the built CSS into every live frame and take the preview away; measures the repaint */
  async function send(path, body, vars, label) {
    const t0 = performance.now();
    const wasScale = app.state.scale, wasColours = app.state.colours;
    let probe = vars[0];
    const before = new Map(board.live().map((f) => [f, { probe, v: sheetVar(f, probe) }]));
    status.text = "Building…"; status.kind = ""; drawStatus();
    const res = await api(path, body);
    if (res.history) app.state.history = res.history;
    if (res.scale) app.state.scale = res.scale;
    if (res.colours) app.state.colours = res.colours;
    if (res.gen) app.state.gen = res.gen;
    if (!res.ok) {
      fresh(); board.endPreview(); redraw({ refit: true });
      status.text = "The tokens build refused it: " + (res.message || res.error || "").split("\n").slice(-1)[0]; status.kind = "bad"; drawStatus();
      toast(`The tokens build refused «${label}»; ${path === "colour" ? app.state.coloursFile : path === "scale" ? app.state.scaleFile : "every file"} is as it was`, { kind: "err", detail: res.message || res.error });
      emit("history"); emit("scale");
      return res;
    }
    fresh(); remake();
    emit("history"); emit(path === "colour" ? "colours" : "scale");
    if (res.unchanged) { board.endPreview(); status.text = ""; redraw(); return res; }
    // an undo or a redo has no preview yet: show its values in every frame at once, as a drag does
    if (path === "undo" || path === "redo") {
      const moved = movedVars(wasScale, app.state.scale, wasColours, app.state.colours);
      if (moved.length) {
        const s = S();
        board.setPreview((f) => Object.fromEntries(moved.map((m) => [m.css, m.role ? r1(s.at(m.role, f.w, f.h) * 100) / 100 + "px" : m.value])));
        if (moved[0].css !== probe) { probe = moved[0].css; for (const f of before.keys()) before.set(f, { probe, v: sheetVarBefore(f, probe, wasScale, wasColours) }); }
      }
    }
    // the build changed only values: set them in each frame's sheet (Vite does not send these frames the sheet)
    const decls = (res.patches || []).flatMap((p) => p.decls);
    const frames = [...before.keys()].filter((f) => f.state === "live");
    const left = new Set(frames), arrived = [];
    if (decls.length && !res.hmr) {
      for (const f of frames) {
        if (patchFrame(f, decls)) { board.clearPreview(f); left.delete(f); arrived.push(performance.now() - t0); }
        else reloadSheets(f);                                         // the server kept Vite's update from it: fetch the sheet anew
      }
    }
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const shown = Math.round(performance.now() - t0);                // every live frame shows the new values
    // otherwise follow the built CSS from Vite into each frame, and take the preview away frame by frame
    await new Promise((ok) => {
      const t1 = performance.now();
      const loop = () => {
        for (const f of [...left]) { if (f.state !== "live") { left.delete(f); continue; } const b = before.get(f), v = sheetVar(f, b.probe); if (v && v !== b.v) { board.clearPreview(f); left.delete(f); arrived.push(performance.now() - t0); } }
        if (!left.size || performance.now() - t1 > 8000) ok(); else requestAnimationFrame(loop);
      };
      loop();
    });
    board.endPreview();
    arrived.sort((a, b) => a - b);
    const t = { build: res.ms, shown, how: decls.length && !res.hmr ? "patched" : "vite", first: Math.round(arrived[0] || 0), last: Math.round(arrived[arrived.length - 1] || 0), frames: arrived.length, missed: left.size, label };
    app.metrics.lastEdit = t; (app.metrics.edits ||= []).push(t);
    status.text = ""; redraw({ refit: true });
    emit("timing", t);
    toast(`${label} · built in ${res.ms} ms · on screen in ${shown} ms · ${t.frames} frames on the built CSS by ${(t.last / 1000).toFixed(1)} s${t.missed ? ` (${t.missed} not yet)` : ""}`);
    pending = null;
    return res;
  }
  // what an undo or a redo moved: the roles whose ends or whose range changed, and the colours
  function movedVars(a, b, ca, cb) {
    const A = scaleOf(a, { column: app.state.column || undefined }), B = scaleOf(b, { column: app.state.column || undefined });
    const rangeMoved = JSON.stringify(A.range) !== JSON.stringify(B.range);
    const out = B.roles.filter((r) => { const o = A.roles.find((x) => x.name === r.name); return rangeMoved || !o || o.px[0] !== r.px[0] || o.px[1] !== r.px[1]; }).map((r) => ({ css: cssVarOf(r), role: r }));
    for (const c of cb || []) { const o = (ca || []).find((x) => x.name === c.name); if (o && o.value !== c.value) out.push({ css: c.css, value: c.value }); }
    return out;
  }
  const sheetVarBefore = (f, name) => sheetVar(f, name);
  /** a frame the patch missed: its same-origin stylesheets fetched again, as Vite's own update would */
  function reloadSheets(f) {
    const doc = f.doc(); if (!doc) return;
    for (const l of doc.querySelectorAll('link[rel="stylesheet"]')) {
      const u = new URL(l.href, doc.baseURI); if (u.origin !== location.origin) continue;
      u.searchParams.set("t", Date.now());
      const n = l.cloneNode(); n.href = u.href; n.addEventListener("load", () => l.remove()); n.addEventListener("error", () => l.remove()); l.after(n);
    }
  }
  /** set the declarations in the frame's stylesheets; false when a rule was not found (Vite's sheet is then awaited) */
  function patchFrame(f, decls) {
    const doc = f.doc(); if (!doc) return false;
    const norm = (x) => String(x).replace(/\s+/g, " ").trim();
    let found = 0;
    const want = decls.map((d) => ({ ...d, sel: norm(d.selector), at: d.at.map(norm), hit: false }));
    const walk = (rules, at) => {
      for (const r of rules) {
        if (r.selectorText != null && r.style) {
          const sel = norm(r.selectorText);
          for (const d of want) if (d.sel === sel && d.at.length === at.length && d.at.every((x, i) => x === at[i]) && r.style.getPropertyValue(d.prop) !== "") { r.style.setProperty(d.prop, d.value); if (!d.hit) { d.hit = true; found++; } }
        }
        if (r.cssRules && r.selectorText == null) {
          const head = r.conditionText != null ? `@${r.constructor.name.replace(/^CSS|Rule$/g, "").toLowerCase()} ${r.conditionText}` : r.media ? `@media ${r.media.mediaText}` : null;
          walk(r.cssRules, head ? [...at, norm(head)] : at);
        }
      }
    };
    for (const sh of doc.styleSheets) { let rules; try { rules = sh.cssRules; } catch { continue; } walk(rules, []); }
    return found === want.length;
  }
  // the value of a custom property in the frame's stylesheets (not the preview set on <html>)
  function sheetVar(f, name) {
    const doc = f.doc(); if (!doc || !name) return null;
    let v = null;
    for (const sh of doc.styleSheets) { let rules; try { rules = sh.cssRules; } catch { continue; } for (const r of rules) if (r.selectorText === ":root" && r.style) { const x = r.style.getPropertyValue(name); if (x) v = x.trim(); } }
    return v;
  }

  // ── what the panel uses ──
  let endTimer = 0;
  const editors = {
    previewRole(name, px) { const g = roleGroup(name); if (!draft[g].roles[name] || px.some((x) => !Number.isFinite(x))) return; draft[g].roles[name].px = px.slice(); previewDraft(); redraw(); clearTimeout(endTimer); },
    setRole(name, px, label) { const g = roleGroup(name); draft[g].roles[name].px = px.slice(); previewDraft(); redraw(); return commitDraft(label); },
    setRange(range, label) { draft.range.from = range.from; draft.range.to = range.to; if (range.height && draft.range.height) Object.assign(draft.range.height, range.height); previewDraft(); redraw(); return commitDraft(label); },
    endPreviewSoon() { clearTimeout(endTimer); endTimer = setTimeout(() => { if (!tokensOf().length) { board.endPreview(); } }, 300); },
    cancelDraft() { fresh(); board.endPreview(); redraw(); emit("dock-draft", draft); },
    previewColour(c, value) { board.setPreview(() => ({ [c.css]: value })); },
    previewColours(map) { const list = app.tokens.colours(); const vars = Object.fromEntries(Object.entries(map).map(([n, v]) => [list.find((c) => c.name === n)?.css || `--c-${n}`, v])); if (Object.keys(vars).length) board.setPreview(() => vars); else board.endPreview(); },
    setColour(name, value, label) { return commitTokens([{ kind: "colour", name, value: String(value).toLowerCase() }], label || `${name} → ${String(value).toLowerCase()}`); },
    undo: () => step("undo"), redo: () => step("redo"),
  };
  async function step(kind) {
    const label = app.state.history?.[kind];
    if (!label) { toast(`Nothing to ${kind}`, { ms: 1400 }); return; }
    const was = app.state.scale, wasColours = app.state.colours;
    // the vars that will move: compare after; follow the generic --vp-free probe (any role var in the frames)
    const res = await send(kind, {}, guessVars(kind), `${kind === "undo" ? "Undo" : "Redo"} ${label}`);
    if (res && res.ok === false) return;
    void was; void wasColours;
  }
  // an undo can move any role or colour: probe the first type role (every edit changes the generated sheet's text,
  // but only the rule that changed differs; probe each changed var instead when it is known)
  function guessVars(kind) {
    const h = app.state.history; if (!h) return [];
    const label = h[kind] || "";
    const m = label.match(/^([\w/-]+):/);
    const role = m && S().roles.find((r) => r.name === m[1]);
    if (role) return [cssVarOf(role)];
    const c = (app.state.colours || []).find((x) => label.startsWith(x.name + " "));
    if (c) return [c.css];
    return ["--vp"];
  }

  on("focus-role", (name) => { const r = S().roles.find((x) => x.name === name); if (!r) return; if (r.kind !== tab) { tab = r.kind; body.querySelectorAll(".dk-tabs button").forEach((x) => x.setAttribute("aria-selected", x.dataset.tab === tab)); makeChart(); } focusRole = name; setTimeout(() => chart && chart.querySelector(`.hd[data-k="${CSS.escape(name)}"]`)?.focus(), 30); });
  on("external", () => { fresh(); remake(); redraw({ refit: true }); });
  // the prototype changed (an edit here or elsewhere, an undo, an agent): the effective scale and colours follow
  let protoKey = JSON.stringify(app.tokens.parts());
  on("proto", () => {
    const k = JSON.stringify(app.tokens.parts());
    if (k === protoKey) return;
    protoKey = k; remake();
    if (!dragging && !keyTimer) { fresh(); redraw({ refit: true }); }
    emit("scale"); emit("colours");
  });
  on("scale-reset", () => { fresh(); redraw({ refit: true }); });

  fresh(); remake();
  drawHead();
  makeChart(); drawPairs(); drawStatus();
  board.setScrub(screen.w, screen.h);
  board.setScrubShown(field("scrub").checked);
  const dock = { editors, redraw, makeChart, screen, setScreen, draft: () => draft, body, status: () => ({ ...status }) };
  app.dock = dock;
  return dock;
}
