// The comparison of two runs of shoot.mjs (before and after): every picture pixel by pixel, and every computed
// value of every element and pseudo-element (styles.json), so a difference the pictures cannot show (a layer, a
// timing, a weight that draws the same) is found too.
//
//   node compare.mjs <before dir> <after dir> [--also <second before dir>] [--diffs <dir>] [--json <file>]
// A differing picture gets a third one in --diffs: the after picture with the differing pixels in red.
//
// --also: a second run of the same «before» build. Two runs of one build are not always the same to the pixel (the
// footer's large SVG mark is rasterised with a few hundred anti-aliased pixels that differ run to run, and a computed
// opacity or delay read during a transition depends on real time, which a paused page clock does not hold). With it,
// a pixel or a value of «after» that differs from «before» is counted as explained only when it equals the second
// run's at the same place: «after» is then inside the variation of the «before» build itself. What is left is
// listed as unexplained (and exits 1). With several --also runs, a value is explained too when the runs of «before»
// differ among themselves there (a value read during a transition). With --near <px>, a pixel is explained when it lies
// in the box where the runs of «before» differ (grown by px) and on an edge there: the anti-aliasing of one drawing
// that lands differently run to run, so «after» cannot match any one run there. A pixel off the edges (a fill, a
// moved line) is never noise.
import sharp from "sharp";
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const di = process.argv.indexOf("--diffs"), DIFFS = di > 0 ? process.argv[di + 1] : null;
// --also may be given more than once: every second run of «before» (before-b, before-c, …)
const ALSOS = process.argv.flatMap((a, i) => (a === "--also" ? [process.argv[i + 1]] : [])), ALSO = ALSOS[0] || null;
// --near <px>: a differing pixel inside the box where the runs of «before» differ (grown by px), on an edge of a
// drawing there (an anti-aliased pixel), is noise too: one drawing whose edges are rasterised differently run to run
const ni = process.argv.indexOf("--near"), NEAR = ni > 0 ? +process.argv[ni + 1] : 0;
// --mask <boxes.json> (boxes.mjs): per picture, the boxes of what runs on its own clock (the footer's animated flame);
// a differing pixel inside one is counted apart, as that thing's, and never as the CSS's
const mi = process.argv.indexOf("--mask"), MASK = mi > 0 ? JSON.parse(readFileSync(process.argv[mi + 1], "utf8")).boxes : null;
const masked = [];
const ji = process.argv.indexOf("--json"), JSONF = ji > 0 ? process.argv[ji + 1] : null;
const flagged = new Set([DIFFS, ...ALSOS, JSONF, ni > 0 ? process.argv[ni + 1] : null, mi > 0 ? process.argv[mi + 1] : null].filter(Boolean));
const [A0, B0] = process.argv.slice(2).filter((a) => !a.startsWith("--") && !flagged.has(a));
const t0 = Date.now();
const A = A0, B = B0;
const files = readdirSync(A).filter((f) => f.endsWith(".png")).sort();
let same = 0, pixels = 0, missing = [];
const differ = [];
for (const f of files) {
  if (!existsSync(join(B, f))) { missing.push(f); continue; }
  const [a, b] = await Promise.all([A, B].map((d) => sharp(join(d, f)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })));
  pixels += a.info.width * a.info.height;
  if (a.info.width !== b.info.width || a.info.height !== b.info.height) { differ.push({ file: f, size: [`${a.info.width}x${a.info.height}`, `${b.info.width}x${b.info.height}`] }); continue; }
  let n = 0, box = null, explained = 0, maxDelta = 0;
  const out = DIFFS ? Buffer.from(b.data) : null;
  const sameAt = (x, y, i) => x[i] === y[i] && x[i + 1] === y[i + 1] && x[i + 2] === y[i + 2] && x[i + 3] === y[i + 3];
  const runs = [a];
  for (const d of ALSOS) if (existsSync(join(d, f))) { const c = await sharp(join(d, f)).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); if (c.info.width === a.info.width && c.info.height === a.info.height) runs.push(c); }
  // where the runs of «before» differ among themselves: their box, grown by NEAR px; a pixel there that lies on an edge
  // of a drawing in «before» (its 3×3 neighbourhood not of one colour: an anti-aliased pixel) is that drawing's noise
  const W = a.info.width, H = a.info.height;
  let ubox = null;
  if (NEAR > 0 && runs.length > 1) {
    for (let i = 0; i < a.data.length; i += 4) if (runs.some((r) => !sameAt(r.data, a.data, i))) { const p = i / 4, x = p % W, y = (p / W) | 0; ubox = ubox ? [Math.min(ubox[0], x), Math.min(ubox[1], y), Math.max(ubox[2], x), Math.max(ubox[3], y)] : [x, y, x, y]; }
    if (ubox) ubox = [ubox[0] - NEAR, ubox[1] - NEAR, ubox[2] + NEAR, ubox[3] + NEAR];
  }
  const onEdge = (p) => { const x = p % W, y = (p / W) | 0, i0 = p * 4; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; if (!sameAtIdx(a.data, i0, (Y * W + X) * 4)) return true; } return false; };
  const sameAtIdx = (d, i, j) => d[i] === d[j] && d[i + 1] === d[j + 1] && d[i + 2] === d[j + 2] && d[i + 3] === d[j + 3];
  const inNoise = (i) => { if (!ubox) return false; const p = i / 4, x = p % W, y = (p / W) | 0; return x >= ubox[0] && y >= ubox[1] && x <= ubox[2] && y <= ubox[3] && onEdge(p); };
  const boxes = (MASK && MASK[f]) || [];
  let inMask = 0, maskDelta = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    if (!sameAt(a.data, b.data, i)) {
      if (boxes.length) { const p = i / 4, x = p % W, y = (p / W) | 0; if (boxes.some((q) => x >= q[0] && y >= q[1] && x <= q[2] && y <= q[3])) { inMask++; maskDelta = Math.max(maskDelta, ...[0, 1, 2, 3].map((k) => Math.abs(a.data[i + k] - b.data[i + k]))); continue; } }
      maxDelta = Math.max(maxDelta, ...[0, 1, 2, 3].map((k) => Math.abs(a.data[i + k] - b.data[i + k])));
      if (runs.slice(1).some((c) => sameAt(c.data, b.data, i)) || inNoise(i)) { explained++; continue; }
      n++;
      const p = i / 4, x = p % a.info.width, y = Math.floor(p / a.info.width);
      box = box ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)] : [x, y, x, y];
      if (out) { out[i] = 255; out[i + 1] = 0; out[i + 2] = 0; out[i + 3] = 255; }
    }
  }
  if (inMask) masked.push({ file: f, pixels: inMask, maxDelta: maskDelta });
  if (explained) (globalThis.noise ||= []).push({ file: f, pixels: explained, maxDelta });
  if (!n) { same++; continue; }
  differ.push({ file: f, pixels: n, box, maxDelta });
  if (DIFFS) { mkdirSync(DIFFS, { recursive: true }); await sharp(out, { raw: { width: a.info.width, height: a.info.height, channels: 4 } }).png().toFile(join(DIFFS, f)); }
}
// the computed values
const styleFiles = readdirSync(A).filter((f) => f.endsWith("--styles.json")).sort();
let rows = 0, values = 0, valuesExplained = 0;
const styleDiffs = [];
for (const f of styleFiles) {
  if (!existsSync(join(B, f))) { missing.push(f); continue; }
  const a = JSON.parse(readFileSync(join(A, f), "utf8")), b = JSON.parse(readFileSync(join(B, f), "utf8"));
  const cs = ALSOS.filter((d) => existsSync(join(d, f))).map((d) => JSON.parse(readFileSync(join(d, f), "utf8"))).filter((c) => c.rows.length === a.rows.length);
  rows += a.rows.length; values += a.rows.length * a.props.length;
  if (a.rows.length !== b.rows.length) { styleDiffs.push({ file: f, rows: [a.rows.length, b.rows.length] }); continue; }
  const list = [];
  a.rows.forEach((r, i) => { const s = b.rows[i]; r.forEach((v, k) => { if (v !== s[k] && cs.some((c) => c.rows[i][k] === s[k] || c.rows[i][k] !== v)) { valuesExplained++; return; } if (v !== s[k]) list.push({ el: r[0], tag: r[1], prop: k >= 2 ? a.props[k - 2] : k === 1 ? "tag" : "index", before: v, after: s[k] }); }); });
  if (list.length) styleDiffs.push({ file: f, n: list.length, first: list.slice(0, 8) });
}
const noise = globalThis.noise || [];
const summary = { before: A, after: B, also: ALSOS, near: NEAR, pictures: files.length, same, differ: differ.length, pixels, missing, explainedPictures: noise.length, explainedPixels: noise.reduce((s, x) => s + x.pixels, 0), explainedMaxDelta: Math.max(0, ...noise.map((x) => x.maxDelta)), maskedPictures: masked.length, maskedPixels: masked.reduce((s, x) => s + x.pixels, 0), styleFiles: styleFiles.length, elements: rows, values, valuesExplained, styleDiffs: styleDiffs.length, ms: Date.now() - t0 };
console.log(JSON.stringify(summary));
for (const d of differ) console.log("picture", JSON.stringify(d));
for (const d of styleDiffs) console.log("values ", JSON.stringify(d));
if (JSONF) writeFileSync(JSONF, JSON.stringify({ summary, differ, styleDiffs, noise, masked }, null, 1));
process.exitCode = differ.length || styleDiffs.length || missing.length ? 1 : 0;
