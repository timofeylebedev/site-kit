// The Data tab's routes (comment 47; studio/data.mjs): the site's data files as tables, each with its true source.
//
//   GET data/tables              { tables: [{ id, file, ptr, name, rows, source: { file, via, kind, generated } }] }
//   GET data/table?id=<file#ptr> { table: { id, key, columns, rows: [{ ptr, ik, cells }], source } }
//   GET data/check?op=<json>     { ok, file, where } | { ok: false, reason }   can «Make it real» write this cell itself?
//
// An edit of a cell is a prototype op (kind "data", routes of the prototype); «Make it real» writes it (routes/real.mjs).
import { tables, table, writeCell } from "../data.mjs";

export default function data(ctx) {
  const { S, json } = ctx;
  return {
    "GET data/tables": async (req, res) => {
      try { return json(res, 200, { tables: tables(S) }); }
      catch (e) { return json(res, 500, { ok: false, error: e.message }); }
    },
    "GET data/table": async (req, res, { q }) => {
      try { const t = table(S, q("id") || ""); return t ? json(res, 200, { table: t }) : json(res, 404, { error: `no table ${q("id")}` }); }
      catch (e) { return json(res, 500, { ok: false, error: e.message }); }
    },
    "GET data/check": async (req, res, { q }) => {
      try { const r = writeCell(S, { kind: "data", ...JSON.parse(q("op") || "{}") }); return json(res, 200, r.ok ? { ok: true, file: r.file, where: r.where } : r); }
      catch (e) { return json(res, 400, { ok: false, reason: e.message }); }
    },
  };
}
