// The byte proof of qq's tokens PR: every file of two builds (dist/ before and after) compared byte for byte.
//
//   node dist-diff.mjs <dist before> <dist after>
//
// The stylesheet's name carries the hash of its content (assets/main-<hash>.css), and Vite names the main script by
// a hash that counts the names of the stylesheets it brings: so when the CSS changes, both names change while the
// script's bytes stay the same, and every page that links them differs in exactly those names. So:
//   - a file of before with no file of that name after must have a renamed twin, the same bytes under a new name
//     (the stylesheet is the one exception: its bytes may differ);
//   - every page (HTML, and its .br and .gz, unpacked) must be byte for byte the same once the new names are put
//     back to the old, and every byte it differs in as built must lie inside one of those names;
//   - every other file must be the same as it is.
// Prints one JSON line and exits 1 on any other difference.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, basename } from "node:path";
import { gunzipSync, brotliDecompressSync } from "node:zlib";

const [A, B] = process.argv.slice(2);
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const list = (d) => walk(d).map((p) => relative(d, p)).sort();
const a = list(A), b = list(B), inB = new Set(b), inA = new Set(a);
const read = (d, f) => readFileSync(join(d, f));
const unpack = (f, buf) => (f.endsWith(".gz") ? gunzipSync(buf) : f.endsWith(".br") ? brotliDecompressSync(buf) : buf);
const isCss = (f) => /^assets\/main-[\w-]+\.css$/.test(f);
const out = { before: A, after: B, files: { before: a.length, after: b.length }, renamed: [], stylesheet: null, pages: { html: 0, same: 0, sameButNames: 0, other: [] }, packed: { same: 0, sameButNames: 0, other: [] }, others: { same: 0, differ: [] }, unmatched: [] };

// the renamed files: a name only before, and only after, with the same bytes (the stylesheet: the one main-*.css)
const goneA = a.filter((f) => !inB.has(f) && !/\.(br|gz)$/.test(f)), newB = b.filter((f) => !inA.has(f) && !/\.(br|gz)$/.test(f));
const names = [];                                                        // [old name, new name]
for (const f of goneA) {
  if (isCss(f)) { const g = newB.find(isCss); if (g) { names.push([basename(f), basename(g)]); out.stylesheet = { before: basename(f), after: basename(g), sameBytes: read(A, f).equals(read(B, g)) }; continue; } }
  const buf = read(A, f), g = newB.find((x) => !isCss(x) && read(B, x).equals(buf));
  if (g) { names.push([basename(f), basename(g)]); out.renamed.push({ before: f, after: g, sameBytes: true }); }
  else out.unmatched.push(f);
}
for (const g of newB) if (!names.some(([, n]) => n === basename(g))) out.unmatched.push(g);
const back = (s) => names.reduce((t, [o, n]) => t.split(n).join(o), s);
const withName = (f) => names.reduce((t, [o, n]) => t.split(o).join(n), f);   // a renamed file's own .br/.gz

for (const f of a) {
  const g = withName(f);
  if (!inB.has(g)) { if (!/\.(br|gz)$/.test(f) && !out.unmatched.includes(f)) out.unmatched.push(f); continue; }
  if (isCss(f) || isCss(f.replace(/\.(br|gz)$/, ""))) continue;          // the stylesheet itself may differ
  const html = /\.html(\.(br|gz))?$/.test(f), packed = /\.(br|gz)$/.test(f);
  const x = unpack(f, read(A, f)), y = unpack(g, read(B, g));
  if (!html) { if (packed ? x.equals(y) : read(A, f).equals(read(B, g))) out.others.same++; else out.others.differ.push(f); continue; }
  const bucket = packed ? out.packed : out.pages;
  if (!packed) bucket.html++;
  if (x.equals(y)) { bucket.same++; continue; }
  const tx = x.toString("latin1"), ty = y.toString("latin1");
  // every differing byte inside a name: the two texts aligned, name by name
  const restored = Buffer.from(back(ty), "latin1");
  let inside = true;
  if (restored.equals(x)) {
    const re = new RegExp(names.map(([, n]) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
    const ra = new RegExp(names.map(([o]) => o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
    inside = tx.replace(ra, "\0") === ty.replace(re, "\0");
  }
  if (restored.equals(x) && inside) bucket.sameButNames++; else bucket.other.push(f);
}
console.log(JSON.stringify(out));
process.exitCode = out.pages.other.length || out.packed.other.length || out.others.differ.length || out.unmatched.length ? 1 : 0;
