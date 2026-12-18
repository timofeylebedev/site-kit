// The properties of canvas objects (CONTRACTS.md §13 «The Design tab and objects»; comments 17, 33): when objects are
// selected and no element is, the Design tab (the panels' design.js) gives its body to `props.render(el, objects)`.
// Position and size, a frame's presets (the site's screens, as Figma's frame presets) and its site page, a section's
// name and fill, a shape's fill and stroke, a line's ends, a text's type. Every change is one step (canvas ops).
// The controls are the panels' (app/controls.js) when they are there, else the canvas's own dropdown and a hex field.
import { app, esc } from "../state.js";
import { dropdown } from "./menu.js";
import { presetOf } from "./model.js";

let ctl = null;
import("../controls.js").then((m) => { ctl = m; }).catch(() => {});

const TYPE = { frame: "Frame", section: "Section", element: "Loose element", rect: "Rectangle", ellipse: "Ellipse", polygon: "Polygon", star: "Star", line: "Line", arrow: "Arrow", path: "Path", text: "Text", note: "Note", image: "Image", video: "Video", free: "Claude's object" };
const same = (objs, k) => { const v = objs[0]?.[k]; return objs.every((o) => o[k] === v) ? v : undefined; };

function field(label, key, value, { mixed = false, unit = "", title = "" } = {}) {
  return `<label class="pf" title="${esc(title || label)}"><span class="pf-l" data-scrub="${esc(key)}">${esc(label)}</span><input type="text" inputmode="decimal" data-k="${esc(key)}" value="${mixed ? "" : esc(value ?? "")}" placeholder="${mixed ? "Mixed" : ""}" aria-label="${esc(title || label)}">${unit ? `<i>${esc(unit)}</i>` : ""}</label>`;
}
function select(label, key, value, options, { mixed = false } = {}) {
  const cur = options.find((o) => String(o.value) === String(value));
  return `<div class="pf pf-sel"><span class="pf-l">${esc(label)}</span><button type="button" class="pselect" data-sel="${esc(key)}" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(label)}">${esc(mixed ? "Mixed" : cur ? cur.label : value ?? "—")}<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.3"/></svg></button></div>`;
}
function colour(label, key, value, { mixed = false } = {}) {
  const v = mixed ? "" : value || "";
  return `<div class="pf pf-col"><span class="pf-l">${esc(label)}</span><button type="button" class="pchip" data-col="${esc(key)}" style="--c:${esc(v || "transparent")}" aria-label="${esc(label)} colour"></button><input type="text" data-k="${esc(key)}" data-str="1" value="${esc(v)}" placeholder="${mixed ? "Mixed" : "none"}" aria-label="${esc(label)}"></div>`;
}

export const props = {
  /** draw the properties of these objects into el (the Design tab's body) */
  render(el, objects) {
    const C = app.canvas;
    const objs = objects.map((o) => C.byId(o.id) || o);
    if (!objs.length) { el.innerHTML = ""; return; }
    const one = objs.length === 1 ? objs[0] : null;
    const types = [...new Set(objs.map((o) => o.type))];
    const t = types.length === 1 ? types[0] : null;
    const box = (o) => C.boxOf(o);
    const bx = (k) => { const v = box(objs[0])[k]; return objs.every((o) => Math.round(box(o)[k]) === Math.round(v)) ? Math.round(v) : undefined; };
    let h = `<div class="props" data-props="${esc(t || "mixed")}">`;
    h += `<div class="pr-head"><b>${esc(one ? C.nameOf(one) : `${objs.length} objects`)}</b><span>${esc(t ? TYPE[t] || t : "Mixed")}</span></div>`;
    h += `<section class="pr"><h4>Position</h4><div class="pr-row">${field("X", "x", bx("x"), { mixed: bx("x") == null })}${field("Y", "y", bx("y"), { mixed: bx("y") == null })}</div>`;
    h += `<div class="pr-row">${field("W", "w", bx("w"), { mixed: bx("w") == null, title: "Width" })}${field("H", "h", bx("h"), { mixed: bx("h") == null, title: "Height" })}</div></section>`;
    if (t === "frame") {
      const sizes = app.state.sizes || [];
      const opts = [...sizes.map((z) => ({ value: `${z.w}x${z.h}`, label: `${z.w} × ${z.h}` })), { value: "", label: "Custom" }];
      const pre = one ? presetOf(one.w, one.h, sizes) || "" : same(objs, "preset");
      h += `<section class="pr"><h4>Frame</h4>${select("Screen", "preset", pre, opts, { mixed: pre === undefined })}`;
      if (one && one.src?.page != null) h += select("Page", "page", one.src.page, app.state.pages.filter((p) => !p.status).map((p) => ({ value: p.path, label: `${p.title || "Home"} /${p.path}` })));
      if (one && one.src?.draft) h += `<p class="pr-note">Claude's draft ${esc(one.src.draft)}</p>`;
      if (one && one.src?.set) h += `<p class="pr-note">Component set ${esc(one.src.set)}</p>`;
      if (one) { const f = app.board.byId(one.id); if (f && f.path && f.path !== f.page) h += `<p class="pr-note">Now at /${esc(f.path)}</p>`; }
      h += `</section>`;
    }
    if (t === "element" && one) h += `<section class="pr"><h4>Loose element</h4><p class="pr-note">Drawn by /${esc(one.src?.page ?? "")}'s CSS${one.src?.anchor ? ", from its place there" : ""}. Drag it onto a frame to put it into that page.</p></section>`;
    if (t === "section") h += `<section class="pr"><h4>Section</h4>${one ? `<label class="pf pf-wide"><span class="pf-l">Name</span><input type="text" data-k="name" data-str="1" value="${esc(one.name || "")}" aria-label="Name"></label>` : ""}${colour("Fill", "fill", same(objs, "fill"), { mixed: same(objs, "fill") === undefined })}</section>`;
    if (["rect", "ellipse", "polygon", "star"].includes(t)) {
      h += `<section class="pr"><h4>Fill and stroke</h4>${colour("Fill", "fill", same(objs, "fill"), { mixed: same(objs, "fill") === undefined })}${colour("Stroke", "stroke", same(objs, "stroke"), { mixed: same(objs, "stroke") === undefined })}<div class="pr-row">${field("Width", "strokeWidth", same(objs, "strokeWidth") ?? 0, { title: "Stroke width" })}${t === "rect" ? field("Radius", "radius", same(objs, "radius") ?? 0) : ""}${t === "polygon" || t === "star" ? field(t === "star" ? "Points" : "Sides", "sides", same(objs, "sides") ?? (t === "star" ? 5 : 3)) : ""}${t === "star" ? field("Ratio", "ratio", same(objs, "ratio") ?? 0.45, { title: "Inner radius, 0–1" }) : ""}</div></section>`;
    }
    if (t === "line" || t === "arrow" || t === "path") {
      h += `<section class="pr"><h4>Stroke</h4>${colour("Colour", "stroke", same(objs, "stroke") || "#e8e8ea")}<div class="pr-row">${field("Width", "strokeWidth", same(objs, "strokeWidth") ?? 2)}</div>`;
      if (t !== "path") h += select("Ends", "head", same(objs, "head") || (t === "arrow" ? "end" : "none"), [{ value: "none", label: "No arrowheads" }, { value: "end", label: "At the end" }, { value: "start", label: "At the start" }, { value: "both", label: "At both ends" }]);
      if (one && t !== "path") h += `<label class="pf pf-wide"><span class="pf-l">Label</span><input type="text" data-k="label" data-str="1" value="${esc(one.label || "")}" aria-label="Label"></label>`;
      h += `</section>`;
    }
    if (t === "text") {
      h += `<section class="pr"><h4>Text</h4><div class="pr-row">${field("Size", "size", same(objs, "size") ?? 24)}</div>${select("Weight", "weight", same(objs, "weight") ?? 400, [300, 400, 500, 600, 700].map((w) => ({ value: w, label: String(w) })))}${select("Align", "align", same(objs, "align") || "left", ["left", "center", "right"].map((a) => ({ value: a, label: a })))}${colour("Colour", "color", same(objs, "color") || "#e8e8ea")}</section>`;
    }
    if (t === "note") h += `<section class="pr"><h4>Note</h4>${colour("Colour", "color", same(objs, "color") || "#ffe27a")}</section>`;
    h += `<section class="pr pr-flags"><button type="button" class="pbtn" data-flag="locked" aria-pressed="${objs.every((o) => o.locked)}">${objs.every((o) => o.locked) ? "Unlock" : "Lock"}<i>⇧⌘L</i></button><button type="button" class="pbtn" data-flag="hidden">Hide<i>⇧⌘H</i></button></section></div>`;
    el.innerHTML = h;
    wire(el, objs);
  },
};

function wire(el, objs) {
  const C = app.canvas;
  const commit = (fields, label) => {
    const ops = objs.map((o) => {
      const f = { ...fields };
      // a frame's or a shape's size and place go through its box (a line moves its points)
      if (("x" in f || "y" in f) && o.points) { const b = C.boxOf(o), dx = (f.x ?? b.x) - b.x, dy = (f.y ?? b.y) - b.y; f.points = o.points.map((p) => [p[0] + dx, p[1] + dy]); }
      if (o.type === "frame" && ("w" in f || "h" in f)) f.preset = presetOf(f.w ?? o.w, f.h ?? o.h, app.state.sizes) || null;
      return { set: { id: o.id, ...f } };
    });
    C.commit(ops, label).then(() => { if (el.isConnected) props.render(el, objs); });
  };
  const num = (v) => (v === "" || v == null || Number.isNaN(+v) ? null : +v);
  for (const inp of el.querySelectorAll("input[data-k]")) {
    const k = inp.dataset.k, str = !!inp.dataset.str;
    const apply = () => {
      const v = str ? inp.value.trim() : num(inp.value);
      if (v == null || (!str && objs.every((o) => o[k] === v)) || (str && objs.every((o) => (o[k] || "") === v))) return;
      const nice = { x: "X", y: "Y", w: "width", h: "height", strokeWidth: "stroke width" }[k] || k;
      commit({ [k]: str ? v || null : Math.round(v * 100) / 100 }, `${objs.length === 1 ? C.nameOf(objs[0]) : objs.length + " objects"}: ${nice} → ${v || "none"}`);
    };
    inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { apply(); inp.blur(); } if (e.key === "Escape") inp.blur(); if (!str && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); inp.value = (num(inp.value) || 0) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1); apply(); } });
    inp.addEventListener("change", apply);
  }
  // a label dragged sideways changes its number (Figma's scrubbing)
  for (const l of el.querySelectorAll("[data-scrub]")) {
    l.addEventListener("pointerdown", (e) => {
      const inp = l.parentElement.querySelector("input"), v0 = num(inp.value); if (v0 == null) return;
      e.preventDefault(); const x0 = e.clientX;
      const move = (ev) => { inp.value = Math.round(v0 + (ev.clientX - x0) * (ev.shiftKey ? 10 : 1) / 2); };
      const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); if (num(inp.value) !== v0) inp.dispatchEvent(new Event("change")); };
      addEventListener("pointermove", move); addEventListener("pointerup", up);
    });
  }
  for (const b of el.querySelectorAll("[data-sel]")) {
    b.addEventListener("click", () => {
      const k = b.dataset.sel, o = objs[0];
      let options = [];
      if (k === "preset") options = [...(app.state.sizes || []).map((z) => ({ value: `${z.w}x${z.h}`, label: `${z.w} × ${z.h}` }))];
      if (k === "page") options = app.state.pages.filter((p) => !p.status).map((p) => ({ value: p.path, label: `${p.title || "Home"}  /${p.path}` }));
      if (k === "weight") options = [300, 400, 500, 600, 700].map((w) => ({ value: w, label: String(w) }));
      if (k === "align") options = ["left", "center", "right"].map((a) => ({ value: a, label: a }));
      if (k === "head") options = [{ value: "none", label: "No arrowheads" }, { value: "end", label: "At the end" }, { value: "start", label: "At the start" }, { value: "both", label: "At both ends" }];
      const pick = (v) => {
        if (k === "preset") { const [w, h] = String(v).split("x").map(Number); commit({ w, h, preset: v }, `${objs.length === 1 ? C.nameOf(o) : "frames"} → ${w} × ${h}`); }
        else if (k === "page") commit({ src: { ...o.src, page: v }, path: null }, `${C.nameOf(o)} → /${v}`);
        else commit({ [k]: k === "weight" ? +v : v }, `${k} → ${v}`);
      };
      const cur = k === "preset" ? presetOf(o.w, o.h, app.state.sizes) : k === "page" ? o.src?.page : o[k];
      if (ctl?.openList) ctl.openList(b, { items: options, value: cur, onPick: (v) => pick(v), title: b.getAttribute("aria-label") });
      else dropdown(b, options.map((x) => ({ label: x.label, checked: String(x.value) === String(cur), run: () => pick(x.value) })), { label: b.getAttribute("aria-label") });
    });
  }
  for (const b of el.querySelectorAll("[data-col]")) {
    b.addEventListener("click", () => {
      const k = b.dataset.col, inp = el.querySelector(`input[data-k="${k}"]`);
      if (ctl?.openColour) ctl.openColour(b, { value: inp.value || "#d9d9d9", onInput: (v) => { b.style.setProperty("--c", v); }, onPick: (v) => { inp.value = v; inp.dispatchEvent(new Event("change")); } });
      else { inp.focus(); inp.select(); }
    });
  }
  for (const b of el.querySelectorAll("[data-flag]")) b.addEventListener("click", () => {
    const k = b.dataset.flag, v = !objs.every((o) => o[k]);
    commit({ [k]: v ? true : null }, `${v ? (k === "locked" ? "Locked" : "Hid") : k === "locked" ? "Unlocked" : "Showed"} ${objs.length === 1 ? C.nameOf(objs[0]) : objs.length + " objects"}`);
  });
}
