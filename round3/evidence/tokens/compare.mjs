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
// listed as unexplained (and exits 1).
import sharp from "sharp";
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const di = process.argv.indexOf("--diffs"), DIFFS = di > 0 ? process.argv[di + 1] : null;
const ai = process.argv.indexOf("--also"), ALSO = ai > 0 ? process.argv[ai + 1] : null;
const ji = process.argv.indexOf("--json"), JSONF = ji > 0 ? process.argv[ji + 1] : null;
const flagged = new Set([DIFFS, ALSO, JSONF].filter(Boolean));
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
  const c = ALSO && existsSync(join(ALSO, f)) ? await sharp(join(ALSO, f)).ensureAlpha().raw().toBuffer({ resolveWithObject: true }) : null;
  const sameAt = (x, y, i) => x[i] === y[i] && x[i + 1] === y[i + 1] && x[i + 2] === y[i + 2] && x[i + 3] === y[i + 3];
  for (let i = 0; i < a.data.length; i += 4) {
    if (!sameAt(a.data, b.data, i)) {
      maxDelta = Math.max(maxDelta, ...[0, 1, 2, 3].map((k) => Math.abs(a.data[i + k] - b.data[i + k])));
      if (c && c.info.width === a.info.width && c.info.height === a.info.height && sameAt(c.data, b.data, i)) { explained++; continue; }
      n++;
      const p = i / 4, x = p % a.info.width, y = Math.floor(p / a.info.width);
      box = box ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)] : [x, y, x, y];
      if (out) { out[i] = 255; out[i + 1] = 0; out[i + 2] = 0; out[i + 3] = 255; }
    }
  }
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
  const c = ALSO && existsSync(join(ALSO, f)) ? JSON.parse(readFileSync(join(ALSO, f), "utf8")) : null;
  rows += a.rows.length; values += a.rows.length * a.props.length;
  if (a.rows.length !== b.rows.length) { styleDiffs.push({ file: f, rows: [a.rows.length, b.rows.length] }); continue; }
  const list = [];
  a.rows.forEach((r, i) => { const s = b.rows[i], o = c && c.rows.length === a.rows.length ? c.rows[i] : null; r.forEach((v, k) => { if (v !== s[k] && o && o[k] === s[k]) { valuesExplained++; return; } if (v !== s[k]) list.push({ el: r[0], tag: r[1], prop: k >= 2 ? a.props[k - 2] : k === 1 ? "tag" : "index", before: v, after: s[k] }); }); });
  if (list.length) styleDiffs.push({ file: f, n: list.length, first: list.slice(0, 8) });
}
const noise = globalThis.noise || [];
const summary = { before: A, after: B, also: ALSO, pictures: files.length, same, differ: differ.length, pixels, missing, explainedPictures: noise.length, explainedPixels: noise.reduce((s, x) => s + x.pixels, 0), explainedMaxDelta: Math.max(0, ...noise.map((x) => x.maxDelta)), styleFiles: styleFiles.length, elements: rows, values, valuesExplained, styleDiffs: styleDiffs.length, ms: Date.now() - t0 };
console.log(JSON.stringify(summary));
for (const d of differ) console.log("picture", JSON.stringify(d));
for (const d of styleDiffs) console.log("values ", JSON.stringify(d));
if (JSONF) writeFileSync(JSONF, JSON.stringify({ summary, differ, styleDiffs, noise }, null, 1));
process.exitCode = differ.length || styleDiffs.length || missing.length ? 1 : 0;
