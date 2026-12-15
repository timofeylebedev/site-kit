// The panels' own controls (CONTRACTS.md §13 «The Design tab and objects»; Tim's comment 11: every control custom, no
// native <select>, no native colour picker). The Design tab, Layers, Components, Data and the canvas's object
// properties (app/canvas/props.js) all draw with these, so the right panel reads as one panel.
//
//   selectHTML({ value, options, aria, mixed, cls })      a button that shows the chosen option and opens a list
//   wireSelect(btn, { options, onChange, onPreview })      …and what it does (↑↓ on the closed button step through)
//   openList(from, { items, value, onPick, onPreview, title, onClose })   a list popover: ↑↓, Home/End, Enter, Esc,
//                                                          typing a letter jumps; groups by `group`; hovering previews
//   openColour(from, { value, onInput, onPick, onClose })  an HSV picker: a saturation × value square, hue and alpha
//                                                          bars, a hex field; all custom, drawn with gradients
//   scrub(label, { onStep(k, ev), onEnd(moved) })          drag a label sideways, a step every 6px (⇧: three)
//   popover(from, html, { cls, onClose })                  the popover itself (one at a time); closePopover()
//
// options / items: [{ value, label, html?, hint?, group?, disabled? }] or plain strings.
import { esc } from "./state.js";

let sheet = false;
function ensureSheet() {
  if (sheet) return; sheet = true;
  const l = document.createElement("link"); l.rel = "stylesheet"; l.href = (window.STUDIO_ROUTE || "/__studio/") + "app/controls.css";
  document.head.appendChild(l);
}

const norm = (o) => (typeof o === "string" ? { value: o, label: o } : Array.isArray(o) ? { value: o[0], label: o[1] ?? o[0] } : o);
const CHEV = `<svg class="ctl-chev" viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>`;

/** the closed select: a button with the chosen option's label (or «Mixed») and a chevron */
export function selectHTML({ value, options, aria = "", mixed = false, cls = "", attrs = "" }) {
  ensureSheet();
  const list = options.map(norm);
  const cur = list.find((o) => String(o.value) === String(value));
  const text = mixed ? "Mixed" : cur ? cur.label : value == null || value === "" ? "—" : String(value);
  return `<button type="button" class="ctl-select ${cls}" data-ctl="select" data-value="${esc(mixed ? "" : value ?? "")}" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(aria)}${aria ? ": " : ""}${esc(text)}" ${attrs}><span class="ctl-select__v${mixed ? " is-mixed" : ""}">${esc(text)}</span>${CHEV}</button>`;
}

/** what a select does: a click or ⌥↓/Enter/Space opens its list; ↑↓ on the closed button step through the options */
export function wireSelect(btn, { options, onChange, onPreview }) {
  const list = options.map(norm).filter((o) => !o.disabled);
  const open = () => {
    btn.setAttribute("aria-expanded", "true");
    openList(btn, { items: list, value: btn.dataset.value, onPick: (v) => { if (String(v) !== btn.dataset.value) onChange(v); }, onPreview, onClose: () => btn.setAttribute("aria-expanded", "false"), width: btn.offsetWidth });
  };
  btn.addEventListener("click", open);
  btn.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey) return;
    if (e.key === "ArrowDown" && e.altKey || e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); open(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); e.stopPropagation();
      const i = list.findIndex((o) => String(o.value) === btn.dataset.value);
      const n = list[Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i) + (e.key === "ArrowDown" ? 1 : -1)))];
      if (n && String(n.value) !== btn.dataset.value) onChange(n.value);
    }
  });
  return { open };
}

// ── the popover: one at a time ──
let pop = null;
export function closePopover(back = true) {
  if (!pop) return;
  const { el, from, onClose } = pop; pop = null;
  el.remove(); removeEventListener("pointerdown", outside, true); removeEventListener("blur", blurOut);
  try { onClose?.(); } catch (e) { console.error(e); }
  if (back && from && from.isConnected) from.focus({ preventScroll: true });
}
const outside = (e) => { if (pop && !pop.el.contains(e.target) && !pop.from.contains(e.target)) closePopover(false); };
const blurOut = () => closePopover(false);
export const popoverOpen = () => !!pop;

export function popover(from, html, { cls = "", onClose, place = "below" } = {}) {
  ensureSheet();
  closePopover(false);
  const el = document.createElement("div");
  el.className = "ctl-pop " + cls; el.setAttribute("role", "dialog");
  el.innerHTML = html;
  document.body.appendChild(el);
  position(el, from, place);
  // keys inside are the popover's: the board's window keys (Tab, Enter, arrows, letters) never see them
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePopover(); return; }
    if (!e.metaKey && !e.ctrlKey) e.stopPropagation();
  });
  el.addEventListener("pointerdown", (e) => e.stopPropagation());
  pop = { el, from, onClose };
  setTimeout(() => { if (pop?.el === el) { addEventListener("pointerdown", outside, true); addEventListener("blur", blurOut); } }, 0);
  return el;
}
function position(el, from, place) {
  const r = from.getBoundingClientRect();
  const h = el.offsetHeight, w = el.offsetWidth;
  let top = place === "right" ? r.top : r.bottom + 4;
  let left = place === "right" ? r.right + 6 : r.left;
  if (top + h > innerHeight - 8) top = Math.max(8, place === "right" ? innerHeight - h - 8 : r.top - h - 4);
  if (left + w > innerWidth - 8) left = Math.max(8, place === "right" ? r.left - w - 6 : r.right - w);
  el.style.top = Math.round(top) + "px"; el.style.left = Math.round(left) + "px";
}

/** a list: items grouped by `group` (a heading each), the chosen one marked; hovering or moving onto one previews it */
export function openList(from, { items, value, onPick, onPreview, onClose, title = "", width = 0, cls = "" }) {
  const list = items.map(norm);
  let html = title ? `<div class="ctl-lh">${esc(title)}</div>` : "", group = null;
  list.forEach((o, i) => {
    if (o.group !== undefined && o.group !== group) { group = o.group; if (group) html += `<div class="ctl-lh">${esc(group)}</div>`; }
    html += `<button type="button" role="option" data-i="${i}" aria-selected="${String(o.value) === String(value)}"${o.disabled ? " disabled" : ""}${o.title ? ` title="${esc(o.title)}"` : ""}>${o.html || `<span class="ctl-l">${esc(o.label)}</span>`}${o.hint != null ? `<span class="ctl-hint">${esc(o.hint)}</span>` : ""}</button>`;
  });
  let picked = false;
  const el = popover(from, `<div class="ctl-list" role="listbox">${html}</div>`, { cls: "ctl-pop--list " + cls, onClose: () => { if (!picked) onPreview?.(null); onClose?.(); } });
  if (width) el.style.minWidth = width + "px";
  position(el, from, "below");
  const bs = [...el.querySelectorAll("button[data-i]")].filter((b) => !b.disabled);
  const pick = (b) => { picked = true; const v = list[+b.dataset.i].value; closePopover(); onPick(v); };
  bs.forEach((b, i) => {
    b.addEventListener("click", () => pick(b));
    const pv = () => onPreview?.(list[+b.dataset.i].value);
    b.addEventListener("pointerenter", pv); b.addEventListener("focus", pv);
    b.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); bs[(i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length].focus(); }
      else if (e.key === "Home") { e.preventDefault(); bs[0].focus(); }
      else if (e.key === "End") { e.preventDefault(); bs[bs.length - 1].focus(); }
      else if (e.key === "Tab") { e.preventDefault(); closePopover(); }
      else if (e.key.length === 1 && /\S/.test(e.key)) {             // a letter jumps to the next option it starts
        const k = e.key.toLowerCase(), n = bs.length;
        for (let j = 1; j <= n; j++) { const c = bs[(i + j) % n]; if ((c.textContent || "").trim().toLowerCase().startsWith(k)) { c.focus(); break; } }
      }
    });
  });
  el.querySelector(".ctl-list").addEventListener("pointerleave", () => onPreview?.(null));
  (el.querySelector('[aria-selected="true"]:not([disabled])') || bs[0])?.focus({ preventScroll: false });
  return el;
}

// ── colour ──
export function parseColour(s) {
  s = String(s || "").trim();
  let m = /^#?([\da-f]{3,4})$/i.exec(s);
  if (m) { const h = m[1]; return parseColour("#" + [...h].map((c) => c + c).join("")); }
  m = /^#?([\da-f]{6})([\da-f]{2})?$/i.exec(s);
  if (m) { const n = parseInt(m[1], 16); return { r: n >> 16 & 255, g: n >> 8 & 255, b: n & 255, a: m[2] ? Math.round(parseInt(m[2], 16) / 2.55) / 100 : 1 }; }
  m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/i.exec(s);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] == null ? 1 : /%$/.test(m[4]) ? parseFloat(m[4]) / 100 : +m[4] };
  return null;
}
export function hexOfRgb({ r, g, b, a = 1 }) {
  const h = (x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0");
  return "#" + h(r) + h(g) + h(b) + (a < 1 ? h(a * 255) : "");
}
export function rgbToHsv({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
}
export function hsvToRgb({ h, s, v }) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return { r: f(5) * 255, g: f(3) * 255, b: f(1) * 255 };
}

/** an HSV picker: the square (saturation → right, value → up), the hue bar, the alpha bar, a hex field */
export function openColour(from, { value = "#000000", onInput, onPick, onClose, title = "" } = {}) {
  const c0 = parseColour(value) || { r: 0, g: 0, b: 0, a: 1 };
  let hsv = rgbToHsv(c0), a = c0.a ?? 1, done = false;
  const el = popover(from, `<div class="ctl-colour">${title ? `<div class="ctl-lh">${esc(title)}</div>` : ""}
    <div class="ctl-sv" tabindex="0" role="slider" aria-label="Saturation and brightness (arrows move)"><i class="ctl-knob"></i></div>
    <div class="ctl-bar ctl-hue" tabindex="0" role="slider" aria-label="Hue" aria-valuemin="0" aria-valuemax="360"><i class="ctl-knob"></i></div>
    <div class="ctl-bar ctl-alpha" tabindex="0" role="slider" aria-label="Opacity" aria-valuemin="0" aria-valuemax="100"><i class="ctl-knob"></i></div>
    <div class="ctl-crow"><span class="ctl-cnow"></span><input type="text" class="ctl-hex" spellcheck="false" aria-label="Hex" autocomplete="off"><button type="button" class="ctl-ok">Use</button></div></div>`,
  { cls: "ctl-pop--colour", onClose: () => { if (!done) onInput?.(null); onClose?.(); } });
  const sv = el.querySelector(".ctl-sv"), hue = el.querySelector(".ctl-hue"), alpha = el.querySelector(".ctl-alpha"), hex = el.querySelector(".ctl-hex"), now = el.querySelector(".ctl-cnow");
  const cur = () => hexOfRgb({ ...hsvToRgb(hsv), a: Math.round(a * 100) / 100 });
  const draw = (typed = false) => {
    const pure = hexOfRgb(hsvToRgb({ h: hsv.h, s: 1, v: 1 })), rgb = hexOfRgb(hsvToRgb(hsv));
    sv.style.setProperty("--hue", pure);
    sv.querySelector("i").style.cssText = `left:${hsv.s * 100}%;top:${(1 - hsv.v) * 100}%`;
    hue.querySelector("i").style.left = `${hsv.h / 360 * 100}%`; hue.setAttribute("aria-valuenow", Math.round(hsv.h));
    alpha.style.setProperty("--rgb", rgb);
    alpha.querySelector("i").style.left = `${a * 100}%`; alpha.setAttribute("aria-valuenow", Math.round(a * 100));
    now.style.setProperty("--c", cur());
    if (!typed) hex.value = cur();
  };
  const changed = () => { draw(); onInput?.(cur()); };
  const drag = (box, fn) => box.addEventListener("pointerdown", (e) => {
    e.preventDefault(); box.setPointerCapture(e.pointerId); box.focus({ preventScroll: true });
    const at = (ev) => { const r = box.getBoundingClientRect(); fn(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height))); changed(); };
    at(e);
    const mv = (ev) => at(ev), up = () => { box.removeEventListener("pointermove", mv); box.removeEventListener("pointerup", up); };
    box.addEventListener("pointermove", mv); box.addEventListener("pointerup", up);
  });
  drag(sv, (x, y) => { hsv = { ...hsv, s: x, v: 1 - y }; });
  drag(hue, (x) => { hsv = { ...hsv, h: x * 360 }; });
  drag(alpha, (x) => { a = Math.round(x * 100) / 100; });
  const keys = (box, fn) => box.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d) { e.preventDefault(); fn(d[0] * (e.shiftKey ? 10 : 1), d[1] * (e.shiftKey ? 10 : 1)); changed(); }
    if (e.key === "Enter") { e.preventDefault(); finish(); }
  });
  keys(sv, (dx, dy) => { hsv = { ...hsv, s: Math.max(0, Math.min(1, hsv.s + dx / 100)), v: Math.max(0, Math.min(1, hsv.v - dy / 100)) }; });
  keys(hue, (dx) => { hsv = { ...hsv, h: (hsv.h + dx + 360) % 360 }; });
  keys(alpha, (dx) => { a = Math.max(0, Math.min(1, Math.round((a + dx / 100) * 100) / 100)); });
  hex.addEventListener("input", () => { const c = parseColour(hex.value); hex.classList.toggle("bad", !c); if (c) { hsv = rgbToHsv(c); a = c.a ?? 1; draw(true); onInput?.(cur()); } });
  hex.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); if (parseColour(hex.value)) finish(); } });
  const finish = () => { done = true; const v = cur(); closePopover(); onPick?.(v); };
  el.querySelector(".ctl-ok").addEventListener("click", finish);
  draw();
  sv.focus({ preventScroll: true });
  return el;
}

/** drag a label sideways to step a value: onStep(k) with the whole steps from the start (⇧: three a step) */
export function scrub(label, { onStart, onStep, onEnd, px = 6 }) {
  label.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    label.setPointerCapture(e.pointerId);
    const x0 = e.clientX; let last = 0;
    onStart?.();
    document.body.classList.add("ctl-scrubbing");
    const move = (ev) => { const k = Math.trunc((ev.clientX - x0) / px) * (ev.shiftKey ? 3 : 1); if (k === last) return; last = k; onStep(k, ev); };
    const up = () => { label.removeEventListener("pointermove", move); label.removeEventListener("pointerup", up); label.removeEventListener("pointercancel", up); document.body.classList.remove("ctl-scrubbing"); onEnd?.(last !== 0); };
    label.addEventListener("pointermove", move); label.addEventListener("pointerup", up); label.addEventListener("pointercancel", up);
  });
}

export const controls = { selectHTML, wireSelect, openList, openColour, popover, closePopover, scrub, parseColour, hexOfRgb };
