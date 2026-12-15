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
import { createStrip, pickFrom } from "./tokens-strip.js";
import { SECTIONS, drawSystem, refused as sysRefused, bezierOf, bezierText, redrawCurve, handleAt, playCurve, secondsOf, settingsOf, stepValue, commitValue, fadeOf } from "./tokens-system.js";

shell.sheet("tokens.css");

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const STATES = /::?(before|after|marker|placeholder|selection|first-line|first-letter|backdrop|file-selector-button|-webkit-[\w-]+|-moz-[\w-]+)|:(hover|focus-visible|focus-within|focus|active|visited|target|open)\b/g;

let root = null, built = false;
const T = {
  strip: null,                   // the strip of live frames under the chart (tokens-strip.js)
  sysDraft: new Map(),           // the rest of the system: name → a value being typed or dragged (not kept yet)
  sysRefusal: new Map(),         // name → { value, message } the build refused
  conditions: store.get("tokens-conditions", {}),   // condition → "on" | "off" in the strip's frames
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
// the screen the specimens and values are shown at: the dock's own (the «any screen» frames), never imposed on it
const screenNow = () => (app.dock?.screen ? { w: app.dock.screen.w, h: app.dock.screen.h } : (() => { const z = app.state.sizes.find((x) => x.w === 1440) || app.state.sizes[app.state.sizes.length - 1] || { w: 1440, h: 900 }; return { w: z.w, h: z.h }; })());
const atScreen = (r) => S().at(r, screenNow().w, screenNow().h);

// ── the view ──
on("ready", () => shell.view("tokens", { title: "Tokens", order: 20, mount, show, hide }));

function mount(el) {
  root = el;
  el.classList.add("tk");
  el.innerHTML = `
    <header class="tk-top">
      <h1>Tokens</h1>
      <nav class="tk-nav" aria-label="Sections"><a href="#tk-type">Type</a><a href="#tk-range">Range</a><a href="#tk-space">Space</a><a href="#tk-colours">Colours</a><a href="#tk-ladder">Ladder</a>${SECTIONS.map(([id, t]) => `<a href="#${id}" data-sys="${id}">${esc(t.split(" ")[0])}</a>`).join("")}</nav>
      <span class="tk-screen" title="The screen the specimens and the values are shown at: the chart's white line, the «any screen» frames">Screen <button type="button" class="tk-pick" id="tk-screen" aria-haspopup="listbox"></button><span id="tk-we"></span></span>
      <span class="tk-proto" id="tk-proto"></span>
    </header>
    <div class="tk-banner" id="tk-banner" role="alert" hidden></div>
    <section class="tk-sec" id="tk-type" aria-labelledby="tk-h-type">
      <h2 id="tk-h-type">Type <small>roles at the screen above; ↑↓ steps an end along the ladder (⇧: three), drag its label to scrub</small></h2>
      <div class="tk-chart" id="tk-chart"><p class="tk-note">The chart is the scale dock, shown here while this page is open.</p></div>
      <div id="tk-strip"></div>
      <div class="tk-rows" id="tk-type-rows"></div>
      <h3>Pairs <small id="tk-rel-min"></small></h3>
      <ul class="tk-rel" id="tk-rel"></ul>
    </section>
    <section class="tk-sec" id="tk-range" aria-labelledby="tk-h-range">
      <h2 id="tk-h-range">Range <small>every size is a straight line from the narrowest screen to the widest; the screen's height counts too</small></h2>
      <div class="tk-range">
        <label>From <input class="num" data-range="from" inputmode="numeric" aria-label="The narrowest screen"></label>
        <label>to <input class="num" data-range="to" inputmode="numeric" aria-label="The widest screen"></label>
        <label>Height from <input class="num" data-range="h0" inputmode="numeric" aria-label="The shortest screen"></label>
        <label>to <input class="num" data-range="h1" inputmode="numeric" aria-label="The tallest screen"></label>
        <p class="tk-note" id="tk-height-rule"></p>
      </div>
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
    ${SECTIONS.map(([id, t, note]) => `<section class="tk-sec" id="${id}" aria-labelledby="${id}-h" hidden><h2 id="${id}-h">${esc(t)} <small>${esc(note)}</small></h2><div class="tk-sys-body"></div></section>`).join("")}
    <iframe class="tk-probe" id="tk-probe" title="The site, for its faces" aria-hidden="true" tabindex="-1"></iframe>`;
  el.querySelector(".tk-nav").addEventListener("click", (e) => { const a = e.target.closest("a"); if (!a) return; e.preventDefault(); el.querySelector(a.getAttribute("href"))?.scrollIntoView({ block: "start", behavior: "smooth" }); });
  el.querySelector("#tk-screen").addEventListener("click", (e) => {
    const z = screenNow();
    pickFrom(e.currentTarget, app.state.sizes.map((x) => ({ value: `${x.w}x${x.h}`, label: `${x.w} × ${x.h}` })), `${z.w}x${z.h}`, (v) => { const [w, h] = v.split("x").map(Number); setScreen({ w, h }); });
  });
  T.strip = createStrip(el.querySelector("#tk-strip"));
  // Esc puts a refused value back (in a field, the field's own Esc does)
  shell.key("escape", () => { if (!T.refusal) return false; T.refusal = null; app.dock.editors.cancelDraft(); update(); }, { view: "tokens", help: "Put a refused token value back" });
  wire();
  wireSys();
  on("dock-draft", () => { stripVars(); if (visible()) update(); });
  on("dock-screen", () => { if (visible()) update(); });
  on("scale", stripVars);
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
  loadInfo();
}
function hide() {
  const d = app.dock?.body, home = document.getElementById("dock");
  if (d && home && d.parentNode !== home) { home.appendChild(d); requestAnimationFrame(() => app.dock.redraw({ refit: true })); }
  app.board?.hoverAnchors([]);
}
// a screen picked here is the dock's: the chart's white line and the «any screen» frames move with it (a person's pick)
function setScreen(z) {
  if (app.dock) app.dock.setScreen(z.w, z.h);
  update();
}

async function loadInfo() {
  const info = await api("tokens/info");
  if (!info || info.error) { if (!T.info) showBanner("The tokens", info?.error || "no answer from the server"); return; }
  T.info = info;
  if (!built) build(); else update();
  drawSys();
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
    <button type="button" class="tk-chip" data-o="pick" title="Pick ${esc(c.name)}" aria-label="Pick ${esc(c.name)}" aria-haspopup="dialog"><i data-o="chip"></i></button>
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
  root.querySelector("#tk-screen").textContent = `${z.w} × ${z.h} ▾`;
  // the range and the height rule
  for (const i of root.querySelectorAll("input[data-range]")) if (document.activeElement !== i) i.value = { from: range.from, to: range.to, h0: range.height?.from ?? "", h1: range.height?.to ?? "" }[i.dataset.range];
  root.querySelector("#tk-height-rule").textContent = range.height ? `A screen ${range.height.from} tall or shorter counts as ${range.from} wide, ${range.height.to} tall or taller as ${range.to}; between, on a line. This screen, ${z.w} × ${z.h}, counts as ${r1(s.vp(z.w, z.h))}.` : "The sizes do not follow the screen's height.";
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
/** a text cut at a word, at most n letters */
const cut = (t, n) => (t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, "") || t.slice(0, n));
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
    // «from» is the site's own value: a token set again replaces its op, so the prototype's earlier value is gone
    const own = siteRole(r.name)?.px || now;
    const label = `${r.name}: ${own ? own.join("–") : "?"} → ${px.join("–")}`;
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
    const own = app.state.colours.find((x) => x.name === name)?.value ?? c?.value;
    const label = `${name}: ${own || "?"} → ${value}`;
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
    const h = e.target.closest('input[data-o="hex"]');
    if (h) {
      const sw = swOf(e.target), name = sw.dataset.colour;
      const v = h.value.trim();
      if (!HEX.test(v)) { h.classList.add("bad"); return; }
      h.classList.remove("bad");
      T.colourDraft.set(name, v.toLowerCase()); T.focus = name;
      app.dock.editors.previewColours(Object.fromEntries(T.colourDraft));
      update();
    }
  });
  root.addEventListener("change", (e) => {
    const i = e.target.closest("input.num[data-end]");
    if (i) { clearTimeout(i._t); const v = parseFloat(i.value); if (!Number.isFinite(v)) { i.classList.add("bad"); return; } commitRole(rowOf(i), pxOf(rowOf(i))); return; }
    const h = e.target.closest('input[data-o="hex"]');
    if (h) { const sw = swOf(e.target); const v = T.colourDraft.get(sw.dataset.colour) || h.value.trim(); if (v) commitColour(sw, v); }
  });
  root.addEventListener("focusin", (e) => { const sw = e.target.closest(".tk-sw"); if (sw && T.focus !== sw.dataset.colour) { T.focus = sw.dataset.colour; update(); } });
  root.addEventListener("click", async (e) => {
    if (e.target.closest("#tk-reset")) { const ids = app.proto.ops.filter((o) => o.kind === "style" && o.scope === "token").map((o) => o.id); if (ids.length) await app.proto.remove(ids, { label: "Throw the token changes away" }); return; }
    if (e.target.closest("[data-dismiss]")) { T.refusal = null; app.dock.editors.cancelDraft(); update(); return; }
    const pk = e.target.closest('[data-o="pick"]');
    if (pk) {
      const sw = swOf(pk), name = sw.dataset.colour;
      const show = () => { app.dock.editors.previewColours(Object.fromEntries(T.colourDraft)); stripVars(); update(); };
      return colourPicker(pk, coloursNow().find((x) => x.name === name)?.now || "#000000",
        (v) => { T.colourDraft.set(name, v); T.focus = name; show(); },
        (v) => { if (v) commitColour(sw, v); else { T.colourDraft.delete(name); show(); } });
    }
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
/**
 * the element whose text shows a role best: among every element the role's rules style, those outside the page's
 * chrome (nav, header, footer, menus, dialogs, hidden ones) and with their own words, the one with the most text;
 * the chrome only when nothing else has the role (the body role then shows a paragraph, not the navbar's links)
 */
function specimenOf(doc, uses, css) {
  const win = doc.defaultView, cands = [], seen = new Set();
  const own = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ").replace(/\s+/g, " ").trim();
  for (const use of uses) for (const top of elementsIn(doc, { selector: use.selector, name: css }, 200)) {
    // the rule's element and what inherits its size from it (a role set on body reaches the paragraphs)
    const size = win.getComputedStyle(top).fontSize;
    const walker = doc.createTreeWalker(top, NodeFilter.SHOW_ELEMENT);
    for (let el = top, n = 0; el && n < 3000; el = walker.nextNode(), n++) {
      if (seen.has(el)) continue; seen.add(el);
      if (/^(script|style|svg|noscript|template)$/i.test(el.tagName)) continue;
      const mine = own(el); if (mine.length < 2) continue;
      const cs = win.getComputedStyle(el);
      if (cs.fontSize !== size || cs.display === "none" || cs.visibility === "hidden") continue;
      const chrome = !!el.closest("nav, header, footer, [role=navigation], [role=menu], [role=dialog], dialog, menu, [aria-hidden=true]");
      const text = (el.textContent || "").replace(/\s+/g, " ").trim();
      cands.push({ el, from: use.selector, score: (chrome ? 0 : 1e6) + Math.min(mine.split(" ").length, 40) * 1000 + Math.min(text.length, 400) });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  return cands[0] || { el: null, from: null };
}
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
  if (faces.length) { let st = document.getElementById("tk-face-files"); if (!st) { st = document.createElement("style"); st.id = "tk-face-files"; document.head.appendChild(st); } st.textContent = faces.join("\n"); }
  // each type role: the first element a rule that reads it styles, its family, weight, case, tracking and text
  const roles = S().roles.filter((r) => r.kind === "type");
  const rootCs = win.getComputedStyle(doc.documentElement);
  await Promise.all(roles.map(async (r) => {
    const css = cssVarOf(r), u = await getUses(css);
    const { el, from } = specimenOf(doc, (u?.uses || []).filter((x) => !x.via && /font/.test(x.prop || "font")), css);
    const look = {};
    if (el) {
      const cs = win.getComputedStyle(el), fs = parseFloat(cs.fontSize) || 16, ls = parseFloat(cs.letterSpacing);
      Object.assign(look, { family: cs.fontFamily, weight: cs.fontWeight, transform: cs.textTransform, track: Number.isFinite(ls) ? `${Math.round((ls / fs) * 1000) / 1000}em` : "", text: cut((el.textContent || "").replace(/\s+/g, " ").trim(), 48), from });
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

// ── the strip: what is not kept yet, in its frames ──
/** the roles the draft moves (each frame its own value at its own size), the system's values being typed, colours */
function stripVars() {
  if (!T.strip) return;
  const col = { column: app.state.column || undefined };
  const eff = scaleOf(app.tokens.scale(), col), now = S();
  const rangeMoved = JSON.stringify(eff.range) !== JSON.stringify(now.range);
  const roles = now.roles.filter((r) => { const o = eff.roles.find((x) => x.name === r.name); return rangeMoved || !o || o.px[0] !== r.px[0] || o.px[1] !== r.px[1]; });
  const list = app.tokens.colours();
  const colours = Object.fromEntries([...T.colourDraft].map(([n, v]) => [list.find((c) => c.name === n)?.css || `--c-${n}`, v]));
  const sys = {}, steps = {};
  for (const [name, v] of T.sysDraft) {
    const g = sysGroupOf(name); if (!g) continue;
    const t = g.tokens.find((x) => x.name === name);
    if (g.kind === "step") { if (t && t.value !== v) steps[t.value] = v; }
    // a fade's curve: its stops drawn into the variable(s) the site's build writes from it (extra.vars: { "--fade-x": colour })
    else if (g.kind === "fade") { if (t && bezierOf(v)) for (const [css, c] of Object.entries(t.extra?.vars || (t.css ? { [t.css]: t.extra?.color } : {}))) sys[css] = fadeOf({ ...t, extra: { ...t.extra, color: c } }, v).replace(/^linear-gradient\(to bottom, /, "").replace(/\)$/, ""); }
    else if (name.startsWith("--")) sys[name] = v;
  }
  if (!roles.length && !Object.keys(colours).length && !Object.keys(sys).length) T.strip.endVars();
  else T.strip.vars((f) => ({ ...Object.fromEntries(roles.map((r) => [cssVarOf(r), r1(now.at(r, f.w, f.h) * 100) / 100 + "px"])), ...colours, ...sys }));
  T.strip.steps(steps);
  T.strip.conditions(T.conditions);
}
const sysGroupOf = (name) => (T.info?.system || []).find((g) => g.tokens.some((t) => t.name === name));

// ── the rest of the system (tokens-system.js draws it; the edits are here, one way for every kind) ──
function drawSys() {
  if (!T.info) return;
  const ctx = {
    sample: () => (T.looks.get(S().roles.find((r) => r.kind === "type" && /body/.test(r.name))?.name)?.text) || sampleText(),
    face: () => (T.info.system.find((g) => g.kind === "face")?.tokens[0]?.value) || "",
    conditions: () => T.conditions,
    refusal: (name) => T.sysRefusal.get(name) || null,
  };
  drawSystem(root, T.info.system || [], ctx);
  root.querySelectorAll(".tk-nav [data-sys]").forEach((a) => { a.hidden = !!root.querySelector("#" + a.dataset.sys)?.hidden; });
  if (T.info.systemError) showBanner("The system", T.info.systemError);
}
function wireSys() {
  const rowOf = (el) => el.closest(".tk-sys");
  const groupOf = (r) => (T.info?.system || []).find((g) => g.id === r.dataset.group);
  const tokenOf = (r) => groupOf(r)?.tokens.find((t) => t.name === r.dataset.name);
  /** a value shown before it is kept: in the row's drawing and in the strip */
  const preview = (r, v) => {
    const g = groupOf(r), t = tokenOf(r); if (!g || !t) return;
    T.sysDraft.set(t.name, v);
    const svg = r.querySelector('[data-o="curve"]'), b = bezierOf(v);
    if (svg && b) redrawCurve(svg, b);
    const d = r.querySelector('[data-o="draw"]');
    if (d && g.kind === "weight") d.style.fontWeight = v;
    if (d && g.kind === "face") d.style.fontFamily = v;
    if (d && g.kind === "radius") d.firstElementChild.style.borderRadius = v;
    if (d && g.kind === "opacity") d.firstElementChild.style.opacity = v;
    if (d && g.kind === "duration") d.firstElementChild.style.width = Math.min(100, (secondsOf(v) / 1.5) * 100) + "%";
    if (d && g.kind === "stroke") { const [a, c] = d.querySelectorAll("line"); a.setAttribute("stroke-width", v); c.setAttribute("stroke-width", (+v || 0) * 10); }
    const fd = r.querySelector('[data-o="fade"]'); if (fd && b) fd.style.background = fadeOf(t, v);
    stripVars();
  };
  const putBack = (r) => {
    const t = tokenOf(r); if (!t) return;
    T.sysDraft.delete(t.name); T.sysRefusal.delete(t.name);
    const i = r.querySelector('[data-o="val"]'); if (i) i.value = t.value;
    preview(r, t.value); T.sysDraft.delete(t.name); stripVars(); sysRefused(r, null);
  };
  const commit = async (r, v) => {
    const g = groupOf(r), t = tokenOf(r); if (!g || !t) return;
    v = String(v).trim();
    if (v === t.value) { putBack(r); return; }
    T.sysRefusal.delete(t.name); sysRefused(r, null);
    r.classList.add("is-busy");
    const res = await commitValue(g, t, v);
    r.classList.remove("is-busy");
    if (res.ok === false) { T.sysRefusal.set(t.name, { value: v, message: res.message || res.error || "" }); sysRefused(r, T.sysRefusal.get(t.name)); showBanner(`${t.name}: ${t.site ?? t.value} → ${v}`, res.message || res.error || ""); return; }
    // kept: the frames take it from the prototype (the strip's frames reload their token CSS through the applier)
    T.sysDraft.delete(t.name); stripVars();
    await loadInfo();
  };
  root.addEventListener("input", (e) => { const i = e.target.closest('.tk-sys [data-o="val"]'); if (i) preview(rowOf(i), i.value); });
  root.addEventListener("change", (e) => { const i = e.target.closest('.tk-sys [data-o="val"]'); if (!i) return; if (i._kept === i.value) { i._kept = null; return; } commit(rowOf(i), i.value); });
  root.addEventListener("keydown", (e) => {
    const i = e.target.closest('.tk-sys [data-o="val"]'); if (!i) return;
    const r = rowOf(i);
    if (e.key === "ArrowUp" || e.key === "ArrowDown") { const n = stepValue(i.value, e.key === "ArrowUp" ? 1 : -1, e.shiftKey); if (n != null) { e.preventDefault(); i.value = n; preview(r, n); } }
    // Enter keeps it (a value an arrow set fires no change on blur: the field's own value is not "typed")
    else if (e.key === "Enter") { e.preventDefault(); i._kept = i.value; commit(r, i.value); i.blur(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); i._kept = null; putBack(r); i._kept = i.value; i.blur(); }
  });
  root.addEventListener("click", async (e) => {
    const r = rowOf(e.target);
    const dz = e.target.closest(".tk-sys [data-dismiss]"); if (dz) { putBack(r); return; }
    const seg = e.target.closest("[data-cond]");
    if (seg && r) {
      const t = tokenOf(r), k = seg.dataset.cond;
      if (k === "auto") delete T.conditions[t.value]; else T.conditions[t.value] = k;
      store.set("tokens-conditions", T.conditions);
      r.querySelectorAll("[data-cond]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.cond === k));
      stripVars(); return;
    }
    const pl = e.target.closest("[data-play]");
    if (pl && r) {
      const g = groupOf(r), t = tokenOf(r), v = T.sysDraft.get(t.name) ?? t.value;
      const dur = (T.info.system.find((x) => x.kind === "duration")?.tokens || []);
      const move = secondsOf((dur.find((x) => /move/.test(x.name)) || dur[0] || {}).value) || 0.6;
      if (pl.dataset.play === "duration") await playCurve(r, bezierOf((T.info.system.find((x) => x.kind === "easing")?.tokens[0] || {}).value) || [0.16, 1, 0.3, 1], secondsOf(v) || 0.3);
      else await playCurve(r, bezierOf(v) || [0, 0, 1, 1], g.kind === "easing" ? Math.max(move, 0.6) : 1);
      return;
    }
    const pg = e.target.closest("[data-play-group]");
    if (pg) {
      const g = (T.info?.system || []).find((x) => x.id === pg.dataset.playGroup); if (!g?.play) return;
      const values = Object.fromEntries(g.tokens.map((t) => [t.name, T.sysDraft.get(t.name) ?? t.value]));
      if (T.strip.state().page !== g.play.page) { T.strip.page(g.play.page); await new Promise((ok) => setTimeout(ok, 1500)); }
      const n = T.strip.play(g.play.call, settingsOf(g, values));
      toast(n ? `${g.title}: played in ${n} frame${n > 1 ? "s" : ""}` : `${g.play.call} is not on this page`, { kind: n ? "ok" : "err", ms: 2400 });
    }
  });
  // a curve's handles: drag to move them, release to keep it (the fade tuner and the curve editor in one)
  root.addEventListener("pointerdown", (e) => {
    const hd = e.target.closest(".tk-curve .hd"); if (!hd) return;
    const r = rowOf(hd), t = tokenOf(r), svg = hd.closest("svg"); if (!t?.editable) return;
    const k = +hd.dataset.hd, b0 = bezierOf(T.sysDraft.get(t.name) ?? t.value) || [0, 0, 1, 1];
    e.preventDefault(); svg.setPointerCapture(e.pointerId);
    let b = b0.slice();
    const move = (ev) => { const [x, y] = handleAt(svg, ev); b = b.slice(); b[k * 2] = x; b[k * 2 + 1] = y; const v = bezierText(b, t.value); const i = r.querySelector('[data-o="val"]'); if (i) i.value = v; preview(r, v); };
    const up = () => { svg.removeEventListener("pointermove", move); svg.removeEventListener("pointerup", up); svg.removeEventListener("pointercancel", up); if (b.join() !== b0.join()) commit(r, bezierText(b, t.value)); };
    svg.addEventListener("pointermove", move); svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", up);
  });
  // the range: the dock's editor (the chart is drawn again as it changes)
  root.addEventListener("change", async (e) => {
    const i = e.target.closest("input[data-range]"); if (!i) return;
    const q = (k) => +root.querySelector(`input[data-range="${k}"]`).value;
    const next = { from: q("from"), to: q("to"), ...(root.querySelector('input[data-range="h0"]').value ? { height: { from: q("h0"), to: q("h1") } } : {}) };
    if (!(next.from < next.to) || (next.height && !(next.height.from < next.height.to))) { i.classList.add("bad"); toast("The range's ends must be in order", { kind: "err", ms: 2400 }); return; }
    i.classList.remove("bad");
    const own = app.state.scale.range || {};
    const label = `range ${own.from}–${own.to}${own.height ? `, height ${own.height.from}–${own.height.to}` : ""} → ${next.from}–${next.to}${next.height ? `, height ${next.height.from}–${next.height.to}` : ""}`;
    const res = await app.dock.editors.setRange(next, label);
    if (res && res.ok === false) showBanner(label, res.message || res.error || "");
    update();
  });
  root.addEventListener("keydown", (e) => { const i = e.target.closest("input[data-range]"); if (i && e.key === "Enter") { e.preventDefault(); i.blur(); } });
}

/** a colour picked by its saturation and value in a square, its hue on a strip, or typed (no native picker) */
function colourPicker(btn, value, onMove, onDone) {
  document.querySelectorAll(".tk-cpick").forEach((p) => p.remove());
  const hex = (v) => v.toLowerCase();
  const alpha = value.length === 9 ? value.slice(7) : "";
  const toHsv = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let H = 0; if (d) H = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [(H * 60 + 360) % 360, mx ? d / mx : 0, mx]; };
  const toHex = (h, s, v) => { const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return "#" + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join(""); };
  let [H, Sv, V] = toHsv(value.slice(0, 7)), now = hex(value);
  const pop = document.createElement("div");
  pop.className = "tk-cpick"; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", "Pick a colour");
  pop.innerHTML = `<div class="tk-cpick__sv" data-o="sv" tabindex="0" aria-label="Saturation and brightness: arrows"><i data-o="svd"></i></div><div class="tk-cpick__h" data-o="h" tabindex="0" aria-label="Hue: arrows"><i data-o="hd"></i></div><div class="tk-cpick__row"><input class="hex" data-o="hx" spellcheck="false" aria-label="Hex"><button type="button" class="tk-btn" data-o="ok" title="Keep it (Enter)">Keep</button></div>`;
  document.body.appendChild(pop);
  const r = btn.getBoundingClientRect();
  pop.style.left = Math.min(r.left, innerWidth - 236) + "px"; pop.style.top = Math.min(r.bottom + 6, innerHeight - 260) + "px";
  const sv = pop.querySelector('[data-o="sv"]'), hb = pop.querySelector('[data-o="h"]'), hx = pop.querySelector('[data-o="hx"]');
  const paint = (move = true) => {
    now = hex(toHex(H, Sv, V) + alpha);
    sv.style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${H} 100% 50%))`;
    pop.querySelector('[data-o="svd"]').style.cssText = `left:${Sv * 100}%;top:${(1 - V) * 100}%;background:${now.slice(0, 7)}`;
    pop.querySelector('[data-o="hd"]').style.left = (H / 360) * 100 + "%";
    if (document.activeElement !== hx) hx.value = now;
    if (move) onMove(now);
  };
  const drag = (el, fn) => el.addEventListener("pointerdown", (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); const go = (ev) => { const b = el.getBoundingClientRect(); fn(Math.min(1, Math.max(0, (ev.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (ev.clientY - b.top) / b.height))); paint(); }; go(e); const up = () => { el.removeEventListener("pointermove", go); el.removeEventListener("pointerup", up); }; el.addEventListener("pointermove", go); el.addEventListener("pointerup", up); });
  drag(sv, (x, y) => { Sv = x; V = 1 - y; });
  drag(hb, (x) => { H = x * 360; });
  sv.addEventListener("keydown", (e) => { const d = e.shiftKey ? 0.1 : 0.01; if (e.key === "ArrowLeft") Sv = Math.max(0, Sv - d); else if (e.key === "ArrowRight") Sv = Math.min(1, Sv + d); else if (e.key === "ArrowUp") V = Math.min(1, V + d); else if (e.key === "ArrowDown") V = Math.max(0, V - d); else return; e.preventDefault(); paint(); });
  hb.addEventListener("keydown", (e) => { const d = e.shiftKey ? 10 : 1; if (e.key === "ArrowLeft") H = (H - d + 360) % 360; else if (e.key === "ArrowRight") H = (H + d) % 360; else return; e.preventDefault(); paint(); });
  hx.addEventListener("input", () => { const v = hx.value.trim(); if (!HEX.test(v)) { hx.classList.add("bad"); return; } hx.classList.remove("bad"); [H, Sv, V] = toHsv(v.slice(0, 7)); now = hex(v); paint(false); onMove(now); });
  let ended = false;
  const close = (keep) => { if (ended) return; ended = true; pop.remove(); removeEventListener("pointerdown", outside, true); onDone(keep ? now : null); btn.focus(); };
  const outside = (e) => { if (!pop.contains(e.target) && e.target !== btn) close(true); };
  addEventListener("pointerdown", outside, true);
  pop.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(false); } else if (e.key === "Enter") { e.preventDefault(); close(true); } });
  pop.querySelector('[data-o="ok"]').addEventListener("click", () => close(true));
  paint(false); sv.focus();
  return pop;
}

export const tokensView = { update, jump, state: T, strip: () => T.strip };
app.tokensView = tokensView;                                         // for tests and the curious
