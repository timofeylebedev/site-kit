// Demos 01–03 on qq, through the studio as a person drives it, pictures at deviceScaleFactor 2.
//   node demos.mjs <studio base url, e.g. http://127.0.0.1:5315/> <out root: round3/evidence/demos>
import { chromium } from "/home/user/site-kit/node_modules/playwright/index.mjs";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const [BASE, OUT, QQ = "/home/user/wt/qq-canvas"] = process.argv.slice(2);
const protoN = () => { for (const f of [QQ + "/design/studio/prototype.json", QQ + "/design/prototype/prototype.json"]) if (existsSync(f)) return JSON.parse(readFileSync(f, "utf8")).ops.length; return 0; };
const dir = (n) => { const d = join(OUT, n); mkdirSync(d, { recursive: true }); return d; };
const D1 = dir("01-canvas-page"), D2 = dir("02-loose-card"), D3 = dir("03-drawing-tools");
const notes = { 1: [], 2: [], 3: [] };
const note = (n, s) => { notes[n].push(s); console.log(`[${n}] ${s}`); };
const b = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
const p = await ctx.newPage();
const errors = []; p.on("pageerror", (e) => errors.push(e.message));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = (fn, a) => p.evaluate(fn, a);
const until = async (fn, what, timeout = 20000) => { const t0 = Date.now(); let v; while (Date.now() - t0 < timeout) { v = await fn(); if (v) return v; await wait(100); } throw new Error(`${what}: not in ${timeout} ms`); };
const objs = () => ev(() => window.__studio.canvas.objects());
const obj = async (id) => (await objs()).find((o) => o.id === id);
const shot = async (d, name, clip) => { await wait(500); await p.screenshot({ path: join(d, name + ".png"), ...(clip ? { clip } : {}) }); console.log("shot", name); };
const liveAll = () => until(() => ev(() => { const fr = window.__studio.board.frames().filter((f) => !f.hidden && f.wantLive); return fr.length > 0 && fr.every((f) => f.state === "live" && f.doc()?.readyState === "complete"); }), "the frames in view live", 90000);
const scr = (x, y) => ev(([x, y]) => window.__studio.canvas.toScreen(x, y), [x, y]);
const labelOf = (id) => ev((id) => { const f = window.__studio.board.byId(id); const r = f.lab.getBoundingClientRect(), bb = f.lab.querySelector("b").getBoundingClientRect(); return { x: bb.left + Math.min(bb.width / 2, 20), y: r.top + r.height / 2 }; }, id);
const handle = (h) => ev((h) => { const el = document.querySelector(`.cv-h[data-h="${h}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, h);
const drag = async (a, c, steps = 12) => { await p.mouse.move(a.x, a.y); await p.mouse.down(); for (let i = 1; i <= steps; i++) await p.mouse.move(a.x + ((c.x - a.x) * i) / steps, a.y + ((c.y - a.y) * i) / steps); await p.mouse.up(); };
const key = async (k) => { await p.locator("#canvas").focus(); await p.keyboard.press(k); };
const zoomTo = (ids, pad = 80) => ev(([ids, pad]) => { const C = window.__studio.canvas; window.__studio.board.zoomToFrames(ids.map((id) => C.boxOf(C.byId(id))), pad); }, [ids, pad]);
const center = (x, y, k) => ev(([x, y, k]) => { const B = window.__studio.board, r = B.canvas.getBoundingClientRect(); if (k) B.view.k = k; B.view.tx = r.width / 2 - x * B.view.k; B.view.ty = r.height / 2 - y * B.view.k; B.apply(); }, [x, y, k]);

await p.goto(new URL("__studio/", BASE).href);
await p.waitForFunction(() => window.__studio?.canvas?.page(), null, { timeout: 60000 });
await p.addStyleTag({ content: ".toasts, .toast { display: none !important; }" });
const kit = await ev(() => window.__studio.app.state.kit || null).catch(() => null);
const proto0 = protoN();

// ── 01: a canvas page of one's own, three home frames on it ──
const PAGE = "p-demomine";
await ev(async (id) => { const C = window.__studio.canvas; await C.commit([{ page: { id, name: "Tim's page", site: null, by: "Tim", created: new Date().toISOString(), order: 99 } }], "Added the page «Tim's page»"); await C.loadPages(); await C.open(id, { fit: true }); }, PAGE);
await until(async () => (await ev(() => window.__studio.canvas.page()?.id)) === PAGE, "the page open");
await ev(async () => {
  const C = window.__studio.canvas;
  await C.commit([
    { put: { id: "f-demo320", type: "frame", name: "Home 320", src: { page: "" }, x: 0, y: 0, w: 320, h: 568, preset: "320x568", z: 1 } },
    { put: { id: "f-demo390", type: "frame", name: "Home 390", src: { page: "" }, x: 420, y: 0, w: 390, h: 844, preset: "390x844", z: 2 } },
    { put: { id: "f-demo1440", type: "frame", name: "Home 1440", src: { page: "" }, x: 910, y: 0, w: 1440, h: 900, preset: "1440x900", z: 3 } },
  ], "Three home frames");
  C.fitAll();
});
await liveAll(); await wait(4000);   // qq's hero intro (~3 s) over
await p.click('#left-tabs [data-id="pages"]').catch(() => {});
await shot(D1, "01-own-page-three-frames");
note(1, `A canvas page of its own, «Tim's page» (${PAGE}), in the Pages tab; three frames of the home page on it: 320 × 568, 390 × 844, 1440 × 900.`);
// dragged by their names to new places
const before = await objs();
await ev(() => window.__studio.canvas.fitAll()); await wait(300);
for (const [id, dx, dy] of [["f-demo320", 40, 260], ["f-demo390", 120, 140], ["f-demo1440", -60, 220]]) {
  await key("Escape");
  const l = await labelOf(id);
  await drag(l, { x: l.x + dx, y: l.y + dy }, 10);
  await until(async () => { const o = await obj(id), o0 = before.find((x) => x.id === id); return o.x !== o0.x || o.y !== o0.y; }, `${id} moved`);
}
await ev(() => window.__studio.canvas.fitAll());
await wait(800);
await shot(D1, "02-frames-dragged");
const after = await objs();
note(1, "Each frame dragged by its name with the real mouse: " + ["f-demo320", "f-demo390", "f-demo1440"].map((id) => { const a = before.find((o) => o.id === id), c = after.find((o) => o.id === id); return `${a.name} from (${a.x}, ${a.y}) to (${c.x}, ${c.y})`; }).join("; ") + ".");
// the 320 frame resized by its right edge to 1440
await ev(() => window.__studio.canvas.select(["f-demo320"]));
const o320 = await obj("f-demo320");
await center(o320.x + 720, o320.y + 284, 0.5);
await wait(400);
const e = await handle("e");
const kz = await ev(() => window.__studio.board.view.k);
const live = () => ev(() => { const f = window.__studio.board.byId("f-demo320"), d = f.doc(); return { w: d.documentElement.clientWidth, label: document.querySelector(".cv-size")?.textContent, title: Math.round(parseFloat(getComputedStyle(d.querySelector("h1, .hero__title")).fontSize)) }; });
const w0 = await live();
await p.mouse.move(e.x, e.y); await p.mouse.down();
const steps = [];
for (let i = 1; i <= 8; i++) { await p.mouse.move(e.x + (1120 * kz * i) / 8, e.y); await wait(120); steps.push(await live()); if (i === 4) await shot(D1, "03-resizing-half-way"); }
let mx = e.x + 1120 * kz;
for (let t = 0; t < 12; t++) { const cur = await live(); if (cur.w === 1440) break; mx += (1440 - cur.w) * kz; await p.mouse.move(mx, e.y); await wait(100); }
const wEnd = await live();
await p.mouse.up();
await until(async () => (await obj("f-demo320")).w === wEnd.w, "kept");
await shot(D1, "04-resized-to-1440");
note(1, `The 320 frame dragged by its right edge (zoom ${kz}): its page laid out at every step, width ${[w0.w, ...steps.map((s) => s.w)].join(" → ")} px, the hero title ${w0.title} → ${wEnd.title} px, the size under it «${wEnd.label}»; kept at ${(await obj("f-demo320")).w} × ${(await obj("f-demo320")).h}.`);
// a preset on the 390 frame, from the Design tab
await key("Escape");
await ev(() => window.__studio.canvas.select(["f-demo390"]));
await zoomTo(["f-demo390"], 120); await wait(400);
let fromPanel = true;
if (!(await p.$('#side [data-sel="preset"]'))) { fromPanel = false; await ev(() => { const d = document.createElement("div"); d.id = "sk-props-demo"; d.style.cssText = "position:fixed;right:12px;top:80px;width:260px;background:var(--bg);z-index:50"; document.body.appendChild(d); window.__studio.canvas.props.render(d, [window.__studio.canvas.byId("f-demo390")]); }); }
await p.click(fromPanel ? '#side [data-sel="preset"]' : '#sk-props-demo [data-sel="preset"]');
await wait(300);
await shot(D1, "05-preset-list");
await ev(() => [...document.querySelectorAll("#ctx-menu button, .ctl-list [role=option]")].find((x) => /768 × 1024/.test(x.textContent)).click());
await until(async () => { const o = await obj("f-demo390"); return o.w === 768 && o.h === 1024; }, "the preset");
await ev(() => document.getElementById("sk-props-demo")?.remove());
await ev(() => window.__studio.canvas.fitAll()); await liveAll(); await wait(1500);
await shot(D1, "06-preset-applied");
note(1, `A preset applied to the 390 frame from ${fromPanel ? "the Design tab" : "the frame's properties"}: 768 × 1024 (preset «${(await obj("f-demo390")).preset}»).`);
// 400 %: the real Ctrl+wheel onto a heading of the 1440 frame, then still; the crop beside Chromium's own drawing at 8×
await key("Escape");
await zoomTo(["f-demo1440"], 60); await wait(600);
const head = await ev(() => { const f = window.__studio.board.byId("f-demo1440"), d = f.doc(), w = d.defaultView; const h = [...d.querySelectorAll("main h2")].find((x) => x.getBoundingClientRect().width > 0); w.scrollTo(0, Math.max(0, h.getBoundingClientRect().top + w.scrollY - 200)); return { sy: w.scrollY, text: h.textContent.trim().slice(0, 40) }; });
await wait(1500);
const at = () => ev(() => { const B = window.__studio.board, f = B.byId("f-demo1440"), r = f.iframe.getBoundingClientRect(), k = r.width / f.w; const h = [...f.doc().querySelectorAll("main h2")].find((x) => x.getBoundingClientRect().width > 0).getBoundingClientRect(); return { k, x: r.left + h.left * k, y: r.top + h.top * k, w: h.width * k, h: h.height * k, fl: r.left, ft: r.top }; });
let a = await at();
await p.mouse.move(a.x + Math.min(a.w, 160) / 2, a.y + a.h / 2);
await p.keyboard.down("Control");
for (let i = 0; i < 80 && (await at()).k < 3.99; i++) { await p.mouse.wheel(0, -120); await wait(30); }
await p.keyboard.up("Control");
await wait(1500);
a = await at();
const still = await ev(() => { const w = document.querySelector("#world"); return { moving: w.classList.contains("moving"), will: getComputedStyle(w).willChange, live: window.__studio.board.frames().filter((f) => f.visible).map((f) => `${f.id} ${f.state}`) }; });
await shot(D1, "07-400-percent-canvas");
const box = await ev(() => { const r = document.querySelector("#canvas").getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; });
const cx = a.x + Math.min(a.w, 160) / 2 - 60, cy = a.y + a.h / 2 - 100;
const clip = { x: Math.round(Math.max(box.l, cx)), y: Math.round(Math.max(box.t, cy)) }; clip.width = Math.min(400, Math.floor(box.r - clip.x)); clip.height = Math.min(220, Math.floor(box.b - clip.y));
const canvasPng = await p.screenshot({ clip });
writeFileSync(join(D1, "08-crop-canvas-400.png"), canvasPng);
const css = { x: (clip.x - a.fl) / a.k, y: (clip.y - a.ft) / a.k, width: clip.width / a.k, height: clip.height / a.k };
const ref = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 8 });
const rp = await ref.newPage();
await rp.goto(BASE);
await rp.evaluate(async () => { await document.fonts.ready; });
await rp.waitForTimeout(4000);
await rp.evaluate((y) => window.scrollTo(0, y), head.sy);
await rp.waitForTimeout(1500);
const refPng = await rp.screenshot({ clip: css });
writeFileSync(join(D1, "09-crop-chromium-8x.png"), refPng);
const score = await rp.evaluate(async ([a, c]) => {
  const load = async (b64) => { const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode(); const cv = new OffscreenCanvas(img.width, img.height); const x = cv.getContext("2d"); x.drawImage(img, 0, 0); return x.getImageData(0, 0, img.width, img.height); };
  const ten = (d) => { const W = d.width, H = d.height, L = new Float64Array(W * H); for (let i = 0; i < W * H; i++) L[i] = 0.2126 * d.data[i * 4] + 0.7152 * d.data[i * 4 + 1] + 0.0722 * d.data[i * 4 + 2]; let s = 0, n = 0, lo = 255, hi = 0; for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const g = (dx, dy) => L[(y + dy) * W + x + dx]; const gx = -g(-1, -1) - 2 * g(-1, 0) - g(-1, 1) + g(1, -1) + 2 * g(1, 0) + g(1, 1); const gy = -g(-1, -1) - 2 * g(0, -1) - g(1, -1) + g(-1, 1) + 2 * g(0, 1) + g(1, 1); s += gx * gx + gy * gy; n++; lo = Math.min(lo, L[y * W + x]); hi = Math.max(hi, L[y * W + x]); } return { t: s / n / Math.max(1, (hi - lo) ** 2), w: W, h: H }; };
  const A = ten(await load(a)), B = ten(await load(c)); return { canvas: A, reference: B, share: A.t / B.t };
}, [canvasPng.toString("base64"), refPng.toString("base64")]);
await ref.close();
note(1, `400 %: the real Ctrl+wheel onto the heading «${head.text}» of the 1440 frame (the page scrolled to ${head.sy}) until the zoom was ${(a.k * 100).toFixed(0)} %; 1.5 s later the world had class moving ${still.moving}, will-change ${still.will}; frames in view: ${still.live.join(", ")}.`);
note(1, `The crop ${clip.width} × ${clip.height} screen px (png ${score.canvas.w} × ${score.canvas.h}) beside Chromium's own drawing of the same page area at deviceScaleFactor 8 (png ${score.reference.w} × ${score.reference.h}): Tenengrad sharpness ${(score.share * 100).toFixed(1)} % of the reference's (canvas ${score.canvas.t.toFixed(4)}, reference ${score.reference.t.toFixed(4)}).`);

// ── 02: a qq card copied out of its frame, loose beside it ──
await ev(() => window.__studio.canvas.fitAll()); await wait(300);
await zoomTo(["f-demo1440"], 60); await wait(600);
const cardInFrame = await ev(() => { const f = window.__studio.board.byId("f-demo1440"), d = f.doc(), w = d.defaultView; const c = d.querySelector(".reel .card") || d.querySelector("article.card"); w.scrollTo(0, Math.max(0, c.getBoundingClientRect().top + w.scrollY - 120)); return true; });
await wait(1500);
const pick = await ev(() => { const B = window.__studio.board, f = B.byId("f-demo1440"), d = f.doc(), c = d.querySelector(".reel .card") || d.querySelector("article.card"); const t = c.querySelector(".card__text, .card__props, p") || c; const r = t.getBoundingClientRect(), fr = f.el.getBoundingClientRect(), k = B.view.k; const cr = c.getBoundingClientRect(); return { x: fr.left + (r.left + Math.min(r.width / 2, 30)) * k, y: fr.top + (r.top + r.height / 2) * k, card: { w: cr.width, h: cr.height, cls: c.className } }; });
await p.mouse.click(pick.x, pick.y);
for (let i = 0; i < 8; i++) { const s = await ev(() => window.__studio.app.sel.items[0]?.el?.localName + "." + [...(window.__studio.app.sel.items[0]?.el?.classList || [])].join(".")); if (/^article\.card/.test(s)) break; await p.keyboard.press("Escape"); await wait(120); }
const selName = await ev(() => { const el = window.__studio.app.sel.items[0]?.el; return el ? el.localName + "." + [...el.classList].join(".") : null; });
await shot(D2, "01-card-selected-in-frame");
const n0 = (await objs()).length;
await p.keyboard.press("Control+Alt+c");
const loose = await until(async () => (await objs()).find((o) => o.type === "element" && o.page === PAGE), "the loose card");
await until(() => ev((id) => { const f = window.__studio.board.byId(id); return f?.state === "live" && f.doc()?.readyState === "complete"; }, loose.id), "the loose card live", 30000);
await wait(1500);
const lo = await obj(loose.id);
await ev(([a, c]) => { const C = window.__studio.canvas; window.__studio.board.zoomToFrames([C.boxOf(C.byId(a)), C.boxOf(C.byId(c))], 60); }, ["f-demo1440", loose.id]);
await wait(1500);
await shot(D2, "02-loose-card-beside-its-frame");
const cmp = await ev((id) => {
  const B = window.__studio.board, f = B.byId("f-demo1440"), L = B.byId(id), cIn = f.doc().querySelector(".reel .card") || f.doc().querySelector("article.card"), cOut = L.doc().querySelector("[data-sk-loose-shell] > *") || L.doc().querySelector("article.card");
  const m = (el) => { const r = el.getBoundingClientRect(), t = el.querySelector(".card__title, h3, h2"); return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, title: t ? getComputedStyle(t).fontSize : null, pad: getComputedStyle(el).paddingLeft }; };
  const k = B.view.k, fr = f.el.getBoundingClientRect(), lr = L.el.getBoundingClientRect(), ri = cIn.getBoundingClientRect();
  return { inFrame: m(cIn), loose: m(cOut), vw: L.obj?.src?.vw, vh: L.obj?.src?.vh, ifr: L.iframe ? [L.iframe.width, L.iframe.height] : null, inner: L.win()?.innerWidth, clip: { x: Math.floor(Math.min(fr.left + ri.left * k, lr.left) - 20), y: Math.floor(Math.min(fr.top + ri.top * k, lr.top) - 40), x2: Math.ceil(Math.max(fr.left + ri.right * k, lr.right) + 20), y2: Math.ceil(Math.max(fr.top + ri.bottom * k, lr.bottom) + 20) } };
}, loose.id);
const cc = { x: Math.max(0, cmp.clip.x), y: Math.max(0, cmp.clip.y) }; cc.width = Math.min(1600 - cc.x, cmp.clip.x2 - cc.x); cc.height = Math.min(1000 - cc.y, cmp.clip.y2 - cc.y);
await shot(D2, "03-card-and-its-loose-copy-close", cc);
note(2, `Selected in the 1440 frame with the real mouse and Esc up to the card: ${selName}; copied out with ⌥⌘C (Control+Alt+C here). The loose object ${loose.id} records vw ${cmp.vw}, vh ${cmp.vh}; its page is laid out ${cmp.ifr?.join(" × ")} (innerWidth ${cmp.inner}) and clipped to the card's box ${lo.w} × ${lo.h}.`);
note(2, `The card in its frame: ${cmp.inFrame.w} × ${cmp.inFrame.h} px, title ${cmp.inFrame.title}, padding ${cmp.inFrame.pad}; loose: ${cmp.loose.w} × ${cmp.loose.h} px, title ${cmp.loose.title}, padding ${cmp.loose.pad}.`);
// resized as a loose element: selected by its name, its right edge dragged with the real mouse
const protoLoose0 = protoN(), objsLoose0 = (await objs()).length;
await key("Escape"); await key("Escape");
let ll = await labelOf(loose.id);
await p.mouse.click(ll.x, ll.y); await wait(300);
const he = await until(() => handle("e"), "the loose card's right handle");
const kNow = await ev(() => window.__studio.board.view.k);
await drag(he, { x: he.x + 160 * kNow, y: he.y }, 10);
await wait(1200);
const lo2 = await obj(loose.id);
const inLoose = await ev((id) => { const L = window.__studio.board.byId(id), el = L.doc().querySelector("[data-sk-loose-shell] article.card, article.card"); const r = el.getBoundingClientRect(); return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, title: getComputedStyle(el.querySelector(".card__title, h3, h2")).fontSize }; }, loose.id);
await shot(D2, "04-loose-card-resized");
note(2, `Resized loose by its right edge (real mouse): the object ${lo.w} × ${lo.h} → ${lo2.w} × ${lo2.h}; the card inside, laid out by qq's CSS at the object's width, ${inLoose.w} × ${inLoose.h} px, title ${inLoose.title}.`);
// dragged by its name into the home page's 1440 frame: it goes back into the page (a structure insert) and leaves the canvas
// the frame's page scrolled so its first heading in <main> sits near the frame's top: the drop lands under it, in view
await ev(() => { const f = window.__studio.board.byId("f-demo1440"), w = f.win(), h = [...f.doc().querySelectorAll("main h2")].find((x) => x.getBoundingClientRect().height > 0); w.scrollTo({ top: Math.max(0, h.getBoundingClientRect().top + w.scrollY - 200), behavior: "instant" }); });
{ // both in view, fitted to the canvas's own box (the panel under it covers the rest)
  const F = await obj("f-demo1440"), Lo = await obj(loose.id);
  const x0 = Math.min(F.x, Lo.x), y0 = Math.min(F.y, Lo.y) - 60, x1 = Math.max(F.x + F.w, Lo.x + Lo.w), y1 = Math.max(F.y + F.h, Lo.y + Lo.h) + 20;
  const box = await ev(() => { const r = window.__studio.board.canvas.getBoundingClientRect(); return { w: r.width, h: r.height }; });
  await center((x0 + x1) / 2, (y0 + y1) / 2, Math.min(box.w / (x1 - x0), box.h / (y1 - y0)) * 0.9);
}
await wait(1200);
const cards0 = await ev(() => window.__studio.board.byId("f-demo1440").doc().querySelectorAll("article.card").length);
ll = await labelOf(loose.id);
const into = await ev(() => { const B = window.__studio.board, f = B.byId("f-demo1440"), d = f.doc(), h = [...d.querySelectorAll("main h2")].find((x) => x.getBoundingClientRect().height > 0) || d.querySelector("main"); const r = h.getBoundingClientRect(), fr = f.el.getBoundingClientRect(), k = B.view.k; return { x: fr.left + (r.left + 40) * k, y: fr.top + (r.bottom + 6) * k, head: h.textContent.trim().slice(0, 40) }; });
await p.mouse.move(ll.x, ll.y); await p.mouse.down();
for (let i = 1; i <= 20; i++) await p.mouse.move(ll.x + ((into.x - ll.x) * i) / 20, ll.y + ((into.y - ll.y) * i) / 20);
await wait(400);
await shot(D2, "05-dragging-into-the-frame-insertion-line");
await p.mouse.up();
await until(async () => !(await obj(loose.id)), "the loose card gone from the canvas", 15000);
await until(async () => (await ev(() => window.__studio.board.byId("f-demo1440").doc()?.querySelectorAll("article.card").length)) > cards0, "the card in the page", 15000);
await wait(1200);
const cards1 = await ev(() => window.__studio.board.byId("f-demo1440").doc().querySelectorAll("article.card").length);
await shot(D2, "06-card-back-in-the-home-page");
note(2, `Dragged by its name into the 1440 frame, dropped under «${into.head}» (the insertion line in picture 05): the canvas object is gone, the prototype got ${protoN() - protoLoose0} op (a structure insert), the frame's page holds ${cards0} → ${cards1} cards.`);
// undo all of it with the keyboard: the drop (two steps: the prototype's and the canvas's), the resize, the copy
let undos = 0;
for (; undos < 8; undos++) {
  const done = protoN() === protoLoose0 && !(await objs()).some((o) => o.type === "element" && o.page === PAGE);
  if (done && undos > 0) break;
  await key("Control+z"); await wait(700);
}
const cards2 = await ev(() => window.__studio.board.byId("f-demo1440").doc().querySelectorAll("article.card").length);
await shot(D2, "07-all-undone");
note(2, `Undone with ⌘Z (Control+Z here) ${undos} times: the prototype back to ${protoN()} ops (${protoLoose0} before the card), no loose element left on the page (objects ${(await objs()).length}, ${objsLoose0} with the loose card), the frame's page ${cards2} cards again.`);

// ── 03: the floating bar's tools ──
await key("Escape"); await key("Escape");
const all = await objs();
const left = Math.min(...all.map((o) => o.x)) - 900, top = Math.min(...all.map((o) => o.y));
await center(left + 350, top + 330, 1);
await wait(400);
const P = async (x, y) => scr(left + x, top + y);
const empty = async (x, y) => { const q = await P(x, y); const hit = await ev(([x, y]) => { const t = document.elementFromPoint(x, y); return t && (t.id === "canvas" || t.id === "world") ? "" : t ? t.tagName + "." + t.className : "nothing"; }, [q.x, q.y]); if (hit) throw new Error(`not empty at ${x},${y}: ${hit}`); return q; };
const count = async (fn) => (await objs()).filter(fn).length;
let a0 = await empty(20, 20);
await key("r"); await drag(a0, { x: a0.x + 220, y: a0.y + 140 }, 6);
await until(async () => (await count((o) => o.type === "rect" && o.page === PAGE)) === 1, "a rectangle");
a0 = await empty(300, 40);
await key("Shift+p"); await p.mouse.move(a0.x, a0.y); await p.mouse.down(); for (let i = 1; i <= 24; i++) await p.mouse.move(a0.x + i * 10, a0.y + Math.sin(i / 3) * 40 + 40); await p.mouse.up();
await until(async () => (await count((o) => o.type === "path" && o.tool !== "pen" && o.page === PAGE)) === 1, "a pencil line");
a0 = await empty(40, 260);
await key("p"); await p.mouse.click(a0.x, a0.y); await p.mouse.click(a0.x + 120, a0.y); await drag({ x: a0.x + 160, y: a0.y + 120 }, { x: a0.x + 220, y: a0.y + 160 }, 4); await p.mouse.click(a0.x, a0.y);
await until(async () => (await count((o) => o.type === "path" && o.tool === "pen" && o.page === PAGE)) === 1, "a pen path");
const rect = (await objs()).find((o) => o.type === "rect" && o.page === PAGE);
a0 = await scr(rect.x + rect.w / 2, rect.y + rect.h / 2);
const tgt = await scr(left + 560, top + 330);
await key("Shift+l"); await drag(a0, tgt, 8);
await until(async () => (await count((o) => o.type === "arrow" && o.page === PAGE)) === 1, "an arrow");
a0 = await empty(330, 480);
await key("t"); await drag(a0, { x: a0.x + 260, y: a0.y + 40 }, 4);
await wait(300); await p.keyboard.type("A note on the canvas"); await p.keyboard.press("Escape");
await until(async () => (await objs()).find((o) => o.type === "text" && o.page === PAGE && /note on the canvas/.test(o.text || "")), "a text");
await key("Escape");
await shot(D3, "01-rect-pencil-pen-arrow-text");
const drawn = (await objs()).filter((o) => o.page === PAGE && !["frame", "element"].includes(o.type)).map((o) => `${o.type}${o.tool ? " (" + o.tool + ")" : ""} ${o.id}`);
note(3, `On the empty canvas, each with its key and the real mouse: R a rectangle, ⇧P a pencil line, P a pen path (two corners, a curve, closed on its first point), ⇧L an arrow from the rectangle, T a text typed in. They are canvas objects of the page: ${drawn.join("; ")}.`);
// a rectangle inside the 1440 frame: an element
const protoBefore = protoN();
await zoomTo(["f-demo1440"], 80); await wait(600);
await ev(() => window.__studio.board.byId("f-demo1440").win().scrollTo(0, 0)); await wait(800);
const inF = await ev(() => { const B = window.__studio.board, f = B.byId("f-demo1440"), fr = f.el.getBoundingClientRect(), k = B.view.k; return { x: fr.left + 1000 * k, y: fr.top + 560 * k, k }; });
const rectsBefore = await count((o) => o.type === "rect");
await key("r"); await drag(inF, { x: inF.x + 180 * inF.k, y: inF.y + 90 * inF.k }, 6);
await until(async () => protoN() >= protoBefore + 2, "the element in the prototype");
await wait(800);
await p.click('#left-tabs [data-id="layers"]').catch(() => {});
await wait(800);
await shot(D3, "02-rect-in-frame-is-an-element-layers");
const protoT = protoN();
const elSel = await ev(() => { const el = window.__studio.app.sel.items[0]?.el; return el ? { tag: el.localName, sk: [...el.attributes].filter((x) => x.name.startsWith("data-sk")).map((x) => x.name).join(","), bg: getComputedStyle(el).backgroundColor, w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height } : null; });
const layerRow = await ev(() => { const r = document.querySelector("#left-body .sel, #left-body [aria-selected=true], #left-body .on"); return r ? r.textContent.trim().slice(0, 60) : null; });
note(3, `In the 1440 frame the same R and drag made an element of the page, not a canvas object (rectangles on the canvas before ${rectsBefore}, after ${await count((o) => o.type === "rect")}): the prototype got ${protoT - protoBefore} ops (insert and style); the new ${elSel?.tag} (${Math.round(elSel?.w)} × ${Math.round(elSel?.h)}, ${elSel?.bg}) is selected, in the Layers tab as «${layerRow}».`);
// a text inside the frame: T and a drag, typed: an element of the page too
await key("Escape"); await key("Escape");
const inT = await ev(() => { const B = window.__studio.board, f = B.byId("f-demo1440"), fr = f.el.getBoundingClientRect(), k = B.view.k; return { x: fr.left + 1000 * k, y: fr.top + 700 * k, k }; });
const textsBefore = await count((o) => o.type === "text");
await key("t"); await drag(inT, { x: inT.x + 300 * inT.k, y: inT.y + 40 * inT.k }, 4);
await wait(300); await p.keyboard.type("Text in the page"); await p.keyboard.press("Escape");
await until(async () => protoN() > protoT, "the text in the prototype", 15000);
await wait(800);
const tIn = await ev(() => { const d = window.__studio.board.byId("f-demo1440").doc(); const el = [...d.querySelectorAll("body *")].find((x) => x.children.length === 0 && x.textContent.trim() === "Text in the page"); return el ? { tag: el.localName, font: getComputedStyle(el).fontFamily.split(",")[0], size: getComputedStyle(el).fontSize } : null; });
await shot(D3, "03-text-in-frame-is-an-element");
note(3, `In the frame, T and a drag then typing made a text element of the page (${tIn ? `<${tIn.tag}>, ${tIn.font} ${tIn.size}` : "not found in the page"}), not a canvas object (texts on the canvas before ${textsBefore}, after ${await count((o) => o.type === "text")}); the prototype got ${protoN() - protoT} ops.`);

// ── undo: the element's ops, then the page and everything on it ──
await key("Escape"); await key("Escape");
for (let i = 0; i < 6 && protoN() > protoBefore; i++) { await key("Control+z"); await wait(600); }
await until(async () => protoN() === protoBefore, "the elements undone");
await ev(async (id) => { const C = window.__studio.canvas; await C.open("site-home"); await C.commit([{ removePage: id }], "Removed the page «Tim's page»"); await C.loadPages(); }, PAGE);
const protoAfter = protoN();
const pagesAfter = await ev(async () => (await (await fetch(window.__studio.app.route + "api/canvas", { cache: "no-store" })).json()).pages?.map((x) => x.id));
console.log("undo:", JSON.stringify({ proto0, protoAfter, pagesAfter }));
for (const n of [1, 2, 3]) writeFileSync(join(OUT, `notes-${n}.txt`), notes[n].join("\n") + "\n");
writeFileSync(join(OUT, "run.txt"), JSON.stringify({ kit, proto0, protoAfter, pagesAfter, errors }, null, 1) + "\n");
console.log("errors", JSON.stringify(errors));
await b.close();
