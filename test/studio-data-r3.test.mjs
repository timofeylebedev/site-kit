// studio/data.mjs (comment 47): the site's data files as tables, and a cell written into its true source: the same
// JSON file, a source JSON, or a CSV (a BOM, quoted cells across lines, [bracketed] alternates), the row found by its
// key and only that cell's bytes changed; what cannot be written says why.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tables, table, writeCell, parseCsv, sourceOf, keyOfItem } from "../studio/data.mjs";

function site() {
  const root = mkdtempSync(join(tmpdir(), "kit-data-"));
  mkdirSync(join(root, "src/data"), { recursive: true }); mkdirSync(join(root, "data"), { recursive: true });
  writeFileSync(join(root, "src/data/items.json"), `{
  "items": [
    { "slug": "kenya-kisii",   "name": "Kenya Kisii",  "price": 890 },
    { "slug": "ethiopia",      "name": "Ethiopia",     "price": 940 }
  ],
  "nav": [{ "id": "home", "label": "Home" }]
}
`);
  // generated from a CSV: another order than the source, the name without its [bracketed] alternate
  writeFileSync(join(root, "src/data/products.json"), JSON.stringify({ generated: "x", products: [
    { id: "cf_2", slug: "q-optimistic", name: "Q-Optimistic", short: "A blend for milk" },
    { id: "cf_1", slug: "kenya", name: "Kenya", short: "Bright, \"juicy\"" },
  ] }, null, 2));
  writeFileSync(join(root, "data/products.csv"), "﻿Название,ID,Краткое описание,Заметка\r\n" +
    "Kenya,cf_1,\"Bright, \"\"juicy\"\"\",\"two\r\nlines\"\r\n" +
    "Q-Optimistic [Q Optimistic],cf_2,A blend for milk,Q-Optimistic again\r\n");
  writeFileSync(join(root, "src/data/choose.json"), JSON.stringify({ methods: [{ key: "v60", label: "Воронка" }] }, null, 2));
  writeFileSync(join(root, "data/choose.json"), `{\n  "methods": [\n    { "key": "v60", "label": "Воронка", "note": "Воронка и фильтр" }\n  ]\n}\n`);
  return { root, sources: { "src/data/products.json": "data/products.csv (build/data.mjs)", "src/data/choose.json": "data/choose.json (build/choose.mjs)" }, pages: [] };
}

test("the data files as tables, with their true sources", () => {
  const S = site();
  const t = tables(S).map((x) => [x.id, x.rows, x.source.file]);
  assert.deepEqual(t, [
    ["src/data/choose.json#/methods", 1, "data/choose.json"],
    ["src/data/items.json#/items", 2, "src/data/items.json"],
    ["src/data/items.json#/nav", 1, "src/data/items.json"],
    ["src/data/products.json#/products", 2, "data/products.csv"],
  ]);
  const items = table(S, "src/data/items.json#/items");
  assert.equal(items.key, "slug");
  assert.deepEqual(items.columns.map((c) => c.name), ["slug", "name", "price"]);
  assert.deepEqual(items.rows.map((r) => [r.ptr, r.ik]), [["/items/0", "slug=kenya-kisii"], ["/items/1", "slug=ethiopia"]]);
  assert.equal(table(S, "../etc/passwd#/x"), null);
  assert.deepEqual(sourceOf(S, "src/data/products.json"), { file: "data/products.csv", via: "build/data.mjs", kind: "csv", generated: true });
  assert.equal(keyOfItem({ id: "cf_1", name: "x" }), "id=cf_1");
});

test("a cell of a plain JSON file: that value only, the layout kept", () => {
  const S = site();
  const r = writeCell(S, { kind: "data", file: "src/data/items.json", ik: "slug=ethiopia", field: "name", from: "Ethiopia", value: "Ethiopia Bekele" });
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.file, "src/data/items.json");
  assert.equal(r.text, r.before.replace('"name": "Ethiopia",', '"name": "Ethiopia Bekele",'), "one value, every other byte as it was");
  assert.equal(writeCell(S, { kind: "data", file: "src/data/items.json", ik: "slug=nope", field: "name", from: "x", value: "y" }).ok, false);
  assert.match(writeCell(S, { kind: "data", file: "src/data/items.json", ik: "slug=ethiopia", field: "name", from: "Kenya", value: "y" }).reason, /reads «Ethiopia»/);
});

test("a cell of a generated file into its CSV: the row by its key, the BOM, quotes and the [bracketed] alternate kept", () => {
  const S = site();
  const r = writeCell(S, { kind: "data", file: "src/data/products.json", ik: "slug=q-optimistic", field: "name", from: "Q", value: "Q+" });
  assert.equal(r.ok, false, "«Q» is in two cells of that row, neither of them only «Q»: it says so");
  assert.match(r.reason, /2 cells/);
  const n = writeCell(S, { kind: "data", file: "src/data/products.json", ik: "slug=q-optimistic", field: "name", from: "Q-Optimistic", value: "Q-Optimistic Plus" });
  assert.equal(n.ok, true, "in two cells, but one of them is the name itself (its [alternate] aside)");
  assert.match(n.text, /\r\nQ-Optimistic Plus \[Q Optimistic\],cf_2,A blend for milk,Q-Optimistic again\r\n/);
  const s = writeCell(S, { kind: "data", file: "src/data/products.json", ik: "slug=q-optimistic", field: "short", from: "A blend for milk", value: "A blend, for milk" });
  assert.equal(s.ok, true, s.reason);
  assert.equal(s.where, "ID=cf_2 · Краткое описание");
  assert.equal(s.text, s.before.replace("cf_2,A blend for milk,", 'cf_2,"A blend, for milk",'), "quoted now that it holds a comma; nothing else moved");
  assert.ok(s.text.startsWith("﻿"), "the BOM stays");
  const q = writeCell(S, { kind: "data", file: "src/data/products.json", ik: "slug=kenya", field: "short", from: "Bright", value: "Very bright" });
  assert.equal(q.ok, true, q.reason);
  assert.equal(q.text, q.before.replace('"Bright, ""juicy"""', '"Very bright, ""juicy"""'));
  assert.equal(parseCsv(q.text).rows[0][3].value, "two\r\nlines", "the multi-line cell after it intact");
});

test("a cell of a generated file into its source JSON: the object with the item's key", () => {
  const S = site();
  const r = writeCell(S, { kind: "data", file: "src/data/choose.json", ik: "key=v60", field: "label", from: "Воронка", value: "Пуровер" });
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.file, "data/choose.json");
  assert.equal(r.text, r.before.replace('"label": "Воронка"', '"label": "Пуровер"'), "the label only, not the note that also says it");
});

test("writeData: the cells written, those ops out of the prototype in the same step; one it cannot write stays", async () => {
  const S = site();
  const { writeData } = await import("../studio/data.mjs");
  const { plan } = await import("../studio/proto/real.mjs");
  const ops = [
    { id: "o-a", kind: "data", file: "src/data/items.json", ik: "slug=kenya-kisii", field: "name", from: "Kenya Kisii", value: "Kenya Kisii AA" },
    { id: "o-b", kind: "data", file: "src/data/items.json", ik: "slug=ethiopia", field: "name", from: "Ethiopia", value: "Ethiopia Bekele" },
    { id: "o-c", kind: "data", file: "src/data/products.json", ik: "slug=q-optimistic", field: "name", from: "Q", value: "Q+" },
  ];
  const P = await plan({ ...S, scale: "design/scale.json" }, ops);
  assert.deepEqual(P.items.map((i) => [i.id, i.group, i.writes]), [["o-a", "data", "studio"], ["o-b", "data", "studio"], ["o-c", "data", "claude"]]);
  assert.match(P.text, /## Data/);
  let file = { version: 1, ops: [...ops, { id: "o-x", kind: "text" }] }, steps = [];
  const store = { file: "design/studio/prototype.json", read: () => file };
  const commit = async (changes, label) => { steps.push({ files: changes.map((c) => c.file), label }); for (const c of changes) if (c.file === store.file) file = JSON.parse(c.text); else writeFileSync(join(S.root, c.file), c.text); return { ok: true }; };
  const r = await writeData(S, ops, { store, commit, format: (p) => JSON.stringify(p) });
  assert.deepEqual(r.removed, ["o-a", "o-b"]);
  assert.deepEqual(r.refused.map((x) => x.id), ["o-c"]);
  assert.equal(steps.length, 1, "one step");
  assert.deepEqual(steps[0].files, ["src/data/items.json", "design/studio/prototype.json"]);
  assert.deepEqual(file.ops.map((o) => o.id), ["o-c", "o-x"]);
  const text = readFileSync(join(S.root, "src/data/items.json"), "utf8");
  assert.match(text, /"name": "Kenya Kisii AA",/); assert.match(text, /"name": "Ethiopia Bekele",/);
});

test("a data change names only a data file of the site: never package.json or the system's files (independent review)", async () => {
  const S = site();
  writeFileSync(join(S.root, "package.json"), `{\n  "scripts": { "dev": "vite" }\n}\n`);
  const r = writeCell(S, { kind: "data", file: "package.json", ptr: "/scripts", field: "dev", from: "vite", value: "echo pwned" });
  assert.equal(r.ok, false); assert.match(r.reason, /not a data file/);
  const { createStore } = await import("../studio/proto/store.mjs");
  const S2 = { ...S, prototype: "design/studio" };
  mkdirSync(join(S.root, "design/studio"), { recursive: true });
  const st = createStore(S2);
  const add = st.add([{ kind: "data", file: "package.json", ptr: "/scripts", field: "dev", from: "vite", value: "echo pwned" }], "x");
  assert.equal(add.ok, false); assert.match(add.message, /not a data file/);
  assert.match(readFileSync(join(S.root, "package.json"), "utf8"), /"dev": "vite"/);
});
