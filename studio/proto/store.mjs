// The prototype (CONTRACTS.md §3): design/prototype/prototype.json, the record of every change the studio and Claude
// make before any of it becomes the site's code. Only this module writes it (the server, and the CLI when no server
// runs). Written as text, formatted one op per line block, so a diff in git reads well and an agent can read it.
//
//   createStore(S, { record }) → {
//     file, read() → { version, ops }, text(),
//     add(ops, label, { by }) → { ok, ops }      ids, times and authors filled in; one undoable step
//     remove(ids, label) → { ok, removed }
//     replace(ops, label), clear(label)
//     forPage(page) → ops that a page's applier needs (its element, text and structure ops; every component op)
//     tokenOps() → the token ops, in order
//   }
// `record(label, [{ file, before, after }], { by })` is the server's undo journal (server.mjs); the CLI passes none.
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { forPage } from "./ops.js";
import { dataFiles } from "../data.mjs";

export const EMPTY = { version: 1, ops: [] };

/** an op id: short, sortable by time, unique */
export const opId = () => "o-" + Date.now().toString(36) + randomBytes(2).toString("hex");

/** the prototype as text: the ops one per line, so git shows one changed line per changed op */
export function format(proto) {
  const ops = proto.ops || [];
  return `{\n  "version": ${proto.version || 1},\n  "ops": [${ops.length ? "\n" + ops.map((o) => "    " + JSON.stringify(o)).join(",\n") + "\n  " : ""}]\n}\n`;
}

export { pagesOf } from "./ops.js";

const KINDS = new Set(["style", "structure", "text", "data"]);
const SCOPES = new Set(["element", "component", "token"]);
const STRUCT = new Set(["duplicate", "move", "delete", "insert"]);

/** what is wrong with an op, or null */
export function invalid(op) {
  if (!op || typeof op !== "object") return "an op is an object";
  if (!KINDS.has(op.kind)) return `unknown kind ${op.kind}`;
  if (op.kind === "style") {
    if (!SCOPES.has(op.scope)) return `unknown scope ${op.scope}`;
    if (op.scope === "element" && !(Array.isArray(op.targets) && op.targets.length)) return "an element style needs targets";
    if (op.scope === "component" && !op.rule?.selector) return "a component style needs its rule's selector";
    if (op.scope === "component" && op.rule.file != null && !(typeof op.rule.file === "string" && /^[\w@.-][\w@./-]*\.css$/.test(op.rule.file) && !op.rule.file.split("/").includes(".."))) return "a component style's rule is in a stylesheet of the site (a relative .css path)";
    if (op.scope === "token" && !op.token?.kind) return "a token change needs its token";
    // a token is named (a role, a colour, the range), never a file and a path: the studio writes only the scale and
    // the colours files, where the name says
    if (op.token && typeof op.token === "object" && ("file" in op.token || "path" in op.token)) return "a token is named by its kind and name, not by a file or a path";
    if (op.scope !== "token" && (!op.props || !Object.keys(op.props).length)) return "a style needs props";
    for (const [p, v] of Object.entries(op.props || {})) if (!/^-{0,2}[a-z][\w-]*$/i.test(p) || !v || typeof v.value !== "string" || /[{};<]/.test(v.value)) return `a bad property ${p}`;
  }
  if (op.kind === "structure") {
    if (!STRUCT.has(op.op)) return `unknown structure op ${op.op}`;
    if (op.op !== "insert" && !op.target) return `${op.op} needs a target`;
    if ((op.op === "move" || op.op === "insert") && !op.to?.parent) return `${op.op} needs where to (to.parent)`;
    if (op.op === "insert" && typeof op.html !== "string") return "insert needs html";
  }
  if (op.kind === "text" && (!op.target || typeof op.text !== "string")) return "a text change needs a target and the text";
  // a data cell (comment 47): the generated file and the field, the text it had and the new one
  if (op.kind === "data") {
    for (const k of ["file", "field", "from", "value"]) if (typeof op[k] !== "string") return `a data change needs ${k} (text)`;
    if (!/^[\w@.-][\w@./-]*$/.test(op.file) || op.file.split("/").includes("..")) return "a data change's file is a relative path of the site";
    for (const k of ["table", "ik"]) if (op[k] != null && typeof op[k] !== "string") return `a data change's ${k} is text`;
    if (op.key != null && (typeof op.key !== "object" || typeof op.key.field !== "string")) return "a data change's key is { field, value }";
  }
  if (op.state != null && !(typeof op.state === "string" && /^[a-z][a-z-]{0,30}$/.test(op.state))) return "a state is a word (hover, focus, …)";
  return null;
}

export function createStore(S, { record = null } = {}) {
  const rel = join(S.prototype, "prototype.json");
  const abs = resolve(S.root, rel);
  const text = () => (existsSync(abs) ? readFileSync(abs, "utf8") : format(EMPTY));
  const read = () => { try { const p = JSON.parse(text()); return { version: p.version || 1, ops: Array.isArray(p.ops) ? p.ops : [] }; } catch (e) { throw new Error(`${rel} is not readable JSON: ${e.message}`); } };
  /** write atomically (the dev server's watcher never reads half a file) and record the step */
  const save = (proto, label, by = "studio") => {
    const existed = existsSync(abs), before = text(), after = format(proto);
    if (before === after) return false;
    mkdirSync(dirname(abs), { recursive: true });
    const tmp = abs + "." + process.pid + ".tmp";
    writeFileSync(tmp, after); renameSync(tmp, abs);
    if (record) record(label, [{ file: rel, before: existed ? before : null, after }], { by });
    return true;
  };
  return {
    file: rel, text, read,
    add(ops, label, { by = "studio" } = {}) {
      const list = [].concat(ops);
      for (const op of list) { const why = invalid(op); if (why) return { ok: false, message: why }; }
      // a data change only ever names one of the site's data files (never package.json or the system's own files)
      if (list.some((op) => op.kind === "data")) { const files = dataFiles(S); const bad = list.find((op) => op.kind === "data" && !files.includes(op.file)); if (bad) return { ok: false, message: `${bad.file} is not a data file of the site` }; }
      const p = read(), at = new Date().toISOString();
      // an id the page chose (it applied the op in its frames before the server answered) is kept when it is new
      const ok = (id) => typeof id === "string" && /^o-[\w-]{4,40}$/.test(id) && !p.ops.some((x) => x.id === id);
      const added = list.map((o) => ({ ...o, id: ok(o.id) ? o.id : opId(), at, by: o.by || by, label: String(o.label || label || "").slice(0, 160) }));
      // a token set again replaces its earlier op (the record says what the token is now, not each step on the way;
      // the undo journal still has every step)
      const tokenKey = (o) => o.kind === "style" && o.scope === "token" && o.token ? `${o.token.kind}:${o.token.name}` : null;
      const again = new Set(added.map(tokenKey).filter(Boolean));
      if (again.size) p.ops = p.ops.filter((o) => !again.has(tokenKey(o)));
      p.ops.push(...added);
      save(p, label || added[0].label || "Edit", by);
      return { ok: true, ops: added };
    },
    remove(ids, label) {
      const set = new Set([].concat(ids)), p = read();
      const removed = p.ops.filter((o) => set.has(o.id));
      if (!removed.length) return { ok: true, removed: [] };
      p.ops = p.ops.filter((o) => !set.has(o.id));
      save(p, label || `Remove ${removed.length} change${removed.length > 1 ? "s" : ""}`);
      return { ok: true, removed };
    },
    replace(ops, label) { const p = read(); p.ops = ops; save(p, label || "Replace the prototype"); return { ok: true }; },
    clear(label) { const p = read(); const n = p.ops.length; p.ops = []; save(p, label || "Throw the prototype away"); return { ok: true, removed: n }; },
    forPage(page) { return forPage(read().ops, page); },
    tokenOps() { return read().ops.filter((o) => o.kind === "style" && o.scope === "token"); },
  };
}
