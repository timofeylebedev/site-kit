// The rest of the system on the Tokens page (comments 50, 51): what the adapter's `studio.system` reader lists
// (studio/tokens/system.mjs), each group drawn by its kind and each value editable into the prototype:
//
//   type      faces (a specimen in the face) and weights (the same words at each weight)
//   motion    easings drawn as curves (drag the two handles; ▶ plays the curve), durations (▶ plays a move that long),
//             an entrance's or a countdown's numbers (▶ plays the page's own function with the values shown)
//   effects   fades (the eased gradient drawn from its curve; drag the curve, as the fade tuner did), rings (the inset
//             shadows of focus), opacities
//   layout    steps on a ruler (a value moves every container query of that width in the strip's frames), conditions
//             (Auto / On / Off: the strip's frames as if the condition held, or did not)
//   layers    the layers stacked in their order, each a name and its number
//   shapes    radii, ratios and strokes, drawn
//
// A value typed or dragged is shown in the strip's frames at once (a custom property on each frame's root, a step's
// rules moved); Enter or a release puts it into the prototype as { kind: "value" | "step", name, value }, checked by the
// site's tokens build on a copy (CONTRACTS.md §5): kept, it is on every page; refused, its row says the build's reason
// until the next edit or Esc. Labels say the site's own value as «from» (a token set again replaces its op).
import { app, esc, r1, toast } from "./state.js";

/** where each kind is drawn: [section id, title, note] */
export const SECTIONS = [
  ["tk-faces", "Faces and weights", "the site's faces, each weight it uses"],
  ["tk-motion", "Motion", "curves and times; ▶ plays"],
  ["tk-effects", "Effects", "fades, rings, opacities"],
  ["tk-steps", "Layout steps and conditions", "a step moves every container query of its width; a condition can be forced in the frames"],
  ["tk-layers", "Layers", "what stands over what, by name"],
  ["tk-shapes", "Shapes", "radii, ratios, strokes"],
  ["tk-other", "Other values", ""],
];
const SECTION_OF = { face: "tk-faces", weight: "tk-faces", easing: "tk-motion", duration: "tk-motion", number: "tk-motion", fade: "tk-effects", shadow: "tk-effects", opacity: "tk-effects", step: "tk-steps", condition: "tk-steps", layer: "tk-layers", radius: "tk-shapes", ratio: "tk-shapes", stroke: "tk-shapes" };
export const sectionOf = (kind) => SECTION_OF[kind] || "tk-other";

// ── numbers and curves ──
/** "cubic-bezier(0.16, 1, 0.3, 1)" | "0.16, 1, 0.3, 1" | a named easing → [x1, y1, x2, y2] (null when it is not one) */
export function bezierOf(v) {
  const named = { linear: [0, 0, 1, 1], ease: [0.25, 0.1, 0.25, 1], "ease-in": [0.42, 0, 1, 1], "ease-out": [0, 0, 0.58, 1], "ease-in-out": [0.42, 0, 0.58, 1] };
  const t = String(v || "").trim();
  if (named[t]) return named[t].slice();
  const m = t.match(/^(?:cubic-bezier\()?\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)?$/);
  return m ? m.slice(1, 5).map(Number) : null;
}
const round3 = (v) => Math.round(v * 1000) / 1000;
/** the value written back in the form it was read: a CSS easing, or a list of four numbers */
const bezierText = (b, like) => (/cubic-bezier|^[a-z-]+$/.test(String(like).trim()) ? `cubic-bezier(${b.map(round3).join(", ")})` : b.map(round3).join(", "));
/** y of a cubic-bezier easing at time x (Newton on x(t), then y(t)) */
export function ease(b, x) {
  const [x1, y1, x2, y2] = b;
  const cx = (t) => 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3;
  const cy = (t) => 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3;
  let t = x;
  for (let i = 0; i < 8; i++) { const d = (cx(t + 1e-4) - cx(t - 1e-4)) / 2e-4; if (!d) break; t -= (cx(t) - x) / d; t = Math.min(1, Math.max(0, t)); }
  return cy(t);
}
/** seconds of a duration ("0.45s", "450ms", 0.45) */
export const secondsOf = (v) => { const m = String(v).trim().match(/^(-?[\d.]+)\s*(ms|s)?$/); return m ? (m[2] === "ms" ? +m[1] / 1000 : +m[1]) : NaN; };
/** px of a length ("43rem", "1520px") */
const pxOf = (v) => { const m = String(v).trim().match(/^(-?[\d.]+)(rem|em|px)$/); return m ? (m[2] === "px" ? +m[1] : +m[1] * 16) : NaN; };
/** a value stepped by an arrow key, its unit kept: 0.2s → 0.25s, 43rem → 44rem, 50 → 51 (⇧: ten steps) */
export function stepValue(v, dir, big) {
  const m = String(v).trim().match(/^(-?\d*\.?\d+)([a-z%]*)$/i);
  if (!m) return null;
  const n = +m[1], unit = m[2], dec = (m[1].split(".")[1] || "").length;
  const by = unit === "s" ? 0.05 : unit === "ms" ? 50 : dec >= 2 ? 0.05 : dec === 1 ? 0.1 : 1;
  const next = n + dir * by * (big ? 10 : 1);
  return `${Math.round(next * 1000) / 1000}${unit}`;
}
const colourOf = (name) => (app.tokens?.colours?.() || []).find((c) => c.css === name || "--c-" + c.name === name)?.value;
const withColours = (v) => String(v).replace(/var\((--[\w-]+)\)/g, (m, n) => colourOf(n) || "#000").replace(/currentColor/gi, colourOf("--c-ink") || "#000");

// ── the rows ──
const field = (g, t) => t.editable
  ? `<input class="num tk-val" data-o="val" spellcheck="false" aria-label="${esc(t.name)}" value="${esc(t.value)}" title="Enter keeps it in the prototype · ↑↓ steps (⇧ ten) · Esc puts it back">`
  : `<code class="tk-ro" title="Read from ${esc(g.file || "a stylesheet")}: shown, not edited here">${esc(t.value)}</code>`;
const marks = (t) => `<span data-o="marks">${t.moved ? `<span class="tk-moved" title="The site's own: ${esc(t.site)}">was ${esc(t.site)}</span>` : ""}</span>`;

function drawing(g, t, ctx) {
  const v = t.value;
  switch (g.kind) {
    case "face": return `<div class="tk-face" data-o="draw" style="font-family:${esc(v)}">${esc(ctx.sample())}</div>`;
    case "weight": return `<div class="tk-weight" data-o="draw" style="font-family:${esc(ctx.face())};font-weight:${esc(v)}">${esc(ctx.sample().split(" ").slice(0, 3).join(" "))}</div>`;
    case "layer": return `<div class="tk-layer-bar" data-o="draw"><i style="width:${Math.min(100, Math.max(2, Math.log10(Math.abs(+v || 0) + 1) * 45))}%"></i></div>`;
    case "radius": return `<div class="tk-shape" data-o="draw"><i style="border-radius:${esc(v)}"></i></div>`;
    case "ratio": { const [a, b] = String(v).split("/").map((x) => parseFloat(x)); const k = b ? a / b : a || 1; return `<div class="tk-shape tk-ratio" data-o="draw"><i style="width:${r1(56 * Math.min(2.5, k))}px;height:56px"></i><span>${r1(k * 100) / 100}</span></div>`; }
    case "stroke": return `<svg class="tk-stroke" data-o="draw" viewBox="0 0 120 32" aria-hidden="true"><line x1="4" x2="40" y1="16" y2="16" stroke="currentColor" stroke-width="${esc(v)}"/><line x1="52" x2="116" y1="16" y2="16" stroke="currentColor" stroke-width="${(+v || 0) * 10}"/><text x="84" y="30" text-anchor="middle">×10</text></svg>`;
    case "easing": return curve(t, v);
    case "duration": return `<div class="tk-dur" data-o="draw"><i style="width:${Math.min(100, (secondsOf(v) / 1.5) * 100)}%"></i><b class="tk-ball"></b></div><button type="button" class="tk-play" data-play="duration" title="Play a move this long (P)" aria-label="Play ${esc(t.name)}">▶</button>`;
    case "fade": return bezierOf(v) ? curve(t, v) + `<div class="tk-fade" data-o="fade" style="background:${esc(fadeOf(t, v))}"></div>` : `<div class="tk-fade" data-o="fade"></div>`;
    case "shadow": return `<div class="tk-ring" data-o="draw" style="box-shadow:${esc(withColours(v))}"></div>`;
    case "opacity": return `<div class="tk-opacity" data-o="draw"><i style="opacity:${esc(v)}"></i></div>`;
    case "step": return `<div class="tk-ruler" data-o="draw"></div>`;
    case "condition": return `<div class="tk-seg" role="group" aria-label="${esc(t.name)} in the frames">${["auto", "on", "off"].map((k) => `<button type="button" data-cond="${k}" aria-pressed="${(ctx.conditions()[t.value] || "auto") === k}">${{ auto: "Auto", on: "On", off: "Off" }[k]}</button>`).join("")}</div>`;
    case "number": return t.list === 4 && /curve/.test(t.name) ? curve(t, v) : "";
    default: return "";
  }
}
/** an easing as a curve in a square, its two handles draggable */
function curve(t, v) {
  const b = bezierOf(v) || [0, 0, 1, 1], S = 96, P = 12, X = (x) => P + x * S, Y = (y) => P + S - y * S;
  return `<svg class="tk-curve" data-o="curve" viewBox="0 0 ${S + 2 * P} ${S + 2 * P}" role="img" aria-label="${esc(t.name)}: ${esc(v)}">
    <rect x="${P}" y="${P}" width="${S}" height="${S}" class="box"/>
    <line x1="${X(0)}" y1="${Y(0)}" x2="${X(b[0])}" y2="${Y(b[1])}" class="arm"/><line x1="${X(1)}" y1="${Y(1)}" x2="${X(b[2])}" y2="${Y(b[3])}" class="arm"/>
    <path d="M${X(0)},${Y(0)} C${X(b[0])},${Y(b[1])} ${X(b[2])},${Y(b[3])} ${X(1)},${Y(1)}" class="line"/>
    ${t.editable ? `<circle cx="${X(b[0])}" cy="${Y(b[1])}" r="5" class="hd" data-hd="0"/><circle cx="${X(b[2])}" cy="${Y(b[3])}" r="5" class="hd" data-hd="1"/>` : ""}
    <circle cx="${X(0)}" cy="${Y(0)}" r="3.5" class="dot" data-o="dot"/>
  </svg><button type="button" class="tk-play" data-play="curve" title="Play the curve (P)" aria-label="Play ${esc(t.name)}">▶</button>`;
}
/** a fade drawn from its curve: clear to its colour in its stops, full at its reach */
function fadeOf(t, v) {
  const b = bezierOf(v) || [0.5, 0, 0.5, 1], ex = t.extra || {};
  const n = ex.stops || 16, reach = ex.reach ?? 1, c = (ex.color && (colourOf("--c-" + ex.color) || ex.color)) || "#000000";
  const hex = String(c).replace("#", ""), rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
  const stops = [];
  for (let i = 0; i <= n; i++) { const x = i / n; stops.push(`rgb(${rgb.join(" ")} / ${round3(ease(b, x))}) ${round3(x * reach * 100)}%`); }
  return `linear-gradient(to bottom, ${stops.join(", ")})`;
}

function row(g, t, ctx) {
  return `<div class="tk-sys tk-sys--${esc(g.kind)}${t.moved ? " is-moved" : ""}" data-group="${esc(g.id)}" data-name="${esc(t.name)}" data-kind="${esc(g.kind)}">
    <div class="tk-name"><b>${esc(t.name.replace(/^--/, ""))}</b><code>${esc(t.css || t.name)}</code><span class="tk-use">${esc(t.use || "")}</span></div>
    <div class="tk-show">${drawing(g, t, ctx)}</div>
    <div class="tk-now">${field(g, t)}${marks(t)}</div>
    <div class="tk-refused" data-o="refused" role="alert" hidden></div>
  </div>`;
}

/**
 * the groups drawn into their sections: ctx = { strip, sample(), face(), conditions(), setCondition(v, k), preview(),
 * refusal(key) } (tokens.js gives it). Called again when the info changes; a focused field keeps its text.
 */
export function drawSystem(root, groups, ctx) {
  const hosts = new Map(SECTIONS.map(([id]) => [id, root.querySelector(`#${id} .tk-sys-body`)]));
  const by = new Map();
  for (const g of groups) { const id = sectionOf(g.kind); if (!by.has(id)) by.set(id, []); by.get(id).push(g); }
  for (const [id, host] of hosts) {
    if (!host) continue;
    const list = by.get(id) || [];
    host.closest("section").hidden = !list.length;
    const active = host.contains(document.activeElement) ? document.activeElement : null;
    if (active) continue;                                                  // typing here: leave the rows as they are
    host.innerHTML = list.map((g) => `<div class="tk-sys-group" data-group="${esc(g.id)}">
      <h3>${esc(g.title)}${g.file ? ` <small>${esc(g.file)}</small>` : ""}${g.play ? ` <button type="button" class="tk-btn" data-play-group="${esc(g.id)}" title="Play it in the frames with the values shown (P)">▶ Play in the frames</button>` : ""}</h3>
      ${g.note ? `<p class="tk-note">${esc(g.note)}</p>` : ""}
      ${g.kind === "layer" ? layerStack(g) : ""}
      ${g.kind === "step" ? stepRuler(g) : ""}
      <div class="tk-rows">${(g.kind === "layer" ? [...g.tokens].sort((a, b) => (+b.value) - (+a.value)) : g.tokens).map((t) => row(g, t, ctx)).join("")}</div>
    </div>`).join("");
    for (const r of host.querySelectorAll(".tk-sys")) refused(r, ctx.refusal(r.dataset.name));
  }
}
/** the layers as cards stacked in their order, the highest on top */
function layerStack(g) {
  const list = [...g.tokens].sort((a, b) => (+a.value) - (+b.value));
  return `<div class="tk-stack" aria-hidden="true" style="height:${(list.length - 1) * 10 + 34}px">${list.map((t, i) => `<div class="tk-card" style="left:${i * 18}px;top:${(list.length - 1 - i) * 10}px;z-index:${i + 1}"><b>${esc(t.name.replace(/^--(z-)?/, ""))}</b> ${esc(t.value)}</div>`).join("")}</div>`;
}
/** the steps on a ruler of widths, the column's max included */
function stepRuler(g) {
  const list = g.tokens.map((t) => ({ t, px: pxOf(t.value) })).filter((x) => Number.isFinite(x.px));
  const max = Math.max(400, ...list.map((x) => x.px)) * 1.08;
  return `<div class="tk-steps" aria-hidden="true">${list.map(({ t, px }) => `<span style="left:${(px / max) * 100}%" data-step="${esc(t.name)}"><b>${esc(t.name.replace(/^--/, ""))}</b>${esc(t.value)} · ${Math.round(px)}px</span>`).join("")}</div>`;
}
export function refused(rowEl, r) {
  const box = rowEl.querySelector('[data-o="refused"]'); if (!box) return;
  if (r) { box.hidden = false; box.innerHTML = `<b>The site's tokens build refuses it</b>, so it is not in the prototype:<pre>${esc(r.message)}</pre><button type="button" class="tk-link" data-dismiss="1">Put it back (Esc)</button>`; rowEl.classList.add("is-tried"); }
  else { box.hidden = true; box.textContent = ""; rowEl.classList.remove("is-tried"); }
}

/** a curve's drawing moved to a new easing (a drag, a typed value), without drawing the row again */
export function redrawCurve(svg, b) {
  const S = 96, P = 12, X = (x) => P + x * S, Y = (y) => P + S - y * S;
  const [a1, a2] = svg.querySelectorAll(".arm");
  a1.setAttribute("x2", X(b[0])); a1.setAttribute("y2", Y(b[1])); a2.setAttribute("x2", X(b[2])); a2.setAttribute("y2", Y(b[3]));
  svg.querySelector(".line").setAttribute("d", `M${X(0)},${Y(0)} C${X(b[0])},${Y(b[1])} ${X(b[2])},${Y(b[3])} ${X(1)},${Y(1)}`);
  const [h0, h1] = svg.querySelectorAll(".hd");
  if (h0) { h0.setAttribute("cx", X(b[0])); h0.setAttribute("cy", Y(b[1])); h1.setAttribute("cx", X(b[2])); h1.setAttribute("cy", Y(b[3])); }
}
/** the curve's point from its handle under the pointer (x held in 0…1) */
export function handleAt(svg, e) {
  const r = svg.getBoundingClientRect(), k = (96 + 24) / r.width;
  const x = ((e.clientX - r.left) * k - 12) / 96, y = (96 - ((e.clientY - r.top) * k - 12)) / 96;
  return [round3(Math.min(1, Math.max(0, x))), round3(Math.min(2, Math.max(-1, y)))];
}
export { bezierText, fadeOf };

/** ▶: a dot along a curve (and a ball along a track) for the time given, eased by the curve; resolves when done */
export function playCurve(rowEl, b, seconds) {
  const dot = rowEl.querySelector('[data-o="dot"]'), ball = rowEl.querySelector(".tk-ball");
  const S = 96, P = 12, t0 = performance.now(), ms = Math.max(50, seconds * 1000);
  rowEl.dataset.playing = "1";
  return new Promise((done) => {
    const tick = () => {
      const x = Math.min(1, (performance.now() - t0) / ms), y = ease(b, x);
      if (dot) { dot.setAttribute("cx", P + x * S); dot.setAttribute("cy", P + S - y * S); }
      if (ball) ball.style.left = `calc(${round3(y * 100)}% - 6px)`;
      rowEl.dataset.progress = round3(y);
      if (x < 1) requestAnimationFrame(tick); else { delete rowEl.dataset.playing; done(); }
    };
    requestAnimationFrame(tick);
  });
}

/** a group's settings as the page's function takes them: an object built from each token's path (lists as numbers) */
export function settingsOf(g, values = {}) {
  const out = {};
  for (const t of g.tokens) {
    if (!t.path) continue;
    const v = values[t.name] ?? t.value;
    const val = t.list ? String(v).split(/[\s,]+/).filter(Boolean).map(Number) : t.number ? Number(v) : v;
    let o = out;
    t.path.slice(0, -1).forEach((k) => { o = o[k] ??= {}; });
    o[t.path.at(-1)] = val;
  }
  return out;
}

/** a value put into the prototype: { ok } | { ok: false, message } */
export async function commitValue(g, t, value) {
  const token = g.kind === "step" ? { kind: "step", name: t.name.replace(/^--/, ""), value } : { kind: "value", name: t.name, value };
  const label = `${t.name}: ${t.site ?? t.value} → ${value}`;
  const res = await app.proto.edit([{ kind: "style", scope: "token", token, label }], { label });
  if (res && res.ok !== false) toast(`${label} · in the prototype`, { ms: 2200 });
  return res || { ok: false, message: "no answer" };
}
