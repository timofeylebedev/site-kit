// The zoomable chart: many lines over the screen's width (or height), drawn as one SVG. The review page uses it for
// «Across the range», the responsive picture and the history; the studio uses it as the scale's editor, with ends
// that can be dragged. Plain ES module, no dependencies (report/build.mjs writes a classic copy for the page, which
// must open from file://).
//
// A scale slider and zoom (Ctrl/⌘ + scroll, a trackpad pinch, two fingers on a touch screen) magnify both axes around
// the pointer; drag to move; double-click to fit. Every line is named at its right end with its least and greatest
// value.
//
//   zchart(o) → element, with el._draw(), el._set(patch), el._dispose()
//   o: { id, series: [{ key, label, color, pts: [[x, y]], warn? }], log, logToggle, xNote, xTip, ticks, solid, marker,
//        unit, height, hint, env }
//   o.env: what the page lends it: { store: { get(k, d), set(k, v) }, tip: { show(event, html), hide() },
//          onLeave(fn), css(name) } (all optional; css reads the page's custom properties: --line, --faint, --muted,
//          --fg, --bg, --warn)
//   Editing (the studio; all optional):
//     o.handles  [{ key, x, y, color, title }]   points that drag up and down: o.onHandle(handle, y, phase) with phase
//                "start" | "move" | "end" (y in the chart's units, unsnapped); o.onHandleKey(handle, dir, big) for ↑ ↓
//     o.bounds   [{ key, x, label }]               vertical lines that drag sideways: o.onBound(bound, x, phase)
//     o.flags    [{ x, y0, y1, text }]            a mark between two values at x (a pair that breaks its least ratio)
//     o.onMarker(x, phase)                         the marker (o.marker) drags sideways too
//     o.xRange   [x0, x1]                         the x domain (else the series' own)
//     o.yRange   [y0, y1]                         the y domain (else the series' own; kept while editing)
//     o.onFocus(key)                               a line or a handle picked out (key) or let go (null)

const clampN = (v, a, b) => Math.min(b, Math.max(a, v));
const r1n = (v) => Math.round(v * 10) / 10;
const escH = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const elN = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };

function zchart(o) {
  const env = o.env || {};
  const store = env.store || { get: (k, d) => d, set() {} };
  const css = env.css || ((v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim());
  const showTip = (env.tip && env.tip.show) || (() => {}), hideTip = (env.tip && env.tip.hide) || (() => {});
  const editing = !!(o.handles || o.bounds || o.onMarker);
  const root = elN("div", "zchart");
  const saved = store.get("chart:" + o.id, {});
  const st = { k: 1, cu: 0.5, cv: 0.5, log: saved.log != null ? saved.log : !!o.log, off: new Set(saved.off || []), hi: null };
  root.innerHTML = `<div class="ctl">
    <label class="zoom">Scale <input type="range" min="1" max="16" step="0.05" value="1" aria-label="Scale of the chart"><output>1×</output></label>
    ${o.logToggle === false ? "" : `<label class="switch"><input type="checkbox" class="log"${st.log ? " checked" : ""}><span></span>Log scale</label>`}
    <button type="button" class="btn fit">Fit</button>
    <span class="hint">${escH(o.xNote ? o.xNote + " · " : "")}${o.hint != null ? escH(o.hint) : "Ctrl/⌘ + scroll or pinch to zoom · drag to move · double-click to fit"}</span></div>
    <div class="plot"><svg role="img" aria-label="${escH(o.series.map((s) => s.label).join(", "))}"></svg></div>
    <div class="legend"></div>`;
  const plot = root.querySelector(".plot"), svg = plot.querySelector("svg"), slider = root.querySelector(".zoom input"), outK = root.querySelector(".zoom output"), legend = root.querySelector(".legend");
  let series = [];
  const takeSeries = (ss) => { series = ss.map((s) => { const ys = s.pts.map((p) => p[1]); return { ...s, mn: Math.min(...ys), mx: Math.max(...ys) }; }); };
  takeSeries(o.series);
  let fx0, fx1;
  const xExt = () => { if (o.xRange) [fx0, fx1] = o.xRange; else { const allX = series.flatMap((s) => s.pts.map((p) => p[0])); fx0 = Math.min(...allX); fx1 = Math.max(...allX); } };
  xExt();
  let logFloor = 1;                                                      // a value ≤ 0 lies on the floor of a log scale
  const ty = (y) => st.log ? Math.log2(Math.max(y, logFloor)) : y;
  const uty = (t) => st.log ? 2 ** t : t;
  const yExt = () => {
    const vis = series.filter((s) => !st.off.has(s.key));
    let ys = (vis.length ? vis : series).flatMap((s) => s.pts.map((p) => p[1]));
    if (o.yRange) ys = ys.concat(o.yRange);
    if (st.log) { const pos = ys.filter((v) => v > 0); logFloor = 2 ** Math.floor(Math.log2(Math.max(1, Math.min(...pos)))); return [Math.log2(logFloor), Math.log2(Math.max(...ys) * 1.12)]; }
    return [0, Math.max(...ys) * 1.06 || 1];
  };
  let fy = yExt();
  const save = () => store.set("chart:" + o.id, { log: st.log, off: [...st.off] });
  const view = () => {
    const half = 0.5 / st.k;
    st.cu = clampN(st.cu, half, 1 - half); st.cv = clampN(st.cv, half, 1 - half);
    return { u0: st.cu - half, u1: st.cu + half, v0: st.cv - half, v1: st.cv + half };
  };
  let G = null;                                                           // the geometry of the last drawing
  const nice = (span, n) => { const raw = span / n, p = 10 ** Math.floor(Math.log10(raw || 1)), m = raw / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; };
  const valueAt = (s, x) => {
    const p = s.pts; if (!p.length) return null;
    if (x <= p[0][0]) return p[0][0] === x ? p[0][1] : null;
    for (let i = 1; i < p.length; i++) if (x <= p[i][0]) { const [a, va] = p[i - 1], [b2, vb] = p[i]; return va + (vb - va) * (x - a) / (b2 - a || 1); }
    return null;
  };
  function draw() {
    const W = Math.max(320, plot.clientWidth || 800);
    const labW = W < 640 ? Math.round(Math.min(190, W * 0.46)) : 230, L = 46, Rt = W - labW, T = editing ? 22 : 12;
    const vis = series.filter((s) => !st.off.has(s.key));
    const H = o.fill ? Math.max(200, plot.clientHeight || 300) : Math.max(o.height || 460, Math.min(1400, vis.length * 14 + 60));
    const Bt = H - 30;
    const { u0, u1, v0, v1 } = view();
    const xa = fx0 + u0 * (fx1 - fx0), xb = fx0 + u1 * (fx1 - fx0);
    const ya = fy[0] + v0 * (fy[1] - fy[0]), yb = fy[0] + v1 * (fy[1] - fy[0]);     // in the transformed space
    const X = (x) => L + ((x - xa) / (xb - xa || 1)) * (Rt - L);
    const Y = (y) => Bt - ((ty(y) - ya) / (yb - ya || 1)) * (Bt - T);
    const ix = (px) => xa + ((px - L) / (Rt - L)) * (xb - xa);
    const iy = (py) => uty(ya + ((Bt - py) / (Bt - T)) * (yb - ya));
    G = { W, H, L, Rt, T, Bt, X, Y, ix, iy, xa, xb };
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.style.height = H + "px";
    const line = css("--line"), faint = css("--faint"), muted = css("--muted"), warn = css("--warn") || "#ff5c5c";
    let s = `<defs><clipPath id="cl-${o.id}"><rect x="${L}" y="${T - 2}" width="${Rt - L}" height="${Bt - T + 4}"/></clipPath></defs>`;
    // y grid
    const yt = [];
    if (st.log) { for (let e = Math.floor(ya); e <= Math.ceil(yb); e++) { yt.push(2 ** e); if (yb - ya < 3) yt.push(2 ** e * 1.5); } }
    else { const sy = nice(yb - ya, 6); for (let v = Math.ceil(ya / sy) * sy; v <= yb + 1e-9; v += sy) yt.push(v); }
    yt.filter((v) => ty(v) >= ya - 1e-9 && ty(v) <= yb + 1e-9).forEach((v) => { s += `<line x1="${L}" x2="${Rt}" y1="${Y(v)}" y2="${Y(v)}" stroke="${line}"/><text x="${L - 6}" y="${Y(v) + 4}" fill="${faint}" font-size="11" text-anchor="end">${r1n(v)}</text>`; });
    // x grid: nice steps, and the named widths solid
    const sx = nice(xb - xa, W < 640 ? 4 : 8), xt = new Set();
    for (let v = Math.ceil(xa / sx) * sx; v <= xb + 1e-9; v += sx) xt.add(Math.round(v));
    (o.ticks || []).forEach((v) => { if (v >= xa && v <= xb) xt.add(v); });
    const solid = new Set(o.solid || []), named = new Set(o.ticks || []);
    // the named widths are always labelled; a plain step only where it does not crowd one
    const namedPx = [...named].filter((v) => v >= xa && v <= xb).map(X);
    let lastX = -99;
    [...xt].sort((a, b) => a - b).forEach((v) => {
      const px = X(v), isNamed = named.has(v);
      s += `<line x1="${px}" x2="${px}" y1="${T}" y2="${Bt}" stroke="${line}" stroke-dasharray="${solid.has(v) ? "0" : "2 4"}"/>`;
      if ((isNamed && px - lastX > 26) || (px - lastX > 36 && namedPx.every((q) => Math.abs(q - px) > 36))) { s += `<text x="${px}" y="${Bt + 18}" fill="${isNamed ? muted : faint}" font-size="11" text-anchor="middle">${v}</text>`; lastX = px; }
    });
    // the bounds (the studio: the range's ends, draggable sideways)
    (o.bounds || []).forEach((b) => {
      if (b.x < xa || b.x > xb) return;
      const px = X(b.x);
      s += `<g class="bd${drag && drag.bound === b.key ? " on" : ""}" data-b="${escH(b.key)}" tabindex="0" role="slider" aria-label="${escH(b.label)}" aria-valuenow="${b.x}"><line x1="${px}" x2="${px}" y1="${T}" y2="${Bt}" stroke="${muted}" stroke-width="1.5" stroke-dasharray="6 3"/><rect class="grip" x="${px - 6}" y="${T}" width="12" height="${Bt - T}" fill="transparent"/><text x="${px}" y="${T - 8}" fill="${muted}" font-size="10.5" text-anchor="middle">${escH(b.label)} ${b.x}</text></g>`;
    });
    if (o.marker != null && o.marker >= xa && o.marker <= xb) {
      const mx = X(o.marker);
      s += `<g class="mk" data-m="1"${o.onMarker ? ` tabindex="0" role="slider" aria-label="Screen width" aria-valuenow="${o.marker}"` : ""}><line x1="${mx}" x2="${mx}" y1="${T}" y2="${Bt}" stroke="${css("--fg")}" stroke-width="1.5"/>${o.onMarker ? `<rect class="grip" x="${mx - 6}" y="${T}" width="12" height="${Bt - T}" fill="transparent"/>` : ""}<text x="${mx + 4}" y="${T + 10}" fill="${css("--fg")}" font-size="11" font-weight="600">${o.marker}</text></g>`;
    }
    // the lines
    s += `<g clip-path="url(#cl-${o.id})">`;
    vis.forEach((se) => { s += `<path class="ln${se.warn ? " warn" : ""}" data-k="${escH(se.key)}" d="${se.pts.map((p, i) => (i ? "L" : "M") + X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1)).join("")}" fill="none" stroke="${se.color}" stroke-width="2.2" stroke-linejoin="round"${se.warn ? ` stroke-dasharray="6 3"` : ""}/>`; });
    // least and greatest of each line (shown when it is picked out)
    vis.forEach((se) => {
      const iMin = se.pts.findIndex((p) => p[1] === se.mn), iMax = se.pts.findIndex((p) => p[1] === se.mx);
      [[iMin, "least"], [iMax, "greatest"]].forEach(([i, w], n) => { if (i < 0 || (n && se.mn === se.mx)) return; const p = se.pts[i];
        s += `<g class="mm" data-k="${escH(se.key)}"><circle cx="${X(p[0])}" cy="${Y(p[1])}" r="4" fill="${se.color}" stroke="${css("--bg")}" stroke-width="1.5"/><text x="${X(p[0]) + 6}" y="${Y(p[1]) + (n ? -8 : 15)}" fill="${se.color}" font-size="11" font-weight="600">${w} ${r1n(p[1])} at ${p[0]}</text></g>`; });
    });
    // flags: a pair too close at one end
    (o.flags || []).forEach((f) => {
      if (f.x < xa || f.x > xb) return;
      const px = X(f.x), a = Y(f.y0), b = Y(f.y1);
      s += `<g class="flag"><title>${escH(f.text || "")}</title><line x1="${px + 9}" x2="${px + 9}" y1="${a}" y2="${b}" stroke="${warn}" stroke-width="2"/><line x1="${px + 5}" x2="${px + 9}" y1="${a}" y2="${a}" stroke="${warn}" stroke-width="2"/><line x1="${px + 5}" x2="${px + 9}" y1="${b}" y2="${b}" stroke="${warn}" stroke-width="2"/><circle cx="${px + 9}" cy="${(a + b) / 2}" r="6.5" fill="${warn}"/><text x="${px + 9}" y="${(a + b) / 2 + 3.5}" fill="#fff" font-size="10" font-weight="700" text-anchor="middle">!</text></g>`;
    });
    s += "</g>";
    // the handles: the ends of each role, dragged up and down
    (o.handles || []).forEach((h) => {
      if (st.off.has(h.key)) return;
      const px = X(h.x), py = Y(h.y);
      if (px < L - 8 || px > Rt + 8 || py < T - 8 || py > Bt + 8) return;
      s += `<g class="hd${drag && drag.handle === h.id ? " on" : ""}" data-h="${escH(h.id)}" data-k="${escH(h.key)}" tabindex="0" role="slider" aria-label="${escH(h.title || h.id)}" aria-valuenow="${h.y}"><circle class="halo" cx="${px}" cy="${py}" r="11" fill="transparent"/><circle cx="${px}" cy="${py}" r="5" fill="${css("--bg")}" stroke="${h.color}" stroke-width="2.5"/>${drag && drag.handle === h.id ? `<text x="${px + 10}" y="${py - 9}" fill="${h.color}" font-size="11.5" font-weight="700">${r1n(h.y)}</text>` : ""}</g>`;
    });
    // names at the right end of what is in view, with the least and greatest value of the whole line
    const labs = [];
    vis.forEach((se) => {
      for (let i = se.pts.length - 1; i >= 0; i--) {
        const px = X(se.pts[i][0]), py = Y(se.pts[i][1]);
        if (px >= L - 0.5 && px <= Rt + 0.5 && py >= T - 0.5 && py <= Bt + 0.5) { labs.push({ se, ax: px, ay: py, y: py }); break; }
      }
    });
    labs.sort((a, b) => a.y - b.y);
    const gap = 14;
    for (let i = 1; i < labs.length; i++) labs[i].y = Math.max(labs[i].y, labs[i - 1].y + gap);
    if (labs.length && labs.at(-1).y > Bt) { labs.at(-1).y = Bt; for (let i = labs.length - 2; i >= 0; i--) labs[i].y = Math.min(labs[i].y, labs[i + 1].y - gap); }
    if (labs.length && labs[0].y < T) { labs[0].y = T; for (let i = 1; i < labs.length; i++) labs[i].y = Math.max(labs[i].y, labs[i - 1].y + gap); }
    const maxCh = Math.floor((labW - 20) / 6.3);
    labs.forEach((l) => {
      const range = l.se.mn === l.se.mx ? r1n(l.se.mn) : `${r1n(l.se.mn)}–${r1n(l.se.mx)}`;
      let name = l.se.label; const room = maxCh - range.length - 1;
      if (name.length > room) name = name.slice(0, Math.max(3, room - 1)) + "…";
      s += `<g class="lab" data-k="${escH(l.se.key)}"><title>${escH(l.se.label)}: least ${r1n(l.se.mn)}, greatest ${r1n(l.se.mx)}${o.unit ? " " + o.unit : ""}</title>`;
      s += `<path d="M${l.ax},${l.ay} L${Rt + 4},${l.ay} L${Rt + 10},${l.y}" fill="none" stroke="${l.se.color}" stroke-width="1" opacity="0.6"/>`;
      s += `<text x="${Rt + 14}" y="${l.y + 4}" font-size="11.5"><tspan fill="${l.se.warn ? warn : l.se.color}" font-weight="600">${l.se.warn ? "! " : ""}${escH(name)}</tspan><tspan fill="${faint}"> ${range}</tspan></text></g>`;
    });
    s += `<line class="hair" x1="0" x2="0" y1="${T}" y2="${Bt}" stroke="${muted}" visibility="hidden"/>`;
    if (!editing) s += `<rect class="hit" x="${L}" y="${T}" width="${Rt - L}" height="${Bt - T}" fill="transparent"/>`;
    const focused = document.activeElement && svg.contains(document.activeElement) ? document.activeElement : null;
    const refocus = focused && (focused.dataset.h ? `[data-h="${CSS.escape(focused.dataset.h)}"]` : focused.dataset.b ? `[data-b="${CSS.escape(focused.dataset.b)}"]` : focused.dataset.m ? ".mk" : null);
    svg.innerHTML = s;
    if (refocus) { const n = svg.querySelector(refocus); if (n) n.focus({ preventScroll: true }); }
    plot.classList.toggle("zoomed", st.k > 1.001);
    slider.value = st.k; outK.textContent = (st.k < 10 ? st.k.toFixed(1) : Math.round(st.k)) + "×";
    if (st.hi) focus(st.hi);
  }
  function drawLegend() {
    legend.innerHTML = series.map((s) => `<button type="button" data-k="${escH(s.key)}" aria-pressed="${!st.off.has(s.key)}"${s.warn ? ' class="warn"' : ""}><i style="background:${s.color}"></i>${escH(s.label)}</button>`).join("");
  }
  const focus = (k) => {
    if (st.hi !== k && o.onFocus) o.onFocus(k);
    st.hi = k;
    svg.classList.toggle("dim", !!k); legend.classList.toggle("dim", !!k);
    svg.querySelectorAll(".ln, .lab, .mm, .hd").forEach((p) => p.classList.toggle("hi", p.dataset.k === k));
    legend.querySelectorAll("button").forEach((x) => x.classList.toggle("hi", x.dataset.k === k));
  };
  legend.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; const k = b.dataset.k; st.off.has(k) ? st.off.delete(k) : st.off.add(k); fy = yExt(); save(); drawLegend(); draw(); });
  legend.addEventListener("pointerover", (e) => { const b = e.target.closest("button"); focus(b ? b.dataset.k : null); });
  legend.addEventListener("pointerleave", () => focus(null));
  legend.addEventListener("focusin", (e) => { const b = e.target.closest("button"); if (b) focus(b.dataset.k); });
  legend.addEventListener("focusout", () => focus(null));
  svg.addEventListener("pointerover", (e) => { const g = e.target.closest(".lab, .hd, .ln"); if (g && !drag) focus(g.dataset.k); });
  svg.addEventListener("pointerout", (e) => { if (e.target.closest(".lab, .hd, .ln") && !drag) focus(null); });

  // zoom about a point of the plot (px), to the scale k
  const zoomAt = (k, px, py) => {
    k = clampN(k, 1, 16);
    if (!G) return;
    const { u0, u1, v0, v1 } = view();
    const pu = u0 + clampN((px - G.L) / (G.Rt - G.L), 0, 1) * (u1 - u0), pv = v0 + clampN((G.Bt - py) / (G.Bt - G.T), 0, 1) * (v1 - v0);
    st.cu = pu + (st.cu - pu) * st.k / k; st.cv = pv + (st.cv - pv) * st.k / k; st.k = k;
    draw();
  };
  const fit = () => { st.k = 1; st.cu = st.cv = 0.5; draw(); };
  const local = (e) => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left) * (G.W / r.width), (e.clientY - r.top) * (G.H / r.height)]; };
  slider.addEventListener("input", () => { if (G) zoomAt(+slider.value, (G.L + G.Rt) / 2, (G.T + G.Bt) / 2); });
  root.querySelector(".fit").addEventListener("click", fit);
  svg.addEventListener("dblclick", (e) => { if (!e.target.closest(".hd, .bd, .mk")) fit(); });
  const logIn = root.querySelector(".log");
  if (logIn) logIn.addEventListener("change", () => { st.log = logIn.checked; fy = yExt(); st.k = 1; st.cu = st.cv = 0.5; save(); draw(); });
  // Safari on a Mac sends a trackpad pinch as gesture events, not as a wheel with Ctrl
  let g0 = 1;
  svg.addEventListener("gesturestart", (e) => { e.preventDefault(); g0 = st.k; });
  svg.addEventListener("gesturechange", (e) => { e.preventDefault(); const [px, py] = local(e); zoomAt(g0 * e.scale, px, py); });
  svg.addEventListener("gestureend", (e) => e.preventDefault());
  svg.addEventListener("wheel", (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;                             // a plain scroll scrolls the page
    e.preventDefault();
    const [px, py] = local(e);
    const d = clampN(e.deltaY * (e.deltaMode === 1 ? 16 : 1), -50, 50);    // a pinch sends small steps, a wheel big ones
    zoomAt(st.k * Math.exp(-d * 0.012), px, py);
  }, { passive: false });
  // drag to move, two fingers to pinch; in the studio, drag a handle, a bound or the marker
  const ptrs = new Map();
  let drag = null, pinch = null;
  const findHandle = (id) => (o.handles || []).find((h) => h.id === id);
  const findBound = (key) => (o.bounds || []).find((b) => b.key === key);
  svg.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    ptrs.set(e.pointerId, local(e));
    let hd = e.target.closest(".hd");
    const bd = e.target.closest(".bd"), mk = e.target.closest(".mk");
    if (hd) {                                                           // ends drawn close together: the one nearest the pointer, not the one drawn last
      const [px, py] = local(e);
      let best = Infinity;
      for (const g of svg.querySelectorAll("g.hd")) { const c = g.querySelector("circle:not(.halo)"); const d = Math.hypot(+c.getAttribute("cx") - px, +c.getAttribute("cy") - py); if (d < best) { best = d; hd = g; } }
    }
    if (ptrs.size === 1 && hd && o.onHandle) {
      const h = findHandle(hd.dataset.h); if (!h) return;
      drag = { handle: h.id, id: e.pointerId }; svg.setPointerCapture(e.pointerId); plot.classList.add("editing");
      focus(h.key);                                                     // the role being dragged, not the one hovered last
      e.preventDefault(); hideTip(); o.onHandle(h, h.y, "start"); return;
    }
    if (ptrs.size === 1 && bd && o.onBound) {
      const b = findBound(bd.dataset.b); if (!b) return;
      drag = { bound: b.key, id: e.pointerId }; svg.setPointerCapture(e.pointerId); plot.classList.add("editing");
      e.preventDefault(); hideTip(); o.onBound(b, b.x, "start"); return;
    }
    if (ptrs.size === 1 && mk && o.onMarker) {
      drag = { marker: true, id: e.pointerId }; svg.setPointerCapture(e.pointerId); plot.classList.add("editing");
      e.preventDefault(); o.onMarker(o.marker, "start"); return;
    }
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, k: st.k }; drag = null;
      svg.setPointerCapture(e.pointerId);
    } else if (st.k > 1.001) {
      drag = { x: local(e)[0], y: local(e)[1], cu: st.cu, cv: st.cv }; plot.classList.add("dragging");
      svg.setPointerCapture(e.pointerId);
    } else if (o.onMarker && G) {                                       // a click on the plot puts the marker there
      const [px] = local(e);
      if (px >= G.L && px <= G.Rt) { drag = { marker: true, id: e.pointerId }; svg.setPointerCapture(e.pointerId); o.onMarker(Math.round(G.ix(px)), "start"); }
    }
  });
  svg.addEventListener("pointermove", (e) => {
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, local(e));
    if (drag && (drag.handle || drag.bound || drag.marker)) {
      const [px, py] = local(e);
      if (drag.handle) { const h = findHandle(drag.handle); if (h) o.onHandle(h, G.iy(clampN(py, G.T, G.Bt)), "move"); }
      else if (drag.bound) { const b = findBound(drag.bound); if (b) o.onBound(b, G.ix(clampN(px, G.L, G.Rt)), "move"); }
      else o.onMarker(Math.round(G.ix(clampN(px, G.L, G.Rt))), "move");
      return;
    }
    if (pinch && ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      zoomAt(pinch.k * d / pinch.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); hideTip(); return;
    }
    if (drag) {
      const [x, y] = local(e), span = 1 / st.k;
      st.cu = drag.cu - ((x - drag.x) / (G.Rt - G.L)) * span; st.cv = drag.cv + ((y - drag.y) / (G.Bt - G.T)) * span;
      draw(); hideTip(); return;
    }
    hover(e);
  });
  const up = (e) => {
    ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null;
    if (drag && (drag.handle || drag.bound || drag.marker)) {
      const d = drag; drag = null; plot.classList.remove("editing");
      if (d.handle) { const h = findHandle(d.handle); if (h) o.onHandle(h, h.y, e.type === "pointercancel" ? "cancel" : "end"); }
      else if (d.bound) { const b = findBound(d.bound); if (b) o.onBound(b, b.x, e.type === "pointercancel" ? "cancel" : "end"); }
      else o.onMarker(o.marker, "end");
      draw(); return;
    }
    if (!ptrs.size) { drag = null; plot.classList.remove("dragging"); }
  };
  svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", up);
  // the keyboard: ↑ ↓ move a handle along the ladder, ← → a bound or the marker (Shift: bigger steps)
  svg.addEventListener("keydown", (e) => {
    const hd = e.target.closest(".hd"), bd = e.target.closest(".bd"), mk = e.target.closest(".mk");
    const v = { ArrowUp: 1, ArrowDown: -1, ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!v) return;
    if (hd && o.onHandleKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { const h = findHandle(hd.dataset.h); if (h) { e.preventDefault(); o.onHandleKey(h, v, e.shiftKey); } }
    else if (bd && o.onBound && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { const b = findBound(bd.dataset.b); if (b) { e.preventDefault(); o.onBound(b, b.x + v * (e.shiftKey ? 40 : 10), "key"); } }
    else if (mk && o.onMarker && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); o.onMarker(o.marker + v * (e.shiftKey ? 50 : 10), "key"); }
  });
  svg.addEventListener("pointerleave", () => { const h = svg.querySelector(".hair"); if (h) h.setAttribute("visibility", "hidden"); hideTip(); });
  function hover(e) {
    if (!G || e.pointerType === "touch") return;
    const [px, py] = local(e), hair = svg.querySelector(".hair");
    if (px < G.L || px > G.Rt || py < G.T || py > G.Bt || e.target.closest(".hd, .bd, .mk")) { hair.setAttribute("visibility", "hidden"); hideTip(); return; }
    const xs = [...new Set(series.flatMap((s) => s.pts.map((p) => p[0])))].sort((a, b) => a - b);
    const x0 = G.ix(px); let best = xs[0]; xs.forEach((x) => { if (Math.abs(x - x0) < Math.abs(best - x0)) best = x; });
    hair.setAttribute("x1", G.X(best)); hair.setAttribute("x2", G.X(best)); hair.setAttribute("visibility", "visible");
    const vals = series.filter((s) => !st.off.has(s.key)).map((s) => [s, valueAt(s, best)]).filter(([, v]) => v != null).sort((a, b) => b[1] - a[1]);
    const shown = st.hi ? vals.filter(([s]) => s.key === st.hi) : vals.slice(0, 16);
    showTip(e, `<b>${escH((o.xTip || "{x}").replace("{x}", best))}</b>` + shown.map(([s, v]) => `<div><span><i style="background:${s.color}"></i>${escH(s.label)}</span><span>${r1n(v)}</span></div>`).join("") + (vals.length > shown.length && !st.hi ? `<div><span>+${vals.length - shown.length} more</span></div>` : ""));
  }
  drawLegend();
  root._draw = draw;
  // a patch of the options; new series keep the view (the y domain is fitted again only with refit: true, so a line
  // being dragged does not move the axis under the pointer)
  root._set = (patch) => {
    const { refit, ...rest } = patch;
    Object.assign(o, rest);
    if (rest.series) { takeSeries(rest.series); xExt(); drawLegend(); }
    if (rest.xRange) xExt();
    if (refit || rest.yRange) fy = yExt();
    draw();
  };
  root._fit = fit;
  root._dragging = () => !!drag;
  const ro = new ResizeObserver(() => draw()); ro.observe(plot);
  root._dispose = () => ro.disconnect();
  if (env.onLeave) env.onLeave(root._dispose);
  requestAnimationFrame(draw);
  return root;
}

export { zchart };
