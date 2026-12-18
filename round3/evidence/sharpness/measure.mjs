// Comment 18: is a frame sharp at 400 %? The test site's home at 390 × 844 in the studio, zoomed with the real
// Ctrl+wheel onto its title until 400 %, the title cropped; the same title drawn by Chromium itself at 4× (a page at
// deviceScaleFactor 4) is the reference. Sharpness: the Tenengrad (mean squared Sobel gradient) over the crop, divided
// by the squared luminance range; reported as a share of the reference's.
//   node measure.mjs <kit dir> <label> <out dir>
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
const [kit, label, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const { openStudio } = await import(join(kit, "test/studio-harness.mjs"));
const s = await openStudio({ canvas: true, viewport: { width: 1440, height: 900 } });
const p = s.page;
try {
  const fid = await p.waitForFunction(() => {
    const b = window.__studio?.board; if (!b) return null;
    const f = b.frames().find((x) => !x.hidden && x.page === "" && x.w === 390 && x.kind !== "scrub");
    const d = f && f.state === "live" && f.doc();
    return d && d.readyState === "complete" && d.querySelector(".hero__title") ? f.id : null;
  }, null, { timeout: 90000, polling: 200 }).then((h) => h.jsonValue());
  await p.evaluate((id) => { const b = window.__studio.board; b.zoomToFrames([b.frames().find((f) => f.id === id)], 40); }, fid);
  await p.waitForTimeout(800);
  const at = (id) => p.evaluate((id) => {
    const f = window.__studio.board.frames().find((x) => x.id === id), ifr = f.doc().defaultView.frameElement;
    const r = ifr.getBoundingClientRect(), k = r.width / f.w, e = f.doc().querySelector(".hero__title").getBoundingClientRect();
    return { k, x: r.left + e.left * k, y: r.top + e.top * k, w: e.width * k, h: e.height * k };
  }, id);
  let a = await at(fid);
  await p.mouse.move(a.x + Math.min(a.w, 120) / 2, a.y + a.h / 2);
  await p.keyboard.down("Control");
  for (let i = 0; i < 80 && (await at(fid)).k < 3.99; i++) { await p.mouse.wheel(0, -120); await p.waitForTimeout(30); }
  await p.keyboard.up("Control");
  await p.waitForTimeout(1500);                                   // still: the frames are drawn again at this zoom
  a = await at(fid);
  // the crop: 360 × 200 screen px from the cursor's point (which a zoom keeps still), inside the canvas's own box
  const box = await p.evaluate(() => { const c = document.querySelector(".canvas, #board, .board"); const r = c.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; });
  const cx = a.x + Math.min(a.w, 120) / 2 - 40, cy = a.y + a.h / 2 - 100;
  const clip = { x: Math.round(Math.max(box.l, cx)), y: Math.round(Math.max(box.t, cy)) };
  clip.width = Math.min(360, Math.floor(box.r - clip.x)); clip.height = Math.min(200, Math.floor(box.b - clip.y));
  const fr = await p.evaluate((id) => { const f = window.__studio.board.frames().find((x) => x.id === id), r = f.doc().defaultView.frameElement.getBoundingClientRect(); return { l: r.left, t: r.top, k: r.width / f.w }; }, fid);
  const css = { x: (clip.x - fr.l) / fr.k, y: (clip.y - fr.t) / fr.k, width: clip.width / fr.k, height: clip.height / fr.k };
  const canvasPng = await p.screenshot({ clip });
  writeFileSync(join(out, `${label}-canvas-400.png`), canvasPng);
  // the reference: Chromium's own drawing at 4×, the same page coordinates
  const ref = await s.browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 4 });
  const rp = await ref.newPage();
  await rp.goto(s.url);
  await rp.evaluate(async () => { await document.fonts.ready; });
  await rp.waitForTimeout(800);
  const refPng = await rp.screenshot({ clip: css });
  writeFileSync(join(out, `${label}-reference-4x.png`), refPng);
  const score = await rp.evaluate(async ([a, b]) => {
    const load = async (b64) => { const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode(); const c = new OffscreenCanvas(img.width, img.height); const x = c.getContext("2d"); x.drawImage(img, 0, 0); return x.getImageData(0, 0, img.width, img.height); };
    const ten = (d) => {
      const W = d.width, H = d.height, L = new Float64Array(W * H);
      for (let i = 0; i < W * H; i++) L[i] = 0.2126 * d.data[i * 4] + 0.7152 * d.data[i * 4 + 1] + 0.0722 * d.data[i * 4 + 2];
      let s = 0, n = 0, lo = 255, hi = 0;
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const g = (dx, dy) => L[(y + dy) * W + x + dx];
        const gx = -g(-1, -1) - 2 * g(-1, 0) - g(-1, 1) + g(1, -1) + 2 * g(1, 0) + g(1, 1);
        const gy = -g(-1, -1) - 2 * g(0, -1) - g(1, -1) + g(-1, 1) + 2 * g(0, 1) + g(1, 1);
        s += gx * gx + gy * gy; n++; lo = Math.min(lo, L[y * W + x]); hi = Math.max(hi, L[y * W + x]);
      }
      return { t: s / n / Math.max(1, (hi - lo) ** 2), w: W, h: H };
    };
    const A = ten(await load(a)), B = ten(await load(b));
    return { canvas: A, reference: B, share: A.t / B.t };
  }, [canvasPng.toString("base64"), refPng.toString("base64")]);
  const line = `${label}: zoom ${a.k.toFixed(3)}, crop ${clip.width}×${clip.height} at the frame's (${css.x.toFixed(1)}, ${css.y.toFixed(1)}); sharpness ${(score.share * 100).toFixed(1)} % of Chromium's own 4× drawing (canvas ${score.canvas.t.toFixed(4)}, reference ${score.reference.t.toFixed(4)})`;
  console.log(line);
  writeFileSync(join(out, `${label}.txt`), line + "\n");
  await ref.close();
} finally { await s.close(); }
