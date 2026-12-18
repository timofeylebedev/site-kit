// The site's data as tables (comment 47: the Data tab), and a cell of it written into its true source («Make it real»).
//
//   tables(S)                  → [{ id, file, ptr, name, rows, source }]   every array of objects in the site's data files
//                                (src/**/data/*.json and the adapter's studio.sources keys), each a table
//   table(S, id)               → { id, file, ptr, name, key, columns, rows: [{ ptr, ik, cells }], source }
//   sourceOf(S, file)          → { file, via, kind: "json" | "csv" | "other" }   where a generated file is really written
//                                (studio.sources: "src/data/products.json": "data/products.csv (build/data.mjs)")
//   writeCell(S, op, { read }) → { ok, file, text, before, where } | { ok: false, reason }   a data op (CONTRACTS.md
//                                §3: { kind: "data", file, ik, field, from, value }) as the source's new text: only
//                                the bytes of that one cell change (a CSV's BOM, its quoting, its [bracketed]
//                                alternates, a JSON file's layout all stay); the row is found by its key, never by
//                                its place (a generated file's order is not its source's)
//   parseCsv(text)             → { header, rows: [[{ value, start, end }]] }   RFC 4180, the offsets of each raw cell
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { setIn } from "./jsonedit.mjs";

const KEYS = ["slug", "id", "key", "name", "title"];
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const scalar = (v) => v == null || ["string", "number", "boolean"].includes(typeof v);
const ptrOf = (path) => "/" + path.map((p) => String(p).replace(/~/g, "~0").replace(/\//g, "~1")).join("/");
const pathOf = (ptr) => String(ptr || "").split("/").slice(1).map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~")).map((p) => (/^\d+$/.test(p) ? +p : p));
const at = (obj, path) => path.reduce((o, k) => (o == null ? undefined : o[k]), obj);
const safe = (f) => typeof f === "string" && /^[\w@.-][\w@./ -]*$/.test(f) && !f.split("/").includes("..");

/** the item's own key, as the source map writes it (register.mjs: data-sk-ik "<field>=<value>") */
export function keyOfItem(item) {
  if (!isObj(item)) return null;
  for (const k of KEYS) if (typeof item[k] === "string" || typeof item[k] === "number") return `${k}=${item[k]}`;   // as register.mjs
  return null;
}

/** the data files: src/data/*.json (and any folder called data under src/), and the adapter's sources' keys */
export function dataFiles(S) {
  const out = new Set(Object.keys(S.sources || {}).filter((f) => safe(f) && f.endsWith(".json") && existsSync(resolve(S.root, f))));
  const walk = (dir, depth) => {
    if (depth > 4) return;
    let list = []; try { list = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of list) {
      if (d.name.startsWith(".") || d.name === "node_modules") continue;
      const p = join(dir, d.name);
      if (d.isDirectory()) { if (d.name === "data") for (const f of readdirSync(p)) { if (f.endsWith(".json") && statSync(join(p, f)).size < 8e6) out.add(relative(S.root, join(p, f))); } else walk(p, depth + 1); }
    }
  };
  walk(join(S.root, "src"), 0);
  return [...out].sort();
}

/** where a data file is really written: its studio.sources entry («data/products.csv (build/data.mjs)»), else itself */
export function sourceOf(S, file) {
  const s = (S.sources || {})[file];
  if (!s) return { file, via: null, kind: "json", generated: false };
  const m = /^\s*([^\s(]+)\s*(?:\((.*)\))?/.exec(String(s));
  const src = m ? m[1] : String(s);
  return { file: src, via: m?.[2] || null, kind: /\.csv$/i.test(src) ? "csv" : /\.json$/i.test(src) ? "json" : "other", generated: true };
}

/** the arrays of objects in a JSON value, to depth 3: [{ path, list }] */
function arraysIn(v, path = [], out = []) {
  if (path.length > 3) return out;
  if (Array.isArray(v)) { if (v.length && v.filter(isObj).length >= Math.max(1, v.length * 0.8)) out.push({ path, list: v }); return out; }
  if (isObj(v)) for (const [k, x] of Object.entries(v)) arraysIn(x, [...path, k], out);
  return out;
}
const readJson = (S, file, read) => JSON.parse((read || ((f) => readFileSync(resolve(S.root, f), "utf8")))(file).replace(/^﻿/, ""));

export function tables(S, { read } = {}) {
  const out = [];
  for (const file of dataFiles(S)) {
    let json; try { json = readJson(S, file, read); } catch { continue; }
    for (const { path, list } of arraysIn(json)) {
      const ptr = ptrOf(path);
      out.push({ id: `${file}#${ptr}`, file, ptr, name: `${file.split("/").pop()}${path.length ? " › " + path.join(".") : ""}`, rows: list.length, source: sourceOf(S, file) });
    }
  }
  return out;
}

export function table(S, id, { read } = {}) {
  const i = String(id).indexOf("#");
  const file = i < 0 ? String(id) : String(id).slice(0, i), ptr = i < 0 ? "" : String(id).slice(i + 1);
  if (!safe(file) || !dataFiles(S).includes(file)) return null;
  const list = at(readJson(S, file, read), pathOf(ptr));
  if (!Array.isArray(list)) return null;
  const cols = new Map();
  for (const it of list) if (isObj(it)) for (const [k, v] of Object.entries(it)) { const c = cols.get(k) || { name: k, scalar: true, n: 0 }; c.n++; if (!scalar(v)) c.scalar = false; cols.set(k, c); }
  const key = KEYS.find((k) => cols.has(k) && list.every((x) => !isObj(x) || x[k] == null || scalar(x[k]))) || null;
  const columns = [...cols.values()].sort((a, b) => (a.name === key ? -1 : b.name === key ? 1 : 0) || (b.scalar - a.scalar));
  const rows = list.map((it, n) => ({ ptr: `${ptr}/${n}`, ik: keyOfItem(it), cells: isObj(it) ? Object.fromEntries(columns.map((c) => [c.name, it[c.name] === undefined ? null : it[c.name]])) : {} }));
  return { id: `${file}#${ptr}`, file, ptr, name: `${file.split("/").pop()}${ptr ? " › " + pathOf(ptr).join(".") : ""}`, key, columns, rows, source: sourceOf(S, file) };
}

// ── CSV ──
export function parseCsv(text) {
  const rows = []; let row = [], i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;
  while (i <= n) {
    const start = i; let value = "";
    if (text[i] === '"') {
      i++;
      for (;;) {
        const q = text.indexOf('"', i);
        if (q < 0) { value += text.slice(i); i = n; break; }
        value += text.slice(i, q);
        if (text[q + 1] === '"') { value += '"'; i = q + 2; } else { i = q + 1; break; }
      }
      while (i < n && text[i] !== "," && text[i] !== "\n" && text[i] !== "\r") value += text[i++];
    } else {
      while (i < n && text[i] !== "," && text[i] !== "\n" && text[i] !== "\r") value += text[i++];
    }
    row.push({ value, start, end: i });
    if (text[i] === ",") { i++; continue; }
    rows.push(row); row = [];
    if (text[i] === "\r") i++;
    if (text[i] === "\n") i++;
    if (i >= n) break;
  }
  const header = (rows.shift() || []).map((c) => c.value.trim());
  return { header, rows: rows.filter((r) => r.length > 1 || r[0]?.value !== "") };
}
/** a cell's raw text with `from` replaced by `value` (once), quoted as CSV needs */
function csvCell(raw, from, value) {
  const quoted = raw.startsWith('"');
  const inner = quoted ? raw.slice(1, raw.lastIndexOf('"')).replace(/""/g, '"') : raw;
  const k = inner.indexOf(from);
  if (k < 0) return null;
  const next = inner.slice(0, k) + value + inner.slice(k + from.length);
  return quoted || /[",\n\r]/.test(next) ? `"${next.replace(/"/g, '""')}"` : next;
}

/** the generated item an op names: { item, path } in the generated file, by its key (ik), else its pointer */
function itemOf(S, op, read) {
  const json = readJson(S, op.file, read);
  if (op.ik) {
    const eq = op.ik.indexOf("="), k = op.ik.slice(0, eq), v = op.ik.slice(eq + 1);
    for (const { path, list } of arraysIn(json)) {
      const n = list.findIndex((x) => isObj(x) && String(x[k]) === v);
      if (n >= 0) return { item: list[n], path: [...path, n], json };
    }
  }
  if (op.ptr) { const p = pathOf(op.ptr), item = at(json, p); if (isObj(item)) return { item, path: p, json }; }
  return null;
}

export function writeCell(S, op, { read } = {}) {
  const rd = read || ((f) => readFileSync(resolve(S.root, f), "utf8"));
  if (!op || op.kind !== "data" || !safe(op.file)) return { ok: false, reason: "not a data change" };
  if (!dataFiles(S).includes(op.file)) return { ok: false, reason: `${op.file} is not a data file of the site` };
  if (typeof op.from !== "string" || typeof op.value !== "string" || op.from === op.value) return { ok: false, reason: "nothing to change" };
  let found; try { found = itemOf(S, op, rd); } catch (e) { return { ok: false, reason: `${op.file}: ${e.message}` }; }
  if (!found) return { ok: false, reason: `${op.ik || op.ptr} is not in ${op.file} now` };
  const src = sourceOf(S, op.file);
  if (!safe(src.file) || !existsSync(resolve(S.root, src.file))) return { ok: false, reason: `its source ${src.file} is not in the site` };
  const before = rd(src.file);

  if (src.kind === "json") {
    // the same file, or a source JSON: the object with the item's key, the field that holds the old text
    let path = null, now;
    if (!src.generated) { path = [...found.path, op.field]; now = at(found.json, path); }
    else {
      const sj = JSON.parse(before.replace(/^﻿/, ""));
      const keys = KEYS.filter((k) => scalar(found.item[k]) && found.item[k] != null);
      const hits = [];
      const walk = (v, p) => { if (p.length > 6) return; if (isObj(v)) { if (keys.some((k) => v[k] === found.item[k]) && typeof v[op.field] === "string" && v[op.field].includes(op.from)) hits.push([...p, op.field]); for (const [k, x] of Object.entries(v)) walk(x, [...p, k]); } else if (Array.isArray(v)) v.forEach((x, n) => walk(x, [...p, n])); };
      walk(sj, []);
      if (hits.length !== 1) return { ok: false, reason: hits.length ? `«${op.from}» is in ${hits.length} places of ${src.file}` : `no «${op.field}» with «${op.from}» for ${op.ik} in ${src.file}` };
      path = hits[0]; now = at(sj, path);
    }
    if (typeof now !== "string" || !now.includes(op.from)) return { ok: false, reason: `${src.file}: ${op.field} reads «${now}», not «${op.from}»` };
    const next = now === op.from ? op.value : now.split(op.from).join(op.value);
    let text; try { text = setIn(before, path, next); } catch (e) { return { ok: false, reason: e.message }; }
    return { ok: true, file: src.file, text, before, where: path.join(".") };
  }

  if (src.kind === "csv") {
    const { header, rows } = parseCsv(before);
    // the key column: one where a cell is exactly a key of the item (ID = id, a name, a slug)
    // (an id first: a name is also a cell that may be the one being changed)
    const vals = ["id", "key", "slug", "name", "title"].map((k) => found.item[k]).filter((v) => v != null && v !== "").map(String);
    let keyCol = -1, row = null;
    for (const v of vals) {
      for (let c = 0; c < header.length && !row; c++) {
        const match = rows.filter((r) => r[c] && r[c].value.trim() === v);
        if (match.length === 1) { keyCol = c; row = match[0]; }
      }
      if (row) break;
    }
    if (!row) return { ok: false, reason: `no row of ${src.file} has ${vals.join(" or ")} in a column of its own` };
    const cells = row.map((cell, c) => ({ cell, c })).filter(({ cell, c }) => c !== keyCol && cell.value.includes(op.from));
    const named = cells.filter(({ c }) => header[c]?.toLowerCase() === op.field.toLowerCase());
    // the cell that is the value itself (an alternate in [brackets] aside) before one that only holds it in a text
    const bare = (v) => v.replace(/\[[^\]]*\]/g, "").trim();
    const exact = cells.filter(({ cell }) => bare(cell.value) === op.from.trim());
    const pickd = named.length === 1 ? named : exact.length === 1 ? exact : cells;
    if (pickd.length !== 1) return { ok: false, reason: pickd.length ? `«${op.from}» is in ${pickd.length} cells of that row (${pickd.map(({ c }) => header[c]).join(", ")})` : `that row of ${src.file} has no cell with «${op.from}»` };
    const { cell, c } = pickd[0];
    const raw = before.slice(cell.start, cell.end);
    const next = csvCell(raw, op.from, op.value);
    if (next == null) return { ok: false, reason: "the cell changed" };
    return { ok: true, file: src.file, text: before.slice(0, cell.start) + next + before.slice(cell.end), before, where: `${header[keyCol]}=${row[keyCol].value.trim()} · ${header[c]}` };
  }
  return { ok: false, reason: `the studio does not write ${src.file} (${src.kind}): a request for Claude` };
}

/**
 * «Make it real» for data ops: each cell written into its source (writeCell), the ops that were written leave the
 * prototype in the same step (one undo takes both back), those that could not be written stay for Claude's request.
 *   in the server: { store, commit } (ctx.commit: written, journaled; no tokens build for these files)
 *   elsewhere: { store, write }
 * → { written: [{ id, file, where }], refused: [{ id, reason }], removed: [ids] }
 */
export async function writeData(S, ops, deps = {}) {
  const data = (ops || []).filter((o) => o && o.kind === "data");
  const out = { written: [], refused: [], removed: [] };
  if (!data.length) return out;
  const base = deps.read || ((f) => readFileSync(resolve(S.root, f), "utf8"));
  const texts = new Map();
  const read = (f) => (texts.has(f) ? texts.get(f) : base(f));
  for (const op of data) {
    const r = writeCell(S, op, { read });
    if (r.ok) { texts.set(r.file, r.text); out.written.push({ id: op.id, file: r.file, where: r.where }); }
    else out.refused.push({ id: op.id, reason: r.reason });
  }
  if (!out.written.length) return out;
  const ids = out.written.map((w) => w.id);
  const label = `Make real: ${data.filter((o) => ids.includes(o.id)).map((o) => o.label || `${o.field}: ${o.value}`).join(", ")}`.slice(0, 120);
  const changes = [...texts].map(([file, text]) => ({ file, text }));
  if (deps.commit) {
    let viaStore = true;
    if (deps.store?.file && deps.store.read) {
      const p = deps.store.read();
      changes.push({ file: deps.store.file, text: deps.format({ version: p.version || 1, ops: p.ops.filter((o) => !ids.includes(o.id)) }) });
      viaStore = false;
    }
    const r = await deps.commit(changes, label);
    if (!r.ok) return { written: [], refused: data.map((o) => ({ id: o.id, reason: r.message || "not written" })), removed: [] };
    if (viaStore && deps.store) await deps.store.remove(ids, label);
  } else {
    const wr = deps.write || ((f, t) => writeFileSync(resolve(S.root, f), t));
    for (const c of changes) wr(c.file, c.text);
    if (deps.store) await deps.store.remove(ids, label);
  }
  out.removed = ids;
  deps.changed?.();
  return out;
}
