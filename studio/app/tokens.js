// The Tokens view (CONTRACTS.md §8): every token of the site's system, editable into the prototype. Type roles as
// specimens at a chosen screen (in the site's own faces and with a real element's text), the «Across the range» chart
// (the scale dock itself, moved here while the view shows), space roles drawn to scale, the colours as swatches in
// their groups with the contrast pairs the site's rules check (each pair's ratio, worked out as the tokens build does,
// red when it fails), the type pairs that keep their least ratio, and the ladder.
//
// One editing core: the dock's (app.dock.editors), so a drag on the chart, a key in a row here and the inspector all
// make the same token ops (app.proto.edit), preview the same way (each frame its own value at its own size), and are
// undone by the same ⌘Z. A refused edit stays in its row, with the build's own reason and the pair it breaks, until
// the next edit or Esc. Each token lists the rules that read it (GET tokens/uses); a click goes to the board and
// selects the elements those rules style, a hover marks them there.
import { app, api, on, emit, esc, r1, toast, store } from "./state.js";
import { shell } from "./shell.js";
import { scaleOf, relationsOf, ladderOf, stepOn, cssVarOf } from "../scale/scale.js";
import { ratio } from "../kit/contrast.js";
import { anchorOf } from "../kit/anchor.js";
import { pageOf } from "./selection.js";

shell.sheet("tokens.css");

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const STATES = /::?(before|after|marker|placeholder|selection|first-line|first-letter|backdrop|file-selector-button|-webkit-[\w-]+|-moz-[\w-]+)|:(hover|focus-visible|focus-within|focus|active|visited|target|open)\b/g;

let root = null, built = false;
const T = {
  screen: store.get("tokens-screen", null),
  info: null,                    // GET tokens/info: the pairs, the groups, what each colour is for
  colourDraft: new Map(),        // name → a value being picked (not kept yet)
  refusal: null,                 // { key: "role:type/h2" | "colour:ink-70", px | value, message }
  uses: new Map(),               // custom property → Promise<{ uses, through }>
  open: new Set(),               // the tokens whose uses are shown
  looks: new Map(),              // type role → { family, weight, transform, track, text } from a real element
  focus: null,                   // the colour whose pairs are picked out
};

// ── what is shown: the effective system (the site's files and the prototype), and the edits in progress ──
const scaleNow = () => (app.dock ? app.dock.draft() : app.tokens.scale());
const S = () => scaleOf(scaleNow(), { column: app.state.column || undefined });
const siteRole = (name) => { for (const g of Object.values(app.state.scale)) if (g && g.roles && g.roles[name]) return g.roles[name]; return null; };
function coloursNow() {
  const list = app.tokens.colours();
  return list.map((c) => {
    const draft = T.colourDraft.get(c.name);
    const tried = T.refusal?.key === "colour:" + c.name ? T.refusal.value : null;
    return { ...c, now: draft || tried || c.value, site: app.state.colours.find((x) => x.name === c.name)?.value ?? c.value };
  });
}
/** the roles as shown: a refused edit keeps its tried ends in its row */
function rolesNow() {
  const s = S();
  return s.roles.map((r) => (T.refusal?.key === "role:" + r.name ? { ...r, px: T.refusal.px, tried: true } : r));
}
const screenNow = () => T.screen || (() => { const z = app.state.sizes.find((x) => x.w === 1440) || app.state.sizes[app.state.sizes.length - 1] || { w: 1440, h: 900 }; return { w: z.w, h: z.h }; })();
const atScreen = (r) => S().at(r, screenNow().w, screenNow().h);

// ── the view ──
on("ready", () => shell.view("tokens", { title: "Tokens", order: 20, mount, show, hide }));

function mount(el) {
  root = el;
  el.classList.add("tk");
  el.innerHTML = `
    <header class="tk-top">
      <h1>Tokens</h1>
      <nav class="tk-nav" aria-label="Sections"><a href="#tk-type">Type</a><a href="#tk-space">Space</a><a href="#tk-colours">Colours</a><a href="#tk-ladder">Ladder</a></nav>
      <label class="tk-screen" title="The screen the specimens and the values are shown at (the chart's white line follows)">Screen <select id="tk-screen"></select><span id="tk-we"></span></label>
      <span class="tk-proto" id="tk-proto"></span>
    </header>
    <div class="tk-banner" id="tk-banner" role="alert" hidden></div>
    <section class="tk-sec" id="tk-type" aria-labelledby="tk-h-type">
      <h2 id="tk-h-type">Type <small>roles at the screen above; ↑↓ steps an end along the ladder (⇧: three), drag its label to scrub</small></h2>
      <div class="tk-chart" id="tk-chart"><p class="tk-note">The chart is the scale dock, shown here while this page is open.</p></div>
      <div class="tk-rows" id="tk-type-rows"></div>
      <h3>Pairs <small id="tk-rel-min"></small></h3>
      <ul class="tk-rel" id="tk-rel"></ul>
    </section>
    <section class="tk-sec" id="tk-space" aria-labelledby="tk-h-space">
      <h2 id="tk-h-space">Space <small>drawn to scale at the screen above</small></h2>
      <div class="tk-rows" id="tk-space-rows"></div>
      <h3>Measures <small id="tk-size-note"></small></h3>
      <div class="tk-rows" id="tk-size-rows"></div>
    </section>
    <section class="tk-sec" id="tk-colours" aria-labelledby="tk-h-colours">
      <h2 id="tk-h-colours">Colours <small>click a swatch to pick; the hex field takes #rrggbb or #rrggbbaa</small></h2>
      <div id="tk-groups"></div>
      <h3>Contrast <small>the pairs the site's rules check, worked out as its tokens build does</small></h3>
      <table class="tk-pairs" id="tk-pairs"><thead><tr><th></th><th>Text on ground</th><th>Ratio</th><th>Least</th><th></th></tr></thead><tbody></tbody></table>
    </section>
    <section class="tk-sec" id="tk-ladder" aria-labelledby="tk-h-ladder">
      <h2 id="tk-h-ladder">Ladder <small id="tk-ladder-note"></small></h2>
      <div class="tk-ladder" id="tk-ladder-chips"></div>
    </section>
    <iframe class="tk-probe" id="tk-probe" title="The site, for its faces" aria-hidden="true" tabindex="-1"></iframe>`;
  el.querySelector(".tk-nav").addEventListener("click", (e) => { const a = e.target.closest("a"); if (!a) return; e.preventDefault(); el.querySelector(a.getAttribute("href"))?.scrollIntoView({ block: "start", behavior: "smooth" }); });
  el.querySelector("#tk-screen").addEventListener("change", (e) => { const [w, h] = e.target.value.split("x").map(Number); setScreen({ w, h }, true); });
  // Esc puts a refused value back (in a field, the field's own Esc does)
  shell.key("escape", () => { if (!T.refusal) return false; T.refusal = null; app.dock.editors.cancelDraft(); update(); }, { view: "tokens", help: "Put a refused token value back" });
  wire();
  on("dock-draft", () => { if (visible()) update(); });
  on("dock-screen", (z) => { T.screen = { w: z.w, h: z.h }; store.set("tokens-screen", T.screen); if (visible()) update(); });
  on("scale", () => { if (visible()) update(); });
  on("proto", () => { if (!visible()) return; clearTimeout(mount.t); mount.t = setTimeout(loadInfo, 120); });
  on("tokens-refused", (r) => { if (visible() && !T.refusal) showBanner(r.label, r.message); });
  loadInfo();
  probe();
}
const visible = () => root && !root.hidden;
function show() {
  // the chart: the dock's own body, moved here while the view shows (one editor, one preview, one screen)
  const d = app.dock?.body, host = root.querySelector("#tk-chart");
  if (d && d.parentNode !== host) { host.textContent = ""; host.appendChild(d); requestAnimationFrame(() => app.dock.redraw({ refit: true })); }
  if (app.dock) { const z = screenNow(); app.dock.setScreen(z.w, z.h); }
  loadInfo();
}
function hide() {
  const d = app.dock?.body, home = document.getElementById("dock");
  if (d && home && d.parentNode !== home) { home.appendChild(d); requestAnimationFrame(() => app.dock.redraw({ refit: true })); }
  app.board?.hoverAnchors([]);
}
function setScreen(z, fromPicker) {
  T.screen = { w: z.w, h: z.h }; store.set("tokens-screen", T.screen);
  if (fromPicker && app.dock) app.dock.setScreen(z.w, z.h);
  update();
}

async function loadInfo() {
  const info = await api("tokens/info");
  if (!info || info.error) { if (!T.info) showBanner("The tokens", info?.error || "no answer from the server"); return; }
  T.info = info;
  if (!built) build(); else update();
}

// ── the rows: drawn once, filled by update() (so a focused field keeps its focus while a drag moves the values) ──
function build() {
  built = true;
  const s = S(), type = s.roles.filter((r) => r.kind === "type"), space = s.roles.filter((r) => r.kind === "space"), size = s.roles.filter((r) => r.kind === "size");
  root.querySelector("#tk-type-rows").innerHTML = type.map((r) => roleRow(r, "type")).join("");
  root.querySelector("#tk-space-rows").innerHTML = space.map((r) => roleRow(r, "space")).join("");
  root.querySelector("#tk-size-rows").innerHTML = size.map((r) => roleRow(r, "size")).join("") || `<p class="tk-note">No measures.</p>`;
  const groups = T.info.groups || [], list = coloursNow();
  root.querySelector("#tk-groups").innerHTML = groups.map((g) => `<div class="tk-group"><h4>${esc(g)}</h4><div class="tk-swatches">${list.filter((c) => (T.info.colours.find((x) => x.name === c.name)?.group || "colours") === g).map(swatch).join("")}</div></div>`).join("");
  update();
}
const roleRow = (r, kind) => `
  <div class="tk-row tk-row--${kind}" data-role="${esc(r.name)}" data-css="${esc(cssVarOf(r))}">
    <div class="tk-name"><b>${esc(r.name.replace(/^type\//, ""))}</b><code>${esc(cssVarOf(r))}</code><span class="tk-use">${esc(r.use || "")}</span></div>
    <div class="tk-show">${kind === "type" ? `<div class="tk-spec" data-o="spec"></div>` : `<div class="tk-bar"><i data-o="bar"></i><s data-o="lo"></s><s data-o="hi"></s></div>`}</div>
    <div class="tk-now"><b data-o="now"></b><span data-o="marks"></span></div>
    <div class="tk-ends">
      <label class="tk-end" data-end="0" title="At ${esc(String(app.state.scale.range?.from ?? 320))}: drag to scrub, ↑↓ on the ladder"><span>from</span><input class="num" data-end="0" inputmode="numeric" aria-label="${esc(r.name)} at the narrowest screen"></label>
      <label class="tk-end" data-end="1" title="At ${esc(String(app.state.scale.range?.to ?? 1440))}: drag to scrub, ↑↓ on the ladder"><span>to</span><input class="num" data-end="1" inputmode="numeric" aria-label="${esc(r.name)} at the widest screen"></label>
    </div>
    <button type="button" class="tk-uses-btn" data-uses="${esc(cssVarOf(r))}" aria-expanded="false">Uses</button>
    <div class="tk-refused" data-o="refused" role="alert" hidden></div>
    <div class="tk-uses" data-o="uses" hidden></div>
  </div>`;
const swatch = (c) => `
  <div class="tk-sw" data-colour="${esc(c.name)}" data-css="${esc(c.css)}">
    <label class="tk-chip" title="Pick ${esc(c.name)}"><i data-o="chip"></i><input type="color" data-o="pick" aria-label="Pick ${esc(c.name)}"></label>
    <div class="tk-sw-body">
      <div class="tk-sw-name"><b>${esc(c.name)}</b><code>${esc(c.css)}</code><span data-o="marks"></span></div>
      <input class="hex" data-o="hex" spellcheck="false" aria-label="${esc(c.name)} as hex">
      <button type="button" class="tk-uses-btn" data-uses="${esc(c.css)}" aria-expanded="false">Uses</button>
    </div>
    <div class="tk-refused" data-o="refused" role="alert" hidden></div>
    <div class="tk-uses" data-o="uses" hidden></div>
  </div>`;

function update() {
  if (!built || !root) return;
  const sc = scaleNow(), s = S(), z = screenNow(), lad = new Set(ladderOf(sc)), roles = rolesNow(), range = s.range;
  // the head
  const sel = root.querySelector("#tk-screen"), key = `${z.w}x${z.h}`;
  const opts = app.state.sizes.map((x) => [`${x.w}x${x.h}`, `${x.w} × ${x.h}`]);
  if (!opts.some(([k]) => k === key)) opts.push([key, `${z.w} × ${z.h} (the chart's)`]);
  sel.innerHTML = opts.map(([k, l]) => `<option value="${k}"${k === key ? " selected" : ""}>${l}</option>`).join("");
  const we = s.vp(z.w, z.h);
  root.querySelector("#tk-we").textContent = we < z.w - 0.05 ? `counts as ${r1(we)} (its height)` : "";
  const parts = app.tokens.parts();
  root.querySelector("#tk-proto").innerHTML = parts.length ? `<span class="dot"></span>${parts.length} token change${parts.length > 1 ? "s" : ""} in the prototype <button type="button" class="tk-link" id="tk-reset">Throw them away</button>` : `<span class="tk-faint">The tokens are the site's own</span>`;
  // roles
  for (const r of roles) {
    const row = root.querySelector(`.tk-row[data-role="${CSS.escape(r.name)}"]`); if (!row) continue;
    const v = s.at(r, z.w, z.h), site = siteRole(r.name)?.px, moved = site && (site[0] !== r.px[0] || site[1] !== r.px[1]);
    const off = r.kind !== "size" && lad.size > 1 ? r.px.map((x) => !lad.has(x)) : [false, false];
    row.querySelector('[data-o="now"]').textContent = `${r1(v)}px`;
    row.querySelector('[data-o="marks"]').innerHTML = (off.some(Boolean) ? `<span class="tk-off" title="${off.map((o, i) => (o ? `${r.px[i]} is off the ladder` : "")).filter(Boolean).join("; ")}">off the ladder</span>` : "")
      + (r.tried ? `<span class="tk-bad">refused</span>` : moved ? `<span class="tk-moved" title="The site's own: ${site.join(" → ")}">was ${site.join("–")}</span>` : "");
    row.classList.toggle("is-moved", !!moved); row.classList.toggle("is-tried", !!r.tried);
    row.querySelectorAll("input[data-end]").forEach((i) => { const k = +i.dataset.end; if (document.activeElement !== i) i.value = r.px[k]; i.classList.toggle("off", off[k]); });
    if (r.kind === "type") {
      const sp = row.querySelector('[data-o="spec"]'), look = T.looks.get(r.name) || {};
      sp.style.fontSize = v + "px";
      sp.style.fontFamily = look.family || "";
      sp.style.fontWeight = look.weight || "";
      sp.style.textTransform = look.transform || "";
      sp.style.letterSpacing = look.track || "";
      sp.textContent = look.text || sampleText();
      sp.title = look.from ? `${look.text} — from ${look.from}` : "";
    } else {
      const k = r.kind === "size" ? sizeScale() : 1;
      row.querySelector('[data-o="bar"]').style.width = v * k + "px";
      row.querySelector('[data-o="lo"]').style.left = Math.min(r.px[0], r.px[1]) * k + "px";
      row.querySelector('[data-o="hi"]').style.left = Math.max(r.px[0], r.px[1]) * k + "px";
    }
    refusedIn(row, "role:" + r.name);
  }
  root.querySelector("#tk-size-note").textContent = sizeScale() < 1 ? `drawn at 1:${r1(1 / sizeScale())}` : "drawn to scale";
  // the type pairs
  const rels = relationsOf(sc, roles);
  root.querySelector("#tk-rel-min").textContent = rels.length ? `each at least ×${rels[0].min} apart, at ${range.from} and ${range.to}` : "";
  root.querySelector("#tk-rel").innerHTML = rels.map((p) => `<li class="${p.ok ? "" : "bad"}"><span>${esc(p.a.replace(/^type\//, ""))} / ${esc(p.b.replace(/^type\//, ""))}</span><span class="k">${p.missing ? "missing" : `×${p.k[0].toFixed(3)} · ×${p.k[1].toFixed(3)}`}</span>${p.ok ? "" : `<span class="tk-bad">less than ×${p.min}</span>`}</li>`).join("") || `<li class="tk-faint">The scale names no pairs.</li>`;
  // colours
  const list = coloursNow(), byName = new Map(list.map((c) => [c.name, c]));
  for (const c of list) {
    const sw = root.querySelector(`.tk-sw[data-colour="${CSS.escape(c.name)}"]`); if (!sw) continue;
    sw.querySelector('[data-o="chip"]').style.background = c.now;
    const hex = sw.querySelector('[data-o="hex"]'); if (document.activeElement !== hex) hex.value = c.now;
    const pick = sw.querySelector('[data-o="pick"]'); if (document.activeElement !== pick) pick.value = c.now.slice(0, 7);
    const moved = c.site && c.site.toLowerCase() !== c.value.toLowerCase(), tried = T.refusal?.key === "colour:" + c.name;
    sw.querySelector('[data-o="marks"]').innerHTML = tried ? `<span class="tk-bad">refused</span>` : moved ? `<span class="tk-moved" title="The site's own: ${esc(c.site)}">was ${esc(c.site)}</span>` : "";
    sw.classList.toggle("is-moved", moved); sw.classList.toggle("is-focus", T.focus === c.name);
    refusedIn(sw, "colour:" + c.name);
  }
  // the contrast pairs, from the values shown (a colour being picked, a refused one in its swatch)
  const pairs = (T.info?.pairs || []).map((p) => {
    const f = byName.get(p.fg)?.now || p.fgValue, b = byName.get(p.bg)?.now || p.bgValue;
    const k = f && b ? ratio(f, b) : NaN;
    return { ...p, f, b, k, ok: k >= p.min };
  });
  root.querySelector("#tk-pairs tbody").innerHTML = pairs.map((p) => `<tr class="${p.ok ? "" : "bad"}${T.focus && (p.fg === T.focus || p.bg === T.focus) ? " hot" : ""}" data-fg="${esc(p.fg)}" data-bg="${esc(p.bg)}">
      <td><span class="tk-aa" style="background:${esc(p.b || "transparent")};color:${esc(p.f || "inherit")}">Aa</span></td>
      <td><b>${esc(p.fg)}</b> on <b>${esc(p.bg)}</b></td>
      <td class="num">${Number.isFinite(p.k) ? (Math.round(p.k * 100) / 100).toFixed(2) + ":1" : "—"}</td>
      <td class="num">≥ ${esc(String(p.min))}</td>
      <td>${p.ok ? `<span class="tk-good">passes</span>` : `<span class="tk-bad">fails</span>`}</td></tr>`).join("") || `<tr><td colspan="5" class="tk-faint">The colours file names no contrast pairs.</td></tr>`;
  // the ladder
  const ladder = ladderOf(sc), used = new Map();
  for (const r of s.roles) if (r.kind !== "size") for (const v of r.px) used.set(v, (used.get(v) || 0) + 1);
  root.querySelector("#tk-ladder-note").textContent = (sc.ladder?.steps || []).length ? "0, then steps " + sc.ladder.steps.map(([st, to]) => `of ${st} up to ${to}`).join(", ") + ". Every end of a type or space role sits on it." : "No ladder: ends move freely.";
  root.querySelector("#tk-ladder-chips").innerHTML = ladder.map((v) => `<span class="${used.has(v) ? "used" : ""}" title="${used.has(v) ? `${used.get(v)} end${used.get(v) > 1 ? "s" : ""} of roles` : "no role ends here"}">${v}</span>`).join("");
  if (!T.refusal) hideBanner();
}
function refusedIn(el, key) {
  const box = el.querySelector('[data-o="refused"]');
  if (T.refusal?.key === key) { box.hidden = false; box.innerHTML = `<b>The site's tokens build refuses it</b>, so it is not in the prototype:<pre>${esc(T.refusal.message)}</pre><button type="button" class="tk-link" data-dismiss="1">Put it back (Esc)</button>`; }
  else { box.hidden = true; box.textContent = ""; }
}
let sizeK = null;
function sizeScale() {
  // measures (columns, a hero's height) drawn so the widest fits the row's drawing cell
  const cell = root.querySelector(".tk-row--size .tk-show"), w = cell ? cell.clientWidth - 8 : 600;
  const max = Math.max(1, ...S().roles.filter((r) => r.kind === "size").flatMap((r) => r.px));
  sizeK = Math.min(1, w / max);
  return sizeK;
}
const sampleText = () => (T.lang || "").startsWith("ru") ? "Съешь же ещё этих мягких булок" : "The quick brown fox jumps";

// ── editing ──
function wire() {
  const rowOf = (el) => el.closest(".tk-row"), swOf = (el) => el.closest(".tk-sw");
  const roleOf = (row) => S().roles.find((r) => r.name === row.dataset.role);
  const pxOf = (row) => [...row.querySelectorAll("input[data-end]")].map((i) => parseFloat(i.value));
  const step = (r, v, dir, big) => { const lad = S().ladder; for (let i = 0; i < (big ? 3 : 1); i++) v = r.kind === "size" ? Math.max(0, v + dir * (big ? 8 : 1) / (big ? 3 : 1)) : stepOn(v, lad, dir); return Math.round(v * 100) / 100; };
  const keptPx = (name) => { const sc = app.tokens.scale(); for (const g of Object.values(sc)) if (g && g.roles && g.roles[name]) return g.roles[name].px.slice(); return [NaN, NaN]; };
  const preview = (row, px) => { if (px.every(Number.isFinite)) app.dock.editors.previewRole(row.dataset.role, px); };
  const commitRole = async (row, px) => {
    const r = roleOf(row); if (!r || !px.every(Number.isFinite)) return;
    const was = app.tokens.scale(); const now = (Object.values(was).find((g) => g?.roles?.[r.name]) || {}).roles?.[r.name]?.px;
    if (now && now[0] === px[0] && now[1] === px[1]) { if (T.refusal?.key === "role:" + r.name) T.refusal = null; app.dock.editors.cancelDraft(); update(); return; }
    if (T.refusal?.key === "role:" + r.name && T.refusal.px[0] === px[0] && T.refusal.px[1] === px[1]) return;   // already refused: the same answer
    T.refusal = null; hideBanner();
    const label = `${r.name}: ${now ? now.join("–") : "?"} → ${px.join("–")}`;
    const res = await app.dock.editors.setRole(r.name, px, label);
    if (res && res.ok === false) { T.refusal = { key: "role:" + r.name, px, message: res.message || res.error || "" }; showBanner(label, T.refusal.message); }
    update();
  };
  const commitColour = async (sw, value) => {
    const name = sw.dataset.colour;
    T.colourDraft.delete(name);
    const c = app.tokens.colours().find((x) => x.name === name);
    if (!HEX.test(value)) { sw.querySelector('[data-o="hex"]').classList.add("bad"); return; }
    value = value.toLowerCase();
    if (c && c.value.toLowerCase() === value) { if (T.refusal?.key === "colour:" + name) T.refusal = null; app.dock.editors.previewColours(Object.fromEntries(T.colourDraft)); update(); return; }
    if (T.refusal?.key === "colour:" + name && T.refusal.value === value) return;
    T.refusal = null; hideBanner();
    const label = `${name}: ${c?.value || "?"} → ${value}`;
    const res = await app.dock.editors.setColour(name, value, label);
    if (res && res.ok === false) { T.refusal = { key: "colour:" + name, value, message: res.message || res.error || "" }; showBanner(label, T.refusal.message); }
    app.dock.editors.previewColours(Object.fromEntries(T.colourDraft));
    update();
  };

  root.addEventListener("keydown", (e) => {
    const i = e.target.closest("input.num[data-end]");
    if (i) {
      const row = rowOf(i), r = roleOf(row);
      if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); i.value = step(r, parseFloat(i.value) || 0, e.key === "ArrowUp" ? 1 : -1, e.shiftKey); preview(row, pxOf(row)); clearTimeout(i._t); i._t = setTimeout(() => commitRole(row, pxOf(row)), 500); }
      else if (e.key === "Enter") { e.preventDefault(); i.blur(); if (document.activeElement === i) { clearTimeout(i._t); commitRole(row, pxOf(row)); } }   // blur commits (change)
      else if (e.key === "Escape") {
        // back to the kept values; the blur's change then finds nothing to commit
        e.preventDefault(); e.stopPropagation(); clearTimeout(i._t); T.refusal = null; app.dock.editors.cancelDraft();
        const kept = keptPx(r.name); row.querySelectorAll("input[data-end]").forEach((x) => { x.value = kept[+x.dataset.end]; x.classList.remove("bad"); });
        i.blur(); update();
      }
      return;
    }
    const h = e.target.closest('input[data-o="hex"]');
    if (h) {
      if (e.key === "Enter") { e.preventDefault(); h.blur(); }   // blur commits (change)
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); const sw = swOf(h); T.colourDraft.delete(sw.dataset.colour); T.refusal = null; app.dock.editors.previewColours(Object.fromEntries(T.colourDraft)); h.value = app.tokens.colours().find((c) => c.name === sw.dataset.colour)?.value || ""; h.classList.remove("bad"); h.blur(); update(); }
    }
  });
  root.addEventListener("input", (e) => {
    const i = e.target.closest("input.num[data-end]");
    if (i) { i.classList.remove("bad"); preview(rowOf(i), pxOf(rowOf(i))); return; }
    const h = e.target.closest('input[data-o="hex"]'), p = e.target.closest('input[data-o="pick"]');
    if (h || p) {
      const sw = swOf(e.target), name = sw.dataset.colour, c = coloursNow().find((x) => x.name === name);
      // the picker has no alpha: a colour with alpha keeps it
      const v = h ? h.value.trim() : p.value + (c.now.length === 9 ? c.now.slice(7) : "");
      if (!HEX.test(v)) { if (h) h.classList.add("bad"); return; }
      if (h) h.classList.remove("bad");
      T.colourDraft.set(name, v.toLowerCase()); T.focus = name;
      app.dock.editors.previewColours(Object.fromEntries(T.colourDraft));
      update();
    }
  });
  root.addEventListener("change", (e) => {
    const i = e.target.closest("input.num[data-end]");
    if (i) { clearTimeout(i._t); const v = parseFloat(i.value); if (!Number.isFinite(v)) { i.classList.add("bad"); return; } commitRole(rowOf(i), pxOf(rowOf(i))); return; }
    const h = e.target.closest('input[data-o="hex"]'), p = e.target.closest('input[data-o="pick"]');
    if (h || p) { const sw = swOf(e.target); const v = T.colourDraft.get(sw.dataset.colour) || (h ? h.value.trim() : null); if (v) commitColour(sw, v); }
  });
  root.addEventListener("focusin", (e) => { const sw = e.target.closest(".tk-sw"); if (sw && T.focus !== sw.dataset.colour) { T.focus = sw.dataset.colour; update(); } });
  root.addEventListener("click", async (e) => {
    if (e.target.closest("#tk-reset")) { const ids = app.proto.ops.filter((o) => o.kind === "style" && o.scope === "token").map((o) => o.id); if (ids.length) await app.proto.remove(ids, { label: "Throw the token changes away" }); return; }
    if (e.target.closest("[data-dismiss]")) { T.refusal = null; app.dock.editors.cancelDraft(); update(); return; }
    const b = e.target.closest(".tk-uses-btn"); if (b) return toggleUses(b);
    const u = e.target.closest("[data-use]"); if (u) return jump(useOf(u));
  });
  // scrubbing: drag an end's label sideways, one ladder step every 6 px
  root.addEventListener("pointerdown", (e) => {
    const lab = e.target.closest(".tk-end > span"); if (!lab) return;
    const row = rowOf(lab), r = roleOf(row), k = +lab.parentNode.dataset.end, input = lab.parentNode.querySelector("input");
    const x0 = e.clientX, v0 = parseFloat(input.value) || 0;
    lab.setPointerCapture(e.pointerId); e.preventDefault();
    let last = v0;
    const move = (ev) => {
      const n = Math.round((ev.clientX - x0) / 6);
      let v = v0; for (let s = 0; s < Math.abs(n); s++) v = step(r, v, Math.sign(n), false);
      if (v === last) return; last = v; input.value = v; preview(row, pxOf(row));
    };
    const up = () => { lab.removeEventListener("pointermove", move); lab.removeEventListener("pointerup", up); lab.removeEventListener("pointercancel", up); document.body.classList.remove("tk-scrubbing"); if (last !== v0) commitRole(row, pxOf(row)); };
    document.body.classList.add("tk-scrubbing");
    lab.addEventListener("pointermove", move); lab.addEventListener("pointerup", up); lab.addEventListener("pointercancel", up);
    void k;
  });
  // hovering a use marks its elements on the board (seen when the board shows: the count is said here)
  root.addEventListener("pointerover", (e) => { const u = e.target.closest("[data-use]"); if (u) hoverUse(useOf(u), u); });
  root.addEventListener("pointerout", (e) => { const u = e.target.closest("[data-use]"); if (u && !u.contains(e.relatedTarget)) app.board?.hoverAnchors([]); });
}

// ── the banner: the last refusal, at the top of the page too ──
function showBanner(label, message) {
  const b = root.querySelector("#tk-banner");
  b.hidden = false;
  b.innerHTML = `<b>Not kept: ${esc(label)}.</b> The site's tokens build refuses it:<pre>${esc(message)}</pre>`;
}
function hideBanner() { const b = root?.querySelector("#tk-banner"); if (b) b.hidden = true; }

// ── uses: the rules that read a token, and the elements they style on the board ──
const getUses = (name) => { if (!T.uses.has(name)) T.uses.set(name, api("tokens/uses?name=" + encodeURIComponent(name))); return T.uses.get(name); };
async function toggleUses(btn) {
  const host = btn.closest(".tk-row, .tk-sw"), box = host.querySelector('[data-o="uses"]'), name = btn.dataset.uses;
  const open = box.hidden;
  box.hidden = !open; btn.setAttribute("aria-expanded", open);
  if (!open) { T.open.delete(name); return; }
  T.open.add(name);
  box.innerHTML = `<p class="tk-faint">Reading the stylesheets…</p>`;
  const r = await getUses(name);
  if (!r || r.error) { box.innerHTML = `<p class="tk-bad">${esc(r?.error || "no answer")}</p>`; return; }
  const item = (u, via) => `<li data-use="1" data-sel="${esc(u.selector || "")}" data-name="${esc(name)}"${via ? ` data-via="${esc(via)}"` : ""} tabindex="0" title="Show these elements on the board">
      <code class="sel">${esc(u.selector || "(no rule)")}</code>${u.at?.length ? `<span class="at">${esc(u.at.join(" "))}</span>` : ""}<span class="prop">${esc(u.prop || "")}</span><span class="file">${esc(u.file)}:${u.line}</span><span class="n" data-o="n"></span></li>`;
  const direct = r.uses.filter((u) => !u.via);
  let html = direct.length ? `<ul>${direct.map((u) => item(u)).join("")}</ul>` : "";
  for (const [via, list] of Object.entries(r.through || {})) if (list.length) html += `<h5>through <code>${esc(via)}</code> <span class="tk-faint">(${list.length} rule${list.length > 1 ? "s" : ""}; only where it holds this colour)</span></h5><ul>${list.map((u) => item(u, via)).join("")}</ul>`;
  const handed = r.uses.filter((u) => u.via);
  if (handed.length) html += `<p class="tk-faint">Handed on in ${handed.map((u) => `<code>${esc(u.selector)}</code> → ${u.via.map((v) => `<code>${esc(v)}</code>`).join(", ")}`).join("; ")}.</p>`;
  box.innerHTML = html || `<p class="tk-faint">No rule reads ${esc(name)}.</p>`;
  countUses(box);
}
const useOf = (li) => ({ selector: li.dataset.sel, name: li.dataset.name, via: li.dataset.via || null });
/** a rule's selector made something querySelectorAll takes: pseudo-elements and states dropped */
const queryOf = (sel) => String(sel || "").replace(STATES, "").replace(/\s+([,>+~])/g, " $1").trim();
function elementsIn(doc, use, cap = 400) {
  if (!doc || !use.selector) return [];
  let list;
  try { list = [...doc.querySelectorAll(queryOf(use.selector))]; } catch { return []; }
  if (use.via) {
    // a rule that reads --g-fg styles this colour only where --g-fg holds it
    const win = doc.defaultView;
    list = list.filter((el) => { const cs = win.getComputedStyle(el); return cs.getPropertyValue(use.via).trim() === cs.getPropertyValue(use.name).trim(); });
  }
  return list.slice(0, cap);
}
function countUses(box) {
  const live = app.board ? app.board.live() : [];
  for (const li of box.querySelectorAll("[data-use]")) {
    const use = useOf(li), pages = new Set(); let n = 0;
    for (const f of live) { const k = pageOf(f); if (pages.has(k)) continue; const els = elementsIn(f.doc(), use); if (els.length) { pages.add(k); n += els.length; } }
    li.querySelector('[data-o="n"]').textContent = live.length ? (n ? `${n} in live frames` : "none in live frames") : "";
  }
}
function hoverUse(use) {
  if (!app.board) return;
  const anchors = [], seen = new Set();
  for (const f of app.board.live()) {
    const page = pageOf(f); if (seen.has(page)) continue;
    const els = elementsIn(f.doc(), use, 40); if (!els.length) continue;
    seen.add(page);
    for (const el of els) anchors.push(anchorOf(el, page));
  }
  app.board.hoverAnchors(anchors);
}
/** to the board: the elements a use styles, selected in one live frame (the board marks the rest), and zoomed to */
async function jump(use) {
  const board = app.board; if (!board) return;
  shell.showView("board");
  const find = () => { for (const f of board.live()) { const els = elementsIn(f.doc(), use, 24); if (els.length) return { f, els }; } return null; };
  const t0 = performance.now(), was = { ...board.view };
  let hit = null;
  // the board's frames wake when they are on screen: wait for them, and once fit the board so the sleeping ones wake
  for (let tries = 0; !hit && performance.now() - t0 < 6000; tries++) {
    await new Promise((ok) => setTimeout(ok, tries ? 250 : 60));
    hit = find();
    if (!hit && tries === 4) board.fit();
  }
  if (!hit) { Object.assign(board.view, was); board.apply(); toast(`No element on this board's pages matches ${use.selector}`, { kind: "err", ms: 4000 }); return; }
  // the frame shows its page's top: bring the first element into its view, then select and zoom to it
  // (scrolled by its own window: scrollIntoView would scroll the studio's canvas around the frame too)
  try { const win = hit.f.win(), r = hit.els[0].getBoundingClientRect(); if (r.bottom < 0 || r.top > win.innerHeight) win.scrollBy({ top: r.top - win.innerHeight / 2 + r.height / 2, behavior: "instant" }); } catch {}
  app.sel.set(hit.els.map((el) => [hit.f, el]));
  await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  // zoom to the element brought into view (the board's own zoom centres the last one, which may be below the fold)
  const f = hit.f, r = hit.els[0].getBoundingClientRect(), c = document.getElementById("canvas").getBoundingClientRect();
  if (c.width && r.width + r.height) {
    const k = Math.min(2, Math.max(0.05, Math.min((c.width * 0.6) / Math.max(r.width, 40), (c.height * 0.6) / Math.max(r.height, 40))));
    Object.assign(board.view, { k, tx: c.width / 2 - (f.x + r.left + r.width / 2) * k, ty: c.height / 2 - (f.y + r.top + r.height / 2) * k });
    board.apply();
  } else board.zoomSelection();
  toast(`${hit.els.length}${hit.els.length === 24 ? "+" : ""} element${hit.els.length > 1 ? "s" : ""} styled by ${use.selector}`, { ms: 2200 });
}

// ── the site's own faces and a real element's look for each type role, from one page of the site, read once ──
function probe() {
  const fr = root.querySelector("#tk-probe");
  const page = app.state.pages[0]?.path || "";
  const q = (app.state.query || "").replace(/^\?/, "");
  fr.src = "/" + page + "?" + (q ? q + "&" : "") + "sk-proto=0";
  fr.addEventListener("load", () => setTimeout(() => harvest(fr).catch((e) => console.warn("studio tokens: the site's faces", e)), 300), { once: true });
}
async function harvest(fr) {
  const doc = fr.contentDocument, win = fr.contentWindow;
  if (!doc) return;
  T.lang = doc.documentElement.lang || "";
  // @font-face rules, their addresses made absolute (a <style> Vite injected has no href: the page's own address)
  const faces = [];
  const walk = (rules, base) => { for (const r of rules) { if (r.type === 5 || r.constructor?.name === "CSSFontFaceRule") faces.push(r.cssText.replace(/url\((['"]?)([^'")]+)\1\)/g, (m, q, u) => `url("${new URL(u, base).href}")`)); else if (r.cssRules) walk(r.cssRules, base); } };
  for (const sh of doc.styleSheets) { let rules; try { rules = sh.cssRules; } catch { continue; } walk(rules, sh.href || doc.baseURI); }
  if (faces.length) { let st = document.getElementById("tk-faces"); if (!st) { st = document.createElement("style"); st.id = "tk-faces"; document.head.appendChild(st); } st.textContent = faces.join("\n"); }
  // each type role: the first element a rule that reads it styles, its family, weight, case, tracking and text
  const roles = S().roles.filter((r) => r.kind === "type");
  const rootCs = win.getComputedStyle(doc.documentElement);
  await Promise.all(roles.map(async (r) => {
    const css = cssVarOf(r), u = await getUses(css);
    let el = null, from = null;
    for (const use of (u?.uses || []).filter((x) => !x.via && /font/.test(x.prop || "font"))) {
      el = elementsIn(doc, { selector: use.selector, name: css }, 20).find((x) => (x.textContent || "").trim()) || null;
      if (el) { from = use.selector; break; }
    }
    const look = {};
    if (el) {
      const cs = win.getComputedStyle(el), fs = parseFloat(cs.fontSize) || 16, ls = parseFloat(cs.letterSpacing);
      Object.assign(look, { family: cs.fontFamily, weight: cs.fontWeight, transform: cs.textTransform, track: Number.isFinite(ls) ? `${Math.round((ls / fs) * 1000) / 1000}em` : "", text: (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 48), from });
    } else if (r.family) {
      const fam = rootCs.getPropertyValue("--" + r.family).trim();
      if (fam) look.family = fam;
    }
    T.looks.set(r.name, look);
  }));
  try { await document.fonts.ready; } catch {}
  fr.remove();                                                         // read once: the page stays light
  update();
}

export const tokensView = { update, jump, state: T };
